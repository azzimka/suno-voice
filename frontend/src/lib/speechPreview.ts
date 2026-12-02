/**
 * Zero-latency browser SpeechRecognition preview for real-time user transcription.
 * Displays interim words while speaking; replaced by authoritative Groq Whisper text on send.
 */

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class LiveSpeechPreview {
  private rec: SpeechRecognitionLike | null = null;
  private shouldRun = false;
  private finalSegments = "";
  private onInterim: (text: string) => void;

  constructor(onInterim: (text: string) => void) {
    this.onInterim = onInterim;
  }

  public static isSupported(): boolean {
    return typeof window !== "undefined" && getCtor() !== null;
  }

  public start(): void {
    const Ctor = getCtor();
    if (!Ctor) return;
    this.shouldRun = true;
    this.finalSegments = "";
    if (this.rec) return;

    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (!this.shouldRun) return;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? "";
        if (res.isFinal) {
          this.finalSegments = `${this.finalSegments} ${transcript}`.trim();
        } else {
          interim += transcript;
        }
      }
      const combined = `${this.finalSegments} ${interim}`.trim();
      if (combined) {
        this.onInterim(combined);
      }
    };

    rec.onerror = (ev) => {
      // Non-fatal: Whisper remains authoritative
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        this.shouldRun = false;
      }
    };

    rec.onend = () => {
      this.rec = null;
      if (this.shouldRun) {
        window.setTimeout(() => {
          if (this.shouldRun) this.start();
        }, 180);
      }
    };

    this.rec = rec;
    try {
      rec.start();
    } catch {
      this.rec = null;
    }
  }

  public clearBuffer(): void {
    this.finalSegments = "";
  }

  public stop(): void {
    this.shouldRun = false;
    this.finalSegments = "";
    if (this.rec) {
      const target = this.rec;
      this.rec = null;
      target.onend = null;
      try {
        target.abort();
      } catch {
        // Ignore
      }
    }
  }
}
