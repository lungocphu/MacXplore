import { useEffect, useState } from "react";
import {
  AppWindow,
  Cloud,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
} from "lucide-react";
import { tauriApi, type FileEntry } from "../lib/tauriApi";
import {
  resolveFolderColor,
  type FolderColorDef,
} from "../lib/folderColors";

const IMAGE_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "heic",
  "heif",
  "bmp",
  "ico",
  "tiff",
  "tif",
  "avif",
]);
const VIDEO_EXTS = new Set(["mp4", "mov", "mkv", "webm", "avi", "m4v"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "flac", "m4a", "ogg", "aac"]);
const ARCHIVE_EXTS = new Set([
  "zip",
  "tar",
  "gz",
  "bz2",
  "xz",
  "rar",
  "7z",
  "dmg",
  "pkg",
]);
const CODE_EXTS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "rs",
  "py",
  "go",
  "java",
  "c",
  "cpp",
  "h",
  "hpp",
  "swift",
  "kt",
  "rb",
  "php",
  "html",
  "css",
  "scss",
  "json",
  "toml",
  "yaml",
  "yml",
  "xml",
  "sh",
  "zsh",
  "sql",
]);
const SHEET_EXTS = new Set([
  "gsheet",
  "xls",
  "xlsx",
  "xlsm",
  "xlsb",
  "ods",
  "csv",
  "tsv",
  "numbers",
]);
const PRESENTATION_EXTS = new Set([
  "ppt",
  "pptx",
  "pptm",
  "pps",
  "ppsx",
  "pot",
  "potx",
  "odp",
  "key",
]);
const DOC_EXTS = new Set(["pdf", "doc", "docx", "txt", "md", "rtf", "pages"]);

const GOOGLE_DOC_EXTS = new Set(["gdoc"]);
const GOOGLE_SLIDE_EXTS = new Set(["gslides", "gslide"]);
const GOOGLE_FORM_EXTS = new Set(["gform"]);
const GOOGLE_DRAW_EXTS = new Set(["gdraw", "jam"]);
const GOOGLE_OTHER_EXTS = new Set(["gsite", "gscript", "gmap"]);

/**
 * Shared Google Workspace document silhouette (rounded body + folded top-right corner).
 */
function GoogleWorkspaceShell({
  size,
  colorClass,
  className = "",
  children,
}: {
  size: number;
  colorClass: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${colorClass} ${className}`}
    >
      {/* Document body */}
      <path
        d="M5.75 2.25H14.5L19.5 7.25V20C19.5 20.9665 18.7165 21.75 17.75 21.75H5.75C4.7835 21.75 4 20.9665 4 20V4C4 3.0335 4.7835 2.25 5.75 2.25Z"
        fill="currentColor"
      />
      {/* Folded corner */}
      <path
        d="M14.5 2.25V7.25H19.5L14.5 2.25Z"
        fill="#FFFFFF"
        fillOpacity="0.38"
      />
      {children}
    </svg>
  );
}

/**
 * Google Docs icon: signature blue body with crisp white text lines.
 */
function GoogleDocFileIcon({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  return (
    <GoogleWorkspaceShell
      size={size}
      colorClass="text-[#4285F4] dark:text-[#60A5FA]"
      className={className}
    >
      <path
        d="M7.5 11.25H16M7.5 14.25H16M7.5 17.25H13"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </GoogleWorkspaceShell>
  );
}

/**
 * Google Sheets-inspired document icon with signature green body, folded corner, and crisp white spreadsheet grid.
 */
function GoogleSheetFileIcon({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  return (
    <GoogleWorkspaceShell
      size={size}
      colorClass="text-[#0F9D58] dark:text-[#34D399]"
      className={className}
    >
      {/* White spreadsheet grid */}
      <rect
        x="7.25"
        y="10.25"
        width="9"
        height="7.5"
        rx="0.9"
        stroke="#FFFFFF"
        strokeWidth="1.4"
      />
      <path
        d="M7.25 13.5H16.25M11.25 10.25V17.75"
        stroke="#FFFFFF"
        strokeWidth="1.35"
      />
    </GoogleWorkspaceShell>
  );
}

/**
 * Google Slides icon: signature amber/yellow body with crisp white slide frame.
 */
function GoogleSlidesFileIcon({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  return (
    <GoogleWorkspaceShell
      size={size}
      colorClass="text-[#F4B400] dark:text-[#FBBF24]"
      className={className}
    >
      <rect
        x="7"
        y="10.5"
        width="9.5"
        height="7"
        rx="1.1"
        stroke="#FFFFFF"
        strokeWidth="1.45"
      />
      <rect
        x="8.75"
        y="12.25"
        width="6"
        height="3.5"
        rx="0.5"
        fill="#FFFFFF"
        fillOpacity="0.9"
      />
    </GoogleWorkspaceShell>
  );
}

/**
 * Google Forms icon: signature purple body with bulleted form lines.
 */
function GoogleFormFileIcon({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  return (
    <GoogleWorkspaceShell
      size={size}
      colorClass="text-[#7248B9] dark:text-[#A78BFA]"
      className={className}
    >
      <circle cx="8" cy="11.5" r="0.9" fill="#FFFFFF" />
      <circle cx="8" cy="14.25" r="0.9" fill="#FFFFFF" />
      <circle cx="8" cy="17" r="0.9" fill="#FFFFFF" />
      <path
        d="M10.5 11.5H15.75M10.5 14.25H15.75M10.5 17H14.5"
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </GoogleWorkspaceShell>
  );
}

/**
 * Google Drawings / Jamboard icon: signature red body with geometric shapes.
 */
function GoogleDrawFileIcon({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  return (
    <GoogleWorkspaceShell
      size={size}
      colorClass="text-[#DB4437] dark:text-[#F87171]"
      className={className}
    >
      <circle
        cx="10.25"
        cy="13"
        r="2.5"
        fill="#FFFFFF"
        fillOpacity="0.9"
      />
      <rect
        x="10.5"
        y="13"
        width="5"
        height="4.75"
        rx="0.6"
        stroke="#FFFFFF"
        strokeWidth="1.35"
      />
    </GoogleWorkspaceShell>
  );
}

/**
 * Microsoft 365 PowerPoint-inspired document icon with crisp orange border and "P" badge.
 */
function PowerPointFileIcon({
  size,
  className = "",
}: {
  size: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 text-[#D83B01] dark:text-[#FF7A45] ${className}`}
    >
      {/* Document body with orange MS 365 border */}
      <path
        d="M6.5 2.5H15L20 7.5V20C20 20.8284 19.3284 21.5 18.5 21.5H6.5C5.67157 21.5 5 20.8284 5 20V4C5 3.17157 5.67157 2.5 6.5 2.5Z"
        fill="currentColor"
        fillOpacity="0.1"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Folded corner */}
      <path
        d="M14.75 2.5V7.75H20"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Subtle slide lines on right side */}
      <path
        d="M13.5 12.25H17.25M13.5 15.25H17.25M13.5 18.25H16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
      {/* MS 365 signature floating orange "P" tile */}
      <rect
        x="1.5"
        y="9.25"
        width="10.25"
        height="10.25"
        rx="2.2"
        fill="currentColor"
      />
      <path
        d="M4.85 17.2V11.6H7.15C8.35 11.6 9.1 12.28 9.1 13.38C9.1 14.48 8.35 15.16 7.15 15.16H6.1V17.2H4.85ZM6.1 14.12H6.98C7.55 14.12 7.86 13.84 7.86 13.38C7.86 12.92 7.55 12.64 6.98 12.64H6.1V14.12Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * Custom folder SVG with a thin, airy border stroke and configurable fill.
 * Replaces the lucide Folder component for per-folder color support.
 */
export function FolderSvgIcon({
  size,
  color,
  className = "",
}: {
  size: number;
  color?: FolderColorDef;
  className?: string;
}) {
  const isDark =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("dark");

  const def = color ?? resolveFolderColor("amber");
  const fill = isDark ? def.fillDark : def.fill;
  const stroke = isDark ? def.strokeDark : def.stroke;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Folder back */}
      <path
        d="M2 6.5C2 5.67 2.67 5 3.5 5H9.38L11.38 7H20.5C21.33 7 22 7.67 22 8.5V18.5C22 19.33 21.33 20 20.5 20H3.5C2.67 20 2 19.33 2 18.5V6.5Z"
        fill={fill}
        fillOpacity="0.92"
        stroke={stroke}
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      {/* Tab notch */}
      <path
        d="M2 8.5H22"
        stroke={stroke}
        strokeWidth="1.0"
        strokeOpacity="0.45"
      />
    </svg>
  );
}

/**
 * Provider-specific icon for Cloud Drives (Google Drive, OneDrive, iCloud Drive).
 */
export function CloudDriveIcon({
  provider,
  name,
  size = 15,
  className = "",
}: {
  provider?: string;
  name?: string;
  size?: number;
  className?: string;
}) {
  const key = `${provider ?? ""} ${name ?? ""}`.toLowerCase();

  if (key.includes("google")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        {/* Left green ribbon */}
        <path
          d="M8.7 3.5L2.3 14.6L5.5 20.1L11.9 9L8.7 3.5Z"
          fill="#00AC47"
        />
        {/* Right yellow ribbon */}
        <path
          d="M15.3 3.5H8.7L15.1 14.6H21.7L15.3 3.5Z"
          fill="#FFBA00"
        />
        {/* Bottom blue ribbon */}
        <path
          d="M5.5 20.1H18.5L21.7 14.6H8.7L5.5 20.1Z"
          fill="#0066DA"
        />
        {/* Subtle red/orange overlap accent */}
        <path
          d="M15.1 14.6L11.9 9L8.7 14.6H15.1Z"
          fill="#EA4335"
          fillOpacity="0.85"
        />
      </svg>
    );
  }

  if (key.includes("onedrive")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        {/* Back darker blue cloud */}
        <path
          d="M10.2 6.5C13.1 6.5 15.5 8.5 16.1 11.2C16.5 11.1 16.9 11 17.4 11C19.9 11 22 13 22 15.5C22 18 19.9 20 17.4 20H7.2C4.3 20 2 17.7 2 14.8C2 12.2 3.9 10 6.4 9.7C7.3 7.8 8.6 6.5 10.2 6.5Z"
          fill="#0364B8"
        />
        {/* Middle Microsoft blue */}
        <path
          d="M14.2 10.8C13.6 8.3 11.4 6.5 8.8 6.5C5.7 6.5 3.2 9 3.2 12.1C3.2 12.3 3.2 12.5 3.3 12.7C2.5 13.4 2 14.4 2 15.6C2 18 4 20 6.4 20H16.8C19.1 20 21 18.1 21 15.8C21 13.6 19.3 11.8 17.1 11.6C16.2 11.1 15.2 10.8 14.2 10.8Z"
          fill="#0078D4"
        />
        {/* Front bright sky-blue cloud highlight */}
        <path
          d="M17.5 12.2C17.1 12.2 16.8 12.2 16.5 12.3C15.8 10.7 14.2 9.6 12.3 9.6C9.8 9.6 7.8 11.6 7.8 14.1C7.8 14.3 7.8 14.5 7.9 14.7C6.6 15 5.6 16.2 5.6 17.6C5.6 19 6.7 20 8.1 20H17.5C19.7 20 21.5 18.2 21.5 16C21.5 13.9 19.7 12.2 17.5 12.2Z"
          fill="#28A8EA"
        />
      </svg>
    );
  }

  if (key.includes("icloud")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path
          d="M6.8 19.2H17.6C20 19.2 22 17.3 22 14.9C22 12.7 20.3 10.9 18.1 10.7C17.4 7.4 14.5 5 11 5C7.1 5 4 8.1 4 12C4 12.2 4 12.4 4.1 12.6C2.8 13.2 2 14.5 2 16C2 17.8 3.5 19.2 5.3 19.2H6.8Z"
          fill="#38BDF8"
          stroke="#0284C7"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M7.5 15.8H16.8"
          stroke="#FFFFFF"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />
      </svg>
    );
  }

  return (
    <Cloud
      size={size}
      className={`shrink-0 text-sky-500 dark:text-sky-400 ${className}`}
    />
  );
}

export function isImageEntry(entry: FileEntry): boolean {
  if (entry.is_dir) return false;
  return IMAGE_EXTS.has(entry.extension.toLowerCase());
}

// Bounded in-memory thumbnail cache with concurrency throttling for smooth virtual scrolling
const MAX_THUMBNAIL_CACHE = 240;
const MAX_CONCURRENT_THUMBNAILS = 6;
const thumbnailCache = new Map<string, string | null>();
const inFlightThumbnails = new Map<string, Promise<string | null>>();

let activeThumbnailJobs = 0;
const thumbnailQueue: Array<() => void> = [];

function runWithThumbnailSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeThumbnailJobs += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeThumbnailJobs -= 1;
          const next = thumbnailQueue.shift();
          if (next) next();
        });
    };

    if (activeThumbnailJobs < MAX_CONCURRENT_THUMBNAILS) {
      start();
    } else {
      thumbnailQueue.push(start);
    }
  });
}

function setThumbnailCache(key: string, value: string | null) {
  if (thumbnailCache.has(key)) {
    thumbnailCache.delete(key);
  } else if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE) {
    const oldestKey = thumbnailCache.keys().next().value;
    if (oldestKey !== undefined) {
      thumbnailCache.delete(oldestKey);
    }
  }
  thumbnailCache.set(key, value);
}

function loadThumbnail(entry: FileEntry, maxSize: number): Promise<string | null> {
  const key = `${entry.path}:${entry.modified_timestamp}:${maxSize}`;
  if (thumbnailCache.has(key)) {
    return Promise.resolve(thumbnailCache.get(key) ?? null);
  }
  const existing = inFlightThumbnails.get(key);
  if (existing) {
    return existing;
  }

  const promise = runWithThumbnailSlot(async () => {
    try {
      const dataUrl = await tauriApi.getImageThumbnail(entry.path, maxSize);
      setThumbnailCache(key, dataUrl);
      return dataUrl;
    } catch {
      setThumbnailCache(key, null);
      return null;
    } finally {
      inFlightThumbnails.delete(key);
    }
  });

  inFlightThumbnails.set(key, promise);
  return promise;
}

interface FileIconProps {
  entry: FileEntry;
  size?: number;
  className?: string;
  /** colorId from folderColors — only applied to folder entries */
  colorId?: string;
}

export function FileIcon({ entry, size = 18, className = "", colorId }: FileIconProps) {
  if (entry.is_dir) {
    const lowerName = entry.name.toLowerCase();
    if (lowerName.endsWith(".app")) {
      if (lowerName.includes("sheet")) {
        return <GoogleSheetFileIcon size={size} className={className} />;
      }
      if (lowerName.includes("slide")) {
        return <GoogleSlidesFileIcon size={size} className={className} />;
      }
      if (lowerName.includes("google") && lowerName.includes("doc")) {
        return <GoogleDocFileIcon size={size} className={className} />;
      }
      return (
        <AppWindow
          size={size}
          className={`shrink-0 text-sky-500 dark:text-sky-400 ${className}`}
        />
      );
    }
    const color = resolveFolderColor(colorId);
    return <FolderSvgIcon size={size} color={color} className={className} />;
  }

  const ext = entry.extension.toLowerCase();

  if (IMAGE_EXTS.has(ext)) {
    return (
      <FileImage
        size={size}
        className={`shrink-0 text-emerald-600 dark:text-emerald-400 ${className}`}
      />
    );
  }
  if (VIDEO_EXTS.has(ext)) {
    return (
      <FileVideo
        size={size}
        className={`shrink-0 text-purple-600 dark:text-purple-400 ${className}`}
      />
    );
  }
  if (AUDIO_EXTS.has(ext)) {
    return (
      <FileAudio
        size={size}
        className={`shrink-0 text-pink-600 dark:text-pink-400 ${className}`}
      />
    );
  }
  if (ARCHIVE_EXTS.has(ext)) {
    return (
      <FileArchive
        size={size}
        className={`shrink-0 text-amber-600 dark:text-amber-400 ${className}`}
      />
    );
  }
  if (CODE_EXTS.has(ext)) {
    return (
      <FileCode2
        size={size}
        className={`shrink-0 text-sky-600 dark:text-sky-400 ${className}`}
      />
    );
  }
  if (GOOGLE_DOC_EXTS.has(ext)) {
    return <GoogleDocFileIcon size={size} className={className} />;
  }
  if (GOOGLE_SLIDE_EXTS.has(ext)) {
    return <GoogleSlidesFileIcon size={size} className={className} />;
  }
  if (GOOGLE_FORM_EXTS.has(ext)) {
    return <GoogleFormFileIcon size={size} className={className} />;
  }
  if (GOOGLE_DRAW_EXTS.has(ext)) {
    return <GoogleDrawFileIcon size={size} className={className} />;
  }
  if (GOOGLE_OTHER_EXTS.has(ext)) {
    return <GoogleDocFileIcon size={size} className={className} />;
  }
  if (SHEET_EXTS.has(ext)) {
    return <GoogleSheetFileIcon size={size} className={className} />;
  }
  if (PRESENTATION_EXTS.has(ext)) {
    return <PowerPointFileIcon size={size} className={className} />;
  }
  if (DOC_EXTS.has(ext)) {
    const color =
      ext === "pdf"
        ? "text-rose-600 dark:text-rose-400"
        : "text-blue-600 dark:text-blue-400";
    return <FileText size={size} className={`shrink-0 ${color} ${className}`} />;
  }

  return (
    <File
      size={size}
      className={`shrink-0 text-neutral-500 dark:text-neutral-400 ${className}`}
    />
  );
}

interface FileThumbnailProps {
  entry: FileEntry;
  iconSize?: number;
  maxThumbSize?: number;
  className?: string;
  colorId?: string;
}

export function FileThumbnail({
  entry,
  iconSize = 60,
  maxThumbSize = 240,
  className = "h-[88px] w-[112px]",
  colorId,
}: FileThumbnailProps) {
  const isImage = isImageEntry(entry);
  const cacheKey = `${entry.path}:${entry.modified_timestamp}:${maxThumbSize}`;

  const [src, setSrc] = useState<string | null>(() =>
    isImage && thumbnailCache.has(cacheKey)
      ? (thumbnailCache.get(cacheKey) ?? null)
      : null
  );
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
    if (!isImage) {
      setSrc(null);
      return;
    }

    if (thumbnailCache.has(cacheKey)) {
      setSrc(thumbnailCache.get(cacheKey) ?? null);
      return;
    }

    let cancelled = false;
    setSrc(null);
    void loadThumbnail(entry, maxThumbSize).then((dataUrl) => {
      if (!cancelled) {
        setSrc(dataUrl);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isImage, cacheKey, entry, maxThumbSize]);

  if (isImage && src && !imgError) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-black/[0.03] p-1 dark:bg-white/[0.04] ${className}`}
      >
        <img
          src={src}
          alt={entry.name}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setImgError(true)}
          className="max-h-full max-w-full rounded-[4px] object-contain shadow-[0_1px_4px_rgba(0,0,0,0.12)]"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center ${className}`}
    >
      <FileIcon entry={entry} size={iconSize} colorId={colorId} />
    </div>
  );
}
