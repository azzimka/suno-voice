import type {
  ChatMemory,
  ChatMessage,
  NotionUpdateEvent,
  VoiceStatus,
} from "../types/voice";
import { wsUrl } from "./endpoints";
import { getAuthToken } from "./firebase";

export function createTurnId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();

  // Text chat can also be used over plain HTTP on the local network.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export interface VoiceSocketHandlers {
  onOpen?: (sttMode: "deepgram" | "groq") => void;
  onClose?: () => void;
  onState: (status: VoiceStatus, turnId?: string) => void;
  onUserTranscriptDelta?: (turnId: string, committed: string, interim: string) => void;
  onUserTranscriptFinal: (turnId: string, message: ChatMessage) => void;
  onAudioChunk: (turnId: string, seq: number, text: string, wavBuffer: ArrayBuffer) => void;
  onTurnComplete: (message: ChatMessage) => void;
  onMemoryUpdated: (memories: ChatMemory[]) => void;
  onNotionUpdated?: (event: NotionUpdateEvent) => void;
  onError: (message: string, turnId?: string) => void;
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
  private ready = false;

  constructor(chatId: string, handlers: VoiceSocketHandlers) {
    this.chatId = chatId;
    this.handlers = handlers;
    void this.connect();
  }

  private buildUrl(token: string | null): string {
    const base = wsUrl(`/ws/chat/${this.chatId}`);
    if (!token) return base;
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}token=${encodeURIComponent(token)}`;
  }

  private async connect(): Promise<void> {
    if (this.closedManually) return;
    let token: string | null = null;
    try {
      token = await getAuthToken();
    } catch {
      token = null;
    }
    if (this.closedManually) return;

    const ws = new WebSocket(this.buildUrl(token));
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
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

    ws.onclose = (event) => {
      this.ready = false;
      this.ws = null;
      this.handlers.onClose?.();
      if (event.code === 4401) {
        this.handlers.onError("Session expired. Please sign in again.");
        return;
      }
      if (!this.closedManually) {
        this.reconnectTimer = window.setTimeout(() => void this.connect(), 1400);
      }
    };
  }

  private handleJsonFrame(raw: string): void {
    try {
      const msg = JSON.parse(raw) as Record<string, unknown>;
      switch (msg.type) {
        case "ready": {
          this.ready = true;
          const sttMode = msg.stt_mode === "deepgram" ? "deepgram" : "groq";
          this.handlers.onOpen?.(sttMode);
          break;
        }
        case "state":
          this.handlers.onState(
            msg.status as VoiceStatus,
            typeof msg.turn_id === "string" ? msg.turn_id : undefined
          );
          break;
        case "user_transcript_delta":
          if (typeof msg.turn_id === "string") {
            this.handlers.onUserTranscriptDelta?.(
              msg.turn_id,
              typeof msg.committed === "string" ? msg.committed : "",
              typeof msg.interim === "string" ? msg.interim : ""
            );
          }
          break;
        case "user_transcript_final":
          if (msg.message && typeof msg.turn_id === "string") {
            this.handlers.onUserTranscriptFinal(msg.turn_id, msg.message as ChatMessage);
          }
          break;
        case "turn_complete":
          if (msg.message) this.handlers.onTurnComplete(msg.message as ChatMessage);
          break;
        case "memory_updated":
          if (Array.isArray(msg.memories)) {
            this.handlers.onMemoryUpdated(msg.memories as ChatMemory[]);
          }
          break;
        case "notion_updated":
          if (typeof msg.page_id === "string" && Array.isArray(msg.blocks)) {
            this.handlers.onNotionUpdated?.({
              action: msg.action === "replace_last" ? "replace_last" : "append",
              heading: typeof msg.heading === "string" ? msg.heading : "Note saved",
              page_id: msg.page_id,
              page_title: typeof msg.page_title === "string" ? msg.page_title : "Notion Notebook",
              blocks: msg.blocks as NotionUpdateEvent["blocks"],
              created_block_ids: Array.isArray(msg.created_block_ids)
                ? (msg.created_block_ids as string[])
                : [],
            });
          }
          break;
        case "error":
          this.handlers.onError(
            String(msg.message ?? "Voice pipeline error"),
            typeof msg.turn_id === "string" ? msg.turn_id : undefined,
          );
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

  public isReady(): boolean {
    return this.ready && this.ws?.readyState === WebSocket.OPEN;
  }

  public sendStreamStart(): boolean {
    return this.send(JSON.stringify({ type: "stream_start" }));
  }

  public sendStreamStop(): boolean {
    return this.send(JSON.stringify({ type: "stream_stop" }));
  }

  public sendStreamFinalize(): boolean {
    return this.send(JSON.stringify({ type: "stream_finalize" }));
  }

  public sendPcmChunk(pcm: Int16Array): boolean {
    if (!this.ws || !this.isReady() || pcm.length === 0) return false;
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const packet = new Uint8Array(4 + bytes.byteLength);
    packet[0] = 0x53; // S
    packet[1] = 0x50; // P
    packet[2] = 0x43; // C
    packet[3] = 0x4d; // M
    packet.set(bytes, 4);
    this.ws.send(packet);
    return true;
  }

  public sendAudio(turnId: string, wav: Blob): boolean {
    // The UUID and WAV travel together, even if the connection drops mid-send.
    return this.send(new Blob(["SONA", turnId, wav]));
  }

  public sendText(turnId: string, text: string): boolean {
    return this.send(JSON.stringify({ type: "text_input", turn_id: turnId, text }));
  }

  public sendInterrupt(turnId: string): void {
    this.send(JSON.stringify({ type: "interrupt", turn_id: turnId }));
  }

  private send(data: string | Blob): boolean {
    if (!this.ws || !this.isReady()) return false;
    this.ws.send(data);
    return true;
  }

  public close(): void {
    this.closedManually = true;
    this.ready = false;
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
