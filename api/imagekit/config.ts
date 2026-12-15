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

export default function handler(req: ApiReq, res: ApiRes) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "Method not allowed" });
  }

  const { urlEndpoint, publicKey, privateKey, configured } = getImageKitConfig();
  return res.status(200).json({
    configured,
    hasUrlEndpoint: Boolean(urlEndpoint),
    hasPublicKey: Boolean(publicKey),
    hasPrivateKey: Boolean(privateKey),
    urlEndpoint,
    publicKey,
  });
}
