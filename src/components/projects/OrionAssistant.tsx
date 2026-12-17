import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import { ArrowUp, AudioLines, BotMessageSquare, Square, X } from "lucide-react";
import type { Project } from "../../utils/dataStore";
import { cleanOrionNotes } from "../../utils/orionNotes";
import { useVoiceInput } from "../../utils/useVoiceInput";
import OrionOrb, { type OrionOrbMode } from "./OrionOrb";
import { getLenis } from "../../hooks/useLenis";

/**
 * Orion: the AI portfolio companion, shown only on project pages. Voice first: a glowing orb in
 * the middle of the window; tap it and speak, and Orion answers out loud. Visitors can also type.
 * Answers come from /api/orion, which uses only the project's text and the Orion notes written in
 * the admin. Spoken answers use the browser's built-in voice. Escape or a click outside closes it.
 */

interface OrionMessage {
  id: number;
  sender: "user" | "orion";
  text: string;
}

// What Orion says when the visitor taps Start in Voice mode.
const GREETING =
  "Hi! I'm Orion, Avinash's AI assistant. I'll help you explore and understand this project. What would you like to know about it?";

// Starter questions shown in Text mode before the first message.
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

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("en"));
  return (
    voices.find((v) => /natural|neural|google uk english female|samantha|aria|jenny/i.test(v.name)) ||
    voices.find((v) => /google/i.test(v.name)) ||
    voices.find((v) => v.default) ||
    voices[0] ||
    null
  );
}

function useSpeech(onWord?: () => void) {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const runRef = useRef(0);
  const onWordRef = useRef(onWord);
  onWordRef.current = onWord;

  const stop = useCallback(() => {
    runRef.current++;
    if (canSpeak()) window.speechSynthesis.cancel();
    setSpeakingId(null);
  }, []);

  const speak = useCallback((id: string, text: string) => {
    if (!canSpeak()) return;
    window.speechSynthesis.cancel();
    const run = ++runRef.current;
    setFailed(false);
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
      if (voice) u.voice = voice;
      u.rate = 1;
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
  }, []);

  // Voices load asynchronously in some browsers.
  useEffect(() => {
    if (canSpeak()) window.speechSynthesis.getVoices();
    return () => {
      if (canSpeak()) window.speechSynthesis.cancel();
    };
  }, []);

  return { speakingId, speak, stop, supported: canSpeak(), failed };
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

function OrionText({ text }: { text: string }) {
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

function OrionBotIcon({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="shrink-0 rounded-full bg-[#2444f0] text-white flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <BotMessageSquare size={Math.round(size * 0.52)} strokeWidth={2} />
    </span>
  );
}

// ---------- Sound wave beside the mic while listening ----------

// Bar heights (px) from the outside in, so the tallest bars sit next to the mic.
const WAVE_BARS = [8, 13, 19, 24, 18];

/**
 * A row of rounded bars that rise and fall slowly and smoothly while Orion is listening.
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

// The chip appears as the Orion icon and expands with its label straight away (no waiting).
const CHIP_EXPAND_DELAY_MS = 0;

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

export default function OrionAssistant({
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
  // True from opening until the closing animation has finished, so the chip only returns once the panel is back to chip size.
  const [panelMounted, setPanelMounted] = useState(false);
  // The chip returns without its fade-in when the panel has just shrunk back into it.
  const [returningFromPanel, setReturningFromPanel] = useState(false);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const chipWidthRef = useRef(253);
  const viewport = useViewportSize();
  const reduceMotion = useReducedMotion();
  const [messages, setMessages] = useState<OrionMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  // 0..1 "loudness" that drives the orb: the visitor's voice while listening, Orion's words while speaking.
  const level = useMotionValue(0);
  const { speakingId, speak, stop, supported: speechSupported, failed: speechFailed } = useSpeech(() =>
    level.set(Math.max(level.get(), 0.75))
  );
  const sendRef = useRef<(text: string) => void>(() => {});
  // Voice mode opens on a single "Start" button. Start makes Orion greet the visitor out loud,
  // then it starts listening for their question on its own.
  const [greeted, setGreeted] = useState(false);
  const listenAfterGreetingRef = useRef(false);
  const voice = useVoiceInput({ onFinal: (text) => sendRef.current(text), level });

  // Two ways to use Orion: Voice (talk and listen, no text) or Text (read and type). Remembered between visits.
  const [mode, setMode] = useState<"voice" | "text">(() => {
    try {
      return localStorage.getItem("orion_mode") === "text" ? "text" : "voice";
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
      localStorage.setItem("orion_mode", next);
    } catch {
      /* private mode: just don't remember */
    }
    if (next === "text" && window.matchMedia("(pointer: fine)").matches) {
      window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 60);
    }
  };

  const projectKey = project?.id || "";
  const notes = useMemo(() => cleanOrionNotes(project?.orionNotes ?? project?.noraNotes), [project?.orionNotes, project?.noraNotes]);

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
    stop();
    voice.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey, stop]);

  useEffect(() => {
    if (!visible) setReturningFromPanel(false);
  }, [visible]);

  // Icon first, then it expands to "Understand This Project with Orion" right away.
  useEffect(() => {
    if (!visible || chipExpanded) return;
    const t = window.setTimeout(() => setChipExpanded(true), CHIP_EXPAND_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [visible, chipExpanded, projectKey]);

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

  // The page doesn't scroll while Orion is open (the Text chat itself still can: it has data-lenis-prevent).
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

  // While Orion speaks, each word bumps the orb and it eases back down between words.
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

  // Once the greeting has been spoken (or couldn't be), Orion listens for the visitor's question.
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
    const userMsg: OrionMessage = { id: nextId.current++, sender: "user", text };
    const history = messages.map((m) => ({ sender: m.sender === "user" ? "user" : "ai", text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let reply = "";
    try {
      const res = await fetch("/api/orion", {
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
    setMessages((prev) => [...prev, { id: replyId, sender: "orion", text: replyText }]);
    setLoading(false);
    // Voice mode answers out loud; Text mode only shows the answer.
    if (activeMode === "voice" && speechSupported) speak(`m${replyId}`, replyText);
  };
  sendRef.current = (text) => void send(text);

  // Start: Orion says hello (it also appears in the Text chat), then listens.
  const startConversation = () => {
    if (greeted || loading) return;
    setGreeted(true);
    stop();
    voice.clearError();
    const id = nextId.current++;
    setMessages((prev) => (prev.length ? prev : [{ id, sender: "orion", text: GREETING }]));
    if (speechSupported) {
      listenAfterGreetingRef.current = true;
      speak("greeting", GREETING);
    } else if (voice.supported) {
      voice.start();
    }
  };

  // What the orb does when tapped: talk, stop talking, or stop Orion speaking.
  const onOrbTap = () => {
    if (!greeted && activeMode === "voice") return startConversation();
    if (voice.listening) return voice.stop();
    if (loading) return;
    // While Orion talks, the mic lets the visitor jump in: Orion stops and listens.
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
  const orbMode: OrionOrbMode = voice.listening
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
        ? { title: "Orion is speaking…", sub: "Tap the mic to jump in." }
        : voice.error
          ? { title: "Let's try that again", sub: voice.error }
          : !greeted
            ? { title: "Meet Orion", sub: `Avinash's AI Guide to ${firstName}. Tap Start for a quick walkthrough.` }
            : hasAsked
              ? { title: "Anything else?", sub: `Tap the mic to ask more about ${firstName}.` }
              : { title: "What would you like to know?", sub: `Tap the mic and ask me about ${firstName}.` };
  const orbLabel = voice.listening
    ? "Stop listening and send"
    : speakingId
      ? "Stop Orion speaking"
      : voice.supported
        ? "Talk to Orion"
        : "Type a question for Orion";

  // The main voice control: a primary-blue "Start" pill at first. Once started, a round icon-only mic
  // (from the intro onwards), which shows a stop icon on a soft white fill while recording.
  const micLabel = voice.listening
    ? "Stop listening and send"
    : speakingId
      ? "Interrupt Orion and speak"
      : greeted
        ? "Speak your question"
        : "Start talking with Orion";
  const micButton = voice.supported ? (
    <button
      type="button"
      onClick={onOrbTap}
      disabled={loading}
      aria-pressed={voice.listening}
      aria-label={micLabel}
      title={micLabel}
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
      {micButton}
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
          {visible && !open && !panelMounted && (
            <motion.button
              key="orion-launcher"
              type="button"
              custom={open}
              variants={{
                hidden: { opacity: 0, y: 8 },
                shown: { opacity: 1, y: 0 },
                // When the panel opens it takes the chip's exact place, so the chip vanishes at once.
                gone: (opening: boolean) =>
                  opening ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: 8 },
              }}
              initial={returningFromPanel ? false : "hidden"}
              animate="shown"
              exit="gone"
              transition={{ duration: 0.25, ease: "easeOut" }}
              ref={launcherRef}
              onClick={() => {
                chipWidthRef.current = launcherRef.current?.getBoundingClientRect().width || chipWidthRef.current;
                setPanelMounted(true);
                setOpen(true);
              }}
              aria-label={`Understand ${project.title} with Orion`}
              className={`pointer-events-auto flex items-center h-10 p-[5px] rounded-full ${GLASS} shadow-[0_4px_14px_rgba(0,0,0,0.06)] text-neutral-900 dark:text-white cursor-pointer`}
            >
              <OrionBotIcon size={28} />
              {/* Only the label's width animates; the chip stays centered, so it grows evenly to both sides. */}
              <motion.span
                initial={false}
                animate={{ width: chipExpanded ? "auto" : 0 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="block overflow-hidden"
                aria-hidden={!chipExpanded}
              >
                <motion.span
                  initial={false}
                  animate={{ opacity: chipExpanded ? 1 : 0 }}
                  transition={{ duration: 0.3, delay: chipExpanded ? 0.15 : 0 }}
                  className="block whitespace-nowrap pl-2 pr-2.5 text-[12.5px] font-sans font-semibold"
                >
                  Understand This Project with <span className="text-[#2444f0] dark:text-[#7aa0ff]">Orion</span>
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
              key="orion-panel"
              ref={panelRef}
              role="dialog"
              aria-label={`Orion, your guide to ${project.title}`}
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
                      aria-label="How to use Orion"
                      className="inline-flex p-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] border border-black/[0.04] dark:border-white/[0.06]"
                    >
                      {([
                        { key: "voice", label: "Voice", Icon: AudioLines },
                        { key: "text", label: "Text", Icon: TextLines },
                      ] as const).map(({ key, label, Icon }) => {
                        const active = activeMode === key;
                        const unavailable = key === "voice" && !voice.supported;
                        return (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            disabled={unavailable}
                            title={unavailable ? "Voice isn't available in this browser" : undefined}
                            onClick={() => switchMode(key)}
                            className={`relative inline-flex items-center gap-1.5 h-8 px-4 rounded-full text-[12.5px] font-sans font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff] ${
                              active ? "text-neutral-900 dark:text-white" : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="orion-mode-pill"
                                className="absolute inset-0 rounded-full bg-white dark:bg-white/[0.16] shadow-[0_1px_4px_rgba(0,0,0,0.15)]"
                                transition={{ type: "spring", visualDuration: 0.3, bounce: 0.15 }}
                              />
                            )}
                            <Icon size={14} strokeWidth={1.8} className="relative" />
                            <span className="relative">{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close Orion"
                    title="Close"
                    className="w-9 h-9 justify-self-end rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors cursor-pointer no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff]"
                  >
                    <X size={18} />
                  </button>
                </header>

                {activeMode === "voice" ? (
                  /* ---------- Voice mode: talk and listen. No text to read. ---------- */
                  <>
                    <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-5">
                      <OrionOrb size={130} mode={orbMode} level={level} label={orbLabel} disabled={loading} onClick={onOrbTap} />
                      <div aria-live="polite" className="w-full max-w-[460px] mt-6">
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.p
                            key={status.title}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.18 }}
                            className="font-sans font-semibold text-[17px]"
                          >
                            {status.title === "Meet Orion" ? (
                              <>
                                <span className="font-extralight">Meet</span> Orion
                              </>
                            ) : (
                              status.title
                            )}
                          </motion.p>
                        </AnimatePresence>
                        <p
                          className={`mt-1 min-h-[18px] text-[12.5px] font-sans leading-snug line-clamp-2 ${
                            voice.listening && voice.interim
                              ? "text-neutral-900 dark:text-white"
                              : voice.error && !voice.listening
                                ? "text-amber-700 dark:text-amber-300"
                                : "text-neutral-500 dark:text-neutral-400"
                          }`}
                        >
                          {status.sub}
                        </p>
                        {speechFailed && (
                          <p role="status" className="mt-3 mx-auto max-w-[400px] px-3 py-2 rounded-xl text-[11.5px] font-sans text-amber-800 dark:text-amber-200 bg-amber-500/15">
                            Your browser couldn't play Orion's voice. Check your sound, or switch to Text to read the answer.
                          </p>
                        )}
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
                            <OrionBotIcon size={44} />
                            <p className="mt-3 text-[17px] font-semibold text-neutral-900 dark:text-white">Hi, I'm Orion</p>
                            <p className="mt-1 text-[12.5px] text-neutral-500 dark:text-neutral-400">
                              Type a question about {firstName} below, or try one of these.
                            </p>
                            <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-[500px]">
                              {TEXT_SUGGESTIONS.map((q) => (
                                <button
                                  key={q}
                                  type="button"
                                  onClick={() => void send(q)}
                                  className="px-3.5 py-1.5 rounded-full bg-white/50 dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.12] text-[12.5px] text-neutral-800 dark:text-neutral-100 hover:border-[#2444f0] hover:text-[#2444f0] dark:hover:border-[#7aa0ff] dark:hover:text-[#9db8ff] transition-colors cursor-pointer"
                                >
                                  {q}
                                </button>
                              ))}
                            </div>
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
                              <OrionBotIcon size={24} />
                              <div className="flex-1 min-w-0 pt-0.5">
                                <OrionText text={m.text} />
                              </div>
                            </div>
                          )
                        )}

                        {messages.length > 0 && !hasAsked && !loading && (
                          <div className="flex flex-wrap gap-2 pl-[34px]">
                            {TEXT_SUGGESTIONS.map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => void send(q)}
                                className="px-3.5 py-1.5 rounded-full bg-white/50 dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.12] text-[12.5px] text-neutral-800 dark:text-neutral-100 hover:border-[#2444f0] hover:text-[#2444f0] dark:hover:border-[#7aa0ff] dark:hover:text-[#9db8ff] transition-colors cursor-pointer"
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        )}

                        {loading && (
                          <div className="flex gap-2.5 items-center" aria-live="polite" aria-label="Orion is thinking">
                            <OrionBotIcon size={24} />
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
                          aria-label="Type a question for Orion"
                          className="flex-1 min-w-0 resize-none bg-transparent border-none outline-none ring-0 no-focus-outline focus-visible:outline-none py-1.5 text-[13.5px] font-sans text-neutral-900 dark:text-white placeholder:text-neutral-500 dark:placeholder:text-neutral-400 focus:outline-none max-h-28"
                        />
                        <button
                          type="submit"
                          disabled={!input.trim() || loading}
                          aria-label="Send question to Orion"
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
