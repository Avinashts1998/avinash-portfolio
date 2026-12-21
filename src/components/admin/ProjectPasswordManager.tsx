import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, Lock, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import type { Project } from "../../utils/dataStore";
import {
  deleteCredential,
  listCredentials,
  projectsUsingCredential,
  saveCredential,
  type ProjectCredential,
  type ProjectProtection,
} from "../../utils/projectVault";

type Toast = (message: string, type?: "success" | "error") => void;

// A readable random password: no look-alike characters (0/O, 1/l/I).
function generatePassword(length = 14): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

const inputClass =
  "w-full h-10 px-3.5 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-sm font-sans text-[var(--ink)] placeholder:text-[var(--muted)]/70 outline-none focus:border-[var(--blue)]/60";

function useCredentials() {
  const [credentials, setCredentials] = useState<ProjectCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCredentials(await listCredentials());
    } catch (err: any) {
      setError(err?.code === "permission-denied" ? "Your admin sign-in is needed to see passwords. Sign in again." : "Couldn't load the passwords. Check your connection.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { credentials, loading, error, reload };
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {}
      }}
      aria-label={`Copy ${label}`}
      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-soft)] hover:text-[var(--ink)] hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
    >
      {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
    </button>
  );
}

/* ---------------- Admin tab: add, view, update and delete project passwords ---------------- */
export default function ProjectPasswordManager({ projects, onToast }: { projects: Project[]; onToast: Toast }) {
  const { credentials, loading, error, reload } = useCredentials();
  const [form, setForm] = useState<{ id?: string; label: string; password: string } | null>(null);
  const [showFormPassword, setShowFormPassword] = useState(true);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const toggleReveal = (id: string) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const startAdd = () => {
    setShowFormPassword(true);
    setForm({ label: "", password: generatePassword() });
  };
  const startEdit = (c: ProjectCredential) => {
    setShowFormPassword(true);
    setForm({ id: c.id, label: c.label, password: c.password });
  };

  const formError = form
    ? !form.label.trim()
      ? "Give it a name, e.g. the company you're sharing it with."
      : form.password.length < 6
          ? "Use a password of at least 6 characters."
          : credentials.some((c) => c.id !== form.id && c.label.trim().toLowerCase() === form.label.trim().toLowerCase())
            ? "Another password already has this name."
            : null
    : null;

  const onSave = async () => {
    if (!form || formError || saving) return;
    setSaving(true);
    try {
      const using = form.id ? projectsUsingCredential(projects, form.id).length : 0;
      await saveCredential(form, projects);
      onToast(
        form.id
          ? using
            ? `Password updated. ${using} protected project${using > 1 ? "s" : ""} now open${using > 1 ? "" : "s"} with the new password.`
            : "Password updated."
          : "Password added. Choose it in a project's editor to protect that project."
      );
      setForm(null);
      await reload();
    } catch (err: any) {
      onToast(err?.message || "Couldn't save the password. Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (c: ProjectCredential) => {
    const using = projectsUsingCredential(projects, c.id);
    if (using.length) {
      onToast(`"${c.label}" still protects ${using.map((p) => `"${p.title}"`).join(", ")}. Choose another password for ${using.length > 1 ? "them" : "it"} first.`, "error");
      return;
    }
    if (!window.confirm(`Delete the password "${c.label}"? This can't be undone.`)) return;
    setDeletingId(c.id);
    try {
      await deleteCredential(c.id, projects);
      onToast(`Password "${c.label}" deleted.`);
      await reload();
    } catch (err: any) {
      onToast(err?.message || "Couldn't delete the password. Try again.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[var(--card)] p-6 sm:p-7 rounded-2xl border border-[var(--line)] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <span className="p-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-[var(--blue)]">
              <KeyRound size={20} />
            </span>
            <h2 className="text-xl sm:text-2xl font-sans font-semibold text-[var(--ink)] tracking-tight">Project Passwords</h2>
          </div>
          <p className="text-xs sm:text-sm text-[var(--ink-soft)] font-sans max-w-[560px]">
            Passwords that unlock protected projects. Choose one in a project's editor under "Password protection",
            then share it with the people who should see that case study.
          </p>
        </div>
        <button
          type="button"
          onClick={startAdd}
          disabled={!!form}
          className="h-10 px-4 rounded-full bg-[#2444f0] hover:bg-[#1f3be0] disabled:opacity-50 text-white text-sm font-sans font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:cursor-default"
        >
          <Plus size={16} /> Add password
        </button>
      </div>

      {form && (
        <div className="bg-[var(--card)] p-5 sm:p-6 rounded-2xl border border-[var(--blue)]/40 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-sans font-semibold text-[var(--ink)]">{form.id ? "Update password" : "New password"}</h3>
            <button type="button" onClick={() => setForm(null)} aria-label="Cancel" className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-soft)] hover:bg-neutral-100 dark:hover:bg-zinc-800 cursor-pointer">
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="text-xs font-sans font-medium text-[var(--ink-soft)]">Name</span>
              <input className={inputClass} value={form.label} maxLength={80} placeholder="e.g. Recruiters 2026" onChange={(e) => setForm({ ...form, label: e.target.value })} autoFocus />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-sans font-medium text-[var(--ink-soft)]">Password</span>
              <div className="relative">
                <input
                  className={`${inputClass} pr-[72px] font-mono`}
                  type={showFormPassword ? "text" : "password"}
                  value={form.password}
                  maxLength={128}
                  autoComplete="new-password"
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex">
                  <button type="button" onClick={() => setShowFormPassword((v) => !v)} aria-label={showFormPassword ? "Hide password" : "Show password"} className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-soft)] hover:bg-neutral-100 dark:hover:bg-zinc-800 cursor-pointer">
                    {showFormPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button type="button" onClick={() => setForm({ ...form, password: generatePassword() })} aria-label="Generate a new password" title="Generate" className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-soft)] hover:bg-neutral-100 dark:hover:bg-zinc-800 cursor-pointer">
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>
            </label>
          </div>
          {form.id && projectsUsingCredential(projects, form.id).length > 0 && (
            <p className="text-xs font-sans text-amber-600 dark:text-amber-400">
              Changing the password re-locks {projectsUsingCredential(projects, form.id).map((p) => `"${p.title}"`).join(", ")}: anyone using the old password will need the new one.
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-sans text-[var(--ink-soft)]">{formError || "Passwords are case-sensitive."}</p>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setForm(null)} className="h-9 px-4 rounded-full border border-[var(--line)] text-sm font-sans text-[var(--ink)] hover:bg-neutral-100 dark:hover:bg-zinc-800 cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={onSave}
                disabled={!!formError || saving}
                className="h-9 px-4 rounded-full bg-[#2444f0] hover:bg-[#1f3be0] disabled:opacity-50 text-white text-sm font-sans font-semibold flex items-center gap-1.5 cursor-pointer disabled:cursor-default"
              >
                {saving && <Loader2 size={14} className="animate-spin" />}
                {form.id ? "Update" : "Save password"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-[var(--card)] rounded-2xl border border-[var(--line)] shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-sm font-sans text-[var(--ink-soft)]">
            <Loader2 size={16} className="animate-spin" /> Loading passwords…
          </div>
        ) : error ? (
          <div className="p-8 text-center text-sm font-sans text-red-500">{error}</div>
        ) : credentials.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <Lock size={22} className="mx-auto text-[var(--ink-soft)]" />
            <p className="text-sm font-sans font-medium text-[var(--ink)]">No passwords yet</p>
            <p className="text-xs font-sans text-[var(--ink-soft)]">Add one, then use it to protect a project.</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {credentials.map((c) => {
              const using = projectsUsingCredential(projects, c.id);
              const shown = revealed.has(c.id);
              return (
                <li key={c.id} className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6">
                  <div className="min-w-0 lg:w-[220px] shrink-0">
                    <p className="text-sm font-sans font-semibold text-[var(--ink)] truncate">{c.label}</p>
                    <p className="text-[11.5px] font-sans text-[var(--ink-soft)] truncate">
                      {using.length ? `Protects ${using.map((p) => p.title).join(", ")}` : "Not used by any project"}
                    </p>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1 h-9 pl-3 pr-1 rounded-xl bg-[var(--bg)] border border-[var(--line)] min-w-0">
                      <span className="text-[11px] font-sans text-[var(--ink-soft)] shrink-0">Pass</span>
                      <span className="ml-1.5 text-sm font-mono text-[var(--ink)] truncate flex-1">{shown ? c.password : "•".repeat(Math.min(12, c.password.length))}</span>
                      <button type="button" onClick={() => toggleReveal(c.id)} aria-label={shown ? "Hide password" : "Show password"} className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-soft)] hover:text-[var(--ink)] hover:bg-neutral-100 dark:hover:bg-zinc-800 cursor-pointer">
                        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <CopyButton value={c.password} label="password" />
                    </div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button type="button" onClick={() => startEdit(c)} disabled={!!form} className="h-9 px-3.5 rounded-full border border-[var(--line)] text-xs font-sans font-medium text-[var(--ink)] hover:bg-neutral-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-default">
                      <Pencil size={13} /> Update
                    </button>
                    <button type="button" onClick={() => onDelete(c)} disabled={deletingId === c.id} className="h-9 px-3.5 rounded-full border border-[var(--line)] text-xs font-sans font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                      {deletingId === c.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ---------------- Project editor: turn protection on and choose the password ---------------- */
export function ProjectProtectionField({
  value,
  onChange,
  onManage,
}: {
  value?: ProjectProtection;
  onChange: (next: ProjectProtection) => void;
  /** Opens the Project Passwords tab. */
  onManage?: () => void;
}) {
  const { credentials, loading, error } = useCredentials();
  const enabled = value?.enabled === true;
  const selected = useMemo(() => credentials.find((c) => c.id === value?.credentialId), [credentials, value?.credentialId]);

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-sans font-medium text-[var(--ink)] flex items-center gap-1.5">
            <Lock size={13} /> Password protection
          </p>
          <p className="text-[11.5px] font-sans text-[var(--ink-soft)]">
            {enabled
              ? "The case study is locked. Visitors see the card, then enter the password to view it."
              : "Off: anyone can view this case study."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Password protection"
          onClick={() => onChange({ ...value, enabled: !enabled, credentialId: value?.credentialId || (credentials.length === 1 ? credentials[0].id : undefined) })}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${enabled ? "bg-[#2444f0]" : "bg-neutral-300 dark:bg-zinc-700"}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : ""}`} />
        </button>
      </div>

      {enabled && (
        <div className="flex flex-wrap items-center gap-2">
          {loading ? (
            <span className="text-xs font-sans text-[var(--ink-soft)] flex items-center gap-1.5">
              <Loader2 size={13} className="animate-spin" /> Loading passwords…
            </span>
          ) : error ? (
            <span className="text-xs font-sans text-red-500">{error}</span>
          ) : credentials.length === 0 ? (
            <span className="text-xs font-sans text-amber-600 dark:text-amber-400">No passwords yet. Add one in Project Passwords first.</span>
          ) : (
            <select
              value={value?.credentialId || ""}
              onChange={(e) => onChange({ ...value, enabled: true, credentialId: e.target.value || undefined })}
              aria-label="Password that unlocks this project"
              className="h-9 px-3 rounded-xl bg-[var(--card)] border border-[var(--line)] text-sm font-sans text-[var(--ink)] outline-none focus:border-[var(--blue)]/60 cursor-pointer"
            >
              <option value="">Choose a password…</option>
              {credentials.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          {onManage && (
            <button type="button" onClick={onManage} className="text-xs font-sans font-medium text-[var(--blue)] hover:underline cursor-pointer">
              Manage passwords
            </button>
          )}
        </div>
      )}
      {enabled && !loading && !error && credentials.length > 0 && !value?.credentialId && (
        <p className="text-[11.5px] font-sans text-amber-600 dark:text-amber-400">Choose which password unlocks this project before saving.</p>
      )}
    </div>
  );
}
