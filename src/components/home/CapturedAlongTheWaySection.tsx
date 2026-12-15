import React, { useEffect, useMemo, useRef, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import ScrollReveal from "../layout/ScrollReveal";
import { getOptimizedImageUrl } from "../../utils/imagekit";
import { isImageAssetPreloaded } from "../../utils/firebaseAssetPreloader";
import { CapturedMomentsSkeleton, usePreloadStageDone } from "../ui/Skeleton";
import {
  capturedMomentsService,
  CapturedMomentItem,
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

  const renderCard = (item: CapturedMomentItem, spanClass = "") => {
    const commonCard =
      "group relative w-full text-left border-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5";

    if (item.layout === "split-framed") {
      return (
        <article
          key={item.id}
          className={`${commonCard} ${spanClass} h-full min-h-[380px] sm:min-h-[430px] md:min-h-[460px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 p-6 sm:p-8 flex flex-col justify-end text-left overflow-hidden`}
        >
          <MomentImage
            src={item.imageUrl}
            alt={item.title}
            preserveQuality
            className="absolute inset-0 w-full h-full object-cover object-center brightness-[1.06] contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.84)_0%,rgba(0,0,0,0.46)_26%,rgba(0,0,0,0.10)_48%,rgba(0,0,0,0)_66%)] transition-opacity duration-300 group-hover:opacity-90"
          />

          {/* Bottom editorial caption */}
          <div className="relative z-10 space-y-2 max-w-[520px]">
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
          <MomentImage
            src={item.imageUrl}
            alt={item.title}
            preserveQuality
            className="absolute inset-0 w-full h-full object-cover object-[center_20%] brightness-[1.06] contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.86)_0%,rgba(0,0,0,0.48)_28%,rgba(0,0,0,0.12)_50%,rgba(0,0,0,0)_68%)] transition-opacity duration-300 group-hover:opacity-90"
          />

          {/* Bottom editorial caption */}
          <div className="relative z-10 space-y-2">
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
          <MomentImage
            src={item.imageUrl}
            alt={item.title}
            preserveQuality
            className="absolute inset-0 w-full h-full object-cover object-center brightness-110 contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.42)_22%,rgba(0,0,0,0.12)_42%,rgba(0,0,0,0)_60%)] transition-opacity duration-300 group-hover:opacity-90"
          />

          <div className="relative z-10 space-y-1.5 max-w-[640px]">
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
          <MomentImage
            src={item.imageUrl}
            alt={item.title}
            preserveQuality
            className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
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
        <MomentImage
          src={item.imageUrl}
          alt={item.title}
          preserveQuality
          className="absolute inset-0 w-full h-full object-cover object-center brightness-110 contrast-[1.03] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.42)_22%,rgba(0,0,0,0.12)_42%,rgba(0,0,0,0)_60%)] transition-opacity duration-300 group-hover:opacity-90"
        />

        <div className="relative z-10 space-y-1.5 max-w-[540px]">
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
