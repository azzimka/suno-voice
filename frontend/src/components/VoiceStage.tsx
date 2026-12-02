import { useEffect, useRef } from "react";
import { Button, Glass, Spinner, Toolbar, ToolbarTitle, useSidebar } from "glisse";
import type { ChatSession, VoiceStatus } from "../types/voice";
import { AppleSubtitles } from "./AppleSubtitles";
import { LiveUserTranscript } from "./LiveUserTranscript";
import { VoiceInputDock } from "./VoiceInputDock";
import {
  HistoryIcon,
  MemoryNodesIcon,
  MicOffIcon,
  PlusIcon,
  SlidersIcon,
} from "./icons/CustomGlyphs";

interface VoiceStageProps {
  chat: ChatSession | null;
  status: VoiceStatus;
  connected: boolean;
  micMuted: boolean;
  showAiSubtitles: boolean;
  showUserTranscript: boolean;
  aiSubtitleWords: string[];
  aiSubtitleRevealedCount: number;
  aiSubtitlePrev: string;
  userInterimText: string;
  userFinalText: string;
  memoryCount: number;
  errorBanner: string | null;
  getMicLevel: () => number;
  getAiLevel: () => number;
  onCreateChat: () => void;
  onEditRole: () => void;
  onOpenMemory: () => void;
  onOpenTranscript: () => void;
  onToggleMic: () => void;
  onToggleSubtitles: () => void;
  onToggleUserTranscript: () => void;
  onInterrupt: () => void;
  onSendText: (text: string) => void;
  onDismissError: () => void;
}

const STATUS_LABELS: Record<VoiceStatus, string> = {
  idle: "Ready",
  listening: "Listening",
  transcribing: "Thinking",
  thinking: "Thinking",
  speaking: "Speaking",
};

function SpeakingPillWave({ getAiLevel }: { getAiLevel: () => number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const getAiRef = useRef(getAiLevel);
  getAiRef.current = getAiLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 24;
    const height = 16;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const bars = 5;
    const smoothed = new Float32Array(bars).fill(0.42);
    let rafId = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (now - lastDraw < 32) return;
      lastDraw = now;
      ctx.clearRect(0, 0, width, height);

      const level = Math.max(0.18, Math.min(1, getAiRef.current() * 1.35));
      const t = now * 0.0095;
      const barW = 3;
      const gap = 2;
      const startX = (width - (bars * barW + (bars - 1) * gap)) / 2;

      for (let i = 0; i < bars; i++) {
        // Flowing symmetrical wave ripple across the 5 rounded pills, driven by real AI speech amplitude
        const wave = 0.5 + 0.5 * Math.sin(t + i * 1.15);
        const harmonic = 0.5 + 0.5 * Math.cos(t * 0.72 - i * 1.45);
        const target = Math.min(1, 0.28 + level * (0.42 + 0.52 * wave * 0.7 + 0.3 * harmonic));
        smoothed[i] += (target - smoothed[i]) * 0.32;

        const h = Math.max(5, smoothed[i] * (height - 1));
        const x = startX + i * (barW + gap);
        const y = (height - h) / 2;

        ctx.fillStyle = "#007aff";
        ctx.beginPath();
        ctx.roundRect(x, y, barW, h, barW / 2);
        ctx.fill();
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="sona-speaking-pills" aria-hidden="true" />;
}

function StatusGlyph({
  status,
  micMuted,
  getAiLevel,
}: {
  status: VoiceStatus;
  micMuted: boolean;
  getAiLevel: () => number;
}) {
  if (micMuted && status === "idle") {
    return (
      <span className="sona-status-icon sona-status-icon-muted" aria-hidden="true">
        <MicOffIcon />
      </span>
    );
  }

  if (status === "thinking" || status === "transcribing") {
    return (
      <span className="sona-status-icon sona-status-icon-thinking" aria-hidden="true">
        <Spinner size="sm" aria-label="Thinking" />
      </span>
    );
  }

  if (status === "listening") {
    // Minimal Apple SF Ear with slow, smooth breathing sound arcs
    return (
      <span className="sona-status-icon sona-status-icon-listening" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.6 8.4a4.4 4.4 0 0 1 8.8 0c0 2.5-1.7 3.7-2.4 5.3-.5 1.1-1.3 2-2.6 2-1.2 0-2-.8-2.2-1.8" />
          <path d="M7.9 8.5a2.1 2.1 0 0 1 4.2 0c0 1.2-.8 1.9-1.5 2.6-.5.5-.7 1-.7 1.6" />
          <path className="sona-ear-arc-1" d="M16.1 6.7a4.8 4.8 0 0 1 0 5.4" />
          <path className="sona-ear-arc-2" d="M18.1 5a7.4 7.4 0 0 1 0 8.8" />
        </svg>
      </span>
    );
  }

  if (status === "speaking") {
    return <SpeakingPillWave getAiLevel={getAiLevel} />;
  }

  // Ready state (Set D): calm minimal Apple SF microphone outline
  return (
    <span className="sona-status-icon sona-status-icon-ready" aria-hidden="true">
      <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round">
        <rect x="6.5" y="2.6" width="5" height="8" rx="2.5" />
        <path d="M4.2 8.8a4.8 4.8 0 0 0 9.6 0M9 13.6v2" />
      </svg>
    </span>
  );
}

export function VoiceStage({
  chat,
  status,
  connected,
  micMuted,
  showAiSubtitles,
  showUserTranscript,
  aiSubtitleWords,
  aiSubtitleRevealedCount,
  aiSubtitlePrev,
  userInterimText,
  userFinalText,
  memoryCount,
  errorBanner,
  getMicLevel,
  getAiLevel,
  onCreateChat,
  onEditRole,
  onOpenMemory,
  onOpenTranscript,
  onToggleMic,
  onToggleSubtitles,
  onToggleUserTranscript,
  onInterrupt,
  onSendText,
  onDismissError,
}: VoiceStageProps) {
  const { open: sidebarOpen } = useSidebar();
  const orbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef(status);
  const getMicRef = useRef(getMicLevel);
  const getAiRef = useRef(getAiLevel);

  statusRef.current = status;
  getMicRef.current = getMicLevel;
  getAiRef.current = getAiLevel;

  useEffect(() => {
    if (!chat) return;
    const canvas = orbCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 248;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    let rafId = 0;
    let lastDraw = 0;
    let smooth = 0;

    const renderFrame = (now: number) => {
      ctx.clearRect(0, 0, size, size);

      const st = statusRef.current;
      const energy =
        st === "speaking"
          ? Math.max(0.18, getAiRef.current())
          : st === "listening"
          ? Math.max(0.14, getMicRef.current())
          : st === "thinking" || st === "transcribing"
          ? 0.22 + 0.1 * Math.sin(now * 0.005)
          : 0.04;

      smooth += (energy - smooth) * 0.18;
      const cx = size / 2;
      const cy = size / 2;
      const t = now * 0.0022;

      const palette =
        st === "listening"
          ? ["14, 165, 233", "56, 189, 248"]
          : st === "thinking" || st === "transcribing"
          ? ["99, 102, 241", "139, 92, 246"]
          : ["0, 122, 255", "99, 102, 241"];

      for (let i = 0; i < 3; i++) {
        const baseR = 74 + i * 16 + smooth * (18 + i * 8);
        const pulse =
          st === "idle"
            ? 0
            : Math.sin(t * (1.2 + i * 0.35) + i * 1.4) * (2.5 + smooth * 5);
        const r = Math.min(118, baseR + pulse);
        const alpha = Math.max(0.08, (0.34 - i * 0.08) * (0.5 + smooth * 1.1));

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${palette[i % 2]}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = i === 0 ? 2 : 1.3;
        ctx.stroke();
      }
    };

    // Draw one clean static frame when idle (0 FPS CPU/GPU cost); animate at 30fps only when active
    if (status === "idle") {
      renderFrame(0);
      return;
    }

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (now - lastDraw < 32) return;
      lastDraw = now;
      renderFrame(now);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [chat, status]);

  if (!chat) {
    return (
      <main className="sona-stage">
        <div
          className="sona-toolbar-wrap"
          data-sidebar-collapsed={!sidebarOpen ? "true" : "false"}
        >
          <Toolbar
            aria-label="Sona navigation"
            items={[
              <ToolbarTitle key="title" title="Sona" subtitle="Real-Time Voice AI" />,
            ]}
          />
        </div>
        <div className="sona-stage-body" style={{ paddingBottom: 48 }}>
          <Glass variant="regular" className="sona-empty-card">
            <img src="/sona-logo.png" alt="Sona logo" className="sona-empty-logo" />
            <h1 className="sona-empty-title">Shape who you speak with</h1>
            <p className="sona-empty-desc">
              Define any persona, its qualities, tone, and voice. Sona keeps your context alive
              across the entire conversation with instant Groq speech.
            </p>
            <Button variant="filled" size="lg" icon={<PlusIcon />} onClick={onCreateChat}>
              Create Your First Persona
            </Button>
          </Glass>
        </div>
      </main>
    );
  }

  const voiceLabel = chat.voice.charAt(0).toUpperCase() + chat.voice.slice(1);
  const modelLabel = chat.model.includes("120b") ? "GPT-4" : "Qwen 3.8";

  return (
    <main className="sona-stage">
      <div
        className="sona-toolbar-wrap"
        data-sidebar-collapsed={!sidebarOpen ? "true" : "false"}
      >
        <Toolbar
          aria-label="Active conversation controls"
          items={[
            <ToolbarTitle
              key="title"
              title={chat.role_name}
              subtitle={`${voiceLabel} · ${modelLabel}${connected ? "" : " · Reconnecting"}`}
            />,
            "spacer",
            [
              {
                label: memoryCount > 0 ? `Memory · ${memoryCount}` : "Memory",
                icon: <MemoryNodesIcon />,
                onSelect: onOpenMemory,
              },
              {
                label: "Transcript",
                icon: <HistoryIcon />,
                onSelect: onOpenTranscript,
              },
              {
                label: "Edit Persona",
                icon: <SlidersIcon />,
                onSelect: onEditRole,
              },
            ],
          ]}
        />
      </div>

      <div className="sona-stage-body">
        {errorBanner ? (
          <Glass variant="regular" className="sona-error-banner" role="alert">
            <span>{errorBanner}</span>
            <Button size="sm" onClick={onDismissError}>
              Dismiss
            </Button>
          </Glass>
        ) : null}

        <section className="sona-orb-section" aria-label="Voice presence">
          <div className="sona-orb-frame">
            <canvas ref={orbCanvasRef} className="sona-orb-canvas" aria-hidden="true" />
            <Glass
              variant="clear"
              interactive
              data-glisse-refraction="on"
              className="sona-orb-lens"
              data-active={status !== "idle" ? "true" : "false"}
              role="button"
              tabIndex={0}
              aria-label={
                status === "speaking"
                  ? "Interrupt AI response"
                  : micMuted
                  ? "Unmute microphone"
                  : "Mute microphone"
              }
              onClick={() => {
                if (status === "speaking" || status === "thinking") {
                  onInterrupt();
                } else {
                  onToggleMic();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (status === "speaking" || status === "thinking") onInterrupt();
                  else onToggleMic();
                }
              }}
            >
              <img src="/sona-logo.png" alt="" className="sona-orb-logo" />
            </Glass>
          </div>

          <Glass variant="regular" className="sona-status-pill">
            <StatusGlyph status={status} micMuted={micMuted} getAiLevel={getAiLevel} />
            <span>
              {micMuted && status === "idle"
                ? "Microphone Muted"
                : STATUS_LABELS[status]}
            </span>
          </Glass>
        </section>

        <div className="sona-captions-stack">
          <AppleSubtitles
            visible={showAiSubtitles}
            roleName={chat.role_name}
            words={aiSubtitleWords}
            revealedCount={aiSubtitleRevealedCount}
            previousText={aiSubtitlePrev}
            isSpeaking={status === "speaking"}
          />

          <LiveUserTranscript
            visible={showUserTranscript}
            interimText={userInterimText}
            finalText={userFinalText}
            isListening={status === "listening"}
            isTranscribing={status === "transcribing"}
          />
        </div>
      </div>

      <VoiceInputDock
        status={status}
        micMuted={micMuted}
        showAiSubtitles={showAiSubtitles}
        showUserTranscript={showUserTranscript}
        getMicLevel={getMicLevel}
        getAiLevel={getAiLevel}
        onToggleMic={onToggleMic}
        onToggleSubtitles={onToggleSubtitles}
        onToggleUserTranscript={onToggleUserTranscript}
        onInterrupt={onInterrupt}
        onSendText={onSendText}
      />
    </main>
  );
}
