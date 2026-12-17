import { generateOrionReply, readOrionProject } from "../src/utils/orionCore.js";

// Vercel serverless version of the server's /api/orion route: Orion, the AI guide on project pages.
export default async function handler(req: any, res: any) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const cap = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const message = cap(req.body?.message, 1000).trim();
  const project = readOrionProject(req.body?.project);
  if (!message || !project) {
    return res.status(400).json({ error: "INVALID_REQUEST", message: "A message and a project are required." });
  }
  const history = Array.isArray(req.body?.history)
    ? req.body.history.slice(-8).map((h: any) => ({ sender: cap(h?.sender, 20), text: cap(h?.text, 1500) }))
    : [];

  const { reply, source } = await generateOrionReply(message, history, project);
  return res.status(200).json({ success: true, reply, source });
}
