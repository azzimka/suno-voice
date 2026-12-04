import { useEffect, useRef, useState } from "react";
import { Glass } from "glisse";

interface LiveUserTranscriptProps {
  visible: boolean;
  committedText?: string;
  interimText: string;
  finalText: string;
  previousText: string;
  phase: "listening" | "transcribing" | null;
}

/**
 * Real-time user speech transcription capsule with progressive one-by-one
 * Silk Wipe Sweep reveal from the tail of the line.
 *
 * Even when the STT engine delivers 2-3 words in one packet, the pacemaker
 * glides each word into view individually with stable keys so previously
 * shown words never jump, flash, or re-animate when promoted to final.
 */
export function LiveUserTranscript({
  visible,
  committedText = "",
  interimText,
  finalText,
  previousText,
  phase,
}: LiveUserTranscriptProps) {
  const turnGenRef = useRef(0);
  const prevPhaseRef = useRef<LiveUserTranscriptProps["phase"]>(phase);
  const prevHistoryRef = useRef(previousText);
  const [revealedCount, setRevealedCount] = useState(0);

  const isNewTurn =
    (phase === "listening" && prevPhaseRef.current !== "listening") ||
    previousText !== prevHistoryRef.current;

  if (isNewTurn) {
    turnGenRef.current += 1;
  }
  prevPhaseRef.current = phase;
  prevHistoryRef.current = previousText;

  const committedSource = phase ? committedText.trim() : finalText.trim();
  const tailSource = phase ? interimText.trim() : "";

  const committedWords = committedSource ? committedSource.split(/\s+/).filter(Boolean) : [];
  const tailWords = tailSource ? tailSource.split(/\s+/).filter(Boolean) : [];
  const allWords = tailWords.length > 0 ? [...committedWords, ...tailWords] : committedWords;
  const totalWords = allWords.length;

  const effectiveRevealed = isNewTurn ? 0 : Math.min(revealedCount, totalWords);

  useEffect(() => {
    if (isNewTurn) {
      setRevealedCount(totalWords > 0 ? 1 : 0);
      return;
    }
    if (revealedCount > totalWords) {
      setRevealedCount(totalWords);
      return;
    }
    if (revealedCount >= totalWords) return;

    const backlog = totalWords - revealedCount;
    // First word of a fresh burst reveals immediately; subsequent queued words
    // glide in one-by-one at a silky adaptive cadence.
    const stepMs =
      revealedCount === 0
        ? 0
        : !phase
          ? 65
          : backlog <= 2
            ? 115
            : backlog <= 4
              ? 85
              : 55;

    if (stepMs === 0) {
      setRevealedCount(1);
      return;
    }

    const timer = window.setTimeout(() => {
      setRevealedCount((prev) => Math.min(totalWords, prev + 1));
    }, stepMs);

    return () => window.clearTimeout(timer);
  }, [isNewTurn, phase, revealedCount, totalWords]);

  const isWaitingForWords = Boolean(phase && totalWords === 0);

  if (!visible) return null;
  if (totalWords === 0 && !previousText && !isWaitingForWords) return null;

  const turnGen = turnGenRef.current;
  const visibleWords = allWords.slice(0, effectiveRevealed);

  return (
    <Glass variant="regular" className="sona-user-transcript">
      <span className="sona-user-transcript-label">YOU:</span>
      <div className="sona-user-transcript-lines">
        {previousText ? (
          <p key={previousText} className="sona-user-transcript-previous">
            {previousText}
          </p>
        ) : null}
        <div role="status" aria-label="Your live transcription" aria-live="polite">
          {isWaitingForWords ? (
            <div
              className="sona-user-listening-dots"
              aria-label={phase === "listening" ? "Listening" : "Processing speech"}
            >
              <span />
              <span />
              <span />
            </div>
          ) : visibleWords.length > 0 ? (
            <p className="sona-user-transcript-text" data-interim={Boolean(phase && tailWords.length > 0)}>
              {visibleWords.map((word, idx) => {
                const isCommitted = idx < committedWords.length;
                return (
                  <span
                    key={`${turnGen}-w-${idx}`}
                    className={isCommitted ? "sona-user-word-committed" : "sona-user-word-interim"}
                  >
                    {idx > 0 ? " " : ""}
                    <span className="sona-user-word-wipe">{word}</span>
                  </span>
                );
              })}
            </p>
          ) : null}
        </div>
      </div>
    </Glass>
  );
}
