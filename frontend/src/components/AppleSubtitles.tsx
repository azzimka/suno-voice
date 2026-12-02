import { Glass } from "glisse";

interface AppleSubtitlesProps {
  visible: boolean;
  roleName: string;
  words: string[];
  revealedCount: number;
  previousText: string;
  isSpeaking: boolean;
}

/**
 * Apple-style Live Subtitles capsule.
 * Words reveal smoothly one-by-one in lockstep with the Web Audio speech clock.
 */
export function AppleSubtitles({
  visible,
  roleName,
  words,
  revealedCount,
  previousText,
  isSpeaking,
}: AppleSubtitlesProps) {
  if (!visible || (words.length === 0 && !previousText)) return null;

  const shownWords = words.slice(0, Math.max(0, revealedCount));
  if (shownWords.length === 0 && !previousText) return null;

  return (
    <Glass
      variant="clear"
      data-glisse-refraction="on"
      className="sona-ai-subtitles"
      role="region"
      aria-label="AI Subtitles"
      aria-live="polite"
      aria-atomic="false"
    >
      <div className="sona-ai-subtitles-meta">
        <span>{roleName}</span>
        <span>{isSpeaking ? "Speaking" : "Caption"}</span>
      </div>
      {previousText ? (
        <p className="sona-ai-subtitles-prev">{previousText}</p>
      ) : null}
      {shownWords.length > 0 ? (
        <p className="sona-ai-subtitles-text">
          {shownWords.map((word, idx) => (
            <span key={`${idx}-${word}`} className="sona-word-reveal">
              {idx > 0 ? " " : ""}
              {word}
            </span>
          ))}
        </p>
      ) : null}
    </Glass>
  );
}
