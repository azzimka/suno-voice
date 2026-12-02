export interface AudioCaptureCallbacks {
  onSpeechStart: () => void;
  onInterimAudio: (blob: Blob) => void;
  onUtteranceReady: (blob: Blob) => void;
  onError: (message: string) => void;
}

function pickSupportedMime(): string {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

/**
 * Real-time microphone manager with Web Audio RMS VAD,
 * periodic interim Opus snapshots (for word-by-word live user transcription),
 * hardware mute toggle, and zero-React-render level metering.
 */
export class VoiceAudioCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private timeData: Float32Array<ArrayBuffer> | null = null;
  private recorder: MediaRecorder | null = null;
  private activeMime = "";
  private chunks: Blob[] = [];
  private vadTimer: number | null = null;

  private muted = true;
  private aiSpeaking = false;
  private isSpeakingNow = false;
  private speechStartAt = 0;
  private lastVoiceAt = 0;
  private lastInterimAt = 0;
  private aboveFrames = 0;
  private currentLevel = 0;
  private discardNextStop = false;

  private callbacks: AudioCaptureCallbacks;

  constructor(callbacks: AudioCaptureCallbacks) {
    this.callbacks = callbacks;
  }

  public async ensurePermission(): Promise<boolean> {
    if (this.stream) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.65;
      source.connect(this.analyser);
      this.timeData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
      this.applyTrackMute();
      this.startVadLoop();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Microphone permission was denied.";
      this.callbacks.onError(msg);
      return false;
    }
  }

  public setAiSpeaking(speaking: boolean): void {
    this.aiSpeaking = speaking;
  }

  public async setMuted(muted: boolean): Promise<boolean> {
    if (!muted) {
      const ok = await this.ensurePermission();
      if (!ok) return false;
      if (this.ctx && this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
    }
    this.muted = muted;
    this.applyTrackMute();
    if (muted) {
      this.cancelCurrentRecording();
      this.currentLevel = 0;
    }
    return true;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isCapturingSpeech(): boolean {
    return this.isSpeakingNow;
  }

  public getInputLevel(): number {
    return this.muted ? 0 : this.currentLevel;
  }

  public cancelCurrentRecording(): void {
    if (!this.isSpeakingNow) return;
    this.finishRecorder(true);
  }

  private applyTrackMute(): void {
    if (!this.stream) return;
    for (const track of this.stream.getAudioTracks()) {
      track.enabled = !this.muted;
    }
  }

  private beginRecorder(): void {
    if (!this.stream || this.recorder?.state === "recording") return;
    const mimeType = pickSupportedMime();
    this.activeMime = mimeType;
    try {
      this.chunks = [];
      this.discardNextStop = false;
      this.recorder = mimeType
        ? new MediaRecorder(this.stream, { mimeType, audioBitsPerSecond: 32000 })
        : new MediaRecorder(this.stream);

      this.recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
          // Emit growing live snapshot every ~600ms while speaking for real-time word-by-word STT
          const now = performance.now();
          if (this.isSpeakingNow && now - this.lastInterimAt >= 600 && this.chunks.length >= 2) {
            this.lastInterimAt = now;
            const liveBlob = new Blob(this.chunks, { type: this.activeMime || "audio/webm" });
            if (liveBlob.size > 1200) {
              this.callbacks.onInterimAudio(liveBlob);
            }
          }
        }
      };

      this.recorder.onstop = () => {
        const shouldDiscard = this.discardNextStop;
        const duration = performance.now() - this.speechStartAt;
        const blob = new Blob(this.chunks, { type: this.activeMime || "audio/webm" });
        this.chunks = [];
        this.recorder = null;
        if (!shouldDiscard && duration >= 320 && blob.size > 900) {
          this.callbacks.onUtteranceReady(blob);
        }
      };

      this.speechStartAt = performance.now();
      this.lastVoiceAt = this.speechStartAt;
      this.lastInterimAt = this.speechStartAt;
      this.isSpeakingNow = true;
      this.recorder.start(150);
    } catch (err) {
      this.isSpeakingNow = false;
      this.callbacks.onError(
        err instanceof Error ? err.message : "Could not start audio recording."
      );
    }
  }

  private finishRecorder(discard: boolean): void {
    this.discardNextStop = discard;
    this.isSpeakingNow = false;
    this.aboveFrames = 0;
    if (this.recorder && this.recorder.state === "recording") {
      try {
        this.recorder.stop();
      } catch {
        this.recorder = null;
      }
    }
  }

  private startVadLoop(): void {
    if (this.vadTimer !== null) return;
    this.vadTimer = window.setInterval(() => {
      if (!this.analyser || !this.timeData || this.muted) {
        this.currentLevel = 0;
        return;
      }
      this.analyser.getFloatTimeDomainData(this.timeData);
      let sumSq = 0;
      for (let i = 0; i < this.timeData.length; i++) {
        const v = this.timeData[i];
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.timeData.length);
      this.currentLevel = Math.min(1, rms * 7.5);

      const now = performance.now();
      const startThreshold = this.aiSpeaking ? 0.052 : 0.024;
      const keepThreshold = 0.017;

      if (!this.isSpeakingNow) {
        if (rms >= startThreshold) {
          this.aboveFrames += 1;
          if (this.aboveFrames >= 3) {
            this.aboveFrames = 0;
            this.beginRecorder();
            this.callbacks.onSpeechStart();
          }
        } else {
          this.aboveFrames = 0;
        }
      } else {
        if (rms >= keepThreshold) {
          this.lastVoiceAt = now;
        }
        const silenceMs = now - this.lastVoiceAt;
        const maxDurationMs = now - this.speechStartAt;
        if (silenceMs >= 950 || maxDurationMs >= 28000) {
          this.finishRecorder(false);
        }
      }
    }, 40);
  }

  public dispose(): void {
    if (this.vadTimer !== null) {
      window.clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    this.cancelCurrentRecording();
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.timeData = null;
  }
}
