import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import { ArrowUp, BotMessageSquare, Mic, Square, Volume2 } from "lucide-react";
import type { Project } from "../../utils/dataStore";
import { cleanNoraNotes } from "../../utils/noraNotes";
import { useVoiceInput } from "../../utils/useVoiceInput";
import NoraOrb, { type NoraOrbMode } from "./NoraOrb";

/**
 * Nora: the AI portfolio companion, shown only on project pages. Voice first: a glowing orb in
 * the middle of the window; tap it and speak, and Nora answers out loud. Visitors can also type.
 * Answers come from /api/nora, which uses only the project's text and the Nora notes written in
 * the admin. Spoken answers use the browser's built-in voice. Escape or a click outside closes it.
 */

interface NoraMessage {
  id: number;
  sender: "user" | "nora";
  text: string;
}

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

function NoraText({ text }: { text: string }) {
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

function NoraBotIcon({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="shrink-0 rounded-full bg-gradient-to-br from-[#4f6bff] via-[#2444f0] to-[#7b3cff] text-white flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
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
 * A row of rounded bars that rise and fall slowly and smoothly while Nora is listening.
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
            className="w-[3px] rounded-full bg-gradient-to-b from-[#9db8ff] to-[#9d7bff]"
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
  "bg-white/70 dark:bg-[#1c1c20]/65 backdrop-blur-2xl backdrop-saturate-150 border border-white/60 dark:border-white/[0.12] shadow-[0_12px_40px_rgba(0,0,0,0.22)]";

// The chip appears as the Nora icon and expands with its label straight away (no waiting).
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

export default function NoraAssistant({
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
  const [messages, setMessages] = useState<NoraMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  // 0..1 "loudness" that drives the orb: the visitor's voice while listening, Nora's words while speaking.
  const level = useMotionValue(0);
  const { speakingId, speak, stop, supported: speechSupported, failed: speechFailed } = useSpeech(() =>
    level.set(Math.max(level.get(), 0.75))
  );
  const sendRef = useRef<(text: string, opts?: { voice?: boolean }) => void>(() => {});
  const voice = useVoiceInput({ onFinal: (text) => sendRef.current(text, { voice: true }), level });

  const projectKey = project?.id || "";
  const notes = useMemo(() => cleanNoraNotes(project?.noraNotes), [project?.noraNotes]);

  // New project page: fresh conversation, nothing playing.
  useEffect(() => {
    abortRef.current?.abort();
    setMessages([]);
    setInput("");
    setLoading(false);
    setOpen(false);
    setChipExpanded(false);
    stop();
    voice.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey, stop]);

  useEffect(() => {
    if (!visible) setReturningFromPanel(false);
  }, [visible]);

  // Icon first, then it expands to "Understand This Project with Nora" right away.
  useEffect(() => {
    if (!visible || chipExpanded) return;
    const t = window.setTimeout(() => setChipExpanded(true), CHIP_EXPAND_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [visible, chipExpanded, projectKey]);

  useEffect(() => {
    if (!open) return;
    // Ready to type on desktop; on phones the keyboard stays down so the orb (voice) comes first.
    const t = window.setTimeout(() => {
      if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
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
  }, [open]);

  useEffect(() => {
    if (!open) {
      stop();
      voice.cancel();
      voice.clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stop]);

  // While Nora speaks, each word bumps the orb and it eases back down between words.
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

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = async (raw: string, opts: { voice?: boolean } = {}) => {
    const text = raw.trim().slice(0, 1000);
    if (!text || loading || !project) return;
    stop();
    voice.clearError();
    const userMsg: NoraMessage = { id: nextId.current++, sender: "user", text };
    const history = messages.map((m) => ({ sender: m.sender === "user" ? "user" : "ai", text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let reply = "";
    try {
      const res = await fetch("/api/nora", {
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
    setMessages((prev) => [...prev, { id: replyId, sender: "nora", text: replyText }]);
    setLoading(false);
    // Asked out loud: answer out loud, like a voice assistant.
    if (opts.voice && speechSupported) speak(`m${replyId}`, replyText);
  };
  sendRef.current = (text, opts) => void send(text, opts);

  // What the orb does when tapped: talk, stop talking, or stop Nora speaking.
  const onOrbTap = () => {
    if (voice.listening) return voice.stop();
    if (speakingId) return stop();
    if (loading) return;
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
  const orbMode: NoraOrbMode = voice.listening ? "listening" : loading ? "thinking" : speakingId ? "speaking" : "idle";
  const hasConversation = messages.length > 0 || loading;
  const status = voice.listening
    ? { title: "Listening…", sub: voice.interim || "Go ahead, I'm listening." }
    : loading
      ? { title: "Thinking…", sub: lastQuestion ? `“${lastQuestion}”` : "" }
      : speakingId
        ? { title: "Speaking…", sub: "Tap the orb to stop." }
        : voice.error
          ? { title: "Let's try that again", sub: voice.error }
          : hasConversation
            ? { title: voice.supported ? "Tap to ask more" : "Ask me more", sub: voice.supported ? "Or type below." : "Type below." }
            : {
                title: "Hi, I'm Nora",
                sub: `Ask me anything about ${firstName}.`,
              };
  const orbLabel = voice.listening
    ? "Stop listening and send"
    : speakingId
      ? "Stop Nora speaking"
      : voice.supported
        ? "Talk to Nora"
        : "Type a question for Nora";

  // The main voice control: a round, coloured mic button (icon only). Red with a stop icon while recording.
  const micLabel = voice.listening ? "Stop listening and send" : speakingId ? "Stop Nora speaking" : "Speak your question";
  const micButton = voice.supported ? (
    <button
      type="button"
      onClick={onOrbTap}
      disabled={loading}
      aria-pressed={voice.listening}
      aria-label={micLabel}
      title={micLabel}
      className={`w-12 h-12 rounded-full flex items-center justify-center text-white transition-[background-color,box-shadow,transform] duration-200 hover:scale-105 active:scale-95 disabled:opacity-60 disabled:cursor-default disabled:hover:scale-100 cursor-pointer no-focus-outline focus-visible:ring-2 focus-visible:ring-[#7aa0ff] ${
        voice.listening
          ? "bg-[#e5484d] shadow-[0_6px_22px_rgba(229,72,77,0.5)] animate-pulse"
          : "bg-gradient-to-br from-[#2444f0] to-[#7b3cff] shadow-[0_6px_22px_rgba(68,80,255,0.45)] hover:shadow-[0_8px_28px_rgba(68,80,255,0.65)]"
      }`}
    >
      {voice.listening || speakingId ? <Square size={15} fill="currentColor" /> : <Mic size={21} strokeWidth={2.2} />}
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
              key="nora-launcher"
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
              aria-label={`Understand ${project.title} with Nora`}
              className={`pointer-events-auto flex items-center h-10 p-[5px] rounded-full ${GLASS} text-neutral-900 dark:text-white cursor-pointer`}
            >
              <NoraBotIcon size={28} />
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
                  Understand This Project with <span className="text-[#2444f0] dark:text-[#7aa0ff]">Nora</span>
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
              key="nora-panel"
              ref={panelRef}
              role="dialog"
              aria-label={`Nora, your guide to ${project.title}`}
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
              className={`relative pointer-events-auto overflow-hidden ${GLASS} text-neutral-900 dark:text-white`}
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
                {/* Voice stage: the orb, and what Nora is doing (or what she's hearing) */}
                {/* Before the first question it fills the free space and centres the orb in it; then it moves to the top */}
                <div
                  className={`flex flex-col items-center text-center px-5 ${
                    hasConversation ? "shrink-0 pt-5 pb-2" : "flex-1 min-h-0 justify-center py-4"
                  }`}
                >
                  <NoraOrb
                    size={hasConversation ? 64 : 108}
                    mode={orbMode}
                    level={level}
                    label={orbLabel}
                    disabled={loading}
                    onClick={onOrbTap}
                  />
                  <div aria-live="polite" className={`w-full max-w-[460px] ${hasConversation ? "mt-3" : "mt-5"}`}>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.p
                        key={status.title}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18 }}
                        className={`font-sans font-semibold ${hasConversation ? "text-[14px]" : "text-[17px]"}`}
                      >
                        {status.title}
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
                  </div>
                </div>

                {speechFailed && (
                  <p role="status" className="mx-4 sm:mx-5 mb-2 px-3 py-2 rounded-xl text-[11.5px] font-sans text-amber-800 dark:text-amber-200 bg-amber-500/15 text-center">
                    Your browser couldn't play Nora's voice. Check your sound, or read the answer below.
                  </p>
                )}

                {/* Suggestions at first, then the conversation */}
                <div
                  ref={listRef}
                  data-lenis-prevent
                  className={`${hasConversation ? "flex-1 min-h-0" : "shrink-0"} overflow-y-auto overscroll-contain px-4 sm:px-5 py-2 text-[13.5px] font-sans leading-relaxed text-neutral-800 dark:text-neutral-100`}
                >
                  {/* Fills the area, so the "Tap to speak" button can sit at the bottom, right above the input */}
                  <div className="max-w-[680px] min-h-full mx-auto space-y-4 flex flex-col">
                    {messages.length === 0 && !loading && micControl && <div className="mt-auto">{micControl}</div>}

                    {messages.map((m) =>
                      m.sender === "user" ? (
                        <div key={m.id} className="flex justify-end">
                          <p className="max-w-[85%] rounded-2xl rounded-br-md bg-[#2444f0] text-white px-3.5 py-2 whitespace-pre-wrap">
                            {m.text}
                          </p>
                        </div>
                      ) : (
                        <div key={m.id} className="flex gap-2.5">
                          <NoraBotIcon size={24} />
                          <div className="flex-1 min-w-0 pt-0.5">
                            <NoraText text={m.text} />
                            {speechSupported && (
                              <button
                                type="button"
                                onClick={() => (speakingId === `m${m.id}` ? stop() : speak(`m${m.id}`, m.text))}
                                className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] text-neutral-500 dark:text-neutral-400 hover:text-[#2444f0] dark:hover:text-[#9db8ff] transition-colors cursor-pointer"
                                aria-label={speakingId === `m${m.id}` ? "Stop reading" : "Read this answer aloud"}
                              >
                                {speakingId === `m${m.id}` ? <Square size={9} fill="currentColor" /> : <Volume2 size={12} />}
                                {speakingId === `m${m.id}` ? "Stop" : "Listen"}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>

                {hasConversation && micControl && <div className="shrink-0 pt-2 pb-1">{micControl}</div>}

                {/* Composer: type a question (the mic has its own button above) */}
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
                      placeholder={voice.listening ? "Listening…" : `Type a question about ${firstName}…`}
                      aria-label="Type a question for Nora"
                      className="flex-1 min-w-0 resize-none bg-transparent border-none outline-none ring-0 no-focus-outline focus-visible:outline-none py-1.5 text-[13.5px] font-sans text-neutral-900 dark:text-white placeholder:text-neutral-500 dark:placeholder:text-neutral-400 focus:outline-none max-h-28"
                    />
                    <button
                      type="submit"
                      disabled={!input.trim() || loading}
                      aria-label="Send question to Nora"
                      className="w-8 h-8 shrink-0 rounded-full bg-[#2444f0] text-white flex items-center justify-center transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-[#1a35c8]"
                    >
                      <ArrowUp size={15} strokeWidth={2.5} />
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
