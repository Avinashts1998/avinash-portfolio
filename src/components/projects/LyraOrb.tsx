import React, { useEffect, useRef } from "react";
import { useReducedMotion, type MotionValue } from "motion/react";

export type LyraOrbMode = "dormant" | "idle" | "listening" | "thinking" | "speaking";

/**
 * Lyra's voice wave: a ribbon of thin, braided strands and dots drawn on a canvas. It shows what
 * Lyra is doing; it isn't tappable. It reacts to what is happening:
 * - dormant: before the visitor taps Start; almost flat and barely moving
 * - idle: light colour, almost flat and barely moving, so it stays still in the background between turns
 * - listening: turns the site's primary blue, moves faster and swells with the visitor's voice (level)
 * - thinking: a quicker, tighter ripple
 * - speaking: violet, gliding slowly with the loudness of her voice (level), so her turn reads apart from the visitor's
 * Colour and motion ease between states, so changes never jump.
 */

type RGB = [number, number, number];
type Palette = { edge: RGB; core: RGB };

// [edge colour, centre colour] for each state, per theme.
const DARK: Record<"light" | "blue" | "violet", Palette> = {
  light: { edge: [150, 166, 215], core: [236, 241, 255] },
  blue: { edge: [36, 68, 240], core: [104, 136, 255] },
  violet: { edge: [124, 58, 237], core: [196, 160, 255] },
};
const LIGHT: Record<"light" | "blue" | "violet", Palette> = {
  light: { edge: [170, 180, 210], core: [120, 134, 180] },
  blue: { edge: [36, 68, 240], core: [36, 68, 240] },
  violet: { edge: [139, 92, 246], core: [109, 40, 217] },
};

// How coloured each state is (0 = light, 1 = full colour), which colour (0 = primary blue for
// listening, 1 = violet for Lyra speaking), how tall and how fast.
const TARGET: Record<LyraOrbMode, { blue: number; violet: number; amp: number; speed: number }> = {
  dormant: { blue: 0, violet: 0, amp: 0.05, speed: 0.06 },
  idle: { blue: 0, violet: 0, amp: 0.06, speed: 0.08 },
  listening: { blue: 1, violet: 0, amp: 0.3, speed: 1 },
  thinking: { blue: 0.7, violet: 0.5, amp: 0.3, speed: 2.4 },
  speaking: { blue: 0.9, violet: 1, amp: 0.42, speed: 0.5 },
};

// How the wave follows the voice level. Listening reacts quickly to the visitor's voice;
// while Lyra speaks it glides: slow to rise, slower to settle, and her loudness barely changes the speed.
const FOLLOW = {
  listening: { attack: 1e-6, release: 0.03, speedGain: 1.6, ampGain: 0.7 },
  speaking: { attack: 0.03, release: 0.25, speedGain: 0.3, ampGain: 0.38 },
};

const STRANDS = 16;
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
  const violetGlowRef = useRef<HTMLSpanElement>(null);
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
    const s = { blue: TARGET[modeRef.current].blue, violet: TARGET[modeRef.current].violet, amp: TARGET[modeRef.current].amp, speed: TARGET[modeRef.current].speed, voice: 0, t: 0, speedGain: FOLLOW.listening.speedGain, ampGain: FOLLOW.listening.ampGain };
    let last = performance.now();
    let raf = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = TARGET[modeRef.current];
      const ease = 1 - Math.pow(0.02, dt); // ~ quick but smooth settle
      s.blue = lerp(s.blue, target.blue, ease * 0.9);
      s.violet = lerp(s.violet, target.violet, ease * 0.9);
      s.amp = lerp(s.amp, target.amp, ease);
      s.speed = lerp(s.speed, target.speed, ease);
      const heard = Math.min(1, level.get());
      const follow = modeRef.current === "speaking" ? FOLLOW.speaking : FOLLOW.listening;
      s.voice = lerp(s.voice, heard, 1 - Math.pow(heard > s.voice ? follow.attack : follow.release, dt));
      // The gains themselves ease too, so switching between listening and speaking never jumps.
      s.speedGain = lerp(s.speedGain, follow.speedGain, ease);
      s.ampGain = lerp(s.ampGain, follow.ampGain, ease);
      // Louder voice: taller, faster wave
      if (!reduceMotion) s.t += dt * (s.speed + s.voice * s.speedGain);

      const dark = document.documentElement.classList.contains("dark");
      const pal = dark ? DARK : LIGHT;
      const tint = { edge: mix(pal.blue.edge, pal.violet.edge, s.violet), core: mix(pal.blue.core, pal.violet.core, s.violet) };
      const edge = mix(pal.light.edge, tint.edge, s.blue);
      const core = mix(pal.light.core, tint.core, s.blue);

      if (glowRef.current) glowRef.current.style.opacity = String(0.12 + s.blue * 0.55 + s.voice * 0.3);
      // The glow behind takes the same colour: blue while listening, violet while Lyra speaks
      if (violetGlowRef.current) violetGlowRef.current.style.opacity = String(s.violet);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (w === 0 || h === 0) {
        raf = requestAnimationFrame(draw);
        return;
      }
      ctx.globalCompositeOperation = dark ? "lighter" : "source-over";

      const mid = h / 2;
      const amp = (h / 2) * Math.min(0.96, s.amp + s.voice * s.ampGain);
      const t = s.t;
      const step = Math.max(3, Math.round(w / 140));

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, rgba(edge, 0));
      grad.addColorStop(0.18, rgba(edge, 0.9));
      grad.addColorStop(0.5, rgba(core, 1));
      grad.addColorStop(0.82, rgba(edge, 0.9));
      grad.addColorStop(1, rgba(edge, 0));

      for (let i = 0; i < STRANDS; i++) {
        const u = i / (STRANDS - 1) - 0.5; // -0.5 .. 0.5 across the ribbon
        const phase = u * 2.6;
        const yAt = (x: number) => {
          const nx = x / w;
          // Bell-shaped envelope: calm at the edges, full in the middle
          const env = 0.18 + 0.82 * Math.exp(-Math.pow((nx - 0.5) / 0.24, 2));
          const wave =
            Math.sin(nx * 9.5 + t * 2.1 + phase) * 0.55 +
            Math.sin(nx * 4.2 - t * 1.4 + phase * 0.6) * 0.3 +
            Math.sin(nx * 17 + t * 3.3 - phase * 1.3) * 0.15;
          return mid + amp * env * wave + u * amp * 0.35 * env;
        };

        // Centre strands are brighter; everything brightens with the voice
        const strength = (1 - Math.abs(u) * 1.4) * (1 + s.voice * 0.6);
        if (i % 2 === 0) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += step) {
            const y = yAt(x);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = grad;
          ctx.globalAlpha = Math.max(0.08, 0.5 * strength);
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.fillStyle = grad;
          ctx.globalAlpha = Math.max(0.12, 0.75 * strength);
          for (let x = 0; x <= w; x += step + 1) {
            ctx.fillRect(x, yAt(x) - 0.75, 1.5, 1.5);
          }
        }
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
      {/* Soft glow behind the wave (blue, or violet while Lyra speaks); stronger with the voice */}
      <span
        ref={glowRef}
        aria-hidden="true"
        className="absolute inset-x-[12%] inset-y-[-10%] rounded-full pointer-events-none"
        style={{
          opacity: 0.12,
          filter: "blur(18px)",
        }}
      >
        <span
          className="absolute inset-0 rounded-full"
          style={{ background: "radial-gradient(ellipse at center, rgba(36,68,240,0.55) 0%, rgba(36,68,240,0.18) 45%, transparent 72%)" }}
        />
        <span
          ref={violetGlowRef}
          className="absolute inset-0 rounded-full"
          style={{ opacity: 0, background: "radial-gradient(ellipse at center, rgba(124,58,237,0.6) 0%, rgba(124,58,237,0.2) 45%, transparent 72%)" }}
        />
      </span>
      <canvas ref={canvasRef} aria-hidden="true" className="relative block w-full h-full" />
    </div>
  );
}
