import { isAdminApiRequest } from "./_adminAuth.js";
import { configureLyra, readLyraConfigureInput, LyraConfigureError } from "../src/utils/lyraConfigure.js";

// Vercel version of the server's /api/lyra-configure route (admin only): the AI turns the
// sections written for a project into the brief Lyra answers from.
export default async function handler(req: any, res: any) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!(await isAdminApiRequest(req))) {
    return res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Admin sign-in required." });
  }

  const input = readLyraConfigureInput(req.body);
  if (!input) {
    return res.status(400).json({ success: false, error: "INVALID_REQUEST", message: "Add at least one section with a headline or content." });
  }
  try {
    const brief = await configureLyra(input);
    return res.status(200).json({ success: true, brief });
  } catch (err: any) {
    const code = err instanceof LyraConfigureError ? err.code : "AI_FAILED";
    console.error("[Lyra configure] Failed:", String(err?.message || err));
    return res.status(code === "NO_API_KEY" ? 503 : 502).json({
      success: false,
      error: code,
      message: code === "NO_API_KEY" ? "The Gemini API key isn't set on the server." : "The AI couldn't process the sections. Please try again.",
    });
  }
}

