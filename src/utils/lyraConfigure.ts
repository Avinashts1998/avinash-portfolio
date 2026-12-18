// Server-side only: shared by server.ts (Express) and api/lyra-configure.ts (Vercel).
// "Configure Lyra": the AI reads the sections Avinash wrote for a project and turns them into
// the knowledge brief Lyra answers from, plus a short spoken summary and suggested questions.
import { Type } from "@google/genai";
import { DEFAULT_MODELS, getClient, getGeminiApiKey } from "./aiChatCore.js";
import { LYRA_LIMITS, cleanLyraSections, hashLyraSections, type LyraBrief, type LyraSection } from "./lyraKnowledge.js";

export interface LyraConfigureInput {
  title: string;
  description: string;
  sections: LyraSection[];
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Reads the untrusted request body; null when there is nothing to configure from. */
export function readLyraConfigureInput(body: any): LyraConfigureInput | null {
  const title = str(body?.title, 160);
  const sections = cleanLyraSections(body?.sections);
  if (!title || !sections.length) return null;
  return { title, description: str(body?.description, 1500), sections };
}

const INSTRUCTION = `You prepare the knowledge brief for Lyra, a friendly AI voice guide on Avinash Shajan's design portfolio. Avinash is a Product Designer based in Dubai. Lyra answers visitors' questions about ONE of his projects, using only your brief.

You get the project's title and description and the sections Avinash wrote (a headline and content each). Produce:

1. topics: a clear, well-organised knowledge brief that Lyra can answer from, as a list of topics.
   - Each topic has a short title (for example "The problem", "Users and research", "Key design decisions", "Challenges", "Outcome"; use Avinash's own headlines where they fit) and points: one complete fact per point, as a plain sentence.
   - Keep EVERY fact from the sections: names, numbers, dates, tools, users, research, decisions and the reasons for them, challenges, results.
   - Never add, guess or embellish anything that isn't written. If sections disagree, keep both and say so.
   - Keep caveats too: what the notes say is not specified, not confirmed, or only a design intent rather than a shipped feature.
   - If the notes give instructions for the AI assistant (what to say, avoid or never assume), don't drop them: put them, reworded as clear rules, in a last topic titled exactly "Rules for Lyra".
   - No markdown. Talk about Avinash in the third person. Up to about 1,800 words in all.
2. summary: a warm 2-3 sentence spoken overview of the project (under 60 words), only from the facts.
3. questions: 5 short questions a visitor might ask (under 8 words each), each answerable from the brief. Make the first one "Tell me about this project".`;

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    topics: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          points: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["title", "points"],
      },
    },
    summary: { type: Type.STRING },
    questions: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["topics", "summary", "questions"],
};

export class LyraConfigureError extends Error {
  constructor(public code: "NO_API_KEY" | "AI_FAILED", message: string) {
    super(message);
  }
}

/** Builds Lyra's brief from the sections. Throws LyraConfigureError when the AI can't do it. */
export async function configureLyra(input: LyraConfigureInput): Promise<LyraBrief> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new LyraConfigureError("NO_API_KEY", "The Gemini API key isn't set on the server.");
  const ai = getClient(apiKey);

  const sourceText = [
    `Project title: ${input.title}`,
    input.description ? `Project description: ${input.description}` : "",
    "",
    "Sections written by Avinash:",
    ...input.sections.map((s, i) => `\n[${i + 1}] ${s.headline || "(no headline)"}\n${s.content || "(empty)"}`),
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  const preferred = (process.env.GEMINI_MODEL || "").trim();
  const models = preferred ? [preferred, ...DEFAULT_MODELS.filter((m) => m !== preferred)] : DEFAULT_MODELS;
  let lastError: unknown = null;

  for (const model of models) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response: any = await Promise.race([
        ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: sourceText }] }],
          config: {
            systemInstruction: INSTRUCTION,
            temperature: 0.2,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
            responseSchema: SCHEMA,
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Gemini model ${model} timed out`)), 60000);
        }),
      ]);
      const parsed = JSON.parse(String(response?.text || "").trim());
      const clean = (v: unknown) => str(v, 2000).replace(/^#{1,6}\s+/, "").replace(/\*\*(.*?)\*\*/g, "$1").replace(/^[•\-*]\s*/, "");
      // One block per topic: "Title:" then a bullet per fact, with a blank line between topics.
      const text = (Array.isArray(parsed?.topics) ? parsed.topics : [])
        .map((t: any) => {
          const points = (Array.isArray(t?.points) ? t.points : []).map(clean).filter(Boolean);
          const title = clean(t?.title).replace(/:$/, "");
          return points.length ? `${title ? `${title}:\n` : ""}${points.map((p: string) => `• ${p}`).join("\n")}` : "";
        })
        .filter(Boolean)
        .join("\n\n")
        .slice(0, LYRA_LIMITS.briefText);
      if (!text) throw new Error("The AI returned an empty brief.");
      return {
        text,
        summary: str(parsed?.summary, LYRA_LIMITS.summary),
        questions: (Array.isArray(parsed?.questions) ? parsed.questions : [])
          .map((q: unknown) => str(q, LYRA_LIMITS.question))
          .filter(Boolean)
          .slice(0, LYRA_LIMITS.questions),
        configuredAt: new Date().toISOString(),
        sourceHash: hashLyraSections(input.sections),
      };
    } catch (err: any) {
      lastError = err;
      console.warn(`[Lyra configure] Model ${model} failed:`, String(err?.message || err));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw new LyraConfigureError("AI_FAILED", String((lastError as any)?.message || "No AI model could process the sections."));
}
