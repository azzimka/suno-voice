import { useEffect, useState } from "react";
import { Glass } from "glisse";

interface AppleSubtitlesProps {
  visible: boolean;
  roleName: string;
  words: string[];
  revealedCount: number;
  previousText: string;
  isThinking: boolean;
  isSpeaking: boolean;
}

/**
 * Apple-style Clear Glass Live Subtitles capsule.
 * Stays mounted during thinking with an animated "Thinking..." indicator
 * and seamlessly reveals spoken words one-by-one in lockstep with audio playback.
 */
export function AppleSubtitles({
  visible,
  roleName,
  words,
  revealedCount,
  previousText,
  isThinking,
  isSpeaking,
}: AppleSubtitlesProps) {
  const [copied, setCopied] = useState(false);

  const shownWords = words.slice(0, Math.max(0, revealedCount));
  const showThinking = isThinking || (isSpeaking && shownWords.length === 0);
  const fullShownText = shownWords.join(" ").trim();

  useEffect(() => {
    setCopied(false);
  }, [fullShownText]);

  if (!visible) return null;
  if (!showThinking && shownWords.length === 0 && !previousText) return null;

  const badgeText = showThinking ? "Thinking" : isSpeaking ? "Speaking" : "Caption";
  const canCopy = !showThinking && !isSpeaking && Boolean(fullShownText);

  const handleCopy = () => {
    if (!fullShownText || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(fullShownText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };

  return (
    <Glass
      variant="regular"
      className="sona-ai-subtitles"
      role="region"
      aria-label="AI Subtitles"
      aria-live="polite"
      aria-atomic="false"
    >
      <div className="sona-ai-subtitles-meta">
        <span>{roleName}</span>
        <span className="sona-ai-subtitles-meta-right">
          {canCopy ? (
            <button
              type="button"
              className="sona-caption-copy-btn"
              data-copied={copied ? "true" : "false"}
              aria-label="Copy AI reply"
              onClick={handleCopy}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          ) : null}
          <span>{badgeText}</span>
        </span>
      </div>

      {showThinking ? (
        <div className="sona-thinking-row">
          <span className="sona-thinking-glyph" aria-hidden="true">
            <svg viewBox="0 0 22 22" fill="currentColor">
              <g className="sona-thinking-grid">
                <circle cx="7" cy="7" r="2.1" />
                <circle cx="15" cy="7" r="2.1" fillOpacity="0.36" />
                <circle cx="15" cy="15" r="2.1" />
                <circle cx="7" cy="15" r="2.1" fillOpacity="0.36" />
              </g>
            </svg>
          </span>
          <span className="sona-thinking-text">Thinking...</span>
        </div>
      ) : (
        <>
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
        </>
      )}
    </Glass>
  );
}
