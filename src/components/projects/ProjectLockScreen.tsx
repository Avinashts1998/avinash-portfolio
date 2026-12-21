import React, { useEffect, useRef, useState } from "react";
import { motion, useAnimationControls } from "motion/react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import type { Project } from "../../utils/dataStore";
import { unlockProject } from "../../utils/projectVault";
import { getOptimizedImageUrl, getVideoPosterUrl } from "../../utils/imagekit";
import { isMediaVideo } from "../../utils/mediaUtils";
import { getLenis } from "../../hooks/useLenis";

const EASE = [0.16, 1, 0.3, 1] as const;

/** Shown on a password-protected project until the visitor enters its password. */
export default function ProjectLockScreen({
  project,
  onBack,
}: {
  project: Project;
  onBack: () => void;
}) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shake = useAnimationControls();
  const inputRef = useRef<HTMLInputElement>(null);

  // Start at the top, and put the cursor in the field without scrolling (skipped on touch screens,
  // where it would pop the keyboard up over the page).
  useEffect(() => {
    window.scrollTo(0, 0);
    if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
  }, []);

  // No scrolling while the page is locked; restored as soon as it unlocks or the visitor leaves.
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prev = { html: html.style.overflow, body: body.style.overflow, overscroll: body.style.overscrollBehavior };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";

    // The smooth scroller can start after this screen appears (it waits for the welcome splash), so
    // scroll input is also stopped here at the window, before it reaches anything else.
    const block = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (!typing && SCROLL_KEYS.has(e.key)) block(e);
    };
    const opts: AddEventListenerOptions = { capture: true, passive: false };
    window.addEventListener("wheel", block, opts);
    window.addEventListener("touchmove", block, opts);
    window.addEventListener("keydown", onKey, true);

    const lenis = getLenis();
    lenis?.scrollTo(0, { immediate: true });
    window.scrollTo(0, 0);

    return () => {
      window.removeEventListener("wheel", block, opts);
      window.removeEventListener("touchmove", block, opts);
      window.removeEventListener("keydown", onKey, true);
      html.style.overflow = prev.html;
      body.style.overflow = prev.body;
      body.style.overscrollBehavior = prev.overscroll;
    };
  }, []);

  const rawCover = Array.isArray(project.thumbnail) ? project.thumbnail[0] || "" : typeof project.thumbnail === "string" ? project.thumbnail : "";
  const cover = rawCover ? (isMediaVideo(rawCover) ? getVideoPosterUrl(rawCover, 1200) || "" : getOptimizedImageUrl(rawCover, 1200)) : "";

  const fail = (message: string) => {
    setError(message);
    shake.start({ x: [0, -10, 9, -6, 4, 0], transition: { duration: 0.42, ease: "easeOut" } });
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!password) return fail("Enter the password to continue.");
    setBusy(true);
    setError(null);
    const result = await unlockProject(project, password);
    setBusy(false);
    if (result === "wrong") fail("That password isn't right. Try again.");
    else if (result === "error") fail("Couldn't unlock right now. Check your connection and try again.");
    // "ok": the page re-renders with the case study.
  };

  return (
    <div id="page-project-detail-locked" className="relative min-h-[calc(100vh-200px)] flex items-center justify-center px-4 py-8 sm:py-12">
      {/* Full-screen blurred cover with a scrim over it */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-neutral-200 dark:bg-neutral-900">
        {cover && <img src={cover} alt="" className="absolute inset-0 w-full h-full object-cover scale-110 blur-[36px] saturate-[1.4]" />}
        <div className="absolute inset-0 bg-white/30 dark:bg-black/55" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(0,0,0,0.10)_100%)] dark:bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(0,0,0,0.45)_100%)]" />
      </div>

      {/* The window */}
      <motion.section
        aria-labelledby="locked-project-title"
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.7, ease: EASE }}
        className="relative z-10 w-full max-w-[760px] rounded-[28px] bg-white/70 dark:bg-zinc-900/65 backdrop-blur-2xl border border-white/70 dark:border-white/10 shadow-[0_30px_80px_-24px_rgba(15,23,42,0.35)] overflow-hidden"
      >
        {/* Window bar */}
        <div className="flex items-center justify-center h-12 px-5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-sans font-medium text-[var(--ink-soft)]">
            <span className="w-5 h-5 rounded-full bg-red-500/[0.06] border border-red-500/20 text-red-400 flex items-center justify-center" aria-hidden="true">
              <Lock size={10} strokeWidth={2.2} />
            </span>
            Protected case study
          </span>
        </div>

        <div className="px-6 sm:px-14 pt-8 sm:pt-10 pb-8 sm:pb-10 flex flex-col items-center text-center">
          <h1 id="locked-project-title" className="text-[28px] sm:text-[36px] font-hero font-bold tracking-tight leading-[1.1] text-[var(--ink)]">
            {project.title}
          </h1>
          {project.description && (
            <p className="mt-2.5 max-w-[520px] text-[14.5px] leading-relaxed font-sans text-[var(--ink-soft)] line-clamp-2">{project.description}</p>
          )}

          <form onSubmit={onSubmit} noValidate className="mt-8 w-full max-w-[520px]">
            <motion.div animate={shake}>
              <div
                className={`flex items-center h-[58px] pl-6 pr-2 rounded-full bg-white dark:bg-zinc-950/70 border transition-[border-color,box-shadow] duration-200 ${
                  error
                    ? "border-red-400/80 shadow-[0_0_0_4px_rgba(239,68,68,0.12)]"
                    : focused
                      ? "border-[#2444f0]/60 shadow-[0_0_0_4px_rgba(36,68,240,0.12)]"
                      : "border-black/10 dark:border-white/10 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.25)]"
                }`}
              >
                <label htmlFor="project-password" className="sr-only">
                  Password
                </label>
                <input
                  id="project-password"
                  ref={inputRef}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  placeholder="Enter Password"
                  autoComplete="current-password"
                  aria-invalid={Boolean(error)}
                  aria-describedby="project-password-msg"
                  className="no-focus-outline flex-1 min-w-0 h-full bg-transparent outline-none text-[16px] font-sans text-[var(--ink)] placeholder:text-[var(--muted)]/80 placeholder:text-[14px]"
                />
                {password && (
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-soft)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  aria-label="Unlock case study"
                  className="ml-1 w-11 h-11 rounded-full bg-[#2444f0] hover:bg-[#1f3be0] disabled:opacity-80 text-white flex items-center justify-center shadow-[0_6px_18px_rgba(36,68,240,0.4)] transition-[background-color,transform] active:scale-95 cursor-pointer disabled:cursor-default shrink-0"
                >
                  {busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowRight size={19} strokeWidth={2.4} />}
                </button>
              </div>
            </motion.div>
            <p id="project-password-msg" role="alert" aria-live="polite" className={`mt-3 min-h-[20px] text-[13px] font-sans ${error ? "text-red-500" : "text-[var(--ink-soft)]"}`}>
              {error || "This project is shared privately. Enter the password you were given."}
            </p>
          </form>

          <button
            type="button"
            onClick={onBack}
            className="mt-5 h-9 px-4 rounded-full bg-white hover:bg-neutral-50 text-neutral-900 border border-black/10 text-[13px] font-sans font-medium flex items-center gap-1.5 shadow-[0_8px_20px_-10px_rgba(15,23,42,0.30)] transition-[background-color,transform] active:scale-95 cursor-pointer"
          >
            <ArrowLeft size={14} strokeWidth={2.2} /> Go back
          </button>
        </div>
      </motion.section>
    </div>
  );
}
