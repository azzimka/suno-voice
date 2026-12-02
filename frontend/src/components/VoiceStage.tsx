import { useEffect, useRef } from "react";
import { Button, Glass, Toolbar, ToolbarTitle, useSidebar } from "glisse";
import type { ChatSession, VoiceStatus } from "../types/voice";
import { AppleSubtitles } from "./AppleSubtitles";
import { LiveUserTranscript } from "./LiveUserTranscript";
import { VoiceInputDock } from "./VoiceInputDock";
import {
  HistoryIcon,
  MemoryNodesIcon,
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
  transcribing: "Transcribing",
  thinking: "Thinking",
  speaking: "Speaking",
};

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
    let smooth = 0;

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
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

      smooth += (energy - smooth) * 0.14;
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
        const pulse = Math.sin(t * (1.2 + i * 0.35) + i * 1.4) * (2.5 + smooth * 5);
        const r = Math.min(118, baseR + pulse);
        const alpha = Math.max(0.08, (0.34 - i * 0.08) * (0.5 + smooth * 1.1));

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${palette[i % 2]}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = i === 0 ? 2 : 1.3;
        ctx.stroke();
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [chat]);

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
            <span className="sona-status-dot" data-status={status} />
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
