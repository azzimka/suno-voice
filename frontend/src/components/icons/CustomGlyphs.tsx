import type { RoleIconKey } from "../../types/voice";

/**
 * Custom minimal Apple SF-inspired vector glyphs.
 * No explicit width/height or color so Glisse sizes and tints them natively.
 */

export function PlusIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" aria-hidden="true">
      <path d="M10 4.2v11.6M4.2 10h11.6" />
    </svg>
  );
}

export function MicOnIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="7.2" y="2.8" width="5.6" height="9.2" rx="2.8" />
      <path d="M4.6 9.6a5.4 5.4 0 0 0 10.8 0" />
      <path d="M10 15v2.4M7.4 17.4h5.2" />
    </svg>
  );
}

export function MicOffIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7.2 6.8V5.6a2.8 2.8 0 0 1 5.6 0v3.5" />
      <path d="M7.2 9.2a2.8 2.8 0 0 0 4.4 2.3" />
      <path d="M4.6 9.6a5.4 5.4 0 0 0 9.1 3.9" />
      <path d="M10 15v2.4M7.4 17.4h5.2" />
      <path d="M3.4 3.4l13.2 13.2" />
    </svg>
  );
}

export function CaptionsIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.6" y="4.2" width="14.8" height="11.6" rx="3" />
      <path d="M6.2 9.4h4.4M6.2 12.4h7.6M12.6 9.4h1.2" />
    </svg>
  );
}

export function LiveTranscriptIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="7.4" cy="6.6" r="2.6" />
      <path d="M2.8 15.8c.5-2.6 2.3-4.1 4.6-4.1s4.1 1.5 4.6 4.1" />
      <path d="M13.3 7.6a3.4 3.4 0 0 1 0 4.4" />
      <path d="M15.6 5.6a6.2 6.2 0 0 1 0 8.4" />
    </svg>
  );
}

export function MemoryNodesIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="5" r="2" />
      <circle cx="5" cy="14.2" r="2" />
      <circle cx="15" cy="14.2" r="2" />
      <path d="M8.8 6.8l-2.7 5.5M11.2 6.8l2.7 5.5M7 14.2h6" />
    </svg>
  );
}

export function HistoryIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.2 5.4h11.6a1.6 1.6 0 0 1 1.6 1.6v6.2a1.6 1.6 0 0 1-1.6 1.6H9.2l-3.4 2.4v-2.4H4.2a1.6 1.6 0 0 1-1.6-1.6V7a1.6 1.6 0 0 1 1.6-1.6Z" />
      <path d="M6.4 9h7.2M6.4 11.7h4.6" />
    </svg>
  );
}

export function StopSquareIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <rect x="5.5" y="5.5" width="9" height="9" rx="2.2" />
    </svg>
  );
}

export function KeyboardIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.6" y="4.8" width="14.8" height="10.4" rx="2.5" />
      <path d="M5.6 8.2h.8M8.4 8.2h.8M11.2 8.2h.8M14 8.2h.8M6.6 11.8h6.8" />
    </svg>
  );
}

export function SendArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 15.2V4.8M5.6 9.2L10 4.8l4.4 4.4" />
    </svg>
  );
}

export function SlidersIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h3.5M11.5 6H16M4 14h6.5M14.5 14H16" />
      <circle cx="9.5" cy="6" r="1.8" />
      <circle cx="12.5" cy="14" r="1.8" />
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.2 5.8h11.6M8 3.6h4M6 5.8l.7 9.6a1.4 1.4 0 0 0 1.4 1.3h3.8a1.4 1.4 0 0 0 1.4-1.3l.7-9.6" />
    </svg>
  );
}

export function NotebookIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.2" y="2.8" width="11.6" height="14.4" rx="2.2" />
      <path d="M7.2 2.8v14.4M9.6 7h3.8M9.6 10h3.8M9.6 13h2.4" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16.2 10a6.2 6.2 0 1 1-1.6-4.15" />
      <path d="M16.2 4.2v3h-3" />
    </svg>
  );
}

export function ExternalLinkIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.2 4.2h4.6v4.6M15.8 4.2L9.4 10.6" />
      <path d="M14.4 11.4v3a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 14.4V7.2a1.6 1.6 0 0 1 1.6-1.6h3" />
    </svg>
  );
}

export function PlayAudioIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M6.8 5.2a1 1 0 0 1 1.5-.86l7.2 4.8a1 1 0 0 1 0 1.72l-7.2 4.8a1 1 0 0 1-1.5-.86V5.2Z" />
    </svg>
  );
}

export function PauseAudioIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <rect x="5.6" y="4.6" width="3.1" height="10.8" rx="1.2" />
      <rect x="11.3" y="4.6" width="3.1" height="10.8" rx="1.2" />
    </svg>
  );
}

export function VerifiedCheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ width: 13, height: 13 }} aria-hidden="true">
      <path d="M3.5 8.3l2.8 2.8 6.2-6.2" />
    </svg>
  );
}

/* Custom geometric glyphs for user-defined roles */
export function RoleGlyph({ iconKey }: { iconKey: RoleIconKey | string }) {
  switch (iconKey) {
    case "compass":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="10" cy="10" r="7.2" />
          <polygon points="12.9,7.1 11.2,11.2 7.1,12.9 8.8,8.8" fill="currentColor" fillOpacity="0.16" />
        </svg>
      );
    case "prism":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 3.2L16.8 14.8H3.2L10 3.2Z" />
          <path d="M10 3.2v11.6" strokeOpacity="0.45" />
        </svg>
      );
    case "orbit":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" aria-hidden="true">
          <circle cx="10" cy="10" r="2.2" fill="currentColor" />
          <ellipse cx="10" cy="10" rx="7.6" ry="3.2" transform="rotate(-28 10 10)" />
          <ellipse cx="10" cy="10" rx="7.6" ry="3.2" transform="rotate(28 10 10)" strokeOpacity="0.45" />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 2.8l6 2.4v4.6c0 3.6-2.4 6.2-6 7.4-3.6-1.2-6-3.8-6-7.4V5.2l6-2.4Z" />
          <path d="M7.6 10l1.7 1.7 3.2-3.4" />
        </svg>
      );
    case "wave":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true">
          <path d="M2.8 10c1.6 0 2.2-4.6 3.6-4.6S8.4 14.6 10 14.6s2.2-9.2 3.6-9.2 2 4.6 3.6 4.6" />
        </svg>
      );
    case "spark":
    default:
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 2.8l1.6 5.6 5.6 1.6-5.6 1.6-1.6 5.6-1.6-5.6-5.6-1.6 5.6-1.6L10 2.8Z" />
        </svg>
      );
  }
}
