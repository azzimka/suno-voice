import { memo, useEffect, useRef, useState } from "react";
import { Button, Glass, Spinner, Toolbar, ToolbarTitle, useSidebar } from "glisse";
import type { ChatSession, VoiceStatus } from "../types/voice";
import { AgentOrb, type AgentState } from "./AgentOrb";
import { AppleSubtitles } from "./AppleSubtitles";
import { LiveUserTranscript } from "./LiveUserTranscript";
import { VoiceInputDock } from "./VoiceInputDock";
import {
  HistoryIcon,
  MemoryNodesIcon,
  MicOffIcon,
  NotebookIcon,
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
  awaitingAiReply: boolean;
  userCommittedText?: string;
  userInterimText: string;
  userFinalText: string;
  previousUserText: string;
  voiceInputPhase: "listening" | "transcribing" | null;
  memoryCount: number;
  notionLinkedTitle?: string;
  notionToast?: string | null;
  overlayOpen?: boolean;
  errorBanner: string | null;
  getMicLevel: () => number;
  getAiLevel: () => number;
  onCreateChat: () => void;
  onEditRole: () => void;
  onOpenNotion: () => void;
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

export const VoiceStage = memo(function VoiceStage({
  chat,
  status,
  connected,
  micMuted,
  showAiSubtitles,
  showUserTranscript,
  aiSubtitleWords,
  aiSubtitleRevealedCount,
  aiSubtitlePrev,
  awaitingAiReply,
  userCommittedText = "",
  userInterimText,
  userFinalText,
  previousUserText,
  voiceInputPhase,
  memoryCount,
  notionLinkedTitle = "",
  notionToast = null,
  overlayOpen = false,
  errorBanner,
  getMicLevel,
  getAiLevel,
  onCreateChat,
  onEditRole,
  onOpenNotion,
  onOpenMemory,
  onOpenTranscript,
  onToggleMic,
  onToggleSubtitles,
  onToggleUserTranscript,
  onInterrupt,
  onSendText,
  onDismissError,
}: VoiceStageProps) {
  const { open: sidebarOpen, isMobile, openMobile, setOpenMobile } = useSidebar();
  const desktopSidebarOpen = sidebarOpen && !isMobile;
  const sessionActive = !micMuted || status !== "idle";
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!sessionActive) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionActive]);

  const timerLabel =
    sessionActive && elapsedSec > 0
      ? `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`
      : null;

  // Anywhere-on-screen horizontal swipe gesture to open/close mobile sidebar cleanly
  useEffect(() => {
    if (!isMobile) return;

    let start: { x: number; y: number; t: number } | null = null;

    const isIgnoredTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(
        target.closest(
          'input, textarea, select, [contenteditable="true"], [role="slider"], dialog[open]'
        )
      );
    };

    const onTouchStart = (e: TouchEvent) => {
      if (overlayOpen || e.touches.length !== 1 || isIgnoredTarget(e.target)) {
        start = null;
        return;
      }
      const touch = e.touches[0];
      start = { x: touch.clientX, y: touch.clientY, t: performance.now() };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 1) {
        start = null;
        return;
      }
      const touch = e.touches[0];
      const dx = Math.abs(touch.clientX - start.x);
      const dy = Math.abs(touch.clientY - start.y);
      // Cancel immediately if user is scrolling vertically
      if (dy > 24 && dy > dx) {
        start = null;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!start || e.changedTouches.length !== 1) {
        start = null;
        return;
      }
      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const dt = performance.now() - start.t;
      start = null;

      if (dt > 650 || Math.abs(dx) < 52 || Math.abs(dx) <= Math.abs(dy) * 1.6) {
        return;
      }

      if (!openMobile && dx > 0) {
        setOpenMobile(true);
      } else if (openMobile && dx < 0) {
        setOpenMobile(false);
      }
    };

    const onTouchCancel = () => {
      start = null;
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [isMobile, openMobile, overlayOpen, setOpenMobile]);

  const orbAgentState: AgentState =
    status === "speaking"
      ? "talking"
      : status === "thinking" || status === "transcribing" || awaitingAiReply
      ? "thinking"
      : status === "listening" || !micMuted
      ? "listening"
      : null;

  const orbColors: [string, string] =
    orbAgentState === "talking"
      ? ["#60A5FA", "#A78BFA"]
      : orbAgentState === "thinking"
      ? ["#818CF8", "#C4B5FD"]
      : orbAgentState === "listening"
      ? ["#7DD3FC", "#A5B4FC"]
      : ["#B6D9FF", "#C4B5FD"];

  if (!chat) {
    return (
      <main className="sona-stage" data-sidebar-open={desktopSidebarOpen ? "true" : "false"}>
        <div className="sona-toolbar-wrap">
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
  const showQuickStarters =
    status === "idle" &&
    !awaitingAiReply &&
    aiSubtitleWords.length === 0 &&
    !userCommittedText &&
    !userInterimText &&
    !userFinalText;

  const quickStarters = notionLinkedTitle
    ? [
        { label: "Quiz me on my notes", prompt: "Quiz me on my notes using active recall." },
        { label: "Explain like I'm 12", prompt: "Explain the main concept from my notes simply, like I'm 12." },
        { label: "Save key takeaway", prompt: "Summarize our key takeaway and save it to my Notion notebook." },
      ]
    : [
        { label: "Active Recall quiz", prompt: "Let's do an active recall session — ask me what I'm studying." },
        { label: "Explain simply", prompt: "Help me understand a tricky concept step by step." },
        { label: "Practice speaking", prompt: "Let's have a natural 2-minute conversation to warm up." },
      ];

  return (
    <main className="sona-stage" data-sidebar-open={desktopSidebarOpen ? "true" : "false"}>
      <div className="sona-toolbar-wrap">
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
                label: notionLinkedTitle
                  ? `Notion · ${notionLinkedTitle}`
                  : "Notion Notebook",
                icon: <NotebookIcon />,
                pressed: Boolean(notionLinkedTitle),
                onSelect: onOpenNotion,
              },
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
        {notionToast ? (
          <button
            type="button"
            className="sona-notion-toast"
            onClick={onOpenNotion}
          >
            <img
              src="/notion-sona.png"
              alt=""
              aria-hidden="true"
              className="sona-notion-toast-logo"
              draggable={false}
            />
            <span>Saved to Notion · {notionToast}</span>
          </button>
        ) : null}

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
            <span
              className="sona-orb-halo"
              data-state={orbAgentState ?? "idle"}
              aria-hidden="true"
            />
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
              <AgentOrb
                className="sona-agent-orb-canvas"
                colors={orbColors}
                shadowColor="#4A7CE8"
                agentState={orbAgentState}
                getInputVolume={getMicLevel}
                getOutputVolume={getAiLevel}
                paused={overlayOpen}
              />
            </Glass>
          </div>

          <Glass variant="regular" className="sona-status-pill">
            <StatusGlyph status={status} micMuted={micMuted} getAiLevel={getAiLevel} />
            <span>
              {micMuted && status === "idle"
                ? "Microphone Muted"
                : STATUS_LABELS[status]}
            </span>
            {timerLabel ? (
              <span className="sona-status-timer" aria-hidden="true">
                {timerLabel}
              </span>
            ) : null}
          </Glass>
        </section>

        {showQuickStarters ? (
          <div className="sona-quick-starters" role="group" aria-label="Quick conversation starters">
            {quickStarters.map((item) => (
              <button
                key={item.label}
                type="button"
                className="sona-quick-chip"
                onClick={() => onSendText(item.prompt)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="sona-captions-stack">
          <AppleSubtitles
            visible={showAiSubtitles}
            roleName={chat.role_name}
            words={aiSubtitleWords}
            revealedCount={aiSubtitleRevealedCount}
            previousText={aiSubtitlePrev}
            isThinking={status === "thinking" || status === "transcribing" || awaitingAiReply}
            isSpeaking={status === "speaking"}
          />

          <LiveUserTranscript
            visible={showUserTranscript}
            committedText={userCommittedText}
            interimText={userInterimText}
            finalText={userFinalText}
            previousText={previousUserText}
            phase={voiceInputPhase}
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
});
