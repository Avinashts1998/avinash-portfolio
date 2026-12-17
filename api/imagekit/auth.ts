import { isAdminApiRequest } from "../_adminAuth.js";
import crypto from "crypto";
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

  const publicKey = cleanEnv(
    process.env.IMAGEKIT_PUBLIC_KEY || process.env.VITE_IMAGEKIT_PUBLIC_KEY
  );

  const privateKey = cleanEnv(
    process.env.IMAGEKIT_PRIVATE_KEY || process.env.VITE_IMAGEKIT_PRIVATE_KEY
  );

  return {
    urlEndpoint,
    publicKey,
    privateKey,
    configured: Boolean(urlEndpoint && privateKey),
  };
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

  const { privateKey, publicKey, urlEndpoint, configured } = getImageKitConfig();
  if (!configured || !privateKey) {
    return res.status(503).json({
      error: "IMAGEKIT_NOT_CONFIGURED",
      message: describeMissingImageKitEnv({ urlEndpoint, publicKey, privateKey }, ["urlEndpoint", "publicKey", "privateKey"]),
    });
  }

  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 1800; // 30 minutes
  const signature = crypto
    .createHmac("sha1", privateKey)
    .update(token + expire)
    .digest("hex");

  return res.status(200).json({ token, expire, signature, publicKey, urlEndpoint });
}
