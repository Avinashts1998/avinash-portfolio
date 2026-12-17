import { isAdminApiRequest } from "../_adminAuth.js";
import type { IncomingMessage, ServerResponse } from "http";

type ApiReq = IncomingMessage & { method?: string; query?: Record<string, any>; body?: any };
type ApiRes = ServerResponse & {
  status: (code: number) => ApiRes;
  json: (data: any) => void;
};

function sanitizeImageKitFolder(rawFolder?: string): string {
  if (!rawFolder || typeof rawFolder !== "string") return "/portfolio";
  const cleaned = rawFolder
    .replace(/\.\./g, "")
    .replace(/[^a-zA-Z0-9/_-]/g, "_")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return cleaned ? `/${cleaned}` : "/portfolio";
}

export default async function handler(req: ApiReq, res: ApiRes) {
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "Method not allowed" });
  }

  if (!(await isAdminApiRequest(req))) {
    return res.status(401).json({ error: "UNAUTHORIZED", message: "Admin sign-in required." });
  }

  try {
    const privateKey = (
      process.env.IMAGEKIT_PRIVATE_KEY ||
      process.env.VITE_IMAGEKIT_PRIVATE_KEY ||
      ""
    )
      .trim()
      .replace(/^["']|["']$/g, "")
      .trim();
    if (!privateKey) {
      return res.status(503).json({
        success: false,
        error: "IMAGEKIT_NOT_CONFIGURED",
        message: "IMAGEKIT_PRIVATE_KEY is not configured on the server.",
      });
    }

    const searchPath = typeof req.query?.path === "string" ? req.query.path : undefined;
    const authHeader = "Basic " + Buffer.from(`${privateKey}:`).toString("base64");
    const allFiles: any[] = [];
    const limit = 1000;
    let skip = 0;

    for (let page = 0; page < 5; page++) {
      const query = new URLSearchParams({
        limit: String(limit),
        skip: String(skip),
      });
      if (searchPath) {
        query.set("path", sanitizeImageKitFolder(searchPath));
      }

      const ikRes = await fetch(`https://api.imagekit.io/v1/files?${query.toString()}`, {
        headers: { Authorization: authHeader },
      });

      if (!ikRes.ok) {
        const errData: any = await ikRes.json().catch(() => ({}));
        throw new Error(errData?.message || `ImageKit list failed (HTTP ${ikRes.status})`);
      }

      const batch: any[] = await ikRes.json().catch(() => []);
      if (!Array.isArray(batch) || batch.length === 0) break;

      for (const item of batch) {
        if (item && item.type === "file") {
          allFiles.push({
            fileId: item.fileId,
            name: item.name,
            filePath: item.filePath,
            url: item.url,
            fileType: item.fileType,
            size: item.size,
            mime: item.mime,
            updatedAt: item.updatedAt,
          });
        }
      }

      if (batch.length < limit) break;
      skip += limit;
    }

    return res.status(200).json({
      success: true,
      count: allFiles.length,
      files: allFiles,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "LIST_FAILED",
      message: err?.message || "Could not list ImageKit files",
    });
  }
}
