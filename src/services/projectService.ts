import { 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  deleteDoc, 
  onSnapshot, 
  writeBatch,
  serverTimestamp,
  deleteField,
} from "firebase/firestore";
import { db, isFirebaseConfigured } from "../utils/firebase";
import { dataStore, Project, STORAGE_KEYS, isProjectPublished } from "../utils/dataStore";
import { deleteImageFromImageKit, uploadMediaToImageKit as uploadFileToImageKit } from "../utils/imagekit";
import { deleteProjectDesigningFolder } from "./projectDesigningService";
import { isMediaVideo } from "../utils/mediaUtils";
import { isPrototypeEntry } from "../utils/prototypeEmbed";
import {
  SEALED_FIELDS,
  isProtected,
  mergeSealed,
  newSalt,
  onVaultChange,
  pickSealed,
  removeVault,
  stripSealed,
  writeVault,
} from "../utils/projectVault";

/**
 * Protected projects: the case-study content goes to the locked vault and is removed from the public
 * record. Returns the record to store publicly (and in the local cache).
 * - sealPatch: the content being saved now (only these fields change in the vault).
 */
async function sealForSave<T extends Project>(project: T, sealPatch: Partial<Project>): Promise<T> {
  if (!project.protection?.salt) project = { ...project, protection: { ...project.protection!, salt: newSalt() } };
  await writeVault(project, pickSealed(sealPatch));
  return stripSealed(project);
}

/** Firestore merge fields that remove any content left in a protected project's public record. */
const DELETE_SEALED = Object.fromEntries(SEALED_FIELDS.map((k) => [k, deleteField()]));

export { isProjectPublished };

const COLLECTION_NAME = "projects";

/**
 * Pure function to convert title to slug.
 * Used for Firestore doc ID and ImageKit folder name.
 */
export function slugify(title: string): string {
  if (!title || typeof title !== "string") return "";
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "") // Remove special characters
    .replace(/[\s_-]+/g, "-")  // Replace spaces and underscores with hyphens
    .replace(/^-+|-+$/g, "");   // Collapse leading/trailing hyphens
}

/**
 * Uploads a single project image or video file to ImageKit.
 * Automatically compresses static raster images > 10 MB while keeping videos and GIFs untouched.
 */
export async function uploadImageToImageKit(file: File, folder: string, publicId?: string): Promise<string> {
  return uploadFileToImageKit(file, folder || "projects", publicId);
}

export const uploadMediaToImageKit = uploadImageToImageKit;

/**
 * Uploads thumbnail and gallery images in parallel.
 * Supports single media (image or video) and multi-image carousel thumbnails.
 */
export async function uploadProjectImages(
  slug: string, 
  { 
    thumbnailFile, 
    thumbnailFiles = [], 
    galleryFiles = [] 
  }: { 
    thumbnailFile?: File | null; 
    thumbnailFiles?: File[]; 
    galleryFiles?: File[] 
  }
): Promise<{ thumbnail: string; thumbnails: string[]; galleryImages: string[] }> {
  const folder = `projects/${slug}`;
  const uploadTasks: Promise<any>[] = [];

  const allThumbFiles: File[] = [];
  if (Array.isArray(thumbnailFiles) && thumbnailFiles.length > 0) {
    allThumbFiles.push(...thumbnailFiles.filter(Boolean));
  } else if (thumbnailFile) {
    allThumbFiles.push(thumbnailFile);
  }

  allThumbFiles.forEach((file, index) => {
    if (file) {
      const publicId = allThumbFiles.length === 1 ? "thumbnail" : `thumbnail-${index + 1}`;
      uploadTasks.push(
        uploadImageToImageKit(file, folder, publicId)
          .then((url) => ({ type: "thumbnail", index, url }))
          .catch((err) => ({ type: "thumbnail", index, error: err }))
      );
    }
  });

  if (Array.isArray(galleryFiles)) {
    galleryFiles.forEach((file, index) => {
      if (file) {
        const publicId = `gallery-${index + 1}`;
        uploadTasks.push(
          uploadImageToImageKit(file, folder, publicId)
            .then((url) => ({ type: "gallery", index, url }))
            .catch((err) => ({ type: "gallery", index, error: err }))
        );
      }
    });
  }

  const results = await Promise.all(uploadTasks);
  const errors = results.filter((r) => r.error);

  if (errors.length > 0) {
    const errorMessages = errors
      .map((e) => {
        const fieldName = e.type === "thumbnail" ? `Thumbnail #${e.index + 1}` : `Gallery image #${e.index + 1}`;
        const msg = e.error?.message || String(e.error);
        return `${fieldName}: ${msg}`;
      })
      .join("; ");
    throw new Error(`Failed uploading project images to ImageKit (${errorMessages})`);
  }

  const thumbnailUrls: string[] = [];
  const galleryUrls: string[] = [];

  results.forEach((r) => {
    if (r.type === "thumbnail") {
      thumbnailUrls[r.index] = r.url;
    } else if (r.type === "gallery") {
      galleryUrls[r.index] = r.url;
    }
  });

  const validThumbnailUrls = thumbnailUrls.filter(Boolean);
  return {
    thumbnail: validThumbnailUrls[0] || "",
    thumbnails: validThumbnailUrls,
    galleryImages: galleryUrls.filter(Boolean),
  };
}

export interface CreateProjectParams {
  title: string;
  projectKind?: string;
  productType?: string;
  isFeaturedOnHome?: boolean;
  category?: string;
  description?: string;
  keyContributions?: string[];
  ctaLabel?: string;
  isNew?: boolean;
  isLive?: boolean;
  showInHomeGrid?: boolean;
  thumbnailFile?: File | null;
  thumbnailFiles?: File[];
  thumbnailType?: "single" | "video" | "carousel";
  galleryFiles?: File[];
  /** Interactive prototypes ("prototype:https://…"), placed after the uploaded media. */
  prototypes?: string[];
  thumbnailFromOutside?: boolean;
  theme?: "light" | "dark";
  tileColor?: string;
  readingBgColor?: string;
  isUnpublished?: boolean;
  isPublished?: boolean;
  isComingSoon?: boolean;
}

export async function uploadProjectImage(file: File, folder: string = "projects"): Promise<string> {
  return uploadImageToImageKit(file, folder);
}

/**
 * Creates a new project document in Firestore and uploads images to ImageKit.
 */
export async function createProject(params: CreateProjectParams | Project): Promise<Project> {
  const nowIso = new Date().toISOString();

  // If a direct Project object is passed (e.g. from legacy inline editor)
  if (!("thumbnailFile" in params)) {
    const rawProject = params as Project;
    const slug = rawProject.id || slugify(rawProject.title) || `proj_${Date.now()}`;
    const isShowOnHome = rawProject.homeItem !== undefined
      ? Boolean(rawProject.homeItem)
      : (rawProject.showInHomeGrid !== undefined ? Boolean(rawProject.showInHomeGrid) : true);

    const projectDocData: Project = { 
      ...rawProject, 
      id: slug,
      homeItem: isShowOnHome,
      showInHomeGrid: isShowOnHome,
      isFeaturedOnHome: rawProject.isFeaturedOnHome !== undefined ? Boolean(rawProject.isFeaturedOnHome) : isShowOnHome,
      theme: rawProject.theme || "light",
      isUnpublished: Boolean(rawProject.isUnpublished),
      isPublished: rawProject.isUnpublished ? false : (rawProject.isPublished !== false),
      isComingSoon: Boolean(rawProject.isComingSoon),
      createdAt: (rawProject as any).createdAt || nowIso,
      updatedAt: nowIso,
    };

    // Protected: lock the case study away first; only the card details stay public.
    const publicData = isProtected(projectDocData) ? await sealForSave(projectDocData, projectDocData) : projectDocData;

    const existingProjects = dataStore.getProjects();
    dataStore.saveProjects(sortProjectsByLatest([publicData, ...existingProjects.filter(p => p.id !== slug)]));

    if (isFirebaseConfigured && db) {
      try {
        const projectDocRef = doc(db, COLLECTION_NAME, slug);
        await setDoc(projectDocRef, {
          ...publicData,
          createdAt: (rawProject as any).createdAt || nowIso,
          updatedAt: nowIso,
        });
      } catch (err) {
        console.error("Firestore createProject error:", err);
      }
    }
    return projectDocData;
  }

  const {
    title,
    projectKind = "Case Study",
    productType = "",
    isFeaturedOnHome = true,
    category = "",
    description = "",
    keyContributions = [],
    ctaLabel = "View Project",
    isNew = false,
    isLive = false,
    showInHomeGrid = true,
    thumbnailFile,
    thumbnailFiles = [],
    thumbnailType,
    galleryFiles = [],
    prototypes = [],
  } = params || {};

  // a. Validate required fields
  if (!title || typeof title !== "string" || !title.trim()) {
    throw new Error("Validation Error: Project title is required.");
  }

  const hasThumbnailFile = (thumbnailFile && thumbnailFile instanceof File);
  const hasThumbnailFiles = (Array.isArray(thumbnailFiles) && thumbnailFiles.length > 0 && thumbnailFiles.some((f) => f instanceof File));

  if (!hasThumbnailFile && !hasThumbnailFiles) {
    throw new Error("Validation Error: At least one thumbnail media file (image or video) is required.");
  }

  if (typeof description === "string" && description.length > 250) {
    throw new Error(`Validation Error: Description exceeds 250 characters limit (currently ${description.length} characters).`);
  }

  // b. Generate slug
  const slug = slugify(title);
  if (!slug) {
    throw new Error("Validation Error: Unable to generate a valid slug from the provided project title.");
  }

  // c. Check if doc already exists in local cache or Firestore
  const localConflict = dataStore.getProjects().some((p) => (p.slug || p.id) === slug);
  if (localConflict) {
    throw new Error(`Conflict Error: A project with slug "${slug}" already exists.`);
  }

  if (isFirebaseConfigured && db) {
    try {
      const projectDocRef = doc(db, COLLECTION_NAME, slug);
      const existingDoc = await getDoc(projectDocRef);

      if (existingDoc && existingDoc.exists()) {
        throw new Error(`Conflict Error: A project with slug "${slug}" already exists in Firestore.`);
      }
    } catch (checkErr: any) {
      if (checkErr?.message?.includes("Conflict Error")) {
        throw checkErr;
      }
      // If Firestore is offline, connecting, or unreachable, log warning and proceed
      console.warn("[createProject] Firestore existence check bypassed due to offline/network status:", checkErr?.message || checkErr);
    }
  }

  // d. Upload images in parallel
  let imageUrls;
  try {
    imageUrls = await uploadProjectImages(slug, {
      thumbnailFile,
      thumbnailFiles,
      galleryFiles,
    });
  } catch (uploadError: any) {
    throw new Error(`Image Upload Failed: ${uploadError.message || uploadError}`);
  }

  const isShowOnHome = params.showInHomeGrid !== undefined
    ? Boolean(params.showInHomeGrid)
    : (params.isFeaturedOnHome !== undefined ? Boolean(params.isFeaturedOnHome) : true);

  const thumbArray = imageUrls.thumbnails && imageUrls.thumbnails.length > 0
    ? imageUrls.thumbnails
    : (imageUrls.thumbnail ? [imageUrls.thumbnail] : []);

  const determinedThumbnailType: "single" | "video" | "carousel" =
    thumbnailType || (thumbArray.length > 1 ? "carousel" : (isMediaVideo(thumbArray[0]) ? "video" : "single"));

  // e. Format project object
  const projectDocData: Project = {
    id: slug,
    slug,
    title: title.trim(),
    projectKind: projectKind || (ctaLabel?.includes("UI Design") ? "UI Design" : "Case Study"),
    product: (productType || category || "Project").toLowerCase().replace(/\s+/g, "_"),
    productType,
    isFeaturedOnHome: isShowOnHome,
    heroSection: isShowOnHome,
    category,
    shortDetails: category,
    description: description.trim(),
    details: description.trim(),
    keyContributions: Array.isArray(keyContributions) ? keyContributions : [],
    ctaLabel,
    buttonText: ctaLabel,
    isNew: Boolean(isNew),
    isLive: Boolean(isLive),
    showInHomeGrid: isShowOnHome,
    homeItem: isShowOnHome,
    thumbnail: thumbArray,
    thumbnailType: determinedThumbnailType,
    heroSectionImg: thumbArray,
    thumbnailFromOutside: Boolean(params.thumbnailFromOutside),
    images: [...imageUrls.galleryImages, ...prototypes],
    projectImages: [...imageUrls.galleryImages, ...prototypes],
    createdAt: nowIso,
    updatedAt: nowIso,
    month: "July",
    year: "2026",
    theme: params.theme || "light",
    tileColor: params.tileColor || undefined,
    readingBgColor: params.readingBgColor || undefined,
    isUnpublished: Boolean(params.isUnpublished),
    isPublished: params.isUnpublished ? false : (params.isPublished !== false),
    isComingSoon: Boolean(params.isComingSoon),
  };

  // Save to local cache first (sorted so latest project is at index 0)
  const existingProjects = dataStore.getProjects();
  dataStore.saveProjects(sortProjectsByLatest([projectDocData, ...existingProjects.filter(p => p.id !== slug)]));

  // Prepend new project ID to the custom drag-and-drop orders so newly created projects always appear at the very first position
  const currentProjectsOrder = dataStore.getProjectsOrder();
  dataStore.saveProjectsOrder([slug, ...currentProjectsOrder.filter(id => id !== slug)]);

  if (isShowOnHome) {
    const currentFeaturedOrder = dataStore.getFeaturedProjectsOrder();
    dataStore.saveFeaturedProjectsOrder([slug, ...currentFeaturedOrder.filter(id => id !== slug)]);
  }

  // Write to Firestore if configured
  if (isFirebaseConfigured && db) {
    try {
      const projectDocRef = doc(db, COLLECTION_NAME, slug);
      await setDoc(projectDocRef, {
        ...projectDocData,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } catch (firestoreError: any) {
      console.warn("[createProject] Firestore write warning:", firestoreError);
      if (firestoreError?.code === "permission-denied") {
        throw new Error("Permission Denied: You do not have permission to write to Firestore.");
      }
      // If offline or network glitch, the project has already been saved to local cache (dataStore)
    }
  }

  return projectDocData;
}

// Helper to ensure latest project comes first
export function sortProjectsByLatest(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => {
    const getTime = (p: any): number => {
      if (p.createdAt?.toDate && typeof p.createdAt.toDate === "function") {
        return p.createdAt.toDate().getTime();
      }
      if (typeof p.createdAt?.seconds === "number") {
        return p.createdAt.seconds * 1000;
      }
      if (typeof p.createdAt === "number") return p.createdAt;
      if (typeof p.createdAt === "string" && p.createdAt.trim()) {
        const t = new Date(p.createdAt).getTime();
        if (!isNaN(t)) return t;
      }

      if (p.updatedAt?.toDate && typeof p.updatedAt.toDate === "function") {
        return p.updatedAt.toDate().getTime();
      }
      if (typeof p.updatedAt?.seconds === "number") {
        return p.updatedAt.seconds * 1000;
      }
      if (typeof p.updatedAt === "number") return p.updatedAt;
      if (typeof p.updatedAt === "string" && p.updatedAt.trim()) {
        const t = new Date(p.updatedAt).getTime();
        if (!isNaN(t)) return t;
      }

      if (p.id) {
        const match = String(p.id).match(/(\d{10,13})/);
        if (match) {
          const num = parseInt(match[1], 10);
          if (!isNaN(num) && num > 1000000000) {
            return num < 10000000000 ? num * 1000 : num;
          }
        }
      }

      // Default fallback for user-created items
      return new Date("2025-01-01T00:00:00.000Z").getTime();
    };

    const timeA = getTime(a);
    const timeB = getTime(b);
    if (timeA !== timeB) {
      return timeB - timeA; // Descending: latest first
    }
    return String(b.id || "").localeCompare(String(a.id || ""));
  });
}

// Helper to retrieve projects arranged for homepage (respects admin custom order for featured projects, excludes unpublished)
export function getHomeFeaturedProjects(projects: Project[], customOrderIds?: string[]): Project[] {
  const homeEligible = projects.filter((p) => p.homeItem !== false && isProjectPublished(p));
  const orderIds = customOrderIds && customOrderIds.length > 0
    ? customOrderIds
    : dataStore.getFeaturedProjectsOrder();

  if (!orderIds || orderIds.length === 0) {
    return sortProjectsByLatest(homeEligible);
  }

  const orderedList: Project[] = [];
  const remaining = [...homeEligible];

  for (const id of orderIds) {
    const idx = remaining.findIndex((p) => p.id === id || p.slug === id);
    if (idx !== -1) {
      orderedList.push(remaining[idx]);
      remaining.splice(idx, 1);
    }
  }

  // Any newly created or unarranged projects come FIRST, followed by custom-ordered projects
  return [...sortProjectsByLatest(remaining), ...orderedList];
}

// Helper to retrieve projects arranged according to admin custom drag-and-drop order
export function getOrderedProjects(projects: Project[], customOrderIds?: string[]): Project[] {
  const orderIds = customOrderIds && customOrderIds.length > 0
    ? customOrderIds
    : dataStore.getProjectsOrder();

  if (!orderIds || orderIds.length === 0) {
    return sortProjectsByLatest(projects);
  }

  const orderedList: Project[] = [];
  const remaining = [...projects];

  for (const id of orderIds) {
    const idx = remaining.findIndex((p) => p.id === id || p.slug === id);
    if (idx !== -1) {
      orderedList.push(remaining[idx]);
      remaining.splice(idx, 1);
    }
  }

  // Any newly created or unarranged projects come FIRST, followed by custom-ordered projects
  return [...sortProjectsByLatest(remaining), ...orderedList];
}

// READ & CRUD HELPER FUNCTIONS
export function getProjectsSync(): Project[] {
  return getOrderedProjects(dataStore.getProjects()).map(mergeSealed);
}

export async function getAllProjects(): Promise<Project[]> {
  if (isFirebaseConfigured && db) {
    try {
      const querySnapshot = await getDocs(collection(db, COLLECTION_NAME));
      if (!querySnapshot.empty) {
        const projects: Project[] = [];
        querySnapshot.forEach((docSnap) => {
          projects.push({ id: docSnap.id, ...docSnap.data() } as Project);
        });
        const ordered = getOrderedProjects(projects);
        dataStore.saveProjects(ordered);
        return ordered.map(mergeSealed);
      }
    } catch (error) {
      console.warn("Firestore getAllProjects error, returning local cache:", error);
    }
  }
  return getOrderedProjects(dataStore.getProjects()).map(mergeSealed);
}

export async function getProjectById(id: string): Promise<Project | undefined> {
  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        return mergeSealed({ id: docSnap.id, ...docSnap.data() } as Project);
      }
    } catch (error) {
      console.warn(`Firestore getProjectById error for ID ${id}:`, error);
    }
  }
  const all = dataStore.getProjects();
  const found = all.find((p) => p.id === id);
  return found ? mergeSealed(found) : undefined;
}

export async function updateProject(id: string, updatedFields: Partial<Project>): Promise<Project | undefined> {
  const existing = dataStore.getProjects();
  const index = existing.findIndex((p) => p.id === id);
  if (index === -1) return undefined;

  const nowIso = new Date().toISOString();
  const before = existing[index];
  let updatedProject: Project = { 
    ...before, 
    ...updatedFields, 
    id,
    updatedAt: nowIso,
  };
  if (!updatedProject.createdAt) {
    updatedProject.createdAt = nowIso;
  }

  const wasProtected = isProtected(before);
  const nowProtected = isProtected(updatedProject);
  let publicRecord: Project = updatedProject;
  if (nowProtected) {
    // Only the content being saved changes in the vault. When protection is switched on, the content
    // currently in the public record moves into the vault too. (Throws if no password is chosen.)
    const sealPatch = wasProtected ? updatedFields : { ...before, ...updatedFields };
    publicRecord = await sealForSave(updatedProject, sealPatch);
    updatedProject = mergeSealed({ ...updatedProject, protection: publicRecord.protection });
  } else if (wasProtected) {
    // Protection switched off: the content comes back from the vault into the public record.
    const content = await removeVault(id);
    updatedProject = { ...updatedProject, ...content, ...pickSealed(updatedFields) };
    publicRecord = updatedProject;
  }

  existing[index] = publicRecord;
  dataStore.saveProjects(sortProjectsByLatest(existing));

  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      await setDoc(docRef, nowProtected ? { ...publicRecord, ...DELETE_SEALED } : publicRecord, { merge: true });
    } catch (error) {
      console.error("Firestore updateProject error:", error);
    }
  }

  return updatedProject;
}

export async function deleteProject(id: string): Promise<boolean> {
  const existing = dataStore.getProjects();
  const found = existing.find((p) => p.id === id || p.slug === id);
  const targetProject = found ? mergeSealed(found) : undefined;
  const filtered = existing.filter((p) => p.id !== id && p.slug !== id);
  if (targetProject && isProtected(targetProject)) {
    await removeVault(targetProject.id).catch((e) => console.warn("Could not remove the project's locked content:", e));
  }

  localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(filtered));
  localStorage.setItem(STORAGE_KEYS.RAW_PROJECTS, JSON.stringify(filtered));
  window.dispatchEvent(new Event("portfolio_data_update"));

  // Clean up associated ImageKit images and designing folders
  if (targetProject) {
    try {
      await deleteProjectDesigningFolder(id);
      if (targetProject.slug && targetProject.slug !== id) {
        await deleteProjectDesigningFolder(targetProject.slug);
      }
    } catch (e) {
      console.warn("Could not delete project designing folder:", e);
    }

    const imageUrlsToClean: string[] = [];
    
    if (Array.isArray(targetProject.thumbnail)) {
      imageUrlsToClean.push(...targetProject.thumbnail);
    } else if (typeof targetProject.thumbnail === "string") {
      imageUrlsToClean.push(targetProject.thumbnail);
    }

    if (Array.isArray(targetProject.heroSectionImg)) {
      imageUrlsToClean.push(...targetProject.heroSectionImg);
    } else if (typeof targetProject.heroSectionImg === "string") {
      imageUrlsToClean.push(targetProject.heroSectionImg);
    }

    if (Array.isArray(targetProject.images)) {
      imageUrlsToClean.push(...targetProject.images);
    }

    if (Array.isArray(targetProject.projectImages)) {
      imageUrlsToClean.push(...targetProject.projectImages);
    }

    const slug = targetProject.slug || targetProject.id || slugify(targetProject.title);
    if (slug) {
      const folder = `projects/${slug}`;
      const predictedPublicIds = [
        `${folder}/thumbnail`,
        `${folder}/gallery-1`,
        `${folder}/gallery-2`,
        `${folder}/gallery-3`,
        `${folder}/gallery-4`,
        `${folder}/gallery-5`,
        `portfolio-projects/${slug}/thumbnail`,
      ];
      for (const pId of predictedPublicIds) {
        deleteImageFromImageKit(pId).catch(() => {});
      }
    }

    for (const imgUrl of imageUrlsToClean) {
      if (imgUrl && !isPrototypeEntry(imgUrl)) {
        deleteImageFromImageKit(imgUrl).catch(() => {});
      }
    }
  }

  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      await deleteDoc(docRef);
      if (targetProject?.slug && targetProject.slug !== id) {
        await deleteDoc(doc(db, COLLECTION_NAME, targetProject.slug));
      }
    } catch (error) {
      console.error("Firestore deleteProject error:", error);
    }
  }

  return true;
}

export async function seedDefaultProjects(): Promise<void> {
  const defaultProjects = dataStore.getProjects();
  dataStore.saveProjects(defaultProjects);
  if (isFirebaseConfigured && db) {
    try {
      const batch = writeBatch(db);
      for (const proj of defaultProjects) {
        const docRef = doc(db, COLLECTION_NAME, proj.id);
        batch.set(docRef, proj);
      }
      await batch.commit();
    } catch (error) {
      console.error("Error seeding default projects to Firebase:", error);
    }
  }
}

export function subscribeToProjects(callback: (projects: Project[]) => void): () => void {
  if (isFirebaseConfigured && db) {
    const collRef = collection(db, COLLECTION_NAME);
    // Re-deliver when a protected project is unlocked (or the admin's vault loads), with its content added.
    let latest: Project[] | null = null;
    const deliver = () => latest && callback(latest.map(mergeSealed));
    const stopVault = onVaultChange(deliver);
    const unsubscribe = onSnapshot(
      collRef,
      (snapshot) => {
        if (!snapshot.empty) {
          const projects: Project[] = [];
          snapshot.forEach((docSnap) => {
            projects.push({ id: docSnap.id, ...docSnap.data() } as Project);
          });
          latest = getOrderedProjects(projects);
          deliver();
        } else {
          latest = [];
          callback([]);
        }
      },
      (error) => {
        console.warn("Firestore project subscription error:", error);
      }
    );
    return () => {
      stopVault();
      unsubscribe();
    };
  }

  const handleUpdate = () => {
    callback(getOrderedProjects(dataStore.getProjects()));
  };
  window.addEventListener("portfolio_data_update", handleUpdate);
  return () => window.removeEventListener("portfolio_data_update", handleUpdate);
}

export const projectService = {
  slugify,
  uploadImageToImageKit,
  uploadProjectImage,
  uploadProjectImages,
  deleteImageFromImageKit,
  createProject,
  getProjectsSync,
  getOrderedProjects,
  getAllProjects,
  getProjectById,
  updateProject,
  deleteProject,
  seedDefaultProjects,
  subscribeToProjects,
};

export default projectService;
