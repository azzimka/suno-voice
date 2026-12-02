import type { ChatMemory, VoiceStatus } from "../types/voice";

export interface VoiceSocketHandlers {
  onOpen?: () => void;
  onClose?: () => void;
  onState: (status: VoiceStatus, turnId?: string) => void;
  onUserTranscriptFinal: (turnId: string, text: string) => void;
  onAiTextDelta: (turnId: string, delta: string) => void;
  onAudioChunk: (turnId: string, seq: number, text: string, wavBuffer: ArrayBuffer) => void;
  onTurnComplete: (turnId: string, fullText: string) => void;
  onMemoryUpdated: (memories: ChatMemory[]) => void;
  onError: (message: string) => void;
}

/**
 * Persistent WebSocket transport supporting zero-overhead binary WAV frames:
 * [4-byte big-endian meta_len][UTF-8 JSON meta][raw WAV bytes]
 */
export class VoiceSocketClient {
  private ws: WebSocket | null = null;
  private chatId: string;
  private handlers: VoiceSocketHandlers;
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private decoder = new TextDecoder();

  constructor(chatId: string, handlers: VoiceSocketHandlers) {
    this.chatId = chatId;
    this.handlers = handlers;
    this.connect();
  }

  private buildUrl(): string {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws/chat/${this.chatId}`;
  }

  private connect(): void {
    if (this.closedManually) return;
    const ws = new WebSocket(this.buildUrl());
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.onopen = () => {
      this.handlers.onOpen?.();
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        this.handleBinaryFrame(event.data);
        return;
      }
      if (typeof event.data === "string") {
        this.handleJsonFrame(event.data);
      }
    };

    ws.onerror = () => {
      // Handled gracefully on close/reconnect
    };

    ws.onclose = () => {
      this.handlers.onClose?.();
      if (!this.closedManually) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1400);
      }
    };
  }

  private handleJsonFrame(raw: string): void {
    try {
      const msg = JSON.parse(raw) as Record<string, unknown>;
      switch (msg.type) {
        case "state":
          this.handlers.onState(
            msg.status as VoiceStatus,
            typeof msg.turn_id === "string" ? msg.turn_id : undefined
          );
          break;
        case "user_transcript_final":
          this.handlers.onUserTranscriptFinal(String(msg.turn_id ?? ""), String(msg.text ?? ""));
          break;
        case "ai_text_delta":
          this.handlers.onAiTextDelta(String(msg.turn_id ?? ""), String(msg.delta ?? ""));
          break;
        case "turn_complete":
          this.handlers.onTurnComplete(String(msg.turn_id ?? ""), String(msg.full_text ?? ""));
          break;
        case "memory_updated":
          if (Array.isArray(msg.memories)) {
            this.handlers.onMemoryUpdated(msg.memories as ChatMemory[]);
          }
          break;
        case "error":
          this.handlers.onError(String(msg.message ?? "Voice pipeline error"));
          break;
        default:
          break;
      }
    } catch {
      // Ignore malformed frame
    }
  }

  private handleBinaryFrame(buffer: ArrayBuffer): void {
    if (buffer.byteLength < 8) return;
    const view = new DataView(buffer);
    const metaLen = view.getUint32(0, false);
    if (4 + metaLen > buffer.byteLength) return;
    const metaJson = this.decoder.decode(new Uint8Array(buffer, 4, metaLen));
    const wavBytes = buffer.slice(4 + metaLen);
    try {
      const meta = JSON.parse(metaJson) as {
        type: string;
        turn_id: string;
        seq: number;
        text: string;
      };
      if (meta.type === "audio_chunk") {
        this.handlers.onAudioChunk(meta.turn_id, meta.seq, meta.text, wavBytes);
      }
    } catch {
      // Ignore malformed binary header
    }
  }

  public async sendAudio(blob: Blob): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const bytes = await blob.arrayBuffer();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(bytes);
    }
  }

  public sendText(text: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: "text_input", text }));
  }

  public sendInterrupt(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: "interrupt" }));
  }

  public close(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }
}
