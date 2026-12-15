import React, { useState } from "react";
import { Calendar, User, MapPin } from "lucide-react";
import { FieldNote } from "../../types/fieldNotes";
import { isImageAssetPreloaded } from "../../utils/firebaseAssetPreloader";

interface FieldNoteCardProps {
  note: FieldNote;
  onClick: () => void;
  onImageZoom?: (e: React.MouseEvent) => void;
}

export const FieldNoteCard: React.FC<FieldNoteCardProps> = ({
  note,
  onClick,
}) => {


  const [isImgLoaded, setIsImgLoaded] = useState(() =>
    isImageAssetPreloaded(note.imageUrl)
  );

  // Headline: prefer note.title if available, else note.content
  const rawTitle = note.title?.trim() || note.content?.trim() || "Field Note";
  // Reduce length for the preview card headline
  const displayTitle = rawTitle.length > 38 ? `${rawTitle.slice(0, 36).trim()}...` : rawTitle;

  // Stable aspect ratio calculation: honors portrait, landscape, and square uploads without layout shift
  const aspectType: "portrait" | "landscape" | "square" = React.useMemo(() => {
    if (
      note.aspectRatio === "16/9" ||
      note.aspectRatio === "4/3" ||
      note.aspectRatio === "landscape"
    ) {
      return "landscape";
    }
    if (
      note.aspectRatio === "3/4" ||
      note.aspectRatio === "portrait" ||
      note.type === "photo"
    ) {
      return "portrait";
    }
    if (note.aspectRatio === "1/1" || note.aspectRatio === "square") {
      return "square";
    }
    return note.type === "photo" ? "portrait" : "landscape";
  }, [note.aspectRatio, note.type]);

  const aspectClass =
    aspectType === "portrait"
      ? "aspect-[4/5] sm:aspect-[3/4] max-h-[300px] sm:max-h-[330px] lg:max-h-[340px] xl:max-h-[360px]"
      : aspectType === "square"
      ? "aspect-square max-h-[260px] sm:max-h-[290px] lg:max-h-[310px] xl:max-h-[330px]"
      : "aspect-[16/11] max-h-[220px] sm:max-h-[240px] lg:max-h-[260px]";

  return (
    <article
      id={`field-note-${note.id}`}
      onClick={onClick}
      tabIndex={0}
      role="button"
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className="group relative flex flex-col bg-transparent border-0 shadow-none cursor-pointer select-none w-full max-w-[310px] mx-auto transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] md:hover:-translate-y-1 md:focus-visible:-translate-y-1 focus:outline-none"
    >
      {/* 1. Thumbnail Container */}
      <div className="w-full">
        <div
          className={`relative ${aspectClass} w-full overflow-hidden rounded-[8px] sm:rounded-[10px] bg-neutral-100 dark:bg-neutral-800 shadow-2xs transition-shadow duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] md:group-hover:shadow-[0_18px_38px_-14px_rgba(0,0,0,0.36)] md:group-focus-visible:shadow-[0_18px_38px_-14px_rgba(0,0,0,0.36)]`}
        >
          {note.imageUrl ? (
            <>
              {!isImgLoaded && (
                <div className="absolute inset-0 skeleton-box rounded-[8px] sm:rounded-[10px] z-10 pointer-events-none" />
              )}
              <img
                src={note.imageUrl}
                alt={rawTitle}
                loading="eager"
                decoding="async"
                draggable={false}
                onLoad={() => setIsImgLoaded(true)}
                className={`w-full h-full object-cover object-center transform transition-[opacity,transform,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] md:group-hover:scale-[1.06] md:group-hover:brightness-[0.94] md:group-focus-visible:scale-[1.06] pointer-events-none select-none ${
                  isImgLoaded ? "opacity-100" : "opacity-0"
                }`}
              />
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gradient-to-br from-neutral-100 to-neutral-200/80 dark:from-zinc-900 dark:to-zinc-800 text-[var(--ink)] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] md:group-hover:scale-[1.03]">
              <span className="font-serif italic text-sm sm:text-base text-center line-clamp-3 leading-snug px-3 text-[var(--ink)]/80">
                "{note.content}"
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 2. Text & Meta Information: visible below image on mobile; hidden at rest on desktop & revealed at bottom of image over a black blurred shadow on hover */}
      <div className="pt-2.5 md:pt-0 flex flex-col items-start text-left w-full md:absolute md:inset-0 md:z-20 md:rounded-[10px] md:overflow-hidden md:justify-end md:pointer-events-none md:ring-1 md:ring-inset md:ring-white/0 md:group-hover:ring-white/15 md:group-focus-visible:ring-white/20 md:transition-[box-shadow,border-color] md:duration-500">
        {/* Desktop Hover Black Blurred Shadow Backdrop */}
        <div
          aria-hidden="true"
          className="hidden md:block absolute inset-x-0 bottom-0 h-[68%] pointer-events-none opacity-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[10px] [mask-image:linear-gradient(to_top,black_0%,black_48%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_top,black_0%,black_48%,transparent_100%)]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
        </div>

        {/* Left-aligned Details Stack with Staggered Slide-Up Micro-Animation on Desktop Hover */}
        <div className="relative z-10 w-full flex flex-col items-start text-left space-y-1 md:px-3.5 md:pb-3.5 md:pt-8">
          <h3
            className="font-serif font-bold text-[14.5px] sm:text-[15.5px] lg:text-[16px] text-[var(--ink)] group-hover:text-[var(--blue)] md:text-white md:group-hover:text-white leading-[1.3] truncate w-full text-left transition-[color,opacity,transform] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] md:opacity-0 md:translate-y-3 md:delay-0 md:group-hover:opacity-100 md:group-hover:translate-y-0 md:group-hover:delay-[45ms] md:group-focus-visible:opacity-100 md:group-focus-visible:translate-y-0 md:drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]"
            title={rawTitle}
          >
            {displayTitle}
          </h3>

          <div className="flex items-center justify-start flex-wrap gap-x-2.5 gap-y-0.5 w-full text-[10.5px] sm:text-[11.5px] font-sans text-neutral-500 dark:text-neutral-400 md:text-white/80 transition-[opacity,transform] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] md:opacity-0 md:translate-y-3 md:delay-0 md:group-hover:opacity-100 md:group-hover:translate-y-0 md:group-hover:delay-[95ms] md:group-focus-visible:opacity-100 md:group-focus-visible:translate-y-0">
            <span className="inline-flex items-center gap-1.5">
              <User size={11} className="text-neutral-400 dark:text-neutral-500 md:text-white/75 shrink-0" />
              <span>Avinash Shajan</span>
            </span>

            <span className="inline-flex items-center gap-1.5">
              <Calendar size={11} className="text-neutral-400 dark:text-neutral-500 md:text-white/75 shrink-0" />
              <span>{note.date}</span>
            </span>

            {note.location && (
              <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400 md:text-white/80">
                <MapPin size={10.5} className="text-neutral-400 dark:text-neutral-500 md:text-white/75 shrink-0" />
                <span>{note.location}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
