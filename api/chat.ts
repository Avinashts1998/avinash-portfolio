import { generateChatReply } from "../src/utils/aiChatCore.js";

// Vercel serverless version of the server's /api/chat route (same persona and fallbacks).
export default async function handler(req: any, res: any) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const cap = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const message = cap(req.body?.message, 2000).trim();
  if (!message) {
    return res.status(400).json({ error: "INVALID_REQUEST", message: "Message is required." });
  }
  const history = Array.isArray(req.body?.history)
    ? req.body.history.slice(-10).map((h: any) => ({ sender: cap(h?.sender, 20), text: cap(h?.text, 2000) }))
    : [];

  const { reply, source } = await generateChatReply(message, history);
  return res.status(200).json({ success: true, reply, source });
}
