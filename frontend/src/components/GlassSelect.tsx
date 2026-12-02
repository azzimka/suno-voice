import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface GlassSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface GlassSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: GlassSelectOption[];
  "aria-label": string;
  style?: React.CSSProperties;
  renderOptionAction?: (option: GlassSelectOption) => React.ReactNode;
  onOpenChange?: (open: boolean) => void;
}

function ChevronDownIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="sona-select-chevron"
      data-open={open ? "true" : "false"}
    >
      <path d="M4.2 6.2L8 10l3.8-3.8" />
    </svg>
  );
}

function CheckMarkIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="sona-select-check"
    >
      <path d="M3.5 8.4l3 3 6-6.4" />
    </svg>
  );
}

/**
 * Custom Apple Liquid Glass dropdown built on Glisse Glass.
 * - Vertically centered text + single animated chevron
 * - Opens downward by default; flips upward automatically if viewport space below is tight
 * - Supports optional per-row trailing action (e.g. inline voice Play/Pause preview)
 */
export function GlassSelect({
  value,
  onValueChange,
  options,
  "aria-label": ariaLabel,
  style,
  renderOptionAction,
  onOpenChange,
}: GlassSelectProps) {
  const [open, setOpenState] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    direction: "down" | "up";
    maxHeight: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionsRef = useRef(options);
  const hasActionRef = useRef(Boolean(renderOptionAction));
  const listId = useId();

  optionsRef.current = options;
  hasActionRef.current = Boolean(renderOptionAction);

  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setOpenState((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        if (resolved !== prev) onOpenChange?.(resolved);
        return resolved;
      });
    },
    [onOpenChange]
  );

  const selected = options.find((o) => o.value === value) ?? options[0];

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const opts = optionsRef.current;
    const rect = el.getBoundingClientRect();
    const hasSublabels = opts.some((o) => Boolean(o.sublabel));
    const itemHeight = hasSublabels ? 52 : 38;
    const menuPadding = 12;
    const estimatedHeight = Math.min(340, opts.length * itemHeight + menuPadding);
    const gap = 6;
    const margin = 14;
    const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;

    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const available = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(328, available - menuPadding));
    const minMenuWidth = hasActionRef.current ? 268 : 186;
    const width = Math.min(window.innerWidth - 24, Math.max(rect.width, minMenuWidth));
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const nextTop = openUp ? undefined : rect.bottom + gap;
    const nextBottom = openUp ? window.innerHeight - rect.top + gap : undefined;
    const nextDir: "down" | "up" = openUp ? "up" : "down";

    setCoords((prev) => {
      if (
        prev &&
        prev.left === left &&
        prev.width === width &&
        prev.top === nextTop &&
        prev.bottom === nextBottom &&
        prev.direction === nextDir &&
        prev.maxHeight === maxHeight
      ) {
        return prev;
      }
      return {
        left,
        width,
        top: nextTop,
        bottom: nextBottom,
        direction: nextDir,
        maxHeight,
      };
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = Math.max(
      0,
      optionsRef.current.findIndex((o) => o.value === value)
    );
    setActiveIndex(idx);
  }, [open, value, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % options.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + options.length) % options.length);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = options[activeIndex];
        if (opt) {
          onValueChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const onReposition = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      updatePosition();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, options, activeIndex, onValueChange, updatePosition, setOpen]);

  const portalTarget =
    (triggerRef.current?.closest("dialog") as HTMLElement | null) ?? document.body;

  return (
    <div className="sona-select-wrap" style={style}>
      <div
        className="sona-select-trigger-glass"
        data-open={open ? "true" : "false"}
      >
        <button
          ref={triggerRef}
          type="button"
          className="sona-select-trigger"
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="sona-select-value">{selected?.label ?? ""}</span>
          <ChevronDownIcon open={open} />
        </button>
      </div>

      {open && coords
        ? createPortal(
            <div
              ref={menuRef}
              className="sona-select-portal"
              data-direction={coords.direction}
              style={{
                left: coords.left,
                width: coords.width,
                top: coords.top,
                bottom: coords.bottom,
              }}
            >
              <div className="sona-select-menu">
                <div
                  id={listId}
                  role="listbox"
                  aria-label={ariaLabel}
                  className="sona-select-listbox"
                  style={{ maxHeight: coords.maxHeight }}
                >
                  {options.map((opt, idx) => {
                    const isSelected = opt.value === value;
                    const isActive = idx === activeIndex;
                    return (
                      <div
                        key={opt.value}
                        role="option"
                        aria-selected={isSelected}
                        className="sona-select-option"
                        data-selected={isSelected ? "true" : "false"}
                        data-active={isActive ? "true" : "false"}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          onValueChange(opt.value);
                          setOpen(false);
                          triggerRef.current?.focus();
                        }}
                      >
                        <span className="sona-select-option-main">
                          <span className="sona-select-option-label-row">
                            <span className="sona-select-option-label">{opt.label}</span>
                            {isSelected ? <CheckMarkIcon /> : null}
                          </span>
                          {opt.sublabel ? (
                            <span className="sona-select-option-sub">{opt.sublabel}</span>
                          ) : null}
                        </span>

                        {renderOptionAction ? (
                          <div
                            className="sona-select-option-trailing"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {renderOptionAction(opt)}
                          </div>
                        ) : !isSelected ? (
                          <span className="sona-select-check-spacer" />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>,
            portalTarget
          )
        : null}
    </div>
  );
}
