import { collection, doc, setDoc, deleteDoc, onSnapshot, getDocs } from "firebase/firestore";
import { db, isFirebaseConfigured } from "../utils/firebase";
import { uploadImageToImageKit, deleteImageFromImageKit } from "../utils/imagekit";

import workshopImg from "../assets/images/captured_design_workshop_1796451199900.jpg";
import speakersImg from "../assets/images/captured_conference_speakers_1796451200228.jpg";
import aiExperimentsImg from "../assets/images/captured_ai_experiments_1796451200543.jpg";
import vibecodingImg from "../assets/images/captured_vibecoding_jam_1796451201457.jpg";
import figmaCommunityImg from "../assets/images/captured_figma_community_1796451202574.jpg";

export type CapturedMomentLayout =
  | "split-framed"
  | "split-bleed"
  | "wide-feature"
  | "wide-strip"
  | "wide-spotlight";

export interface CapturedMomentItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  location?: string;
  date?: string;
  /** Cover photo (always the first entry of `images`). Kept for older data and the asset preloader. */
  imageUrl: string;
  /** All photos shown in the card's carousel, in display order. */
  images?: string[];
  layout: CapturedMomentLayout;
  order: number;
  updatedAt?: string;
}

export const CAPTURED_LAYOUT_OPTIONS: { value: CapturedMomentLayout; label: string }[] = [
  { value: "split-framed", label: "Half-Width Framed Card" },
  { value: "split-bleed", label: "Half-Width Gradient Bleed" },
  { value: "wide-feature", label: "Full-Width Feature Showcase" },
  { value: "wide-strip", label: "Full-Width Photo Strip" },
  { value: "wide-spotlight", label: "Full-Width Spotlight Card" },
];

export const DEFAULT_CAPTURED_MOMENTS: CapturedMomentItem[] = [
  {
    id: "captured_workshop",
    title: "Like-minded product intellects",
    subtitle: "HCD Pro workshop",
    description:
      "An energizing hands-on workshop exploring human-centered design frameworks, rapid ideation, and collaborative problem solving with fellow product thinkers.",
    location: "Dubai, UAE",
    date: "2026",
    imageUrl: workshopImg,
    layout: "split-framed",
    order: 0,
  },
  {
    id: "captured_speakers",
    title: "DDX Dubai | Speakers",
    subtitle: "Design summit conversations",
    description:
      "Backstage conversations and candid insights with product design leaders and speakers shaping enterprise UX and AI-first experiences.",
    location: "Dubai Design District",
    date: "2026",
    imageUrl: speakersImg,
    layout: "split-bleed",
    order: 1,
  },
  {
    id: "captured_ai_workflow",
    title: "AI workflow experiments",
    subtitle: "Learnings with Claude, Figma Make, Google Stitch & more",
    description:
      "Hands-on explorations testing how modern AI design tools accelerate prototyping, systems thinking, and design-to-engineering collaboration.",
    location: "Studio Lab",
    date: "2026",
    imageUrl: aiExperimentsImg,
    layout: "wide-feature",
    order: 2,
  },
  {
    id: "captured_vibecoding",
    title: "JFBI | Vibecoding",
    subtitle: "Rapid build sessions with designers & engineers",
    description:
      "Collaborative build jams turning sketches and interaction concepts into working prototypes in a single afternoon.",
    location: "Community Jam",
    date: "2026",
    imageUrl: vibecodingImg,
    layout: "wide-strip",
    order: 3,
  },
  {
    id: "captured_fof_dxb",
    title: "Friends of Figma | DXB",
    subtitle: "Design community meetup",
    description:
      "Connecting with fellow designers, swapping craft lessons, and celebrating the growing design community across Dubai.",
    location: "Dubai, UAE",
    date: "2026",
    imageUrl: figmaCommunityImg,
    layout: "wide-spotlight",
    order: 4,
  },
];

const STORAGE_KEY = "portfolio_captured_moments_v1";
const COLLECTION_NAME = "captured_moments";
const UPDATE_EVENT = "portfolio_captured_moments_update";

let listenerInitialized = false;

/** Ordered, de-duplicated list of a card's photos (falls back to the single cover photo). */
export function getMomentImages(item: Pick<CapturedMomentItem, "images" | "imageUrl">): string[] {
  const list = Array.isArray(item.images) ? item.images.filter((u) => typeof u === "string" && u) : [];
  const source = list.length > 0 ? list : item.imageUrl ? [item.imageUrl] : [];
  return Array.from(new Set(source));
}

/** Keeps `imageUrl` (cover) in step with the first photo of `images`. */
function withImages(images: string[]): Pick<CapturedMomentItem, "images" | "imageUrl"> {
  const clean = Array.from(new Set(images.filter(Boolean)));
  return { images: clean, imageUrl: clean[0] || "" };
}

function normalizeItems(raw: CapturedMomentItem[]): CapturedMomentItem[] {
  const defaultsById = new Map(DEFAULT_CAPTURED_MOMENTS.map((d) => [d.id, d]));
  return raw
    .map((item, idx) => {
      const def = defaultsById.get(item.id);
      const images = getMomentImages(item);
      return {
        ...item,
        ...withImages(images.length > 0 ? images : def?.imageUrl ? [def.imageUrl] : []),
        layout: item.layout || def?.layout || "split-framed",
        order: typeof item.order === "number" ? item.order : idx,
      };
    })
    .sort((a, b) => a.order - b.order);
}

function isCloudAsset(url?: string): boolean {
  return Boolean(url && url.includes("imagekit.com"));
}

function initStorage() {
  if (typeof window === "undefined") return;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_CAPTURED_MOMENTS));
  }
}

export const capturedMomentsService = {
  getItems(): CapturedMomentItem[] {
    initStorage();
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as CapturedMomentItem[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return normalizeItems(parsed);
        }
      }
    } catch {
      // Fall back to defaults
    }
    return [...DEFAULT_CAPTURED_MOMENTS];
  },

  async saveItems(items: CapturedMomentItem[]): Promise<boolean> {
    try {
      const sorted = items
        .map((item, idx) => ({ ...item, order: idx, updatedAt: item.updatedAt || new Date().toISOString() }))
        .sort((a, b) => a.order - b.order);

      localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
      window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: sorted }));

      if (isFirebaseConfigured && db) {
        try {
          for (const item of sorted) {
            await setDoc(
              doc(db, COLLECTION_NAME, item.id),
              {
                ...item,
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            );
          }
        } catch (err) {
          console.warn("Firestore captured_moments sync notice:", err);
        }
      }
      return true;
    } catch (err) {
      console.error("Failed to save captured moments:", err);
      return false;
    }
  },

  async updateItem(id: string, updates: Partial<CapturedMomentItem>): Promise<CapturedMomentItem[]> {
    const current = this.getItems();
    const updated = current.map((item) =>
      item.id === id
        ? {
            ...item,
            ...updates,
            updatedAt: new Date().toISOString(),
          }
        : item
    );
    await this.saveItems(updated);
    return updated;
  },

  async uploadPhotoFile(id: string, file: File): Promise<string> {
    const publicId = `${id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const uploadedUrl = await uploadImageToImageKit(file, "captured_moments", publicId);
    if (!uploadedUrl) {
      throw new Error("Failed to upload photo to cloud storage.");
    }
    return uploadedUrl;
  },

  getImages(id: string): string[] {
    const existing = this.getItems().find((i) => i.id === id);
    return existing ? getMomentImages(existing) : [];
  },

  /** Uploads a photo and adds it to the end of the card's carousel. */
  async addItemPhoto(id: string, file: File): Promise<string> {
    const uploadedUrl = await this.uploadPhotoFile(id, file);
    // Read the list after the upload so parallel/sequential uploads never overwrite each other.
    await this.updateItem(id, withImages([...this.getImages(id), uploadedUrl]));
    return uploadedUrl;
  },

  /** Uploads a photo and puts it in place of the photo at `index`. */
  async replaceItemPhoto(id: string, index: number, file: File): Promise<string> {
    const uploadedUrl = await this.uploadPhotoFile(id, file);
    const images = this.getImages(id);
    const prevUrl = images[index];
    if (index >= 0 && index < images.length) images[index] = uploadedUrl;
    else images.push(uploadedUrl);
    if (prevUrl && prevUrl !== uploadedUrl && isCloudAsset(prevUrl)) {
      deleteImageFromImageKit(prevUrl).catch(() => {});
    }
    await this.updateItem(id, withImages(images));
    return uploadedUrl;
  },

  async removeItemPhoto(id: string, index: number): Promise<CapturedMomentItem[]> {
    const images = this.getImages(id);
    const [removed] = images.splice(index, 1);
    if (removed && isCloudAsset(removed)) {
      deleteImageFromImageKit(removed).catch(() => {});
    }
    return this.updateItem(id, withImages(images));
  },

  /** Moves a photo to a new position (position 0 is the cover). */
  async moveItemPhoto(id: string, from: number, to: number): Promise<CapturedMomentItem[]> {
    const images = this.getImages(id);
    if (from < 0 || from >= images.length || to < 0 || to >= images.length || from === to) {
      return this.getItems();
    }
    const [moved] = images.splice(from, 1);
    images.splice(to, 0, moved);
    return this.updateItem(id, withImages(images));
  },

  async resetItemPhoto(id: string): Promise<CapturedMomentItem[]> {
    const def = DEFAULT_CAPTURED_MOMENTS.find((d) => d.id === id);
    this.getImages(id).forEach((url) => {
      if (isCloudAsset(url)) deleteImageFromImageKit(url).catch(() => {});
    });
    return this.updateItem(id, withImages(def?.imageUrl ? [def.imageUrl] : []));
  },

  async addItem(
    data: Omit<CapturedMomentItem, "id" | "order" | "updatedAt">
  ): Promise<CapturedMomentItem> {
    const current = this.getItems();
    const newItem: CapturedMomentItem = {
      ...data,
      id: `captured_${Date.now()}`,
      order: current.length,
      updatedAt: new Date().toISOString(),
    };
    await this.saveItems([...current, newItem]);
    return newItem;
  },

  async deleteItem(id: string): Promise<CapturedMomentItem[]> {
    const current = this.getItems();
    const target = current.find((i) => i.id === id);
    const remaining = current.filter((i) => i.id !== id).map((item, idx) => ({ ...item, order: idx }));

    if (target) {
      getMomentImages(target).forEach((url) => {
        if (isCloudAsset(url)) deleteImageFromImageKit(url).catch(() => {});
      });
    }

    if (isFirebaseConfigured && db) {
      try {
        await deleteDoc(doc(db, COLLECTION_NAME, id));
      } catch (err) {
        console.warn("Firestore delete captured_moments notice:", err);
      }
    }

    await this.saveItems(remaining);
    return remaining;
  },

  initListener(callback: (items: CapturedMomentItem[]) => void): () => void {
    initStorage();
    callback(this.getItems());

    const handleLocalUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<CapturedMomentItem[]>;
      if (Array.isArray(customEvent.detail)) {
        callback(normalizeItems(customEvent.detail));
      } else {
        callback(this.getItems());
      }
    };

    window.addEventListener(UPDATE_EVENT, handleLocalUpdate);
    window.addEventListener("storage", handleLocalUpdate);

    let unsubscribeFirestore: (() => void) | null = null;

    if (isFirebaseConfigured && db && !listenerInitialized) {
      listenerInitialized = true;
      try {
        const colRef = collection(db, COLLECTION_NAME);
        unsubscribeFirestore = onSnapshot(
          colRef,
          (snapshot) => {
            if (!snapshot.empty) {
              const cloudItems: CapturedMomentItem[] = [];
              snapshot.forEach((docSnap) => {
                cloudItems.push(docSnap.data() as CapturedMomentItem);
              });
              const normalized = normalizeItems(cloudItems);
              localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
              window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: normalized }));
            } else {
              getDocs(colRef)
                .then((snap) => {
                  if (snap.empty) {
                    DEFAULT_CAPTURED_MOMENTS.forEach((item) => {
                      setDoc(doc(db, COLLECTION_NAME, item.id), item).catch(() => {});
                    });
                  }
                })
                .catch(() => {});
            }
          },
          () => {}
        );
      } catch {
        // Fallback to local cache
      }
    }

    return () => {
      window.removeEventListener(UPDATE_EVENT, handleLocalUpdate);
      window.removeEventListener("storage", handleLocalUpdate);
      if (unsubscribeFirestore) {
        unsubscribeFirestore();
        listenerInitialized = false;
      }
    };
  },
};
