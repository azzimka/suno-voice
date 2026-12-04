import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Button, Dialog, Sheet } from "glisse";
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
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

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
      setConfirmClearOpen(false);
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      // Snap once on the next frame (avoids multiple forced synchronous layouts
      // during the sheet's opening spring animation on low-end mobile devices).
      const rafId = window.requestAnimationFrame(() => {
        scrollToBottom(false);
      });
      prevCountRef.current = messages.length;
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    }

    if (messages.length > prevCountRef.current) {
      scrollToBottom(true);
    }
    prevCountRef.current = messages.length;
  }, [open, messages.length, scrollToBottom]);

  const handleConfirmClear = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await onClearHistory();
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Transcript"
        closeButton
        snapPoints={[0.9]}
        action={
          messages.length > 0 ? (
            <Button destructive size="sm" onClick={() => setConfirmClearOpen(true)}>
              Clear
            </Button>
          ) : undefined
        }
      >
      <div ref={bodyRef} className="sona-transcript-body" data-lg-no-drag="">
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

      <Dialog
        open={confirmClearOpen}
        onOpenChange={(next) => {
          if (!clearing) setConfirmClearOpen(next);
        }}
        title="Clear transcript?"
        description={`Are you sure you want to delete the conversation history with “${roleName}”? Your saved memory facts will remain intact.`}
        actions={
          <>
            <Button onClick={() => setConfirmClearOpen(false)} disabled={clearing}>
              Cancel
            </Button>
            <Button
              destructive
              loading={clearing}
              onClick={() => void handleConfirmClear()}
            >
              Clear
            </Button>
          </>
        }
      />
    </>
  );
});
