import type { Location, NavigateFunction, NavigationType } from "react-router-dom";

export interface HistoryEntry {
  idx: number;
  key: string;
  fullPath: string;
  pathname: string;
  search: string;
  hash: string;
}

const STORAGE_KEY = "app_history_entries_v2";

// Entries keyed/ordered by React Router's window.history.state.idx
let entries: HistoryEntry[] = [];
let activeIdx = 0;

function getBrowserHistoryIdx(): number | null {
  if (typeof window === "undefined") return null;
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" && Number.isFinite(idx) && idx >= 0 ? idx : null;
}

function saveEntries() {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ activeIdx, entries: entries.slice(-40) })
    );
  } catch {
    // ignore storage errors
  }
}

// Hydrate from sessionStorage on reload so idx-based lookups survive refreshes
try {
  if (typeof sessionStorage !== "undefined") {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.entries)) {
        entries = parsed.entries.filter(
          (e: any) => e && typeof e.idx === "number" && typeof e.fullPath === "string"
        );
      }
      if (typeof parsed?.activeIdx === "number") {
        activeIdx = parsed.activeIdx;
      }
    }
  }
} catch {
  // ignore corrupted storage
}

function buildEntry(location: Pick<Location, "key" | "pathname" | "search" | "hash">, idx: number): HistoryEntry {
  const pathname = location.pathname || "/";
  const search = location.search || "";
  const hash = location.hash || "";
  return {
    idx,
    key: location.key || `idx_${idx}`,
    fullPath: `${pathname}${search}${hash}`,
    pathname,
    search,
    hash,
  };
}

/**
 * Records every React Router navigation synchronously using window.history.state.idx
 * so POP (both Back and Forward), PUSH, and REPLACE always reflect the exact session stack.
 */
export function recordNavigation(
  location: Pick<Location, "key" | "pathname" | "search" | "hash">,
  navigationType: NavigationType | "POP" | "PUSH" | "REPLACE"
): void {
  const action = String(navigationType);
  const browserIdx = getBrowserHistoryIdx();

  if (browserIdx !== null) {
    const entry = buildEntry(location, browserIdx);

    if (action === "PUSH") {
      // Truncate any abandoned forward branch beyond browserIdx
      entries = entries.filter((e) => e.idx < browserIdx);
      entries.push(entry);
    } else if (action === "REPLACE") {
      const existingPos = entries.findIndex((e) => e.idx === browserIdx);
      if (existingPos >= 0) {
        entries[existingPos] = entry;
      } else {
        entries = entries.filter((e) => e.idx < browserIdx);
        entries.push(entry);
      }
    } else {
      // POP (initial load, browser Back, or browser Forward)
      const existingPos = entries.findIndex((e) => e.idx === browserIdx);
      if (existingPos >= 0) {
        entries[existingPos] = entry;
      } else {
        entries.push(entry);
        entries.sort((a, b) => a.idx - b.idx);
      }
    }

    activeIdx = browserIdx;
    saveEntries();
    return;
  }

  // Fallback when history.state.idx is unavailable
  const fallbackEntry = buildEntry(location, entries.length);
  if (action === "POP" && activeIdx > 0) {
    activeIdx = Math.max(0, activeIdx - 1);
  } else if (action === "REPLACE" && entries.length > 0) {
    entries[activeIdx] = { ...fallbackEntry, idx: activeIdx };
  } else {
    entries = entries.slice(0, activeIdx + 1);
    const last = entries[entries.length - 1];
    if (!last || last.fullPath !== fallbackEntry.fullPath) {
      const nextIdx = entries.length;
      entries.push({ ...fallbackEntry, idx: nextIdx });
      activeIdx = nextIdx;
    }
  }
  saveEntries();
}

/**
 * Returns the exact history entry immediately behind the current route in this session.
 */
export function getPreviousEntry(): HistoryEntry | null {
  const currentIdx = getBrowserHistoryIdx() ?? activeIdx;
  if (currentIdx <= 0) return null;

  const exactPrev = entries.find((e) => e.idx === currentIdx - 1);
  if (exactPrev) return exactPrev;

  // Fallback to closest lower entry recorded in this session
  const lower = entries.filter((e) => e.idx < currentIdx);
  return lower.length > 0 ? lower[lower.length - 1] : null;
}

export function getPreviousPath(): string | null {
  return getPreviousEntry()?.fullPath ?? null;
}

export function getPreviousPathname(): string | null {
  return getPreviousEntry()?.pathname ?? null;
}

export function getHistoryLength(): number {
  return entries.length;
}

/**
 * True when React Router's session history has at least one in-app page behind the current one,
 * guaranteeing `navigate(-1)` returns cleanly inside the SPA to the exact origin page.
 */
export function canGoBackInApp(): boolean {
  const browserIdx = getBrowserHistoryIdx();
  if (browserIdx !== null) {
    return browserIdx > 0;
  }
  return activeIdx > 0;
}

/**
 * Universal back navigation helper:
 * 1. If the user forwarded from another in-app route (history idx > 0), step back natively (`navigate(-1)`)
 *    so the exact route, query params, hash, and saved scroll position are restored.
 * 2. Otherwise, if `location.state.from` was explicitly passed, return there.
 * 3. Otherwise, fall back cleanly to `fallbackPath`.
 */
export function goBackSmart(
  navigate: NavigateFunction,
  location: Pick<Location, "pathname" | "search" | "hash" | "state">,
  fallbackPath: string = "/"
): void {
  const currentFullPath = `${location.pathname || "/"}${location.search || ""}${location.hash || ""}`;

  if (canGoBackInApp()) {
    navigate(-1);
    return;
  }

  const stateFrom =
    typeof (location.state as { from?: unknown } | null)?.from === "string"
      ? String((location.state as { from?: string }).from).trim()
      : "";

  if (stateFrom && stateFrom !== currentFullPath && stateFrom !== location.pathname) {
    navigate(stateFrom);
    return;
  }

  const prev = getPreviousPath();
  if (prev && prev !== currentFullPath) {
    navigate(prev);
    return;
  }

  navigate(fallbackPath);
}

// Legacy named exports preserved for compatibility if referenced elsewhere
export function pushHistoryPath(path: string) {
  recordNavigation(
    { key: `push_${Date.now()}`, pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", hash: "" },
    "PUSH"
  );
}

export function popHistoryPath() {
  const browserIdx = getBrowserHistoryIdx();
  if (browserIdx !== null) {
    activeIdx = browserIdx;
  } else if (activeIdx > 0) {
    activeIdx -= 1;
  }
  saveEntries();
}

export function replaceHistoryPath(path: string) {
  recordNavigation(
    { key: `rep_${Date.now()}`, pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", hash: "" },
    "REPLACE"
  );
}
