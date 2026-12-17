import React, { useState, useEffect } from "react";
import { CloudUpload, RefreshCw, AlertTriangle, CheckCircle } from "lucide-react";
import {
  fetchImageKitConfig,
  listImageKitFiles,
  type ImageKitConfig,
} from "../../utils/imagekit";

interface ImageKitStatusPanelProps {
  showToast: (message: string, type?: "success" | "error") => void;
}

const ImageKitStatusPanel: React.FC<ImageKitStatusPanelProps> = ({ showToast }) => {
  const [config, setConfig] = useState<ImageKitConfig | null>(null);
  const [fileCount, setFileCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const isLocalHost =
    typeof window !== "undefined" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);

  const refreshStatus = async (silent = false) => {
    setIsLoading(true);
    try {
      const cfg = await fetchImageKitConfig(true);
      setConfig(cfg);
      if (cfg.configured) {
        const files = await listImageKitFiles();
        setFileCount(files.length);
        if (!silent) {
          showToast(`ImageKit connected (${files.length} files stored).`);
        }
      } else {
        setFileCount(null);
        if (!silent) {
          showToast("ImageKit server secrets are not configured yet.", "error");
        }
      }
    } catch (err: any) {
      if (!silent) {
        showToast(err?.message || "Could not verify ImageKit status.", "error");
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refreshStatus(true);
  }, []);

  return (
    <div
      className="bg-[var(--card)] p-6 sm:p-8 rounded-2xl border border-[var(--line)] shadow-xs space-y-5"
      id="admin-imagekit-status-section"
    >
      <div className="pb-4 border-b border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-lg font-sans font-semibold tracking-tight text-[var(--ink)] flex items-center gap-2.5">
            <CloudUpload size={20} className="text-[var(--blue)]" />
            <span>ImageKit Media Storage</span>
          </h3>
          <p className="text-xs font-sans text-[var(--ink-soft)]">
            All portfolio images, videos, audio clips, and resume PDFs are stored and optimized via ImageKit.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshStatus(false)}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] hover:border-[var(--ink)]/30 text-xs font-sans font-medium text-[var(--ink)] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw size={14} className={isLoading ? "animate-spin" : ""} />
          <span>Refresh Status</span>
        </button>
      </div>

      {!isLoading && !config?.configured ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs font-sans text-[var(--ink)]">
            <p className="font-semibold">ImageKit keys not found on this server</p>
            <p className="text-[var(--ink-soft)] leading-relaxed">
              Set <code className="font-mono text-[11px] text-[var(--ink)]">IMAGEKIT_URL_ENDPOINT</code>,{" "}
              <code className="font-mono text-[11px] text-[var(--ink)]">IMAGEKIT_PUBLIC_KEY</code>, and{" "}
              <code className="font-mono text-[11px] text-[var(--ink)]">IMAGEKIT_PRIVATE_KEY</code>{" "}
              {isLocalHost ? (
                <>
                  in the project&apos;s <code className="font-mono text-[11px] text-[var(--ink)]">.env</code> file, then
                  restart <code className="font-mono text-[11px] text-[var(--ink)]">npm run dev</code> and click Refresh
                  Status.
                </>
              ) : (
                <>
                  in <strong>Vercel → Settings → Environment Variables</strong> (for this deployment&apos;s environment,
                  Production or Preview), redeploy, then click Refresh Status.
                </>
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4">
            <p className="text-[11px] font-sans text-[var(--ink-soft)]">Connection</p>
            <p className="mt-1 text-sm font-sans font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle size={14} />
              <span>{isLoading ? "Checking..." : "Connected"}</span>
            </p>
          </div>

          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4">
            <p className="text-[11px] font-sans text-[var(--ink-soft)]">CDN Endpoint</p>
            <p
              className="mt-1 text-xs font-mono font-medium text-[var(--ink)] truncate"
              title={config?.urlEndpoint || ""}
            >
              {config?.urlEndpoint ? config.urlEndpoint.replace(/^https?:\/\//, "") : "—"}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-4">
            <p className="text-[11px] font-sans text-[var(--ink-soft)]">Stored Assets</p>
            <p className="mt-1 text-xl font-sans font-semibold text-[var(--ink)] tabular-nums">
              {fileCount !== null ? fileCount : "—"}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageKitStatusPanel;
