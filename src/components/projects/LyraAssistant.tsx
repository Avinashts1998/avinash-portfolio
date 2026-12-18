import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import { ArrowUp, AudioLines, Square, X } from "lucide-react";
import type { Project } from "../../utils/dataStore";
import { cleanLyraNotes } from "../../utils/lyraNotes";
import { cleanLyraBrief, cleanLyraSections, isLyraEnabled } from "../../utils/lyraKnowledge";
import { useVoiceInput } from "../../utils/useVoiceInput";
import LyraOrb, { type LyraOrbMode } from "./LyraOrb";
import { getLenis } from "../../hooks/useLenis";
import { useLoader } from "../../context/LoaderContext";

/**
 * Lyra: the AI portfolio companion, shown only on project pages. Voice first: a glowing orb in
 * the middle of the window; tap it and speak, and Lyra answers out loud. Visitors can also type.
 * Answers come from /api/lyra, which uses only the project's text and the Lyra notes written in
 * the admin. Spoken answers use the browser's built-in voice. Escape or a click outside closes it.
 */

interface LyraMessage {
  id: number;
  sender: "user" | "lyra";
  text: string;
}

// What Lyra says when the visitor taps Start in Voice mode.
const GREETING =
  "Hi! I'm Lyra, Avinash's AI assistant. I'll help you explore and understand this project. What would you like to know about it?";

// Starter questions shown in Text mode before the first message.
// Example questions that rotate under the status line in Voice mode, once the conversation has started.
const VOICE_HINTS = [
  "Tell me about this project",
  "What problem did it solve?",
  "Who is it for?",
  "What were the key design decisions?",
  "What was the biggest challenge?",
  "How did it turn out?",
];

const TEXT_SUGGESTIONS = [
  "Summarise this project",
  "What problem did it solve?",
  "Who is it for?",
  "What were the key design decisions?",
  "What was the biggest challenge?",
  "What was the outcome?",
];

// ---------- Read-aloud (browser speech) ----------

const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

function speechText(text: string) {
  return text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/[•●]\s*/g, "")
    .replace(/\n+/g, ". ")
    .replace(/\.\s*\./g, ".")
    .trim();
}

// Lyra is a woman's voice. Each device has different voices, so we try the most natural female
// ones first, best to worst, and never pick a voice known to be male.
const FEMALE_VOICES: RegExp[] = [
  // Microsoft's neural voices (Edge on Windows and Mac): the most human-sounding in a browser.
  /\b(ava|jenny|aria|emma|michelle|sonia|libby|natasha|clara|neerja)\b.*(natural|online)/i,
  /(natural|online).*\b(ava|jenny|aria|emma|michelle|sonia|libby|natasha|clara|neerja)\b/i,
  // Apple's enhanced / premium voices (Safari, iPhone, Mac).
  /\b(ava|zoe|samantha|allison|susan|serena|kate|karen|moira|tessa|nicky)\b.*(premium|enhanced)/i,
  // Google's voices in Chrome.
  /google uk english female/i,
  /google us english/i,
  // Standard female voices.
  /\b(samantha|ava|allison|zoe|karen|moira|tessa|serena|kate|victoria|fiona|veena|nicky)\b/i,
  /\b(zira|hazel|susan|heera|catherine|linda)\b/i,
  /female|woman/i,
];
const MALE_VOICES =
  /\b(male|david|mark|guy|andrew|brian|christopher|eric|roger|steffan|ryan|daniel|alex|fred|rishi|aaron|arthur|gordon|george|james|tom|oliver|thomas|william|liam|connor|ravi|prabhat|lee|reed|rocko|grandpa|eddy|ralph|albert|bruce|junior)\b/i;

let cachedVoice: SpeechSynthesisVoice | null = null;

function pickVoice(): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis.getVoices();
  if (cachedVoice && all.includes(cachedVoice)) return cachedVoice;
  const english = all.filter((v) => v.lang?.toLowerCase().startsWith("en"));
  // Prefer US / UK English, then any other English accent.
  const byAccent = (v: SpeechSynthesisVoice) => (/^en[-_](us|gb)/i.test(v.lang) ? 0 : 1);
  for (const pattern of FEMALE_VOICES) {
    const match = english.filter((v) => pattern.test(v.name) && !/\bmale\b/i.test(v.name)).sort((a, b) => byAccent(a) - byAccent(b))[0];
    if (match) return (cachedVoice = match);
  }
  const fallback = english.find((v) => !MALE_VOICES.test(v.name)) || english[0] || null;
  if (fallback && english.length) cachedVoice = fallback;
  return fallback;
}

/** Lyra's greeting, recorded once in a natural Gemini voice. Her answers use the device's voice. */
const GREETING_AUDIO = "/audio/lyra-greeting.wav";

function useSpeech(onWord?: (strength?: number) => void) {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const runRef = useRef(0);
  const onWordRef = useRef(onWord);
  onWordRef.current = onWord;
  // The recorded clip that is playing, and a function that stops its level meter.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopMeterRef = useRef<() => void>(() => {});

  const stopAudio = () => {
    stopMeterRef.current();
    stopMeterRef.current = () => {};
    const a = audioRef.current;
    audioRef.current = null;
    if (a) {
      a.onended = a.onerror = null;
      a.pause();
    }
  };

  const stop = useCallback(() => {
    runRef.current++;
    stopAudio();
    if (canSpeak()) window.speechSynthesis.cancel();
    setSpeakingId(null);
  }, []);

  /** Speaks with the device's own voice, sentence by sentence. */
  const speakWithDevice = (run: number, id: string, text: string) => {
    if (!canSpeak()) {
      setSpeakingId((cur) => (cur === id ? null : cur));
      return;
    }
    window.speechSynthesis.cancel();
    // Speak sentence by sentence: Chrome stops long single utterances after ~15 seconds.
    const chunks = (speechText(text).match(/[^.!?]+[.!?]*/g) || []).map((c) => c.trim()).filter(Boolean);
    if (!chunks.length) return;
    const voice = pickVoice();
    let started = false;
    const finish = () => {
      if (runRef.current !== run) return;
      if (!started) setFailed(true); // ended without ever starting: no audio available
      setSpeakingId((cur) => (cur === id ? null : cur));
    };
    chunks.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      // Gentle and unhurried, a touch brighter than the voice's default.
      u.rate = 0.98;
      u.pitch = 1.04;
      u.onstart = () => {
        started = true;
        onWordRef.current?.();
      };
      // Fires per word in most voices: lets the orb pulse with the speech.
      u.onboundary = () => onWordRef.current?.();
      if (i === chunks.length - 1) u.onend = finish;
      u.onerror = (e) => {
        if (e.error === "interrupted" || e.error === "canceled") return;
        finish();
      };
      window.speechSynthesis.speak(u);
    });
    setSpeakingId(id);
  };

  /** Plays a recorded clip; the wave follows its loudness. Falls back to the device voice if it can't play. */
  const playClip = (run: number, id: string, url: string, text: string) => {
    const audio = new Audio(url);
    audioRef.current = audio;
    let fellBack = false;
    const fallBack = () => {
      if (fellBack || runRef.current !== run) return;
      fellBack = true;
      stopAudio();
      speakWithDevice(run, id, text);
    };
    // Measure how loud she is right now so the wave moves with her voice.
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaElementSource(audio).connect(analyser);
      analyser.connect(ctx.destination);
      const data = new Uint8Array(analyser.fftSize);
      let raf = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        if (rms > 0.02) onWordRef.current?.(Math.min(1, 0.45 + rms * 4));
        raf = requestAnimationFrame(tick);
      };
      audio.onplay = () => {
        void ctx.resume();
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(tick);
      };
      stopMeterRef.current = () => {
        cancelAnimationFrame(raf);
        void ctx.close().catch(() => {});
      };
    } catch {
      audio.onplay = () => onWordRef.current?.();
    }
    audio.onended = () => {
      if (runRef.current !== run) return;
      stopAudio();
      setSpeakingId((cur) => (cur === id ? null : cur));
    };
    audio.onerror = fallBack;
    setSpeakingId(id);
    audio.play().catch(fallBack);
  };

  const speak = useCallback((id: string, text: string, clipUrl?: string) => {
    stopAudio();
    if (canSpeak()) window.speechSynthesis.cancel();
    const run = ++runRef.current;
    setFailed(false);
    if (clipUrl) playClip(run, id, clipUrl, text);
    else speakWithDevice(run, id, text);
  }, []);

  // Voices load asynchronously in some browsers: pick Lyra's voice again once they arrive.
  useEffect(() => {
    if (!canSpeak()) return;
    const synth = window.speechSynthesis;
    const refresh = () => {
      cachedVoice = null;
      pickVoice();
    };
    pickVoice();
    synth.addEventListener?.("voiceschanged", refresh);
    return () => {
      synth.removeEventListener?.("voiceschanged", refresh);
      synth.cancel();
      stopAudio();
    };
  }, []);

  return { speakingId, speak, stop, supported: canSpeak() || typeof Audio !== "undefined", failed };
}

// ---------- Reply formatting (paragraphs, bullets, bold) ----------

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
          <strong key={i} className="font-semibold text-[var(--ink)]">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        )
      )}
    </>
  );
}

function LyraText({ text }: { text: string }) {
  const blocks = text.replace(/^#{1,6}\s+/gm, "").split(/\n{2,}/);
  return (
    <div className="space-y-2.5">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (!lines.length) return null;
        const isList = lines.every((l) => /^\s*[•●\-*]\s+/.test(l)) || lines.filter((l) => /^\s*[•●]\s+/.test(l)).length > 1;
        if (isList) {
          return (
            <ul key={bi} className="space-y-1.5">
              {lines.map((l, li) => (
                <li key={li} className="flex gap-2">
                  <span aria-hidden="true" className="mt-[7px] w-1 h-1 rounded-full bg-[var(--blue)] shrink-0" />
                  <span className="flex-1">
                    <Inline text={l.replace(/^\s*[•●\-*]\s+/, "")} />
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bi}>
            {lines.map((l, li) => (
              <React.Fragment key={li}>
                {li > 0 && <br />}
                <Inline text={l} />
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

// Four centred horizontal lines, short-long-short-long (the Voice tab's vertical lines turned on their side).
function TextLines({ size = 14, strokeWidth = 1.8, className }: { size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M7 5h10M3 10h18M7 15h10M3 20h18" />
    </svg>
  );
}

// A plain, classic microphone: solid capsule, open holder, short stand.
function ClassicMic({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// A small styled tooltip in place of the browser's plain one: a rounded pill that fades in after a short
// hover (mouse) or on keyboard focus, and hides on press. It's visual only: the button keeps its aria-label.
function LyraTip({
  label,
  side = "top",
  children,
}: {
  label?: string;
  side?: "top" | "bottom";
  children: React.ReactNode;
}) {
  const [show, setShow] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const hide = () => {
    window.clearTimeout(timer.current);
    setShow(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span
      className="relative inline-flex"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setShow(true), 350);
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches?.(":focus-visible")) setShow(true);
      }}
      onBlur={hide}
    >
      {children}
      <AnimatePresence>
        {show && label && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 ${side === "top" ? "bottom-full mb-2.5" : "top-full mt-2"}`}
          >
            <motion.span
              initial={{ opacity: 0, y: side === "top" ? 4 : -4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.1 } }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="block whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] leading-none font-sans font-medium bg-black/60 text-white border border-white/10 shadow-[0_6px_20px_rgba(0,0,0,0.3)] backdrop-blur-md"
            >
              {label}
            </motion.span>
          </span>
        )}
      </AnimatePresence>
    </span>
  );
}

// Lyra's icon: a glossy 3D blue orb, lit from the top left, with a small star at its heart.
export function LyraBotIcon({ size = 28 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="shrink-0 overflow-visible">
      <defs>
        {/* Body: bright sky blue where the light hits, deep navy on the shadow side */}
        <radialGradient id={`${id}b`} cx="34%" cy="28%" r="78%">
          <stop offset="0%" stopColor="#9db8ff" />
          <stop offset="32%" stopColor="#4a6bff" />
          <stop offset="68%" stopColor="#2444f0" />
          <stop offset="100%" stopColor="#0d1a78" />
        </radialGradient>
        {/* Bounce light along the lower right rim */}
        <radialGradient id={`${id}r`} cx="72%" cy="80%" r="45%">
          <stop offset="0%" stopColor="#8fb0ff" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#8fb0ff" stopOpacity="0" />
        </radialGradient>
        {/* Glossy highlight */}
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}s`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0a1460" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#0a1460" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Soft contact shadow under the orb */}
      <ellipse cx="20" cy="37.5" rx="12" ry="2.6" fill={`url(#${id}s)`} />
      <circle cx="20" cy="19" r="17" fill={`url(#${id}b)`} />
      <circle cx="20" cy="19" r="17" fill={`url(#${id}r)`} />
      <circle cx="20" cy="19" r="16.6" fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="0.8" />
      <ellipse cx="15.5" cy="10.5" rx="9" ry="5.2" transform="rotate(-24 15.5 10.5)" fill={`url(#${id}h)`} />
      {/* Four-point star */}
      <path
        d="M20 12.5c.7 3.9 2.6 5.8 6.5 6.5-3.9.7-5.8 2.6-6.5 6.5-.7-3.9-2.6-5.8-6.5-6.5 3.9-.7 5.8-2.6 6.5-6.5z"
        fill="#fff"
        style={{ filter: "drop-shadow(0 0 2px rgba(255,255,255,0.7))" }}
      />
    </svg>
  );
}

// ---------- Rotating "Try …" hint in Voice mode ----------

function RotatingHint({ hints, interval = 3200 }: { hints: string[]; interval?: number }) {
  const [i, setI] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const t = window.setInterval(() => setI((n) => (n + 1) % hints.length), interval);
    return () => window.clearInterval(t);
  }, [hints.length, interval]);
  return (
    <p className="relative h-5 overflow-hidden text-[13px] font-sans leading-5 text-neutral-500 dark:text-neutral-400">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={i}
          initial={{ opacity: 0, y: reduce ? 0 : 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? 0 : -8 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="block truncate"
        >
          Try <span className="text-neutral-800 dark:text-neutral-200">“{hints[i]}”</span>
        </motion.span>
      </AnimatePresence>
    </p>
  );
}

// ---------- Sound wave beside the mic while listening ----------

// Bar heights (px) from the outside in, so the tallest bars sit next to the mic.
const WAVE_BARS = [8, 13, 19, 24, 18];

/**
 * A row of rounded bars that rise and fall slowly and smoothly while Lyra is listening.
 * Each bar has its own slow rhythm; the whole wave also swells a little with the voice (level).
 * "right" mirrors the bars, so both sides grow toward the mic.
 */
function SoundWave({ side, level }: { side: "left" | "right"; level: MotionValue<number> }) {
  const reduceMotion = useReducedMotion();
  const smooth = useSpring(level, { stiffness: 120, damping: 20 });
  const swell = useTransform(smooth, [0, 1], [1, 1.35]);
  const bars = side === "left" ? WAVE_BARS : [...WAVE_BARS].reverse();
  return (
    <motion.span aria-hidden="true" className="flex items-center gap-[5px] h-8" style={{ scaleY: swell }}>
      {bars.map((h, i) => {
        const n = side === "left" ? i : bars.length - 1 - i; // same rhythm for mirrored bars
        return (
          <motion.span
            key={i}
            className="w-[3px] rounded-full bg-[#2444f0] dark:bg-[#7aa0ff]"
            initial={{ height: Math.round(h * 0.35) }}
            animate={
              reduceMotion
                ? { height: Math.round(h * 0.7) }
                : { height: [h * 0.35, h, h * 0.55, h * 0.9, h * 0.35].map(Math.round) }
            }
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 1.8 + n * 0.22, ease: "easeInOut", repeat: Infinity, delay: n * 0.14 }
            }
          />
        );
      })}
    </motion.span>
  );
}

// Frosted glass shared by the chip and the panel.
const GLASS =
  "bg-white/70 dark:bg-[#1c1c20]/65 backdrop-blur-2xl backdrop-saturate-150 border border-white/60 dark:border-white/[0.12]";

// The chip appears as the Lyra icon and expands with its label straight away (no waiting).
// The 3D orb arrives on its own first; once it has settled, the chip slowly opens out with its label.
const CHIP_EXPAND_DELAY_MS = 650;
// The chip waits for the page to finish arriving: the welcome splash lifting away (about 0.75 s)
// and the project page's own entrance (title, text and first images, about 0.9 s).
const PAGE_SETTLE_MS = 700;

// ---------- Main component ----------

function useIsDesktop() {
  const query = "(min-width: 769px)";
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

function useViewportSize() {
  const read = () => ({ w: typeof window !== "undefined" ? window.innerWidth : 1280, h: typeof window !== "undefined" ? window.innerHeight : 800 });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize(read());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

// Opening: the chip first widens evenly to the panel's width, then rises to its full height
// (the bottom edge stays put), then the content fades in. Closing plays it in reverse.
const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;
const CHIP_HEIGHT = 40;

export default function LyraAssistant({
  project,
  visible,
  isMobileNavVisible,
  isDesktopNavVisible,
}: {
  project: Project | undefined;
  /** Hide the launcher (e.g. while a modal or page transition is showing). */
  visible: boolean;
  isMobileNavVisible: boolean;
  isDesktopNavVisible: boolean;
}) {
  const isDesktop = useIsDesktop();
  // Sit just above the navbar while it shows, near the bottom edge when it hides (same as the scroll chip).
  const bottomOffset = isDesktop ? (isDesktopNavVisible ? 88 : 24) : isMobileNavVisible ? 88 : 20;
  const [open, setOpen] = useState(false);
  const [chipExpanded, setChipExpanded] = useState(false);
  const { isLoaded } = useLoader();
  const [pageSettled, setPageSettled] = useState(false);
  // True from opening until the closing animation has finished, so the chip only returns once the panel is back to chip size.
  const [panelMounted, setPanelMounted] = useState(false);
  // The chip returns without its fade-in when the panel has just shrunk back into it.
  const [returningFromPanel, setReturningFromPanel] = useState(false);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const chipWidthRef = useRef(253);
  const viewport = useViewportSize();
  const reduceMotion = useReducedMotion();
  const [messages, setMessages] = useState<LyraMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  // 0..1 "loudness" that drives the orb: the visitor's voice while listening, Lyra's words while speaking.
  const level = useMotionValue(0);
  const { speakingId, speak, stop, supported: speechSupported, failed: speechFailed } = useSpeech((strength = 0.75) =>
    level.set(Math.max(level.get(), strength))
  );
  const sendRef = useRef<(text: string) => void>(() => {});
  // Voice mode opens on a single "Start" button. Start makes Lyra greet the visitor out loud,
  // then it starts listening for their question on its own.
  const [greeted, setGreeted] = useState(false);
  const listenAfterGreetingRef = useRef(false);
  const voice = useVoiceInput({ onFinal: (text) => sendRef.current(text), level });

  // Two ways to use Lyra: Voice (talk and listen, no text) or Text (read and type). Remembered between visits.
  const [mode, setMode] = useState<"voice" | "text">(() => {
    try {
      return localStorage.getItem("lyra_mode") === "text" ? "text" : "voice";
    } catch {
      return "voice";
    }
  });
  // Browsers without speech recognition (Firefox) can only use Text.
  const activeMode = voice.supported ? mode : "text";
  const switchMode = (next: "voice" | "text") => {
    if (next === activeMode) return;
    listenAfterGreetingRef.current = false;
    stop();
    voice.cancel();
    voice.clearError();
    setMode(next);
    try {
      localStorage.setItem("lyra_mode", next);
    } catch {
      /* private mode: just don't remember */
    }
    if (next === "text" && window.matchMedia("(pointer: fine)").matches) {
      window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 60);
    }
  };

  const projectKey = project?.id || "";
  const brief = useMemo(() => cleanLyraBrief(project?.lyraBrief), [project?.lyraBrief]);
  const sections = useMemo(() => cleanLyraSections(project?.lyraSections), [project?.lyraSections]);
  // Suggested questions: the ones the AI wrote for this project, else the general ones.
  const textSuggestions = brief?.questions.length ? brief.questions : TEXT_SUGGESTIONS;
  const voiceHints = brief?.questions.length ? brief.questions : VOICE_HINTS;
  // Lyra appears only on projects that have been configured for her, and not switched off.
  const lyraOn = Boolean(brief) && isLyraEnabled(project);
  const notes = useMemo(() => cleanLyraNotes(project?.lyraNotes ?? project?.orionNotes ?? project?.noraNotes), [project?.lyraNotes, project?.orionNotes, project?.noraNotes]);

  // New project page: fresh conversation, nothing playing.
  useEffect(() => {
    abortRef.current?.abort();
    setMessages([]);
    setInput("");
    setLoading(false);
    setGreeted(false);
    listenAfterGreetingRef.current = false;
    setOpen(false);
    setChipExpanded(false);
    setPageSettled(false);
    stop();
    voice.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey, stop]);

  useEffect(() => {
    if (!visible) setReturningFromPanel(false);
  }, [visible]);

  // Hold the chip back until the splash has gone and the page's entrance animations have finished.
  useEffect(() => {
    if (pageSettled || !isLoaded || !visible) return;
    const t = window.setTimeout(() => setPageSettled(true), PAGE_SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [pageSettled, isLoaded, visible, projectKey]);

  // Orb first, then it slowly expands to "Understand This Project with Lyra".
  useEffect(() => {
    if (!visible || !pageSettled || chipExpanded) return;
    const t = window.setTimeout(() => setChipExpanded(true), CHIP_EXPAND_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [visible, pageSettled, chipExpanded, projectKey]);

  useEffect(() => {
    if (!open) return;
    // Text mode on desktop: ready to type. On phones the keyboard stays down until the visitor taps the field.
    const t = window.setTimeout(() => {
      if (activeMode === "text" && window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
    }, 220);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // A press anywhere outside the window closes it.
    const onPointerDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) {
      listenAfterGreetingRef.current = false;
      stop();
      voice.cancel();
      voice.clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stop]);

  // The page doesn't scroll while Lyra is open (the Text chat itself still can: it has data-lenis-prevent).
  // Unlike the site's modal lock, this leaves the navbar as it is.
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const body = document.body;
    const saved = { html: html.style.overflow, body: body.style.overflow, pad: body.style.paddingRight };
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    const stableGutter = getComputedStyle(html).scrollbarGutter?.includes("stable");
    getLenis()?.stop();
    if (scrollbarWidth > 0 && !stableGutter) body.style.paddingRight = `${scrollbarWidth}px`;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    // Belt and braces: other parts of the site can restart smooth scrolling (e.g. on route settle),
    // so wheel and touch-drag are stopped here, before they reach it. Only the Text chat may scroll.
    const blockScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("wheel", blockScroll, { capture: true, passive: false });
    window.addEventListener("touchmove", blockScroll, { capture: true, passive: false });
    return () => {
      window.removeEventListener("wheel", blockScroll, { capture: true });
      window.removeEventListener("touchmove", blockScroll, { capture: true });
      html.style.overflow = saved.html;
      body.style.overflow = saved.body;
      body.style.paddingRight = saved.pad;
      const lenis = getLenis();
      lenis?.start();
      lenis?.resize();
    };
  }, [open]);

  // While Lyra speaks, each word bumps the orb and it eases back down between words.
  useEffect(() => {
    if (!speakingId) {
      if (!voice.listening) level.set(0);
      return;
    }
    let raf = 0;
    const decay = () => {
      level.set(level.get() * 0.9);
      raf = requestAnimationFrame(decay);
    };
    raf = requestAnimationFrame(decay);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakingId]);

  // Once the greeting has been spoken (or couldn't be), Lyra listens for the visitor's question.
  useEffect(() => {
    if (speakingId || !listenAfterGreetingRef.current) return;
    listenAfterGreetingRef.current = false;
    if (open && activeMode === "voice" && voice.supported && !voice.listening) voice.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakingId]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, loading, activeMode]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = async (raw: string) => {
    const text = raw.trim().slice(0, 1000);
    if (!text || loading || !project) return;
    stop();
    voice.clearError();
    const userMsg: LyraMessage = { id: nextId.current++, sender: "user", text };
    const history = messages.map((m) => ({ sender: m.sender === "user" ? "user" : "ai", text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let reply = "";
    try {
      const res = await fetch("/api/lyra", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          history,
          project: {
            title: project.title,
            description: project.description,
            category: project.category,
            projectKind: project.projectKind,
            productType: project.productType,
            year: [project.month, project.year].filter(Boolean).join(" "),
            keyContributions: project.keyContributions,
            tags: project.tags,
            notes,
            // What the admin set up on the Configure Lyra page: the AI-made brief, else the raw sections.
            ...(brief ? { brief: brief.text, summary: brief.summary } : { sections }),
          },
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        reply = "I'm getting a lot of questions right now. Give me a minute and try again.";
      } else {
        reply = (data?.reply || "").trim();
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
    if (controller.signal.aborted) return;
    const replyId = nextId.current++;
    const replyText =
      reply || "I couldn't connect just now. The case study on this page shows the work, or try asking me again in a moment.";
    setMessages((prev) => [...prev, { id: replyId, sender: "lyra", text: replyText }]);
    setLoading(false);
    // Voice mode answers out loud; Text mode only shows the answer.
    if (activeMode === "voice" && speechSupported) speak(`m${replyId}`, replyText);
  };
  sendRef.current = (text) => void send(text);

  // Start: Lyra says hello (it also appears in the Text chat), then listens.
  const startConversation = () => {
    if (greeted || loading) return;
    setGreeted(true);
    stop();
    voice.clearError();
    const id = nextId.current++;
    setMessages((prev) => (prev.length ? prev : [{ id, sender: "lyra", text: GREETING }]));
    if (speechSupported) {
      listenAfterGreetingRef.current = true;
      speak("greeting", GREETING, GREETING_AUDIO);
    } else if (voice.supported) {
      voice.start();
    }
  };

  // What the orb does when tapped: talk, stop talking, or stop Lyra speaking.
  const onOrbTap = () => {
    if (!greeted && activeMode === "voice") return startConversation();
    if (voice.listening) return voice.stop();
    if (loading) return;
    // While Lyra talks, the mic lets the visitor jump in: Lyra stops and listens.
    listenAfterGreetingRef.current = false;
    if (voice.supported) {
      stop();
      voice.start();
    } else {
      inputRef.current?.focus();
    }
  };

  if (!project) return null;

  const firstName = project.title.split(/[|–—-]/)[0].trim() || project.title;
  const lastQuestion = [...messages].reverse().find((m) => m.sender === "user")?.text || "";
  const orbMode: LyraOrbMode = voice.listening
    ? "listening"
    : loading
      ? "thinking"
      : speakingId
        ? "speaking"
        : greeted
          ? "idle"
          : "dormant";
  const hasConversation = messages.length > 0 || loading;
  const hasAsked = messages.some((m) => m.sender === "user");
  const status = voice.listening
    ? { title: "Listening…", sub: voice.interim || "Go ahead, I'm listening." }
    : loading
      ? { title: "Thinking…", sub: lastQuestion ? `“${lastQuestion}”` : "" }
      : speakingId
        ? { title: "Lyra is speaking…", sub: "Tap the mic to jump in." }
        : voice.error
          ? { title: "Let's try that again", sub: voice.error }
          : !greeted
            ? { title: "Meet Lyra", sub: `Avinash's AI Guide to ${firstName}. Tap Start for a quick walkthrough.` }
            : hasAsked
              ? { title: "Anything else?", sub: "" }
              : { title: "What would you like to know?", sub: "" }; // the rotating "Try …" hint shows here instead

  // The main voice control: a primary-blue "Start" pill at first. Once started, a round icon-only mic
  // (from the intro onwards), which shows a stop icon on a soft white fill while recording.
  const micLabel = voice.listening
    ? "Stop listening and send"
    : speakingId
      ? "Interrupt Lyra and speak"
      : greeted
        ? "Speak your question"
        : "Start talking with Lyra";
  const micButton = voice.supported ? (
    <button
      type="button"
      onClick={onOrbTap}
      disabled={loading}
      aria-pressed={voice.listening}
      aria-label={micLabel}
      className={`h-12 ${greeted ? "w-12" : "px-7"} rounded-full flex items-center justify-center font-sans font-semibold text-[15px] text-white transition-[background-color,box-shadow,transform] duration-200 hover:scale-105 active:scale-95 disabled:opacity-60 disabled:cursor-default disabled:hover:scale-100 cursor-pointer no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff] ${
        voice.listening
          ? "relative bg-black/[0.06] !text-neutral-900 dark:bg-white/[0.12] dark:!text-white hover:bg-black/[0.1] dark:hover:bg-white/[0.18]"
          : "bg-[#2444f0] hover:bg-[#1f3be0] shadow-[0_6px_22px_rgba(36,68,240,0.4)] hover:shadow-[0_8px_28px_rgba(36,68,240,0.55)]"
      }`}
    >
      {voice.listening ? (
        <>
          {/* Light ring (drawn as a layer: this button's no-focus-outline class strips borders) */}
          <span aria-hidden="true" className="absolute inset-0 rounded-full border border-black/20 dark:border-white/30 pointer-events-none" />
          <Square size={15} fill="currentColor" />
        </>
      ) : greeted ? (
        <ClassicMic size={20} />
      ) : (
        <span>Start</span>
      )}
    </button>
  ) : null;

  // While listening, a sound wave slides out on both sides of the mic (the mic stays centred).
  const micControl = micButton ? (
    <div className="flex items-center justify-center">
      <AnimatePresence initial={false}>
        {voice.listening && (
          <motion.span
            key="wave-left"
            className="flex justify-end overflow-hidden"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 56, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
          >
            <span className="pr-3">
              <SoundWave side="left" level={level} />
            </span>
          </motion.span>
        )}
      </AnimatePresence>
      <LyraTip label={micLabel}>{micButton}</LyraTip>
      <AnimatePresence initial={false}>
        {voice.listening && (
          <motion.span
            key="wave-right"
            className="flex justify-start overflow-hidden"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 56, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
          >
            <span className="pl-3">
              <SoundWave side="right" level={level} />
            </span>
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  ) : null;
  // Panel size in pixels (numbers, so the opening can animate to it): 600 × 440 at most on desktop.
  const panelWidth = viewport.w >= 640 ? Math.min(600, viewport.w - 32) : viewport.w - 16;
  // Phones get more height: the suggestions wrap onto more lines under the orb.
  const panelHeight = Math.max(240, Math.min(viewport.w < 640 ? 520 : 440, viewport.h - bottomOffset - 24));

  return (
    <>
      {/* Launcher: sits where the scroll chip used to be. Starts as an icon, then expands with a label. */}
      <div
        className="fixed inset-x-0 z-[115] flex justify-center px-2 pointer-events-none"
        style={{
          bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px))`,
          transition: "bottom 0.35s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        <AnimatePresence custom={open}>
          {lyraOn && visible && pageSettled && !open && !panelMounted && (
            <motion.button
              key="lyra-launcher"
              type="button"
              custom={open}
              variants={{
                hidden: { opacity: 0, y: 8, scale: 0.6 },
                shown: { opacity: 1, y: 0, scale: 1 },
                // When the panel opens it takes the chip's exact place, so the chip vanishes at once.
                gone: (opening: boolean) =>
                  opening ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: 8 },
              }}
              initial={returningFromPanel ? false : "hidden"}
              animate="shown"
              exit="gone"
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              ref={launcherRef}
              onClick={() => {
                chipWidthRef.current = launcherRef.current?.getBoundingClientRect().width || chipWidthRef.current;
                setPanelMounted(true);
                setOpen(true);
              }}
              aria-label={`Understand ${project.title} with Lyra`}
              className={`pointer-events-auto flex items-center h-10 p-[5px] rounded-full ${GLASS} shadow-[0_4px_14px_rgba(0,0,0,0.06)] text-neutral-900 dark:text-white cursor-pointer`}
            >
              <LyraBotIcon size={28} />
              {/* Only the label's width animates; the chip stays centered, so it grows evenly to both sides. */}
              <motion.span
                initial={false}
                animate={{ width: chipExpanded ? "auto" : 0 }}
                // Starts quick, then slows down gradually as the label opens and the orb glides left.
                transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                className="block overflow-hidden"
                aria-hidden={!chipExpanded}
              >
                <motion.span
                  initial={false}
                  animate={{ opacity: chipExpanded ? 1 : 0, x: chipExpanded ? 0 : -8 }}
                  transition={{ duration: 0.55, delay: chipExpanded ? 0.12 : 0, ease: [0.16, 1, 0.3, 1] }}
                  className="block whitespace-nowrap pl-2 pr-2.5 text-[12.5px] font-sans font-normal"
                >
                  Understand This Project with <span className="font-semibold text-[#2444f0] dark:text-[#7aa0ff]">Lyra</span>
                </motion.span>
              </motion.span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Panel: grows out of the chip (wider first, then taller) into a frosted card above the navbar */}
      <div
        className="fixed inset-x-0 z-[130] flex justify-center px-2 pointer-events-none"
        style={{ bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px))` }}
      >
        <AnimatePresence
          onExitComplete={() => {
            setReturningFromPanel(true);
            setPanelMounted(false);
          }}
        >
          {open && (
            <motion.section
              key="lyra-panel"
              ref={panelRef}
              role="dialog"
              aria-label={`Lyra, your guide to ${project.title}`}
              initial={{ width: chipWidthRef.current, height: CHIP_HEIGHT, borderRadius: CHIP_HEIGHT / 2 }}
              animate={{
                width: panelWidth,
                height: panelHeight,
                // Concentric with the input pill: its 22px radius + the 9px it sits inside the edge (8px padding + 1px border).
                borderRadius: 31,
                transition: reduceMotion
                  ? { duration: 0 }
                  : {
                      // Soft springs, and the rise starts while the widening is still settling, so the two stages blend.
                      width: { type: "spring", visualDuration: 0.5, bounce: 0.08 },
                      height: { type: "spring", visualDuration: 0.55, bounce: 0.1, delay: 0.2 },
                      borderRadius: { duration: 0.45, ease: EASE_OUT, delay: 0.2 },
                    },
              }}
              exit={{
                width: chipWidthRef.current,
                height: CHIP_HEIGHT,
                borderRadius: CHIP_HEIGHT / 2,
                transition: reduceMotion
                  ? { duration: 0 }
                  : {
                      height: { duration: 0.4, ease: EASE_IN_OUT, delay: 0.05 },
                      borderRadius: { duration: 0.35, ease: EASE_IN_OUT, delay: 0.1 },
                      width: { duration: 0.38, ease: EASE_IN_OUT, delay: 0.3 },
                    },
              }}
              className={`relative pointer-events-auto overflow-hidden ${GLASS} shadow-[0_12px_40px_rgba(0,0,0,0.22)] text-neutral-900 dark:text-white`}
            >
              {/* Laid out at full panel size from the start (so nothing squashes while the frame grows), and faded in once it has opened */}
              <motion.div
                className="absolute bottom-0 left-1/2 -translate-x-1/2 flex flex-col"
                style={{ width: panelWidth - 2, height: panelHeight - 2 }} /* inside the panel's 1px border */
                initial={{ opacity: 0, y: reduceMotion ? 0 : 10, filter: reduceMotion ? "none" : "blur(4px)" }}
                animate={{
                  opacity: 1,
                  y: 0,
                  filter: "blur(0px)",
                  transition: { duration: 0.35, ease: EASE_OUT, delay: reduceMotion ? 0 : 0.45 },
                }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
              >
                {/* Header: Voice / Text switch in the middle, close on the right */}
                <header className="shrink-0 grid grid-cols-[40px_1fr_40px] items-center px-3 pt-3">
                  <span aria-hidden="true" />
                  <div className="flex justify-center">
                    <div
                      role="tablist"
                      aria-label="How to use Lyra"
                      className="inline-flex p-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] border border-black/[0.04] dark:border-white/[0.06]"
                    >
                      {([
                        { key: "voice", label: "Voice", Icon: AudioLines },
                        { key: "text", label: "Text", Icon: TextLines },
                      ] as const).map(({ key, label, Icon }) => {
                        const active = activeMode === key;
                        const unavailable = key === "voice" && !voice.supported;
                        return (
                          <React.Fragment key={key}>
                          <LyraTip side="bottom" label={unavailable ? "Voice isn't available in this browser" : undefined}>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={active}
                            disabled={unavailable}
                            onClick={() => switchMode(key)}
                            className={`relative inline-flex items-center gap-1.5 h-8 px-4 rounded-full text-[12.5px] font-sans font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff] ${
                              active ? "text-neutral-900 dark:text-white" : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="lyra-mode-pill"
                                className="absolute inset-0 rounded-full bg-white dark:bg-white/[0.16] shadow-[0_1px_4px_rgba(0,0,0,0.15)]"
                                transition={{ type: "spring", visualDuration: 0.3, bounce: 0.15 }}
                              />
                            )}
                            <Icon size={14} strokeWidth={1.8} className="relative" />
                            <span className="relative">{label}</span>
                          </button>
                          </LyraTip>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                  <span className="justify-self-end">
                  <LyraTip label="Close" side="bottom">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close Lyra"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff]"
                  >
                    <X size={18} />
                  </button>
                  </LyraTip>
                  </span>
                </header>

                {activeMode === "voice" ? (
                  /* ---------- Voice mode: talk and listen. No text to read. ---------- */
                  <>
                    <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-5">
                      <LyraOrb size={130} mode={orbMode} level={level} />
                      <div aria-live="polite" className="w-full max-w-[460px] mt-6">
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.p
                            key={status.title}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.18 }}
                            className="font-sans font-semibold text-[20px] leading-snug"
                          >
                            {status.title === "Meet Lyra" ? (
                              <>
                                <span className="font-extralight">Meet</span> Lyra
                              </>
                            ) : (
                              status.title
                            )}
                          </motion.p>
                        </AnimatePresence>
                        {status.sub && (
                        <p
                          className={`mt-1 min-h-[18px] text-[13.5px] font-sans leading-snug line-clamp-2 ${
                            voice.listening && voice.interim
                              ? "text-neutral-900 dark:text-white"
                              : voice.error && !voice.listening
                                ? "text-amber-700 dark:text-amber-300"
                                : "text-neutral-500 dark:text-neutral-400"
                          }`}
                        >
                          {status.sub}
                        </p>
                        )}
                        {speechFailed && (
                          <p role="status" className="mt-3 mx-auto max-w-[400px] px-3 py-2 rounded-xl text-[11.5px] font-sans text-amber-800 dark:text-amber-200 bg-amber-500/15">
                            Your browser couldn't play Lyra's voice. Check your sound, or switch to Text to read the answer.
                          </p>
                        )}
                      </div>
                      {/* Once the conversation has started: example questions to ask, one at a time */}
                      <div className="w-full max-w-[460px] mt-1.5 min-h-5" aria-hidden="true">
                        <AnimatePresence initial={false}>
                          {greeted && !speakingId && !loading && !(voice.listening && voice.interim) && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.2 }}
                            >
                              <RotatingHint hints={voiceHints} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                    <div className="shrink-0 pt-2 pb-7">{micControl}</div>
                  </>
                ) : (
                  /* ---------- Text mode: read and type. Nothing is spoken. ---------- */
                  <>
                    <div
                      ref={listRef}
                      data-lenis-prevent
                      className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3 [mask-image:linear-gradient(to_bottom,transparent,black_18px)] text-[13.5px] font-sans leading-relaxed text-neutral-800 dark:text-neutral-100"
                    >
                      <div className="max-w-[680px] min-h-full mx-auto space-y-4 flex flex-col">
                        {messages.length === 0 && !loading && (
                          <div className="my-auto flex flex-col items-center text-center">
                            <p className="text-[17px] font-semibold text-neutral-900 dark:text-white">
                              <span className="font-extralight">Hi, I'm</span> Lyra
                            </p>
                            <p className="mt-1 text-[13.5px] leading-snug text-neutral-500 dark:text-neutral-400">
                              Avinash's AI Guide to {firstName}. Tap Start for a quick walkthrough.
                            </p>
                          </div>
                        )}
                        {/* Starter questions sit at the bottom, just above the typing field */}
                        {messages.length === 0 && !loading && (
                          <div className="flex flex-wrap justify-center gap-2 mx-auto max-w-[540px]">
                              {textSuggestions.map((q) => (
                                <button
                                  key={q}
                                  type="button"
                                  onClick={() => void send(q)}
                                  className="px-3.5 py-1.5 rounded-full bg-white/[0.32] dark:bg-white/[0.028] border border-black/[0.048] dark:border-white/[0.064] text-[12.5px] text-neutral-800 dark:text-neutral-100 hover:border-[#2444f0] hover:text-[#2444f0] dark:hover:border-[#7aa0ff] dark:hover:text-[#9db8ff] transition-colors cursor-pointer"
                                >
                                  {q}
                                </button>
                              ))}
                          </div>
                        )}

                        {messages.map((m) =>
                          m.sender === "user" ? (
                            <div key={m.id} className="flex justify-end">
                              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-[#2444f0] text-white px-3.5 py-2 whitespace-pre-wrap">
                                {m.text}
                              </p>
                            </div>
                          ) : (
                            <div key={m.id} className="flex gap-2.5">
                              <LyraBotIcon size={24} />
                              <div className="flex-1 min-w-0 pt-0.5">
                                <LyraText text={m.text} />
                              </div>
                            </div>
                          )
                        )}

                        {messages.length > 0 && !hasAsked && !loading && (
                          <div className="flex flex-wrap gap-2 pl-[34px]">
                            {textSuggestions.map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => void send(q)}
                                className="px-3.5 py-1.5 rounded-full bg-white/[0.32] dark:bg-white/[0.028] border border-black/[0.048] dark:border-white/[0.064] text-[12.5px] text-neutral-800 dark:text-neutral-100 hover:border-[#2444f0] hover:text-[#2444f0] dark:hover:border-[#7aa0ff] dark:hover:text-[#9db8ff] transition-colors cursor-pointer"
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        )}

                        {loading && (
                          <div className="flex gap-2.5 items-center" aria-live="polite" aria-label="Lyra is thinking">
                            <LyraBotIcon size={24} />
                            <span className="flex gap-1">
                              {[0, 1, 2].map((i) => (
                                <span
                                  key={i}
                                  className="w-1.5 h-1.5 rounded-full bg-neutral-500 animate-bounce"
                                  style={{ animationDelay: `${i * 140}ms` }}
                                />
                              ))}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send(input);
                      }}
                      className="p-2"
                    >
                      <div className="flex items-end gap-2 rounded-[22px] bg-white/70 dark:bg-white/[0.1] border border-black/[0.06] dark:border-white/[0.1] pl-4 pr-1.5 py-1.5 focus-within:border-[#2444f0]/50">
                        <textarea
                          ref={inputRef}
                          rows={1}
                          value={input}
                          maxLength={1000}
                          onChange={(e) => setInput(e.target.value)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              void send(input);
                            }
                          }}
                          placeholder={`Type a question about ${firstName}…`}
                          aria-label="Type a question for Lyra"
                          className="flex-1 min-w-0 resize-none bg-transparent border-none outline-none ring-0 no-focus-outline focus-visible:outline-none py-1.5 text-[13.5px] font-sans text-neutral-900 dark:text-white placeholder:text-neutral-500 dark:placeholder:text-neutral-400 focus:outline-none max-h-28"
                        />
                        <button
                          type="submit"
                          disabled={!input.trim() || loading}
                          aria-label="Send question to Lyra"
                          className="w-8 h-8 shrink-0 rounded-full bg-[#2444f0] text-white flex items-center justify-center transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-[#1a35c8]"
                        >
                          <ArrowUp size={15} strokeWidth={2.5} />
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </motion.div>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
