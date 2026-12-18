import React, { useEffect, useRef } from "react";
import { useReducedMotion, type MotionValue } from "motion/react";

export type LyraOrbMode = "dormant" | "idle" | "listening" | "thinking" | "speaking";

/**
 * Lyra's voice bars: a row of rounded bars, mirrored around the centre line, drawn on a canvas.
 * They show what Lyra is doing; they aren't tappable. They react to what is happening:
 * - dormant: before the visitor taps Start; a row of small, still dots
 * - idle: light colour, a slow gentle breathing between turns
 * - listening: turns the site's primary blue and rises with the visitor's voice (level)
 * - thinking: a soft pulse travels along the bars
 * - speaking: soft blue, the bars rise and fall with the loudness of her voice (level)
 * Colour and motion ease between states, so changes never jump.
 */

type RGB = [number, number, number];
type Palette = { edge: RGB; core: RGB };

// [edge colour, centre colour] for each state, per theme.
const DARK: Record<"light" | "blue", Palette> = {
  light: { edge: [150, 166, 215], core: [236, 241, 255] },
  blue: { edge: [36, 68, 240], core: [104, 136, 255] },
};
const LIGHT: Record<"light" | "blue", Palette> = {
  light: { edge: [170, 180, 210], core: [120, 134, 180] },
  blue: { edge: [36, 68, 240], core: [36, 68, 240] },
};

// How blue each state is (0 = light, 1 = primary blue), how tall and how fast.
const TARGET: Record<LyraOrbMode, { blue: number; amp: number; speed: number }> = {
  dormant: { blue: 0, amp: 0.04, speed: 0.25 },
  idle: { blue: 0, amp: 0.12, speed: 0.45 },
  listening: { blue: 1, amp: 0.16, speed: 1.1 },
  thinking: { blue: 0.7, amp: 0.5, speed: 1 },
  speaking: { blue: 0.75, amp: 0.22, speed: 0.9 },
};

// How the wave follows the voice level. Listening reacts quickly to the visitor's voice;
// while Lyra speaks it glides: slow to rise, slower to settle, and her loudness barely changes the speed.
const FOLLOW = {
  listening: { attack: 1e-4, release: 0.05, speedGain: 1.2, ampGain: 0.8 },
  speaking: { attack: 0.02, release: 0.2, speedGain: 0.5, ampGain: 0.7 },
};

const BARS = 29;
const BAR_WIDTH = 5;
const BAR_GAP = 5;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export default function LyraOrb({
  size,
  mode,
  level,
}: {
  /** Height of the wave in px; it fills the available width. */
  size: number;
  mode: LyraOrbMode;
  level: MotionValue<number>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // Eased state, so colour and motion glide between modes
    const s = { blue: TARGET[modeRef.current].blue, amp: TARGET[modeRef.current].amp, speed: TARGET[modeRef.current].speed, voice: 0, t: 0, speedGain: FOLLOW.listening.speedGain, ampGain: FOLLOW.listening.ampGain };
    let think = modeRef.current === "thinking" ? 1 : 0;
    const heights = new Float32Array(BARS); // each bar's current height, 0..1, eased frame to frame
    let last = performance.now();
    let raf = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = TARGET[modeRef.current];
      const ease = 1 - Math.pow(0.02, dt); // ~ quick but smooth settle
      s.blue = lerp(s.blue, target.blue, ease * 0.9);
      s.amp = lerp(s.amp, target.amp, ease);
      s.speed = lerp(s.speed, target.speed, ease);
      const heard = Math.min(1, level.get());
      const follow = modeRef.current === "speaking" ? FOLLOW.speaking : FOLLOW.listening;
      s.voice = lerp(s.voice, heard, 1 - Math.pow(heard > s.voice ? follow.attack : follow.release, dt));
      // The gains themselves ease too, so switching between listening and speaking never jumps.
      s.speedGain = lerp(s.speedGain, follow.speedGain, ease);
      s.ampGain = lerp(s.ampGain, follow.ampGain, ease);
      think = lerp(think, modeRef.current === "thinking" ? 1 : 0, ease);
      // Louder voice: taller, faster wave
      if (!reduceMotion) s.t += dt * (s.speed + s.voice * s.speedGain);

      const dark = document.documentElement.classList.contains("dark");
      const pal = dark ? DARK : LIGHT;
      const edge = mix(pal.light.edge, pal.blue.edge, s.blue);
      const core = mix(pal.light.core, pal.blue.core, s.blue);

      if (glowRef.current) glowRef.current.style.opacity = String(0.12 + s.blue * 0.55 + s.voice * 0.3);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (w === 0 || h === 0) {
        raf = requestAnimationFrame(draw);
        return;
      }
      ctx.globalCompositeOperation = dark ? "lighter" : "source-over";

      const mid = h / 2;
      const t = s.t;
      const amp = Math.min(1, s.amp + s.voice * s.ampGain);
      const count = Math.max(5, Math.min(BARS, Math.floor((w + BAR_GAP) / (BAR_WIDTH + BAR_GAP))));
      const total = count * BAR_WIDTH + (count - 1) * BAR_GAP;
      const x0 = (w - total) / 2;
      const minH = BAR_WIDTH; // a resting bar is a round dot
      const maxH = h * 0.86;
      // The pulse that travels along the bars while thinking (wraps around past both ends)
      const pulse = ((t * 0.55) % 1.5) - 0.25;
      const glide = 1 - Math.pow(0.0005, dt); // bars glide to their new height

      for (let i = 0; i < count; i++) {
        const u = count === 1 ? 0.5 : i / (count - 1); // 0..1 across the row
        // Taller in the middle, shorter towards the ends
        const env = 0.3 + 0.7 * Math.exp(-Math.pow((u - 0.5) / 0.3, 2));
        // Several slow waves at different rates, so each bar moves on its own but smoothly
        const ripple =
          0.5 +
          0.27 * Math.sin(i * 1.73 + t * 2.3) +
          0.15 * Math.sin(i * 0.61 - t * 1.7) +
          0.08 * Math.sin(i * 2.9 + t * 3.6);
        const voiced = env * ripple * amp;
        const thinking = 0.12 + 0.6 * Math.exp(-Math.pow((u - pulse) / 0.09, 2));
        const target = lerp(voiced, thinking * amp, think);
        heights[i] = reduceMotion ? target : lerp(heights[i], target, glide);

        const bh = minH + (maxH - minH) * Math.max(0, Math.min(1, heights[i]));
        const x = x0 + i * (BAR_WIDTH + BAR_GAP);
        const y = mid - bh / 2;
        const g = ctx.createLinearGradient(0, y, 0, y + bh);
        g.addColorStop(0, rgba(edge, 1));
        g.addColorStop(0.5, rgba(core, 1));
        g.addColorStop(1, rgba(edge, 1));
        ctx.fillStyle = g;
        // Bars fade a little towards the ends of the row
        ctx.globalAlpha = 0.45 + 0.55 * env;
        const r = BAR_WIDTH / 2;
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + BAR_WIDTH, y, x + BAR_WIDTH, y + bh, r);
        ctx.arcTo(x + BAR_WIDTH, y + bh, x, y + bh, r);
        ctx.arcTo(x, y + bh, x, y, r);
        ctx.arcTo(x, y, x + BAR_WIDTH, y, r);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [level, reduceMotion]);

  return (
    // Display only: talking to Lyra is done with the Start / mic button, not by tapping the wave.
    <div
      aria-hidden="true"
      className="relative w-full max-w-[520px] shrink-0 pointer-events-none select-none"
      style={{ height: size }}
    >
      {/* Soft blue glow behind the bars; stronger while listening and with the voice */}
      <span
        ref={glowRef}
        aria-hidden="true"
        className="absolute inset-x-[12%] inset-y-[-10%] rounded-full pointer-events-none"
        style={{
          opacity: 0.12,
          background: "radial-gradient(ellipse at center, rgba(36,68,240,0.55) 0%, rgba(36,68,240,0.18) 45%, transparent 72%)",
          filter: "blur(18px)",
        }}
      />
      <canvas ref={canvasRef} aria-hidden="true" className="relative block w-full h-full" />
    </div>
  );
}
