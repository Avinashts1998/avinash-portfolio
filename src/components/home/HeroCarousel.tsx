import { useEffect, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import { hero_section } from "../../feeders/feeder";
import { getHeroSlides, HERO_IMAGE_WIDTH, type HeroSectionImageData, type HeroSlide } from "../../services/heroImageService";
import { getOptimizedImageUrl } from "../../utils/imagekit";

const SLIDE_MS = 5000;

// Shown until images are chosen in Admin > Profile Settings
const ORIGINALS: HeroSlide[] = [
  { url: hero_section.img_one, cutout: true },
  { url: hero_section.img_two, cutout: true },
];

// Photos dissolve into the page on the left, top, top-right corner and bottom, and run off the right edge.
const FADE =
  "linear-gradient(to right, transparent 2%, rgba(0,0,0,.06) 12%, rgba(0,0,0,.3) 24%, rgba(0,0,0,.75) 38%, #000 52%), " +
  "linear-gradient(to bottom, transparent 2%, rgba(0,0,0,.06) 7%, rgba(0,0,0,.25) 12%, rgba(0,0,0,.6) 18%, rgba(0,0,0,.88) 24%, #000 31%, #000 66%, rgba(0,0,0,.55) 82%, rgba(0,0,0,.12) 94%, transparent 100%), " +
  "radial-gradient(ellipse 62% 58% at 100% 0%, transparent 25%, rgba(0,0,0,.25) 48%, rgba(0,0,0,.7) 74%, #000 100%)";
const FADE_STYLE = {
  maskImage: FADE,
  WebkitMaskImage: FADE,
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskComposite: "intersect",
  WebkitMaskComposite: "source-in",
  clipPath: "inset(1px 0 1px 3px)", // trims the edge pixels the mask can leave faintly visible
} as CSSProperties;

/** Right side of the Home hero: images that blend into the background and crossfade. Place in a `relative` section. */
export default function HeroCarousel({ data, reducedMotion }: { data: HeroSectionImageData; reducedMotion: boolean }) {
  const chosen = getHeroSlides(data);
  const slides = chosen.length ? chosen : ORIGINALS;
  const count = slides.length;

  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [paused, setPaused] = useState(false);
  const active = index % count;
  const next = (active + 1) % count;
  const nextReady = Boolean(loaded[slides[next].url]);
  const playing = !paused && !reducedMotion && count > 1;

  useEffect(() => {
    if (!playing || !nextReady) return;
    const t = setInterval(() => {
      if (!document.hidden) setIndex(next);
    }, SLIDE_MS);
    return () => clearInterval(t);
  }, [playing, nextReady, next]);

  const renderSlide = (slide: HeroSlide, i: number) => {
    // Load a picture only when it is showing, coming up next, or already here
    if (i !== active && i !== next && !loaded[slide.url]) return null;
    const on = i === active;
    return (
      <img
        key={slide.url}
        src={getOptimizedImageUrl(slide.url, HERO_IMAGE_WIDTH)}
        alt={on ? "Work and moments from Avinash Shajan" : ""}
        aria-hidden={!on}
        loading="lazy"
        draggable={false}
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded((prev) => ({ ...prev, [slide.url]: true }))}
        className={`absolute inset-0 w-full h-full ${slide.cutout ? "object-contain pt-[11%] pb-[4%] pl-[18%] pr-[8%]" : "object-cover object-[50%_5%]"}`}
        style={{
          opacity: on && loaded[slide.url] ? 1 : 0,
          zIndex: on ? 2 : 1,
          // The new picture fades in over the old one, which leaves just after, so the page never shows through
          transition: reducedMotion ? "none" : on ? "opacity 1200ms ease-in-out" : `opacity 700ms ease-in-out ${slide.cutout || slides[active].cutout ? 0 : 1000}ms`,
        }}
      />
    );
  };

  return (
    <div className="hidden lg:block absolute z-0 -top-[136px] bottom-4 w-[58vw] right-[calc(50%-54vw)] select-none" role="group" aria-roledescription="carousel" aria-label="Featured images">
      <div className="absolute inset-0 isolate" style={FADE_STYLE}>
        {slides.map((s, i) => (s.cutout ? null : renderSlide(s, i)))}
      </div>
      <div className="absolute inset-0 isolate">{slides.map((s, i) => (s.cutout ? renderSlide(s, i) : null))}</div>

      {count > 1 && (
        <div className="absolute z-10 top-[56%] -translate-y-1/2 right-[calc(4vw+20px)] flex flex-col items-center gap-1 rounded-full bg-[var(--card)]/80 backdrop-blur-md border border-[var(--line)] py-2 w-8">
          {slides.map((s, i) => (
            <button key={s.url} type="button" onClick={() => setIndex(i)} aria-label={`Show image ${i + 1} of ${count}`} aria-current={i === active} className="w-6 py-1 flex justify-center cursor-pointer">
              <span className={`block w-1.5 rounded-full transition-all duration-300 ${i === active ? "h-5 bg-[var(--blue)]" : "h-1.5 bg-[var(--ink)]/30"}`} />
            </button>
          ))}
          {!reducedMotion && (
            <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play slideshow" : "Pause slideshow"} className="w-6 h-6 flex items-center justify-center text-[var(--ink-soft)] hover:text-[var(--ink)] cursor-pointer">
              {paused ? <Play size={11} fill="currentColor" /> : <Pause size={11} fill="currentColor" />}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
