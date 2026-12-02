/**
 * Gapless Web Audio API playback scheduler with word-by-word audio-clock
 * subtitle synchronization and instant 0ms barge-in interruption.
 */
export interface SubtitleProgressState {
  words: string[];
  revealedCount: number;
  previousText: string;
}

export interface AudioPlayerCallbacks {
  onSubtitleProgress: (state: SubtitleProgressState) => void;
  onPlaybackStart: () => void;
  onPlaybackIdle: () => void;
}

interface ScheduledSegment {
  id: number;
  startAt: number;
  endAt: number;
  words: string[];
  /** Cumulative end-time (seconds from startAt) for each word reveal */
  wordRevealTimes: number[];
  fullText: string;
  previousText: string;
}

function buildWordRevealTimes(words: string[], durationSec: number): number[] {
  if (words.length === 0) return [];
  // Weight each word by syllable/character length + natural punctuation pauses
  const weights = words.map((w) => {
    const base = Math.max(2.2, w.replace(/[^a-zA-Z0-9']/g, "").length);
    const punctPause = /[.!?]$/.test(w) ? 4.5 : /[,;:—–-]$/.test(w) ? 2.2 : 0;
    return base + punctPause;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  // Reveal across 88% of buffer duration (TTS WAVs typically include brief trailing silence)
  const effectiveDuration = Math.max(0.12, durationSec * 0.88);
  let acc = 0;
  return weights.map((wt, idx) => {
    if (idx === 0) {
      acc += wt;
      return 0; // Reveal first word immediately as audio begins
    }
    const revealAt = (acc / totalWeight) * effectiveDuration;
    acc += wt;
    return revealAt;
  });
}

export class GaplessAudioPlayer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private segments: ScheduledSegment[] = [];
  private segmentSeq = 0;
  private rafId: number | null = null;
  private lastEmittedSegId = -1;
  private lastEmittedCount = -1;
  private generation = 0;
  private lastScheduledText = "";
  private playing = false;
  private pendingDecodes = 0;
  private decodeChain: Promise<void> = Promise.resolve();
  private callbacks: AudioPlayerCallbacks;

  constructor(callbacks: AudioPlayerCallbacks) {
    this.callbacks = callbacks;
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;
      this.analyser.connect(this.ctx.destination);
      this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async playMicrophoneCue(muted: boolean): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;

    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime;
    const duration = 0.075;
    tone.type = "sine";
    tone.frequency.setValueAtTime(muted ? 620 : 470, start);
    tone.frequency.exponentialRampToValueAtTime(muted ? 370 : 700, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.055, start + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration - 0.005);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    tone.connect(gain).connect(ctx.destination);
    tone.onended = () => {
      tone.disconnect();
      gain.disconnect();
    };
    tone.start(start);
    tone.stop(start + duration);

    // Give speaker playback a short tail before enabling microphone capture.
    if (!muted) {
      const outputDelay = (ctx.outputLatency || ctx.baseLatency || 0) * 1000;
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, duration * 1000 + outputDelay + 25);
      });
    }
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public isBusy(): boolean {
    return this.playing || this.pendingDecodes > 0;
  }

  public getOutputLevel(): number {
    if (!this.analyser || !this.freqData || !this.playing) return 0;
    this.analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    const len = Math.min(24, this.freqData.length);
    for (let i = 0; i < len; i++) {
      sum += this.freqData[i];
    }
    return Math.min(1, sum / (len * 180));
  }

  private startSubtitleClock(): void {
    if (this.rafId !== null) return;
    const tick = () => {
      if (!this.ctx || (!this.playing && this.segments.length === 0)) {
        this.rafId = null;
        return;
      }
      const now = this.ctx.currentTime;
      // Find the currently active segment (or most recently started segment)
      let current: ScheduledSegment | null = null;
      for (let i = 0; i < this.segments.length; i++) {
        const seg = this.segments[i];
        if (now >= seg.startAt - 0.02) {
          current = seg;
        }
      }

      if (current) {
        const elapsed = Math.max(0, now - current.startAt);
        let revealed = 1;
        for (let i = 0; i < current.wordRevealTimes.length; i++) {
          if (elapsed >= current.wordRevealTimes[i]) {
            revealed = i + 1;
          } else {
            break;
          }
        }
        if (now >= current.endAt - 0.04) {
          revealed = current.words.length;
        }

        if (current.id !== this.lastEmittedSegId || revealed !== this.lastEmittedCount) {
          this.lastEmittedSegId = current.id;
          this.lastEmittedCount = revealed;
          this.callbacks.onSubtitleProgress({
            words: current.words,
            revealedCount: revealed,
            previousText: current.previousText,
          });
        }
      }

      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopSubtitleClock(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public enqueue(text: string, wavBuffer: ArrayBuffer): void {
    const gen = this.generation;
    const ctx = this.ensureContext();
    this.pendingDecodes += 1;
    this.decodeChain = this.decodeChain
      .then(async () => {
        if (gen !== this.generation) return;
        const audioBuffer = await ctx.decodeAudioData(wavBuffer.slice(0));
        if (gen !== this.generation) return;

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(this.analyser ?? ctx.destination);

        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.015, this.nextStartTime);
        const endAt = startAt + audioBuffer.duration;
        this.nextStartTime = endAt;

        const cleanWords = text.trim().split(/\s+/).filter(Boolean);
        const seg: ScheduledSegment = {
          id: ++this.segmentSeq,
          startAt,
          endAt,
          words: cleanWords,
          wordRevealTimes: buildWordRevealTimes(cleanWords, audioBuffer.duration),
          fullText: text.trim(),
          previousText: this.lastScheduledText,
        };
        this.lastScheduledText = text.trim();
        this.segments.push(seg);

        if (!this.playing) {
          this.playing = true;
          this.callbacks.onPlaybackStart();
        }
        this.startSubtitleClock();

        this.activeSources.add(source);
        source.onended = () => {
          this.activeSources.delete(source);
          if (gen !== this.generation) return;
          // Ensure final word of finished segment is fully revealed
          if (seg.id === this.lastEmittedSegId && this.lastEmittedCount < seg.words.length) {
            this.lastEmittedCount = seg.words.length;
            this.callbacks.onSubtitleProgress({
              words: seg.words,
              revealedCount: seg.words.length,
              previousText: seg.previousText,
            });
          }
          if (this.activeSources.size === 0 && ctx.currentTime >= this.nextStartTime - 0.05) {
            this.playing = false;
            this.nextStartTime = 0;
            this.segments = [];
            this.stopSubtitleClock();
            this.callbacks.onPlaybackIdle();
          }
        };

        source.start(startAt);
      })
      .catch(() => {
        // Ignore decode errors on cancelled or malformed chunks
      })
      .finally(() => {
        this.pendingDecodes = Math.max(0, this.pendingDecodes - 1);
      });
  }

  public async playOneShot(wavBuffer: ArrayBuffer, onEnded?: () => void): Promise<void> {
    this.stopAll();
    const gen = this.generation;
    const ctx = this.ensureContext();
    const audioBuffer = await ctx.decodeAudioData(wavBuffer.slice(0));
    if (gen !== this.generation) {
      onEnded?.();
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.analyser ?? ctx.destination);
    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (gen === this.generation) {
        onEnded?.();
      }
    };
    source.start();
  }

  public stopAll(): void {
    this.generation += 1;
    this.stopSubtitleClock();
    this.segments = [];
    this.lastEmittedSegId = -1;
    this.lastEmittedCount = -1;
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.playing = false;
    this.pendingDecodes = 0;
  }

  public resetSubtitles(): void {
    this.lastScheduledText = "";
    this.lastEmittedSegId = -1;
    this.lastEmittedCount = -1;
  }

  public dispose(): void {
    this.stopAll();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.analyser = null;
      this.freqData = null;
    }
  }
}
