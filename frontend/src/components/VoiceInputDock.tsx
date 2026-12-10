import { useEffect, useRef, useState } from "react";
import { Button, Glass, Input, Toolbar } from "glisse";
import type { VoiceStatus } from "../types/voice";
import {
  CaptionsIcon,
  KeyboardIcon,
  LiveTranscriptIcon,
  MicOffIcon,
  MicOnIcon,
  SendArrowIcon,
  StopSquareIcon,
} from "./icons/CustomGlyphs";

interface VoiceInputDockProps {
  status: VoiceStatus;
  micMuted: boolean;
  showAiSubtitles: boolean;
  showUserTranscript: boolean;
  getMicLevel: () => number;
  getAiLevel: () => number;
  onToggleMic: () => void;
  onToggleSubtitles: () => void;
  onToggleUserTranscript: () => void;
  onInterrupt: () => void;
  onSendText: (text: string) => void;
}

/**
 * Clean real-time speech dock built natively with Glisse Liquid Glass controls
 * and a 60fps zero-rerender canvas audio meter.
 */
export function VoiceInputDock({
  status,
  micMuted,
  showAiSubtitles,
  showUserTranscript,
  getMicLevel,
  getAiLevel,
  onToggleMic,
  onToggleSubtitles,
  onToggleUserTranscript,
  onInterrupt,
  onSendText,
}: VoiceInputDockProps) {
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [draft, setDraft] = useState("");
  const meterRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef(status);
  const mutedRef = useRef(micMuted);
  const getMicRef = useRef(getMicLevel);
  const getAiRef = useRef(getAiLevel);

  statusRef.current = status;
  mutedRef.current = micMuted;
  getMicRef.current = getMicLevel;
  getAiRef.current = getAiLevel;

  useEffect(() => {
    const canvas = meterRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 72;
    const height = 26;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const bars = 9;
    const heights = new Float32Array(bars).fill(0.15);
    let rafId = 0;
    let lastDraw = 0;

    const renderFrame = (t: number) => {
      ctx.clearRect(0, 0, width, height);

      const st = statusRef.current;
      const isMuted = mutedRef.current;
      const level =
        st === "speaking"
          ? Math.max(0.12, getAiRef.current())
          : isMuted
          ? 0
          : getMicRef.current();

      const barW = 4;
      const gap = 4;
      const startX = (width - (bars * barW + (bars - 1) * gap)) / 2;

      for (let i = 0; i < bars; i++) {
        const centerWeight = 1 - Math.abs(i - (bars - 1) / 2) / ((bars - 1) / 2 + 0.5);
        const wave =
          st === "thinking" || st === "transcribing"
            ? 0.25 + 0.28 * Math.sin(t * 0.008 + i * 0.7)
            : level > 0.02
            ? Math.min(1, level * (0.65 + centerWeight * 0.8) + 0.14 * Math.sin(t * 0.015 + i * 1.1))
            : 0.14;

        heights[i] += (wave - heights[i]) * 0.34;
        const h = Math.max(4, heights[i] * (height - 4));
        const x = startX + i * (barW + gap);
        const y = (height - h) / 2;

        ctx.fillStyle =
          st === "speaking"
            ? "#007aff"
            : isMuted
            ? "rgba(15, 23, 42, 0.26)"
            : st === "listening"
            ? "#0284c7"
            : "rgba(15, 23, 42, 0.55)";

        ctx.beginPath();
        ctx.roundRect(x, y, barW, h, 2);
        ctx.fill();
      }
    };

    // Draw one static resting frame when idle & muted (0 FPS CPU cost); animate at 30fps when active
    if (status === "idle" && micMuted) {
      renderFrame(0);
      return;
    }

    const draw = (t: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (t - lastDraw < 32) return;
      lastDraw = t;
      renderFrame(t);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [status, micMuted]);

  const handleSubmitText = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setDraft("");
  };

  const canInterrupt = !micMuted || status !== "idle";

  return (
    <div className="sona-dock-wrap">
      <div className="sona-dock-inner">
        {showKeyboard ? (
          <form
            className="sona-text-fallback"
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmitText();
            }}
          >
            <Input
              aria-label="Type a message"
              placeholder="Type a message to speak with AI..."
              value={draft}
              onValueChange={setDraft}
              clearable
              size="lg"
              style={{ flex: 1, maxWidth: "100%" }}
            />
            <Button
              type="submit"
              variant="filled"
              size="lg"
              icon={<SendArrowIcon />}
              aria-label="Send message"
              disabled={!draft.trim()}
            />
          </form>
        ) : null}

        <div className="sona-dock-row">
          <div className="sona-dock-group">
            <Toolbar
              aria-label="Caption and transcript controls"
              items={[
                [
                  {
                    label: showAiSubtitles ? "AI Subtitles: On (C)" : "AI Subtitles: Off (C)",
                    icon: <CaptionsIcon />,
                    pressed: showAiSubtitles,
                    onSelect: onToggleSubtitles,
                  },
                  {
                    label: showUserTranscript
                      ? "Your Live Text: On (T)"
                      : "Your Live Text: Off (T)",
                    icon: <LiveTranscriptIcon />,
                    pressed: showUserTranscript,
                    onSelect: onToggleUserTranscript,
                  },
                  {
                    label: showKeyboard ? "Hide Keyboard" : "Type Message",
                    icon: <KeyboardIcon />,
                    pressed: showKeyboard,
                    onSelect: () => setShowKeyboard((v) => !v),
                  },
                ],
              ]}
            />

            <Glass variant="regular" className="sona-mic-capsule" aria-hidden="true">
              <canvas ref={meterRef} className="sona-meter-canvas" />
            </Glass>
          </div>

          <div className="sona-dock-group">
            <Button
              variant={micMuted ? "glass" : "filled"}
              destructive={micMuted}
              size="lg"
              icon={micMuted ? <MicOffIcon /> : <MicOnIcon />}
              aria-label={micMuted ? "Unmute microphone (M)" : "Mute microphone (M)"}
              onClick={onToggleMic}
            >
              {micMuted ? "Muted" : "Mic On"}
            </Button>

            <Button
              variant="glass"
              destructive={canInterrupt}
              disabled={!canInterrupt}
              size="lg"
              icon={<StopSquareIcon />}
              aria-label="Stop conversation (Esc)"
              data-sona-tooltip="Stop (Esc)"
              onClick={onInterrupt}
            />
          </div>
        </div>

        <div className="sona-hints-row" aria-hidden="true">
          <span>
            <kbd className="sona-kbd">Space</kbd> Hold to Talk
          </span>
          <span>
            <kbd className="sona-kbd">M</kbd> Mic
          </span>
          <span>
            <kbd className="sona-kbd">C</kbd> AI Subtitles
          </span>
          <span>
            <kbd className="sona-kbd">T</kbd> Your Live Text
          </span>
          <span>Speak anytime to interrupt</span>
        </div>
      </div>
    </div>
  );
}
