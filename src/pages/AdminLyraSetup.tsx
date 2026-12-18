import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { dataStore, type Project } from "../utils/dataStore";
import { getProjectById, updateProject } from "../services/projectService";
import { adminFetch, isAdminAuthenticated, watchAdminAuth } from "../utils/auth";
import { goBackSmart } from "../utils/navigationHistory";
import { LYRA_NOTE_FIELDS, cleanLyraNotes } from "../utils/lyraNotes";
import {
  LYRA_LIMITS,
  cleanLyraBrief,
  cleanLyraSections,
  hashLyraSections,
  isLyraEnabled,
  newLyraSectionId,
  type LyraBrief,
  type LyraSection,
} from "../utils/lyraKnowledge";
import { LyraBotIcon } from "../components/projects/LyraAssistant";

// Headlines offered as one-tap starters for a new section.
const STARTER_HEADLINES = [
  "Overview",
  "The problem",
  "Who it's for",
  "Research",
  "Key design decisions",
  "Challenges",
  "Outcome and impact",
  "What I learned",
];

type Step = "knowledge" | "configure";

const blankSection = (headline = ""): LyraSection => ({ id: newLyraSectionId(), headline, content: "" });

/** First sections for a project: the older fixed Lyra notes if it has any, else one empty section. */
function initialSections(project: Project): LyraSection[] {
  const saved = cleanLyraSections(project.lyraSections);
  if (saved.length) return saved;
  const notes = cleanLyraNotes(project.lyraNotes ?? project.orionNotes ?? project.noraNotes);
  const fromNotes = LYRA_NOTE_FIELDS.filter((f) => notes[f.key]).map((f) => ({
    id: newLyraSectionId(),
    headline: f.label,
    content: notes[f.key] as string,
  }));
  return fromNotes.length ? fromNotes : [blankSection("Overview")];
}

const words = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

function formatWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

// Textarea that grows with its content.
function AutoTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 120)}px`;
  }, [props.value]);
  return <textarea ref={ref} {...props} />;
}

export default function AdminLyraSetup() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!isAdminAuthenticated()) navigate("/admin-login", { replace: true });
    return watchAdminAuth(() => navigate("/admin-login", { replace: true }));
  }, [navigate]);

  const [project, setProject] = useState<Project | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [sections, setSections] = useState<LyraSection[]>([]);
  const [savedHash, setSavedHash] = useState("");
  const [brief, setBrief] = useState<LyraBrief | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [step, setStep] = useState<Step>("knowledge");
  const [saving, setSaving] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  // Set once the admin edits a section: a late-arriving copy of the project must not wipe their edits.
  const editedRef = useRef(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  };

  // Load the project: the local copy straight away, then the latest from Firestore.
  useEffect(() => {
    let cancelled = false;
    const apply = (p: Project | undefined) => {
      if (cancelled) return;
      if (!p) {
        setNotFound(true);
        return;
      }
      setProject(p);
      setBrief(cleanLyraBrief(p.lyraBrief));
      setEnabled(isLyraEnabled(p));
      if (editedRef.current) return;
      const first = initialSections(p);
      setSections(first);
      // A blank starter section isn't a change; sections carried over from older notes are.
      const hasContent = first.some((x) => x.content.trim());
      const saved = cleanLyraSections(p.lyraSections);
      setSavedHash(hashLyraSections(saved.length || hasContent ? saved : first));
    };
    const local = dataStore.getProjects().find((p) => p.id === id || p.slug === id);
    if (local) apply(local);
    getProjectById(local?.id || id)
      .then((fresh) => {
        if (fresh) apply(fresh);
        else if (!local) apply(undefined);
      })
      .catch(() => {
        if (!local) apply(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const cleaned = useMemo(() => cleanLyraSections(sections), [sections]);
  const currentHash = useMemo(() => hashLyraSections(cleaned), [cleaned]);
  const unsaved = !!project && currentHash !== savedHash;
  const briefUpToDate = !!brief && brief.sourceHash === currentHash;
  const totalWords = useMemo(() => cleaned.reduce((n, s) => n + words(s.content), 0), [cleaned]);
  const canConfigure = cleaned.some((s) => s.content.trim());

  // Warn before leaving with unsaved sections.
  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsaved]);

  // ----- Editing sections -----
  const updateSection = (sid: string, patch: Partial<LyraSection>) => {
    editedRef.current = true;
    setSections((list) => list.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
  };
  const addSection = (headline = "") => {
    editedRef.current = true;
    const s = blankSection(headline);
    setSections((list) => (list.length >= LYRA_LIMITS.sections ? list : [...list, s]));
    // Focus the new section's headline (or content when a starter headline was picked).
    window.setTimeout(() => {
      const el = document.getElementById(headline ? `content-${s.id}` : `headline-${s.id}`) as HTMLElement | null;
      el?.focus();
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };
  const removeSection = (sid: string) => {
    const s = sections.find((x) => x.id === sid);
    if (s && s.content.trim() && !window.confirm(`Delete the section "${s.headline || "Untitled"}"?`)) return;
    editedRef.current = true;
    setSections((list) => {
      const next = list.filter((x) => x.id !== sid);
      return next.length ? next : [blankSection()];
    });
  };
  const moveSection = (index: number, dir: -1 | 1) => {
    editedRef.current = true;
    setSections((list) => {
      const to = index + dir;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  };

  // ----- Saving -----
  const saveSections = async (): Promise<boolean> => {
    if (!project) return false;
    setSaving(true);
    try {
      const updated = await updateProject(project.id, { lyraSections: cleaned });
      if (updated) setProject(updated);
      setSavedHash(currentHash);
      return true;
    } catch {
      setError("Couldn't save the sections. Check your connection and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const onSaveDraft = async () => {
    if (await saveSections()) showToast("Sections saved.");
  };

  const toggleEnabled = async () => {
    if (!project) return;
    const next = !enabled;
    setEnabled(next);
    try {
      const updated = await updateProject(project.id, { lyraEnabled: next });
      if (updated) setProject(updated);
      showToast(next ? "Lyra is on for this project." : "Lyra is off: visitors won't see her on this project.");
    } catch {
      setEnabled(!next);
      setError("Couldn't change Lyra's setting. Try again.");
    }
  };

  // ----- Configure Lyra: the AI turns the sections into her brief -----
  const onConfigure = async () => {
    if (!project || !canConfigure || configuring) return;
    setError(null);
    setConfiguring(true);
    try {
      if (unsaved && !(await saveSections())) return;
      const res = await adminFetch("/api/lyra-configure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: project.title, description: project.description, sections: cleaned }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) throw new Error("Your admin sign-in has expired. Sign in again, then retry.");
      if (res.status === 429) throw new Error("Too many attempts in a short time. Wait a few minutes and try again.");
      if (res.status === 404 || (!data && !res.ok))
        throw new Error("The server doesn't have Configure Lyra yet. Restart the dev server (or redeploy the site), then try again.");
      const next = cleanLyraBrief(data?.brief);
      if (!res.ok || !next) throw new Error(data?.message || "The AI couldn't process the sections. Please try again.");
      const updated = await updateProject(project.id, { lyraBrief: next, lyraSections: cleaned });
      if (updated) setProject(updated);
      setSavedHash(currentHash);
      setBrief(next);
      showToast("Lyra is configured for this project.");
    } catch (err: any) {
      setError(String(err?.message || "Something went wrong. Please try again."));
    } finally {
      setConfiguring(false);
    }
  };

  const projectLink = project ? `/project/${project.id}` : "/";

  if (notFound) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-lg font-sans font-medium">This project couldn't be found.</p>
        <button
          type="button"
          onClick={() => navigate("/admin")}
          className="h-9 px-4 rounded-full bg-[var(--blue)] text-white text-sm font-sans font-medium cursor-pointer"
        >
          Back to Admin
        </button>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--muted)]">
        <Loader2 size={22} className="animate-spin" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            role="status"
            className="fixed top-6 right-6 z-[110] bg-[var(--card)] border border-[var(--line)] shadow-dropdown px-4 py-3 rounded-2xl flex items-center gap-2.5 text-xs font-sans font-medium"
          >
            <Check size={15} className="text-emerald-600 shrink-0" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="w-full max-w-[880px] mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-6">
          <button
            type="button"
            onClick={() => goBackSmart(navigate, location, "/admin")}
            className="h-8 px-3.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[var(--ink)] font-sans text-[13px] font-medium flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
          >
            <ArrowLeft size={13} strokeWidth={2} />
            Back to Admin
          </button>
          <Link
            to={projectLink}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl text-xs font-sans font-medium bg-[var(--card)] hover:bg-[var(--line)]/50 text-[var(--ink-soft)] hover:text-[var(--ink)] border border-[var(--line)] transition-all flex items-center gap-1.5"
          >
            <ExternalLink size={13} />
            Open project page
          </Link>
        </div>

        {/* Title + on/off */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
          <div className="flex items-start gap-3.5 min-w-0">
            <LyraBotIcon size={44} />
            <div className="min-w-0">
              <h1 className="text-[26px] leading-tight font-sans font-medium tracking-tight">
                <span className="font-extralight">Configure</span> Lyra
              </h1>
              <p className="mt-1 text-sm font-sans text-[var(--muted)] truncate">
                for <span className="text-[var(--ink)] font-medium">{project.title}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-3 shrink-0">
            <div>
              <p className="text-[13px] font-sans font-medium">Lyra on this project</p>
              <p className="text-[11.5px] font-sans text-[var(--muted)]">
                {!enabled ? "Hidden from visitors." : brief ? "Visitors can talk to her on the page." : "She'll appear once you configure her."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Lyra on this project"
              onClick={toggleEnabled}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                enabled ? "bg-[var(--blue)]" : "bg-neutral-300 dark:bg-zinc-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  enabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Steps */}
        <div className="flex items-center gap-2 text-[13px] font-sans" role="tablist" aria-label="Steps">
          {([
            { key: "knowledge", n: 1, label: "Add knowledge" },
            { key: "configure", n: 2, label: "Configure Lyra" },
          ] as const).map(({ key, n, label }, i) => {
            const active = step === key;
            const done = key === "knowledge" ? step === "configure" : briefUpToDate;
            return (
              <React.Fragment key={key}>
                {i > 0 && <span className="h-px w-8 bg-[var(--line)]" aria-hidden="true" />}
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStep(key)}
                  className={`flex items-center gap-2 h-9 pl-1.5 pr-3.5 rounded-full transition-colors cursor-pointer ${
                    active ? "bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] font-medium" : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold ${
                      done ? "bg-emerald-600 text-white" : active ? "bg-[var(--blue)] text-white" : "bg-zinc-200 dark:bg-zinc-800 text-[var(--muted)]"
                    }`}
                  >
                    {done ? <Check size={13} strokeWidth={3} /> : n}
                  </span>
                  {label}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[13px] font-sans text-amber-800 dark:text-amber-200">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-xs underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {step === "knowledge" ? (
          /* ---------- Step 1: sections ---------- */
          <div className="space-y-5">
            <p className="text-sm font-sans text-[var(--muted)] leading-relaxed">
              Write what Lyra should know about this project, one topic per section: the problem, the users, your decisions and why,
              challenges, results. Plain notes are fine; Lyra only says what's written here.
            </p>

            <div className="space-y-4">
              <AnimatePresence initial={false}>
                {sections.map((s, i) => (
                  <motion.div
                    key={s.id}
                    layout
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6 focus-within:border-[var(--blue)]/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-[var(--line)] text-xs font-mono font-semibold flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <input
                        id={`headline-${s.id}`}
                        value={s.headline}
                        maxLength={LYRA_LIMITS.headline}
                        onChange={(e) => updateSection(s.id, { headline: e.target.value })}
                        placeholder="Headline, e.g. The problem"
                        aria-label={`Section ${i + 1} headline`}
                        className="flex-1 min-w-0 bg-transparent border-none outline-none text-[17px] font-sans font-medium text-[var(--ink)] placeholder:text-[var(--muted)]/70"
                      />
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveSection(i, -1)}
                          disabled={i === 0}
                          aria-label="Move section up"
                          title="Move up"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--line)]/50 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
                        >
                          <ChevronUp size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(i, 1)}
                          disabled={i === sections.length - 1}
                          aria-label="Move section down"
                          title="Move down"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--line)]/50 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
                        >
                          <ChevronDown size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSection(s.id)}
                          aria-label="Delete section"
                          title="Delete section"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-red-600 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    <AutoTextarea
                      id={`content-${s.id}`}
                      value={s.content}
                      maxLength={LYRA_LIMITS.content}
                      onChange={(e) => updateSection(s.id, { content: e.target.value })}
                      placeholder="Write the details for this topic…"
                      aria-label={`Section ${i + 1} content`}
                      className="mt-3 w-full resize-none rounded-2xl bg-[var(--bg)] border border-[var(--line)] px-4 py-3 text-[14px] leading-relaxed font-sans text-[var(--ink)] placeholder:text-[var(--muted)]/70 outline-none focus:border-[var(--blue)]/60"
                    />
                    <p className="mt-1.5 flex items-center justify-end gap-2 text-[11px] font-mono text-[var(--muted)]">
                      {s.content.length >= LYRA_LIMITS.content && (
                        <span className="font-sans text-amber-600 dark:text-amber-400">
                          Section is full. Anything past this limit was cut off; put the rest in a new section.
                        </span>
                      )}
                      <span>
                        {s.content.length.toLocaleString()} / {LYRA_LIMITS.content.toLocaleString()}
                      </span>
                    </p>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            {/* Add a section */}
            {sections.length < LYRA_LIMITS.sections ? (
              <div className="rounded-3xl border-2 border-dashed border-[var(--line)] p-4 sm:p-5">
                <button
                  type="button"
                  onClick={() => addSection()}
                  className="w-full h-11 rounded-2xl flex items-center justify-center gap-2 text-sm font-sans font-medium text-[var(--blue)] hover:bg-[var(--blue)]/[0.06] transition-colors cursor-pointer"
                >
                  <Plus size={16} />
                  Add section
                </button>
                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {STARTER_HEADLINES.filter((h) => !sections.some((s) => s.headline.trim().toLowerCase() === h.toLowerCase())).map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => addSection(h)}
                      className="px-3 py-1 rounded-full border border-[var(--line)] text-[12px] font-sans text-[var(--ink-soft)] hover:text-[var(--blue)] hover:border-[var(--blue)]/50 transition-colors cursor-pointer"
                    >
                      + {h}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-center text-xs font-sans text-[var(--muted)]">You've reached the limit of {LYRA_LIMITS.sections} sections.</p>
            )}

            {/* Footer actions */}
            <div className="sticky bottom-4 z-10 max-[1180px]:mr-14 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)]/90 backdrop-blur-md px-4 py-3 shadow-sm">
              <p className="text-xs font-sans text-[var(--muted)]">
                {cleaned.length} section{cleaned.length === 1 ? "" : "s"} · {totalWords.toLocaleString()} words
                {unsaved && <span className="text-amber-600 dark:text-amber-400"> · Unsaved changes</span>}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onSaveDraft}
                  disabled={saving || !unsaved}
                  className="h-9 px-4 rounded-xl border border-[var(--line)] bg-[var(--card)] text-[13px] font-sans font-medium text-[var(--ink)] hover:bg-[var(--line)]/40 disabled:opacity-50 cursor-pointer disabled:cursor-default flex items-center gap-1.5"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  Save
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (unsaved && !(await saveSections())) return;
                    setStep("configure");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  disabled={!canConfigure || saving}
                  className="h-9 px-4 rounded-xl bg-[var(--blue)] hover:bg-[var(--blue-hover)] text-white text-[13px] font-sans font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-default flex items-center gap-1.5"
                  title={canConfigure ? undefined : "Write some content first"}
                >
                  Next
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* ---------- Step 2: configure ---------- */
          <div className="space-y-6">
            <div className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-6 sm:p-8 text-center">
              <div className="flex justify-center">
                <LyraBotIcon size={56} />
              </div>
              <h2 className="mt-4 text-xl font-sans font-medium tracking-tight">
                {configuring
                  ? "Lyra is learning about this project…"
                  : briefUpToDate
                    ? "Lyra is ready"
                    : brief
                      ? "Your sections have changed"
                      : "Ready to configure Lyra"}
              </h2>
              <p className="mt-1.5 mx-auto max-w-[520px] text-sm font-sans text-[var(--muted)] leading-relaxed">
                {configuring
                  ? "The AI is organising your sections into what Lyra will say. This takes a few seconds."
                  : briefUpToDate
                    ? `Configured ${formatWhen(brief!.configuredAt)} from ${cleaned.length} section${cleaned.length === 1 ? "" : "s"}. Visitors can now ask her about this project.`
                    : brief
                      ? "Lyra still answers from the earlier version. Configure again to teach her the changes."
                      : `The AI will read your ${cleaned.length} section${cleaned.length === 1 ? "" : "s"} (${totalWords.toLocaleString()} words) and organise them into Lyra's knowledge, with a short summary and suggested questions.`}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep("knowledge")}
                  disabled={configuring}
                  className="h-10 px-4 rounded-xl border border-[var(--line)] text-[13px] font-sans font-medium text-[var(--ink)] hover:bg-[var(--line)]/40 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <ArrowLeft size={14} />
                  Edit sections
                </button>
                <button
                  type="button"
                  onClick={onConfigure}
                  disabled={configuring || !canConfigure}
                  className="h-10 px-5 rounded-xl bg-[var(--blue)] hover:bg-[var(--blue-hover)] text-white text-[13px] font-sans font-semibold disabled:opacity-60 cursor-pointer disabled:cursor-default flex items-center gap-2 shadow-sm"
                >
                  {configuring ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : briefUpToDate ? (
                    <RotateCcw size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  {configuring ? "Configuring…" : briefUpToDate ? "Configure again" : "Configure Lyra"}
                </button>
                {briefUpToDate && (
                  <Link
                    to={projectLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 px-4 rounded-xl border border-[var(--line)] text-[13px] font-sans font-medium text-[var(--ink)] hover:bg-[var(--line)]/40 flex items-center gap-1.5"
                  >
                    Talk to Lyra
                    <ExternalLink size={13} />
                  </Link>
                )}
              </div>
              {!enabled && (
                <p className="mt-4 text-xs font-sans text-amber-700 dark:text-amber-300">
                  Lyra is switched off for this project, so visitors won't see her until you turn her on.
                </p>
              )}
            </div>

            {/* What the AI made */}
            {brief && !configuring && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`space-y-4 ${briefUpToDate ? "" : "opacity-60"}`}
              >
                {brief.summary && (
                  <div className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--muted)]">Summary Lyra gives</p>
                    <p className="mt-2 text-[15px] font-sans leading-relaxed">{brief.summary}</p>
                  </div>
                )}
                {brief.questions.length > 0 && (
                  <div className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--muted)]">Suggested questions for visitors</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {brief.questions.map((q) => (
                        <span key={q} className="px-3 py-1.5 rounded-full border border-[var(--line)] text-[12.5px] font-sans">
                          {q}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-5 sm:p-6">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--muted)]">What Lyra knows</p>
                  <div className="mt-3 max-h-[420px] overflow-y-auto pr-2 text-[14px] font-sans leading-relaxed whitespace-pre-wrap text-[var(--ink-soft)]" data-lenis-prevent>
                    {brief.text}
                  </div>
                </div>
              </motion.div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
