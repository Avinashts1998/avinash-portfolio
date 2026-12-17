import { isAdminApiRequest } from "../_adminAuth.js";
import type { IncomingMessage, ServerResponse } from "http";

type ApiReq = IncomingMessage & { method?: string; query?: Record<string, any>; body?: any };
type ApiRes = ServerResponse & {
  status: (code: number) => ApiRes;
  json: (data: any) => void;
};

function cleanEnv(value?: string): string {
  return (value || "").trim().replace(/^["']|["']$/g, "").trim();
}

function getImageKitConfig() {
  const urlEndpoint = cleanEnv(
    process.env.IMAGEKIT_URL_ENDPOINT ||
      process.env.VITE_IMAGEKIT_URL_ENDPOINT ||
      process.env.IMAGEKIT_ENDPOINT
  ).replace(/\/+$/, "");

  const privateKey = cleanEnv(
    process.env.IMAGEKIT_PRIVATE_KEY || process.env.VITE_IMAGEKIT_PRIVATE_KEY
  );
  return { urlEndpoint, privateKey };
}

export default async function handler(req: ApiReq, res: ApiRes) {
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "Method not allowed" });
  }

  if (!(await isAdminApiRequest(req))) {
    return res.status(401).json({ error: "UNAUTHORIZED", message: "Admin sign-in required." });
  }

  try {
    const { privateKey, urlEndpoint } = getImageKitConfig();
    if (!privateKey) {
      return res.status(200).json({ success: true, result: "not_configured" });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const authHeader = "Basic " + Buffer.from(`${privateKey}:`).toString("base64");
    let fileId = typeof body.fileId === "string" ? body.fileId.trim() : "";
    const targetUrl =
      typeof body.url === "string"
        ? body.url.trim()
        : typeof body.publicId === "string" && body.publicId.startsWith("http")
        ? body.publicId.trim()
        : "";

    if (!fileId && targetUrl && urlEndpoint && targetUrl.startsWith(urlEndpoint)) {
      try {
        const parsed = new URL(targetUrl);
        const endpointPath = new URL(urlEndpoint).pathname.replace(/\/+$/, "");
        let relPath = parsed.pathname;
        if (endpointPath && relPath.startsWith(endpointPath)) {
          relPath = relPath.slice(endpointPath.length);
        }
        relPath = relPath.replace(/^\/tr:[^/]+/i, "");
        const segments = relPath.split("/").filter(Boolean);
        const fileName = segments.pop();
        const folderPath = segments.length > 0 ? `/${segments.join("/")}` : "/";

        if (fileName) {
          const q = new URLSearchParams({
            path: folderPath,
            searchQuery: `name = "${fileName.replace(/"/g, "")}"`,
            limit: "5",
          });
          const listRes = await fetch(`https://api.imagekit.io/v1/files?${q.toString()}`, {
            headers: { Authorization: authHeader },
          });
          if (listRes.ok) {
            const list: any[] = await listRes.json().catch(() => []);
            const exact = list.find((f) => f.filePath === relPath) || list[0];
            if (exact?.fileId) fileId = exact.fileId;
          }
        }
      } catch {
        // ignore lookup failure
      }
    }

    if (!fileId) {
      return res.status(200).json({ success: true, result: "file_not_found" });
    }

    const delRes = await fetch(`https://api.imagekit.io/v1/files/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      headers: { Authorization: authHeader },
    });

    if (delRes.ok || delRes.status === 204 || delRes.status === 404) {
      return res.status(200).json({ success: true, result: "ok", fileId });
    }

    return res.status(200).json({ success: true, result: `http_${delRes.status}` });
  } catch (err: any) {
    console.warn("[Serverless ImageKit Delete] Handled error:", err?.message || err);
    return res.status(200).json({ success: true, result: "handled" });
  }
}
