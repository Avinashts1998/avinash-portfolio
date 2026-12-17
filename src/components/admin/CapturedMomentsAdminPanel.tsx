import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  RefreshCw,
  RotateCcw,
  Trash2,
  Plus,
  Loader2,
  Image as ImageIcon,
  Check,
  Crop,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Star,
  X,
} from "lucide-react";
import { getOptimizedImageUrl } from "../../utils/imagekit";
import ThumbnailCropModal from "./ThumbnailCropModal";
import {
  capturedMomentsService,
  CapturedMomentItem,
  CapturedMomentLayout,
  CAPTURED_LAYOUT_OPTIONS,
  getMomentImages,
} from "../../services/capturedMomentsService";

interface CapturedMomentsAdminPanelProps {
  showToast: (message: string, type?: "success" | "error") => void;
}

interface CropTarget {
  itemId: string;
  /** Photo position to replace; undefined adds a new photo to the carousel. */
  replaceIndex?: number;
  src: string;
  fileName: string;
  fileType: string;
  originalFile?: File;
  revokeOnClose: boolean;
  defaultPresetId: string;
}

const getDefaultPresetForLayout = (layout: CapturedMomentLayout): string => {
  if (layout === "wide-feature" || layout === "wide-strip") return "16:10";
  if (layout === "split-framed" || layout === "wide-spotlight") return "4:3";
  return "3:2";
};

export default function CapturedMomentsAdminPanel({
  showToast,
}: CapturedMomentsAdminPanelProps) {
  const [items, setItems] = useState<CapturedMomentItem[]>(() =>
    capturedMomentsService.getItems()
  );
  const [uploadingMap, setUploadingMap] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<CropTarget | null>(null);
  const [uploadLabel, setUploadLabel] = useState<Record<string, string>>({});
  // Which photo each card's preview shows in the admin
  const [selectedPhoto, setSelectedPhoto] = useState<Record<string, number>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const replaceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    const unsubscribe = capturedMomentsService.initListener((nextItems) => {
      setItems(nextItems);
    });
    return () => unsubscribe();
  }, []);

  const closeCropModal = () => {
    setCropTarget((prev) => {
      if (prev?.revokeOnClose && prev.src.startsWith("blob:")) {
        URL.revokeObjectURL(prev.src);
      }
      return null;
    });
  };

  const setBusy = (itemId: string, busy: boolean, label = "") => {
    setUploadingMap((prev) => ({ ...prev, [itemId]: busy }));
    setUploadLabel((prev) => ({ ...prev, [itemId]: label }));
  };

  /** Adds files to the end of the card's carousel (one by one, so order is kept). */
  const addFilesToCard = async (itemId: string, files: File[]) => {
    if (files.length === 0) return;
    const startCount = capturedMomentsService.getImages(itemId).length;
    let added = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        setBusy(itemId, true, files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : "Uploading photo…");
        await capturedMomentsService.addItemPhoto(itemId, files[i]);
        added++;
      }
      setItems(capturedMomentsService.getItems());
      setSelectedPhoto((prev) => ({ ...prev, [itemId]: startCount + added - 1 }));
      showToast(added > 1 ? `${added} photos added to the carousel` : "Photo added to the carousel", "success");
    } catch (err: any) {
      setItems(capturedMomentsService.getItems());
      showToast(
        (added > 0 ? `${added} uploaded, then: ` : "") + (err?.message || "Failed to upload photo"),
        "error"
      );
    } finally {
      setBusy(itemId, false);
    }
  };

  const replaceFileOnCard = async (itemId: string, index: number, file: File) => {
    setBusy(itemId, true, "Uploading photo…");
    try {
      await capturedMomentsService.replaceItemPhoto(itemId, index, file);
      setItems(capturedMomentsService.getItems());
      setSelectedPhoto((prev) => ({ ...prev, [itemId]: index }));
      showToast("Photo replaced", "success");
    } catch (err: any) {
      showToast(err?.message || "Failed to upload photo", "error");
    } finally {
      setBusy(itemId, false);
    }
  };

  const isGif = (file: File) => file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif");

  const openCropForFile = (item: CapturedMomentItem, file: File, replaceIndex?: number) => {
    setCropTarget({
      itemId: item.id,
      replaceIndex,
      src: URL.createObjectURL(file),
      fileName: file.name,
      fileType: file.type || "image/jpeg",
      originalFile: file,
      revokeOnClose: true,
      defaultPresetId: getDefaultPresetForLayout(item.layout),
    });
  };

  /** "Add photos": one file opens the crop tool; several files upload straight away. */
  const handleAddFilesSelected = (e: React.ChangeEvent<HTMLInputElement>, item: CapturedMomentItem) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    if (e.target) e.target.value = "";
    if (files.length === 0) return;
    if (files.length === 1 && !isGif(files[0])) {
      openCropForFile(item, files[0]);
      return;
    }
    void addFilesToCard(item.id, files);
  };

  const handleReplaceFileSelected = (e: React.ChangeEvent<HTMLInputElement>, item: CapturedMomentItem) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = "";
    if (!file) return;
    const index = selectedPhoto[item.id] ?? 0;
    if (isGif(file)) {
      void replaceFileOnCard(item.id, index, file);
      return;
    }
    openCropForFile(item, file, index);
  };

  const handleOpenRecrop = (item: CapturedMomentItem, index: number) => {
    const src = getMomentImages(item)[index];
    if (!src || uploadingMap[item.id]) return;
    setCropTarget({
      itemId: item.id,
      replaceIndex: index,
      src,
      fileName: `${item.id}_${index + 1}.jpg`,
      fileType: src.toLowerCase().includes(".png") ? "image/png" : "image/jpeg",
      revokeOnClose: false,
      defaultPresetId: getDefaultPresetForLayout(item.layout),
    });
  };

  const handleRemovePhoto = async (item: CapturedMomentItem, index: number) => {
    const total = getMomentImages(item).length;
    const message =
      total <= 1
        ? `Delete the only photo from "${item.title || "this card"}"? The card will show an empty placeholder until you add a new one.`
        : `Delete photo ${index + 1} of ${total} from "${item.title || "this card"}"?`;
    if (!window.confirm(message)) return;

    setBusy(item.id, true, "Removing photo…");
    try {
      const updated = await capturedMomentsService.removeItemPhoto(item.id, index);
      setItems(updated);
      setSelectedPhoto((prev) => {
        const current = prev[item.id] ?? 0;
        // Keep the same photo selected when an earlier one is removed
        const next = index < current ? current - 1 : index === current ? Math.max(0, index - 1) : current;
        return { ...prev, [item.id]: next };
      });
      showToast("Photo removed from the carousel", "success");
    } catch {
      showToast("Could not remove photo", "error");
    } finally {
      setBusy(item.id, false);
    }
  };

  const handleMovePhoto = async (item: CapturedMomentItem, from: number, to: number) => {
    const updated = await capturedMomentsService.moveItemPhoto(item.id, from, to);
    setItems(updated);
    setSelectedPhoto((prev) => ({ ...prev, [item.id]: to }));
    showToast(to === 0 ? "Set as cover photo" : "Photo order updated", "success");
  };

  const handleResetPhoto = async (itemId: string) => {
    setBusy(itemId, true, "Resetting…");
    try {
      const updated = await capturedMomentsService.resetItemPhoto(itemId);
      setItems(updated);
      setSelectedPhoto((prev) => ({ ...prev, [itemId]: 0 }));
      showToast("Photos reset to default", "success");
    } catch {
      showToast("Could not reset photos", "error");
    } finally {
      setBusy(itemId, false);
    }
  };

  const handleFieldChange = (
    id: string,
    field: keyof CapturedMomentItem,
    value: string
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleSaveCardDetails = async (item: CapturedMomentItem) => {
    setSavingId(item.id);
    try {
      await capturedMomentsService.updateItem(item.id, {
        title: item.title.trim() || "Untitled Moment",
        subtitle: item.subtitle.trim(),
        description: item.description.trim(),
        location: (item.location || "").trim(),
        date: (item.date || "").trim(),
        layout: item.layout,
      });
      showToast(`Saved "${item.title || "Moment"}"`, "success");
    } catch {
      showToast("Failed to save card details", "error");
    } finally {
      setSavingId(null);
    }
  };

  const handleMoveCard = async (index: number, direction: "up" | "down") => {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= items.length) return;
    const reordered = [...items];
    const temp = reordered[index];
    reordered[index] = reordered[target];
    reordered[target] = temp;
    const withOrder = reordered.map((it, idx) => ({ ...it, order: idx }));
    setItems(withOrder);
    await capturedMomentsService.saveItems(withOrder);
    showToast("Card order updated", "success");
  };

  const handleAddMoment = async () => {
    const added = await capturedMomentsService.addItem({
      title: "New Event or Moment",
      subtitle: "Workshop, meetup, or insight",
      description: "Add details about the people you met, what stood out, and key takeaways from this moment.",
      location: "Dubai, UAE",
      date: String(new Date().getFullYear()),
      imageUrl: "",
      layout: "split-framed",
    });
    setItems(capturedMomentsService.getItems());
    showToast(`Added "${added.title}" — upload a photo to complete it`, "success");
  };

  const handleDeleteMoment = async (item: CapturedMomentItem) => {
    if (items.length <= 1) {
      showToast("Keep at least one moment card in the section", "error");
      return;
    }
    const remaining = await capturedMomentsService.deleteItem(item.id);
    setItems(remaining);
    showToast(`Removed "${item.title}"`, "success");
  };

  return (
    <div
      id="admin-captured-moments-section"
      className="bg-[var(--card)] p-6 sm:p-8 rounded-2xl border border-[var(--line)] shadow-xs space-y-6"
    >
      {/* Header */}
      <div className="pb-4 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-sans font-semibold tracking-tight text-[var(--ink)] flex items-center gap-2.5">
            <Camera size={20} className="text-[var(--blue)]" />
            <span>Captured Along the Way (Events &amp; Moments)</span>
          </h3>
          <p className="text-xs text-[var(--ink-soft)] font-sans mt-1">
            Add one or more photos per card (several photos play as a moving carousel with dots), crop to fit, reorder, and edit titles or descriptions for the &quot;Captured Along the Way&quot; section on the Home page.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleAddMoment()}
          className="px-3.5 py-2 rounded-lg bg-[var(--blue)] hover:bg-[var(--blue-hover)] text-white text-xs font-sans font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus size={14} />
          <span>Add Moment Card</span>
        </button>
      </div>

      {/* Cards Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {items.map((item, index) => {
          const isUploading = Boolean(uploadingMap[item.id]);
          const isSaving = savingId === item.id;
          const photos = getMomentImages(item);
          const activePhoto = Math.min(selectedPhoto[item.id] ?? 0, Math.max(photos.length - 1, 0));
          const activeSrc = photos[activePhoto];
          const isDefaultCard = item.id.startsWith("captured_") && !/^captured_\d+$/.test(item.id);

          return (
            <div
              key={item.id}
              className="bg-[var(--bg)] p-5 rounded-2xl border border-[var(--line)] space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-4">
                {/* Top Card Index & Reorder Controls */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-soft)] font-sans">
                    <span className="font-mono font-semibold text-[var(--ink)] tabular-nums">
                      0{index + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[190px] sm:max-w-[240px] font-medium text-[var(--ink)]">
                      {item.title || "Untitled Moment"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => void handleMoveCard(index, "up")}
                      title="Move card up"
                      className="p-1.5 rounded-lg border border-[var(--line)] text-[var(--ink-soft)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <ChevronUp size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={index === items.length - 1}
                      onClick={() => void handleMoveCard(index, "down")}
                      title="Move card down"
                      className="p-1.5 rounded-lg border border-[var(--line)] text-[var(--ink-soft)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <ChevronDown size={13} />
                    </button>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMoment(item)}
                        title="Delete card"
                        className="p-1.5 rounded-lg border border-red-500/25 text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Photo Preview (selected photo) */}
                <div className="aspect-[16/10] w-full rounded-xl overflow-hidden bg-[var(--card)] border border-[var(--line)] relative group flex items-center justify-center">
                  {activeSrc ? (
                    <>
                      <img
                        src={getOptimizedImageUrl(activeSrc, 700)}
                        alt={`${item.title} (${activePhoto + 1} of ${photos.length})`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center justify-center gap-2 flex-wrap p-3">
                        <button
                          type="button"
                          onClick={() => replaceInputRefs.current[item.id]?.click()}
                          disabled={isUploading}
                          className="px-3 py-1.5 rounded-lg bg-white text-neutral-900 hover:bg-neutral-100 text-xs font-sans font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow whitespace-nowrap"
                        >
                          <RefreshCw size={12} />
                          <span>Replace</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenRecrop(item, activePhoto)}
                          disabled={isUploading}
                          className="px-3 py-1.5 rounded-lg bg-white/90 text-neutral-900 hover:bg-white text-xs font-sans font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow whitespace-nowrap"
                        >
                          <Crop size={12} />
                          <span>Crop</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemovePhoto(item, activePhoto)}
                          disabled={isUploading}
                          title="Remove this photo from the carousel"
                          className="px-3 py-1.5 rounded-lg bg-red-500/90 hover:bg-red-500 text-white text-xs font-sans font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow whitespace-nowrap"
                        >
                          <X size={12} />
                          <span>Remove</span>
                        </button>
                        {isDefaultCard && (
                          <button
                            type="button"
                            onClick={() => void handleResetPhoto(item.id)}
                            disabled={isUploading}
                            title="Reset to the default photo"
                            className="p-1.5 rounded-lg bg-neutral-800/90 hover:bg-neutral-700 text-white text-xs transition-colors cursor-pointer shadow"
                          >
                            <RotateCcw size={13} />
                          </button>
                        )}
                      </div>

                      {activePhoto === 0 && (
                        <span className="absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-[10px] font-sans font-semibold text-white inline-flex items-center gap-1">
                          <Star size={10} className="fill-current" /> Cover
                        </span>
                      )}

                      {/* Dot positioner, as shown on the site */}
                      {photos.length > 1 && (
                        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-black/40 backdrop-blur-md">
                          {photos.map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              aria-label={`Show photo ${i + 1} of ${photos.length}`}
                              onClick={() => setSelectedPhoto((prev) => ({ ...prev, [item.id]: i }))}
                              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                                i === activePhoto ? "w-4 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"
                              }`}
                            />
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRefs.current[item.id]?.click()}
                      disabled={isUploading}
                      className="w-full h-full p-4 text-center space-y-2 text-[var(--ink-soft)] hover:text-[var(--blue)] transition-colors flex flex-col items-center justify-center cursor-pointer"
                    >
                      <ImageIcon size={26} className="mx-auto opacity-50" />
                      <span className="text-xs font-sans font-medium">
                        Click to upload event photos
                      </span>
                      <span className="text-[11px] font-sans opacity-70">Select several to make a carousel</span>
                    </button>
                  )}

                  {isUploading && (
                    <div className="absolute inset-0 z-20 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center gap-1.5 p-3 text-white">
                      <Loader2 size={20} className="animate-spin text-white" />
                      <span className="text-xs font-sans font-medium">{uploadLabel[item.id] || "Uploading photo…"}</span>
                    </div>
                  )}
                </div>

                {/* Carousel photo strip: select, reorder, set cover, add more */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                      Carousel photos{" "}
                      <span className="tabular-nums text-[var(--ink)]">({photos.length})</span>
                      {photos.length > 1 && <span className="opacity-70"> · first photo is the cover</span>}
                    </span>
                    {photos.length > 1 && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={activePhoto === 0 || isUploading}
                          onClick={() => void handleMovePhoto(item, activePhoto, activePhoto - 1)}
                          title="Move photo earlier"
                          className="p-1 rounded-md border border-[var(--line)] text-[var(--ink-soft)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <ChevronLeft size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={activePhoto === photos.length - 1 || isUploading}
                          onClick={() => void handleMovePhoto(item, activePhoto, activePhoto + 1)}
                          title="Move photo later"
                          className="p-1 rounded-md border border-[var(--line)] text-[var(--ink-soft)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer transition-colors"
                        >
                          <ChevronRight size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={activePhoto === 0 || isUploading}
                          onClick={() => void handleMovePhoto(item, activePhoto, 0)}
                          title="Make this the cover photo"
                          className="px-2 py-1 rounded-md border border-[var(--line)] text-[10.5px] font-sans font-medium text-[var(--ink-soft)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer transition-colors inline-flex items-center gap-1"
                        >
                          <Star size={10} />
                          Set cover
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {photos.map((src, i) => (
                      <div key={`${src}-${i}`} className="relative w-16 h-11 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedPhoto((prev) => ({ ...prev, [item.id]: i }))}
                          title={`Photo ${i + 1}${i === 0 ? " (cover)" : ""}`}
                          className={`relative w-full h-full rounded-lg overflow-hidden border-2 transition-colors cursor-pointer ${
                            i === activePhoto ? "border-[var(--blue)]" : "border-transparent hover:border-[var(--line)]"
                          }`}
                        >
                          <img
                            src={getOptimizedImageUrl(src, 160)}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-black/60 text-[9px] font-mono text-white tabular-nums">
                            {i + 1}
                          </span>
                        </button>
                        {/* Delete this photo */}
                        <button
                          type="button"
                          onClick={() => void handleRemovePhoto(item, i)}
                          disabled={isUploading}
                          title={`Delete photo ${i + 1}`}
                          aria-label={`Delete photo ${i + 1}`}
                          className="absolute top-1 right-1 w-[18px] h-[18px] rounded-full bg-black/65 hover:bg-red-500 text-white flex items-center justify-center shadow transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <X size={11} strokeWidth={2.75} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => fileInputRefs.current[item.id]?.click()}
                      disabled={isUploading}
                      title="Add photos to this carousel"
                      className="w-16 h-11 shrink-0 rounded-lg border border-dashed border-[var(--line)] text-[var(--ink-soft)] hover:text-[var(--blue)] hover:border-[var(--blue)] transition-colors cursor-pointer flex items-center justify-center"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </div>

                <input
                  type="file"
                  accept="image/*"
                  multiple
                  ref={(el) => {
                    fileInputRefs.current[item.id] = el;
                  }}
                  onChange={(e) => handleAddFilesSelected(e, item)}
                  className="hidden"
                />
                <input
                  type="file"
                  accept="image/*"
                  ref={(el) => {
                    replaceInputRefs.current[item.id] = el;
                  }}
                  onChange={(e) => handleReplaceFileSelected(e, item)}
                  className="hidden"
                />

                {/* Editable Metadata Fields */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                        Card Title
                      </label>
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => handleFieldChange(item.id, "title", e.target.value)}
                        placeholder="Event or moment title"
                        className="w-full px-3 py-2 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs text-[var(--ink)] font-sans focus:outline-none focus:border-[var(--blue)]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                        Layout Style
                      </label>
                      <select
                        value={item.layout}
                        onChange={(e) =>
                          handleFieldChange(
                            item.id,
                            "layout",
                            e.target.value as CapturedMomentLayout
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs text-[var(--ink)] font-sans focus:outline-none focus:border-[var(--blue)]"
                      >
                        {CAPTURED_LAYOUT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                      Short Caption / Subtitle
                    </label>
                    <input
                      type="text"
                      value={item.subtitle}
                      onChange={(e) => handleFieldChange(item.id, "subtitle", e.target.value)}
                      placeholder="Short subtitle shown on the card"
                      className="w-full px-3 py-2 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs text-[var(--ink)] font-sans focus:outline-none focus:border-[var(--blue)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                      Description / Insight
                    </label>
                    <textarea
                      rows={2}
                      value={item.description}
                      onChange={(e) => handleFieldChange(item.id, "description", e.target.value)}
                      placeholder="Describe the event, insight, or experience..."
                      className="w-full px-3 py-2 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs text-[var(--ink)] font-sans focus:outline-none focus:border-[var(--blue)] resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                        Location
                      </label>
                      <input
                        type="text"
                        value={item.location || ""}
                        onChange={(e) => handleFieldChange(item.id, "location", e.target.value)}
                        placeholder="e.g. Dubai, UAE"
                        className="w-full px-3 py-2 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs text-[var(--ink)] font-sans focus:outline-none focus:border-[var(--blue)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-sans font-medium text-[var(--ink-soft)]">
                        Date / Year
                      </label>
                      <input
                        type="text"
                        value={item.date || ""}
                        onChange={(e) => handleFieldChange(item.id, "date", e.target.value)}
                        placeholder="e.g. 2026"
                        className="w-full px-3 py-2 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs text-[var(--ink)] font-sans focus:outline-none focus:border-[var(--blue)]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="pt-2 flex items-center justify-between gap-2 border-t border-[var(--line)]/60">
                <button
                  type="button"
                  onClick={() => fileInputRefs.current[item.id]?.click()}
                  disabled={isUploading}
                  className="px-3 py-1.5 rounded-lg border border-[var(--line)] text-xs font-sans font-medium text-[var(--ink)] hover:bg-[var(--card)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Add Photos
                </button>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveCardDetails(item)}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--bg)] hover:opacity-90 text-xs font-sans font-semibold transition-opacity cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Check size={12} strokeWidth={2.5} />
                  )}
                  <span>Save Details</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Crop Modal for Uploaded or Existing Moment Photos */}
      {cropTarget && (
        <ThumbnailCropModal
          isOpen={true}
          imageSrc={cropTarget.src}
          fileName={cropTarget.fileName}
          fileType={cropTarget.fileType}
          defaultPresetId={cropTarget.defaultPresetId}
          canSkip={Boolean(cropTarget.originalFile)}
          onCancel={closeCropModal}
          onSkip={
            cropTarget.originalFile
              ? () => {
                  const { itemId, originalFile, replaceIndex } = cropTarget;
                  closeCropModal();
                  if (!originalFile) return;
                  if (replaceIndex === undefined) void addFilesToCard(itemId, [originalFile]);
                  else void replaceFileOnCard(itemId, replaceIndex, originalFile);
                }
              : undefined
          }
          onConfirm={async (croppedFile) => {
            const { itemId, replaceIndex } = cropTarget;
            closeCropModal();
            if (replaceIndex === undefined) await addFilesToCard(itemId, [croppedFile]);
            else await replaceFileOnCard(itemId, replaceIndex, croppedFile);
          }}
        />
      )}
    </div>
  );
}
