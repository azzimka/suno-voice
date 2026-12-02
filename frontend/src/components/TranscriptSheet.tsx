import { memo, useCallback, useEffect, useRef } from "react";
import { Button, Sheet } from "glisse";
import type { ChatMessage } from "../types/voice";

interface TranscriptSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleName: string;
  messages: ChatMessage[];
  onClearHistory: () => Promise<void>;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export const TranscriptSheet = memo(function TranscriptSheet({
  open,
  onOpenChange,
  roleName,
  messages,
  onClearHistory,
}: TranscriptSheetProps) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);
  const prevCountRef = useRef(messages.length);

  const scrollToBottom = useCallback((smooth: boolean) => {
    const scroller = bodyRef.current?.closest<HTMLElement>(".lg-sheet-body");
    if (!scroller) return;
    const target = scroller.scrollHeight;
    if (smooth) {
      scroller.scrollTo({ top: target, behavior: "smooth" });
    } else {
      scroller.scrollTop = target;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      prevCountRef.current = messages.length;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      // Snap synchronously right after Sheet's useEffect calls dialog.showModal()
      // (microtask drains before the browser paints frame 0), plus a rAF safeguard
      // so the transcript is ALWAYS at the very bottom from the first visible pixel.
      let cancelled = false;
      scrollToBottom(false);
      queueMicrotask(() => {
        if (!cancelled) scrollToBottom(false);
      });
      const rafId = window.requestAnimationFrame(() => {
        if (!cancelled) scrollToBottom(false);
      });
      prevCountRef.current = messages.length;
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(rafId);
      };
    }

    if (messages.length > prevCountRef.current) {
      scrollToBottom(true);
    }
    prevCountRef.current = messages.length;
  }, [open, messages.length, scrollToBottom]);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Transcript"
      closeButton
      snapPoints={[0.9]}
      action={
        messages.length > 0 ? (
          <Button destructive size="sm" onClick={() => void onClearHistory()}>
            Clear
          </Button>
        ) : undefined
      }
    >
      <div ref={bodyRef} className="sona-transcript-body">
        <div className="sona-transcript-subtitle" title={roleName}>
          {roleName}
        </div>

        {messages.length === 0 ? (
          <div className="sona-transcript-empty">
            Your conversation history will appear here as you speak.
          </div>
        ) : (
          <ol className="sona-transcript-list">
            {messages.map((msg, idx) => {
              const isUser = msg.role === "user";
              const prevRole = idx > 0 ? messages[idx - 1].role : null;
              const showSender = !isUser && prevRole !== "assistant";
              const timeLabel = formatTime(msg.created_at);

              return (
                <li
                  key={msg.id}
                  className="sona-transcript-row"
                  data-sender={isUser ? "user" : "assistant"}
                >
                  {showSender ? (
                    <span className="sona-transcript-sender">{roleName}</span>
                  ) : null}
                  <div
                    className="sona-transcript-bubble"
                    data-sender={isUser ? "user" : "assistant"}
                  >
                    <p className="sona-transcript-text">{msg.content}</p>
                    {timeLabel ? (
                      <span className="sona-transcript-time">{timeLabel}</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="sona-transcript-spacer" aria-hidden="true" />
      </div>
    </Sheet>
  );
});
