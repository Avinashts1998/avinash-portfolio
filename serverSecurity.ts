// Server-side security helpers: admin verification, rate limiting, HTML escaping.
import type express from "express";
import fs from "fs";
import path from "path";

function cleanEnv(value?: string): string {
  return (value || "").trim().replace(/^["']|["']$/g, "").trim();
}

function readAppletConfig(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), "firebase-applet-config.json"), "utf-8"));
  } catch {
    return {};
  }
}

const appletConfig = readAppletConfig();

export const ADMIN_EMAIL = cleanEnv(
  process.env.ADMIN_EMAIL || process.env.VITE_ADMIN_EMAIL || "avinashts1122@gmail.com"
).toLowerCase();

const FIREBASE_API_KEY = cleanEnv(process.env.VITE_FIREBASE_API_KEY || appletConfig.apiKey);

// ── Admin verification ────────────────────────────────────────────────
// Firebase ID tokens are verified by Google's Identity Toolkit (accounts:lookup),
// which checks signature and expiry. Results are cached briefly per token.
const tokenCache = new Map<string, { email: string; until: number }>();
const TOKEN_CACHE_MS = 5 * 60 * 1000;

async function verifyIdToken(idToken: string): Promise<string | null> {
  const now = Date.now();
  const cached = tokenCache.get(idToken);
  if (cached && cached.until > now) return cached.email;
  if (!FIREBASE_API_KEY) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    const user = data?.users?.[0];
    if (!user || user.disabled) return null;
    const email = String(user.email || "").toLowerCase();

    if (tokenCache.size > 500) tokenCache.clear();
    tokenCache.set(idToken, { email, until: now + TOKEN_CACHE_MS });
    return email;
  } catch {
    return null;
  }
}

export async function isAdminRequest(req: express.Request): Promise<boolean> {
  const header = req.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  const email = await verifyIdToken(match[1].trim());
  return !!email && email === ADMIN_EMAIL;
}

/** Express middleware: only the signed-in admin may continue. */
export function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  isAdminRequest(req)
    .then((ok) => {
      if (ok) return next();
      res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Admin sign-in required." });
    })
    .catch(() => {
      res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Admin sign-in required." });
    });
}

// ── Rate limiting (in-memory, per IP) ─────────────────────────────────
export function rateLimit(opts: { windowMs: number; max: number; name: string }) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    let entry = hits.get(ip);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + opts.windowMs };
      hits.set(ip, entry);
    }
    entry.count++;
    if (hits.size > 5000) {
      for (const [key, value] of hits) if (value.reset <= now) hits.delete(key);
    }
    if (entry.count > opts.max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.reset - now) / 1000)));
      res.status(429).json({
        success: false,
        error: "RATE_LIMITED",
        message: "Too many requests. Please try again in a little while.",
      });
      return;
    }
    next();
  };
}

// ── Input helpers ─────────────────────────────────────────────────────
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value.trim());
}

/** Trim a string input and cap its length. Non-strings become "". */
export function capText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Only absolute https:// URLs pass; returns "" otherwise. */
export function safeHttpsUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** Write JSON atomically (temp file + rename) so a crash can't leave a half-written file. */
export function writeJsonAtomic(filePath: string, data: unknown) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

/**
 * Read a JSON array file. Returns null (not []) when the file exists but can't be
 * parsed, so callers can refuse to overwrite it instead of wiping the data.
 */
export function readJsonArray(filePath: string): any[] | null {
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
