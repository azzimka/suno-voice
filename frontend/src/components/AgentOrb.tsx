import { memo, useEffect, useMemo, useRef, useState } from "react";

export type AgentState = null | "thinking" | "listening" | "talking";

interface AgentOrbProps {
  colors?: [string, string];
  shadowColor?: string;
  seed?: number;
  agentState?: AgentState;
  getInputVolume?: () => number;
  getOutputVolume?: () => number;
  paused?: boolean;
  className?: string;
}

const VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

// Faithful port of the ElevenLabs UI Orb fragment shader (polar 7-lobe ovals + sharp/smooth
// dual noise rings + Perlin domain flow + 4-stop color ramp) with circular edge feathering.
const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform float uTime;
uniform float uAnimation;
uniform float uOffsets[7];
uniform vec3 uShadowColor;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform float uInputVolume;
uniform float uOutputVolume;
uniform float uOpacity;
uniform sampler2D uPerlinTexture;

in vec2 vUv;
out vec4 fragColor;

const float PI = 3.14159265358979323846;

bool drawOval(
  vec2 polarUv,
  vec2 polarCenter,
  float a,
  float b,
  bool reverseGradient,
  float softness,
  out vec4 color
) {
  vec2 p = polarUv - polarCenter;
  float oval = (p.x * p.x) / (a * a) + (p.y * p.y) / (b * b);
  float edge = smoothstep(1.0, 1.0 - softness, oval);
  if (edge > 0.0) {
    float gradient = reverseGradient
      ? (1.0 - (p.x / a + 1.0) / 2.0)
      : ((p.x / a + 1.0) / 2.0);
    gradient = mix(0.5, gradient, 0.14);
    color = vec4(vec3(gradient), 0.85 * edge);
    return true;
  }
  return false;
}

vec3 colorRamp(float grayscale, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  if (grayscale < 0.33) {
    return mix(c1, c2, grayscale * 3.0);
  } else if (grayscale < 0.66) {
    return mix(c2, c3, (grayscale - 0.33) * 3.0);
  } else {
    return mix(c3, c4, (grayscale - 0.66) * 3.0);
  }
}

vec2 hash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float n = mix(
    mix(dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),
        dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
    mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
        dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
    u.y
  );
  return 0.5 + 0.5 * n;
}

float sharpRing(vec3 decomposed, float time) {
  float ringStart = 1.0;
  float ringWidth = 0.3;
  float noiseScale = 5.0;
  float noise = mix(
    noise2D(vec2(decomposed.x, time) * noiseScale),
    noise2D(vec2(decomposed.y, time) * noiseScale),
    decomposed.z
  );
  noise = (noise - 0.5) * 2.5;
  return ringStart + noise * ringWidth * 1.5;
}

float smoothRing(vec3 decomposed, float time) {
  float ringStart = 0.9;
  float ringWidth = 0.2;
  float noiseScale = 6.0;
  float noise = mix(
    noise2D(vec2(decomposed.x, time) * noiseScale),
    noise2D(vec2(decomposed.y, time) * noiseScale),
    decomposed.z
  );
  noise = (noise - 0.5) * 5.0;
  return ringStart + noise * ringWidth;
}

float flow(vec3 decomposed, float time) {
  return mix(
    texture(uPerlinTexture, vec2(time, decomposed.x / 2.0)).r,
    texture(uPerlinTexture, vec2(time, decomposed.y / 2.0)).r,
    decomposed.z
  );
}

void main() {
  vec2 uv = vUv * 2.0 - 1.0;
  float radius = length(uv);
  float theta = atan(uv.y, uv.x);
  if (theta < 0.0) theta += 2.0 * PI;

  vec3 decomposed = vec3(
    theta / (2.0 * PI),
    mod(theta / (2.0 * PI) + 0.5, 1.0) + 1.0,
    abs(theta / PI - 1.0)
  );

  float flowNoise = flow(decomposed, radius * 0.03 - uAnimation * 0.2) - 0.5;
  theta += flowNoise * mix(0.08, 0.25, uOutputVolume);

  vec4 color = vec4(1.0, 1.0, 1.0, 1.0);

  float originalCenters[7] = float[7](
    0.0, 0.5 * PI, 1.0 * PI, 1.5 * PI, 2.0 * PI, 2.5 * PI, 3.0 * PI
  );
  float centers[7];
  for (int i = 0; i < 7; i++) {
    centers[i] = originalCenters[i] + 0.5 * sin(uTime / 20.0 + uOffsets[i]);
  }

  for (int i = 0; i < 7; i++) {
    float n = texture(uPerlinTexture, vec2(mod(centers[i] + uTime * 0.05, 1.0), 0.5)).r;
    float a = 0.5 + n * 0.3;
    float b = n * mix(3.5, 2.5, uInputVolume);
    bool reverseGradient = (i - 2 * (i / 2)) == 1;

    float distTheta = min(
      abs(theta - centers[i]),
      min(
        abs(theta + 2.0 * PI - centers[i]),
        abs(theta - 2.0 * PI - centers[i])
      )
    );
    float distRadius = radius;
    float softness = 0.6;

    vec4 ovalColor;
    if (drawOval(vec2(distTheta, distRadius), vec2(0.0, 0.0), a, b, reverseGradient, softness, ovalColor)) {
      color.rgb = mix(color.rgb, ovalColor.rgb, ovalColor.a);
      color.a = max(color.a, ovalColor.a);
    }
  }

  float ringRadius1 = sharpRing(decomposed, uTime * 0.1);
  float ringRadius2 = smoothRing(decomposed, uTime * 0.1);

  float inputRadius1 = radius + uInputVolume * 0.2;
  float inputRadius2 = radius + uInputVolume * 0.15;
  float opacity1 = mix(0.2, 0.6, uInputVolume);
  float opacity2 = mix(0.15, 0.45, uInputVolume);

  float ringAlpha1 = (inputRadius2 >= ringRadius1) ? opacity1 : 0.0;
  float ringAlpha2 = smoothstep(ringRadius2 - 0.05, ringRadius2 + 0.05, inputRadius1) * opacity2;
  float totalRingAlpha = max(ringAlpha1, ringAlpha2);

  vec3 ringColor = vec3(1.0);
  color.rgb = 1.0 - (1.0 - color.rgb) * (1.0 - ringColor * totalRingAlpha);

  vec3 color4 = vec3(1.0, 1.0, 1.0);
  float luminance = clamp(color.r, 0.0, 1.0);
  vec3 mapped = colorRamp(luminance, uShadowColor, uColor1, uColor2, color4);

  // Clean anti-aliased circular edge alpha
  float edgeAlpha = 1.0 - smoothstep(0.975, 1.0, radius);
  fragColor = vec4(mapped, edgeAlpha * uOpacity);
}
`;

function splitmix32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return ((t = t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.trim().replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0.6, 0.8, 0.98];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

/**
 * Generates a 256x256 seamless periodic multi-octave Perlin noise texture in memory
 * so the ElevenLabs Orb shader never depends on external CDN assets or Three.js.
 */
function createSeamlessPerlinData(size = 256, seed = 1337): Uint8Array {
  const rng = splitmix32(seed);
  const data = new Uint8Array(size * size * 4);

  function octaveGrid(period: number): Float32Array {
    const gx = new Float32Array(period * period);
    const gy = new Float32Array(period * period);
    for (let i = 0; i < period * period; i++) {
      const angle = rng() * Math.PI * 2;
      gx[i] = Math.cos(angle);
      gy[i] = Math.sin(angle);
    }
    const out = new Float32Array(size * size);
    const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    for (let y = 0; y < size; y++) {
      const py = (y / size) * period;
      const y0 = Math.floor(py) % period;
      const y1 = (y0 + 1) % period;
      const fy = py - Math.floor(py);
      const v = fade(fy);
      for (let x = 0; x < size; x++) {
        const px = (x / size) * period;
        const x0 = Math.floor(px) % period;
        const x1 = (x0 + 1) % period;
        const fx = px - Math.floor(px);
        const u = fade(fx);

        const i00 = y0 * period + x0;
        const i10 = y0 * period + x1;
        const i01 = y1 * period + x0;
        const i11 = y1 * period + x1;

        const n00 = gx[i00] * fx + gy[i00] * fy;
        const n10 = gx[i10] * (fx - 1) + gy[i10] * fy;
        const n01 = gx[i01] * fx + gy[i01] * (fy - 1);
        const n11 = gx[i11] * (fx - 1) + gy[i11] * (fy - 1);

        const nx0 = n00 + u * (n10 - n00);
        const nx1 = n01 + u * (n11 - n01);
        out[y * size + x] = nx0 + v * (nx1 - nx0);
      }
    }
    return out;
  }

  const o1 = octaveGrid(6);
  const o2 = octaveGrid(12);
  const o3 = octaveGrid(24);
  for (let i = 0; i < size * size; i++) {
    const val = 0.5 + 0.5 * (o1[i] * 0.62 + o2[i] * 0.28 + o3[i] * 0.1);
    const byte = Math.max(0, Math.min(255, Math.round(val * 255)));
    const p = i * 4;
    data[p] = byte;
    data[p + 1] = byte;
    data[p + 2] = byte;
    data[p + 3] = 255;
  }
  return data;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Audio-reactive ElevenLabs UI Orb powered by lightweight WebGL2.
 * Syncs with live microphone/speaker volumes and agent states with zero external
 * bundle overhead and full React 19 + Apple Liquid Glass harmony.
 */
export const AgentOrb = memo(function AgentOrb({
  colors = ["#9ED8FA", "#C4B5FD"],
  shadowColor = "#3B6FD8",
  seed = 4242,
  agentState = null,
  getInputVolume,
  getOutputVolume,
  paused = false,
  className,
}: AgentOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fallback, setFallback] = useState(false);

  const agentRef = useRef<AgentState>(agentState);
  const getInRef = useRef(getInputVolume);
  const getOutRef = useRef(getOutputVolume);
  const targetC1Ref = useRef<[number, number, number]>(hexToRgbTuple(colors[0]));
  const targetC2Ref = useRef<[number, number, number]>(hexToRgbTuple(colors[1]));
  const targetShadowRef = useRef<[number, number, number]>(hexToRgbTuple(shadowColor));
  const pausedRef = useRef(paused);

  agentRef.current = agentState;
  getInRef.current = getInputVolume;
  getOutRef.current = getOutputVolume;
  targetC1Ref.current = hexToRgbTuple(colors[0]);
  targetC2Ref.current = hexToRgbTuple(colors[1]);
  targetShadowRef.current = hexToRgbTuple(shadowColor);
  pausedRef.current = paused;

  const offsets = useMemo(() => {
    const rng = splitmix32(seed);
    return new Float32Array(Array.from({ length: 7 }, () => rng() * Math.PI * 2));
  }, [seed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: "low-power",
    });
    if (!gl) {
      setFallback(true);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setFallback(true);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      setFallback(true);
      return;
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    // Seamless Perlin texture
    const texSize = 256;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      texSize,
      texSize,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      createSeamlessPerlinData(texSize, seed)
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.useProgram(program);
    const uTimeLoc = gl.getUniformLocation(program, "uTime");
    const uAnimLoc = gl.getUniformLocation(program, "uAnimation");
    const uOffsetsLoc = gl.getUniformLocation(program, "uOffsets");
    const uShadowLoc = gl.getUniformLocation(program, "uShadowColor");
    const uColor1Loc = gl.getUniformLocation(program, "uColor1");
    const uColor2Loc = gl.getUniformLocation(program, "uColor2");
    const uInLoc = gl.getUniformLocation(program, "uInputVolume");
    const uOutLoc = gl.getUniformLocation(program, "uOutputVolume");
    const uOpacityLoc = gl.getUniformLocation(program, "uOpacity");
    const uTexLoc = gl.getUniformLocation(program, "uPerlinTexture");

    gl.uniform1fv(uOffsetsLoc, offsets);
    gl.uniform1i(uTexLoc, 0);

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let curIn = 0;
    let curOut = 0.28;
    let animSpeed = 0.1;
    let uTime = 0;
    let uAnim = 0.1;
    let uOpacity = 0;
    const c1: [number, number, number] = [...targetC1Ref.current];
    const c2: [number, number, number] = [...targetC2Ref.current];
    const cs: [number, number, number] = [...targetShadowRef.current];

    let rafId = 0;
    let lastNow = 0;

    const renderFrame = (dt: number) => {
      uTime += dt * 0.5;
      if (uOpacity < 1) {
        uOpacity = Math.min(1, uOpacity + dt * 2.4);
      }

      const st = agentRef.current;
      const rawIn = clamp01(getInRef.current?.() ?? 0);
      const rawOut = clamp01(getOutRef.current?.() ?? 0);
      // High-sensitivity perceptual curve so whispers & normal desk voice surge dramatically
      const liveIn = rawIn > 0.008 ? Math.min(1, Math.pow(rawIn, 0.5) * 1.48) : 0;
      const liveOut = rawOut > 0.008 ? Math.min(1, Math.pow(rawOut, 0.5) * 1.48) : 0;

      let targetIn = 0.04;
      let targetOut = 0.2;
      const t = uTime * 2;
      if (st === "listening") {
        // Wide dynamic range: calm at silence (0.06), explodes to 1.0 as you speak
        targetIn = Math.max(0.06, liveIn);
        targetOut = Math.min(1, 0.22 + liveIn * 0.55);
      } else if (st === "talking") {
        // Every spoken AI syllable drives both swirl turbulence & inner rings
        targetOut = Math.max(0.18, liveOut);
        targetIn = Math.min(1, 0.16 + liveOut * 0.82);
      } else if (st === "thinking") {
        const base = 0.34 + 0.1 * Math.sin(t * 1.1);
        const wander = 0.08 * Math.sin(t * 2.4) * Math.sin(t * 0.5 + 1.2);
        targetIn = clamp01(base + wander);
        targetOut = clamp01(0.46 + 0.16 * Math.sin(t * 1.3 + 0.6));
      } else {
        targetIn = Math.max(0.03, liveIn * 0.65);
        targetOut = 0.18 + liveIn * 0.25;
      }

      // Fast snappy attack (0.58) for crisp syllable punch + silky smooth decay (0.17)
      curIn += (targetIn - curIn) * (targetIn > curIn ? 0.58 : 0.17);
      curOut += (targetOut - curOut) * (targetOut > curOut ? 0.62 : 0.18);

      const targetSpeed = 0.14 + Math.pow(Math.max(curIn, curOut), 0.85) * 1.55;
      animSpeed += (targetSpeed - animSpeed) * 0.24;
      uAnim += dt * animSpeed;

      // Subtle tactile physical breath on the orb itself synced to live energy (0 React renders)
      const activeEnergy =
        st === "talking" ? curOut : st === "listening" ? curIn : st === "thinking" ? 0.24 : liveIn * 0.35;
      const pulseScale = 1 + activeEnergy * 0.085;
      canvas.style.transform = `scale(${pulseScale.toFixed(4)})`;

      const tc1 = targetC1Ref.current;
      const tc2 = targetC2Ref.current;
      const tcs = targetShadowRef.current;
      for (let i = 0; i < 3; i++) {
        c1[i] += (tc1[i] - c1[i]) * 0.08;
        c2[i] += (tc2[i] - c2[i]) * 0.08;
        cs[i] += (tcs[i] - cs[i]) * 0.08;
      }

      gl.useProgram(program);
      gl.uniform1f(uTimeLoc, uTime);
      gl.uniform1f(uAnimLoc, uAnim);
      gl.uniform3f(uShadowLoc, cs[0], cs[1], cs[2]);
      gl.uniform3f(uColor1Loc, c1[0], c1[1], c1[2]);
      gl.uniform3f(uColor2Loc, c2[0], c2[1], c2[2]);
      gl.uniform1f(uInLoc, curIn);
      gl.uniform1f(uOutLoc, curOut);
      gl.uniform1f(uOpacityLoc, uOpacity);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    if (reducedMotion) {
      uOpacity = 1;
      renderFrame(0.016);
      return () => {
        ro.disconnect();
        canvas.removeEventListener("webglcontextlost", onContextLost);
        gl.deleteTexture(tex);
        gl.deleteBuffer(vbo);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      };
    }

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (pausedRef.current || document.hidden) {
        lastNow = now;
        return;
      }
      const dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
      lastNow = now;
      renderFrame(dt);
    };
    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      gl.deleteTexture(tex);
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    };
  }, [offsets, seed]);

  if (fallback) {
    return (
      <div
        className={className}
        style={{
          background: `radial-gradient(circle at 35% 30%, ${colors[0]}, ${colors[1]})`,
        }}
        aria-hidden="true"
      />
    );
  }

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
});
