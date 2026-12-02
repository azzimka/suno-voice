import { Glass } from "glisse";

interface LiveUserTranscriptProps {
  visible: boolean;
  interimText: string;
  finalText: string;
  isListening: boolean;
  isTranscribing: boolean;
}

/**
 * Clean real-time user speech transcription capsule.
 * Reveals words progressively as you speak with a minimal "YOU:" prefix.
 */
export function LiveUserTranscript({
  visible,
  interimText,
  finalText,
  isListening,
  isTranscribing,
}: LiveUserTranscriptProps) {
  if (!visible) return null;

  const activeText =
    isListening || isTranscribing
      ? interimText || (isListening ? "Listening..." : finalText)
      : finalText;

  if (!activeText) return null;

  const isPlaceholder = activeText === "Listening...";
  const words = isPlaceholder ? [] : activeText.trim().split(/\s+/).filter(Boolean);

  return (
    <Glass
      variant="regular"
      className="sona-user-transcript"
      role="status"
      aria-label="Your live transcription"
      aria-live="polite"
    >
      <span className="sona-user-transcript-label">YOU:</span>
      <p
        className="sona-user-transcript-text"
        data-interim={isPlaceholder || (isListening && Boolean(interimText)) ? "true" : "false"}
      >
        {isPlaceholder
          ? activeText
          : words.map((word, idx) => (
              <span key={`${idx}-${word}`} className="sona-word-reveal">
                {idx > 0 ? " " : ""}
                {word}
              </span>
            ))}
      </p>
    </Glass>
  );
}
