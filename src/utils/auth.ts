// Admin session management backed by Firebase Authentication.
//
// The source of truth is the signed-in Firebase user. Real enforcement happens
// in Firestore security rules and in the server's requireAdmin middleware,
// which both verify the Firebase ID token. The stored flag below is only a
// UI hint used for the brief moment before Firebase restores the session.
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth } from "./firebase";

const HINT_KEY = "is_admin_authenticated";
const USER_KEY = "admin_user";

export const ADMIN_EMAIL: string = (
  ((import.meta as any)?.env?.VITE_ADMIN_EMAIL as string) || "avinashts1122@gmail.com"
)
  .toLowerCase()
  .trim();

let authResolved = false;
let currentAdmin: User | null = null;

function isAdminUser(user: User | null): boolean {
  return !!user && (user.email || "").toLowerCase().trim() === ADMIN_EMAIL;
}

function writeHint(email: string | null) {
  for (const getStore of [() => sessionStorage, () => localStorage]) {
    try {
      const store = getStore();
      if (email) {
        store.setItem(HINT_KEY, "true");
        store.setItem(USER_KEY, email);
      } else {
        store.removeItem(HINT_KEY);
        store.removeItem(USER_KEY);
        store.removeItem("admin_login_at");
        store.removeItem("admin_session_expiry");
      }
    } catch {
      // storage unavailable (private mode etc.)
    }
  }
}

function readHint(): boolean {
  try {
    return sessionStorage.getItem(HINT_KEY) === "true" || localStorage.getItem(HINT_KEY) === "true";
  } catch {
    return false;
  }
}

function notify() {
  window.dispatchEvent(new Event("portfolio_data_update"));
  window.dispatchEvent(new Event("portfolio_admin_auth_changed"));
}

if (auth) {
  onAuthStateChanged(auth, (user: User | null) => {
    const wasAdmin = isAdminAuthenticated();
    authResolved = true;
    currentAdmin = isAdminUser(user) ? user : null;
    // A non-admin account must never keep a session around.
    if (user && !currentAdmin) {
      signOut(auth).catch(() => {});
    }
    writeHint(currentAdmin ? currentAdmin.email : null);
    if (wasAdmin !== !!currentAdmin) notify();
  });
} else {
  authResolved = true;
}

/** Called after a successful Firebase sign-in. */
export function setAdminSession(userEmail: string) {
  writeHint(userEmail);
  if (auth && isAdminUser(auth.currentUser)) {
    authResolved = true;
    currentAdmin = auth.currentUser;
  }
  notify();
}

/**
 * Whether the admin is signed in. Before Firebase has restored the session this
 * falls back to the stored hint, so admin pages don't flash a redirect on reload.
 * Faking the hint only reveals UI: every write is rejected by the rules/server.
 */
export function isAdminAuthenticated(): boolean {
  if (authResolved) return !!currentAdmin;
  return readHint();
}

export function getAdminUser(): string | null {
  if (currentAdmin) return currentAdmin.email;
  try {
    return sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY) || null;
  } catch {
    return null;
  }
}

export function clearAdminSession() {
  writeHint(null);
  currentAdmin = null;
  if (auth) signOut(auth).catch(() => {});
  notify();
}

/** Calls onLost whenever admin status turns false (e.g. Firebase finds no session). */
export function watchAdminAuth(onLost: () => void): () => void {
  const handler = () => {
    if (!isAdminAuthenticated()) onLost();
  };
  window.addEventListener("portfolio_admin_auth_changed", handler);
  return () => window.removeEventListener("portfolio_admin_auth_changed", handler);
}

/** Fresh Firebase ID token for the signed-in admin, or null. */
export async function getAdminIdToken(): Promise<string | null> {
  if (!auth) return null;
  try {
    if (typeof auth.authStateReady === "function") await auth.authStateReady();
    const user: User | null = auth.currentUser;
    if (!user || !isAdminUser(user)) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

/** fetch() that adds the admin's Firebase ID token for protected /api routes. */
export async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAdminIdToken();
  const headers = new Headers(init.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
