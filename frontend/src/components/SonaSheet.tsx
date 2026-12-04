import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

interface SonaSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  action?: ReactNode;
  scrollRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/**
 * Lightweight pure-CSS bottom sheet with 100% native browser momentum scrolling.
 * Zero JS touchmove listeners, zero spring rAF loops, zero backdrop-filter repaints.
 */
export function SonaSheet({
  open,
  onOpenChange,
  title,
  action,
  scrollRef,
  children,
}: SonaSheetProps) {
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setVisible(false);
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, 230);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Let a nested confirmation <dialog open> handle Escape first
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!rendered) return null;

  return createPortal(
    <div
      className="sona-native-sheet-root"
      data-open={visible ? "true" : "false"}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="sona-native-sheet-backdrop"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />
      <div className="sona-native-sheet-panel">
        <header className="sona-native-sheet-header">
          <button
            type="button"
            className="sona-native-sheet-close"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
          >
            <svg
              viewBox="0 0 16 16"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
            </svg>
          </button>

          <h2 className="sona-native-sheet-title">{title}</h2>

          <div className="sona-native-sheet-action">{action}</div>
        </header>

        <div ref={scrollRef} className="sona-native-sheet-scroll">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
