// Shared admin check for Vercel functions (files starting with "_" are not routes).
// Verifies the Firebase ID token in "Authorization: Bearer <token>" via Google's
// Identity Toolkit and requires it to belong to the admin email.
import type { IncomingMessage } from "http";

function cleanEnv(value?: string): string {
  return (value || "").trim().replace(/^["']|["']$/g, "").trim();
}

const ADMIN_EMAIL = cleanEnv(
  process.env.ADMIN_EMAIL || process.env.VITE_ADMIN_EMAIL || "avinashts1122@gmail.com"
).toLowerCase();

export async function isAdminApiRequest(req: IncomingMessage): Promise<boolean> {
  const apiKey = cleanEnv(process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY);
  const header = String(req.headers?.authorization || "");
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || !apiKey) return false;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: match[1].trim() }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return false;
    const data: any = await res.json();
    const user = data?.users?.[0];
    return !!user && !user.disabled && String(user.email || "").toLowerCase() === ADMIN_EMAIL;
  } catch {
    return false;
  }
}

/** Visitors may upload one small image into home/testimonial/<name>/ only. */
export function isAllowedPublicUpload(body: any): boolean {
  const file = body?.file;
  const folder = body?.folder;
  return (
    typeof folder === "string" &&
    /^\/?home\/testimonial\/[a-z0-9_]{1,60}\/?$/.test(folder) &&
    typeof file === "string" &&
    /^data:image\/(png|jpe?g|webp);base64,/.test(file) &&
    file.length <= Math.ceil(3 * 1024 * 1024 * 1.37)
  );
}
