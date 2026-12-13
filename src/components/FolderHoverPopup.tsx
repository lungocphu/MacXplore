import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FileText, HardDrive, Loader2 } from "lucide-react";
import {
  tauriApi,
  type FileEntry,
  type FilePreview,
  type FolderStats,
} from "../lib/tauriApi";
import {
  formatFileSize,
  formatModifiedDate,
  getFileTypeLabel,
} from "../lib/format";
import { FileIcon, isImageEntry } from "./FileIcon";
import { getFolderColor } from "../lib/folderColors";

interface CachedStats {
  stats: FolderStats;
  cachedAt: number;
  mtime: number;
}

interface CachedPreview {
  imageSrc: string | null;
  textPreview: FilePreview | null;
  cachedAt: number;
  mtime: number;
}

const CACHE_TTL_MS = 60_000;
const statsCache = new Map<string, CachedStats>();
const filePreviewCache = new Map<string, CachedPreview>();

const TEXT_PREVIEW_EXTS = new Set([
  "txt",
  "md",
  "markdown",
  "log",
  "csv",
  "tsv",
  "json",
  "jsonc",
  "yaml",
  "yml",
  "toml",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "sass",
  "less",
  "js",
  "jsx",
  "ts",
  "tsx",
  "mjs",
  "cjs",
  "py",
  "rs",
  "go",
  "java",
  "c",
  "cpp",
  "cc",
  "h",
  "hpp",
  "cs",
  "swift",
  "kt",
  "rb",
  "php",
  "sh",
  "zsh",
  "bash",
  "sql",
  "ini",
  "cfg",
  "conf",
  "env",
  "gitignore",
  "dockerfile",
]);

export interface FolderHoverTarget {
  entry: FileEntry;
  x: number;
  y: number;
}

interface FolderHoverPopupProps {
  target: FolderHoverTarget | null;
}

export function FolderHoverPopup({ target }: FolderHoverPopupProps) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const [stats, setStats] = useState<FolderStats | null>(null);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<FilePreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFolderEntry =
    target !== null &&
    target.entry.is_dir &&
    !target.entry.name.toLowerCase().endsWith(".app");

  useEffect(() => {
    if (!target) {
      setStats(null);
      setImageSrc(null);
      setTextPreview(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    const { entry } = target;
    const { path, modified_timestamp } = entry;
    const now = Date.now();

    if (isFolderEntry) {
      setImageSrc(null);
      setTextPreview(null);
      const cached = statsCache.get(path);
      if (
        cached &&
        cached.mtime === modified_timestamp &&
        now - cached.cachedAt < CACHE_TTL_MS
      ) {
        setStats(cached.stats);
        setIsLoading(false);
        setError(null);
        return;
      }

      let cancelled = false;
      setStats(null);
      setError(null);
      setIsLoading(true);

      tauriApi
        .getFolderStats(path)
        .then((result) => {
          if (cancelled) return;
          statsCache.set(path, {
            stats: result,
            cachedAt: Date.now(),
            mtime: modified_timestamp,
          });
          setStats(result);
          setIsLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(String(err));
          setIsLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }

    // File preview (image thumbnail or text snippet)
    setStats(null);
    setError(null);

    if (entry.is_dir) {
      setImageSrc(null);
      setTextPreview(null);
      setIsLoading(false);
      return;
    }

    const isImg = isImageEntry(entry);
    const ext = entry.extension.toLowerCase();
    const isTextCandidate =
      TEXT_PREVIEW_EXTS.has(ext) || (!ext && entry.size > 0 && entry.size <= 262_144);

    if (!isImg && !isTextCandidate) {
      setImageSrc(null);
      setTextPreview(null);
      setIsLoading(false);
      return;
    }

    const cachedFile = filePreviewCache.get(path);
    if (
      cachedFile &&
      cachedFile.mtime === modified_timestamp &&
      now - cachedFile.cachedAt < CACHE_TTL_MS
    ) {
      setImageSrc(cachedFile.imageSrc);
      setTextPreview(cachedFile.textPreview);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setImageSrc(null);
    setTextPreview(null);
    setIsLoading(true);

    if (isImg) {
      tauriApi
        .getImageThumbnail(path, 320)
        .then((dataUrl) => {
          if (cancelled) return;
          filePreviewCache.set(path, {
            imageSrc: dataUrl,
            textPreview: null,
            cachedAt: Date.now(),
            mtime: modified_timestamp,
          });
          setImageSrc(dataUrl);
          setIsLoading(false);
        })
        .catch(() => {
          if (cancelled) return;
          setIsLoading(false);
        });
    } else {
      tauriApi
        .getFilePreview(path)
        .then((preview) => {
          if (cancelled) return;
          filePreviewCache.set(path, {
            imageSrc: null,
            textPreview: preview,
            cachedAt: Date.now(),
            mtime: modified_timestamp,
          });
          setTextPreview(preview);
          setIsLoading(false);
        })
        .catch(() => {
          if (cancelled) return;
          setIsLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [target?.entry.path, target?.entry.modified_timestamp, isFolderEntry]);

  useLayoutEffect(() => {
    if (!target) return;
    const el = popupRef.current;
    const width = el?.offsetWidth ?? 276;
    const height = el?.offsetHeight ?? 140;
    const padding = 10;
    const offsetX = 14;
    const offsetY = 18;

    let left = target.x + offsetX;
    if (left + width > window.innerWidth - padding) {
      left = Math.max(padding, target.x - width - 10);
    }

    let top = target.y + offsetY;
    if (top + height > window.innerHeight - padding) {
      top = Math.max(padding, target.y - height - 10);
    }

    setPosition({ left, top });
  }, [target, stats, imageSrc, textPreview, isLoading]);

  if (!target) return null;

  const { entry } = target;

  const formatContents = (s: FolderStats) => {
    if (s.file_count === 0 && s.folder_count === 0) {
      return "Empty folder";
    }
    const parts: string[] = [];
    if (s.file_count > 0) {
      parts.push(
        `${s.file_count.toLocaleString()}${s.truncated ? "+" : ""} ${
          s.file_count === 1 ? "file" : "files"
        }`
      );
    }
    if (s.folder_count > 0) {
      parts.push(
        `${s.folder_count.toLocaleString()}${s.truncated ? "+" : ""} ${
          s.folder_count === 1 ? "folder" : "folders"
        }`
      );
    }
    return parts.join(", ");
  };

  return (
    <div
      ref={popupRef}
      role="tooltip"
      style={{ left: position.left, top: position.top }}
      className="pointer-events-none fixed z-40 w-[276px] rounded-[8px] border border-black/[0.1] bg-white/95 px-3 py-2.5 text-[12px] text-[#1f1f1f] shadow-[0_8px_28px_rgba(0,0,0,0.16)] backdrop-blur-xl select-none dark:border-white/[0.12] dark:bg-[#2b2b2b]/95 dark:text-[#f0f0f0] dark:shadow-[0_10px_32px_rgba(0,0,0,0.5)]"
    >
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-black/[0.07] pb-1.5 dark:border-white/[0.08]">
        <FileIcon
          entry={entry}
          size={16}
          colorId={isFolderEntry ? getFolderColor(entry.path) : undefined}
        />
        <span className="min-w-0 flex-1 truncate font-semibold">
          {entry.name}
        </span>
      </div>

      {/* Image / Text Preview for Files */}
      {!isFolderEntry && (
        <>
          {isLoading && (
            <div className="mt-2 flex items-center justify-center gap-1.5 rounded-[5px] bg-black/[0.03] py-4 text-[11.5px] text-neutral-400 dark:bg-white/[0.04] dark:text-neutral-500">
              <Loader2 size={13} className="animate-spin" />
              <span>Loading preview...</span>
            </div>
          )}

          {!isLoading && imageSrc && (
            <div className="mt-2 flex items-center justify-center overflow-hidden rounded-[6px] border border-black/[0.06] bg-black/[0.025] p-1 dark:border-white/[0.08] dark:bg-white/[0.03]">
              <img
                src={imageSrc}
                alt={entry.name}
                className="max-h-[168px] w-full rounded-[4px] object-contain"
              />
            </div>
          )}

          {!isLoading &&
            textPreview?.kind === "text" &&
            textPreview.text_snippet !== null && (
              <div className="mt-2 overflow-hidden rounded-[6px] border border-black/[0.06] bg-black/[0.03] p-2 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <pre className="max-h-[132px] overflow-hidden whitespace-pre-wrap break-words font-mono text-[10.5px] leading-[1.42] text-[#2a2a2a] dark:text-[#dcdcdc]">
                  {textPreview.text_snippet.length > 0
                    ? textPreview.text_snippet
                    : "(Empty file)"}
                  {textPreview.truncated ? "\n…" : ""}
                </pre>
              </div>
            )}
        </>
      )}

      {/* Stats / Metadata Body */}
      <div className="mt-1.5 space-y-1 text-[11.5px]">
        {isFolderEntry ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                <HardDrive size={11} className="shrink-0" />
                <span>Size</span>
              </span>
              {isLoading ? (
                <span className="flex items-center gap-1.5 text-neutral-400 dark:text-neutral-500">
                  <Loader2 size={11} className="animate-spin" />
                  <span>Calculating...</span>
                </span>
              ) : error ? (
                <span className="text-amber-600 dark:text-amber-400">
                  Unavailable
                </span>
              ) : stats ? (
                <span className="font-semibold tabular-nums text-[#0067c0] dark:text-[#60cdff]">
                  {stats.truncated ? "> " : ""}
                  {formatFileSize(stats.total_size)}
                </span>
              ) : null}
            </div>

            {!isLoading && stats && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">
                  Contains
                </span>
                <span className="truncate text-right text-[#2c2c2c] dark:text-[#dcdcdc]">
                  {formatContents(stats)}
                </span>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                <FileText size={11} className="shrink-0" />
                <span>Type</span>
              </span>
              <span className="truncate text-right text-[#2c2c2c] dark:text-[#dcdcdc]">
                {getFileTypeLabel(entry)}
              </span>
            </div>
            {!entry.is_dir && (
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                  <HardDrive size={11} className="shrink-0" />
                  <span>Size</span>
                </span>
                <span className="font-semibold tabular-nums text-[#0067c0] dark:text-[#60cdff]">
                  {formatFileSize(entry.size)}
                </span>
              </div>
            )}
          </>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-neutral-500 dark:text-neutral-400">
            Modified
          </span>
          <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
            {formatModifiedDate(entry.modified_timestamp)}
          </span>
        </div>
      </div>
    </div>
  );
}
