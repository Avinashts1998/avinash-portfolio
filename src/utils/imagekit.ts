/**
 * ImageKit Media Utility
 * Handles all media uploads, deletions, URL optimization, video thumbnails,
 * and media library listing exclusively through ImageKit.
 */

import { adminFetch } from "./auth";

export const MAX_IMAGEKIT_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const DIRECT_UPLOAD_THRESHOLD_BYTES = 32 * 1024 * 1024; // 32 MB -> signed direct upload

export interface ImageKitConfig {
  configured: boolean;
  urlEndpoint: string;
  publicKey: string;
}

export interface ImageKitFileItem {
  fileId: string;
  name: string;
  filePath: string;
  url: string;
  fileType: string;
  size: number;
  mime?: string;
  updatedAt?: string;
}

export interface ImageKitUploadResult {
  url: string;
  fileId: string;
  filePath: string;
  name: string;
  size: number;
  fileType: string;
  thumbnailUrl?: string;
}

export interface ImageKitResumeUploadResult {
  url: string;
  publicId: string;
  bytes: number;
  originalFilename: string;
  format: string;
}

const envEndpoint = (
  (import.meta as any)?.env?.VITE_IMAGEKIT_URL_ENDPOINT || ""
)
  .trim()
  .replace(/\/+$/, "");

let cachedConfig: ImageKitConfig | null = envEndpoint
  ? {
      configured: true,
      urlEndpoint: envEndpoint,
      publicKey: ((import.meta as any)?.env?.VITE_IMAGEKIT_PUBLIC_KEY || "").trim(),
    }
  : null;

let configPromise: Promise<ImageKitConfig> | null = null;

/**
 * Fetches live ImageKit configuration status from the server (never exposes private key).
 */
export async function fetchImageKitConfig(forceRefresh = false): Promise<ImageKitConfig> {
  if (!forceRefresh && cachedConfig && configPromise) {
    return configPromise;
  }

  configPromise = (async () => {
    try {
      const res = await fetch("/api/imagekit/config", {
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        const data = await res.json();
        cachedConfig = {
          configured: Boolean(data?.configured),
          urlEndpoint: String(data?.urlEndpoint || envEndpoint || "").replace(/\/+$/, ""),
          publicKey: String(data?.publicKey || ""),
        };
        return cachedConfig;
      }
    } catch {
      // fall through to fallback
    }

    return (
      cachedConfig || {
        configured: false,
        urlEndpoint: envEndpoint,
        publicKey: "",
      }
    );
  })();

  return configPromise;
}

// Non-blocking config warm-up in browser environments
if (typeof window !== "undefined") {
  void fetchImageKitConfig();
}

export function getCachedImageKitEndpoint(): string {
  return cachedConfig?.urlEndpoint || envEndpoint || "";
}

export function isImageKitUrl(url: string): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (trimmed.includes("ik.imagekit.io") || trimmed.includes(".imagekit.io/")) {
    return true;
  }
  const ep = getCachedImageKitEndpoint();
  return Boolean(ep && trimmed.startsWith(ep));
}

function appendImageKitTransform(url: string, transform: string): string {
  const [base, existingQuery] = url.split("?");
  if (!existingQuery) {
    return `${base}?tr=${transform}`;
  }
  const params = new URLSearchParams(existingQuery);
  if (params.has("tr")) {
    return url;
  }
  params.set("tr", transform);
  return `${base}?${params.toString()}`;
}

/**
 * Optimizes an ImageKit image URL with width, auto quality, and auto format (?tr=w-...,q-auto,f-auto).
 * Leaves videos, audio, PDFs, SVGs, and external non-ImageKit URLs untouched.
 */
export function getOptimizedImageKitUrl(url: string, width: number): string {
  if (!url || typeof url !== "string") return "";
  const cleanUrl = url.trim();
  if (!isImageKitUrl(cleanUrl)) return cleanUrl;

  if (/\.(mp4|webm|mov|m4v|ogg|mp3|wav|m4a|aac|flac|pdf|svg)(\?.*)?$/i.test(cleanUrl)) {
    return cleanUrl;
  }

  if (/([?&]tr=|\/tr:)/i.test(cleanUrl)) {
    return cleanUrl;
  }

  const safeWidth = Math.max(64, Math.min(3840, Math.round(width || 800)));
  return appendImageKitTransform(cleanUrl, `w-${safeWidth},q-auto,f-auto`);
}

export const getOptimizedImageUrl = getOptimizedImageKitUrl;

/**
 * Optimizes an ImageKit video URL with width constraint and automatic quality.
 */
export function getOptimizedImageKitVideoUrl(url: string, width: number = 800): string {
  if (!url || typeof url !== "string") return "";
  const cleanUrl = url.trim();
  if (!isImageKitUrl(cleanUrl)) return cleanUrl;

  if (/([?&]tr=|\/tr:)/i.test(cleanUrl)) {
    return cleanUrl;
  }

  const safeWidth = Math.max(240, Math.min(2560, Math.round(width || 800)));
  return appendImageKitTransform(cleanUrl, `w-${safeWidth},q-auto`);
}

export const getOptimizedVideoUrl = getOptimizedImageKitVideoUrl;

/**
 * Generates an instant first-frame thumbnail poster URL for an ImageKit video.
 * Served at `<video-url>/ik-thumbnail.jpg?tr=w-<width>,so-0`.
 */
export function getImageKitVideoPosterUrl(url: string, width: number = 800): string {
  if (!url || typeof url !== "string") return "";
  const cleanUrl = url.trim();
  if (!isImageKitUrl(cleanUrl)) return "";

  const isVideo = /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(cleanUrl);
  if (!isVideo) return "";

  const baseWithoutQuery = cleanUrl.split("?")[0].replace(/\/ik-thumbnail\.jpg$/i, "");
  const safeWidth = Math.max(160, Math.min(1920, Math.round(width || 800)));
  return `${baseWithoutQuery}/ik-thumbnail.jpg?tr=w-${safeWidth},so-0`;
}

export const getVideoPosterUrl = getImageKitVideoPosterUrl;

/**
 * Builds an optimized ImageKit URL from either a full URL or a relative ImageKit path.
 */
export function buildImageKitUrl(pathOrUrl: string, width: number): string {
  if (!pathOrUrl || typeof pathOrUrl !== "string") return "";
  const trimmed = pathOrUrl.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return getOptimizedImageKitUrl(trimmed, width);
  }

  const endpoint = getCachedImageKitEndpoint();
  if (!endpoint) return trimmed;

  const cleanPath = trimmed.replace(/^\/+/, "");
  return getOptimizedImageKitUrl(`${endpoint}/${cleanPath}`, width);
}

function loadImageElement(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses an image File or Blob if its size exceeds maxSizeBytes (defaults to 10 MB).
 * Leaves videos, audio, PDFs, and smaller images untouched.
 */
export async function compressImageIfExceedsLimit(
  file: File | Blob,
  maxSizeBytes: number = MAX_IMAGEKIT_IMAGE_SIZE_BYTES
): Promise<File | Blob> {
  if (!file || file.size <= maxSizeBytes) {
    return file;
  }

  const isImage =
    file.type?.startsWith("image/") ||
    (file instanceof File && /\.(jpe?g|png|webp|avif|bmp|tiff)$/i.test(file.name));

  if (!isImage || typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }

  try {
    let width = 0;
    let height = 0;
    let imageSource: CanvasImageSource;

    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file);
        width = bitmap.width;
        height = bitmap.height;
        imageSource = bitmap;
      } catch {
        const imgEl = await loadImageElement(file);
        width = imgEl.naturalWidth || imgEl.width;
        height = imgEl.naturalHeight || imgEl.height;
        imageSource = imgEl;
      }
    } else {
      const imgEl = await loadImageElement(file);
      width = imgEl.naturalWidth || imgEl.width;
      height = imgEl.naturalHeight || imgEl.height;
      imageSource = imgEl;
    }

    if (!width || !height) return file;

    let targetMime = "image/webp";
    if (file.type === "image/jpeg" || (file instanceof File && /\.(jpe?g)$/i.test(file.name))) {
      targetMime = "image/jpeg";
    }

    let currentWidth = width;
    let currentHeight = height;
    const maxInitialDimension = 4600;
    if (currentWidth > maxInitialDimension || currentHeight > maxInitialDimension) {
      const scale = Math.min(maxInitialDimension / currentWidth, maxInitialDimension / currentHeight);
      currentWidth = Math.round(currentWidth * scale);
      currentHeight = Math.round(currentHeight * scale);
    }

    let quality = 0.92;
    let bestBlob: Blob | null = null;
    let attempts = 0;

    while (attempts < 6) {
      attempts++;
      const canvas = document.createElement("canvas");
      canvas.width = currentWidth;
      canvas.height = currentHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) break;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(imageSource, 0, 0, currentWidth, currentHeight);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), targetMime, quality);
      });

      if (!blob) break;
      bestBlob = blob;

      if (blob.size <= maxSizeBytes) break;

      if (quality > 0.78) {
        quality = Math.max(0.72, quality - 0.12);
      } else {
        currentWidth = Math.round(currentWidth * 0.82);
        currentHeight = Math.round(currentHeight * 0.82);
        quality = 0.84;
      }
    }

    if (imageSource && "close" in imageSource && typeof (imageSource as any).close === "function") {
      (imageSource as any).close();
    }

    if (bestBlob) {
      if (file instanceof File) {
        const ext = targetMime === "image/webp" ? ".webp" : ".jpg";
        const newFilename = file.name.replace(/\.[a-zA-Z0-9]+$/, "") + ext;
        return new File([bestBlob], newFilename, {
          type: targetMime,
          lastModified: Date.now(),
        });
      }
      return bestBlob;
    }

    return file;
  } catch {
    return file;
  }
}

function readBlobAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file contents for upload."));
    reader.readAsDataURL(file);
  });
}

function inferFileName(file: File | Blob, customFileName?: string): string {
  const mime = file.type || "";
  const mimeExt = mime.includes("/") ? mime.split("/")[1].split(";")[0].replace("jpeg", "jpg") : "bin";

  if (customFileName && customFileName.trim()) {
    const base = customFileName.split("/").pop()?.trim() || `asset_${Date.now()}`;
    if (/\.[a-zA-Z0-9]{2,5}$/.test(base)) {
      return base;
    }
    if (file instanceof File) {
      const origExtMatch = file.name.match(/\.([a-zA-Z0-9]{2,5})$/);
      if (origExtMatch) return `${base}.${origExtMatch[1]}`;
    }
    return `${base}.${mimeExt}`;
  }

  if (file instanceof File && file.name) {
    return file.name;
  }

  return `asset_${Date.now()}.${mimeExt}`;
}

/**
 * Uploads any media file (image, video, audio, PDF) to ImageKit.
 * Prefers signed direct browser upload via `/api/imagekit/auth` -> `upload.imagekit.io`
 * (bypasses serverless body size limits like Vercel's 4.5 MB cap and keeps IMAGEKIT_PRIVATE_KEY server-only),
 * with automatic fallback to the server-side `/api/imagekit/upload` route.
 */
export async function uploadMediaToImageKitDetailed(
  file: File | Blob,
  folder: string = "portfolio",
  customFileName?: string,
  options?: { useUniqueFileName?: boolean; tags?: string[] }
): Promise<ImageKitUploadResult> {
  const processedFile = await compressImageIfExceedsLimit(file, MAX_IMAGEKIT_IMAGE_SIZE_BYTES);
  const resolvedFileName = inferFileName(processedFile, customFileName);
  const cleanFolder = folder.replace(/^\/+/, "") || "portfolio";

  // 1. Primary path: Signed direct upload (fast, secure, no 4.5 MB serverless payload limit)
  try {
    const authRes = await adminFetch("/api/imagekit/auth", {
      headers: { Accept: "application/json" },
    });
    const authContentType = authRes.headers.get("content-type") || "";
    const isJsonAuth = authContentType.includes("application/json");

    if (authRes.status === 503 && isJsonAuth) {
      const errData = await authRes.json().catch(() => ({}));
      throw new Error(
        errData?.message ||
          "ImageKit credentials are missing on the server. Add IMAGEKIT_URL_ENDPOINT, IMAGEKIT_PUBLIC_KEY, and IMAGEKIT_PRIVATE_KEY in Environment Variables."
      );
    }

    if (authRes.ok && isJsonAuth) {
      const auth = await authRes.json().catch(() => null);
      if (auth?.signature && auth?.token && auth?.expire && auth?.publicKey) {
        const formData = new FormData();
        formData.append("file", processedFile, resolvedFileName);
        formData.append("fileName", resolvedFileName);
        formData.append("publicKey", auth.publicKey);
        formData.append("signature", auth.signature);
        formData.append("expire", String(auth.expire));
        formData.append("token", auth.token);
        formData.append("folder", `/${cleanFolder}`);
        formData.append("useUniqueFileName", options?.useUniqueFileName === false ? "false" : "true");
        if (options?.tags?.length) {
          formData.append("tags", options.tags.join(","));
        }

        const directRes = await fetch("https://upload.imagekit.io/api/v1/files/upload", {
          method: "POST",
          body: formData,
        });
        const directData = await directRes.json().catch(() => ({}));
        if (directRes.ok && directData?.url) {
          return {
            url: String(directData.url),
            fileId: String(directData.fileId || ""),
            filePath: String(directData.filePath || ""),
            name: String(directData.name || resolvedFileName),
            size: Number(directData.size || processedFile.size),
            fileType: String(directData.fileType || ""),
            thumbnailUrl: String(directData.thumbnailUrl || ""),
          };
        }

        // If the file is too large for serverless fallback, surface the direct ImageKit error immediately
        if (processedFile.size > DIRECT_UPLOAD_THRESHOLD_BYTES) {
          throw new Error(
            directData?.message || `ImageKit direct upload failed (HTTP ${directRes.status})`
          );
        }
      }
    }
  } catch (directErr: any) {
    // Re-throw explicit server misconfiguration or large-file errors right away
    if (
      processedFile.size > DIRECT_UPLOAD_THRESHOLD_BYTES ||
      /not configured|credentials are missing|IMAGEKIT_/i.test(String(directErr?.message || ""))
    ) {
      throw directErr;
    }
    // Otherwise fall through cleanly to server-side upload fallback
  }

  // 2. Fallback path: Server-side base64 upload via /api/imagekit/upload
  const base64Data = await readBlobAsDataUrl(processedFile);

  const response = await adminFetch("/api/imagekit/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      file: base64Data,
      folder: cleanFolder,
      fileName: resolvedFileName,
      useUniqueFileName: options?.useUniqueFileName ?? true,
      tags: options?.tags,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.url) {
    if (response.status === 405) {
      throw new Error(
        "ImageKit API route returned HTTP 405 (backend API not running). Locally, start the app with `npm run dev` (not `vite` or `vite preview`). On Vercel, deploy the `/api/imagekit/*` routes and add IMAGEKIT_URL_ENDPOINT, IMAGEKIT_PUBLIC_KEY, and IMAGEKIT_PRIVATE_KEY in Project Settings -> Environment Variables."
      );
    }
    throw new Error(
      data?.message ||
        `ImageKit upload failed (HTTP ${response.status}). Check your ImageKit secrets in Settings.`
    );
  }

  return {
    url: String(data.url),
    fileId: String(data.fileId || ""),
    filePath: String(data.filePath || ""),
    name: String(data.name || resolvedFileName),
    size: Number(data.size || processedFile.size),
    fileType: String(data.fileType || ""),
    thumbnailUrl: String(data.thumbnailUrl || ""),
  };
}

/**
 * Uploads any single image, video, or audio file to ImageKit and returns its HTTPS URL.
 */
export async function uploadMediaToImageKit(
  file: File | Blob,
  folder: string = "portfolio",
  customFileName?: string,
  _resourceType?: "image" | "video" | "auto"
): Promise<string> {
  const result = await uploadMediaToImageKitDetailed(file, folder, customFileName);
  return result.url;
}

export const uploadImageToImageKit = uploadMediaToImageKit;

/**
 * Uploads multiple media files concurrently to ImageKit.
 */
export async function uploadMultipleMediaToImageKit(
  files: (File | Blob)[],
  folder: string = "profile_images"
): Promise<string[]> {
  return Promise.all(files.map((file) => uploadMediaToImageKit(file, folder)));
}

export const uploadMultipleImagesToImageKit = uploadMultipleMediaToImageKit;

/**
 * Uploads a resume PDF to ImageKit under the `resume` folder.
 */
export async function uploadResumeToImageKit(
  file: File,
  folder: string = "resume"
): Promise<ImageKitResumeUploadResult> {
  const uploaded = await uploadMediaToImageKitDetailed(file, folder, file.name, {
    useUniqueFileName: true,
    tags: ["resume"],
  });

  return {
    url: uploaded.url,
    publicId: uploaded.fileId || uploaded.filePath || "",
    bytes: uploaded.size || file.size,
    originalFilename: file.name.replace(/\.[^/.]+$/, ""),
    format: "pdf",
  };
}

/**
 * Deletes an asset from ImageKit via the authenticated server endpoint.
 */
export async function deleteMediaFromImageKit(
  urlOrFileId: string,
  _resourceType?: "image" | "video" | "raw" | "auto"
): Promise<boolean> {
  if (!urlOrFileId || typeof urlOrFileId !== "string") return false;
  const trimmed = urlOrFileId.trim();

  if (trimmed.startsWith("http") && !isImageKitUrl(trimmed)) {
    return true;
  }

  try {
    const payload = trimmed.startsWith("http")
      ? { url: trimmed }
      : { fileId: trimmed };

    const res = await adminFetch("/api/imagekit/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      return true;
    }
  } catch {
    // Graceful non-blocking return
  }

  return true;
}

export const deleteImageFromImageKit = deleteMediaFromImageKit;
export const deleteAudioFromImageKit = deleteMediaFromImageKit;

/**
 * Lists files currently stored in the connected ImageKit Media Library.
 */
export async function listImageKitFiles(searchPath?: string): Promise<ImageKitFileItem[]> {
  const query = searchPath ? `?path=${encodeURIComponent(searchPath)}` : "";
  const res = await adminFetch(`/api/imagekit/files${query}`, {
    headers: { Accept: "application/json" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || `Failed to list ImageKit files (HTTP ${res.status})`);
  }
  return Array.isArray(data.files) ? data.files : [];
}
