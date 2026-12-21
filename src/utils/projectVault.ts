// Password-protected projects.
//
// A protected project keeps only its card details (title, cover, description, tags…) in the public
// `projects` collection. Its case-study content (SEALED_FIELDS) lives in `project_vault/{vaultId}`,
// where vaultId is derived (PBKDF2, slow on purpose) from the project and its password.
// Visitors can only `get` a vault document by its exact id (Firestore rules forbid listing), so the
// content can only be found by someone who knows the password. The admin can list the
// whole vault and manages the credentials in `project_credentials` (admin-only).
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { db, isFirebaseConfigured } from "./firebase";
import type { Project } from "./dataStore";

export const VAULT_COLLECTION = "project_vault";
export const CREDENTIALS_COLLECTION = "project_credentials";

/** The case-study content that is locked away for a protected project. */
export const SEALED_FIELDS = [
  "heroSectionImg",
  "images",
  "projectImages",
  "keyContributions",
  "details",
  "link",
  "lyraNotes",
  "lyraSections",
  "lyraBrief",
  "orionNotes",
  "noraNotes",
] as const;
export type SealedField = (typeof SEALED_FIELDS)[number];
export type SealedContent = Partial<Pick<Project, SealedField>>;

export interface ProjectProtection {
  enabled: boolean;
  /** Which saved password (project_credentials) unlocks it. */
  credentialId?: string;
  /** Random per project; part of the vault key so the same password gives a different key per project. */
  salt?: string;
}

export interface ProjectCredential {
  id: string;
  label: string;
  /** Older credentials had a username; it is no longer used. */
  username?: string;
  password: string;
  createdAt?: string;
  updatedAt?: string;
}

export const isProtected = (p: { protection?: ProjectProtection } | null | undefined): boolean =>
  p?.protection?.enabled === true;

export function pickSealed(obj: Record<string, any> | null | undefined): SealedContent {
  const out: Record<string, any> = {};
  if (!obj) return out;
  for (const k of SEALED_FIELDS) if (obj[k] !== undefined) out[k] = obj[k];
  return out as SealedContent;
}

export function stripSealed<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = { ...obj };
  for (const k of SEALED_FIELDS) delete out[k];
  return out as T;
}

// Firestore rejects undefined values anywhere in a document.
function clean(value: any): any {
  return JSON.parse(JSON.stringify(value ?? {}));
}

export function newSalt(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const ITERATIONS = 150_000;

/** Vault documents written with the current, password-only key. Older ones (username + password) get re-keyed. */
const KEY_VERSION = 2;

/** The vault document id for a project, from its password. */
export async function deriveVaultId(projectId: string, salt: string, password: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(`pw\u0000${password}`),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(`${projectId}\u0000${salt}`), iterations: ITERATIONS },
    keyMaterial,
    256
  );
  return "v_" + Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ----- Unlocked content, in memory only (never written to localStorage) -----
const unlocked = new Map<string, SealedContent>(); // projectId -> content
const vaultDocIds = new Map<string, string>(); // admin: projectId -> vault document id
const listeners = new Set<() => void>();

export function onVaultChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((fn) => fn());

export const isUnlocked = (projectId: string) => unlocked.has(projectId);

/** Adds a protected project's content back, if it has been unlocked here (or loaded by the admin). */
export function mergeSealed<T extends Project>(p: T): T {
  if (!isProtected(p)) return p;
  const content = unlocked.get(p.id);
  return content ? ({ ...p, ...content } as T) : p;
}

// ----- Visitors: unlock with the password; stays unlocked until the browser closes -----
const sessionKey = (projectId: string) => `project_unlock_${projectId}`;

export type UnlockResult = "ok" | "wrong" | "error";

export async function unlockProject(project: Project, password: string): Promise<UnlockResult> {
  if (!isFirebaseConfigured || !db || !project.protection?.salt) return "error";
  if (!password) return "wrong";
  try {
    const id = await deriveVaultId(project.id, project.protection.salt, password);
    const snap = await getDoc(doc(db, VAULT_COLLECTION, id));
    if (!snap.exists() || snap.data()?.projectId !== project.id) return "wrong";
    unlocked.set(project.id, pickSealed(snap.data()?.fields));
    try {
      sessionStorage.setItem(sessionKey(project.id), id);
    } catch {}
    emit();
    return "ok";
  } catch (err) {
    console.warn("[projectVault] Unlock failed:", err);
    return "error";
  }
}

/** Re-opens a project unlocked earlier in this browser session. */
export async function restoreUnlock(project: Project): Promise<boolean> {
  if (unlocked.has(project.id)) return true;
  if (!isFirebaseConfigured || !db) return false;
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(sessionKey(project.id));
  } catch {}
  if (!id) return false;
  try {
    const snap = await getDoc(doc(db, VAULT_COLLECTION, id));
    if (snap.exists() && snap.data()?.projectId === project.id) {
      unlocked.set(project.id, pickSealed(snap.data()?.fields));
      emit();
      return true;
    }
  } catch {}
  try {
    sessionStorage.removeItem(sessionKey(project.id));
  } catch {}
  return false;
}

export function lockProject(projectId: string) {
  unlocked.delete(projectId);
  try {
    sessionStorage.removeItem(sessionKey(projectId));
  } catch {}
  emit();
}

// ----- Admin: read the whole vault, write and move content -----
let adminLoad: Promise<void> | null = null;

/** Loads every protected project's content (admin only; Firestore rules refuse anyone else). */
export function ensureAdminVaults(force = false): Promise<void> {
  if (!isFirebaseConfigured || !db) return Promise.resolve();
  if (adminLoad && !force) return adminLoad;
  const stale: string[] = [];
  adminLoad = getDocs(collection(db, VAULT_COLLECTION))
    .then((snap) => {
      snap.forEach((d) => {
        const projectId = d.data()?.projectId;
        if (typeof projectId !== "string") return;
        unlocked.set(projectId, pickSealed(d.data()?.fields));
        vaultDocIds.set(projectId, d.id);
        if (d.data()?.keyVersion !== KEY_VERSION) stale.push(projectId);
      });
      emit();
    })
    .catch((err) => {
      adminLoad = null;
      throw err;
    });
  // Re-key content saved under the old username + password key, so its password alone unlocks it.
  adminLoad.then(() => rekeyStale(stale)).catch(() => {});
  return adminLoad;
}

async function rekeyStale(projectIds: string[]) {
  if (!db) return;
  for (const projectId of projectIds) {
    try {
      const snap = await getDoc(doc(db, "projects", projectId));
      const project = snap.exists() ? ({ id: projectId, ...snap.data() } as Project) : null;
      if (project && isProtected(project)) await writeVault(project, {});
    } catch (err) {
      console.warn("[projectVault] Couldn't move a protected project to the password-only key:", err);
    }
  }
}

export const adminVaultsLoaded = () => adminLoad !== null;

/** Writes a protected project's content to the vault under the key for its current credential. */
export async function writeVault(project: Project, patch: SealedContent): Promise<void> {
  if (!isFirebaseConfigured || !db) return;
  await ensureAdminVaults();
  const protection = project.protection;
  if (!protection?.enabled || !protection.salt) throw new Error("This project isn't set up for protection.");
  const credential = protection.credentialId ? await getCredential(protection.credentialId) : null;
  if (!credential) throw new Error("Choose a saved password for this protected project.");

  const content = clean({ ...(unlocked.get(project.id) || {}), ...patch }) as SealedContent;
  const id = await deriveVaultId(project.id, protection.salt, credential.password);
  await setDoc(doc(db, VAULT_COLLECTION, id), { projectId: project.id, keyVersion: KEY_VERSION, fields: content, updatedAt: new Date().toISOString() });
  const old = vaultDocIds.get(project.id);
  if (old && old !== id) await deleteDoc(doc(db, VAULT_COLLECTION, old)).catch(() => {});
  vaultDocIds.set(project.id, id);
  unlocked.set(project.id, content);
  emit();
}

/** Removes a project's vault entry (when protection is turned off or the project is deleted); returns its content. */
export async function removeVault(projectId: string): Promise<SealedContent> {
  if (!isFirebaseConfigured || !db) return {};
  await ensureAdminVaults();
  const content = unlocked.get(projectId) || {};
  const snap = await getDocs(query(collection(db, VAULT_COLLECTION), where("projectId", "==", projectId)));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  vaultDocIds.delete(projectId);
  unlocked.delete(projectId);
  emit();
  return content;
}

// ----- Admin: saved passwords -----
export async function listCredentials(): Promise<ProjectCredential[]> {
  if (!isFirebaseConfigured || !db) return [];
  const snap = await getDocs(collection(db, CREDENTIALS_COLLECTION));
  return snap.docs
    .map((d) => ({ ...(d.data() as ProjectCredential), id: d.id }))
    .sort((a, b) => String(a.label).localeCompare(String(b.label)));
}

export async function getCredential(id: string): Promise<ProjectCredential | null> {
  if (!isFirebaseConfigured || !db) return null;
  const snap = await getDoc(doc(db, CREDENTIALS_COLLECTION, id));
  return snap.exists() ? ({ ...(snap.data() as ProjectCredential), id: snap.id }) : null;
}

export const projectsUsingCredential = (projects: Project[], credentialId: string) =>
  projects.filter((p) => isProtected(p) && p.protection?.credentialId === credentialId);

/**
 * Creates or updates a saved password. When the password of one in use changes, every project it
 * protects is re-locked under the new key straight away.
 */
export async function saveCredential(
  input: { id?: string; label: string; password: string },
  projects: Project[]
): Promise<ProjectCredential> {
  if (!isFirebaseConfigured || !db) throw new Error("Firebase isn't configured.");
  const now = new Date().toISOString();
  const previous = input.id ? await getCredential(input.id) : null;
  const id = input.id || `cred_${Date.now().toString(36)}_${newSalt().slice(0, 6)}`;
  const credential: ProjectCredential = {
    id,
    label: input.label.trim(),
    password: input.password,
    createdAt: previous?.createdAt || now,
    updatedAt: now,
  };
  await setDoc(doc(db, CREDENTIALS_COLLECTION, id), credential);

  if (previous && previous.password !== credential.password) {
    for (const p of projectsUsingCredential(projects, id)) await writeVault(p, {});
  }
  return credential;
}

/** Deletes a saved password; refused while a project still uses it. */
export async function deleteCredential(id: string, projects: Project[]): Promise<void> {
  if (!isFirebaseConfigured || !db) return;
  const using = projectsUsingCredential(projects, id);
  if (using.length) {
    throw new Error(`It still protects ${using.map((p) => `"${p.title}"`).join(", ")}. Choose another password for ${using.length > 1 ? "them" : "it"} first.`);
  }
  await deleteDoc(doc(db, CREDENTIALS_COLLECTION, id));
}
