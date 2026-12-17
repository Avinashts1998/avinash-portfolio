import React from "react";
import { motion, useSpring, useTransform, type MotionValue } from "motion/react";

export type NoraOrbMode = "idle" | "listening" | "thinking" | "speaking";

/**
 * Nora's voice orb: a glowing sphere of slowly turning colour blobs. It is the main way to talk
 * to Nora: tap it to speak. It reacts to what is happening:
 * - idle: slow turn and a gentle breath
 * - listening: faster turn, a ripple ring, and it swells with the visitor's voice (level)
 * - thinking: quick swirl
 * - speaking: steady pulse, plus a bump on each spoken word (level)
 * Colour turning is CSS (cheap); size reactions are a spring on `level` (0..1).
 */
const SPIN_SECONDS: Record<NoraOrbMode, [number, number, number]> = {
  idle: [14, 18, 11],
  listening: [5, 6.5, 4],
  thinking: [1.8, 2.4, 1.4],
  speaking: [4, 5, 3.2],
};

const BLOBS = [
  { color: "#2a50ff", pos: "left-[-8%] top-[-6%]", spin: 0, reverse: false },
  { color: "#9b3cff", pos: "right-[-10%] top-[18%]", spin: 1, reverse: true },
  { color: "#14c6ee", pos: "left-[10%] bottom-[-12%]", spin: 2, reverse: false },
  { color: "#ff4fb8", pos: "right-[4%] bottom-[2%]", spin: 0, reverse: true },
] as const;

export default function NoraOrb({
  size,
  mode,
  level,
  label,
  disabled,
  onClick,
}: {
  size: number;
  mode: NoraOrbMode;
  level: MotionValue<number>;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const smooth = useSpring(level, { stiffness: 320, damping: 22, mass: 0.6 });
  const scale = useTransform(smooth, [0, 1], [1, 1.16]);
  const glow = useTransform(smooth, [0, 1], [mode === "idle" ? 0.45 : 0.65, 1]);
  const spins = SPIN_SECONDS[mode];
  const blur = Math.max(5, Math.round(size * 0.1));

  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      initial={false}
      animate={{ width: size, height: size }}
      transition={{ type: "spring", visualDuration: 0.45, bounce: 0.15 }}
      className="relative shrink-0 rounded-full cursor-pointer disabled:cursor-default no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
      style={{ scale }}
    >
      <style>{`
        @keyframes nora-orb-spin { to { transform: rotate(360deg); } }
        @keyframes nora-orb-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.045); } }
        @keyframes nora-orb-ripple { 0% { transform: scale(1); opacity: 0.55; } 100% { transform: scale(1.55); opacity: 0; } }
        .nora-orb-spin { animation: nora-orb-spin linear infinite; }
        .nora-orb-breathe { animation: nora-orb-breathe ease-in-out infinite; }
        .nora-orb-ripple { animation: nora-orb-ripple 1.6s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .nora-orb-spin, .nora-orb-breathe, .nora-orb-ripple { animation: none; }
        }
      `}</style>

      {/* Soft halo behind the orb; brighter while active and with the voice */}
      <motion.span
        aria-hidden="true"
        className="absolute inset-[-28%] rounded-full pointer-events-none"
        style={{
          opacity: glow,
          background: "radial-gradient(circle, rgba(79,107,255,0.55) 0%, rgba(123,60,255,0.28) 45%, transparent 70%)",
          filter: `blur(${Math.round(size * 0.12)}px)`,
        }}
      />

      {/* Listening ripples */}
      {mode === "listening" && (
        <>
          <span aria-hidden="true" className="nora-orb-ripple absolute inset-0 rounded-full border-2 border-[#7aa0ff]/70 pointer-events-none" />
          <span
            aria-hidden="true"
            className="nora-orb-ripple absolute inset-0 rounded-full border-2 border-[#9d7bff]/60 pointer-events-none"
            style={{ animationDelay: "0.8s" }}
          />
        </>
      )}

      {/* The sphere */}
      <span
        aria-hidden="true"
        className="nora-orb-breathe absolute inset-0 rounded-full overflow-hidden bg-[#0a0f2e] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),0_8px_28px_rgba(36,68,240,0.35)]"
        style={{ animationDuration: mode === "speaking" ? "0.9s" : mode === "listening" ? "1.4s" : "4s" }}
      >
        {BLOBS.map((b, i) => (
          <span
            key={i}
            className="nora-orb-spin absolute inset-0"
            style={{ animationDuration: `${spins[b.spin]}s`, animationDirection: b.reverse ? "reverse" : "normal" }}
          >
            <span
              className={`absolute ${b.pos} w-[62%] h-[62%] rounded-full`}
              style={{ background: b.color, filter: `blur(${blur}px)`, opacity: i === 3 ? 0.55 : 0.9 }}
            />
          </span>
        ))}
        {/* Bright core and glassy highlight */}
        <span className="absolute inset-[36%] rounded-full bg-white/10" style={{ filter: `blur(${blur}px)` }} />
        <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_34%_24%,rgba(255,255,255,0.55),rgba(255,255,255,0)_38%)]" />
        <span className="absolute inset-0 rounded-full shadow-[inset_0_-6px_16px_rgba(0,0,0,0.35)]" />
      </span>
    </motion.button>
  );
}
