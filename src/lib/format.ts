import type { FileEntry } from "./tauriApi";
import type {
  GroupByMode,
  SortDirection,
  SortField,
} from "../store/useExplorerStore";

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / Math.pow(1024, exponent);
  if (exponent === 0) {
    return `${bytes} B`;
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[exponent]}`;
}

export function formatModifiedDate(timestampMs: number): string {
  if (!timestampMs) return "—";
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

const EXTENSION_LABELS: Record<string, string> = {
  // Documents
  pdf: "PDF Document",
  doc: "Word Document",
  docx: "Word Document",
  xls: "Excel Spreadsheet",
  xlsx: "Excel Spreadsheet",
  ppt: "PowerPoint Presentation",
  pptx: "PowerPoint Presentation",
  txt: "Text Document",
  md: "Markdown File",
  rtf: "Rich Text Document",
  csv: "CSV File",
  odt: "OpenDocument Text",
  ods: "OpenDocument Spreadsheet",
  odp: "OpenDocument Presentation",
  pages: "Pages Document",
  numbers: "Numbers Spreadsheet",
  key: "Keynote Presentation",
  gsheet: "Google Sheet",
  gdoc: "Google Doc",
  gslides: "Google Slides",
  gslide: "Google Slides",
  gform: "Google Form",
  gdraw: "Google Drawing",
  gsite: "Google Site",
  gscript: "Google Apps Script",
  gmap: "Google My Maps",
  jam: "Google Jamboard",
  // CAD
  dwg: "AutoCAD Drawing",
  dxf: "DXF Drawing",
  dgn: "MicroStation DGN",
  step: "STEP 3D Model",
  stp: "STEP 3D Model",
  iges: "IGES 3D Model",
  igs: "IGES 3D Model",
  stl: "STL 3D Model",
  skp: "SketchUp Model",
  rvt: "Revit Project",
  rfa: "Revit Family",
  "3dm": "Rhino 3D Model",
  fcstd: "FreeCAD Document",
  sldprt: "SolidWorks Part",
  sldasm: "SolidWorks Assembly",
  // Images
  png: "PNG Image",
  jpg: "JPEG Image",
  jpeg: "JPEG Image",
  gif: "GIF Image",
  webp: "WebP Image",
  svg: "SVG Vector",
  heic: "HEIC Image",
  ico: "Icon File",
  bmp: "Bitmap Image",
  // Audio & Video
  mp3: "MP3 Audio",
  wav: "WAV Audio",
  flac: "FLAC Audio",
  m4a: "M4A Audio",
  mp4: "MP4 Video",
  mov: "QuickTime Video",
  mkv: "MKV Video",
  webm: "WebM Video",
  avi: "AVI Video",
  // Archives
  zip: "ZIP Archive",
  tar: "TAR Archive",
  gz: "GZIP Archive",
  rar: "RAR Archive",
  "7z": "7-Zip Archive",
  dmg: "macOS Disk Image",
  pkg: "Installer Package",
  // Code
  ts: "TypeScript File",
  tsx: "TypeScript JSX",
  js: "JavaScript File",
  jsx: "JavaScript JSX",
  rs: "Rust Source",
  py: "Python Script",
  go: "Go Source",
  java: "Java Source",
  c: "C Source",
  cpp: "C++ Source",
  h: "Header File",
  swift: "Swift Source",
  html: "HTML Document",
  css: "CSS Stylesheet",
  json: "JSON File",
  toml: "TOML Config",
  yaml: "YAML Config",
  yml: "YAML Config",
  xml: "XML Document",
  sh: "Shell Script",
  zsh: "Zsh Script",
  sql: "SQL Script",
  // Apps
  app: "Application",
};

export function getFileTypeLabel(entry: FileEntry): string {
  if (entry.is_dir) {
    if (entry.name.toLowerCase().endsWith(".app")) {
      return "Application";
    }
    return "File folder";
  }
  if (!entry.extension) {
    return "File";
  }
  return (
    EXTENSION_LABELS[entry.extension] ?? `${entry.extension.toUpperCase()} File`
  );
}

export function isZipVirtualPath(path: string): boolean {
  return path.includes("::");
}

export function splitZipVirtualPath(
  path: string
): { zipPath: string; innerPath: string } | null {
  const sepIdx = path.indexOf("::");
  if (sepIdx === -1) return null;
  const zipPath = path.slice(0, sepIdx);
  const rawInner = path.slice(sepIdx + 2);
  const innerPath = rawInner
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return { zipPath, innerPath };
}

export function isZipFileEntry(entry: FileEntry): boolean {
  return !entry.is_dir && entry.extension.toLowerCase() === "zip";
}

function normalizeRealPath(rawPath: string, homePath?: string | null): string {
  let cleaned = rawPath.trim();
  if (!cleaned) return "/";

  // Strip matching surrounding quotes (e.g. dragged/copied from Terminal or Finder)
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Decode file:// URLs (e.g. file:///Users/.../My%20Drive/...)
  if (/^file:\/\//i.test(cleaned)) {
    let withoutScheme = cleaned.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "");
    try {
      withoutScheme = decodeURIComponent(withoutScheme);
    } catch {
      // Keep raw decoded string if malformed percent sequence
    }
    cleaned = withoutScheme;
  }

  // Unescape POSIX shell-escaped characters (e.g. My\ Drive/3.\ Recipe\ \&\ Standard)
  if (/\\[\s&()'"[\]{};$#~,!]/.test(cleaned)) {
    cleaned = cleaned.replace(/\\([\s&()'"[\]{};$#~,!])/g, "$1");
  }

  if (homePath) {
    if (cleaned === "~") {
      cleaned = homePath;
    } else if (cleaned.startsWith("~/")) {
      cleaned = `${homePath.replace(/\/+$/, "")}/${cleaned.slice(2)}`;
    }
  }

  cleaned = cleaned.replace(/\/+/g, "/");

  if (cleaned.length > 1 && cleaned.endsWith("/")) {
    cleaned = cleaned.slice(0, -1);
  }

  return cleaned;
}

export function normalizePath(rawPath: string, homePath?: string | null): string {
  const trimmed = rawPath.trim();
  const sepIdx = trimmed.indexOf("::");
  if (sepIdx !== -1) {
    const zipPart = normalizeRealPath(trimmed.slice(0, sepIdx), homePath);
    const innerPart = trimmed
      .slice(sepIdx + 2)
      .replace(/\\/g, "/")
      .replace(/\/+/g, "/")
      .replace(/^\/+|\/+$/g, "");
    return `${zipPart}::${innerPart}`;
  }
  return normalizeRealPath(trimmed, homePath);
}

export function joinPath(dirPath: string, childName: string): string {
  const zipParts = splitZipVirtualPath(dirPath);
  if (zipParts) {
    const nextInner = zipParts.innerPath
      ? `${zipParts.innerPath}/${childName}`
      : childName;
    return `${zipParts.zipPath}::${nextInner}`;
  }
  const cleanDir = dirPath === "/" ? "" : dirPath.replace(/\/+$/, "");
  return `${cleanDir}/${childName}`;
}

export function getParentPath(path: string): string | null {
  const normalized = normalizePath(path);
  const zipParts = splitZipVirtualPath(normalized);
  if (zipParts) {
    if (!zipParts.innerPath) {
      // At root of archive -> go up to the folder containing the .zip file
      return getParentPath(zipParts.zipPath);
    }
    const lastSlash = zipParts.innerPath.lastIndexOf("/");
    if (lastSlash === -1) {
      return `${zipParts.zipPath}::`;
    }
    return `${zipParts.zipPath}::${zipParts.innerPath.slice(0, lastSlash)}`;
  }

  if (normalized === "/") return null;
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash <= 0) return "/";
  return normalized.slice(0, lastSlash);
}

export function getPathTitle(path: string, homePath?: string | null): string {
  const normalized = normalizePath(path, homePath);
  const zipParts = splitZipVirtualPath(normalized);
  if (zipParts) {
    if (!zipParts.innerPath) {
      return getPathTitle(zipParts.zipPath, homePath);
    }
    const innerSegs = zipParts.innerPath.split("/").filter(Boolean);
    return (
      innerSegs[innerSegs.length - 1] ??
      getPathTitle(zipParts.zipPath, homePath)
    );
  }

  if (normalized === "/") return "Macintosh HD";
  const parts = normalized.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "Macintosh HD";
}

export interface BreadcrumbSegment {
  label: string;
  path: string;
  isZipRoot?: boolean;
  isInsideZip?: boolean;
}

export function getBreadcrumbSegments(path: string): BreadcrumbSegment[] {
  const normalized = normalizePath(path);
  const zipParts = splitZipVirtualPath(normalized);

  if (zipParts) {
    const segments: BreadcrumbSegment[] = [{ label: "Macintosh HD", path: "/" }];
    const realParts = zipParts.zipPath.split("/").filter(Boolean);
    let acc = "";
    for (let i = 0; i < realParts.length; i++) {
      const part = realParts[i];
      acc += `/${part}`;
      const isZipFile = i === realParts.length - 1;
      segments.push({
        label: part,
        path: isZipFile ? `${acc}::` : acc,
        isZipRoot: isZipFile,
      });
    }

    if (zipParts.innerPath) {
      const innerParts = zipParts.innerPath.split("/").filter(Boolean);
      let innerAcc = "";
      for (const part of innerParts) {
        innerAcc = innerAcc ? `${innerAcc}/${part}` : part;
        segments.push({
          label: part,
          path: `${zipParts.zipPath}::${innerAcc}`,
          isInsideZip: true,
        });
      }
    }

    return segments;
  }

  const segments: BreadcrumbSegment[] = [{ label: "Macintosh HD", path: "/" }];

  if (normalized === "/") {
    return segments;
  }

  const parts = normalized.split("/").filter(Boolean);
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    segments.push({ label: part, path: acc });
  }

  return segments;
}

export type FileGroupId =
  | "folders"
  | "pdf"
  | "office"
  | "images"
  | "videos"
  | "audio"
  | "archives"
  | "code"
  | "apps"
  | "other";

export interface FileGroupDefinition {
  id: FileGroupId;
  label: string;
  order: number;
}

export interface FileEntryGroup {
  id: FileGroupId;
  label: string;
  entries: FileEntry[];
}

const FILE_GROUP_DEFS: Record<FileGroupId, FileGroupDefinition> = {
  folders: { id: "folders", label: "Folders", order: 0 },
  pdf: { id: "pdf", label: "PDF", order: 1 },
  office: { id: "office", label: "Office & Documents", order: 2 },
  images: { id: "images", label: "Images", order: 3 },
  videos: { id: "videos", label: "Videos", order: 4 },
  audio: { id: "audio", label: "Audio", order: 5 },
  archives: { id: "archives", label: "Archives & Disk Images", order: 6 },
  code: { id: "code", label: "Code & Config", order: 7 },
  apps: { id: "apps", label: "Applications", order: 8 },
  other: { id: "other", label: "Other Files", order: 9 },
};

export const ALL_FILE_GROUP_IDS: readonly FileGroupId[] = Object.values(
  FILE_GROUP_DEFS
)
  .sort((a, b) => a.order - b.order)
  .map((def) => def.id);

export function getFileGroupDefinition(id: FileGroupId): FileGroupDefinition {
  return FILE_GROUP_DEFS[id];
}

const OFFICE_EXT_PRIORITY: Record<string, number> = {
  // Word
  doc: 1,
  docx: 1,
  docm: 1,
  dot: 1,
  dotx: 1,
  odt: 1,
  rtf: 1,
  pages: 1,
  gdoc: 1,
  // Excel
  xls: 2,
  xlsx: 2,
  xlsm: 2,
  xlsb: 2,
  xlt: 2,
  xltx: 2,
  ods: 2,
  csv: 2,
  tsv: 2,
  numbers: 2,
  gsheet: 2,
  // PowerPoint
  ppt: 3,
  pptx: 3,
  pptm: 3,
  pps: 3,
  ppsx: 3,
  odp: 3,
  key: 3,
  gslides: 3,
  // CAD
  dwg: 4,
  dxf: 4,
  dgn: 4,
  dwf: 4,
  step: 4,
  stp: 4,
  iges: 4,
  igs: 4,
  stl: 4,
  skp: 4,
  rvt: 4,
  rfa: 4,
  "3dm": 4,
  fcstd: 4,
  sldprt: 4,
  sldasm: 4,
  ipt: 4,
  iam: 4,
  // Text & Docs
  txt: 5,
  md: 5,
  markdown: 5,
  log: 5,
  tex: 5,
  epub: 5,
};

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "heic",
  "heif",
  "ico",
  "icns",
  "bmp",
  "tiff",
  "tif",
  "raw",
  "cr2",
  "nef",
  "arw",
  "dng",
  "psd",
  "ai",
  "eps",
  "avif",
  "sketch",
  "fig",
]);

const VIDEO_EXTENSIONS = new Set([
  "mp4",
  "mov",
  "mkv",
  "webm",
  "avi",
  "wmv",
  "flv",
  "m4v",
  "mpg",
  "mpeg",
  "3gp",
  "mts",
  "vob",
]);

const AUDIO_EXTENSIONS = new Set([
  "mp3",
  "wav",
  "flac",
  "m4a",
  "aac",
  "ogg",
  "wma",
  "aiff",
  "aif",
  "opus",
  "mid",
  "midi",
]);

const ARCHIVE_EXTENSIONS = new Set([
  "zip",
  "rar",
  "7z",
  "tar",
  "gz",
  "bz2",
  "xz",
  "tgz",
  "tbz2",
  "dmg",
  "iso",
  "pkg",
  "cab",
  "zst",
]);

const CODE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "rs",
  "go",
  "java",
  "c",
  "cpp",
  "cc",
  "cxx",
  "h",
  "hpp",
  "cs",
  "swift",
  "kt",
  "kts",
  "rb",
  "php",
  "html",
  "htm",
  "css",
  "scss",
  "sass",
  "less",
  "json",
  "jsonc",
  "xml",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "sql",
  "sh",
  "zsh",
  "bash",
  "fish",
  "bat",
  "cmd",
  "ps1",
  "env",
  "lock",
  "vue",
  "svelte",
  "astro",
  "dart",
  "lua",
  "r",
  "pl",
]);

const APP_EXTENSIONS = new Set([
  "app",
  "exe",
  "msi",
  "deb",
  "rpm",
  "appimage",
  "apk",
  "ipa",
  "command",
  "bin",
  "run",
]);

export function getFileGroup(entry: FileEntry): FileGroupDefinition {
  if (entry.is_dir) {
    if (entry.name.toLowerCase().endsWith(".app")) {
      return FILE_GROUP_DEFS.apps;
    }
    return FILE_GROUP_DEFS.folders;
  }

  const ext = entry.extension.toLowerCase();
  if (ext === "pdf") {
    return FILE_GROUP_DEFS.pdf;
  }
  if (ext in OFFICE_EXT_PRIORITY) {
    return FILE_GROUP_DEFS.office;
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    return FILE_GROUP_DEFS.images;
  }
  if (VIDEO_EXTENSIONS.has(ext)) {
    return FILE_GROUP_DEFS.videos;
  }
  if (AUDIO_EXTENSIONS.has(ext)) {
    return FILE_GROUP_DEFS.audio;
  }
  if (ARCHIVE_EXTENSIONS.has(ext)) {
    return FILE_GROUP_DEFS.archives;
  }
  if (CODE_EXTENSIONS.has(ext)) {
    return FILE_GROUP_DEFS.code;
  }
  if (APP_EXTENSIONS.has(ext)) {
    return FILE_GROUP_DEFS.apps;
  }
  return FILE_GROUP_DEFS.other;
}

function compareEntries(
  a: FileEntry,
  b: FileEntry,
  sortField: SortField,
  sortDirection: SortDirection,
  officeSubOrder = false
): number {
  const dirMultiplier = sortDirection === "asc" ? 1 : -1;
  let cmp = 0;
  switch (sortField) {
    case "name":
      cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      break;
    case "modified":
      cmp = a.modified_timestamp - b.modified_timestamp;
      break;
    case "type":
      if (officeSubOrder) {
        const pa = OFFICE_EXT_PRIORITY[a.extension.toLowerCase()] ?? 99;
        const pb = OFFICE_EXT_PRIORITY[b.extension.toLowerCase()] ?? 99;
        if (pa !== pb) {
          cmp = pa - pb;
          break;
        }
      }
      cmp = getFileTypeLabel(a).localeCompare(getFileTypeLabel(b));
      break;
    case "size":
      cmp = a.size - b.size;
      break;
  }

  if (cmp === 0) {
    cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  }
  return cmp * dirMultiplier;
}

/**
 * Groups filtered entries in Windows Explorer order:
 * Folders first -> PDF -> Office & Documents (Word, Excel, PPT, CAD, txt...) ->
 * Images -> Videos -> Audio -> Archives -> Code & Config -> Applications -> Other Files.
 */
export function getGroupedEntries(
  entries: FileEntry[],
  searchQuery: string,
  sortField: SortField,
  sortDirection: SortDirection
): FileEntryGroup[] {
  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? entries.filter((entry) => entry.name.toLowerCase().includes(query))
    : entries;

  const buckets = new Map<FileGroupId, FileEntry[]>();
  for (const entry of filtered) {
    const group = getFileGroup(entry);
    let list = buckets.get(group.id);
    if (!list) {
      list = [];
      buckets.set(group.id, list);
    }
    list.push(entry);
  }

  const orderedDefs = Object.values(FILE_GROUP_DEFS).sort(
    (a, b) => a.order - b.order
  );

  const groups: FileEntryGroup[] = [];
  for (const def of orderedDefs) {
    const list = buckets.get(def.id);
    if (!list || list.length === 0) continue;
    list.sort((a, b) =>
      compareEntries(a, b, sortField, sortDirection, def.id === "office")
    );
    groups.push({
      id: def.id,
      label: def.label,
      entries: list,
    });
  }

  return groups;
}

/**
 * Returns filtered and sorted entries, ALWAYS keeping folders before files.
 * When `groupBy === "type"`, orders entries according to Windows-style type groups.
 */
export function getVisibleEntries(
  entries: FileEntry[],
  searchQuery: string,
  sortField: SortField,
  sortDirection: SortDirection,
  groupBy: GroupByMode = "none"
): FileEntry[] {
  if (groupBy === "type") {
    return getGroupedEntries(
      entries,
      searchQuery,
      sortField,
      sortDirection
    ).flatMap((group) => group.entries);
  }

  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? entries.filter((entry) => entry.name.toLowerCase().includes(query))
    : entries;

  return [...filtered].sort((a, b) => {
    // Always keep folders at the top regardless of sort column or direction
    if (a.is_dir !== b.is_dir) {
      return a.is_dir ? -1 : 1;
    }

    return compareEntries(a, b, sortField, sortDirection);
  });
}

/**
 * Returns entries currently interactive (visible & selectable) taking collapsed
 * groups and focused-group filtering into account.
 */
export function getInteractiveEntries(
  entries: FileEntry[],
  searchQuery: string,
  sortField: SortField,
  sortDirection: SortDirection,
  groupBy: GroupByMode,
  collapsedGroups: Record<string, boolean>,
  focusedGroupId: FileGroupId | null,
  isSearchActive: boolean
): FileEntry[] {
  if (groupBy !== "type") {
    return getVisibleEntries(
      entries,
      searchQuery,
      sortField,
      sortDirection,
      groupBy
    );
  }

  const groups = getGroupedEntries(
    entries,
    searchQuery,
    sortField,
    sortDirection
  );

  if (focusedGroupId) {
    const focused = groups.find((group) => group.id === focusedGroupId);
    if (focused) {
      return focused.entries;
    }
  }

  return groups
    .filter((group) => isSearchActive || !collapsedGroups[group.id])
    .flatMap((group) => group.entries);
}

/**
 * Generates a unique name inside a directory given existing entries (case-insensitive for macOS APFS).
 */
export function generateUniqueName(
  existingNames: Iterable<string>,
  baseName: string,
  extension?: string
): string {
  const taken = new Set<string>();
  for (const name of existingNames) {
    taken.add(name.toLowerCase());
  }

  const extSuffix = extension ? `.${extension.replace(/^\./, "")}` : "";
  const firstCandidate = `${baseName}${extSuffix}`;
  if (!taken.has(firstCandidate.toLowerCase())) {
    return firstCandidate;
  }

  let index = 2;
  while (true) {
    const candidate = `${baseName} (${index})${extSuffix}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    index += 1;
  }
}

/**
 * Returns the selection end offset when starting inline rename (selects stem before extension for files).
 */
export function getRenameSelectionEnd(name: string, isDir: boolean): number {
  if (isDir) return name.length;
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx > 0) {
    return dotIdx;
  }
  return name.length;
}
