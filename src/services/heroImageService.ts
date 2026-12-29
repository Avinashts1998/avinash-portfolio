import { doc, getDoc, setDoc, onSnapshot, runTransaction, deleteField } from "firebase/firestore";
import { db, isFirebaseConfigured } from "../utils/firebase";
import { getOptimizedImageUrl, uploadImageToImageKit } from "../utils/imagekit";

/** One image in the Home hero carousel. */
export interface HeroSlide {
  url: string;
  /** Has a transparent background, so it is shown whole instead of filling the space like a photo. */
  cutout?: boolean;
}

/** Width the hero images are served at. */
export const HERO_IMAGE_WIDTH = 1600;
export const MAX_HERO_SLIDES = 8;

export interface HeroSectionImageData {
  id: string;
  /** Carousel images in order, chosen in Admin > Profile Settings. */
  slides?: HeroSlide[];
  /** From the first version of the picker (one image per side); read until the list is next saved. */
  leftImage?: HeroSlide | null;
  rightImage?: HeroSlide | null;
  desktopImage: string;
  mobileImages: string[];
  updatedAt?: string;
}

const COLLECTION_NAME = "hero section image";
const COLLECTION_NAME_ALT = "hero_section_image";
const DOC_ID = "main_hero";
const LOCAL_STORAGE_KEY = "portfolio_hero_section_images";
const IMAGEKIT_FOLDER = "hero_section";

// Default initial fallback images (empty by default to show placeholder until user uploads)
export const defaultHeroImageData: HeroSectionImageData = {
  id: DOC_ID,
  desktopImage: "",
  mobileImages: [],
  updatedAt: new Date().toISOString()
};

// Retrieve hero images synchronously from local storage or defaults
export function getHeroImagesSync(): HeroSectionImageData {
  const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      // If parsed contains legacy default images from Fitznow, clear it
      const isLegacyUrl = (url?: string) => url && (url.includes("fitznow") || url.includes("res.imagekit.com/dwy23iipq/image/upload/v1740212711/samples/product%20designing/hero%20section/"));
      if (isLegacyUrl(parsed.desktopImage) || (parsed.mobileImages && parsed.mobileImages.some((u: string) => isLegacyUrl(u)))) {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
        return defaultHeroImageData;
      }
      return parsed;
    } catch {
      // fallback
    }
  }
  return defaultHeroImageData;
}

// Save locally
function saveLocally(data: HeroSectionImageData) {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  window.dispatchEvent(new Event("portfolio_data_update"));
}

// Fetch hero section image document from Firebase
export async function fetchHeroImages(): Promise<HeroSectionImageData> {
  if (isFirebaseConfigured && db) {
    try {
      const docRef = doc(db, COLLECTION_NAME, DOC_ID);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = { id: snap.id, ...snap.data() } as HeroSectionImageData;
        saveLocally(data);
        return data;
      }
      
      // Try alt collection name if first empty
      const docRefAlt = doc(db, COLLECTION_NAME_ALT, DOC_ID);
      const snapAlt = await getDoc(docRefAlt);
      if (snapAlt.exists()) {
        const data = { id: snapAlt.id, ...snapAlt.data() } as HeroSectionImageData;
        saveLocally(data);
        return data;
      }
    } catch (err) {
      console.warn("Firestore fetchHeroImages warning:", err);
    }
  }
  return getHeroImagesSync();
}

// Upload images to ImageKit in "product designing/hero section" and save links to Firebase "hero section image"
export async function uploadAndSaveHeroImages({
  desktopFile,
  mobileFiles
}: {
  desktopFile?: File | null;
  mobileFiles?: (File | null)[];
}): Promise<HeroSectionImageData> {
  const current = getHeroImagesSync();
  let updatedDesktopImage = current.desktopImage;
  let updatedMobileImages = [...(current.mobileImages || [])];

  // 1. Upload desktop image if provided
  if (desktopFile) {
    const desktopUrl = await uploadImageToImageKit(desktopFile, IMAGEKIT_FOLDER);
    updatedDesktopImage = desktopUrl;
  }

  // 2. Upload mobile images (for mobile screen, 2 images)
  if (mobileFiles && mobileFiles.length > 0) {
    const newMobileUrls: string[] = [...updatedMobileImages];
    for (let i = 0; i < Math.min(mobileFiles.length, 2); i++) {
      const file = mobileFiles[i];
      if (file) {
        const url = await uploadImageToImageKit(file, IMAGEKIT_FOLDER);
        newMobileUrls[i] = url;
      }
    }
    updatedMobileImages = newMobileUrls;
  }

  const updatedData: HeroSectionImageData = {
    id: DOC_ID,
    desktopImage: updatedDesktopImage,
    mobileImages: updatedMobileImages,
    updatedAt: new Date().toISOString()
  };

  // Save to local storage
  saveLocally(updatedData);

  // Save link into Firebase collection named "hero section image"
  if (isFirebaseConfigured && db) {
    try {
      const docRefPrimary = doc(db, COLLECTION_NAME, DOC_ID);
      const docRefAlt = doc(db, COLLECTION_NAME_ALT, DOC_ID);

      await setDoc(docRefPrimary, updatedData, { merge: true });
      await setDoc(docRefAlt, updatedData, { merge: true });
      console.log(`Saved hero section image links to Firebase collection "${COLLECTION_NAME}"`);
    } catch (fbErr) {
      console.error(`Failed to write to Firebase collection "${COLLECTION_NAME}":`, fbErr);
    }
  }

  return updatedData;
}

/** The chosen carousel images, or an empty list when none are set. */
export function getHeroSlides(data: HeroSectionImageData): HeroSlide[] {
  const list = Array.isArray(data.slides) ? data.slides : [data.leftImage, data.rightImage];
  return list.filter((s): s is HeroSlide => Boolean(s?.url));
}

// Checks the file is a readable image and whether a noticeable part of it is see-through
function hasTransparentBackground(file: File): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(img, 0, 0, 48, 48);
      URL.revokeObjectURL(src);
      const pixels = ctx?.getImageData(0, 0, 48, 48).data;
      let clear = 0;
      for (let i = 3; pixels && i < pixels.length; i += 4) if (pixels[i] < 40) clear++;
      resolve(clear > 48 * 48 * 0.05);
    };
    img.onerror = () => {
      URL.revokeObjectURL(src);
      reject(new Error(`"${file.name}" isn't a readable image.`));
    };
    img.src = src;
  });
}

// ImageKit can take half a minute to make a new size the first time it is asked for. Asking for the
// sizes the site uses before the image goes live means visitors get it straight away.
function prepareSizes(url: string): Promise<unknown> {
  const load = (width: number) =>
    new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = img.onerror = () => resolve();
      img.src = getOptimizedImageUrl(url, width);
    });
  const giveUp = new Promise<void>((resolve) => setTimeout(resolve, 45000));
  return Promise.race([Promise.all([load(HERO_IMAGE_WIDTH), load(400)]), giveUp]);
}

// Changes the carousel list, starting from what is live now.
// Unlike the older upload above, a failed save throws, so Admin never reports a change that isn't live.
export async function updateHeroSlides(change: (slides: HeroSlide[]) => HeroSlide[]): Promise<HeroSectionImageData> {
  if (!isFirebaseConfigured || !db) throw new Error("Firebase isn't connected.");
  const ref = doc(db, COLLECTION_NAME, DOC_ID);
  const updatedAt = new Date().toISOString();

  const slides = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const live = snap.exists() ? getHeroSlides(snap.data() as HeroSectionImageData) : [];
    const result = change(live).slice(0, MAX_HERO_SLIDES).map(({ url, cutout }) => ({ url, cutout: Boolean(cutout) }));
    tx.set(ref, { slides: result, leftImage: deleteField(), rightImage: deleteField(), updatedAt }, { merge: true });
    return result;
  });

  const { leftImage, rightImage, ...rest } = getHeroImagesSync();
  const updated: HeroSectionImageData = { ...rest, slides, updatedAt };
  saveLocally(updated);
  return updated;
}

export async function addHeroSlides(files: File[]): Promise<HeroSectionImageData> {
  const cutouts = await Promise.all(files.map(hasTransparentBackground)); // check every file before uploading any
  const urls = await Promise.all(files.map((file) => uploadImageToImageKit(file, IMAGEKIT_FOLDER)));
  await Promise.all(urls.map(prepareSizes));
  const added = urls.map((url, i) => ({ url, cutout: cutouts[i] }));
  return updateHeroSlides((slides) => [...slides, ...added]);
}

// Real-time listener for "hero section image" collection
export function subscribeToHeroImages(callback: (data: HeroSectionImageData) => void): () => void {
  if (isFirebaseConfigured && db) {
    const docRef = doc(db, COLLECTION_NAME, DOC_ID);
    const unsub = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const data = { id: snap.id, ...snap.data() } as HeroSectionImageData;
          saveLocally(data);
          callback(data);
        }
      },
      (err) => {
        console.warn("Firestore hero section image listener error:", err);
      }
    );
    return unsub;
  }

  const handleUpdate = () => {
    callback(getHeroImagesSync());
  };
  window.addEventListener("portfolio_data_update", handleUpdate);
  return () => window.removeEventListener("portfolio_data_update", handleUpdate);
}

export const heroImageService = {
  getHeroImagesSync,
  fetchHeroImages,
  uploadAndSaveHeroImages,
  updateHeroSlides,
  addHeroSlides,
  subscribeToHeroImages,
  defaultHeroImageData
};

export default heroImageService;
