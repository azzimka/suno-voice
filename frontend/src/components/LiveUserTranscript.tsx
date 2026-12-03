import { useEffect, useRef } from "react";
import { Glass } from "glisse";

interface LiveUserTranscriptProps {
  visible: boolean;
  interimText: string;
  finalText: string;
  previousText: string;
  phase: "listening" | "transcribing" | null;
}

/**
 * Clean real-time user speech transcription capsule.
 * Reveals newly spoken words with a Silk Wipe Sweep (left-to-right clip reveal)
 * while keeping already-shown words rock-solid with zero re-blinking.
 */
export function LiveUserTranscript({
  visible,
  interimText,
  finalText,
  previousText,
  phase,
}: LiveUserTranscriptProps) {
  const turnGenRef = useRef(0);
  const prevPhaseRef = useRef<LiveUserTranscriptProps["phase"]>(phase);
  const prevHistoryRef = useRef(previousText);
  const prevWordCountRef = useRef(0);

  // Detect a new spoken turn cleanly so words reset only between turns, never mid-sentence.
  if (
    (phase === "listening" && prevPhaseRef.current !== "listening") ||
    previousText !== prevHistoryRef.current
  ) {
    turnGenRef.current += 1;
    prevWordCountRef.current = 0;
  }
  prevPhaseRef.current = phase;
  prevHistoryRef.current = previousText;

  const isWaitingForWords = Boolean(phase && !interimText.trim());
  const activeText = phase ? interimText.trim() : finalText.trim();
  const words = activeText ? activeText.split(/\s+/).filter(Boolean) : [];

  // Snapshot how many words were already rendered before this update so ONLY newly arrived
  // words receive a gentle left-to-right stagger delay.
  const baseSeenCount = prevWordCountRef.current;

  useEffect(() => {
    prevWordCountRef.current = words.length;
  }, [words.length]);

  if (!visible) return null;
  if (!activeText && !previousText && !isWaitingForWords) return null;

  const turnGen = turnGenRef.current;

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
          ) : activeText ? (
            <p className="sona-user-transcript-text" data-interim={Boolean(phase)}>
              {words.map((word, idx) => {
                const staggerIndex = Math.max(0, idx - baseSeenCount);
                const delayMs = Math.min(260, staggerIndex * 48);
                return (
                  <span key={`${turnGen}-${idx}`}>
                    {idx > 0 ? " " : ""}
                    <span
                      className="sona-user-word-wipe"
                      style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
                    >
                      {word}
                    </span>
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
