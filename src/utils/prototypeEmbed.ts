// Interactive prototypes inside a project's media list.
//
// A prototype is stored in `images` / `projectImages` next to the pictures and videos, as
// "prototype:<https url>", so ordering, saving and password protection treat it like any other item.
// Only the address is ever kept: pasted embed code is read for its iframe src and thrown away.

const PREFIX = "prototype:";
const MAX_URL = 2000;

export const isPrototypeEntry = (entry: unknown): entry is string => typeof entry === "string" && entry.startsWith(PREFIX);

/** The first entry that is a real picture or video (for covers and previews). */
export const firstVisualMedia = (list: unknown): string =>
  Array.isArray(list) ? list.find((u) => typeof u === "string" && u && !isPrototypeEntry(u)) || "" : "";

const hostIs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function parseHttps(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** Figma links open a full page; this turns any Figma link into the version meant for embedding. */
function toFigmaEmbed(url: URL): URL {
  // Old style: https://www.figma.com/embed?embed_host=share&url=<encoded link>
  if (url.pathname === "/embed") {
    const inner = parseHttps(url.searchParams.get("url") || "");
    if (inner && hostIs(inner.hostname, "figma.com")) url = inner;
  }
  const out = new URL(url.toString());
  out.hostname = "embed.figma.com";
  if (!out.searchParams.has("embed-host")) out.searchParams.set("embed-host", "share");
  if (out.pathname.startsWith("/proto/")) {
    // Shared links often say "min-zoom" (actual size), which would crop the screen inside the frame.
    const scaling = out.searchParams.get("scaling");
    if (!scaling || scaling === "min-zoom") out.searchParams.set("scaling", "scale-down");
    if (!out.searchParams.has("footer")) out.searchParams.set("footer", "false");
  }
  return out;
}

export type PrototypeParse = { entry: string; error?: undefined } | { entry?: undefined; error: string };

/** Reads a prototype link or a pasted <iframe> embed code. */
export function parsePrototypeInput(input: string): PrototypeParse {
  const text = input.trim();
  if (!text) return { error: "Paste a prototype link or its embed code." };

  let raw = text;
  if (text.includes("<")) {
    const src = new DOMParser().parseFromString(text, "text/html").querySelector("iframe")?.getAttribute("src");
    if (!src) return { error: "No prototype found in that code. Paste the full <iframe …> code, or just the link." };
    raw = src.trim();
  }
  if (raw.startsWith("//")) raw = `https:${raw}`;

  let url = parseHttps(raw);
  if (!url) return { error: "Use a full link that starts with https://" };

  if (hostIs(url.hostname, "figma.com")) {
    url = toFigmaEmbed(url);
    if (!url.pathname.startsWith("/proto/")) {
      return { error: "That Figma link opens the design file. In Figma, press Play, then Share prototype, and copy that link." };
    }
  }
  const href = url.toString();
  if (href.length > MAX_URL) return { error: "That link is too long." };
  return { entry: PREFIX + href };
}

/** The address to load in the frame, or "" if the entry isn't a safe prototype. */
export function prototypeUrl(entry: string): string {
  return isPrototypeEntry(entry) ? parseHttps(entry.slice(PREFIX.length))?.toString() || "" : "";
}

/** The address for opening the prototype on its own page. */
export function prototypePageUrl(entry: string): string {
  const src = prototypeUrl(entry);
  if (!src) return "";
  const url = new URL(src);
  if (url.hostname === "embed.figma.com") {
    url.hostname = "www.figma.com";
    url.searchParams.delete("embed-host");
    url.searchParams.delete("footer");
  }
  return url.toString();
}

export function prototypeHost(entry: string): string {
  const src = prototypeUrl(entry);
  if (!src) return "Prototype";
  const host = new URL(src).hostname;
  if (hostIs(host, "figma.com")) return "Figma";
  if (hostIs(host, "protopie.io")) return "ProtoPie";
  if (hostIs(host, "framer.com") || hostIs(host, "framer.app") || hostIs(host, "framer.website")) return "Framer";
  return host.replace(/^www\./, "");
}
