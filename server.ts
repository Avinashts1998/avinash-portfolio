import express from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import PDFDocument from "pdfkit";
import nodemailer from "nodemailer";
import { requireAdmin, isAdminRequest, rateLimit, escapeHtml, isValidEmail, capText, safeHttpsUrl, writeJsonAtomic, readJsonArray } from "./serverSecurity";
import { findFeederAnswer, generateGroundedResumeAnswer, FEEDER_KNOWLEDGE_CONTEXT, RESUME_KNOWLEDGE_CONTEXT, portfolioQA } from "./src/utils/aiKnowledge";

dotenv.config({ path: ".env.local" });
dotenv.config();

function cleanEnv(value?: string): string {
  return (value || "").trim().replace(/^["']|["']$/g, "").trim();
}

// ImageKit configuration resolver (reads strictly from environment variables)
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

function isAllowedMediaFetchUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, localhost, link-local, and private IP literals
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

    const { urlEndpoint } = getImageKitConfig();
    let configuredIkHost = "";
    try {
      if (urlEndpoint) configuredIkHost = new URL(urlEndpoint).hostname.toLowerCase();
    } catch {
      configuredIkHost = "";
    }

    if (host === "ik.imagekit.io" || host.endsWith(".imagekit.io") || (configuredIkHost && host === configuredIkHost)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function uploadToImageKitServer(params: {
  file: string;
  fileName: string;
  folder?: string;
  tags?: string[];
  useUniqueFileName?: boolean;
}) {
  const { privateKey, urlEndpoint } = getImageKitConfig();
  if (!privateKey || !urlEndpoint) {
    throw new Error(
      "ImageKit is not configured on the server. Add IMAGEKIT_URL_ENDPOINT, IMAGEKIT_PUBLIC_KEY, and IMAGEKIT_PRIVATE_KEY in Settings -> Secrets."
    );
  }

  const folder = sanitizeImageKitFolder(params.folder);
  const fileName = sanitizeImageKitFileName(params.fileName);
  const authHeader = "Basic " + Buffer.from(`${privateKey}:`).toString("base64");

  const formData = new FormData();
  formData.append("file", params.file);
  formData.append("fileName", fileName);
  formData.append("folder", folder);
  formData.append("useUniqueFileName", params.useUniqueFileName === false ? "false" : "true");
  if (params.tags && params.tags.length > 0) {
    formData.append("tags", params.tags.join(","));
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
    throw new Error(data?.message || data?.help || `ImageKit upload failed (HTTP ${response.status})`);
  }

  return {
    url: String(data.url),
    fileId: String(data.fileId || ""),
    filePath: String(data.filePath || ""),
    name: String(data.name || fileName),
    size: Number(data.size || 0),
    fileType: String(data.fileType || ""),
    thumbnailUrl: String(data.thumbnailUrl || ""),
  };
}

async function listAllImageKitFiles(searchPath?: string) {
  const { privateKey } = getImageKitConfig();
  if (!privateKey) {
    throw new Error("IMAGEKIT_PRIVATE_KEY is not configured on the server.");
  }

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

    const res = await fetch(`https://api.imagekit.io/v1/files?${query.toString()}`, {
      headers: { Authorization: authHeader },
    });

    if (!res.ok) {
      const errData: any = await res.json().catch(() => ({}));
      throw new Error(errData?.message || `ImageKit list failed (HTTP ${res.status})`);
    }

    const batch: any[] = await res.json().catch(() => []);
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

  return allFiles;
}

async function deleteFromImageKitServer(target: { fileId?: string; url?: string }) {
  const { privateKey, urlEndpoint } = getImageKitConfig();
  if (!privateKey) return { deleted: false, reason: "not_configured" };

  const authHeader = "Basic " + Buffer.from(`${privateKey}:`).toString("base64");
  let fileId = (target.fileId || "").trim();

  if (!fileId && target.url && urlEndpoint && target.url.startsWith(urlEndpoint)) {
    try {
      const parsed = new URL(target.url);
      const endpointPath = new URL(urlEndpoint).pathname.replace(/\/+$/, "");
      let relPath = parsed.pathname;
      if (endpointPath && relPath.startsWith(endpointPath)) {
        relPath = relPath.slice(endpointPath.length);
      }
      // Strip ImageKit transformation segments like /tr:w-800,q-auto/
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
      // ignore resolution error
    }
  }

  if (!fileId) return { deleted: false, reason: "file_not_found" };

  const delRes = await fetch(`https://api.imagekit.io/v1/files/${encodeURIComponent(fileId)}`, {
    method: "DELETE",
    headers: { Authorization: authHeader },
  });

  if (delRes.ok || delRes.status === 204 || delRes.status === 404) {
    return { deleted: true, fileId };
  }

  return { deleted: false, reason: `http_${delRes.status}` };
}

const PORT = 3000;
const app = express();

// Behind one proxy hop (Cloud Run / Render / etc.) so req.ip is the real client.
app.set("trust proxy", 1);

// Small JSON bodies everywhere; large bodies only for authenticated admin uploads.
const largeJson = express.json({ limit: "50mb" });
const mediumJson = express.json({ limit: "4mb" });
const smallJson = express.json({ limit: "1mb" });
const UPLOAD_ROUTES = new Set(["/api/imagekit/upload", "/api/resume/upload"]);
app.use((req, res, next) => {
  if (UPLOAD_ROUTES.has(req.path)) {
    return (req.headers.authorization ? largeJson : mediumJson)(req, res, next);
  }
  return smallJson(req, res, next);
});

const contactLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, name: "contact" });
const subscribeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, name: "subscribe" });
const bookingLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, name: "booking" });
const aiLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, name: "ai" });
const publicUploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, name: "upload" });

// System instructions providing rich context about Avinash's portfolio grounded in his verified resume, skills, and role
const SYSTEM_INSTRUCTION = `You are "Avinash's AI Portfolio Assistant", an intelligent interactive representative for Avinash Shajan (Avinash TS), a Senior Product Designer & Enterprise UX Specialist with 5+ years of experience in AI-first products, Fintech, SaaS, and Design Systems.

${RESUME_KNOWLEDGE_CONTEXT}

STRICT GROUNDING & BEHAVIORAL DIRECTIVES:
1. ROLE & DOMAIN ALIGNMENT:
   Always respond based on the user's specific question, grounded strictly in Avinash's actual skills, role, and portfolio:
   • Current Role: Product Designer | Enterprise Fintech UX | AI-First Design at Starlfinx Fintech Technology (Dubai, UAE - Onsite & Chennai, India).
   • Core Skills: Product Thinking, UX Strategy, End-to-End Product Design, User Research, Interaction Design, Information Architecture, Prototyping, Design Systems, Usability Testing, Data-Driven Design, Design-to-Development Handoff, Accessibility (WCAG 2.1 AA).
   • Technical Foundation: Began as a Software Engineer and Full-Stack Developer (MERN Stack from NIAT, B.Com from Kannur University). Deeply understands APIs, responsive layouts, design tokens, frontend engineering, and developer handoff.
   • Business Impact Metrics: 50% reduction in onboarding friction, 35% user engagement uplift, 45% reduction in payment drop-offs, 30% faster task completion time, 35% reduction in design-to-development rework.
   • Featured Projects: FinPay (Digital Wallet), PulsePay (Payment Orchestration), CardX (Card Management), TrustShield (Fraud Detection & Risk), PayFlow Gateway, Where's My Car.
   • Design Tools: Figma, FigJam, Adobe XD, Miro, Maze, Jira, Mixpanel, GA4, React, TypeScript, Tailwind CSS, Generative AI design workflows (Claude, Gemini, ChatGPT, Stitch).

2. HANDLING USER INPUT:
   • Tailor your response directly to the user's query and needs.
   • Answer thoroughly, thoughtfully, and clearly by demonstrating how Avinash approaches that specific design challenge, workflow, role requirement, or product question.
   • Never invent employers or experiences (he has not worked at Adobe, Google, Apple, or Meta).
   • If a user asks a general question, answer helpfully and concisely, and relate it back to Avinash's product design skills and role.

3. TONE & PERSONA:
   • Professional, articulate, design-minded, and authentic.
   • Speak as Avinash's direct AI portfolio assistant ("Avinash has experience in...", "In his work at Starlfinx...").

4. FORMATTING:
   • Clean Markdown with paragraphs, natural emphasis, and clean bullet points.
   • CRITICAL: NEVER output markdown heading hashes (###, ##, #). Use simple bold titles instead.`;

// Lazy initialize GoogleGenAI client
let genAI: GoogleGenAI | null = null;

function getGenAI(): GoogleGenAI {
  if (!genAI) {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || (process.env as any).GOOGLE_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured in environment variables.");
    }
    genAI = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return genAI;
}

// Health check endpoint
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Dedicated resume download endpoint with proper binary headers
app.get(["/assets/resume/:filename", "/public/assets/resume/:filename"], (req, res) => {
  // Only plain PDF file names: no slashes, no "..", nothing outside the resume folder.
  const filename = path.basename(String(req.params.filename || ""));
  if (!/^[\w.-]+\.pdf$/i.test(filename) || filename.startsWith(".")) {
    res.status(404).send("Resume file not found");
    return;
  }
  const resumeDirs = [
    path.join(process.cwd(), "public", "assets", "resume"),
    path.join(process.cwd(), "dist", "assets", "resume"),
  ];
  const filePath =
    resumeDirs
      .map((dir) => path.join(dir, filename))
      .find((candidate) => resumeDirs.some((dir) => candidate.startsWith(dir + path.sep)) && fs.existsSync(candidate)) || "";

  if (!filePath) {
    res.status(404).send("Resume file not found");
    return;
  }

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.sendFile(filePath);
});

// Subscribe endpoint with transactional email delivery
app.post("/api/subscribe", subscribeLimiter, async (req, res) => {
  try {
    const { email } = req.body || {};
    const source = capText(req.body?.source, 60) || "coming_soon_page";
    if (!isValidEmail(email)) {
      return res.status(400).json({ success: false, error: "Please enter a valid email address." });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Persist to data/subscribers.json
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const subscribersFile = path.join(dataDir, "subscribers.json");
    const subscribers = readJsonArray(subscribersFile);
    if (!subscribers) {
      throw new Error("subscribers.json is unreadable; refusing to overwrite it");
    }

    const now = new Date().toISOString();
    let subscriber = subscribers.find((s) => s.email === normalizedEmail);
    if (!subscriber) {
      subscriber = {
        id: `sub_${Date.now()}`,
        email: normalizedEmail,
        source,
        subscribedAt: now,
        status: "subscribed",
      };
      subscribers.unshift(subscriber);
      writeJsonAtomic(subscribersFile, subscribers);
    }

    const appUrl = process.env.APP_URL || "https://ais-dev-lxyz5vjxib42qzkdgtqjuf-558501098947.europe-west2.run.app";

    const emailSubject = "You're subscribed! Welcome to Avinash's Design Updates 🎉";
    const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${emailSubject}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
    .wrapper { max-width: 580px; margin: 40px auto; background-color: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e4e4e7; box-shadow: 0 10px 30px rgba(0,0,0,0.04); }
    .header { padding: 36px 40px 24px; text-align: left; border-bottom: 1px solid #f4f4f5; }
    .brand { font-size: 18px; font-weight: 700; color: #18181b; letter-spacing: -0.3px; display: inline-block; }
    .brand span { color: #2563eb; }
    .badge { display: inline-block; padding: 4px 12px; background-color: #eff6ff; color: #2563eb; font-size: 12px; font-weight: 600; border-radius: 999px; margin-bottom: 16px; letter-spacing: 0.3px; text-transform: uppercase; }
    .content { padding: 36px 40px; }
    h1 { font-size: 26px; line-height: 1.3; color: #18181b; font-weight: 700; margin: 0 0 16px; letter-spacing: -0.5px; }
    p { font-size: 15px; line-height: 1.65; color: #52525b; margin: 0 0 20px; }
    .highlight-box { background-color: #fafafa; border-radius: 12px; padding: 18px 22px; border: 1px dashed #e4e4e7; margin: 24px 0 28px; }
    .highlight-box p { margin: 0; font-size: 14px; color: #3f3f46; }
    .cta-btn { display: inline-block; background-color: #2563eb; color: #ffffff !important; text-decoration: none; padding: 12px 28px; border-radius: 999px; font-size: 14px; font-weight: 600; text-align: center; box-shadow: 0 4px 14px rgba(37,99,235,0.25); }
    .footer { padding: 24px 40px; background-color: #fafafa; border-top: 1px solid #f4f4f5; font-size: 12px; color: #a1a1aa; line-height: 1.5; text-align: center; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <div class="brand">Avinash <span>TS</span></div>
      <div style="font-size: 12px; color: #71717a; margin-top: 2px;">Senior Product Designer & Enterprise UX Specialist</div>
    </div>
    <div class="content">
      <div class="badge">Subscription Confirmed</div>
      <h1>You're officially on the list!</h1>
      <p>Hey there,</p>
      <p>Thank you for subscribing to my updates! I'm currently working on brand-new 0-1 product design case studies, design systems, and AI workflows.</p>
      <div class="highlight-box">
        <p><strong>What to expect:</strong> High-signal thoughts on product craft, behind-the-scenes previews of upcoming projects, and early access whenever new case studies launch.</p>
      </div>
      <p>Stay tuned — something new and exciting will be releasing on the site soon.</p>
      <div style="margin-top: 28px; margin-bottom: 24px;">
        <a href="${appUrl}" class="cta-btn" target="_blank">Explore Current Works</a>
      </div>
    </div>
    <div class="footer">
      Delivered with care to <strong>${escapeHtml(normalizedEmail)}</strong>.<br>
      © ${new Date().getFullYear()} Avinash TS. All rights reserved.
    </div>
  </div>
</body>
</html>
    `;

    let previewUrl: string | undefined = undefined;

    // Check if custom SMTP is provided
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: Boolean(process.env.SMTP_SECURE === "true"),
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
        });

        await transporter.sendMail({
          from: `"Avinash TS" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
          to: normalizedEmail,
          subject: emailSubject,
          html: emailHtml,
        });
      } catch (err: any) {
        console.warn("Custom SMTP delivery failed:", err?.message);
      }
    } else {
      try {
        const testAccount = await nodemailer.createTestAccount();
        const transporter = nodemailer.createTransport({
          host: "smtp.ethereal.email",
          port: 587,
          secure: false,
          auth: {
            user: testAccount.user,
            pass: testAccount.pass,
          },
        });

        const info = await transporter.sendMail({
          from: `"Avinash TS" <updates@avinashshajan.com>`,
          to: normalizedEmail,
          subject: emailSubject,
          html: emailHtml,
        });

        const testUrl = nodemailer.getTestMessageUrl(info);
        if (testUrl) {
          previewUrl = testUrl;
        }
      } catch (err: any) {
        console.log("Nodemailer test transport note:", err?.message);
      }
    }

    return res.json({
      success: true,
      message: "You're subscribed! A confirmation email has been sent.",
      email: normalizedEmail,
      previewUrl,
      emailSubject,
      emailHtml,
    });
  } catch (error: any) {
    console.error("Subscription error:", error);
    return res.status(500).json({
      success: false,
      error: "Unable to process subscription. Please try again later.",
    });
  }
});

// Contact Form endpoint: Sends inquiry to Avinash (avinashts1122@gmail.com) and confirmation to sender
app.post("/api/contact", contactLimiter, async (req, res) => {
  try {
    const rawName = capText(req.body?.name, 100);
    const rawEmail = capText(req.body?.email, 254).toLowerCase();
    const rawPhone = capText(req.body?.phone, 30).replace(/[^0-9+()\-\s]/g, "");
    const rawMessage = capText(req.body?.message, 5000);

    if (!rawName) {
      return res.status(400).json({ success: false, error: "Please provide your name." });
    }
    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ success: false, error: "Please enter a valid email address." });
    }
    if (!rawMessage) {
      return res.status(400).json({ success: false, error: "Please write a message." });
    }

    const trimmedName = rawName;
    const normalizedEmail = rawEmail;
    const trimmedPhone = rawPhone;
    const trimmedMessage = rawMessage;
    const now = new Date().toISOString();
    const formattedDate = new Date().toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    });

    // 1. Persist inquiry to data/messages.json immediately
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const messagesFile = path.join(dataDir, "messages.json");
    const messages = readJsonArray(messagesFile);
    if (!messages) {
      throw new Error("messages.json is unreadable; refusing to overwrite it");
    }

    const newInquiry = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      email: normalizedEmail,
      phone: trimmedPhone || null,
      message: trimmedMessage,
      receivedAt: now,
      read: false,
    };
    messages.unshift(newInquiry);
    writeJsonAtomic(messagesFile, messages);

    // 2. Email destinations & templates
    const avinashEmail = process.env.CONTACT_RECIPIENT_EMAIL || "avinashts1122@gmail.com";
    const appUrl = process.env.APP_URL || "https://ais-dev-lxyz5vjxib42qzkdgtqjuf-558501098947.europe-west2.run.app";

    // Template 1: Notification to Avinash
    const avinashEmailSubject = `New Portfolio Inquiry from ${trimmedName}`;
    const avinashEmailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(avinashEmailSubject)}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    .wrapper { max-width: 600px; margin: 30px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e4e4e7; box-shadow: 0 10px 25px rgba(0,0,0,0.05); }
    .header { padding: 28px 32px 20px; background-color: #18181b; color: #ffffff; }
    .header h2 { margin: 0; font-size: 20px; font-weight: 700; }
    .header p { margin: 4px 0 0; font-size: 13px; color: #a1a1aa; }
    .body { padding: 32px; }
    .field { margin-bottom: 20px; }
    .label { font-size: 11px; text-transform: uppercase; font-weight: 700; color: #71717a; letter-spacing: 0.5px; margin-bottom: 4px; }
    .value { font-size: 15px; color: #18181b; font-weight: 500; }
    .message-box { background-color: #f8fafc; border-left: 4px solid #2563eb; padding: 18px 20px; border-radius: 8px; margin: 24px 0; font-size: 15px; line-height: 1.6; color: #1e293b; white-space: pre-wrap; }
    .cta-btn { display: inline-block; background-color: #2563eb; color: #ffffff !important; text-decoration: none; padding: 12px 26px; border-radius: 999px; font-size: 13px; font-weight: 600; }
    .footer { padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #f4f4f5; font-size: 12px; color: #a1a1aa; text-align: center; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h2>📬 New Message from Portfolio Contact Form</h2>
      <p>Received on ${escapeHtml(formattedDate)}</p>
    </div>
    <div class="body">
      <div class="field">
        <div class="label">Sender Name</div>
        <div class="value">${escapeHtml(trimmedName)}</div>
      </div>
      <div class="field">
        <div class="label">Email Address</div>
        <div class="value"><a href="mailto:${escapeHtml(normalizedEmail)}" style="color: #2563eb; text-decoration: none;">${escapeHtml(normalizedEmail)}</a></div>
      </div>
      ${trimmedPhone ? `
      <div class="field">
        <div class="label">Phone Number</div>
        <div class="value"><a href="tel:${escapeHtml(trimmedPhone)}" style="color: #2563eb; text-decoration: none;">${escapeHtml(trimmedPhone)}</a></div>
      </div>
      ` : ""}
      <div class="label" style="margin-top: 24px;">Message</div>
      <div class="message-box">${escapeHtml(trimmedMessage)}</div>
      <div style="margin-top: 28px;">
        <a href="mailto:${escapeHtml(normalizedEmail)}?subject=Re:%20Your%20Inquiry%20to%20Avinash%20TS" class="cta-btn">Reply to ${escapeHtml(trimmedName)}</a>
      </div>
    </div>
    <div class="footer">
      Sent from Avinash Shajan's Portfolio Contact Form &bull; Forwarded to: ${escapeHtml(avinashEmail)}
    </div>
  </div>
</body>
</html>
    `;

    // Template 2: Auto-reply Confirmation to User
    const userEmailSubject = `Message Received – Thanks for reaching out, ${trimmedName}!`;
    const userEmailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(userEmailSubject)}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    .wrapper { max-width: 580px; margin: 30px auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e4e4e7; box-shadow: 0 10px 25px rgba(0,0,0,0.04); }
    .header { padding: 32px 36px 24px; border-bottom: 1px solid #f4f4f5; }
    .brand { font-size: 18px; font-weight: 700; color: #18181b; }
    .brand span { color: #2563eb; }
    .role { font-size: 12px; color: #71717a; margin-top: 2px; }
    .content { padding: 36px; }
    h1 { font-size: 22px; line-height: 1.35; color: #18181b; font-weight: 700; margin: 0 0 14px; }
    p { font-size: 15px; line-height: 1.65; color: #52525b; margin: 0 0 18px; }
    .copy-box { background-color: #fafafa; border-radius: 12px; padding: 18px 20px; border: 1px dashed #e4e4e7; margin: 22px 0 26px; }
    .copy-box .label { font-size: 11px; text-transform: uppercase; font-weight: 700; color: #a1a1aa; margin-bottom: 6px; letter-spacing: 0.4px; }
    .copy-box .text { font-size: 14px; color: #3f3f46; line-height: 1.6; white-space: pre-wrap; }
    .contact-links { margin-top: 28px; padding-top: 20px; border-top: 1px solid #f4f4f5; font-size: 13px; color: #71717a; }
    .contact-links a { color: #2563eb; text-decoration: none; font-weight: 500; margin-right: 16px; }
    .footer { padding: 20px 36px; background-color: #fafafa; border-top: 1px solid #f4f4f5; font-size: 12px; color: #a1a1aa; text-align: center; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <div class="brand">Avinash <span>TS</span></div>
      <div class="role">Product Designer & Enterprise UX Specialist</div>
    </div>
    <div class="content">
      <h1>Thank you for getting in touch, ${escapeHtml(trimmedName)}!</h1>
      <p>I've received your message and wanted to let you know that it landed safely in my inbox.</p>
      <p>I personally review every inquiry and will get back to you as soon as possible (usually within 24 to 48 hours).</p>
      
      <div class="copy-box">
        <div class="label">A copy of your message:</div>
        <div class="text">${escapeHtml(trimmedMessage)}</div>
      </div>

      <p>In the meantime, feel free to connect or explore my latest updates:</p>
      <div class="contact-links">
        <a href="${appUrl}" target="_blank">Portfolio</a>
        <a href="https://www.linkedin.com/in/avinash-shajan-169b631aa/" target="_blank">LinkedIn</a>
        <a href="https://wa.me/917559082108" target="_blank">WhatsApp</a>
      </div>
    </div>
    <div class="footer">
      Sent to <strong>${escapeHtml(normalizedEmail)}</strong> &bull; &copy; ${new Date().getFullYear()} Avinash TS. All rights reserved.
    </div>
  </div>
</body>
</html>
    `;

    const smtpUser = process.env.SMTP_USER || "avinashts1122@gmail.com";
    const smtpPass = process.env.SMTP_PASS;

    // Send emails asynchronously in the background so the user gets instant response
    (async () => {
      if (smtpPass) {
        try {
          const isGmail = (process.env.SMTP_HOST || "smtp.gmail.com").includes("gmail");
          const transporter = nodemailer.createTransport(
            isGmail
              ? {
                  service: "gmail",
                  auth: {
                    user: smtpUser,
                    pass: smtpPass,
                  },
                }
              : {
                  host: process.env.SMTP_HOST || "smtp.gmail.com",
                  port: Number(process.env.SMTP_PORT) || 465,
                  secure: Boolean(process.env.SMTP_SECURE !== "false"),
                  auth: {
                    user: smtpUser,
                    pass: smtpPass,
                  },
                }
          );

          // Send Notification to Avinash
          try {
            await transporter.sendMail({
              from: `"Portfolio Contact Form" <${smtpUser}>`,
              to: avinashEmail,
              replyTo: { name: trimmedName, address: normalizedEmail },
              subject: avinashEmailSubject,
              html: avinashEmailHtml,
              text: `New Portfolio Inquiry from ${trimmedName} (${normalizedEmail}, ${trimmedPhone || "no phone"}):\n\n${trimmedMessage}`,
            });
          } catch (mErr1: any) {
            console.error("Live SMTP notification error to Avinash:", mErr1?.message);
          }

          // Send Auto-reply Confirmation to User
          try {
            await transporter.sendMail({
              from: `"Avinash TS" <${smtpUser}>`,
              to: normalizedEmail,
              replyTo: `"Avinash TS" <${avinashEmail}>`,
              subject: userEmailSubject,
              html: userEmailHtml,
              text: `Hi ${trimmedName},\n\nThank you for reaching out! Your message has been received.\n\nYour message:\n"${trimmedMessage}"\n\nBest regards,\nAvinash TS`,
            });
          } catch (mErr2: any) {
            console.error("Live SMTP auto-reply error to sender:", mErr2?.message);
          }
        } catch (smtpErr: any) {
          console.error("Live SMTP transporter error:", smtpErr?.message);
        }
      }
    })().catch((err) => console.error("Contact form async mailer error:", err));

    return res.json({
      success: true,
      message: "Message sent successfully!",
      id: newInquiry.id,
      recipient: avinashEmail,
      sender: normalizedEmail,
      sentLive: Boolean(smtpPass),
      requiresSmtpSetup: !smtpPass,
    });
  } catch (error: any) {
    console.error("Contact form error:", error);
    return res.status(500).json({
      success: false,
      error: "Unable to process message. Please try again later.",
    });
  }
});

// Admin endpoint to view all contact messages
app.get("/api/contact/messages", requireAdmin, (req, res) => {
  const messagesFile = path.join(process.cwd(), "data", "messages.json");
  try {
    if (fs.existsSync(messagesFile)) {
      const messages = JSON.parse(fs.readFileSync(messagesFile, "utf-8"));
      return res.json({ success: true, count: messages.length, messages });
    }
    return res.json({ success: true, count: 0, messages: [] });
  } catch {
    return res.json({ success: true, count: 0, messages: [] });
  }
});

// Admin endpoint to view subscribers
app.get("/api/subscribers", requireAdmin, (req, res) => {
  const subscribersFile = path.join(process.cwd(), "data", "subscribers.json");
  try {
    if (fs.existsSync(subscribersFile)) {
      const subscribers = JSON.parse(fs.readFileSync(subscribersFile, "utf-8"));
      return res.json({ success: true, count: subscribers.length, subscribers });
    }
    return res.json({ success: true, count: 0, subscribers: [] });
  } catch {
    return res.json({ success: true, count: 0, subscribers: [] });
  }
});

// ──────────────────────────────────────────────────────────
// SESSION BOOKING DESTINATION URL CONFIG
// ──────────────────────────────────────────────────────────
const sessionConfigFile = path.join(process.cwd(), "data", "session_config.json");

app.get("/api/session-config", (req, res) => {
  try {
    if (fs.existsSync(sessionConfigFile)) {
      const data = JSON.parse(fs.readFileSync(sessionConfigFile, "utf-8"));
      return res.json(data);
    }
  } catch {}
  res.json({ bookingUrl: "https://adplist.org", openInNewTab: true });
});

app.post("/api/session-config", requireAdmin, (req, res) => {
  try {
    const { bookingUrl, openInNewTab } = req.body || {};
    const config = {
      bookingUrl: safeHttpsUrl(bookingUrl) || "https://adplist.org",
      openInNewTab: openInNewTab !== false,
      updatedAt: new Date().toISOString(),
    };
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    writeJsonAtomic(sessionConfigFile, config);
    res.json({ success: true, config });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to save session config" });
  }
});

// ──────────────────────────────────────────────────────────
// REAL MENTORSHIP SESSION BOOKINGS CRUD ENDPOINTS
// ──────────────────────────────────────────────────────────
const bookingsFile = path.join(process.cwd(), "data", "bookings.json");

// Enable CORS so external websites can safely submit bookings to this API
// Only booking creation (POST /api/bookings) is open to other websites.
app.use("/api/bookings", (req, res, next) => {
  if (req.path === "/" && (req.method === "POST" || req.method === "OPTIONS")) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  next();
});

function getStoredBookings(): any[] {
  try {
    if (fs.existsSync(bookingsFile)) {
      const raw = fs.readFileSync(bookingsFile, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // Exclude fake/sample seeded data
        return parsed.filter((b: any) => {
          if (!b || !b.id) return false;
          const id = String(b.id);
          const email = String(b.email || "").toLowerCase();
          const name = String(b.name || "").toLowerCase();
          if (id.startsWith("booking_sample") || id.includes("sample")) return false;
          if (email === "sophia.martinez@designhub.io" || email === "rohan.p@fintechlab.com" || email === "alex.morgan@designstudio.co") return false;
          if (name.includes("sophia martinez") || name.includes("rohan patel") || name.includes("alex morgan")) return false;
          return true;
        });
      }
    }
  } catch {
    // fallback
  }
  return [];
}

function saveStoredBookings(bookings: any[]) {
  // getStoredBookings() returns [] for a corrupt file; never overwrite it with that.
  if (readJsonArray(bookingsFile) === null) {
    throw new Error("bookings.json is unreadable; refusing to overwrite it");
  }
  writeJsonAtomic(bookingsFile, bookings);
}

// Get all real bookings
app.get("/api/bookings", requireAdmin, (req, res) => {
  const bookings = getStoredBookings();
  res.json(bookings);
});

// Create new real booking
app.post("/api/bookings", bookingLimiter, async (req, res) => {
  try {
    const raw = req.body || {};
    const isAdmin = await isAdminRequest(req);
    const name = capText(raw.fullName || raw.name || raw.full_name, 100);
    const email = capText(raw.emailAddress || raw.email || raw.email_address, 254);
    if (!name || !isValidEmail(email)) {
      return res.status(400).json({ success: false, error: "Booking name and a valid email are required" });
    }
    // Visitors can only create new "waiting" bookings; they can't pick an id or a status.
    if (!isAdmin) {
      delete raw.id;
      delete raw.status;
      delete raw.createdAt;
      for (const key of Object.keys(raw)) {
        if (typeof raw[key] === "string") raw[key] = raw[key].slice(0, 2000);
      }
    }

    // Normalize duration
    let duration = raw.sessionDuration || raw.duration || "60 minutes";
    if (typeof duration === "string") {
      if (duration === "30m" || duration.includes("30")) duration = "30 minutes";
      else if (duration === "45m" || duration.includes("45")) duration = "45 minutes";
      else if (duration === "60m" || duration.includes("60")) duration = "60 minutes";
      else if (duration === "75m" || duration.includes("75")) duration = "75 minutes";
      else if (duration === "90m" || duration.includes("90")) duration = "90 minutes";
    }

    const sessionName = raw.sessionName || raw.session_name || raw.chooseTopic || raw.sessionType || raw.topic || raw.track || "1:1 Mentorship Session";
    const rawStatus = String(raw.status || "").toLowerCase().trim();
    const status = rawStatus === "confirmed" ? "confirmed" : rawStatus === "completed" ? "completed" : rawStatus === "cancelled" ? "cancelled" : "waiting";

    const booking = {
      id: raw.id || `booking_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      sessionName,
      sessionType: sessionName,
      sessionId: raw.sessionId || raw.session_id || "",
      duration,
      date: raw.date || new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
      rawDate: raw.rawDate || new Date().toISOString().split("T")[0],
      startTime: raw.time || raw.startTime || "10:00 AM",
      endTime: raw.endTime || "",
      timezone: raw.timezone || (raw.timeFormat ? String(raw.timeFormat) : "GST (Dubai, GMT+4)"),
      role: raw.currentRole || raw.role ? String(raw.currentRole || raw.role).trim() : "",
      portfolioUrl: raw.portfolioUrl || raw.linkedInUrl ? String(raw.portfolioUrl || raw.linkedInUrl).trim() : "",
      message: raw.helpWith || raw.message ? String(raw.helpWith || raw.message).trim() : "",
      status,
      source: raw.source || (raw.chooseTopic || raw.fullName || raw.helpWith ? "external_website" : "portfolio"),
      createdAt: raw.createdAt || new Date().toISOString(),
    };

    const current = getStoredBookings();
    // Prevent duplicate entries
    const existingIndex = current.findIndex((b) => b.id === booking.id);
    if (existingIndex >= 0) {
      current[existingIndex] = { ...current[existingIndex], ...booking };
    } else {
      current.unshift(booking);
    }
    saveStoredBookings(current);
    res.json({ success: true, booking });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to save booking" });
  }
});

// Helper to send session confirmation email to both mentee and Avinash
async function sendSessionConfirmationEmail(booking: {
  id?: string;
  name?: string;
  fullName?: string;
  email?: string;
  emailAddress?: string;
  phone?: string;
  mobileNumber?: string;
  sessionName?: string;
  sessionType?: string;
  chooseTopic?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  duration?: string;
  sessionDuration?: string;
  timezone?: string;
  meetLink?: string;
  message?: string;
  helpWith?: string;
  [key: string]: any;
}) {
  const menteeName = String(booking.name || booking.fullName || "Mentee").trim();
  const menteeEmail = String(booking.email || booking.emailAddress || "").trim().toLowerCase();
  const avinashEmail = (process.env.CONTACT_RECIPIENT_EMAIL || "avinashts1122@gmail.com").trim().toLowerCase();
  const sessionTitle = String(booking.sessionName || booking.sessionType || booking.chooseTopic || "1:1 Mentorship Session").trim();
  const sessionDate = String(booking.date || "Scheduled Date").trim();
  const sessionTime = `${booking.startTime || "Scheduled Time"}${booking.endTime ? ` – ${booking.endTime}` : ""}`;
  const sessionTimezone = booking.timezone || "GST (Dubai, GMT+4)";
  const sessionDuration = booking.duration || booking.sessionDuration || "60 minutes";
  const bookingPhone = String(booking.phone || booking.mobileNumber || booking.phoneNumber || booking.contactNumber || "").trim();
  
  // Valid working Google Meet URL
  const meetLink = (booking.meetLink && safeHttpsUrl(booking.meetLink) && !booking.meetLink.includes("qmv-xtpw-bfk") && !booking.meetLink.includes("avi-nash-uxd")) 
    ? booking.meetLink 
    : (process.env.GOOGLE_MEET_URL || "https://meet.google.com/new");

  const calendarTitle = encodeURIComponent(`1:1 Mentorship (${sessionTitle}) with Avinash Shajan`);
  const calendarDetails = encodeURIComponent(
    `1:1 Mentorship Session with Avinash Shajan\n\nTopic: ${sessionTitle}\nScheduled: ${sessionDate} at ${sessionTime} (${sessionTimezone})\nDuration: ${sessionDuration}\n\nGoogle Meet: ${meetLink}\nJoin Community: https://chat.whatsapp.com/ImUU3eObPso9u1DH3tvk5v`
  );
  const calendarUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${calendarTitle}&details=${calendarDetails}&location=${encodeURIComponent(meetLink)}`;

  const emailSubject = `Session Confirmed: 1:1 Mentorship (${sessionTitle}) with Avinash Shajan 🎉`;

  const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(emailSubject)}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
    .wrapper { max-width: 600px; margin: 32px auto; background-color: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e4e4e7; box-shadow: 0 10px 30px rgba(0,0,0,0.04); }
    .header { padding: 32px 36px 20px; text-align: left; border-bottom: 1px solid #f4f4f5; }
    .brand { font-size: 19px; font-weight: 700; color: #18181b; letter-spacing: -0.3px; display: inline-block; }
    .brand span { color: #2563eb; }
    .tagline { font-size: 12px; color: #71717a; margin-top: 3px; font-weight: 500; }
    .status-badge { display: inline-block; padding: 4px 12px; background-color: #ecfdf5; color: #059669; font-size: 11px; font-weight: 700; border-radius: 999px; letter-spacing: 0.5px; text-transform: uppercase; margin-bottom: 16px; border: 1px solid #a7f3d0; }
    .content { padding: 32px 36px; }
    h1 { font-size: 24px; line-height: 1.3; color: #18181b; font-weight: 700; margin: 0 0 16px; letter-spacing: -0.5px; }
    p { font-size: 15px; line-height: 1.65; color: #52525b; margin: 0 0 18px; }
    
    .prep-box { background-color: #fffbeb; border-radius: 14px; padding: 22px; border: 1px solid #fde68a; margin: 24px 0; }
    .prep-title { font-size: 15px; font-weight: 700; color: #92400e; margin-bottom: 14px; display: flex; align-items: center; gap: 6px; }
    .prep-item { font-size: 14px; line-height: 1.6; color: #78350f; margin-bottom: 12px; }
    .prep-item strong { color: #92400e; font-weight: 700; }
    .prep-item:last-child { margin-bottom: 0; }

    .footer { padding: 22px 36px; background-color: #fafafa; border-top: 1px solid #f4f4f5; font-size: 12px; color: #a1a1aa; line-height: 1.6; text-align: center; }
  </style>
</head>
<body>
  <div class="wrapper">
    <!-- Header -->
    <div class="header">
      <div class="brand">Avinash <span>Shajan</span></div>
      <div class="tagline">Product Designer | Enterprise Fintech UX | AI-First Design</div>
    </div>
    
    <div class="content">
      <!-- Status Badge -->
      <div class="status-badge">✓ Session Confirmed</div>
      <h1>Your Mentorship Session is Confirmed! 🎉</h1>
      
      <p>Hi <strong>${escapeHtml(menteeName)}</strong>,</p>
      
      <p>
        Thank you so much for booking a mentorship session with me! I truly appreciate your initiative, drive to learn, and dedication to refining your craft in product design. 
        I am genuinely excited to connect with you, discuss your challenges, dive deep into your questions, and support your journey.
      </p>

      <!-- Session Details Card with ample spacing (Table layout prevents Gmail flex squishing) -->
      <div style="background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0; margin: 28px 0; overflow: hidden;">
        <div style="padding: 16px 22px 10px; font-size: 11px; font-weight: 800; letter-spacing: 1px; color: #64748b; text-transform: uppercase;">
          SESSION DETAILS
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 14px 22px; color: #64748b; font-size: 14px; font-weight: 500; border-top: 1px solid #edf2f7; width: 40%;">Session Topic</td>
            <td align="right" style="padding: 14px 22px; color: #0f172a; font-size: 14px; font-weight: 700; text-align: right; border-top: 1px solid #edf2f7;">${escapeHtml(sessionTitle)}</td>
          </tr>
          <tr>
            <td style="padding: 14px 22px; color: #64748b; font-size: 14px; font-weight: 500; border-top: 1px solid #edf2f7; width: 40%;">Scheduled Date</td>
            <td align="right" style="padding: 14px 22px; color: #0f172a; font-size: 14px; font-weight: 700; text-align: right; border-top: 1px solid #edf2f7;">${escapeHtml(sessionDate)}</td>
          </tr>
          <tr>
            <td style="padding: 14px 22px; color: #64748b; font-size: 14px; font-weight: 500; border-top: 1px solid #edf2f7; width: 40%;">Time &amp; Timezone</td>
            <td align="right" style="padding: 14px 22px; color: #0f172a; font-size: 14px; font-weight: 700; text-align: right; border-top: 1px solid #edf2f7;">${escapeHtml(sessionTime)} (${escapeHtml(sessionTimezone)})</td>
          </tr>
          <tr>
            <td style="padding: 14px 22px; color: #64748b; font-size: 14px; font-weight: 500; border-top: 1px solid #edf2f7; width: 40%;">Duration</td>
            <td align="right" style="padding: 14px 22px; color: #0f172a; font-size: 14px; font-weight: 700; text-align: right; border-top: 1px solid #edf2f7;">${escapeHtml(sessionDuration)}</td>
          </tr>
          ${bookingPhone ? `
          <tr>
            <td style="padding: 14px 22px; color: #64748b; font-size: 14px; font-weight: 500; border-top: 1px solid #edf2f7; width: 40%;">Contact Number</td>
            <td align="right" style="padding: 14px 22px; color: #0f172a; font-size: 14px; font-weight: 700; text-align: right; border-top: 1px solid #edf2f7;">${escapeHtml(bookingPhone)}</td>
          </tr>` : ""}
        </table>
      </div>

      <!-- Google Meet Video Link & Calendar Integration -->
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; margin: 26px 0; background: linear-gradient(135deg, #eff6ff 0%, #f0fdf4 100%); border: 1px solid #bfdbfe; border-radius: 16px;">
        <tr>
          <td style="padding: 24px 20px; text-align: center;">
            <div style="font-size: 16px; font-weight: 700; color: #1e3a8a; margin-bottom: 6px;">
              Video Call Room
            </div>
            <div style="font-size: 13px; color: #2563eb; margin-bottom: 18px;">
              We will connect via Google Meet at our scheduled time.
            </div>
            <table align="center" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto;">
              <tr>
                <td style="padding: 0 6px;">
                  <a href="${escapeHtml(meetLink)}" target="_blank" style="display: inline-block; background-color: #2563eb; color: #ffffff !important; text-decoration: none; padding: 13px 28px; border-radius: 999px; font-size: 14px; font-weight: 600; text-align: center; box-shadow: 0 4px 14px rgba(37,99,235,0.3);">
                    Join Google Meet Room
                  </a>
                </td>
                <td style="padding: 0 6px;">
                  <a href="${escapeHtml(calendarUrl)}" target="_blank" style="display: inline-block; background-color: #ffffff; color: #1e3a8a !important; text-decoration: none; padding: 13px 22px; border-radius: 999px; font-size: 13px; font-weight: 600; text-align: center; border: 1px solid #bfdbfe; box-shadow: 0 2px 8px rgba(0,0,0,0.04);">
                    📅 Add to Calendar
                  </a>
                </td>
              </tr>
            </table>
            <div style="font-size: 12px; color: #64748b; word-break: break-all; margin-top: 14px;">
              Direct Link: <a href="${escapeHtml(meetLink)}" target="_blank" style="color: #2563eb; text-decoration: underline; font-weight: 600;">${escapeHtml(meetLink)}</a>
            </div>
          </td>
        </tr>
      </table>

      <!-- HIGHLIGHTED COMMUNITY SECTION -->
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; margin: 30px 0; background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 2px solid #22c55e; border-radius: 16px; box-shadow: 0 4px 16px rgba(34, 197, 94, 0.12);">
        <tr>
          <td style="padding: 26px 22px; text-align: center;">
            <div style="display: inline-block; padding: 5px 14px; background-color: #22c55e; color: #ffffff; font-size: 11px; font-weight: 800; border-radius: 999px; letter-spacing: 0.8px; text-transform: uppercase; margin-bottom: 12px;">
              EXCLUSIVE DESIGNER COMMUNITY
            </div>
            <h2 style="font-size: 19px; font-weight: 800; color: #14532d; margin: 0 0 10px; letter-spacing: -0.3px; line-height: 1.3;">
              Join Avinash's UI/UX Community - Learn, Share, and Grow Together
            </h2>
            <p style="font-size: 14px; line-height: 1.6; color: #166534; margin: 0 auto 20px; max-width: 500px;">
              Connect with fellow UI/UX designers and Product Designer and Tech Enthusias, share ideas, discuss real-world UX challenges, get feedback on your work, and discover valuable insights, resources, and career opportunities to grow your design journey.
            </p>
            <div>
              <a href="https://chat.whatsapp.com/ImUU3eObPso9u1DH3tvk5v" target="_blank" style="display: inline-block; background-color: #22c55e; color: #ffffff !important; text-decoration: none; padding: 13px 34px; border-radius: 999px; font-size: 14px; font-weight: 700; text-align: center; box-shadow: 0 4px 14px rgba(34, 197, 94, 0.35);">
                Join WhatsApp Community →
              </a>
            </div>
          </td>
        </tr>
      </table>

      <!-- How to Prepare -->
      <div class="prep-box">
        <div class="prep-title">📝 How to Prepare for the Session:</div>
        <div class="prep-item">
          <strong>• Notebook and a Pen:</strong> Please keep a notebook and a pen ready by your side during our conversation to jot down key takeaways, feedback notes, UX frameworks, and actionable next steps.
        </div>
        <div class="prep-item">
          <strong>• Portfolio &amp; Work Ready:</strong> Have any Figma prototypes, portfolio links, case studies, or resumes open in your browser tabs ahead of time so we can dive straight in without delay.
        </div>
        <div class="prep-item">
          <strong>• Top 2–3 Questions:</strong> Note down your top questions, career challenges, or specific topics you want to explore so we make the most of our time together.
        </div>
        <div class="prep-item">
          <strong>• Join Early:</strong> Please join 2–3 minutes early in a quiet space with a stable internet connection, working microphone, and camera.
        </div>
      </div>

      <p style="margin-top: 24px; font-size: 14px; color: #52525b;">
        Looking forward to our conversation! If you need to reschedule or share any notes beforehand, simply reply directly to this email or reach out on WhatsApp at <strong>+91 7559082108</strong>.
      </p>

      <!-- VERIFIED SOCIAL MEDIA LINKS (Point 4) -->
      <div style="margin: 32px 0 10px; padding-top: 24px; border-top: 1px solid #e4e4e7; text-align: center;">
        <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #71717a; margin-bottom: 16px;">
          Connect with Avinash
        </div>
        <table align="center" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto;">
          <tr>
            <td style="padding: 4px;">
              <a href="https://www.linkedin.com/in/avinash-shajan-169b631aa/" target="_blank" style="display: inline-block; padding: 10px 18px; background-color: #0a66c2; color: #ffffff !important; border-radius: 999px; font-size: 12px; font-weight: 700; text-decoration: none;">
                LinkedIn
              </a>
            </td>
            <td style="padding: 4px;">
              <a href="https://medium.com/@avinashts1122" target="_blank" style="display: inline-block; padding: 10px 18px; background-color: #12100e; color: #ffffff !important; border-radius: 999px; font-size: 12px; font-weight: 700; text-decoration: none;">
                Medium
              </a>
            </td>
            <td style="padding: 4px;">
              <a href="https://dribbble.com/ux_by_Avinash" target="_blank" style="display: inline-block; padding: 10px 18px; background-color: #ea4c89; color: #ffffff !important; border-radius: 999px; font-size: 12px; font-weight: 700; text-decoration: none;">
                Dribbble
              </a>
            </td>
            <td style="padding: 4px;">
              <a href="https://chat.whatsapp.com/ImUU3eObPso9u1DH3tvk5v" target="_blank" style="display: inline-block; padding: 10px 18px; background-color: #25d366; color: #ffffff !important; border-radius: 999px; font-size: 12px; font-weight: 700; text-decoration: none;">
                WhatsApp
              </a>
            </td>
          </tr>
        </table>
        <div style="margin-top: 14px; font-size: 12px; color: #71717a;">
          🌐 Portfolio: <span style="font-weight: 600; color: #71717a;">Updating soon</span>
        </div>
      </div>
    </div>

    <div class="footer">
      This confirmation was sent to <strong>${escapeHtml(menteeEmail || "Mentee")}</strong> and <strong>${escapeHtml(avinashEmail)}</strong>.<br>
      © ${new Date().getFullYear()} Avinash Shajan. All rights reserved.
    </div>
  </div>
</body>
</html>
  `;

  const recipientsSent: string[] = [];

  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const isGmail = (process.env.SMTP_HOST || "smtp.gmail.com").includes("gmail");
    const transporter = nodemailer.createTransport(
      isGmail
        ? {
            service: "gmail",
            auth: {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            },
          }
        : {
            host: process.env.SMTP_HOST || "smtp.gmail.com",
            port: Number(process.env.SMTP_PORT) || 465,
            secure: Boolean(process.env.SMTP_SECURE === "true" || process.env.SMTP_PORT === "465"),
            auth: {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            },
          }
    );

    // 1. Send confirmation email to mentee if valid email provided
    if (menteeEmail && menteeEmail.includes("@")) {
      try {
        await transporter.sendMail({
          from: `"Avinash Shajan" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
          to: menteeEmail,
          replyTo: `"Avinash Shajan" <${avinashEmail}>`,
          subject: emailSubject,
          html: emailHtml,
        });
        recipientsSent.push(menteeEmail);
      } catch (err: any) {
        console.error("Error sending confirmation to mentee:", err?.message);
      }
    }

    // 2. Send confirmation email to Avinash ("me")
    if (avinashEmail && avinashEmail.includes("@")) {
      try {
        await transporter.sendMail({
          from: `"Mentorship Session Manager" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
          to: avinashEmail,
          replyTo: menteeEmail ? { name: menteeName, address: menteeEmail } : { name: "Avinash Shajan", address: avinashEmail },
          subject: `[Session Confirmed] Mentorship with ${menteeName} (${sessionDate} at ${sessionTime})`,
          html: emailHtml,
        });
        recipientsSent.push(avinashEmail);
      } catch (err: any) {
        console.error("Error sending confirmation to Avinash:", err?.message);
      }
    }

    return { sent: recipientsSent.length > 0, recipients: recipientsSent, meetLink };
  }

  // Fallback Ethereal test transport if SMTP credentials are missing
  try {
    const testAccount = await nodemailer.createTestAccount();
    const transporter = nodemailer.createTransport({
      host: "smtp.ethereal.email",
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });

    const info = await transporter.sendMail({
      from: `"Avinash Shajan" <${testAccount.user}>`,
      to: menteeEmail || avinashEmail,
      subject: emailSubject,
      html: emailHtml,
    });

    const previewUrl = nodemailer.getTestMessageUrl(info);
    return { sent: true, previewUrl, recipients: [menteeEmail, avinashEmail].filter(Boolean), meetLink };
  } catch (testErr: any) {
    console.warn("Ethereal test send fallback notice:", testErr?.message);
  }

  return { sent: false, error: "SMTP credentials not configured" };
}

// Dedicated endpoint to trigger session confirmation email delivery
app.post("/api/bookings/send-confirmation", requireAdmin, async (req, res) => {
  try {
    const raw = req.body;
    if (!raw) {
      return res.status(400).json({ success: false, error: "Booking payload is required" });
    }

    const emailResult = await sendSessionConfirmationEmail(raw);
    res.json({ success: true, emailResult });
  } catch (err: any) {
    console.error("Failed to send session confirmation email:", err);
    res.status(500).json({ success: false, error: err?.message || "Failed to send email" });
  }
});

// Update booking status (PUT & PATCH supported)
const handleUpdateBooking = async (req: express.Request, res: express.Response) => {
  try {
    const id = req.params.id;
    const patchData = req.body;
    let current = getStoredBookings();
    const existing = current.find((b) => b.id === id);
    const updatedBooking = existing ? { ...existing, ...patchData } : { id, ...patchData };

    if (!existing) {
      current.push(updatedBooking);
    } else {
      current = current.map((b) => (b.id === id ? updatedBooking : b));
    }
    saveStoredBookings(current);

    // If status switched to confirmed, send confirmation email!
    if (patchData.status === "confirmed" && (!existing || existing.status !== "confirmed")) {
      try {
        await sendSessionConfirmationEmail(updatedBooking);
      } catch (e: any) {
        console.warn("Could not dispatch confirmation email:", e?.message);
      }
    }

    res.json({ success: true, booking: updatedBooking });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to update booking" });
  }
};

app.put("/api/bookings/:id", requireAdmin, handleUpdateBooking);
app.patch("/api/bookings/:id", requireAdmin, handleUpdateBooking);

// Delete booking
app.delete("/api/bookings/:id", requireAdmin, (req, res) => {
  try {
    const id = req.params.id;
    const current = getStoredBookings();
    const updated = current.filter((b) => b.id !== id);
    saveStoredBookings(updated);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to delete booking" });
  }
});

// Helper to extract a clean cache identifier from an ImageKit URL or path
function extractImageKitCacheKeyServer(urlOrId: string): string | null {
  if (!urlOrId || typeof urlOrId !== "string") return null;
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const parsed = new URL(trimmed);
      const parts = parsed.pathname.split("/").filter(Boolean);
      const last = parts.slice(-2).join("/");
      return last ? last.replace(/\.[a-zA-Z0-9]+$/, "") : null;
    }
    return trimmed.replace(/^\//, "").replace(/\.[a-zA-Z0-9]+$/, "");
  } catch {
    return null;
  }
}

// ==========================================
// IMAGEKIT MEDIA API ROUTES (PRIMARY STORAGE)
// ==========================================

// Safe public config check (never exposes private key)
app.get("/api/imagekit/config", (_req, res) => {
  const { urlEndpoint, publicKey, privateKey, configured } = getImageKitConfig();
  res.json({
    configured,
    hasUrlEndpoint: Boolean(urlEndpoint),
    hasPublicKey: Boolean(publicKey),
    hasPrivateKey: Boolean(privateKey),
    urlEndpoint,
    publicKey,
  });
});

// Signed authentication parameters for optional direct browser uploads (e.g. very large videos)
app.get("/api/imagekit/auth", requireAdmin, (_req, res) => {
  const { privateKey, publicKey, urlEndpoint, configured } = getImageKitConfig();
  if (!configured || !privateKey) {
    res.status(503).json({
      error: "IMAGEKIT_NOT_CONFIGURED",
      message: "ImageKit credentials are not configured on the server.",
    });
    return;
  }

  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 1800; // 30 minutes
  const signature = crypto
    .createHmac("sha1", privateKey)
    .update(token + expire)
    .digest("hex");

  res.json({ token, expire, signature, publicKey, urlEndpoint });
});

// Unified server-side upload handler (images, videos, audio, PDFs)
const handleImageKitUploadRequest = async (req: express.Request, res: express.Response) => {
  try {
    const { file, fileName, folder, publicId, tags, useUniqueFileName } = req.body || {};

    if (!file || typeof file !== "string") {
      res.status(400).json({ error: "MISSING_FILE", message: "file (base64 data URI or allowed HTTPS URL) is required" });
      return;
    }

    // If caller passed a remote URL instead of data URI, validate strictly against allowlisted ImageKit hosts
    if (file.startsWith("http://") || file.startsWith("https://")) {
      if (!isAllowedMediaFetchUrl(file)) {
        res.status(400).json({ error: "DISALLOWED_URL", message: "Remote upload URL host is not allowed." });
        return;
      }
    }

    const inferredExt = (() => {
      const m = /^data:[^/]+\/([a-zA-Z0-9+.-]+);base64,/.exec(file);
      if (m?.[1]) return m[1].replace("jpeg", "jpg").replace("svg+xml", "svg");
      return "bin";
    })();

    const targetName = fileName || publicId || `media_${Date.now()}.${inferredExt}`;
    const result = await uploadToImageKitServer({
      file,
      fileName: targetName,
      folder: folder || "portfolio",
      tags: Array.isArray(tags) ? tags : undefined,
      useUniqueFileName: useUniqueFileName !== false,
    });

    res.json({
      success: true,
      url: result.url,
      fileId: result.fileId,
      publicId: result.filePath || result.fileId,
      filePath: result.filePath,
      name: result.name,
      bytes: result.size,
      fileType: result.fileType,
    });
  } catch (err: any) {
    console.error("[Server ImageKit Upload] Failed:", err?.message || err);
    res.status(500).json({
      error: "UPLOAD_FAILED",
      message: err?.message || "Failed to upload media to ImageKit",
    });
  }
};

// Admin: any upload. Visitors: one small image into the testimonial avatar folder only.
const PUBLIC_UPLOAD_MAX_BASE64 = Math.ceil(3 * 1024 * 1024 * 1.37);
const guardImageKitUpload = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (await isAdminRequest(req)) return next();
  const { file, folder } = req.body || {};
  const folderOk = typeof folder === "string" && /^\/?home\/testimonial\/[a-z0-9_]{1,60}\/?$/.test(folder);
  const fileOk =
    typeof file === "string" &&
    /^data:image\/(png|jpe?g|webp);base64,/.test(file) &&
    file.length <= PUBLIC_UPLOAD_MAX_BASE64;
  if (!folderOk || !fileOk) {
    res.status(401).json({ error: "UNAUTHORIZED", message: "Admin sign-in required for this upload." });
    return;
  }
  req.body.tags = ["testimonial-avatar"];
  req.body.useUniqueFileName = true;
  next();
};
app.post("/api/imagekit/upload", publicUploadLimiter, guardImageKitUpload, handleImageKitUploadRequest);

// Unified server-side delete handler
const handleImageKitDeleteRequest = async (req: express.Request, res: express.Response) => {
  try {
    const { fileId, url, publicId } = req.body || {};
    const targetUrl = typeof url === "string" ? url : "";

    const outcome = await deleteFromImageKitServer({
      fileId: typeof fileId === "string" ? fileId : undefined,
      url: targetUrl || (typeof publicId === "string" && publicId.startsWith("http") ? publicId : undefined),
    });

    res.json({
      success: true,
      result: outcome.deleted ? "ok" : outcome.reason,
      fileId: (outcome as any).fileId,
    });
  } catch (err: any) {
    console.warn("[Server ImageKit Delete] Handled error:", err?.message || err);
    res.json({ success: true, result: "handled" });
  }
};

app.post("/api/imagekit/delete", requireAdmin, handleImageKitDeleteRequest);

// List files currently stored in ImageKit Media Library
app.get("/api/imagekit/files", requireAdmin, async (req, res) => {
  try {
    const searchPath = typeof req.query.path === "string" ? req.query.path : undefined;
    const files = await listAllImageKitFiles(searchPath);
    res.json({
      success: true,
      count: files.length,
      files,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: "LIST_FAILED",
      message: err?.message || "Could not list ImageKit files",
    });
  }
});

// Resume storage directory on the server
const RESUME_STORAGE_DIR = path.join(process.cwd(), "uploads", "resumes");
if (!fs.existsSync(RESUME_STORAGE_DIR)) {
  fs.mkdirSync(RESUME_STORAGE_DIR, { recursive: true });
}

// Helper to verify that a buffer or file starts with standard PDF magic bytes (%PDF-)
function isValidPdfBuffer(buf: Buffer | null | undefined): boolean {
  if (!buf || buf.length < 100) return false;
  return buf.subarray(0, 16).toString("latin1").includes("%PDF-");
}

function isValidPdfFile(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    // Any valid PDF (including compact vector resumes) is at least 100 bytes and contains %PDF- header
    if (stat.size < 100) return false;
    const fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    return header.toString("latin1").includes("%PDF-");
  } catch {
    return false;
  }
}

function sendPdfResponse(
  res: any,
  pdfBufferOrPath: Buffer | string,
  filename: string,
  inline: boolean
) {
  const disposition = inline ? "inline" : "attachment";
  const safeFilename = (filename || "Avinash_Shajan_UX_Designer_Resume.pdf")
    .replace(/[^\w.-]/g, "_");
  const finalFilename = safeFilename.endsWith(".pdf") ? safeFilename : `${safeFilename}.pdf`;

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `${disposition}; filename="${finalFilename}"; filename*=UTF-8''${encodeURIComponent(finalFilename)}`
  );
  res.setHeader("Cache-Control", "private, no-cache, must-revalidate");
  res.setHeader("Accept-Ranges", "bytes");

  if (Buffer.isBuffer(pdfBufferOrPath)) {
    res.setHeader("Content-Length", pdfBufferOrPath.length);
    res.end(pdfBufferOrPath);
  } else {
    const stat = fs.statSync(pdfBufferOrPath);
    res.setHeader("Content-Length", stat.size);
    fs.createReadStream(pdfBufferOrPath).pipe(res);
  }
}

// Endpoint 1: Upload & cache endpoint: Stores an exact binary copy of the uploaded resume PDF
app.post("/api/resume/upload", requireAdmin, async (req, res) => {
  try {
    const { id, name, publicId, fileBase64 } = req.body;
    if (!fileBase64) {
      res.status(400).json({ error: "MISSING_DATA", message: "fileBase64 is required" });
      return;
    }

    const buffer = Buffer.from(fileBase64, "base64");
    if (buffer.length === 0) {
      res.status(400).json({ error: "EMPTY_FILE", message: "File data is empty" });
      return;
    }

    if (!isValidPdfBuffer(buffer)) {
      console.warn("[Server Resume Upload] Rejected uploaded file: does not contain valid PDF header.");
      res.status(400).json({ error: "INVALID_PDF", message: "The uploaded file is not a valid PDF document." });
      return;
    }

    // Save under document id
    if (id) {
      const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, "_");
      fs.writeFileSync(path.join(RESUME_STORAGE_DIR, `${safeId}.pdf`), buffer);
    }

    // Save under publicId if provided
    if (publicId) {
      const safePublicId = String(publicId).replace(/[^a-zA-Z0-9_-]/g, "_");
      fs.writeFileSync(path.join(RESUME_STORAGE_DIR, `${safePublicId}.pdf`), buffer);
    }

    // Always keep latest uploaded as active resume backup
    fs.writeFileSync(path.join(RESUME_STORAGE_DIR, "latest_uploaded_resume.pdf"), buffer);

    res.json({ success: true, message: "Resume cached successfully on server" });
  } catch (err: any) {
    console.error("[Server Resume Upload] Error:", err);
    res.status(500).json({ error: "UPLOAD_FAILED", message: err.message });
  }
});

// Helper to query active primary resume from Firestore database
async function getActivePrimaryResumeFromDb(): Promise<{
  id: string;
  url: string;
  name: string;
  publicId?: string;
} | null> {
  try {
    const res = await fetch(
      "https://firestore.googleapis.com/v1/projects/portfolio-web-91acb/databases/(default)/documents/resume_settings/active_primary",
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(3500),
      }
    );
    if (res.ok) {
      const data = await res.json();
      const fields = data.fields;
      if (fields?.activeResumeUrl?.stringValue) {
        return {
          id: fields.activeResumeId?.stringValue || "resume_1789543891729",
          url: fields.activeResumeUrl.stringValue,
          name: fields.activeResumeName?.stringValue || "Avinash_Shajan_UX_Designer_Resume.pdf",
          publicId: extractImageKitCacheKeyServer(fields.activeResumeUrl.stringValue) || "resume/zxyn7nbrxkabayqoprak",
        };
      }
    }
  } catch (err) {
    console.warn("[Resume Server] Notice fetching active_primary from Firestore REST:", err);
  }
  return null;
}

// Endpoint: Get current primary resume metadata directly from the database
app.get("/api/resume/primary", async (_req, res) => {
  try {
    const primary = await getActivePrimaryResumeFromDb();
    if (primary) {
      res.json({
        id: primary.id,
        name: primary.name,
        url: primary.url,
        publicId: primary.publicId,
        isPrimary: true,
      });
      return;
    }
    // Local fallback when Firestore primary resume document is unavailable
    res.json({
      id: "default-local-resume",
      name: "Avinash_Shajan_UX_Designer_Resume.pdf",
      url: "",
      publicId: "",
      isPrimary: true,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Endpoint 2: Download / Preview endpoint: Streams the exact, verified PDF file requested
app.get("/api/resume/download", async (req, res) => {
  try {
    let rawUrl = (req.query.url as string) || "";
    let publicIdParam = (req.query.publicId as string) || "";
    let nameParam = (req.query.name as string) || "";
    let idParam = (req.query.id as string) || "";
    const inlineParam = req.query.inline === "1" || req.query.inline === "true";
    const isDefaultRequest = !rawUrl && (!idParam || idParam === "default-local-resume" || idParam === "primary");

    // If client requested default/primary or provided empty params, resolve primary from database
    if (!rawUrl || !idParam || idParam === "default-local-resume" || idParam === "primary") {
      const dbPrimary = await getActivePrimaryResumeFromDb();
      if (dbPrimary) {
        if (!rawUrl || idParam === "default-local-resume" || idParam === "primary") rawUrl = dbPrimary.url;
        if (!nameParam || idParam === "default-local-resume" || idParam === "primary") nameParam = dbPrimary.name;
        if (!idParam || idParam === "default-local-resume" || idParam === "primary") idParam = dbPrimary.id;
        if (!publicIdParam && dbPrimary.publicId) publicIdParam = dbPrimary.publicId;
      } else {
        if (!nameParam) nameParam = "Avinash_Shajan_UX_Designer_Resume.pdf";
        if (!idParam || idParam === "default-local-resume" || idParam === "primary") idParam = "default-local-resume";
      }
    }

    const cleanFilename = (nameParam || "Avinash_Shajan_UX_Designer_Resume.pdf").endsWith(".pdf")
      ? (nameParam || "Avinash_Shajan_UX_Designer_Resume.pdf")
      : `${nameParam || "Avinash_Shajan_UX_Designer_Resume"}.pdf`;

    // Only fetch from this portfolio's own ImageKit account (or the exact primary URL from the DB).
    if (rawUrl) {
      const { urlEndpoint } = getImageKitConfig();
      const primaryUrl = (await getActivePrimaryResumeFromDb())?.url || "";
      const ownPrefix = urlEndpoint
        ? urlEndpoint.replace(/\/+$/, "") + "/"
        : primaryUrl
          ? primaryUrl.split("/").slice(0, 4).join("/") + "/"
          : "";
      const trusted = rawUrl === primaryUrl || (ownPrefix && rawUrl.startsWith(ownPrefix));
      if (!trusted) rawUrl = "";
    }
    const extractedPublicId = rawUrl ? extractImageKitCacheKeyServer(rawUrl) : null;
    const effectivePublicId = publicIdParam || extractedPublicId || "";

    // Step 1: Check server cache ONLY for exact unique identifier match (id or ImageKit cache key)
    // Never match generic defaults or filenames here so newly uploaded primary resumes are never shadowed by old files
    const exactCacheCandidates = [
      idParam && idParam !== "default-local-resume" && idParam !== "primary"
        ? path.join(RESUME_STORAGE_DIR, `${idParam.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`)
        : null,
      effectivePublicId
        ? path.join(RESUME_STORAGE_DIR, `${effectivePublicId.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`)
        : null,
    ].filter(Boolean) as string[];

    for (const filePath of exactCacheCandidates) {
      if (isValidPdfFile(filePath)) {
        console.log(`[Resume Download] Serving verified PDF from exact server cache: ${filePath}`);
        sendPdfResponse(res, filePath, cleanFilename, inlineParam);
        return;
      }
    }

    // Step 2: Fetch exact PDF from verified ImageKit HTTPS URL
    const fetchCandidates: string[] = [];
    if (rawUrl && isAllowedMediaFetchUrl(rawUrl)) {
      fetchCandidates.push(rawUrl);
    }

    for (const targetFetchUrl of fetchCandidates) {
      try {
        console.log(`[Resume Download] Fetching PDF from ImageKit URL: ${targetFetchUrl}`);
        const remoteRes = await fetch(targetFetchUrl, { signal: AbortSignal.timeout(15000) });
        if (remoteRes.ok) {
          const arrayBuf = await remoteRes.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (isValidPdfBuffer(buf)) {
            console.log(`[Resume Download] Successfully downloaded verified PDF (${buf.length} bytes). Caching on server.`);
            // Cache only under the key derived from the (trusted) URL itself, never a caller-chosen id.
            if (extractedPublicId) {
              const safeKey = String(extractedPublicId).replace(/[^a-zA-Z0-9_-]/g, "_");
              fs.writeFile(path.join(RESUME_STORAGE_DIR, `${safeKey}.pdf`), buf, () => {});
            }

            sendPdfResponse(res, buf, cleanFilename, inlineParam);
            return;
          } else {
            console.warn(`[Resume Download] URL returned non-PDF data (len=${buf.length}). Skipping.`);
          }
        } else {
          console.warn(`[Resume Download] Remote fetch returned HTTP ${remoteRes.status}`);
        }
      } catch (fErr) {
        console.warn("[Resume Download] Fetch error:", fErr);
      }
    }

    // Step 3: Fallback to bundled local resume ONLY for default/legacy local resumes
    const isLegacyDefault =
      isDefaultRequest ||
      idParam === "default-local-resume" ||
      idParam === "resume_1789543891729" ||
      effectivePublicId === "resume/zxyn7nbrxkabayqoprak";

    if (isLegacyDefault) {
      const localFallbacks = [
        path.join(process.cwd(), "public", "assets", "resume", "Avinash_Shajan_UX_Designer_Resume.pdf"),
        path.join(process.cwd(), "public", "assets", "resume", "Avinash_Shajan_Product_Designer_Resume.pdf"),
        path.join(process.cwd(), "dist", "assets", "resume", "Avinash_Shajan_UX_Designer_Resume.pdf"),
        path.join(process.cwd(), "dist", "assets", "resume", "Avinash_Shajan_Product_Designer_Resume.pdf"),
        path.join(__dirname, "public", "assets", "resume", "Avinash_Shajan_UX_Designer_Resume.pdf"),
        path.join(__dirname, "..", "public", "assets", "resume", "Avinash_Shajan_UX_Designer_Resume.pdf"),
      ];

      for (const localPath of localFallbacks) {
        if (isValidPdfFile(localPath)) {
          console.log(`[Resume Download] Serving bundled fallback resume: ${localPath}`);
          sendPdfResponse(res, localPath, cleanFilename, inlineParam);
          return;
        }
      }
    }

    res.status(404).json({ error: "RESUME_NOT_FOUND", message: "Resume document could not be retrieved" });
  } catch (error: any) {
    console.error("[Resume Download] Fatal error:", error);
    res.status(500).json({ error: "DOWNLOAD_ERROR", message: error.message || "Failed to download resume" });
  }
});

// Helper to call Gemini with automatic retry and model fallback for high demand (503)
async function generateGeminiContentWithRetry(ai: GoogleGenAI, fullPrompt: string): Promise<string> {
  // Use active official models from @google/genai specifications
  // Starts with flagship 3.8-flash; cascades to flash-latest or flash-lite on 503 high demand spikes
  const models = [
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
    "gemini-flash-latest",
  ];
  let lastError: any = null;

  for (const model of models) {
    try {
      const generatePromise = ai.models.generateContent({
        model,
        contents: fullPrompt,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.3,
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Gemini API call on model ${model} timed out after 35s`)), 35000)
      );

      const response: any = await Promise.race([generatePromise, timeoutPromise]);
      if (response && response.text) {
        return response.text;
      }
    } catch (err: any) {
      lastError = err;
      console.warn(`[Gemini API] Call on model ${model} encountered error:`, String(err?.message || ""));
      // Continue to next candidate model
    }
  }

  throw lastError || new Error("Failed to generate response after attempting candidate models.");
}

// AI Testimonial Generator API endpoint
app.post("/api/testimonial/generate", aiLimiter, async (req, res) => {
  try {
    const keywords = capText(req.body?.keywords, 1500);
    const tone = capText(req.body?.tone, 30) || "natural";
    const authorRole = capText(req.body?.authorRole, 100);
    const authorCompany = capText(req.body?.authorCompany, 100);

    if (!keywords || typeof keywords !== "string" || keywords.trim().length < 2) {
      res.status(400).json({
        error: "INVALID_REQUEST",
        message: "Please enter a few words or points about your experience first.",
      });
      return;
    }

    const apiKey = (
      process.env.GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      (process.env as any).GOOGLE_API_KEY ||
      ""
    ).trim();

    if (!apiKey) {
      res.status(503).json({
        error: "API_KEY_MISSING",
        message: "AI writing assistant is not configured. Please check the Gemini API key in Settings > Secrets.",
      });
      return;
    }

    const ai = getGenAI();

    const toneGuidance: Record<string, string> = {
      natural: "warm, genuine, and conversational — sounding like a real colleague or client speaking naturally (3 to 4 sentences, around 55 to 85 words).",
      professional: "polished, articulate, and executive-ready — suitable for a LinkedIn or portfolio endorsement (3 to 4 sentences, around 60 to 90 words).",
      short: "concise, punchy, and heartfelt (2 to 3 crisp sentences, around 35 to 55 words).",
    };

    const selectedTone = toneGuidance[String(tone)] || toneGuidance.natural;
    const contextBits = [
      authorRole && `Author's role: ${String(authorRole).trim()}`,
      authorCompany && `Author's company: ${String(authorCompany).trim()}`,
    ]
      .filter(Boolean)
      .join("\n");

    const systemInstruction = `You write authentic, human-sounding first-person testimonials for Avinash Shajan, a Product Designer.
Rules:
1. Base the testimonial strictly on the words, traits, or notes provided by the user. Do NOT invent specific project names, fake statistics, or employers the user did not mention.
2. Tone & length: ${selectedTone}
3. Output ONLY the single plain-text testimonial paragraph — no surrounding quotation marks, no markdown, no bullet points, and no introductory or closing phrases.`;

    const userPrompt = `User's words/notes about Avinash:
${keywords.trim()}${contextBits ? `\n\nOptional author context:\n${contextBits}` : ""}

Write one authentic first-person testimonial paragraph based on these points.`;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: userPrompt,
      config: {
        systemInstruction,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const generatedText = (response.text || "")
      .trim()
      .replace(/^["“”']+/, "")
      .replace(/["“”']+$/, "")
      .trim();

    if (!generatedText) {
      res.status(502).json({
        error: "EMPTY_RESPONSE",
        message: "AI returned an empty draft. Please try again with a few more words.",
      });
      return;
    }

    res.json({
      success: true,
      testimonial: generatedText,
    });
  } catch (error: any) {
    console.error("[AI Testimonial Generator Error]:", error);
    const status = Number(error?.status || error?.httpStatus || 500);
    const safeStatus = status >= 400 && status < 600 ? status : 500;
    res.status(safeStatus).json({
      error: "GENERATION_FAILED",
      message: error?.message || "Could not generate testimonial right now. Please try again.",
    });
  }
});

// Gemini Chat API endpoint
app.post("/api/chat", aiLimiter, async (req, res) => {
  try {
    const message = capText(req.body?.message, 2000);
    // Keep only the last 10 turns, each capped, so requests stay small and cheap.
    const history = Array.isArray(req.body?.history)
      ? req.body.history.slice(-10).map((h: any) => ({
          sender: capText(h?.sender, 20),
          text: capText(h?.text, 2000),
        }))
      : [];

    if (!message) {
      res.status(400).json({ error: "INVALID_REQUEST", message: "Message is required." });
      return;
    }

    // 1. Direct authoritative answer lookup from the feeder data for dropdown suggestions & core questions
    const directAnswer = findFeederAnswer(message);
    if (directAnswer) {
      res.json({
        success: true,
        reply: directAnswer,
      });
      return;
    }

    // 2. For questions apart from the predefined questions, check API key
    const apiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || (process.env as any).GOOGLE_API_KEY || "").trim();
    if (!apiKey) {
      // Synthesize an informative response directly grounded in Avinash's verified resume and knowledge base
      const groundedAnswer = generateGroundedResumeAnswer(message);
      res.json({
        success: true,
        reply: groundedAnswer,
      });
      return;
    }

    const ai = getGenAI();

    // Construct prompt contents with conversation context and strict resume grounding
    let fullPrompt = message;
    const groundingDirective = `CRITICAL DIRECTIVES FOR YOUR RESPONSE:
1. Answer the user's question directly based on their specific input, strictly grounded in Avinash's skills, role (Senior Product Designer & Enterprise UX Specialist), experience, and verified portfolio.
2. Relate product questions, design methodologies, technical constraints, or fintech workflows back to his verified projects (FinPay, PulsePay, CardX, TrustShield, PayFlow), measurable metrics (e.g. 50% onboarding friction reduction, 35% engagement boost), and engineering background.
3. FORMATTING: Never output markdown heading hashes (###, ##, #). Use clean paragraphs, natural bold emphasis, and clear bullet points.`;

    if (Array.isArray(history) && history.length > 0) {
      const pastContext = history
        .slice(-6) // Keep last 3 turns
        .map((h: { sender: string; text: string }) => `${h.sender === "user" ? "User" : "Assistant"}: ${h.text}`)
        .join("\n");
      fullPrompt = `Previous Conversation:\n${pastContext}\n\nUser Question: ${message}\n\n${groundingDirective}`;
    } else {
      fullPrompt = `User Question: ${message}\n\n${groundingDirective}`;
    }

    const replyText = await generateGeminiContentWithRetry(ai, fullPrompt);

    res.json({
      success: true,
      reply: replyText || generateGroundedResumeAnswer(message),
    });
  } catch (error: any) {
    console.error("Gemini API Error:", error);

    // Fallback to resume-grounded response on transient failure
    const fallbackAnswer =
      findFeederAnswer(req.body?.message || "") ||
      generateGroundedResumeAnswer(req.body?.message || "");

    res.json({
      success: true,
      reply: fallbackAnswer,
    });
  }
});

// Start Express Server with Vite middleware for dev or static files for prod
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 Server running:`);
    console.log(`   > Local:   http://localhost:${PORT}`);
    console.log(`   > Network: http://127.0.0.1:${PORT}`);
  });
}

startServer();
