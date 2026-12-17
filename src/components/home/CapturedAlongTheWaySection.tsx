import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import ScrollReveal from "../layout/ScrollReveal";
import { getOptimizedImageUrl } from "../../utils/imagekit";
import { isImageAssetPreloaded } from "../../utils/firebaseAssetPreloader";
import { CapturedMomentsSkeleton, usePreloadStageDone } from "../ui/Skeleton";
import {
  capturedMomentsService,
  CapturedMomentItem,
  getMomentImages,
} from "../../services/capturedMomentsService";

type BentoRow =
  | { kind: "split"; items: CapturedMomentItem[] }
  | { kind: "wide"; item: CapturedMomentItem };

const isSplitLayout = (layout: CapturedMomentItem["layout"]) =>
  layout === "split-framed" || layout === "split-bleed";

function MomentImage({
  src,
  alt,
  className = "",
  width = 1200,
  preserveQuality = false,
}: {
  src: string;
  alt: string;
  className?: string;
  width?: number;
  preserveQuality?: boolean;
}) {
  const resolvedSrc = preserveQuality ? src : getOptimizedImageUrl(src, width);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(() => isImageAssetPreloaded(resolvedSrc));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(
      isImageAssetPreloaded(resolvedSrc) ||
        Boolean(imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0)
    );
  }, [resolvedSrc]);

  if (!src || failed) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-neutral-200/80 to-neutral-300/60 dark:from-zinc-800 dark:to-zinc-900 text-neutral-500 dark:text-zinc-400 p-6 ${className}`}
      >
        <ImageIcon size={24} className="opacity-50" />
        <span className="text-xs font-sans text-center opacity-75">{alt}</span>
      </div>
    );
  }

  return (
    <>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 skeleton-box z-[1] pointer-events-none"
        />
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="eager"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`${className} transition-opacity duration-300 ${
          loaded ? "opacity-100" : "opacity-0"
        }`}
      />
    </>
  );
}

const SLIDE_MS = 700;

/**
 * Auto-moving photo carousel that fills its card. Slides always move forward (a copy of the
 * first photo sits after the last one, so the loop never rewinds across every photo).
 * Pauses on hover, while off-screen or in a background tab, and for reduced-motion users.
 */
function MomentCarousel({
  images,
  alt,
  imgClassName,
  intervalMs = 4500,
  startDelayMs = 0,
  dotsClassName = "bottom-6 left-6 sm:bottom-8 sm:left-8",
}: {
  images: string[];
  alt: string;
  imgClassName: string;
  intervalMs?: number;
  startDelayMs?: number;
  dotsClassName?: string;
}) {
  const count = images.length;
  const [position, setPosition] = useState(0); // 0..count (count = copy of the first photo)
  const [animate, setAnimate] = useState(true);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(false);
  const [started, setStarted] = useState(startDelayMs === 0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  const reducedMotion = useMemo(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  // Reset when the photo list changes (e.g. edited in the admin).
  useEffect(() => {
    setAnimate(false);
    setPosition(0);
  }, [images.join("|")]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Stagger the first move so neighbouring cards don't slide in lockstep.
  useEffect(() => {
    if (started || !inView) return;
    const t = window.setTimeout(() => setStarted(true), startDelayMs);
    return () => window.clearTimeout(t);
  }, [inView, started, startDelayMs]);

  const goTo = useCallback(
    (next: number) => {
      setAnimate(true);
      setPosition(next);
    },
    []
  );

  const next = useCallback(() => {
    setAnimate(true);
    setPosition((p) => (p >= count ? 1 : p + 1));
  }, [count]);

  const prev = useCallback(() => {
    setAnimate(true);
    setPosition((p) => {
      const current = p >= count ? 0 : p;
      return current === 0 ? count - 1 : current - 1;
    });
  }, [count]);

  useEffect(() => {
    if (count < 2 || paused || !inView || !started || reducedMotion) return;
    const t = window.setInterval(() => {
      if (!document.hidden) next();
    }, intervalMs);
    return () => window.clearInterval(t);
  }, [count, paused, inView, started, reducedMotion, intervalMs, next, position]);

  // After sliding onto the copy of the first photo, jump back to the real first photo without animating.
  const handleTransitionEnd = (e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.propertyName !== "transform") return;
    if (position >= count) {
      setAnimate(false);
      setPosition(0);
    }
  };

  // Re-enable animation on the frame after an instant jump.
  useEffect(() => {
    if (animate) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setAnimate(true)));
    return () => cancelAnimationFrame(id);
  }, [animate]);

  if (count === 0) {
    return <MomentImage src="" alt={alt} className={imgClassName} />;
  }

  if (count === 1) {
    return <MomentImage src={images[0]} alt={alt} preserveQuality className={imgClassName} />;
  }

  const activeIndex = position >= count ? 0 : position;
  const slides = [...images, images[0]];

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        touchStartX.current = null;
        if (start === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? start) - start;
        if (Math.abs(dx) > 40) (dx < 0 ? next : prev)();
      }}
    >
      <div
        className="absolute inset-0 flex will-change-transform"
        style={{
          transform: `translate3d(${-position * 100}%, 0, 0)`,
          transition: animate && !reducedMotion ? `transform ${SLIDE_MS}ms cubic-bezier(0.65, 0, 0.35, 1)` : "none",
        }}
        onTransitionEnd={handleTransitionEnd}
      >
        {slides.map((src, i) => (
          <div
            key={`${src}-${i}`}
            className="relative w-full h-full shrink-0 overflow-hidden"
            aria-hidden={i !== activeIndex || i === count ? true : undefined}
          >
            <MomentImage
              src={src}
              alt={i === count ? "" : `${alt} (${i + 1} of ${count})`}
              preserveQuality
              className={imgClassName}
            />
          </div>
        ))}
      </div>

      {/* Dot positioner, below the card's caption: shows which photo is on screen; click to jump */}
      <div
        className={`absolute z-20 flex items-center gap-1.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] ${dotsClassName}`}
        role="tablist"
        aria-label={`${alt} photos`}
      >
        {images.map((_, i) => {
          const isActive = i === activeIndex;
          return (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`Show photo ${i + 1} of ${count}`}
              onClick={(e) => {
                e.stopPropagation();
                goTo(i);
              }}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                isActive ? "w-4 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}

export default function CapturedAlongTheWaySection() {
  const [items, setItems] = useState<CapturedMomentItem[]>(() =>
    capturedMomentsService.getItems()
  );
  const isHomeStageDone = usePreloadStageDone("home");
  useEffect(() => {
    const unsubscribe = capturedMomentsService.initListener((nextItems) => {
      setItems(nextItems);
    });
    return () => unsubscribe();
  }, []);

  // Group adjacent split cards into balanced 2-column rows while keeping wide cards full-width
  const rows = useMemo<BentoRow[]>(() => {
    const grouped: BentoRow[] = [];
    let splitBuffer: CapturedMomentItem[] = [];

    const flushBuffer = () => {
      if (splitBuffer.length > 0) {
        grouped.push({ kind: "split", items: [...splitBuffer] });
        splitBuffer = [];
      }
    };

    items.forEach((item) => {
      if (isSplitLayout(item.layout)) {
        splitBuffer.push(item);
        if (splitBuffer.length === 2) {
          flushBuffer();
        }
      } else {
        flushBuffer();
        grouped.push({ kind: "wide", item });
      }
    });

    flushBuffer();
    return grouped;
  }, [items]);

  if (!items || items.length === 0) {
    return !isHomeStageDone ? <CapturedMomentsSkeleton /> : null;
  }

  // Spread carousel start times so cards on screen together don't move in sync.
  const staggerFor = (id: string) => {
    const idx = items.findIndex((it) => it.id === id);
    return 600 + (Math.max(idx, 0) % 4) * 1100;
  };

  const renderCard = (item: CapturedMomentItem, spanClass = "") => {
    // Cards with several photos show carousel dots under the caption; leave room for them.
    const dotsGap = getMomentImages(item).length > 1 ? " pb-5" : "";
    const commonCard =
      "group relative w-full text-left border-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5";

    if (item.layout === "split-framed") {
      return (
        <article
          key={item.id}
          className={`${commonCard} ${spanClass} h-full min-h-[380px] sm:min-h-[430px] md:min-h-[460px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 p-6 sm:p-8 flex flex-col justify-end text-left overflow-hidden`}
        >
          <MomentCarousel
            images={getMomentImages(item)}
            alt={item.title}
            startDelayMs={staggerFor(item.id)}
            imgClassName="absolute inset-0 w-full h-full object-cover object-center brightness-[1.06] contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.84)_0%,rgba(0,0,0,0.46)_26%,rgba(0,0,0,0.10)_48%,rgba(0,0,0,0)_66%)] transition-opacity duration-300 group-hover:opacity-90"
          />

          {/* Bottom editorial caption */}
          <div className={`relative z-10 space-y-2 max-w-[520px]${dotsGap}`}>
            {(item.location || item.date) && (
              <div className="flex items-center gap-2 text-[12px] font-sans font-medium text-white/75 drop-shadow-xs">
                {item.location && <span>{item.location}</span>}
                {item.location && item.date && <span aria-hidden="true">·</span>}
                {item.date && <span className="tabular-nums">{item.date}</span>}
              </div>
            )}
            <h3 className="text-[1.35rem] sm:text-[1.6rem] font-sans font-semibold tracking-tight text-white leading-snug text-balance drop-shadow-sm">
              {item.title}
            </h3>
            {item.subtitle && (
              <p className="text-sm sm:text-[15px] font-sans text-white/85 leading-relaxed drop-shadow-xs">
                {item.subtitle}
              </p>
            )}
            {item.description && (
              <p className="text-[13px] font-sans text-white/70 leading-relaxed line-clamp-2 pt-0.5">
                {item.description}
              </p>
            )}
          </div>
        </article>
      );
    }

    if (item.layout === "split-bleed") {
      return (
        <article
          key={item.id}
          className={`${commonCard} ${spanClass} h-full min-h-[380px] sm:min-h-[430px] md:min-h-[460px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 p-6 sm:p-8 flex flex-col justify-end text-left overflow-hidden`}
        >
          <MomentCarousel
            images={getMomentImages(item)}
            alt={item.title}
            startDelayMs={staggerFor(item.id)}
            imgClassName="absolute inset-0 w-full h-full object-cover object-[center_20%] brightness-[1.06] contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.86)_0%,rgba(0,0,0,0.48)_28%,rgba(0,0,0,0.12)_50%,rgba(0,0,0,0)_68%)] transition-opacity duration-300 group-hover:opacity-90"
          />

          {/* Bottom editorial caption */}
          <div className={`relative z-10 space-y-2${dotsGap}`}>
            {(item.location || item.date) && (
              <div className="flex items-center gap-2 text-[12px] font-sans font-medium text-white/75 drop-shadow-xs">
                {item.location && <span>{item.location}</span>}
                {item.location && item.date && <span aria-hidden="true">·</span>}
                {item.date && <span className="tabular-nums">{item.date}</span>}
              </div>
            )}
            <h3 className="text-[1.3rem] sm:text-[1.5rem] font-sans font-semibold tracking-tight text-white leading-snug text-balance drop-shadow-sm">
              {item.title}
            </h3>
            {(item.subtitle || item.description) && (
              <p className="text-sm sm:text-[14.5px] font-sans text-white/80 leading-relaxed line-clamp-2 drop-shadow-xs">
                {item.subtitle || item.description}
              </p>
            )}
          </div>
        </article>
      );
    }

    if (item.layout === "wide-feature") {
      return (
        <article
          key={item.id}
          className={`${commonCard} min-h-[360px] sm:min-h-[440px] md:min-h-[480px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 p-6 sm:p-10 flex flex-col justify-end text-left overflow-hidden`}
        >
          <MomentCarousel
            images={getMomentImages(item)}
            alt={item.title}
            startDelayMs={staggerFor(item.id)}
            imgClassName="absolute inset-0 w-full h-full object-cover object-center brightness-110 contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
            dotsClassName="bottom-6 left-6 sm:bottom-10 sm:left-10"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.42)_22%,rgba(0,0,0,0.12)_42%,rgba(0,0,0,0)_60%)] transition-opacity duration-300 group-hover:opacity-90"
          />

          <div className={`relative z-10 space-y-1.5 max-w-[640px]${dotsGap}`}>
            <h3 className="text-[1.3rem] sm:text-[1.6rem] font-sans font-semibold tracking-tight text-white leading-snug text-balance drop-shadow-sm">
              {item.title}
            </h3>
            {item.subtitle && (
              <p className="text-sm sm:text-[15.5px] font-sans text-white/90 leading-relaxed drop-shadow-xs">
                {item.subtitle}
              </p>
            )}
            {item.description && (
              <p className="text-[13px] sm:text-[13.5px] font-sans text-white/75 leading-relaxed line-clamp-2 pt-0.5">
                {item.description}
              </p>
            )}
          </div>
        </article>
      );
    }

    if (item.layout === "wide-strip") {
      return (
        <article
          key={item.id}
          className={`${commonCard} h-[120px] sm:h-[144px] rounded-[20px] sm:rounded-[22px] overflow-hidden flex items-center justify-center text-center bg-neutral-900`}
        >
          <MomentCarousel
            images={getMomentImages(item)}
            alt={item.title}
            startDelayMs={staggerFor(item.id)}
            imgClassName="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
            dotsClassName="bottom-2.5 sm:bottom-3 left-1/2 -translate-x-1/2"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/45 to-black/60 transition-colors duration-300 group-hover:from-black/50 group-hover:via-black/35 group-hover:to-black/50"
          />
          <div className="relative z-10 px-6 max-w-[680px]">
            <h3 className="text-[1.2rem] sm:text-[1.5rem] font-sans font-semibold tracking-tight text-white drop-shadow-sm">
              {item.title}
            </h3>
            {item.subtitle && (
              <p className="text-xs sm:text-[13.5px] font-sans text-white/85 mt-1 line-clamp-1">
                {item.subtitle}
              </p>
            )}
          </div>
        </article>
      );
    }

    // Default / "wide-spotlight"
    return (
      <article
        key={item.id}
        className={`${commonCard} min-h-[340px] sm:min-h-[420px] md:min-h-[460px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 p-6 sm:p-10 flex flex-col justify-end items-center text-center overflow-hidden`}
      >
        <MomentCarousel
          images={getMomentImages(item)}
          alt={item.title}
          startDelayMs={staggerFor(item.id)}
          imgClassName="absolute inset-0 w-full h-full object-cover object-center brightness-110 contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          dotsClassName="bottom-6 sm:bottom-10 left-[max(1.5rem,calc(50%_-_270px))] sm:left-[max(2.5rem,calc(50%_-_270px))]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.42)_22%,rgba(0,0,0,0.12)_42%,rgba(0,0,0,0)_60%)] transition-opacity duration-300 group-hover:opacity-90"
        />

        <div className={`relative z-10 space-y-1.5 max-w-[540px]${dotsGap}`}>
          <h3 className="text-[1.25rem] sm:text-[1.5rem] font-sans font-semibold tracking-tight text-white leading-snug text-balance drop-shadow-sm">
            {item.title}
          </h3>

          {(item.subtitle || item.description) && (
            <div className="space-y-1">
              {item.subtitle && (
                <p className="text-sm sm:text-[15px] font-sans font-medium text-white/90 drop-shadow-xs">
                  {item.subtitle}
                </p>
              )}
              {item.description && (
                <p className="text-[13px] sm:text-[13.5px] font-sans text-white/75 leading-relaxed line-clamp-2">
                  {item.description}
                </p>
              )}
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <section id="captured-along-the-way" className="pt-14 sm:pt-20 mt-10 sm:mt-14">
      {/* Section Header */}
      <div className="mb-10 sm:mb-12 md:mb-14">
        <ScrollReveal delay={0.08} className="w-full space-y-3">
          <div className="flex flex-col items-start gap-3 w-full">
            <div className="w-full">
              <h2 className="text-[clamp(1.6rem,6vw,3.5rem)] font-sans font-semibold tracking-tight leading-[1.1] text-[var(--ink)] whitespace-nowrap">
                Captured Along <span className="text-blue-600 dark:text-blue-400">the Way</span>
              </h2>
            </div>

            <div className="w-full">
              <p className="text-[15px] md:text-[17px] text-[var(--ink-soft)] leading-relaxed font-sans font-normal w-full max-w-none">
                Life beyond the work desk is just as exciting. From design meetups and industry events to creative gatherings, new connections, and unexpected experiences here&apos;s a glimpse of the people I&apos;ve met, places I&apos;ve explored, and moments I&apos;ve captured along the way.
              </p>
            </div>
          </div>
        </ScrollReveal>
      </div>

      {/* Bento Editorial Grid matching the 5-card showcase structure */}
      <div className="space-y-5 sm:space-y-6">
        {rows.map((row, rowIdx) =>
          row.kind === "split" ? (
            <ScrollReveal key={`split-row-${rowIdx}`} delay={Math.min(rowIdx * 0.05, 0.2)}>
              <div
                className={`grid grid-cols-1 ${
                  row.items.length > 1 ? "md:grid-cols-12" : ""
                } gap-5 sm:gap-6 items-stretch`}
              >
                {row.items.map((item, itemIdx) =>
                  renderCard(
                    item,
                    row.items.length > 1
                      ? itemIdx === 0
                        ? "md:col-span-7"
                        : "md:col-span-5"
                      : ""
                  )
                )}
              </div>
            </ScrollReveal>
          ) : (
            <ScrollReveal key={`wide-row-${row.item.id}`} delay={Math.min(rowIdx * 0.05, 0.2)}>
              {renderCard(row.item)}
            </ScrollReveal>
          )
        )}
      </div>
    </section>
  );
}
