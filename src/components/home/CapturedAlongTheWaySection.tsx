import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, Image as ImageIcon } from "lucide-react";
import ScrollReveal from "../layout/ScrollReveal";
import { getOptimizedImageUrl } from "../../utils/imagekit";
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
}: {
  src: string;
  alt: string;
  className?: string;
  width?: number;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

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
    <img
      src={getOptimizedImageUrl(src, width)}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export default function CapturedAlongTheWaySection() {
  const [items, setItems] = useState<CapturedMomentItem[]>(() =>
    capturedMomentsService.getItems()
  );
  const [selectedMoment, setSelectedMoment] = useState<CapturedMomentItem | null>(
    null
  );

  useEffect(() => {
    const unsubscribe = capturedMomentsService.initListener((nextItems) => {
      setItems(nextItems);
    });
    return () => unsubscribe();
  }, []);

  // Close lightbox on Escape key
  useEffect(() => {
    if (!selectedMoment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedMoment(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedMoment]);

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

  if (!items || items.length === 0) return null;

  const renderCard = (item: CapturedMomentItem) => {
    const commonInteractive =
      "group relative w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--blue)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5";

    if (item.layout === "split-framed") {
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => setSelectedMoment(item)}
          className={`${commonInteractive} h-full min-h-[420px] sm:min-h-[480px] rounded-[24px] sm:rounded-[28px] bg-[#ebebeb] dark:bg-[#18181b] border-none px-6 py-8 sm:px-9 sm:py-10 flex flex-col items-center justify-between text-center overflow-hidden`}
        >
          <h3 className="text-[1.2rem] sm:text-[1.45rem] font-sans font-semibold tracking-tight text-[#111216] dark:text-white leading-snug text-balance">
            {item.title}
          </h3>

          <div className="w-full max-w-[330px] aspect-[4/3] rounded-[18px] overflow-hidden my-6 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.22)] bg-neutral-200 dark:bg-zinc-800">
            <MomentImage
              src={item.imageUrl}
              alt={item.title}
              width={900}
              className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
            />
          </div>

          <div className="space-y-1.5 max-w-[320px]">
            {item.subtitle && (
              <p className="text-[1.08rem] sm:text-[1.22rem] font-sans font-normal text-[#1e2026] dark:text-neutral-200 leading-snug">
                {item.subtitle}
              </p>
            )}
            {item.description && (
              <p className="text-[13px] sm:text-[13.5px] font-sans text-neutral-500 dark:text-neutral-400 leading-relaxed line-clamp-2">
                {item.description}
              </p>
            )}
          </div>
        </button>
      );
    }

    if (item.layout === "split-bleed") {
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => setSelectedMoment(item)}
          className={`${commonInteractive} h-full min-h-[420px] sm:min-h-[480px] rounded-[24px] sm:rounded-[28px] bg-[#ebebeb] dark:bg-[#18181b] border-none pt-8 sm:pt-10 px-6 sm:px-9 pb-0 flex flex-col items-center justify-between text-center overflow-hidden`}
        >
          <div className="space-y-1.5 max-w-[380px]">
            <h3 className="text-[1.2rem] sm:text-[1.45rem] font-sans font-semibold tracking-tight text-[#111216] dark:text-white leading-snug text-balance">
              {item.title}
            </h3>
            {(item.subtitle || item.description) && (
              <p className="text-[13px] sm:text-[13.5px] font-sans text-neutral-500 dark:text-neutral-400 leading-relaxed line-clamp-2">
                {item.subtitle || item.description}
              </p>
            )}
          </div>

          <div className="w-full max-w-[440px] flex-1 min-h-[265px] sm:min-h-[325px] mt-6 rounded-t-[18px] sm:rounded-t-[20px] overflow-hidden shadow-[0_-8px_30px_rgba(15,23,42,0.14)] bg-neutral-200 dark:bg-zinc-800">
            <MomentImage
              src={item.imageUrl}
              alt={item.title}
              width={1000}
              className="w-full h-full object-cover object-top transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.035]"
            />
          </div>
        </button>
      );
    }

    if (item.layout === "wide-feature") {
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => setSelectedMoment(item)}
          className={`${commonInteractive} min-h-[360px] sm:min-h-[440px] md:min-h-[480px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 border border-black/[0.06] dark:border-white/[0.08] p-6 sm:p-10 flex flex-col justify-end text-left overflow-hidden`}
        >
          <MomentImage
            src={item.imageUrl}
            alt={item.title}
            width={1600}
            className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10 transition-colors duration-300 group-hover:from-black/75 group-hover:via-black/25"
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
        </button>
      );
    }

    if (item.layout === "wide-strip") {
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => setSelectedMoment(item)}
          className={`${commonInteractive} h-[120px] sm:h-[144px] rounded-[20px] sm:rounded-[22px] overflow-hidden flex items-center justify-center text-center bg-neutral-900 border border-black/[0.06] dark:border-white/[0.08]`}
        >
          <MomentImage
            src={item.imageUrl}
            alt={item.title}
            width={1500}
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
        </button>
      );
    }

    // Default / "wide-spotlight"
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setSelectedMoment(item)}
        className={`${commonInteractive} min-h-[340px] sm:min-h-[420px] md:min-h-[460px] rounded-[24px] sm:rounded-[28px] bg-neutral-900 border border-black/[0.06] dark:border-white/[0.08] p-6 sm:p-10 flex flex-col justify-end items-center text-center overflow-hidden`}
      >
        <MomentImage
          src={item.imageUrl}
          alt={item.title}
          width={1600}
          className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10 transition-colors duration-300 group-hover:from-black/75 group-hover:via-black/25"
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
      </button>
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
                  row.items.length > 1 ? "md:grid-cols-2" : ""
                } gap-5 sm:gap-6 items-stretch`}
              >
                {row.items.map((item) => renderCard(item))}
              </div>
            </ScrollReveal>
          ) : (
            <ScrollReveal key={`wide-row-${row.item.id}`} delay={Math.min(rowIdx * 0.05, 0.2)}>
              {renderCard(row.item)}
            </ScrollReveal>
          )
        )}
      </div>

      {/* Unobstructed High-Resolution Detail Lightbox */}
      {selectedMoment &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedMoment.title}
            data-lenis-prevent="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedMoment(null);
            }}
            className="fixed inset-0 z-[100050] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          >
            <div className="w-full max-w-[760px] max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#141519] border border-neutral-200/80 dark:border-white/10 shadow-2xl">
              <div className="relative w-full aspect-[16/10] bg-neutral-950 overflow-hidden">
                <MomentImage
                  src={selectedMoment.imageUrl}
                  alt={selectedMoment.title}
                  width={1600}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setSelectedMoment(null)}
                  aria-label="Close moment details"
                  className="absolute top-3.5 right-3.5 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 sm:p-8 space-y-3">
                {(selectedMoment.location || selectedMoment.date) && (
                  <div className="flex items-center gap-2 text-xs font-sans text-neutral-500 dark:text-neutral-400">
                    {selectedMoment.location && <span>{selectedMoment.location}</span>}
                    {selectedMoment.location && selectedMoment.date && (
                      <span aria-hidden="true">·</span>
                    )}
                    {selectedMoment.date && (
                      <span className="font-mono tabular-nums">{selectedMoment.date}</span>
                    )}
                  </div>
                )}

                <h3 className="text-xl sm:text-2xl font-sans font-semibold tracking-tight text-neutral-900 dark:text-white">
                  {selectedMoment.title}
                </h3>

                {selectedMoment.subtitle && (
                  <p className="text-sm sm:text-base font-sans font-medium text-neutral-700 dark:text-neutral-200">
                    {selectedMoment.subtitle}
                  </p>
                )}

                {selectedMoment.description && (
                  <p className="text-sm sm:text-[15px] font-sans text-neutral-600 dark:text-neutral-400 leading-relaxed pt-1">
                    {selectedMoment.description}
                  </p>
                )}

                <div className="pt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedMoment(null)}
                    className="px-4 py-2 rounded-lg text-xs font-sans font-medium bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
