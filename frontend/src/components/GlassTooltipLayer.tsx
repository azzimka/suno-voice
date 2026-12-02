import { useEffect, useRef, useState } from "react";
import { Glass } from "glisse";

interface TooltipState {
  label: string;
  x: number;
  y: number;
  placement: "top" | "bottom";
}

const TARGET_SELECTOR = ".lg-toolbar-item, .lg-sidebar-trigger, [data-sona-tooltip]";

/**
 * Single non-overlapping Apple Liquid Glass tooltip layer for icon buttons.
 * - Automatically positions below top-bar icons and above bottom-dock icons
 * - Clamps horizontally inside the viewport so edge icons never clip
 * - Suppresses delayed native browser `title` tooltips to avoid duplicates
 */
export function GlassTooltipLayer() {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const showFor = (el: HTMLElement) => {
      // Remove native title so the delayed default browser tooltip never duplicates our Glass tooltip
      if (el.hasAttribute("title")) {
        if (!el.getAttribute("aria-label") && !el.getAttribute("data-sona-tooltip")) {
          el.setAttribute("data-sona-tooltip", el.getAttribute("title") ?? "");
        }
        el.removeAttribute("title");
      }

      const label = (
        el.getAttribute("data-sona-tooltip") ||
        el.getAttribute("aria-label") ||
        ""
      ).trim();
      if (!label) return;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      // Top half of viewport -> tooltip below icon; bottom half -> tooltip above icon
      const placement: "top" | "bottom" =
        rect.top > window.innerHeight * 0.5 ? "top" : "bottom";

      const estHalfWidth = Math.min(130, Math.max(44, label.length * 4.2 + 16));
      const centerX = rect.left + rect.width / 2;
      const clampedX = Math.max(
        12 + estHalfWidth,
        Math.min(window.innerWidth - 12 - estHalfWidth, centerX)
      );

      activeElRef.current = el;
      setTip({
        label,
        x: clampedX,
        y: placement === "top" ? rect.top - 10 : rect.bottom + 10,
        placement,
      });
    };

    const hide = () => {
      activeElRef.current = null;
      setTip(null);
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(TARGET_SELECTOR);
      if (target) {
        if (activeElRef.current !== target) {
          showFor(target);
        }
      } else if (activeElRef.current) {
        hide();
      }
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!activeElRef.current) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (!related || !activeElRef.current.contains(related)) {
        const nextTarget = related?.closest<HTMLElement>(TARGET_SELECTOR);
        if (!nextTarget) hide();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(TARGET_SELECTOR);
      if (target && target.matches(":focus-visible")) {
        showFor(target);
      }
    };

    const onFocusOut = () => hide();
    const onPointerDown = () => hide();

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);

    return () => {
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      className="sona-tooltip-anchor"
      data-placement={tip.placement}
      style={{
        left: tip.x,
        top: tip.y,
      }}
      role="tooltip"
    >
      <Glass variant="regular" className="sona-tooltip-pill">
        {tip.label}
      </Glass>
    </div>
  );
}
