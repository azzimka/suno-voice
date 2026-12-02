/// <reference types="vite/client" />
import microphoneProcessorUrl from "./microphone.worklet.js?url&no-inline";

export type EncodeRecording = () => Promise<Blob>;

interface AudioCaptureCallbacks {
  onSpeechStart: () => string | null;
  onInterimAudio: (turnId: string, encode: EncodeRecording) => void;
  onUtteranceReady: (turnId: string, encode: EncodeRecording) => void;
  onError: (message: string) => void;
}

const FRAME_MS = 20;
const PRE_ROLL_FRAMES = Math.ceil(250 / FRAME_MS);
const START_FRAMES = 5;
const FIRST_PREVIEW_MS = 500;
const SILENCE_MS = 950;
const MAX_UTTERANCE_MS = 28_000;
const WAV_RATE = 16_000;

function rms(frame: Float32Array): number {
  let energy = 0;
  for (const sample of frame) energy += sample * sample;
  return Math.sqrt(energy / frame.length);
}

export async function encodeWav(frames: Float32Array[], sampleRate: number): Promise<Blob> {
  const count = frames.reduce((total, frame) => total + frame.length, 0);
  const offline = new OfflineAudioContext(1, Math.ceil((count * WAV_RATE) / sampleRate), WAV_RATE);
  const input = offline.createBuffer(1, count, sampleRate);
  const channel = input.getChannelData(0);
  let offset = 0;
  for (const frame of frames) {
    channel.set(frame, offset);
    offset += frame.length;
  }

  const source = offline.createBufferSource();
  source.buffer = input;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const data = new ArrayBuffer(44 + samples.length * 2);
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
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return new Blob([data], { type: "audio/wav" });
}

interface Utterance {
  id: string;
  frames: Float32Array[];
  elapsedMs: number;
  silenceMs: number;
  nextPreviewMs: number;
}

export class VoiceAudioCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: AudioWorkletNode | null = null;
  private connecting: Promise<boolean> | null = null;
  private disposed = false;
  private muted = true;
  private aiSpeaking = false;
  private currentLevel = 0;
  private aboveFrames = 0;
  private recentFrames: Float32Array[] = [];
  private utterance: Utterance | null = null;

  constructor(private readonly callbacks: AudioCaptureCallbacks) {}

  private async connect(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onError("Microphone access requires HTTPS or localhost.");
      return false;
    }

    let stream: MediaStream | undefined;
    let ctx: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      for (const track of stream.getAudioTracks()) track.enabled = false;
      ctx = new AudioContext();
      await ctx.audioWorklet.addModule(microphoneProcessorUrl);
      if (this.disposed) {
        for (const track of stream.getTracks()) track.stop();
        void ctx.close();
        return false;
      }

      const source = ctx.createMediaStreamSource(stream);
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
      source.connect(processor);
      // The worklet outputs silence, keeping the graph active without monitoring the mic.
      processor.connect(ctx.destination);
      this.stream = stream;
      this.ctx = ctx;
      this.source = source;
      this.processor = processor;
      return true;
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (ctx) void ctx.close();
      if (!this.disposed) {
        this.callbacks.onError(error instanceof Error ? error.message : "Could not open microphone.");
      }
      return false;
    }
  }

  public async setMuted(muted: boolean, beforeUnmute?: () => Promise<void>): Promise<boolean> {
    if (!muted) {
      if (!this.stream) {
        this.connecting ??= this.connect().finally(() => { this.connecting = null; });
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
  }

  public getInputLevel(): number {
    return this.currentLevel;
  }

  public cancelCurrentRecording(): void {
    this.utterance = null;
    this.recentFrames = [];
    this.aboveFrames = 0;
    this.currentLevel = 0;
  }

  private addFrame(frame: Float32Array, sampleRate: number): void {
    const level = rms(frame);
    this.currentLevel = Math.min(1, level * 7.5);
    const recording = this.utterance;

    if (!recording) {
      this.recentFrames.push(frame);
      if (this.recentFrames.length > PRE_ROLL_FRAMES) this.recentFrames.shift();

      const threshold = this.aiSpeaking ? 0.040 : 0.024;
      this.aboveFrames = level >= threshold ? this.aboveFrames + 1 : 0;
      if (this.aboveFrames < START_FRAMES) return;

      this.aboveFrames = 0;
      const id = this.callbacks.onSpeechStart();
      if (id) {
        this.utterance = {
          id,
          frames: this.recentFrames,
          elapsedMs: 0,
          silenceMs: 0,
          nextPreviewMs: FIRST_PREVIEW_MS,
        };
        this.recentFrames = [];
      }
      return;
    }

    recording.frames.push(frame);
    recording.elapsedMs += FRAME_MS;
    recording.silenceMs = level >= 0.017 ? 0 : recording.silenceMs + FRAME_MS;
    if (recording.silenceMs >= SILENCE_MS || recording.elapsedMs >= MAX_UTTERANCE_MS) {
      this.utterance = null;
      this.callbacks.onUtteranceReady(recording.id, () => encodeWav(recording.frames, sampleRate));
    } else if (
      recording.elapsedMs >= recording.nextPreviewMs &&
      (recording.nextPreviewMs === FIRST_PREVIEW_MS || recording.silenceMs < 200)
    ) {
      recording.nextPreviewMs = recording.elapsedMs + 1000;
      const frames = recording.frames.slice();
      this.callbacks.onInterimAudio(recording.id, () => encodeWav(frames, sampleRate));
    }
  }

  private releaseMicrophone(): void {
    this.muted = true;
    this.cancelCurrentRecording();
    this.processor?.port.close();
    this.processor?.disconnect();
    this.source?.disconnect();
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    if (this.ctx) void this.ctx.close();
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.ctx = null;
  }

  public dispose(): void {
    this.disposed = true;
    this.releaseMicrophone();
  }
}
