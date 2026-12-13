/**
 * Per-folder color tagging system.
 * Colors are stored in localStorage as a path→colorId mapping.
 * Color IDs match FOLDER_COLORS entries; default (amber) needs no entry.
 */

const STORAGE_KEY = "macxplore.folderColors";

export interface FolderColorDef {
  id: string;
  label: string;
  /** Tailwind classes for fill and stroke on the folder SVG */
  fill: string;
  stroke: string;
  /** Dark-mode overrides */
  fillDark: string;
  strokeDark: string;
  /** Small swatch background color for the color picker UI */
  swatch: string;
}

/** Ordered palette shown in context menu. First entry = default amber. */
export const FOLDER_COLORS: FolderColorDef[] = [
  {
    id: "amber",
    label: "Default",
    fill: "#fbbf24",
    stroke: "#d97706",
    fillDark: "#fbbf24",
    strokeDark: "#fcd34d",
    swatch: "#fbbf24",
  },
  {
    id: "red",
    label: "Red",
    fill: "#f87171",
    stroke: "#dc2626",
    fillDark: "#f87171",
    strokeDark: "#fca5a5",
    swatch: "#ef4444",
  },
  {
    id: "orange",
    label: "Orange",
    fill: "#fb923c",
    stroke: "#ea580c",
    fillDark: "#fb923c",
    strokeDark: "#fdba74",
    swatch: "#f97316",
  },
  {
    id: "yellow",
    label: "Yellow",
    fill: "#fde047",
    stroke: "#ca8a04",
    fillDark: "#fde047",
    strokeDark: "#fef08a",
    swatch: "#eab308",
  },
  {
    id: "green",
    label: "Green",
    fill: "#4ade80",
    stroke: "#16a34a",
    fillDark: "#4ade80",
    strokeDark: "#86efac",
    swatch: "#22c55e",
  },
  {
    id: "teal",
    label: "Teal",
    fill: "#2dd4bf",
    stroke: "#0d9488",
    fillDark: "#2dd4bf",
    strokeDark: "#5eead4",
    swatch: "#14b8a6",
  },
  {
    id: "blue",
    label: "Blue",
    fill: "#60a5fa",
    stroke: "#2563eb",
    fillDark: "#60a5fa",
    strokeDark: "#93c5fd",
    swatch: "#3b82f6",
  },
  {
    id: "purple",
    label: "Purple",
    fill: "#c084fc",
    stroke: "#9333ea",
    fillDark: "#c084fc",
    strokeDark: "#d8b4fe",
    swatch: "#a855f7",
  },
  {
    id: "pink",
    label: "Pink",
    fill: "#f472b6",
    stroke: "#db2777",
    fillDark: "#f472b6",
    strokeDark: "#f9a8d4",
    swatch: "#ec4899",
  },
  {
    id: "gray",
    label: "Gray",
    fill: "#9ca3af",
    stroke: "#4b5563",
    fillDark: "#9ca3af",
    strokeDark: "#d1d5db",
    swatch: "#6b7280",
  },
];

export const FOLDER_COLOR_MAP = new Map<string, FolderColorDef>(
  FOLDER_COLORS.map((c) => [c.id, c])
);

/** Returns the color definition for a colorId, or the default amber if not found. */
export function resolveFolderColor(colorId: string | undefined): FolderColorDef {
  return FOLDER_COLOR_MAP.get(colorId ?? "amber") ?? FOLDER_COLORS[0];
}

type ColorRecord = Record<string, string>;

function loadRaw(): ColorRecord {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as ColorRecord;
    }
  } catch {
    // Corrupted; start fresh
  }
  return {};
}

function saveRaw(record: ColorRecord) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore quota / private mode errors
  }
}

/** Load all folder color assignments from localStorage. */
export function loadFolderColors(): ColorRecord {
  return loadRaw();
}

/** Get the colorId for a single path (undefined → use default amber). */
export function getFolderColor(path: string): string | undefined {
  return loadRaw()[path];
}

/** Assign a colorId to a folder path. Pass "amber" or undefined to clear. */
export function setFolderColor(path: string, colorId: string) {
  const record = loadRaw();
  if (colorId === "amber") {
    delete record[path];
  } else {
    record[path] = colorId;
  }
  saveRaw(record);
}

/** Remove color tag from a folder path. */
export function clearFolderColor(path: string) {
  const record = loadRaw();
  delete record[path];
  saveRaw(record);
}
