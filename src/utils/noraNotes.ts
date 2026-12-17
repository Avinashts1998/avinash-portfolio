// Nora notes: the per-project facts that Nora (the AI guide on project pages) may use.
// Shared by the admin editor, the project page and the server, so keep it free of browser APIs.

export interface NoraNotes {
  summary?: string;
  problem?: string;
  audience?: string;
  decisions?: string;
  challenges?: string;
  outcome?: string;
}

export type NoraNoteKey = keyof NoraNotes;

export const NORA_NOTE_FIELDS: {
  key: NoraNoteKey;
  label: string;
  promptLabel: string;
  placeholder: string;
  hint: string;
  rows: number;
  max: number;
}[] = [
  {
    key: "summary",
    label: "30-second summary",
    promptLabel: "Summary",
    placeholder: "What the project is, who it's for, and what you did on it, in a few spoken sentences.",
    hint: "Read aloud when a visitor presses Listen. 2–4 sentences, written to be spoken.",
    rows: 3,
    max: 700,
  },
  {
    key: "problem",
    label: "The problem",
    promptLabel: "Problem",
    placeholder: "What wasn't working, for whom, and how you knew.",
    hint: "The problem or goal behind the project.",
    rows: 3,
    max: 1200,
  },
  {
    key: "audience",
    label: "Who it's for",
    promptLabel: "Users and research",
    placeholder: "Target users, and any research you did (interviews, surveys, competitor review).",
    hint: "Users, and what you learned about them.",
    rows: 3,
    max: 1200,
  },
  {
    key: "decisions",
    label: "Key design decisions and why",
    promptLabel: "Key design decisions",
    placeholder: "• Chose a bottom tab bar over a hamburger menu because…\n• …",
    hint: "The choices you made and the reasons. One per line works well.",
    rows: 5,
    max: 2000,
  },
  {
    key: "challenges",
    label: "Challenges",
    promptLabel: "Challenges",
    placeholder: "Constraints, trade-offs, things that were hard and how you handled them.",
    hint: "What was difficult and how you solved it.",
    rows: 4,
    max: 1500,
  },
  {
    key: "outcome",
    label: "Outcome",
    promptLabel: "Outcome and impact",
    placeholder: "What shipped, results or metrics, feedback, what you would do next.",
    hint: "Only real results. Nora will not invent numbers.",
    rows: 3,
    max: 1200,
  },
];

export function countNoraNotes(notes: NoraNotes | undefined | null): number {
  if (!notes) return 0;
  return NORA_NOTE_FIELDS.filter((f) => (notes[f.key] || "").trim().length > 0).length;
}

/** Keeps only known fields, trimmed and capped. Safe for untrusted input. */
export function cleanNoraNotes(input: unknown): NoraNotes {
  const out: NoraNotes = {};
  if (!input || typeof input !== "object") return out;
  for (const f of NORA_NOTE_FIELDS) {
    const v = (input as Record<string, unknown>)[f.key];
    if (typeof v === "string" && v.trim()) out[f.key] = v.trim().slice(0, f.max);
  }
  return out;
}
