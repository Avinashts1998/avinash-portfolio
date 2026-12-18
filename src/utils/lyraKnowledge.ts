// Lyra's per-project knowledge, set up on the admin's "Configure Lyra" page:
// - sections: what Avinash writes, one headline + content each, as many as he needs
// - brief: what the AI made of those sections ("Configure Lyra"); Lyra answers from it
// Shared by the admin page, the project page and the server, so keep it free of browser APIs.

export interface LyraSection {
  id: string;
  headline: string;
  content: string;
}

export interface LyraBrief {
  /** The organised knowledge Lyra answers from. */
  text: string;
  /** A short spoken overview of the project. */
  summary: string;
  /** Questions visitors can ask, shown as suggestions. */
  questions: string[];
  /** When it was made (ISO). */
  configuredAt: string;
  /** Fingerprint of the sections it was made from, to spot later edits. */
  sourceHash: string;
}

export const LYRA_LIMITS = {
  sections: 20,
  headline: 120,
  content: 12000,
  briefText: 20000,
  summary: 600,
  questions: 6,
  question: 90,
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keeps only well-formed sections (with a headline or content), each field capped. */
export function cleanLyraSections(input: unknown): LyraSection[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((s: any, i) => ({
      id: str(s?.id, 40) || `s${i + 1}`,
      headline: str(s?.headline, LYRA_LIMITS.headline),
      content: str(s?.content, LYRA_LIMITS.content),
    }))
    .filter((s) => s.headline || s.content)
    .slice(0, LYRA_LIMITS.sections);
}

/** A short fingerprint of the sections' text, so the page can tell when the brief is out of date. */
export function hashLyraSections(sections: LyraSection[]): string {
  const text = cleanLyraSections(sections)
    .map((s) => `${s.headline}\u0000${s.content}`)
    .join("\u0001");
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length.toString(36)}-${(h >>> 0).toString(36)}`;
}

export function cleanLyraBrief(input: unknown): LyraBrief | null {
  const b = input as any;
  const text = str(b?.text, LYRA_LIMITS.briefText);
  if (!text) return null;
  return {
    text,
    summary: str(b?.summary, LYRA_LIMITS.summary),
    questions: Array.isArray(b?.questions)
      ? b.questions.map((q: unknown) => str(q, LYRA_LIMITS.question)).filter(Boolean).slice(0, LYRA_LIMITS.questions)
      : [],
    configuredAt: str(b?.configuredAt, 40),
    sourceHash: str(b?.sourceHash, 40),
  };
}

/** Lyra is on for a project unless the admin switched her off. */
export function isLyraEnabled(project: { lyraEnabled?: boolean } | undefined | null): boolean {
  return project?.lyraEnabled !== false;
}

export function newLyraSectionId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
