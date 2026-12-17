import React, { useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { ORION_NOTE_FIELDS, OrionNotes, countOrionNotes } from "../../utils/orionNotes";

/**
 * Admin editor for a project's Orion notes: what the Ask Orion assistant on the project page
 * is allowed to say about this project. Orion answers only from these notes plus the
 * project's description and key contributions.
 */
export default function OrionNotesInput({
  value,
  onChange,
}: {
  value: OrionNotes | undefined;
  onChange: (next: OrionNotes) => void;
}) {
  const notes = value || {};
  const filled = countOrionNotes(notes);
  const [open, setOpen] = useState(filled > 0);

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)]/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer"
      >
        <span className="w-8 h-8 shrink-0 rounded-full bg-[var(--blue)]/10 text-[var(--blue)] flex items-center justify-center">
          <Sparkles size={15} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-sans font-semibold text-[var(--ink)]">Orion notes</span>
          <span className="block text-xs font-sans text-[var(--ink-soft)]">
            What Orion, the AI guide on this project page, can tell visitors. Orion only uses what you write here.
          </span>
        </span>
        <span
          className={`shrink-0 text-[11px] font-sans font-medium px-2 py-0.5 rounded-full tabular-nums ${
            filled > 0 ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-neutral-500/10 text-[var(--ink-soft)]"
          }`}
        >
          {filled}/{ORION_NOTE_FIELDS.length} filled
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-[var(--ink-soft)] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-4 border-t border-[var(--line)]/60 pt-4">
          {ORION_NOTE_FIELDS.map((field) => {
            const text = notes[field.key] || "";
            return (
              <label key={field.key} className="block space-y-1.5">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-xs font-sans font-semibold text-[var(--ink)]">{field.label}</span>
                  <span className="text-[10.5px] font-mono text-[var(--muted)] tabular-nums">
                    {text.length}/{field.max}
                  </span>
                </span>
                <textarea
                  rows={field.rows}
                  maxLength={field.max}
                  value={text}
                  onChange={(e) => onChange({ ...notes, [field.key]: e.target.value })}
                  placeholder={field.placeholder}
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5 text-sm font-sans text-[var(--ink)] placeholder:text-[var(--muted)]/60 focus:outline-none focus:border-[var(--blue)] resize-y leading-relaxed"
                />
                <span className="block text-[11px] font-sans text-[var(--ink-soft)]">{field.hint}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
