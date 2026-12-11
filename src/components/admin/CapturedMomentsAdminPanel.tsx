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
} from "lucide-react";
import { getOptimizedImageUrl } from "../../utils/imagekit";
import ThumbnailCropModal from "./ThumbnailCropModal";
import {
  capturedMomentsService,
  CapturedMomentItem,
  CapturedMomentLayout,
  CAPTURED_LAYOUT_OPTIONS,
} from "../../services/capturedMomentsService";

interface CapturedMomentsAdminPanelProps {
  showToast: (message: string, type?: "success" | "error") => void;
}

interface CropTarget {
  itemId: string;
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
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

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

  const uploadFileToCard = async (itemId: string, file: File) => {
    setUploadingMap((prev) => ({ ...prev, [itemId]: true }));
    try {
      await capturedMomentsService.uploadItemPhoto(itemId, file);
      setItems(capturedMomentsService.getItems());
      showToast("Moment photo uploaded and synced!", "success");
    } catch (err: any) {
      showToast(err?.message || "Failed to upload photo", "error");
    } finally {
      setUploadingMap((prev) => ({ ...prev, [itemId]: false }));
      const inputEl = fileInputRefs.current[itemId];
      if (inputEl) inputEl.value = "";
    }
  };

  const handleFileSelected = (
    e: React.ChangeEvent<HTMLInputElement>,
    item: CapturedMomentItem
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif")) {
      void uploadFileToCard(item.id, file);
      return;
    }

    setCropTarget({
      itemId: item.id,
      src: URL.createObjectURL(file),
      fileName: file.name,
      fileType: file.type || "image/jpeg",
      originalFile: file,
      revokeOnClose: true,
      defaultPresetId: getDefaultPresetForLayout(item.layout),
    });

    if (e.target) e.target.value = "";
  };

  const handleOpenRecrop = (item: CapturedMomentItem) => {
    if (!item.imageUrl || uploadingMap[item.id]) return;
    setCropTarget({
      itemId: item.id,
      src: item.imageUrl,
      fileName: `${item.id}.jpg`,
      fileType: item.imageUrl.toLowerCase().includes(".png") ? "image/png" : "image/jpeg",
      revokeOnClose: false,
      defaultPresetId: getDefaultPresetForLayout(item.layout),
    });
  };

  const handleResetPhoto = async (itemId: string) => {
    setUploadingMap((prev) => ({ ...prev, [itemId]: true }));
    try {
      const updated = await capturedMomentsService.resetItemPhoto(itemId);
      setItems(updated);
      showToast("Photo reset to default", "success");
    } catch {
      showToast("Could not reset photo", "error");
    } finally {
      setUploadingMap((prev) => ({ ...prev, [itemId]: false }));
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
            Upload photos, crop to fit, and edit titles or descriptions for the &quot;Captured Along the Way&quot; section on the Home page.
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

                {/* Image Preview & Upload Controls */}
                <div className="aspect-[16/10] w-full rounded-xl overflow-hidden bg-[var(--card)] border border-[var(--line)] relative group flex items-center justify-center">
                  {item.imageUrl ? (
                    <>
                      <img
                        src={getOptimizedImageUrl(item.imageUrl, 700)}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 flex-wrap p-3">
                        <button
                          type="button"
                          onClick={() => fileInputRefs.current[item.id]?.click()}
                          disabled={isUploading}
                          className="px-3 py-1.5 rounded-lg bg-white text-neutral-900 hover:bg-neutral-100 text-xs font-sans font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow whitespace-nowrap"
                        >
                          <RefreshCw size={12} />
                          <span>Replace Photo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenRecrop(item)}
                          disabled={isUploading}
                          className="px-3 py-1.5 rounded-lg bg-white/90 text-neutral-900 hover:bg-white text-xs font-sans font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow whitespace-nowrap"
                        >
                          <Crop size={12} />
                          <span>Crop</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResetPhoto(item.id)}
                          disabled={isUploading}
                          title="Reset to default photo"
                          className="p-1.5 rounded-lg bg-neutral-800/90 hover:bg-neutral-700 text-white text-xs transition-colors cursor-pointer shadow"
                        >
                          <RotateCcw size={13} />
                        </button>
                      </div>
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
                        Click to upload event photo
                      </span>
                    </button>
                  )}

                  {isUploading && (
                    <div className="absolute inset-0 z-20 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center gap-1.5 p-3 text-white">
                      <Loader2 size={20} className="animate-spin text-white" />
                      <span className="text-xs font-sans font-medium">Uploading photo…</span>
                    </div>
                  )}
                </div>

                <input
                  type="file"
                  accept="image/*"
                  ref={(el) => {
                    fileInputRefs.current[item.id] = el;
                  }}
                  onChange={(e) => handleFileSelected(e, item)}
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
                  Upload Image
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
                  const { itemId, originalFile } = cropTarget;
                  closeCropModal();
                  if (originalFile) void uploadFileToCard(itemId, originalFile);
                }
              : undefined
          }
          onConfirm={async (croppedFile) => {
            const { itemId } = cropTarget;
            closeCropModal();
            await uploadFileToCard(itemId, croppedFile);
          }}
        />
      )}
    </div>
  );
}
