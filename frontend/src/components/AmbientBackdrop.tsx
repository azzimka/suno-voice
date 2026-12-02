import { Component, memo, useEffect, useRef, useState, type ReactNode } from "react";
import { MeshGradient } from "@paper-design/shaders-react";

const MESH_COLORS = ["#ebf6ff", "#9ed8fa", "#d6c7ff", "#e6edff"];

function detectWebGL2(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { powerPreference: "low-power" });
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function StaticMeshFallback() {
  return (
    <div
      data-glisse-backdrop=""
      className="sona-backdrop sona-backdrop-fallback"
      aria-hidden="true"
    />
  );
}

class ShaderErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

/**
 * Paper Shaders MeshGradient backdrop configured with exact screenshot parameters.
 * - Offloaded to GPU with capped pixel budget (minPixelRatio=1, maxPixelCount=1280x720)
 * - Respects prefers-reduced-motion and pauses when tab is hidden
 * - Graceful static CSS gradient fallback if WebGL2 is unavailable
 * - Marked with data-glisse-backdrop="" so Glisse Liquid Glass refracts cleanly
 */
interface AmbientBackdropProps {
  paused?: boolean;
}

export const AmbientBackdrop = memo(function AmbientBackdrop({
  paused = false,
}: AmbientBackdropProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglReady, setWebglReady] = useState<boolean>(() => detectWebGL2());
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );
  const [tabVisible, setTabVisible] = useState<boolean>(() =>
    typeof document !== "undefined" ? !document.hidden : true
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotionChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onMotionChange);

    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      mq.removeEventListener("change", onMotionChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!webglReady) return;
    const canvas = containerRef.current?.querySelector("canvas");
    if (!canvas) return;
    const onLost = (e: Event) => {
      e.preventDefault();
      setWebglReady(false);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, [webglReady]);

  if (!webglReady) {
    return <StaticMeshFallback />;
  }

  return (
    <ShaderErrorBoundary fallback={<StaticMeshFallback />}>
      <div
        ref={containerRef}
        data-glisse-backdrop=""
        className="sona-backdrop"
        aria-hidden="true"
      >
        <MeshGradient
          colors={MESH_COLORS}
          speed={reducedMotion || !tabVisible || paused ? 0 : 1}
          scale={1}
          distortion={0.8}
          swirl={0.1}
          grainMixer={0}
          grainOverlay={0.1}
          offsetX={0}
          offsetY={0}
          rotation={0}
          minPixelRatio={1}
          maxPixelCount={720 * 450}
          webGlContextAttributes={{
            powerPreference: "low-power",
            antialias: false,
          }}
          style={{ width: "100%", height: "100%", display: "block" }}
        />
      </div>
    </ShaderErrorBoundary>
  );
});
