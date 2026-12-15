import React, { useEffect, useRef, useState } from "react";
import {
  getCompletedPreloadStages,
  isImageAssetPreloaded,
  PreloadStage,
} from "../../utils/firebaseAssetPreloader";

/**
 * Tracks whether a given initial preload stage has finished.
 * Used by pages/sections to show grey skeleton placeholders while data is still fetching
 * rather than flashing empty states or "not found" banners prematurely.
 */
export function usePreloadStageDone(stage: PreloadStage): boolean {
  const [done, setDone] = useState<boolean>(() =>
    getCompletedPreloadStages().has(stage)
  );

  useEffect(() => {
    if (getCompletedPreloadStages().has(stage)) {
      setDone(true);
      return;
    }

    const handleStage = (e: Event) => {
      const completed = (e as CustomEvent<{ stage?: PreloadStage; completedStages?: PreloadStage[] }>).detail;
      if (completed?.stage === stage || completed?.completedStages?.includes(stage)) {
        setDone(true);
      }
    };

    const handleAll = () => setDone(true);

    // Safety timeout so offline or slow networks never stay stuck on a skeleton forever
    const safetyTimer = window.setTimeout(() => setDone(true), 6000);

    window.addEventListener("portfolio_preload_stage", handleStage);
    window.addEventListener("portfolio_all_assets_cached", handleAll);
    return () => {
      window.clearTimeout(safetyTimer);
      window.removeEventListener("portfolio_preload_stage", handleStage);
      window.removeEventListener("portfolio_all_assets_cached", handleAll);
    };
  }, [stage]);

  return done;
}

interface SkeletonProps {
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = "" }) => (
  <div
    aria-hidden="true"
    className={`skeleton-box ${className}`}
  />
);

interface SkeletonImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "onLoad" | "onError"> {
  src: string;
  alt: string;
  containerClassName?: string;
  skeletonClassName?: string;
  onLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  onError?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
}

/**
 * Renders an <img> with a neutral grey skeleton shimmer while loading.
 * If the image is already preloaded or cached in the browser, it renders immediately with zero flicker.
 */
export const SkeletonImage: React.FC<SkeletonImageProps> = ({
  src,
  alt,
  className = "",
  containerClassName = "relative w-full h-full overflow-hidden",
  skeletonClassName = "",
  onLoad,
  onError,
  ...rest
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState<boolean>(() => isImageAssetPreloaded(src));
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
    const alreadyCached =
      isImageAssetPreloaded(src) ||
      Boolean(imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0);
    setLoaded(alreadyCached);
  }, [src]);

  return (
    <div className={containerClassName}>
      {!loaded && !errored && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 skeleton-box z-10 pointer-events-none ${skeletonClassName}`}
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={(e) => {
          setErrored(true);
          onError?.(e);
        }}
        className={`${className} transition-opacity duration-300 ease-out ${
          loaded || errored ? "opacity-100" : "opacity-0"
        }`}
        {...rest}
      />
    </div>
  );
};

/* ==========================================================================
   Page & Section Grey Skeleton Loaders
   ========================================================================== */

export const HomeShowcaseSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="w-full min-[900px]:h-[440px] rounded-[20px] bg-neutral-100/80 dark:bg-zinc-900/70 p-4 sm:p-6 min-[900px]:p-9 flex flex-col min-[900px]:flex-row items-center gap-6 min-[900px]:gap-12"
  >
    <div className="w-full min-[900px]:w-[48%] h-[225px] sm:h-[300px] min-[900px]:h-full rounded-[16px] skeleton-box shrink-0" />
    <div className="w-full min-[900px]:flex-1 flex flex-col items-center min-[900px]:items-start space-y-3.5 py-2">
      <div className="h-7 sm:h-8 w-3/4 max-w-[300px] rounded-lg skeleton-box" />
      <div className="h-4 w-1/2 max-w-[180px] rounded-md skeleton-box" />
      <div className="space-y-2 w-full max-w-[380px] pt-1">
        <div className="h-3.5 w-full rounded-md skeleton-box" />
        <div className="h-3.5 w-5/6 rounded-md skeleton-box" />
      </div>
      <div className="h-10 w-36 rounded-full skeleton-box mt-2" />
    </div>
  </div>
);

export const HomeGridCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="w-full min-[900px]:h-[440px] rounded-[20px] bg-neutral-100/80 dark:bg-zinc-900/70 p-4 sm:p-6 flex flex-col justify-between gap-4"
  >
    <div className="w-full h-[225px] sm:h-[300px] min-[900px]:h-full rounded-[16px] skeleton-box" />
    <div className="flex min-[900px]:hidden flex-col items-center space-y-2.5 py-1">
      <div className="h-6 w-2/3 rounded-lg skeleton-box" />
      <div className="h-3.5 w-5/6 rounded-md skeleton-box" />
      <div className="h-9 w-32 rounded-full skeleton-box mt-2" />
    </div>
  </div>
);

export const ProjectCardSkeleton: React.FC = () => (
  <div aria-hidden="true" className="flex flex-col space-y-3 w-full">
    <div className="w-full aspect-[3/2] rounded-2xl skeleton-box" />
    <div className="px-1 flex items-start justify-between gap-3">
      <div className="flex-1 space-y-2">
        <div className="h-4.5 w-2/3 rounded-md skeleton-box" />
        <div className="flex items-center gap-2">
          <div className="h-5 w-20 rounded-full skeleton-box" />
          <div className="h-3.5 w-24 rounded-md skeleton-box" />
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="w-8 h-8 rounded-full skeleton-box" />
        <div className="w-8 h-8 rounded-full skeleton-box" />
      </div>
    </div>
  </div>
);

export const BlogCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="w-full py-7 sm:py-8 border-b border-neutral-200/80 dark:border-neutral-800/80"
  >
    <div className="flex items-start justify-between gap-5 sm:gap-8 md:gap-10">
      <div className="flex-1 min-w-0 space-y-3">
        <div className="h-3.5 w-20 rounded-md skeleton-box" />
        <div className="h-6 w-5/6 rounded-lg skeleton-box" />
        <div className="space-y-1.5">
          <div className="h-3.5 w-full rounded-md skeleton-box" />
          <div className="h-3.5 w-3/4 rounded-md skeleton-box" />
        </div>
        <div className="flex items-center justify-between pt-3">
          <div className="flex items-center gap-3">
            <div className="h-4 w-12 rounded-full skeleton-box" />
            <div className="h-3.5 w-24 rounded-md skeleton-box" />
          </div>
          <div className="h-4 w-14 rounded-md skeleton-box" />
        </div>
      </div>
      <div className="shrink-0 w-24 h-18 xs:w-28 xs:h-20 sm:w-36 sm:h-24 md:w-40 md:h-26 skeleton-box" />
    </div>
  </div>
);

export const BlogDetailSkeleton: React.FC = () => (
  <div aria-hidden="true" className="w-full space-y-8 -mt-8 sm:-mt-10 pt-4 pb-20">
    <div className="flex items-center justify-between py-2.5">
      <div className="h-8 w-24 rounded-full skeleton-box" />
      <div className="flex items-center gap-2.5">
        <div className="h-8 w-16 rounded-full skeleton-box" />
        <div className="h-8 w-20 rounded-full skeleton-box" />
      </div>
    </div>
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center gap-3">
        <div className="h-4 w-24 rounded-md skeleton-box" />
        <div className="h-4 w-28 rounded-md skeleton-box" />
        <div className="h-4 w-16 rounded-md skeleton-box" />
      </div>
      <div className="space-y-2.5">
        <div className="h-9 w-11/12 rounded-xl skeleton-box" />
        <div className="h-9 w-2/3 rounded-xl skeleton-box" />
      </div>
      <div className="pt-4 flex items-center gap-3.5 border-t border-[var(--line)]/60">
        <div className="w-12 h-12 rounded-full skeleton-box shrink-0" />
        <div className="space-y-2">
          <div className="h-4 w-36 rounded-md skeleton-box" />
          <div className="h-3.5 w-48 rounded-md skeleton-box" />
        </div>
      </div>
    </div>
    <div className="w-full aspect-[16/9] sm:aspect-[21/9] rounded-2xl sm:rounded-3xl skeleton-box" />
    <div className="max-w-3xl mx-auto w-full space-y-4">
      <div className="h-4 w-full rounded-md skeleton-box" />
      <div className="h-4 w-11/12 rounded-md skeleton-box" />
      <div className="h-4 w-4/5 rounded-md skeleton-box" />
      <div className="h-4 w-full rounded-md skeleton-box mt-6" />
      <div className="h-4 w-10/12 rounded-md skeleton-box" />
      <div className="h-4 w-3/4 rounded-md skeleton-box" />
    </div>
  </div>
);

export const FieldNoteSkeletonGrid: React.FC = () => (
  <div aria-hidden="true" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5 w-full max-w-[1240px] mx-auto">
    {[
      "aspect-[3/4]",
      "aspect-[16/11]",
      "aspect-square",
      "aspect-[3/4]",
      "aspect-square",
      "aspect-[3/4]",
      "aspect-[16/11]",
      "aspect-square",
    ].map((ratio, idx) => (
      <div key={idx} className={`w-full ${ratio} rounded-[10px] sm:rounded-2xl skeleton-box`} />
    ))}
  </div>
);

export const TestimonialCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="w-full min-h-[240px] sm:min-h-[260px] rounded-[24px] bg-neutral-100/80 dark:bg-zinc-900/70 border border-neutral-200/70 dark:border-neutral-800/70 p-5 sm:p-7 md:p-10 flex flex-col md:flex-row items-stretch gap-6"
  >
    <div className="w-full md:w-[240px] shrink-0 flex flex-col items-center justify-center space-y-3 md:pr-7 border-b md:border-b-0 md:border-r border-black/[0.06] dark:border-white/[0.08] pb-5 md:pb-0">
      <div className="w-[56px] h-[56px] rounded-full skeleton-box" />
      <div className="h-4 w-28 rounded-md skeleton-box" />
      <div className="h-3 w-36 rounded-md skeleton-box" />
      <div className="h-3 w-24 rounded-md skeleton-box" />
    </div>
    <div className="flex-1 flex flex-col justify-center space-y-3 md:pl-6">
      <div className="h-4 w-full rounded-md skeleton-box" />
      <div className="h-4 w-11/12 rounded-md skeleton-box" />
      <div className="h-4 w-10/12 rounded-md skeleton-box" />
      <div className="h-4 w-3/4 rounded-md skeleton-box" />
    </div>
  </div>
);

export const CapturedMomentsSkeleton: React.FC = () => (
  <section id="captured-along-the-way" aria-hidden="true" className="pt-14 sm:pt-20 mt-10 sm:mt-14">
    <div className="mb-10 sm:mb-12 space-y-3">
      <div className="h-10 sm:h-12 w-72 sm:w-96 rounded-xl skeleton-box" />
      <div className="h-4 w-full max-w-[680px] rounded-md skeleton-box" />
      <div className="h-4 w-3/4 max-w-[520px] rounded-md skeleton-box" />
    </div>
    <div className="space-y-5 sm:space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6">
        <div className="md:col-span-7 min-h-[380px] sm:min-h-[430px] rounded-[24px] sm:rounded-[28px] skeleton-box" />
        <div className="md:col-span-5 min-h-[380px] sm:min-h-[430px] rounded-[24px] sm:rounded-[28px] skeleton-box" />
      </div>
      <div className="w-full min-h-[360px] sm:min-h-[440px] rounded-[24px] sm:rounded-[28px] skeleton-box" />
    </div>
  </section>
);
