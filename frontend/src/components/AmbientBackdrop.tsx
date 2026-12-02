import { useEffect, useRef } from "react";
import type { VoiceStatus } from "../types/voice";

interface AmbientBackdropProps {
  status: VoiceStatus;
  getEnergy: () => number;
}

/**
 * Rich luminous Apple macOS Tahoe / iOS 26 Light Liquid Glass wallpaper
 * marked with data-glisse-backdrop="" so every Glisse pane physically refracts
 * vibrant coastal sky, liquid aqua, sapphire, lavender, and sunlit pearl ribbons.
 * Runs at a cool ~24fps on a half-res canvas for zero UI lag.
 */
export function AmbientBackdrop({ status, getEnergy }: AmbientBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef<VoiceStatus>(status);
  const getEnergyRef = useRef(getEnergy);

  statusRef.current = status;
  getEnergyRef.current = getEnergy;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const resize = () => {
      const w = Math.max(480, Math.round(window.innerWidth * 0.6));
      const h = Math.max(320, Math.round(window.innerHeight * 0.6));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    resize();
    window.addEventListener("resize", resize);

    let rafId = 0;
    let lastDraw = 0;
    let smoothedEnergy = 0;

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (now - lastDraw < 40) return;
      lastDraw = now;

      const w = canvas.width;
      const h = canvas.height;
      const t = now * 0.00038;
      const rawEnergy = getEnergyRef.current();
      smoothedEnergy += (rawEnergy - smoothedEnergy) * 0.16;
      const s = statusRef.current;
      const boost = 1 + smoothedEnergy * 0.22;

      // 1. Sculpted luminous sky-to-pearl Apple Tahoe base gradient (richer, never flat white)
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, "#cfe6ff");
      base.addColorStop(0.38, "#dce7ff");
      base.addColorStop(0.72, "#e8ddff");
      base.addColorStop(1, "#d2eeff");
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);

      // 2. Saturated liquid-glass chromatic orbs for vivid rim refraction in Glisse
      const orbs = [
        {
          x: w * (0.16 + Math.sin(t * 0.9) * 0.08),
          y: h * (0.2 + Math.cos(t * 0.75) * 0.08),
          r: Math.max(w, h) * 0.52 * boost,
          inner:
            s === "listening"
              ? "rgba(6, 182, 212, 0.62)"
              : "rgba(56, 189, 248, 0.58)",
          mid: "rgba(59, 130, 246, 0.24)",
        },
        {
          x: w * (0.84 + Math.cos(t * 0.8) * 0.07),
          y: h * (0.24 + Math.sin(t * 0.95) * 0.08),
          r: Math.max(w, h) * 0.48 * boost,
          inner:
            s === "thinking" || s === "transcribing"
              ? "rgba(99, 102, 241, 0.62)"
              : "rgba(139, 92, 246, 0.48)",
          mid: "rgba(192, 132, 252, 0.2)",
        },
        {
          x: w * (0.58 + Math.sin(t * 0.65 + 1.1) * 0.1),
          y: h * (0.82 + Math.cos(t * 0.7) * 0.06),
          r: Math.max(w, h) * 0.54,
          inner:
            s === "speaking"
              ? "rgba(37, 99, 235, 0.52)"
              : "rgba(14, 165, 233, 0.44)",
          mid: "rgba(125, 211, 252, 0.2)",
        },
        {
          x: w * (0.24 + Math.cos(t * 0.55 + 2.2) * 0.08),
          y: h * (0.8 + Math.sin(t * 0.8) * 0.07),
          r: Math.max(w, h) * 0.42,
          inner: "rgba(244, 164, 215, 0.44)",
          mid: "rgba(251, 207, 232, 0.16)",
        },
      ];

      for (const orb of orbs) {
        const g = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
        g.addColorStop(0, orb.inner);
        g.addColorStop(0.55, orb.mid);
        g.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      // 3. Flowing translucent liquid-glass wave ribbons (creates crisp optical refraction lines under Glisse)
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const phase = t * (0.9 + i * 0.22) + i * 2.1;
        const yBase = h * (0.3 + i * 0.22);
        const amp = h * (0.075 + smoothedEnergy * 0.035);

        ctx.beginPath();
        ctx.moveTo(0, yBase);
        ctx.bezierCurveTo(
          w * 0.28,
          yBase - Math.sin(phase) * amp * 1.4,
          w * 0.68,
          yBase + Math.cos(phase * 0.9) * amp * 1.4,
          w,
          yBase - Math.sin(phase + 1.2) * amp
        );
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();

        const ribbonGrad = ctx.createLinearGradient(0, yBase - amp, w, yBase + h * 0.35);
        if (i === 0) {
          ribbonGrad.addColorStop(0, "rgba(255, 255, 255, 0.34)");
          ribbonGrad.addColorStop(0.5, "rgba(186, 230, 253, 0.22)");
          ribbonGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        } else if (i === 1) {
          ribbonGrad.addColorStop(0, "rgba(196, 181, 253, 0.26)");
          ribbonGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.28)");
          ribbonGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        } else {
          ribbonGrad.addColorStop(0, "rgba(125, 211, 252, 0.28)");
          ribbonGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.3)");
          ribbonGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        }
        ctx.fillStyle = ribbonGrad;
        ctx.fill();

        // Crisp luminous glass caustic highlight along wave crest
        ctx.beginPath();
        ctx.moveTo(0, yBase);
        ctx.bezierCurveTo(
          w * 0.28,
          yBase - Math.sin(phase) * amp * 1.4,
          w * 0.68,
          yBase + Math.cos(phase * 0.9) * amp * 1.4,
          w,
          yBase - Math.sin(phase + 1.2) * amp
        );
        ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-glisse-backdrop=""
      className="sona-backdrop-canvas"
      aria-hidden="true"
    />
  );
}
