import { collection, getDocs, doc, getDoc } from "firebase/firestore";
import { db, isFirebaseConfigured } from "./firebase";
import { dataStore, STORAGE_KEYS, isPlaceholderBlog } from "./dataStore";
import { getHeroImagesSync, getHeroSlides, HERO_IMAGE_WIDTH } from "../services/heroImageService";
import { profilePictureService, DEFAULT_PROFILE_PICTURE } from "../services/profilePictureService";
import { DEFAULT_ALMA_MATERS } from "../services/almaMaterService";
import { DEFAULT_ABOUT_MORE_ITEMS } from "../services/bitMoreAboutMeService";
import { DEFAULT_ABOUT_PHOTOS } from "../services/aboutImagesService";
import { DEFAULT_MENTORSHIP_PHOTOS } from "../services/mentorshipPhotosService";
import { DEFAULT_CAPTURED_MOMENTS } from "../services/capturedMomentsService";
import { CASE_STUDIES } from "../data/caseStudies";
import { getMergedBlogPosts } from "../data/blogPosts";
import about3Dobjects from "../feeders/about_3d_feeders";
import { social_icon_feeder, hero_section, utils_icons } from "../feeders/feeder";
import {
  getOptimizedImageUrl,
  getOptimizedVideoUrl,
  getVideoPosterUrl,
} from "./imagekit";
import { isMediaVideo } from "./mediaUtils";
import { isPrototypeEntry } from "./prototypeEmbed";
import { getOrderedProjects, isProjectPublished } from "../services/projectService";
import { isPlaceholderNote } from "../services/fieldNotesService";

export type PreloadStage = "home" | "projects" | "articles" | "about";

// In-memory sets of URLs that have already been preloaded into browser cache / GPU memory
const preloadedUrls = new Set<string>();
const preloadedVideoUrls = new Set<string>();
const inFlightVideoPreloads = new Map<string, Promise<boolean>>();
const completedStages = new Set<PreloadStage>();

// Preload state flags
let isPreloadComplete = false;
let preloadPromise: Promise<void> | null = null;

export function isImageAssetPreloaded(url?: string): boolean {
  if (!url || typeof url !== "string") return false;
  return preloadedUrls.has(url.trim());
}

export function isVideoAssetPreloaded(url: string): boolean {
  if (!url || typeof url !== "string") return false;
  return preloadedVideoUrls.has(url.trim());
}

export function getCompletedPreloadStages(): Set<PreloadStage> {
  return new Set(completedStages);
}

function markStageComplete(stage: PreloadStage) {
  completedStages.add(stage);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("portfolio_preload_stage", {
        detail: { stage, completedStages: Array.from(completedStages) },
      })
    );
  }
}

/**
 * Preload a single video URL into the browser's media/HTTP cache using an offscreen <video preload="auto"> element.
 * Note: We do NOT set crossOrigin to avoid CORS cache partitioning so standard <video src={...}> elements
 * reuse the exact same buffered media stream immediately.
 */
export function preloadSingleVideo(url: string, timeoutMs = 12000): Promise<boolean> {
  if (!url || typeof url !== "string") {
    return Promise.resolve(false);
  }

  const cleanUrl = url.trim();
  if (!cleanUrl || cleanUrl.startsWith("data:") || typeof document === "undefined") {
    return Promise.resolve(false);
  }

  if (preloadedVideoUrls.has(cleanUrl)) {
    return Promise.resolve(true);
  }

  const existing = inFlightVideoPreloads.get(cleanUrl);
  if (existing) {
    return existing;
  }

  const promise = new Promise<boolean>((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";

    let settled = false;
    const finish = (success: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadeddata = null;
      video.oncanplay = null;
      video.onerror = null;
      if (success) {
        preloadedVideoUrls.add(cleanUrl);
      }
      inFlightVideoPreloads.delete(cleanUrl);
      resolve(success);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    video.onloadeddata = () => finish(true);
    video.oncanplay = () => finish(true);
    video.onerror = () => finish(false);

    video.src = cleanUrl;
    try {
      video.load();
    } catch {}

    if (video.readyState >= 2) {
      finish(true);
    }
  });

  inFlightVideoPreloads.set(cleanUrl, promise);
  return promise;
}

/**
 * Preload a single image URL into browser cache and GPU memory.
 * Note: We do NOT set crossOrigin="anonymous" to avoid CORS cache partitioning issues,
 * ensuring the cached resource is seamlessly reused by standard HTML <img> elements.
 */
export function preloadSingleImage(url: string, timeoutMs = 6000): Promise<boolean> {
  return new Promise((resolve) => {
    if (!url || typeof url !== "string") {
      resolve(false);
      return;
    }

    const cleanUrl = url.trim();
    if (!cleanUrl || cleanUrl.startsWith("data:")) {
      resolve(false);
      return;
    }

    // Never pass video URLs into new Image() — route to video preloader cleanly
    if (isMediaVideo(cleanUrl)) {
      preloadSingleVideo(getOptimizedVideoUrl(cleanUrl, 800), timeoutMs).then(resolve);
      return;
    }

    if (preloadedUrls.has(cleanUrl)) {
      resolve(true);
      return;
    }

    const img = new Image();

    let settled = false;
    const finish = (success: boolean) => {
      if (settled) return;
      settled = true;
      if (success) {
        preloadedUrls.add(cleanUrl);
      }
      resolve(success);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    img.onload = () => {
      clearTimeout(timer);
      if (typeof img.decode === "function") {
        img.decode().then(() => finish(true)).catch(() => finish(true));
      } else {
        finish(true);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      finish(false);
    };

    img.src = cleanUrl;

    if (img.complete && img.naturalWidth > 0) {
      clearTimeout(timer);
      finish(true);
    }
  });
}

/**
 * Deep recursive scanner to extract every image (and optionally video) URL from any data structure.
 */
export function extractAllImageUrlsFromObject(
  obj: any,
  targetSet: Set<string>,
  videoSet?: Set<string>
): void {
  if (!obj) return;

  if (typeof obj === "string") {
    const s = obj.trim();
    if (
      (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("/")) &&
      !s.startsWith("data:")
    ) {
      if (isMediaVideo(s)) {
        if (videoSet) videoSet.add(s);
        return;
      }
      if (
        s.includes("imagekit.com") ||
        s.includes("unsplash.com") ||
        s.includes("icons8.com") ||
        s.includes("firebasestorage.googleapis.com") ||
        /\.(webp|png|jpg|jpeg|svg|gif|avif)($|\?)/i.test(s)
      ) {
        targetSet.add(s);
      }
    }
    return;
  }

  if (Array.isArray(obj)) {
    for (const item of obj) {
      extractAllImageUrlsFromObject(item, targetSet, videoSet);
    }
    return;
  }

  if (typeof obj === "object") {
    for (const val of Object.values(obj)) {
      extractAllImageUrlsFromObject(val, targetSet, videoSet);
    }
  }
}

function addExactImageVariants(
  target: Set<string>,
  rawUrl: string | undefined | null,
  widths: number[],
  includeRaw = false
) {
  if (!rawUrl || typeof rawUrl !== "string") return;
  const clean = rawUrl.trim();
  if (!clean || clean.startsWith("data:") || isMediaVideo(clean)) return;

  if (includeRaw || !clean.includes("ik.imagekit.io")) {
    target.add(clean);
  }
  if (clean.includes("ik.imagekit.io")) {
    widths.forEach((w) => {
      try {
        const opt = getOptimizedImageUrl(clean, w);
        if (opt) target.add(opt);
      } catch {}
    });
  }
}

/**
 * Concurrently preloads a list of image URLs using a controlled worker pool.
 */
async function preloadImagesWithConcurrency(urls: string[], concurrency = 10): Promise<void> {
  let index = 0;
  const total = urls.length;
  if (total === 0) return;

  const workers = Array.from({ length: Math.min(concurrency, total) }, async () => {
    while (index < total) {
      const currentUrl = urls[index++];
      if (currentUrl) {
        await preloadSingleImage(currentUrl, 6000);
      }
    }
  });

  await Promise.all(workers);
}

/**
 * Concurrently preloads a list of video URLs using a controlled worker pool.
 */
async function preloadVideosWithConcurrency(urls: string[], concurrency = 3): Promise<void> {
  let index = 0;
  const total = urls.length;
  if (total === 0) return;

  const workers = Array.from({ length: Math.min(concurrency, total) }, async () => {
    while (index < total) {
      const currentUrl = urls[index++];
      if (currentUrl) {
        await preloadSingleVideo(currentUrl, 12000);
      }
    }
  });

  await Promise.all(workers);
}

/**
 * Immediately prioritizes and preloads thumbnail media (images, instant posters, and video streams)
 * in exact project listing display order so /projects opens with zero blank delay on project cards.
 */
export async function preloadProjectMediaAssets(projectsList: any[]): Promise<void> {
  if (!Array.isArray(projectsList) || projectsList.length === 0) return;

  const ordered = getOrderedProjects(projectsList).filter(isProjectPublished);
  const priorityImages = new Set<string>();
  const priorityVideos = new Set<string>();

  ordered.forEach((proj) => {
    const thumbs = Array.isArray(proj.thumbnail)
      ? proj.thumbnail
      : proj.thumbnail
      ? [proj.thumbnail]
      : [];

    thumbs.forEach((rawThumb: string) => {
      if (!rawThumb || typeof rawThumb !== "string") return;
      if (isMediaVideo(rawThumb)) {
        const poster800 = getVideoPosterUrl(rawThumb, 800);
        const poster1000 = getVideoPosterUrl(rawThumb, 1000);
        if (poster800) priorityImages.add(poster800);
        if (poster1000) priorityImages.add(poster1000);

        const opt800 = getOptimizedVideoUrl(rawThumb, 800);
        const opt1000 = getOptimizedVideoUrl(rawThumb, 1000);
        if (opt800) priorityVideos.add(opt800);
        if (opt1000) priorityVideos.add(opt1000);
      } else {
        addExactImageVariants(priorityImages, rawThumb, [800, 1000, 600, 400, 240], false);
      }
    });
  });

  await Promise.all([
    preloadImagesWithConcurrency(Array.from(priorityImages), 10),
    preloadVideosWithConcurrency(Array.from(priorityVideos), 3),
  ]);
}

/**
 * STAGE 1: Load Home Page data from Firestore + decode all Home media (hero, featured works,
 * captured moments, blog preview cards, outside work, testimonials, profile picture).
 */
async function preloadStage1Home(): Promise<void> {
  const homeImages = new Set<string>();
  const homeVideos = new Set<string>();

  // 1a. Pull live Home Firestore collections in parallel
  if (isFirebaseConfigured && db) {
    const homeTasks: Promise<any>[] = [
      // Hero images
      getDoc(doc(db, "hero section image", "main_hero"))
        .then((docSnap) => {
          if (docSnap.exists()) {
            const data = { id: docSnap.id, ...docSnap.data() };
            try {
              localStorage.setItem("portfolio_hero_section_images", JSON.stringify(data));
              window.dispatchEvent(new Event("portfolio_data_update"));
            } catch {}
          }
        })
        .catch(() => {}),

      // Profile picture
      getDoc(doc(db, "profile_pictures", "active_profile"))
        .then((docSnap) => {
          if (docSnap.exists()) {
            const data = { id: docSnap.id, ...docSnap.data() };
            try {
              localStorage.setItem("portfolio_profile_picture_data", JSON.stringify(data));
              window.dispatchEvent(new Event("portfolio_profile_picture_updated"));
              window.dispatchEvent(new Event("portfolio_data_update"));
            } catch {}
          }
        })
        .catch(() => {}),

      // Projects (used by Home Featured Works + Stage 2 Projects & Project Details)
      getDocs(collection(db, "projects"))
        .then((snapshot) => {
          const items: any[] = [];
          snapshot.forEach((docSnap) => {
            items.push({ id: docSnap.id, ...docSnap.data() });
          });
          try {
            localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(items));
            localStorage.setItem(STORAGE_KEYS.RAW_PROJECTS, JSON.stringify(items));
            window.dispatchEvent(new Event("portfolio_data_update"));
          } catch {}
        })
        .catch(() => {}),

      // Captured Along the Way moments
      getDocs(collection(db, "captured_moments"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            try {
              localStorage.setItem("portfolio_captured_moments_v1", JSON.stringify(items));
              window.dispatchEvent(
                new CustomEvent("portfolio_captured_moments_update", { detail: items })
              );
            } catch {}
          }
        })
        .catch(() => {}),

      // Testimonials
      getDocs(collection(db, "testimonials"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
              try {
                localStorage.setItem(STORAGE_KEYS.TESTIMONIALS, JSON.stringify(items));
                localStorage.setItem(STORAGE_KEYS.RAW_TESTIMONIALS, JSON.stringify(items));
                window.dispatchEvent(new Event("portfolio_testimonials_updated"));
                window.dispatchEvent(new Event("portfolio_data_update"));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // Outside Work settings
      getDoc(doc(db, "settings", "outside_work"))
        .then((docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            try {
              localStorage.setItem(STORAGE_KEYS.OUTSIDE_WORK, JSON.stringify(data));
              window.dispatchEvent(new Event("portfolio_data_update"));
            } catch {}
          }
        })
        .catch(() => {}),

      // Blogs (used by Home Insights preview + Stage 3 Articles & Article Details)
      getDocs(collection(db, "blogs"))
        .then((snapshot) => {
          const items: any[] = [];
          snapshot.forEach((docSnap) => {
            const data = { id: docSnap.id, ...docSnap.data() };
            if (!isPlaceholderBlog(data)) {
              items.push(data);
            }
          });
          try {
            localStorage.setItem(STORAGE_KEYS.BLOGS, JSON.stringify(items));
            localStorage.setItem(STORAGE_KEYS.RAW_BLOGS, JSON.stringify(items));
            window.dispatchEvent(new Event("portfolio_data_update"));
          } catch {}
        })
        .catch(() => {}),
    ];

    await Promise.allSettled(homeTasks);
  }

  // 1b. Collect exact Home image & video URLs
  try {
    [
      "/01_herosection.webp",
      "/02_herosection.webp",
      "/fitznow_thumbnail.webp",
      "/crux_thumbnail.webp",
      "/profile_light.jpg",
      "/assets/title-logo/LOGO004.png",
    ].forEach((u) => homeImages.add(u));

    extractAllImageUrlsFromObject(social_icon_feeder, homeImages);
    extractAllImageUrlsFromObject(utils_icons, homeImages);
    // First image of the hero carousel (the rest load as they come up)
    const heroUrl = getHeroSlides(getHeroImagesSync())[0]?.url || hero_section.img_one;
    addExactImageVariants(homeImages, heroUrl, [HERO_IMAGE_WIDTH]);

    const profilePic = profilePictureService.getProfilePicture() || DEFAULT_PROFILE_PICTURE;
    addExactImageVariants(homeImages, profilePic?.imageUrl, [120, 400], true);

    // Home featured projects thumbnails (w-1000 & w-800)
    const projects = getOrderedProjects(dataStore.getProjects()).filter(isProjectPublished);
    const featured = projects.filter((p: any) => p.featured || p.isFeatured);
    const homeProjects = (featured.length > 0 ? featured : projects).slice(0, 6);
    homeProjects.forEach((proj: any) => {
      const thumbs = Array.isArray(proj.thumbnail)
        ? proj.thumbnail
        : proj.thumbnail
        ? [proj.thumbnail]
        : [];
      thumbs.forEach((thumb: string) => {
        if (!thumb || typeof thumb !== "string") return;
        if (isMediaVideo(thumb)) {
          const p1000 = getVideoPosterUrl(thumb, 1000);
          const p800 = getVideoPosterUrl(thumb, 800);
          if (p1000) homeImages.add(p1000);
          if (p800) homeImages.add(p800);
          const v1000 = getOptimizedVideoUrl(thumb, 1000);
          const v800 = getOptimizedVideoUrl(thumb, 800);
          if (v1000) homeVideos.add(v1000);
          if (v800) homeVideos.add(v800);
        } else {
          addExactImageVariants(homeImages, thumb, [1000, 800, 400], false);
        }
      });
    });

    // Captured Along the Way (uses raw uncompressed preserveQuality URLs)
    let capturedItems: any[] = DEFAULT_CAPTURED_MOMENTS;
    try {
      const rawCaptured = localStorage.getItem("portfolio_captured_moments_v1");
      if (rawCaptured) {
        const parsed = JSON.parse(rawCaptured);
        if (Array.isArray(parsed) && parsed.length > 0) capturedItems = parsed;
      }
    } catch {}
    capturedItems.forEach((item) => {
      if (item?.imageUrl && typeof item.imageUrl === "string") {
        homeImages.add(item.imageUrl);
      }
    });

    // Home Blog Preview (first 3 posts: w-800 & w-300 ambient blur)
    const mergedBlogs = getMergedBlogPosts(dataStore.getBlogs());
    mergedBlogs.slice(0, 4).forEach((post) => {
      addExactImageVariants(homeImages, post.coverPhoto, [800, 300], false);
    });

    // Outside Work (w-400) & Testimonials avatars
    const outsideWork = dataStore.getOutsideWorkSettings();
    const rawOutside = new Set<string>();
    extractAllImageUrlsFromObject(outsideWork, rawOutside);
    rawOutside.forEach((u) => addExactImageVariants(homeImages, u, [400], true));

    extractAllImageUrlsFromObject(dataStore.getTestimonials(), homeImages);
  } catch (e) {
    console.warn("[Preloader] Stage 1 Home asset gathering notice:", e);
  }

  await Promise.all([
    preloadImagesWithConcurrency(Array.from(homeImages), 10),
    preloadVideosWithConcurrency(Array.from(homeVideos), 2),
  ]);

  markStageComplete("home");
}

/**
 * STAGE 2: Load Projects listing page + ALL Project Detail case study slices & videos.
 */
async function preloadStage2ProjectsAndDetails(): Promise<void> {
  const projectImages = new Set<string>();
  const projectVideos = new Set<string>();

  // 2a. Pull project designing collection if configured
  if (isFirebaseConfigured && db) {
    await getDocs(collection(db, "project designing"))
      .then((snapshot) => {
        if (!snapshot.empty) {
          const items: any[] = [];
          snapshot.forEach((docSnap) => {
            items.push({ id: docSnap.id, ...docSnap.data() });
          });
          if (items.length > 0) {
            try {
              localStorage.setItem("portfolio_project_designing", JSON.stringify(items));
            } catch {}
          }
        }
      })
      .catch(() => {});
  }

  // 2b. Preload all project listing thumbnails (w-800, w-600, w-400, w-240 + video streams)
  const allProjects = getOrderedProjects(dataStore.getProjects());
  await preloadProjectMediaAssets(allProjects);

  // 2c. Extract & preload ALL Project Detail case study slices (both dynamic Firestore projects & static CASE_STUDIES)
  const addDetailMedia = (rawUrl: string) => {
    if (!rawUrl || typeof rawUrl !== "string") return;
    const clean = rawUrl.trim();
    if (!clean || clean.startsWith("data:") || isPrototypeEntry(clean)) return;

    if (isMediaVideo(clean)) {
      const poster1200 = getVideoPosterUrl(clean, 1200);
      if (poster1200) projectImages.add(poster1200);
      const v1600 = getOptimizedVideoUrl(clean, 1600);
      if (v1600) projectVideos.add(v1600);
      projectVideos.add(clean);
    } else {
      // Published ProjectDetail slices render raw imgUrl; Coming Soon previews render w-1800
      addExactImageVariants(projectImages, clean, [1800], true);
    }
  };

  allProjects.forEach((proj: any) => {
    const mediaBuckets = [
      proj.images,
      proj.projectImages,
      proj.contentImages,
      proj.gallery,
      proj.heroSectionImg,
      proj.caseStudyImages,
    ];
    mediaBuckets.forEach((bucket) => {
      if (Array.isArray(bucket)) {
        bucket.forEach((entry) => {
          if (typeof entry === "string") addDetailMedia(entry);
          else if (entry?.url) addDetailMedia(entry.url);
          else if (entry?.src) addDetailMedia(entry.src);
        });
      } else if (typeof bucket === "string") {
        addDetailMedia(bucket);
      }
    });
  });

  // Also preload static CASE_STUDIES images/videos
  const staticUrls = new Set<string>();
  const staticVideos = new Set<string>();
  extractAllImageUrlsFromObject(CASE_STUDIES, staticUrls, staticVideos);
  staticUrls.forEach((u) => addDetailMedia(u));
  staticVideos.forEach((v) => addDetailMedia(v));

  await Promise.all([
    preloadImagesWithConcurrency(Array.from(projectImages), 10),
    preloadVideosWithConcurrency(Array.from(projectVideos), 2),
  ]);

  markStageComplete("projects");
}

/**
 * STAGE 3: Load Articles (Blog) listing page + ALL Article Detail pages + My Notes (Field Notes).
 */
async function preloadStage3ArticlesAndDetails(): Promise<void> {
  const articleImages = new Set<string>();

  // 3a. Pull Field Notes ("My Notes" tab) from Firestore
  if (isFirebaseConfigured && db) {
    await getDocs(collection(db, "field_notes"))
      .then((snapshot) => {
        if (!snapshot.empty) {
          const items: any[] = [];
          snapshot.forEach((docSnap) => {
            const data = { id: docSnap.id, ...docSnap.data() };
            if (!isPlaceholderNote(data)) {
              items.push(data);
            }
          });
          items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          if (items.length > 0) {
            try {
              localStorage.setItem("portfolio_field_notes", JSON.stringify(items));
              window.dispatchEvent(new Event("portfolio_field_notes_updated"));
              window.dispatchEvent(new Event("portfolio_data_update"));
            } catch {}
          }
        }
      })
      .catch(() => {});
  }

  // 3b. Preload EVERY article cover photo (exact raw URL used by BlogCard & BlogDetail), author avatar & embedded media
  try {
    const allPosts = getMergedBlogPosts(dataStore.getBlogs());
    allPosts.forEach((post) => {
      if (post.coverPhoto) {
        articleImages.add(post.coverPhoto);
        addExactImageVariants(articleImages, post.coverPhoto, [800, 300], true);
      }
      if (post.author?.avatar) {
        articleImages.add(post.author.avatar);
      }
      // Extract any inline markdown/image URLs from article object
      extractAllImageUrlsFromObject(post, articleImages);
    });

    // Also preload all Field Notes images for instant "My Notes" switching
    const storedNotes = localStorage.getItem("portfolio_field_notes");
    if (storedNotes) {
      extractAllImageUrlsFromObject(JSON.parse(storedNotes), articleImages);
    }
  } catch (e) {
    console.warn("[Preloader] Stage 3 Articles asset gathering notice:", e);
  }

  await preloadImagesWithConcurrency(Array.from(articleImages), 10);

  markStageComplete("articles");
}

/**
 * STAGE 4: Load About Page (backgrounds, polaroid stack, mentorship, alma maters,
 * bit more about me, community board, interests, session booking) & decode exact About widths.
 */
async function preloadStage4About(): Promise<void> {
  const aboutImages = new Set<string>();

  if (isFirebaseConfigured && db) {
    const aboutTasks: Promise<any>[] = [
      // Exploration Insights / About Background
      getDocs(collection(db, "exploration_insights"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              const data: any = { id: docSnap.id, ...docSnap.data() };
              if (
                docSnap.id !== "bg-kanchendzonga-1" &&
                docSnap.id !== "bg-dolomites-2" &&
                !data.imageUrl?.includes("images.unsplash.com")
              ) {
                items.push(data);
              }
            });
            if (items.length > 0) {
              try {
                const cfg = {
                  items,
                  activeId: items[0]?.id || "",
                  blurAmount: 28,
                };
                localStorage.setItem(
                  "portfolio_about_background_multi_config",
                  JSON.stringify(cfg)
                );
                window.dispatchEvent(new Event("portfolio_about_background_update"));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // About More Photos (Polaroid stack)
      getDocs(collection(db, "settings", "more_photos", "items"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
              try {
                localStorage.setItem("portfolio_about_more_photos", JSON.stringify(items));
                window.dispatchEvent(new Event("portfolio_about_images_update"));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // Mentorship Photos
      getDocs(collection(db, "mentorship_photos"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
              try {
                localStorage.setItem("portfolio_mentorship_photos_data", JSON.stringify(items));
                window.dispatchEvent(new Event("portfolio_mentorship_photos_updated"));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // About More Items ("Bit more about me")
      getDocs(collection(db, "about_more_items"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
              try {
                localStorage.setItem("portfolio_about_more_items_v8", JSON.stringify(items));
                window.dispatchEvent(new Event("portfolio_about_more_items_updated"));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // Alma Maters
      getDocs(collection(db, "alma_maters"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
              try {
                localStorage.setItem("portfolio_alma_maters_data", JSON.stringify(items));
                window.dispatchEvent(new Event("portfolio_alma_maters_updated"));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // Community Board
      getDocs(collection(db, "community_board"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            const items: any[] = [];
            snapshot.forEach((docSnap) => {
              items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
              try {
                localStorage.setItem("portfolio_community_board_data", JSON.stringify(items));
              } catch {}
            }
          }
        })
        .catch(() => {}),

      // Interests
      getDocs(collection(db, "interests"))
        .then((snapshot) => {
          if (!snapshot.empty) {
            snapshot.forEach((docSnap) => {
              const raw = new Set<string>();
              extractAllImageUrlsFromObject(docSnap.data(), raw);
              raw.forEach((u) => addExactImageVariants(aboutImages, u, [400], false));
            });
          }
        })
        .catch(() => {}),

      // Session Booking Config
      getDoc(doc(db, "settings", "session_booking"))
        .then((docSnap) => {
          if (docSnap.exists()) {
            try {
              localStorage.setItem(
                "portfolio_session_booking_config",
                JSON.stringify(docSnap.data())
              );
              window.dispatchEvent(new Event("portfolio_session_config_updated"));
            } catch {}
          }
        })
        .catch(() => {}),
    ];

    await Promise.allSettled(aboutTasks);
  }

  // 4b. Collect EXACT About image widths rendered across About sections
  try {
    // Background scene (w-1920)
    const rawBg = localStorage.getItem("portfolio_about_background_multi_config");
    if (rawBg) {
      const cfg = JSON.parse(rawBg);
      const active = cfg?.items?.find((it: any) => it.id === cfg.activeId || it.isActive) || cfg?.items?.[0];
      if (active?.imageUrl) {
        addExactImageVariants(aboutImages, active.imageUrl, [1920], false);
      }
    }

    // Polaroid stack (w-600 & w-450)
    const rawPolaroid = localStorage.getItem("portfolio_about_more_photos");
    const polaroids = rawPolaroid ? JSON.parse(rawPolaroid) : DEFAULT_ABOUT_PHOTOS;
    if (Array.isArray(polaroids)) {
      polaroids.forEach((item: any) => {
        addExactImageVariants(aboutImages, item?.imageUrl, [600, 450], false);
      });
    }

    // Mentorship photos (w-800)
    const rawMentorship = localStorage.getItem("portfolio_mentorship_photos_data");
    const mentorship = rawMentorship ? JSON.parse(rawMentorship) : DEFAULT_MENTORSHIP_PHOTOS;
    if (Array.isArray(mentorship)) {
      mentorship.forEach((item: any) => {
        addExactImageVariants(aboutImages, item?.imageUrl, [800], false);
      });
    }

    // Bit More About Me (w-1400)
    const rawMore = localStorage.getItem("portfolio_about_more_items_v8");
    const moreItems = rawMore ? JSON.parse(rawMore) : DEFAULT_ABOUT_MORE_ITEMS;
    if (Array.isArray(moreItems)) {
      moreItems.forEach((item: any) => {
        addExactImageVariants(aboutImages, item?.imageUrl, [1400], false);
        if (Array.isArray(item?.images)) {
          item.images.forEach((u: string) => addExactImageVariants(aboutImages, u, [1400], false));
        }
      });
    }

    // Alma Maters (w-1600 photo, w-200 logo)
    const rawAlma = localStorage.getItem("portfolio_alma_maters_data");
    const almaItems = rawAlma ? JSON.parse(rawAlma) : DEFAULT_ALMA_MATERS;
    if (Array.isArray(almaItems)) {
      almaItems.forEach((item: any) => {
        addExactImageVariants(aboutImages, item?.imageUrl, [1600], false);
        addExactImageVariants(aboutImages, item?.logoUrl, [200], false);
      });
    }

    // Work Behind Thinking (w-700) & 3D objects
    const raw3D = new Set<string>();
    extractAllImageUrlsFromObject(about3Dobjects, raw3D);
    raw3D.forEach((u) => addExactImageVariants(aboutImages, u, [700, 400], true));
  } catch (e) {
    console.warn("[Preloader] Stage 4 About asset gathering notice:", e);
  }

  await preloadImagesWithConcurrency(Array.from(aboutImages), 10);

  markStageComplete("about");
}

/**
 * Compatibility helper retained for any caller expecting URL list extraction.
 */
export async function pullFirebaseCollectionsAndImages(): Promise<string[]> {
  await startGlobalDataAndAssetPreload();
  return Array.from(preloadedUrls);
}

/**
 * Master sequential 4-stage data & media preloader.
 * Runs automatically on initial app boot (even while the splash screen is showing):
 *   1. Home page data + media
 *   2. Projects listing + all Project Detail case study slices & videos
 *   3. Articles (Blog) + all Article Detail pages + My Notes (Field Notes)
 *   4. About page + all About media & sections
 *
 * After these 4 stages finish, all Firestore data and rendered media are stored in memory
 * and browser cache so navigating between any pages happens with zero additional loading.
 */
export async function startGlobalDataAndAssetPreload(): Promise<void> {
  if (preloadPromise) {
    return preloadPromise;
  }

  preloadPromise = (async () => {
    try {
      // Stage 1: Home Page first
      await preloadStage1Home();

      // Stage 2: Projects Page + All Project Detail Case Studies
      await preloadStage2ProjectsAndDetails();

      // Stage 3: Articles Page + All Article Detail Pages + My Notes
      await preloadStage3ArticlesAndDetails();

      // Stage 4: About Page
      await preloadStage4About();

      isPreloadComplete = true;
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("portfolio_all_assets_cached", {
            detail: {
              totalImages: preloadedUrls.size,
              totalVideos: preloadedVideoUrls.size,
            },
          })
        );
      }
    } catch (err) {
      console.warn("[Preloader] Sequential preload finished with warning:", err);
    }
  })();

  return preloadPromise;
}

/**
 * Backward compatibility alias for existing callers.
 */
export async function preloadAllDatabaseAssets(): Promise<void> {
  return startGlobalDataAndAssetPreload();
}

/**
 * Check whether all 4 sequential preload stages have completed.
 */
export function isAllDataAndAssetsCached(): boolean {
  return isPreloadComplete;
}
