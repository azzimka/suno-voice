/// <reference types="vite/client" />
import { loadRnnoise, RnnoiseWorkletNode } from "@sapphi-red/web-noise-suppressor";
import rnnoiseWorkletUrl from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url&no-inline";
import rnnoiseWasmUrl from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import rnnoiseSimdWasmUrl from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import microphoneProcessorUrl from "./microphone.worklet.js?url&no-inline";

export type EncodeRecording = () => Promise<Blob>;

interface AudioCaptureCallbacks {
  onSpeechStart: () => string | null;
  onSpeechCancel?: (turnId: string) => void;
  onInterimAudio: (turnId: string, encode: EncodeRecording) => void;
  onUtteranceReady: (turnId: string, encode: EncodeRecording) => void;
  onPcmChunk?: (pcm: Int16Array) => void;
  onStreamFinalize?: () => void;
  onError: (message: string) => void;
}

const FRAME_MS = 20;
const PRE_ROLL_FRAMES = Math.ceil(220 / FRAME_MS); // 220ms pre-roll preserves initial consonants
const STREAM_PRE_ROLL_FRAMES = Math.ceil(260 / FRAME_MS); // 260ms pre-roll for zero clipped consonants
const STREAM_SILENCE_MS = 950;
const START_FRAMES_IDLE = 7; // 140ms sustained voiced onset when idle
const START_FRAMES_BARGE_IN = 10; // 200ms sustained near-field voiced onset while AI speaks
const MIN_UTTERANCE_VOICED_FRAMES = 9; // 180ms minimum real voiced speech to accept utterance
const TRAILING_KEEP_FRAMES = Math.ceil(240 / FRAME_MS); // Trim dead 900ms tail down to 240ms
const FIRST_PREVIEW_MS = 450;
const PREVIEW_INTERVAL_MS = 750;
const SILENCE_MS = 900;
const MAX_UTTERANCE_MS = 28_000;
const WAV_RATE = 16_000;

interface FrameFeatures {
  broadbandRms: number;
  voiceBandRms: number;
  voiceBandRatio: number;
  zcrHz: number;
}

/**
 * Extracts voice-band (~90-3400 Hz) RMS, spectral ratio, and zero-crossing rate
 * from a 20ms high-passed frame. Separates near-field human speech from rustling,
 * cloth/paper friction, keyboard clicks, and low-frequency thumps.
 */
function analyzeFrame(frame: Float32Array, sampleRate: number): FrameFeatures {
  const n = frame.length;
  if (n === 0) {
    return { broadbandRms: 0, voiceBandRms: 0, voiceBandRatio: 0, zcrHz: 0 };
  }

  // 1-pole low-pass at ~3400 Hz to isolate the human voice formant band
  const cutoffHz = 3400;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = dt / (rc + dt);

  let broadEnergy = 0;
  let voiceEnergy = 0;
  let lp = frame[0];
  let prev = frame[0];
  let crossings = 0;

  for (let i = 0; i < n; i++) {
    const s = frame[i];
    broadEnergy += s * s;
    lp += alpha * (s - lp);
    voiceEnergy += lp * lp;
    if (i > 0 && ((s >= 0 && prev < 0) || (s < 0 && prev >= 0))) {
      crossings++;
    }
    prev = s;
  }

  const broadbandRms = Math.sqrt(broadEnergy / n);
  const voiceBandRms = Math.sqrt(voiceEnergy / n);
  const voiceBandRatio = voiceBandRms / (broadbandRms + 1e-6);
  const zcrHz = (crossings * sampleRate) / n;

  return { broadbandRms, voiceBandRms, voiceBandRatio, zcrHz };
}

/**
 * Resamples captured mono frames to 16 kHz 16-bit PCM WAV with Web Audio's
 * windowed-sinc anti-aliasing resampler, 85 Hz rumble filter, and bounded
 * speech-level normalization (no clipping, never amplifies pure silence).
 */
export async function encodeWav(frames: Float32Array[], sampleRate: number): Promise<Blob> {
  const count = frames.reduce((total, frame) => total + frame.length, 0);
  const targetFrames = Math.max(1, Math.ceil((count * WAV_RATE) / sampleRate));
  const offline = new OfflineAudioContext(1, targetFrames, WAV_RATE);
  const input = offline.createBuffer(1, Math.max(1, count), sampleRate);
  const channel = input.getChannelData(0);
  let offset = 0;
  for (const frame of frames) {
    channel.set(frame, offset);
    offset += frame.length;
  }

  const source = offline.createBufferSource();
  source.buffer = input;

  const highpass = offline.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 85;
  highpass.Q.value = 0.707;

  source.connect(highpass);
  highpass.connect(offline.destination);
  source.start();

  const rendered = (await offline.startRendering()).getChannelData(0);

  // Measure active speech RMS and peak for gentle deterministic normalization
  let activeEnergy = 0;
  let activeCount = 0;
  let peak = 0;
  for (let i = 0; i < rendered.length; i++) {
    const abs = Math.abs(rendered[i]);
    if (abs > peak) peak = abs;
    if (abs > 0.01) {
      activeEnergy += rendered[i] * rendered[i];
      activeCount++;
    }
  }
  const activeRms = activeCount > 0 ? Math.sqrt(activeEnergy / activeCount) : 0;
  let gain = 1;
  if (activeRms > 0.008 && peak > 0.02) {
    const targetRms = 0.11;
    const maxSafeGain = 0.92 / peak;
    gain = Math.min(4.5, maxSafeGain, Math.max(1, targetRms / activeRms));
  }

  const data = new ArrayBuffer(44 + rendered.length * 2);
  const view = new DataView(data);
  view.setUint32(0, 0x52494646); // RIFF
  view.setUint32(4, data.byteLength - 8, true);
  view.setUint32(8, 0x57415645); // WAVE
  view.setUint32(12, 0x666d7420); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, WAV_RATE, true);
  view.setUint32(28, WAV_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461); // data
  view.setUint32(40, rendered.length * 2, true);
  for (let i = 0; i < rendered.length; i++) {
    const sample = Math.max(-1, Math.min(1, rendered[i] * gain));
    view.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return new Blob([data], { type: "audio/wav" });
}

/**
 * Downsamples mono float audio frames from native AudioContext rate (typically 48 kHz)
 * to 16 kHz signed 16-bit PCM using anti-aliasing box averaging.
 */
export function downsampleToInt16(frames: Float32Array[], sampleRate: number): Int16Array {
  let total = 0;
  for (const f of frames) total += f.length;
  if (total === 0) return new Int16Array(0);

  const combined = frames.length === 1 ? frames[0] : new Float32Array(total);
  if (frames.length > 1) {
    let offset = 0;
    for (const f of frames) {
      combined.set(f, offset);
      offset += f.length;
    }
  }

  if (sampleRate === WAV_RATE) {
    const out = new Int16Array(combined.length);
    for (let i = 0; i < combined.length; i++) {
      const s = Math.max(-1, Math.min(1, combined[i]));
      out[i] = Math.round(s * (s < 0 ? 32768 : 32767));
    }
    return out;
  }

  const ratio = sampleRate / WAV_RATE;
  const outLength = Math.max(1, Math.round(combined.length / ratio));
  const out = new Int16Array(outLength);

  if (ratio > 1) {
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(combined.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += combined[j];
      const s = Math.max(-1, Math.min(1, sum / (end - start)));
      out[i] = Math.round(s * (s < 0 ? 32768 : 32767));
    }
  } else {
    for (let i = 0; i < outLength; i++) {
      const idx = Math.min(combined.length - 1, Math.floor(i * ratio));
      const s = Math.max(-1, Math.min(1, combined[idx]));
      out[i] = Math.round(s * (s < 0 ? 32768 : 32767));
    }
  }
  return out;
}

interface Utterance {
  id: string;
  frames: Float32Array[];
  elapsedMs: number;
  silenceMs: number;
  voicedFrames: number;
  lastVoicedIndex: number;
  nextPreviewMs: number;
}

export class VoiceAudioCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private highpass: BiquadFilterNode | null = null;
  private rnnoiseNode: RnnoiseWorkletNode | null = null;
  private processor: AudioWorkletNode | null = null;
  private connecting: Promise<boolean> | null = null;
  private disposed = false;
  private muted = true;
  private aiSpeaking = false;
  private streamingMode = false;
  private streamingActive = false;
  private streamingMs = 0;
  private streamingSilenceMs = 0;
  private pendingPcmFrames: Float32Array[] = [];
  private currentLevel = 0;
  private noiseFloor = 0.0045;
  private onsetScore = 0;
  private recentFrames: Float32Array[] = [];
  private utterance: Utterance | null = null;

  constructor(private readonly callbacks: AudioCaptureCallbacks) {}

  public setStreamingMode(enabled: boolean): void {
    if (this.streamingMode === enabled) return;
    this.streamingMode = enabled;
    this.cancelCurrentRecording();
  }

  private async connect(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onError("Microphone access requires HTTPS or localhost.");
      return false;
    }

    let stream: MediaStream | undefined;
    let ctx: AudioContext | undefined;
    let rnnoiseNode: RnnoiseWorkletNode | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          // Disable harsh built-in browser noiseSuppression; RNNoise handles denoising cleanly
          // without metallic distortion or clipping soft s/sh/f/th consonants.
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      for (const track of stream.getAudioTracks()) track.enabled = false;
      try {
        ctx = new AudioContext({ sampleRate: 48_000 });
      } catch {
        ctx = new AudioContext();
      }
      await ctx.audioWorklet.addModule(microphoneProcessorUrl);
      if (this.disposed) {
        for (const track of stream.getTracks()) track.stop();
        void ctx.close();
        return false;
      }

      const source = ctx.createMediaStreamSource(stream);
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 80;
      highpass.Q.value = 0.707;

      const processor = new AudioWorkletNode(ctx, "sona-microphone", {
        channelCount: 1,
        channelCountMode: "explicit",
      });
      const sampleRate = ctx.sampleRate;
      processor.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (!this.muted) this.addFrame(event.data, sampleRate);
      };
      const microphoneStopped = () => {
        if (this.disposed || this.stream !== stream) return;
        this.releaseMicrophone();
        this.callbacks.onError("Microphone recording stopped. Turn the microphone on to try again.");
      };
      processor.onprocessorerror = microphoneStopped;
      for (const track of stream.getAudioTracks()) track.addEventListener("ended", microphoneStopped);

      source.connect(highpass);

      if (Math.abs(ctx.sampleRate - 48_000) < 100) {
        try {
          await ctx.audioWorklet.addModule(rnnoiseWorkletUrl);
          const wasmBinary = await loadRnnoise({
            url: rnnoiseWasmUrl,
            simdUrl: rnnoiseSimdWasmUrl,
          });
          if (!this.disposed) {
            rnnoiseNode = new RnnoiseWorkletNode(ctx, {
              maxChannels: 1,
              wasmBinary,
            });
            highpass.connect(rnnoiseNode);
            rnnoiseNode.connect(processor);
          }
        } catch (err) {
          console.warn("RNNoise unavailable, falling back to browser noise suppression:", err);
          rnnoiseNode = null;
          for (const track of stream.getAudioTracks()) {
            void track.applyConstraints({ noiseSuppression: true }).catch(() => {});
          }
          highpass.connect(processor);
        }
      } else {
        for (const track of stream.getAudioTracks()) {
          void track.applyConstraints({ noiseSuppression: true }).catch(() => {});
        }
        highpass.connect(processor);
      }

      if (this.disposed) {
        rnnoiseNode?.destroy();
        for (const track of stream.getTracks()) track.stop();
        void ctx.close();
        return false;
      }

      // The worklet outputs silence, keeping the graph active without monitoring the mic.
      processor.connect(ctx.destination);
      this.stream = stream;
      this.ctx = ctx;
      this.source = source;
      this.highpass = highpass;
      this.rnnoiseNode = rnnoiseNode;
      this.processor = processor;
      return true;
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (ctx) void ctx.close();
      if (!this.disposed) {
        const name = error instanceof DOMException ? error.name : "";
        let message = "Could not open microphone. Please try again.";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          message = "Microphone permission is off. Allow it in your browser or device settings.";
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          message = "No microphone detected. Connect one and try again.";
        } else if (name === "NotReadableError" || name === "TrackStartError") {
          message = "Microphone is in use by another app. Close it and try again.";
        }
        this.callbacks.onError(message);
      }
      return false;
    }
  }

  public async setMuted(muted: boolean, beforeUnmute?: () => Promise<void>): Promise<boolean> {
    if (!muted) {
      if (!this.stream) {
        this.connecting ??= this.connect().finally(() => {
          this.connecting = null;
        });
        if (!(await this.connecting)) return false;
      }
      if (this.disposed || !this.ctx) return false;
      try {
        if (this.ctx.state !== "running") await this.ctx.resume();
      } catch {
        this.callbacks.onError("Could not start microphone audio.");
        return false;
      }
      const stream = this.stream;
      if (this.disposed || !stream) return false;
      await beforeUnmute?.();
      if (this.disposed || this.stream !== stream) return false;
    }
    this.muted = muted;
    for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = !muted;
    if (muted) this.cancelCurrentRecording();
    return true;
  }

  public setAiSpeaking(speaking: boolean): void {
    this.aiSpeaking = speaking;
    if (speaking && !this.utterance && !this.streamingActive) {
      // Reset any partial pre-speech onset so speaker startup transients don't trigger barge-in
      this.onsetScore = 0;
    }
  }

  public getInputLevel(): number {
    return this.currentLevel;
  }

  public cancelCurrentRecording(): void {
    this.utterance = null;
    this.streamingActive = false;
    this.streamingMs = 0;
    this.streamingSilenceMs = 0;
    this.pendingPcmFrames = [];
    this.recentFrames = [];
    this.onsetScore = 0;
    this.currentLevel = 0;
  }

  private flushPendingPcm(sampleRate: number): void {
    if (this.pendingPcmFrames.length === 0) return;
    const pcm = downsampleToInt16(this.pendingPcmFrames, sampleRate);
    this.pendingPcmFrames = [];
    if (pcm.length > 0) this.callbacks.onPcmChunk?.(pcm);
  }

  private handleStreamingFrame(frame: Float32Array, sampleRate: number, feat: FrameFeatures): void {
    if (!this.streamingActive) {
      this.recentFrames.push(frame);
      if (this.recentFrames.length > STREAM_PRE_ROLL_FRAMES) this.recentFrames.shift();

      // With hardware AEC + RNNoise active, normal conversational voice is clean enough
      // to barge in effortlessly without shouting.
      const minNearFieldRms = this.aiSpeaking ? 0.017 : 0.010;
      const snrMultiplier = this.aiSpeaking ? 2.6 : 2.3;
      const startThreshold = Math.max(minNearFieldRms, this.noiseFloor * snrMultiplier);

      // Permissive consonant check for post-RNNoise audio so s/sh/f/th starts are never clipped
      const isSpeechLike =
        feat.voiceBandRms >= startThreshold &&
        feat.voiceBandRatio >= (this.aiSpeaking ? 0.30 : 0.28) &&
        feat.zcrHz >= 80 &&
        feat.zcrHz <= 7500;

      if (isSpeechLike) {
        this.onsetScore += 1;
      } else {
        this.updateNoiseFloor(feat.voiceBandRms);
        this.onsetScore = Math.max(0, this.onsetScore - 1);
      }

      const requiredFrames = this.aiSpeaking ? 4 : 3;
      if (this.onsetScore < requiredFrames) return;

      this.onsetScore = 0;
      this.streamingActive = true;
      this.streamingMs = 0;
      this.streamingSilenceMs = 0;
      this.pendingPcmFrames = [];

      const preRoll = this.recentFrames;
      this.recentFrames = [];
      if (preRoll.length > 0) {
        const pcm = downsampleToInt16(preRoll, sampleRate);
        if (pcm.length > 0) this.callbacks.onPcmChunk?.(pcm);
      }
      return;
    }

    this.pendingPcmFrames.push(frame);
    this.streamingMs += FRAME_MS;

    const continueThreshold = Math.max(0.008, this.noiseFloor * 1.9);
    const isActive =
      feat.voiceBandRms >= continueThreshold ||
      feat.broadbandRms >= continueThreshold * 1.25;

    if (isActive) {
      this.streamingSilenceMs = 0;
    } else {
      this.streamingSilenceMs += FRAME_MS;
    }

    if (this.pendingPcmFrames.length >= 2) {
      this.flushPendingPcm(sampleRate);
    }

    if (this.streamingSilenceMs >= STREAM_SILENCE_MS || this.streamingMs >= MAX_UTTERANCE_MS) {
      this.flushPendingPcm(sampleRate);
      this.streamingActive = false;
      this.streamingMs = 0;
      this.streamingSilenceMs = 0;
      this.callbacks.onStreamFinalize?.();
    }
  }

  private updateNoiseFloor(voiceRms: number): void {
    // Track ambient room floor only on low-level non-speech frames
    if (voiceRms < this.noiseFloor) {
      this.noiseFloor += (voiceRms - this.noiseFloor) * 0.08;
    } else if (voiceRms < this.noiseFloor * 2.4) {
      this.noiseFloor += (voiceRms - this.noiseFloor) * 0.025;
    }
    this.noiseFloor = Math.max(0.0025, Math.min(0.03, this.noiseFloor));
  }

  private addFrame(frame: Float32Array, sampleRate: number): void {
    const feat = analyzeFrame(frame, sampleRate);
    // Visual meter reflects voice-band level above ambient floor
    const meterSignal = Math.max(0, feat.voiceBandRms - this.noiseFloor * 1.15);
    this.currentLevel = Math.min(1, meterSignal * 9.5);
    if (this.streamingMode) {
      this.handleStreamingFrame(frame, sampleRate, feat);
      return;
    }
    const recording = this.utterance;

    if (!recording) {
      this.recentFrames.push(frame);
      if (this.recentFrames.length > PRE_ROLL_FRAMES) this.recentFrames.shift();

      const minNearFieldRms = this.aiSpeaking ? 0.038 : 0.016;
      const snrMultiplier = this.aiSpeaking ? 4.2 : 3.2;
      const startThreshold = Math.max(minNearFieldRms, this.noiseFloor * snrMultiplier);

      // Human speech check: strong formant-band ratio + voiced ZCR range (rejects rustle/hiss/clicks)
      const isSpeechLike =
        feat.voiceBandRms >= startThreshold &&
        feat.voiceBandRatio >= (this.aiSpeaking ? 0.54 : 0.48) &&
        feat.zcrHz >= 120 &&
        feat.zcrHz <= (this.aiSpeaking ? 3800 : 4200);

      if (isSpeechLike) {
        this.onsetScore += 1;
      } else {
        this.updateNoiseFloor(feat.voiceBandRms);
        this.onsetScore = Math.max(0, this.onsetScore - 1);
      }

      const requiredFrames = this.aiSpeaking ? START_FRAMES_BARGE_IN : START_FRAMES_IDLE;
      if (this.onsetScore < requiredFrames) return;

      this.onsetScore = 0;
      const id = this.callbacks.onSpeechStart();
      if (id) {
        const preRoll = this.recentFrames;
        this.utterance = {
          id,
          frames: preRoll,
          elapsedMs: 0,
          silenceMs: 0,
          voicedFrames: requiredFrames,
          lastVoicedIndex: preRoll.length - 1,
          nextPreviewMs: FIRST_PREVIEW_MS,
        };
        this.recentFrames = [];
      }
      return;
    }

    recording.frames.push(frame);
    recording.elapsedMs += FRAME_MS;

    const continueThreshold = Math.max(0.011, this.noiseFloor * 2.2);
    const isActiveSpeech =
      feat.voiceBandRms >= continueThreshold &&
      feat.voiceBandRatio >= 0.44 &&
      feat.zcrHz >= 100 &&
      feat.zcrHz <= 4600;

    if (isActiveSpeech) {
      recording.silenceMs = 0;
      recording.voicedFrames += 1;
      recording.lastVoicedIndex = recording.frames.length - 1;
    } else {
      recording.silenceMs += FRAME_MS;
    }

    if (recording.silenceMs >= SILENCE_MS || recording.elapsedMs >= MAX_UTTERANCE_MS) {
      this.utterance = null;
      if (recording.voicedFrames < MIN_UTTERANCE_VOICED_FRAMES) {
        // Brief non-speech transient (cough/bump/rustle) — discard cleanly without calling STT
        this.callbacks.onSpeechCancel?.(recording.id);
        return;
      }
      // Trim excessive trailing silence so Whisper doesn't hallucinate on 900ms of dead air
      const trimEnd = Math.min(
        recording.frames.length,
        recording.lastVoicedIndex + TRAILING_KEEP_FRAMES + 1
      );
      const trimmedFrames = recording.frames.slice(0, trimEnd);
      this.callbacks.onUtteranceReady(recording.id, () => encodeWav(trimmedFrames, sampleRate));
    } else if (
      recording.elapsedMs >= recording.nextPreviewMs &&
      recording.voicedFrames >= 6 &&
      (recording.nextPreviewMs === FIRST_PREVIEW_MS || recording.silenceMs < 240)
    ) {
      recording.nextPreviewMs = recording.elapsedMs + PREVIEW_INTERVAL_MS;
      const trimEnd = Math.min(
        recording.frames.length,
        recording.lastVoicedIndex + Math.ceil(160 / FRAME_MS) + 1
      );
      const previewFrames = recording.frames.slice(0, trimEnd);
      this.callbacks.onInterimAudio(recording.id, () => encodeWav(previewFrames, sampleRate));
    }
  }

  private releaseMicrophone(): void {
    this.muted = true;
    this.cancelCurrentRecording();
    this.processor?.port.close();
    this.processor?.disconnect();
    this.rnnoiseNode?.destroy();
    this.rnnoiseNode?.disconnect();
    this.highpass?.disconnect();
    this.source?.disconnect();
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    if (this.ctx) void this.ctx.close();
    this.processor = null;
    this.rnnoiseNode = null;
    this.highpass = null;
    this.source = null;
    this.stream = null;
    this.ctx = null;
  }

  public dispose(): void {
    this.disposed = true;
    this.releaseMicrophone();
  }
}
