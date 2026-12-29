import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Images, Loader2, Trash2, Upload } from "lucide-react";
import { getHeroSlides, heroImageService, MAX_HERO_SLIDES, type HeroSectionImageData, type HeroSlide } from "../../services/heroImageService";
import { getOptimizedImageUrl } from "../../utils/imagekit";

interface Props {
  showToast: (message: string, type?: "success" | "error") => void;
}

/** Choose and order the images that fade in and out on the right of the Home page hero. */
export default function HeroImagesPanel({ showToast }: Props) {
  const [data, setData] = useState<HeroSectionImageData>(() => heroImageService.getHeroImagesSync());
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const slides = getHeroSlides(data);
  const room = MAX_HERO_SLIDES - slides.length;

  useEffect(() => heroImageService.subscribeToHeroImages(setData), []);

  const run = async (work: () => Promise<HeroSectionImageData>, done: string) => {
    setBusy(true);
    try {
      setData(await work());
      showToast(done);
    } catch (err: any) {
      showToast(`Couldn't save the hero images: ${err?.message || "please try again"}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const add = async (files: File[]) => {
    if (files.length > room) {
      showToast(`You can add ${room} more image${room === 1 ? "" : "s"} (${MAX_HERO_SLIDES} in total).`, "error");
      return;
    }
    setUploading(true);
    await run(() => heroImageService.addHeroSlides(files), files.length === 1 ? "Hero image added" : `${files.length} hero images added`);
    setUploading(false);
  };

  const move = (slide: HeroSlide, step: -1 | 1) =>
    run(
      () =>
        heroImageService.updateHeroSlides((list) => {
          const from = list.findIndex((s) => s.url === slide.url);
          const to = from + step;
          if (from < 0 || to < 0 || to >= list.length) return list;
          const copy = [...list];
          [copy[from], copy[to]] = [copy[to], copy[from]];
          return copy;
        }),
      "Hero images reordered"
    );

  const remove = (slide: HeroSlide) => run(() => heroImageService.updateHeroSlides((list) => list.filter((s) => s.url !== slide.url)), "Hero image removed");

  const iconButton =
    "w-7 h-7 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--ink)] hover:bg-[var(--line)]/60 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed";

  return (
    <div className="bg-[var(--card)] p-6 sm:p-8 rounded-2xl border border-[var(--line)] shadow-xs space-y-6" id="admin-hero-images-section">
      <div className="pb-4 border-b border-[var(--line)] flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <h3 className="text-lg font-sans font-semibold tracking-tight text-[var(--ink)] flex items-center gap-2.5">
            <Images size={20} className="text-[var(--blue)]" />
            <span>Hero Section Images</span>
            {busy && <Loader2 size={16} className="animate-spin text-[var(--blue)]" aria-label="Saving" />}
          </h3>
          {uploading && (
            <p role="status" className="text-xs font-sans font-medium text-[var(--blue)]">
              Uploading and preparing your images. This can take up to a minute, so keep this page open.
            </p>
          )}
          <p className="text-xs font-sans text-[var(--ink-soft)]">
            Shown one after another on the right of your Home page, on computer-size screens. Photos blend into the background; images with a transparent background are shown whole. Changes go live right away.
          </p>
        </div>
        <label
          className={`px-4 py-2 rounded-full bg-[var(--blue)] hover:bg-[var(--blue-hover)] text-white text-xs font-sans font-semibold flex items-center gap-2 transition-colors shrink-0 focus-within:ring-2 focus-within:ring-[var(--blue)] focus-within:ring-offset-2 ${busy || room <= 0 ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
        >
          <Upload size={13} /> Add images
          <input
            type="file"
            multiple
            accept="image/png,image/webp,image/jpeg,image/avif"
            disabled={busy || room <= 0}
            className="sr-only"
            onChange={(e) => {
              const files: File[] = Array.from(e.target.files || []);
              e.target.value = "";
              if (files.length) add(files);
            }}
          />
        </label>
      </div>

      {slides.length ? (
        <ul className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
          {slides.map((slide, i) => (
            <li key={slide.url} className="rounded-xl border border-[var(--line)] bg-[var(--bg)] overflow-hidden">
              <img src={getOptimizedImageUrl(slide.url, 400)} alt={`Hero image ${i + 1}`} className={`w-full aspect-[4/3] ${slide.cutout ? "object-contain p-2" : "object-cover object-[50%_5%]"}`} />
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-[var(--line)]">
                <span className="text-xs font-sans font-semibold text-[var(--ink)]">
                  {i + 1} <span className="font-normal text-[var(--ink-soft)]">of {slides.length}</span>
                </span>
                <div className="flex items-center gap-1">
                  <button type="button" className={iconButton} disabled={busy || i === 0} onClick={() => move(slide, -1)} aria-label={`Move image ${i + 1} earlier`}>
                    <ArrowLeft size={12} />
                  </button>
                  <button type="button" className={iconButton} disabled={busy || i === slides.length - 1} onClick={() => move(slide, 1)} aria-label={`Move image ${i + 1} later`}>
                    <ArrowRight size={12} />
                  </button>
                  <button type="button" className={`${iconButton} text-red-500`} disabled={busy} onClick={() => remove(slide)} aria-label={`Remove image ${i + 1}`}>
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-6 rounded-xl border border-dashed border-[var(--line)] text-center text-xs font-sans text-[var(--ink-soft)]">
          No images added yet, so your Home page shows the two original phone images.
        </p>
      )}
    </div>
  );
}
