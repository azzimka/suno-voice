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
 * Reveals words progressively as you speak with a minimal "YOU:" prefix.
 */
export function LiveUserTranscript({
  visible,
  interimText,
  finalText,
  previousText,
  phase,
}: LiveUserTranscriptProps) {
  if (!visible) return null;

  const isPlaceholder = Boolean(phase && !interimText);
  const activeText = phase
    ? interimText || (phase === "listening" ? "Listening…" : "Transcribing…")
    : finalText;
  if (!activeText && !previousText) return null;
  const words = isPlaceholder ? [] : activeText.trim().split(/\s+/).filter(Boolean);

  return (
    <Glass
      variant="regular"
      className="sona-user-transcript"
    >
      <span className="sona-user-transcript-label">YOU:</span>
      <div className="sona-user-transcript-lines">
        {previousText && (
          <p key={previousText} className="sona-user-transcript-previous">{previousText}</p>
        )}
        <div role="status" aria-label="Your live transcription" aria-live="polite">
          {activeText && (
            <p className="sona-user-transcript-text" data-interim={Boolean(phase)}>
              {isPlaceholder
                ? activeText
                : words.map((word, idx) => (
                    <span key={`${idx}-${word}`} className="sona-word-reveal">
                      {idx > 0 ? " " : ""}
                      {word}
                    </span>
                  ))}
            </p>
          )}
        </div>
      </div>
    </Glass>
  );
}
