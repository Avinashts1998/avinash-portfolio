import { isAdminApiRequest, isAllowedPublicUpload } from "../_adminAuth.js";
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

  return {
    urlEndpoint,
    privateKey,
    configured: Boolean(urlEndpoint && privateKey),
  };
}

function sanitizeImageKitFolder(rawFolder?: string): string {
  if (!rawFolder || typeof rawFolder !== "string") return "/portfolio";
  const cleaned = rawFolder
    .replace(/\.\./g, "")
    .replace(/[^a-zA-Z0-9/_-]/g, "_")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return cleaned ? `/${cleaned}` : "/portfolio";
}

function sanitizeImageKitFileName(rawName?: string, fallbackExt = "bin"): string {
  const base = (rawName || `asset_${Date.now()}`)
    .split("/")
    .pop()
    ?.replace(/\.\./g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!base) return `asset_${Date.now()}.${fallbackExt}`;
  return base;
}

function isAllowedMediaFetchUrl(rawUrl: string, urlEndpoint: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }

    let configuredIkHost = "";
    try {
      if (urlEndpoint) configuredIkHost = new URL(urlEndpoint).hostname.toLowerCase();
    } catch {
      configuredIkHost = "";
    }

    return (
      host === "ik.imagekit.io" ||
      host.endsWith(".imagekit.io") ||
      Boolean(configuredIkHost && host === configuredIkHost)
    );
  } catch {
    return false;
  }
}

/** Names (never values) of the ImageKit variables this deployment is missing, plus where it runs. */
function describeMissingImageKitEnv(need: { urlEndpoint?: string; publicKey?: string; privateKey?: string }, keys: ("urlEndpoint" | "publicKey" | "privateKey")[]): string {
  const names: Record<string, string> = {
    urlEndpoint: "IMAGEKIT_URL_ENDPOINT",
    publicKey: "IMAGEKIT_PUBLIC_KEY",
    privateKey: "IMAGEKIT_PRIVATE_KEY",
  };
  const missing = keys.filter((k) => !need[k]).map((k) => names[k]);
  const env = process.env.VERCEL_ENV || "unknown";
  const host = process.env.VERCEL_URL ? ` (${process.env.VERCEL_URL})` : "";
  return `ImageKit is not configured on this deployment: missing ${missing.join(", ") || "variables"} in the Vercel "${env}" environment${host}. Add them in Vercel → Settings → Environment Variables for ${env === "production" ? "Production" : env === "preview" ? "Preview" : "this environment"}, then redeploy.`;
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
    const parsed = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (!isAllowedPublicUpload(parsed)) return res.status(401).json({ error: "UNAUTHORIZED", message: "Admin sign-in required." });
  }

  try {
    const { privateKey, urlEndpoint, configured } = getImageKitConfig();
    if (!configured || !privateKey) {
      return res.status(503).json({
        error: "IMAGEKIT_NOT_CONFIGURED",
        message: describeMissingImageKitEnv({ urlEndpoint, privateKey }, ["urlEndpoint", "privateKey"]),
      });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const { file, fileName, folder, publicId, tags, useUniqueFileName } = body;

    if (!file || typeof file !== "string") {
      return res.status(400).json({
        error: "MISSING_FILE",
        message: "file (base64 data URI or allowed HTTPS URL) is required",
      });
    }

    if (file.startsWith("http://") || file.startsWith("https://")) {
      if (!isAllowedMediaFetchUrl(file, urlEndpoint)) {
        return res.status(400).json({
          error: "DISALLOWED_URL",
          message: "Remote upload URL host is not allowed.",
        });
      }
    }

    const inferredExt = (() => {
      const m = /^data:[^/]+\/([a-zA-Z0-9+.-]+);base64,/.exec(file);
      if (m?.[1]) return m[1].replace("jpeg", "jpg").replace("svg+xml", "svg");
      return "bin";
    })();

    const targetFolder = sanitizeImageKitFolder(folder || "portfolio");
    const targetName = sanitizeImageKitFileName(
      fileName || publicId || `media_${Date.now()}.${inferredExt}`,
      inferredExt
    );
    const authHeader = "Basic " + Buffer.from(`${privateKey}:`).toString("base64");

    const formData = new FormData();
    formData.append("file", file);
    formData.append("fileName", targetName);
    formData.append("folder", targetFolder);
    formData.append("useUniqueFileName", useUniqueFileName === false ? "false" : "true");
    if (Array.isArray(tags) && tags.length > 0) {
      formData.append("tags", tags.join(","));
    }

    const response = await fetch("https://upload.imagekit.io/api/v1/files/upload", {
      method: "POST",
      headers: {
        Authorization: authHeader,
      },
      body: formData,
    });

    const data: any = await response.json().catch(() => ({}));
    if (!response.ok || !data?.url) {
      return res.status(response.status >= 400 ? response.status : 500).json({
        error: "UPLOAD_FAILED",
        message: data?.message || data?.help || `ImageKit upload failed (HTTP ${response.status})`,
      });
    }

    return res.status(200).json({
      success: true,
      url: String(data.url),
      fileId: String(data.fileId || ""),
      publicId: String(data.filePath || data.fileId || ""),
      filePath: String(data.filePath || ""),
      name: String(data.name || targetName),
      bytes: Number(data.size || 0),
      fileType: String(data.fileType || ""),
      thumbnailUrl: String(data.thumbnailUrl || ""),
    });
  } catch (err: any) {
    console.error("[Serverless ImageKit Upload] Failed:", err?.message || err);
    return res.status(500).json({
      error: "UPLOAD_FAILED",
      message: err?.message || "Failed to upload media to ImageKit",
    });
  }
}
