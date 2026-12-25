import { useEffect, useState } from "react";
import { ExternalLink, Loader2, Play, RotateCcw } from "lucide-react";
import { getOptimizedImageUrl, getVideoPosterUrl } from "../../utils/imagekit";
import { isMediaVideo } from "../../utils/mediaUtils";
import { prototypePageUrl, prototypeUrl } from "../../utils/prototypeEmbed";

/**
 * A working prototype inside the case study. It loads only when the visitor presses the button, so the
 * page stays fast and scrolling past it never gets caught inside the prototype.
 */
export default function PrototypeFrame({ entry, title, cover }: { entry: string; title: string; cover?: string }) {
  const src = prototypeUrl(entry);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [run, setRun] = useState(0); // a new value reloads the prototype from its first screen

  useEffect(() => {
    setStarted(false);
    setLoading(true);
  }, [src]);

  if (!src) return null;
  const poster = cover ? (isMediaVideo(cover) ? getVideoPosterUrl(cover, 1200) || "" : getOptimizedImageUrl(cover, 1200)) : "";
  const action =
    "h-8 px-3 rounded-full inline-flex items-center gap-1.5 text-[12.5px] font-sans font-medium text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer";

  return (
    <div className="w-full rounded-2xl sm:rounded-3xl overflow-hidden bg-[#141416] text-white">
      <div className="flex items-center justify-between gap-3 h-12 pl-4 sm:pl-5 pr-2 sm:pr-3">
        <p className="text-[13px] font-sans font-medium truncate">Interactive prototype</p>
        <div className="flex items-center shrink-0">
          {started && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setRun((n) => n + 1);
              }}
              className={action}
            >
              <RotateCcw size={13} /> Restart
            </button>
          )}
          <a href={prototypePageUrl(entry)} target="_blank" rel="noopener noreferrer" className={action} aria-label={`Open the ${title} prototype in a new tab`}>
            <ExternalLink size={13} /> <span className="hidden sm:inline">Open in new tab</span>
          </a>
        </div>
      </div>

      {/* Tall on phones so a mobile prototype has room; widescreen from tablets up */}
      <div className="relative w-full h-[min(72vh,640px)] md:h-auto md:aspect-[16/10] md:max-h-[86vh] bg-[#1c1c1f] overflow-hidden">
        {started ? (
          <>
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] font-sans text-white/70" role="status">
                <Loader2 size={16} className="animate-spin" /> Loading prototype…
              </div>
            )}
            <iframe
              key={run}
              src={src}
              title={`${title} interactive prototype`}
              onLoad={() => setLoading(false)}
              allow="fullscreen; clipboard-write"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock"
              className="absolute inset-0 w-full h-full border-0"
            />
          </>
        ) : (
          <>
            {poster && <img src={poster} alt="" aria-hidden="true" loading="lazy" className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-60" />}
            <div className="absolute inset-0 bg-black/45" aria-hidden="true" />
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center gap-4 px-6">
              <p className="text-[22px] sm:text-[28px] font-hero font-bold tracking-tight leading-tight text-balance">Try {title} yourself</p>
              <button
                type="button"
                onClick={() => setStarted(true)}
                className="h-12 pl-5 pr-6 rounded-full bg-white text-neutral-900 hover:bg-neutral-100 text-[15px] font-sans font-semibold inline-flex items-center gap-2.5 transition-[background-color,transform] active:scale-[0.98] cursor-pointer"
              >
                <Play size={16} fill="currentColor" /> Use the prototype
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
