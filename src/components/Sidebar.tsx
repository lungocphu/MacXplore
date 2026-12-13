import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AppWindow,
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  FileText,
  Film,
  FolderPlus,
  HardDrive,
  Home,
  Image,
  Inbox,
  Monitor,
  Music,
  Network,
  Pin,
  PinOff,
  Plus,
  RotateCw,
  Unplug,
  Usb,
} from "lucide-react";
import { CloudDriveIcon, FolderSvgIcon } from "./FileIcon";
import {
  isFolderPinnedInStorage,
  loadCustomInboxPath,
  loadPinnedFolders,
  togglePinnedFolderInStorage,
  type PinnedCabinetFolder,
} from "../lib/cabinetStorage";
import { loadFolderColors, resolveFolderColor } from "../lib/folderColors";
import {
  useActivePane,
  useExplorerStore,
} from "../store/useExplorerStore";
import { tauriApi, type DiskSpaceInfo } from "../lib/tauriApi";
import { formatFileSize } from "../lib/format";
import { TreeNode } from "./TreeNode";

interface QuickAccessItem {
  key: QuickAccessKey;
  label: string;
  path: string;
  icon: React.ReactNode;
}

interface SidebarContextMenuState {
  x: number;
  y: number;
  kind: "qa" | "pinned";
  path: string;
  label: string;
  qaKey?: QuickAccessKey;
}

const SIDEBAR_WIDTH_STORAGE_KEY = "macxplore.sidebarWidth";
const DEFAULT_SIDEBAR_WIDTH = 244;

function loadSidebarWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 160 && raw <= 420) {
      return Math.round(raw);
    }
  } catch {
    // Ignore storage read failures
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

function saveSidebarWidth(width: number) {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // Ignore storage write failures
  }
}

// ---------------------------------------------------------------------------
// Collapsed-sections persistence
// ---------------------------------------------------------------------------
const COLLAPSED_SECTIONS_KEY = "macxplore.sidebarCollapsed";
type SectionId = "quick-access" | "pinned" | "cloud" | "external" | "network" | "this-mac";

function loadCollapsedSections(): Record<SectionId, boolean> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_SECTIONS_KEY);
    if (raw) return JSON.parse(raw) as Record<SectionId, boolean>;
  } catch {
    // Ignore
  }
  return {} as Record<SectionId, boolean>;
}

function saveCollapsedSections(state: Record<SectionId, boolean>) {
  try {
    window.localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

// ---------------------------------------------------------------------------
// Hidden quick-access items persistence
// ---------------------------------------------------------------------------
const HIDDEN_QA_KEY = "macxplore.hiddenQuickAccess";
type QuickAccessKey =
  | "inbox"
  | "home"
  | "desktop"
  | "downloads"
  | "documents"
  | "pictures"
  | "music"
  | "videos"
  | "applications";

function loadHiddenQA(): Set<QuickAccessKey> {
  try {
    const raw = window.localStorage.getItem(HIDDEN_QA_KEY);
    if (raw) return new Set(JSON.parse(raw) as QuickAccessKey[]);
  } catch {
    // Ignore
  }
  return new Set();
}

function saveHiddenQA(hidden: Set<QuickAccessKey>) {
  try {
    window.localStorage.setItem(HIDDEN_QA_KEY, JSON.stringify([...hidden]));
  } catch {
    // Ignore
  }
}

export function Sidebar() {
  const specialPaths = useExplorerStore((s) => s.specialPaths);
  const networkDrives = useExplorerStore((s) => s.networkDrives);
  const isLoadingNetworkDrives = useExplorerStore(
    (s) => s.isLoadingNetworkDrives
  );
  const externalDrives = useExplorerStore((s) => s.externalDrives);
  const isLoadingExternalDrives = useExplorerStore(
    (s) => s.isLoadingExternalDrives
  );
  const activePane = useActivePane();
  const dropTargetFolder = useExplorerStore((s) => s.dropTargetFolder);
  const dropCopyMode = useExplorerStore((s) => s.dropCopyMode);
  const navigateTo = useExplorerStore((s) => s.navigateTo);
  const addTab = useExplorerStore((s) => s.addTab);
  const openNetworkModal = useExplorerStore((s) => s.openNetworkModal);
  const refreshNetworkDrives = useExplorerStore((s) => s.refreshNetworkDrives);
  const disconnectLanDrive = useExplorerStore((s) => s.disconnectLanDrive);
  const refreshExternalDrives = useExplorerStore(
    (s) => s.refreshExternalDrives
  );
  const ejectExternalDrive = useExplorerStore((s) => s.ejectExternalDrive);

  const [width, setWidth] = useState<number>(() => loadSidebarWidth());
  const [pinnedFolders, setPinnedFolders] = useState<PinnedCabinetFolder[]>(() =>
    loadPinnedFolders()
  );
  const [customInboxPath, setCustomInboxPath] = useState<string | null>(() =>
    loadCustomInboxPath()
  );
  const [rootDiskSpace, setRootDiskSpace] = useState<DiskSpaceInfo | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<
    Record<SectionId, boolean>
  >(() => loadCollapsedSections());
  const [hiddenQA, setHiddenQA] = useState<Set<QuickAccessKey>>(
    () => loadHiddenQA()
  );
  const [qaMenuOpen, setQaMenuOpen] = useState(false);
  const [sidebarCtxMenu, setSidebarCtxMenu] =
    useState<SidebarContextMenuState | null>(null);
  const [folderColors, setFolderColors] = useState<Record<string, string>>(() =>
    loadFolderColors()
  );
  const qaMenuRef = useRef<HTMLDivElement>(null);
  const sidebarCtxMenuRef = useRef<HTMLDivElement>(null);
  const isResizingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const loadRootDiskSpace = () => {
      void tauriApi
        .getDiskSpace("/")
        .then((info) => {
          if (!cancelled) setRootDiskSpace(info);
        })
        .catch(() => {
          // Ignore transient disk query errors
        });
    };
    loadRootDiskSpace();
    const interval = setInterval(loadRootDiskSpace, 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen("mxplore:sync-cabinet", () => {
      setPinnedFolders(loadPinnedFolders());
      setCustomInboxPath(loadCustomInboxPath());
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Sync folder colors
  useEffect(() => {
    const syncColors = () => setFolderColors(loadFolderColors());
    window.addEventListener("mxplore:folder-colors-changed", syncColors);
    window.addEventListener("storage", syncColors);
    return () => {
      window.removeEventListener("mxplore:folder-colors-changed", syncColors);
      window.removeEventListener("storage", syncColors);
    };
  }, []);

  // Close sidebar right-click menu on outside click or Escape
  useEffect(() => {
    if (!sidebarCtxMenu) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (!sidebarCtxMenuRef.current?.contains(e.target as Node)) {
        setSidebarCtxMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarCtxMenu(null);
    };
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [sidebarCtxMenu]);

  // Close QA dropdown when clicking outside
  useEffect(() => {
    if (!qaMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (!qaMenuRef.current?.contains(e.target as Node)) {
        setQaMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handler);
    return () => window.removeEventListener("mousedown", handler);
  }, [qaMenuOpen]);

  /** Toggle collapse state for a sidebar section. */
  const toggleSection = (id: SectionId) => {
    setCollapsedSections((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveCollapsedSections(next);
      return next;
    });
  };

  /** Pin or unpin a folder in Pinned Cabinet and broadcast sync. */
  const handleTogglePinSidebarFolder = async (folderPath: string) => {
    togglePinnedFolderInStorage(folderPath, specialPaths?.home);
    setPinnedFolders(loadPinnedFolders());
    await tauriApi.notifyCabinetSync();
  };

  /** Toggle visibility of a Quick Access item key. */
  const toggleQAItem = (key: QuickAccessKey) => {
    setHiddenQA((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      saveHiddenQA(next);
      return next;
    });
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    const startX = e.clientX;
    const startWidth = width;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const nextWidth = Math.round(
        Math.min(420, Math.max(160, startWidth + (moveEvent.clientX - startX)))
      );
      setWidth(nextWidth);
      saveSidebarWidth(nextWidth);
    };

    const handleMouseUp = () => {
      isResizingRef.current = false;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  const handleMiddleClickOpenTab = (
    e: React.MouseEvent,
    path: string
  ) => {
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      addTab(path);
    }
  };

  const handleAuxClickPrevent = (e: React.MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const quickAccessItems: QuickAccessItem[] = [];
  const effectiveInboxPath = customInboxPath ?? specialPaths?.inbox ?? null;
  if (effectiveInboxPath && !hiddenQA.has("inbox")) {
    quickAccessItems.push({
      key: "inbox",
      label: "Inbox (Unsorted)",
      path: effectiveInboxPath,
      icon: (
        <Inbox
          size={15}
          className="shrink-0 text-amber-500 dark:text-amber-400"
        />
      ),
    });
  }
  if (specialPaths?.home && !hiddenQA.has("home")) {
    quickAccessItems.push({
      key: "home",
      label: "Home",
      path: specialPaths.home,
      icon: <Home size={15} className="shrink-0 text-sky-600 dark:text-sky-400" />,
    });
  }
  if (specialPaths?.desktop && !hiddenQA.has("desktop")) {
    quickAccessItems.push({
      key: "desktop",
      label: "Desktop",
      path: specialPaths.desktop,
      icon: (
        <Monitor
          size={15}
          className="shrink-0 text-blue-600 dark:text-blue-400"
        />
      ),
    });
  }
  if (specialPaths?.downloads && !hiddenQA.has("downloads")) {
    quickAccessItems.push({
      key: "downloads",
      label: "Downloads",
      path: specialPaths.downloads,
      icon: (
        <Download
          size={15}
          className="shrink-0 text-emerald-600 dark:text-emerald-400"
        />
      ),
    });
  }
  if (specialPaths?.documents && !hiddenQA.has("documents")) {
    quickAccessItems.push({
      key: "documents",
      label: "Documents",
      path: specialPaths.documents,
      icon: (
        <FileText
          size={15}
          className="shrink-0 text-indigo-500 dark:text-indigo-400"
        />
      ),
    });
  }
  if (specialPaths?.pictures && !hiddenQA.has("pictures")) {
    quickAccessItems.push({
      key: "pictures",
      label: "Pictures",
      path: specialPaths.pictures,
      icon: (
        <Image
          size={15}
          className="shrink-0 text-teal-600 dark:text-teal-400"
        />
      ),
    });
  }
  if (specialPaths?.music && !hiddenQA.has("music")) {
    quickAccessItems.push({
      key: "music",
      label: "Music",
      path: specialPaths.music,
      icon: (
        <Music
          size={15}
          className="shrink-0 text-pink-600 dark:text-pink-400"
        />
      ),
    });
  }
  if (specialPaths?.videos && !hiddenQA.has("videos")) {
    quickAccessItems.push({
      key: "videos",
      label: "Movies",
      path: specialPaths.videos,
      icon: (
        <Film
          size={15}
          className="shrink-0 text-purple-600 dark:text-purple-400"
        />
      ),
    });
  }
  if (specialPaths?.applications && !hiddenQA.has("applications")) {
    quickAccessItems.push({
      key: "applications",
      label: "Applications",
      path: specialPaths.applications,
      icon: (
        <AppWindow
          size={15}
          className="shrink-0 text-amber-600 dark:text-amber-400"
        />
      ),
    });
  }

  /** All possible QA items (key → label) for the manage-dropdown. */
  const ALL_QA_ITEMS: Array<{ key: QuickAccessKey; label: string; available: boolean }> = [
    { key: "inbox", label: "Inbox (Unsorted)", available: !!effectiveInboxPath },
    { key: "home", label: "Home", available: !!specialPaths?.home },
    { key: "desktop", label: "Desktop", available: !!specialPaths?.desktop },
    { key: "downloads", label: "Downloads", available: !!specialPaths?.downloads },
    { key: "documents", label: "Documents", available: !!specialPaths?.documents },
    { key: "pictures", label: "Pictures", available: !!specialPaths?.pictures },
    { key: "music", label: "Music", available: !!specialPaths?.music },
    { key: "videos", label: "Movies", available: !!specialPaths?.videos },
    { key: "applications", label: "Applications", available: !!specialPaths?.applications },
  ];

  const cloudDrives = specialPaths?.cloud_drives ?? [];

  /** Shared nav button class builder. */
  const navBtnClass = (isActive: boolean, isDropTarget: boolean, copyMode: boolean) =>
    `relative flex h-[30px] w-full cursor-default items-center gap-2.5 rounded-[5px] px-2.5 text-left text-[12.5px] transition-colors ${
      isDropTarget
        ? copyMode
          ? "bg-emerald-500/18 font-medium text-emerald-800 ring-2 ring-inset ring-emerald-500 dark:bg-emerald-400/20 dark:text-emerald-200 dark:ring-emerald-400"
          : "bg-[#0067c0]/18 font-medium text-[#0067c0] ring-2 ring-inset ring-[#0067c0] dark:bg-[#60cdff]/20 dark:text-[#60cdff] dark:ring-[#60cdff]"
        : isActive
          ? "bg-black/[0.07] font-medium text-[#1a1a1a] dark:bg-white/[0.09] dark:text-[#ffffff]"
          : "text-[#2c2c2c] hover:bg-black/[0.045] dark:text-[#dcdcdc] dark:hover:bg-white/[0.055]"
    }`;

  /** Shared section header button for collapsible sections. */
  const SectionHeader = ({
    id,
    label,
    children,
  }: {
    id: SectionId;
    label: React.ReactNode;
    children?: React.ReactNode;
  }) => {
    const collapsed = !!collapsedSections[id];
    return (
      <div className="flex items-center justify-between px-1.5 pb-1">
        <button
          type="button"
          onClick={() => toggleSection(id)}
          className="flex flex-1 items-center gap-1 rounded-[4px] py-0.5 pl-1 text-left text-[11px] font-semibold tracking-wide text-neutral-500 uppercase transition-colors hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
          title={collapsed ? "Expand section" : "Collapse section"}
        >
          {collapsed ? (
            <ChevronRight size={11} className="shrink-0 opacity-70" />
          ) : (
            <ChevronDown size={11} className="shrink-0 opacity-70" />
          )}
          {label}
        </button>
        {children}
      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-r border-black/[0.08] bg-[#f3f5f8] select-none dark:border-white/[0.08] dark:bg-[#202020]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">

        {/* ── Quick Access ─────────────────────────────────── */}
        <section className="mb-3">
          <SectionHeader id="quick-access" label="Quick access">
            {/* Pin current folder + Manage items */}
            <div className="flex items-center gap-0.5">
              {activePane.currentPath &&
                !activePane.currentPath.includes("::") && (
                  <button
                    type="button"
                    title={
                      isFolderPinnedInStorage(
                        activePane.currentPath,
                        specialPaths?.home
                      )
                        ? "Unpin current folder from Sidebar"
                        : "Pin current folder to Sidebar"
                    }
                    onClick={() =>
                      void handleTogglePinSidebarFolder(activePane.currentPath)
                    }
                    className={`flex h-5 w-5 items-center justify-center rounded-[4px] transition-colors hover:bg-black/[0.07] dark:hover:bg-white/[0.09] ${
                      isFolderPinnedInStorage(
                        activePane.currentPath,
                        specialPaths?.home
                      )
                        ? "text-[#0067c0] dark:text-[#60cdff]"
                        : "text-neutral-500 hover:text-[#1a1a1a] dark:text-neutral-400 dark:hover:text-white"
                    }`}
                  >
                    <Plus size={12} strokeWidth={2.2} />
                  </button>
                )}
              <div className="relative" ref={qaMenuRef}>
                <button
                  type="button"
                  title="Show / hide Quick Access items"
                  onClick={() => setQaMenuOpen((v) => !v)}
                  className="flex h-5 w-5 items-center justify-center rounded-[4px] text-neutral-500 transition-colors hover:bg-black/[0.07] hover:text-[#1a1a1a] dark:text-neutral-400 dark:hover:bg-white/[0.09] dark:hover:text-white"
                >
                  <EyeOff size={12} />
                </button>
                {qaMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-1 min-w-[180px] rounded-[8px] border border-black/[0.1] bg-white/95 p-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.16)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#2b2b2b]/95">
                    <div className="mb-1 px-2 text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Show / Hide items
                    </div>
                    {ALL_QA_ITEMS.filter((it) => it.available).map((it) => (
                      <button
                        key={it.key}
                        type="button"
                        onClick={() => toggleQAItem(it.key)}
                        className="flex h-[28px] w-full items-center gap-2 rounded-[5px] px-2 text-left text-[12.5px] text-[#1f1f1f] transition-colors hover:bg-black/[0.06] dark:text-[#f0f0f0] dark:hover:bg-white/[0.08]"
                      >
                        <span
                          className={`flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-white transition-colors ${
                            hiddenQA.has(it.key)
                              ? "border-neutral-300 bg-transparent dark:border-neutral-600"
                              : "border-[#0067c0] bg-[#0067c0] dark:border-[#60cdff] dark:bg-[#60cdff]"
                          }`}
                        >
                          {!hiddenQA.has(it.key) && (
                            <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                              <path
                                d="M1.5 4.5L3.5 6.5L7.5 2.5"
                                stroke="white"
                                strokeWidth="1.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </span>
                        {it.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </SectionHeader>

          {!collapsedSections["quick-access"] && (
            <div className="flex flex-col gap-0.5">
              {quickAccessItems.map((item) => {
                const isActive = activePane.currentPath === item.path;
                const isDropTarget = dropTargetFolder === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    data-drop-folder={item.path}
                    onClick={() => navigateTo(item.path)}
                    onMouseDown={(e) => handleMiddleClickOpenTab(e, item.path)}
                    onAuxClick={handleAuxClickPrevent}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSidebarCtxMenu({
                        x: e.clientX,
                        y: e.clientY,
                        kind: "qa",
                        path: item.path,
                        label: item.label,
                        qaKey: item.key,
                      });
                    }}
                    title={`${item.path} (Right-click to hide • Middle-click for new tab)`}
                    className={navBtnClass(isActive, isDropTarget, dropCopyMode)}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-[#0067c0] dark:bg-[#60cdff]" />
                    )}
                    {item.icon}
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </button>
                );
              })}
              {quickAccessItems.length === 0 && (
                <p className="px-3 py-1 text-[11.5px] text-neutral-400 dark:text-neutral-500 italic">
                  All items hidden
                </p>
              )}
            </div>
          )}
        </section>

        {/* ── Pinned Cabinet ───────────────────────────────── */}
        {pinnedFolders.length > 0 && (
          <section className="mb-3 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.06]">
            <SectionHeader
              id="pinned"
              label={
                <span className="flex items-center gap-1">
                  <Pin size={9} />
                  Pinned Cabinet
                </span>
              }
            />
            {!collapsedSections["pinned"] && (
              <div className="flex flex-col gap-0.5">
                {pinnedFolders.map((item) => {
                  const isActive = activePane.currentPath === item.path;
                  const isDropTarget = dropTargetFolder === item.path;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      data-drop-folder={item.path}
                      onClick={() => navigateTo(item.path)}
                      onMouseDown={(e) => handleMiddleClickOpenTab(e, item.path)}
                      onAuxClick={handleAuxClickPrevent}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setSidebarCtxMenu({
                          x: e.clientX,
                          y: e.clientY,
                          kind: "pinned",
                          path: item.path,
                          label: item.label,
                        });
                      }}
                      title={`${item.path} (Right-click to unpin • Middle-click for new tab)`}
                      className={navBtnClass(isActive, isDropTarget, dropCopyMode)}
                    >
                      {isActive && (
                        <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full bg-[#0067c0] dark:bg-[#60cdff]" />
                      )}
                      <FolderSvgIcon
                        size={15}
                        color={resolveFolderColor(folderColors[item.path])}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ── Cloud Drives ─────────────────────────────────── */}
        {cloudDrives.length > 0 && (
          <section className="mb-3 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.06]">
            <SectionHeader id="cloud" label="Cloud drives" />
            {!collapsedSections["cloud"] && (
              <div role="tree" className="flex flex-col gap-0.5">
                {cloudDrives.map((drive) => (
                  <TreeNode
                    key={drive.path}
                    name={drive.name}
                    path={drive.path}
                    icon={
                      <CloudDriveIcon
                        provider={drive.provider}
                        name={drive.name}
                        size={15}
                      />
                    }
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* ── USB & External Drives ────────────────────────── */}
        {externalDrives.length > 0 && (
          <section className="mb-3 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.06]">
            <SectionHeader id="external" label="USB & External">
              <button
                type="button"
                onClick={() => void refreshExternalDrives()}
                title="Refresh USB & external drives"
                aria-label="Refresh USB & external drives"
                className="flex h-5 w-5 items-center justify-center rounded-[4px] text-neutral-500 transition-colors hover:bg-black/[0.07] hover:text-[#1a1a1a] dark:text-neutral-400 dark:hover:bg-white/[0.09] dark:hover:text-white"
              >
                <RotateCw
                  size={11}
                  className={isLoadingExternalDrives ? "animate-spin" : ""}
                />
              </button>
            </SectionHeader>
            {!collapsedSections["external"] && (
              <div role="tree" className="flex flex-col gap-0.5">
                {externalDrives.map((drive) => {
                  const hasSpace = drive.total_bytes > 0;
                  const usedBytes = hasSpace
                    ? Math.max(0, drive.total_bytes - drive.available_bytes)
                    : 0;
                  const usedPct = hasSpace
                    ? Math.min(
                        100,
                        Math.max(0, Math.round((usedBytes / drive.total_bytes) * 100))
                      )
                    : 0;
                  const barColor =
                    usedPct >= 92
                      ? "bg-red-500 dark:bg-red-400"
                      : usedPct >= 80
                        ? "bg-amber-500 dark:bg-amber-400"
                        : "bg-orange-500 dark:bg-orange-400";
                  const tooltipText = hasSpace
                    ? `${drive.filesystem} • ${formatFileSize(drive.available_bytes)} free of ${formatFileSize(drive.total_bytes)} (${drive.path})`
                    : `${drive.filesystem} • ${drive.path}`;
                  return (
                    <div key={drive.path}>
                      <TreeNode
                        name={drive.name}
                        path={drive.path}
                        tooltip={tooltipText}
                        icon={
                          <Usb
                            size={15}
                            className="shrink-0 text-orange-600 dark:text-orange-400"
                          />
                        }
                        trailingAction={
                          <button
                            type="button"
                            onClick={() => void ejectExternalDrive(drive.path)}
                            title={`Eject ${drive.name}`}
                            aria-label={`Eject ${drive.name}`}
                            className="flex h-5 w-5 items-center justify-center rounded-[4px] text-neutral-400 opacity-75 transition-all group-hover:opacity-100 hover:bg-red-500/12 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <svg
                              width="11"
                              height="11"
                              viewBox="0 0 12 12"
                              fill="currentColor"
                              aria-hidden="true"
                            >
                              <path d="M6 2.2 10.2 7.2H1.8L6 2.2ZM2 8.8h8v1.4H2V8.8Z" />
                            </svg>
                          </button>
                        }
                      />
                      {hasSpace && (
                        <div
                          title={tooltipText}
                          className="mt-0.5 mr-2 mb-1 ml-6 rounded-[5px] px-1.5 py-0.5 select-none"
                        >
                          <div className="h-[4px] w-full overflow-hidden rounded-full bg-black/[0.1] dark:bg-white/[0.12]">
                            <div
                              style={{ width: `${usedPct}%` }}
                              className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            />
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-neutral-500 tabular-nums dark:text-neutral-400">
                            <span>{formatFileSize(drive.available_bytes)} free</span>
                            <span>
                              {drive.filesystem} &bull; {formatFileSize(drive.total_bytes)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ── Network (LAN) ────────────────────────────────── */}
        <section className="mb-3 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.06]">
          <SectionHeader
            id="network"
            label="Network (LAN)"
          >
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => openNetworkModal()}
                title="Connect to LAN drive (⌘K)"
                aria-label="Connect to LAN drive"
                className="flex h-5 w-5 items-center justify-center rounded-[4px] text-neutral-500 transition-colors hover:bg-black/[0.07] hover:text-[#1a1a1a] dark:text-neutral-400 dark:hover:bg-white/[0.09] dark:hover:text-white"
              >
                <Plus size={12} strokeWidth={2.2} />
              </button>
              <button
                type="button"
                onClick={() => void refreshNetworkDrives()}
                title="Refresh mounted LAN drives"
                aria-label="Refresh mounted LAN drives"
                className="flex h-5 w-5 items-center justify-center rounded-[4px] text-neutral-500 transition-colors hover:bg-black/[0.07] hover:text-[#1a1a1a] dark:text-neutral-400 dark:hover:bg-white/[0.09] dark:hover:text-white"
              >
                <RotateCw
                  size={11}
                  className={isLoadingNetworkDrives ? "animate-spin" : ""}
                />
              </button>
            </div>
          </SectionHeader>

          {!collapsedSections["network"] && (
            networkDrives.length > 0 ? (
              <div role="tree" className="flex flex-col gap-0.5">
                {networkDrives.map((drive) => (
                  <TreeNode
                    key={drive.path}
                    name={drive.name}
                    path={drive.path}
                    tooltip={`${drive.protocol} • ${drive.remote_url} (${drive.path})`}
                    icon={
                      <Network
                        size={15}
                        className="shrink-0 text-teal-600 dark:text-teal-400"
                      />
                    }
                    trailingAction={
                      <button
                        type="button"
                        onClick={() => void disconnectLanDrive(drive.path)}
                        title={`Disconnect ${drive.name}`}
                        aria-label={`Disconnect ${drive.name}`}
                        className="flex h-5 w-5 items-center justify-center rounded-[4px] text-neutral-400 opacity-0 transition-all group-hover:opacity-100 hover:bg-red-500/12 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Unplug size={12} />
                      </button>
                    }
                  />
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openNetworkModal()}
                className="flex h-[30px] w-full items-center gap-2 rounded-[5px] px-2.5 text-left text-[12px] text-neutral-500 transition-colors hover:bg-black/[0.045] hover:text-[#1a1a1a] dark:text-neutral-400 dark:hover:bg-white/[0.055] dark:hover:text-white"
              >
                <Network
                  size={14}
                  className="shrink-0 text-teal-600 dark:text-teal-400"
                />
                <span className="min-w-0 flex-1 truncate">
                  Connect LAN drive...
                </span>
                <span className="shrink-0 text-[10.5px] opacity-60">⌘K</span>
              </button>
            )
          )}
        </section>

        {/* ── This Mac ─────────────────────────────────────── */}
        <section className="border-t border-black/[0.06] pt-2.5 dark:border-white/[0.06]">
          <SectionHeader id="this-mac" label="This Mac" />
          {!collapsedSections["this-mac"] && (
            <div role="tree" className="flex flex-col gap-0.5">
              {specialPaths?.home && (
                <TreeNode
                  name={
                    specialPaths.home.split("/").filter(Boolean).pop() ?? "Home"
                  }
                  path={specialPaths.home}
                  icon={
                    <Home
                      size={15}
                      className="shrink-0 text-sky-600 dark:text-sky-400"
                    />
                  }
                />
              )}
              <TreeNode
                name="Macintosh HD"
                path="/"
                icon={
                  <HardDrive
                    size={15}
                    className="shrink-0 text-neutral-600 dark:text-neutral-300"
                  />
                }
              />
              {rootDiskSpace && rootDiskSpace.total_bytes > 0 && (() => {
                const usedRatio = Math.min(
                  1,
                  Math.max(0, rootDiskSpace.used_bytes / rootDiskSpace.total_bytes)
                );
                const usedPct = Math.round(usedRatio * 100);
                const barColor =
                  usedPct >= 92
                    ? "bg-red-500 dark:bg-red-400"
                    : usedPct >= 80
                      ? "bg-amber-500 dark:bg-amber-400"
                      : "bg-[#0067c0] dark:bg-[#60cdff]";
                return (
                  <div
                    title={`Used: ${formatFileSize(rootDiskSpace.used_bytes)} • Free: ${formatFileSize(rootDiskSpace.available_bytes)} • Total: ${formatFileSize(rootDiskSpace.total_bytes)}`}
                    className="mt-0.5 mr-2 ml-6 rounded-[5px] px-1.5 py-1 select-none"
                  >
                    <div className="h-[5px] w-full overflow-hidden rounded-full bg-black/[0.1] dark:bg-white/[0.12]">
                      <div
                        style={{ width: `${usedPct}%` }}
                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10.5px] text-neutral-500 tabular-nums dark:text-neutral-400">
                      <span>
                        {formatFileSize(rootDiskSpace.available_bytes)} free
                      </span>
                      <span>{formatFileSize(rootDiskSpace.total_bytes)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </section>
      </div>

      {/* Sidebar Item Right-Click Context Menu */}
      {sidebarCtxMenu && (
        <div
          ref={sidebarCtxMenuRef}
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
          style={{
            left: Math.min(sidebarCtxMenu.x, window.innerWidth - 205),
            top: Math.min(sidebarCtxMenu.y, window.innerHeight - 130),
          }}
          className="fixed z-50 min-w-[192px] rounded-[8px] border border-black/[0.1] bg-white/95 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop-blur-xl select-none dark:border-white/[0.12] dark:bg-[#2b2b2b]/95 dark:shadow-[0_10px_28px_rgba(0,0,0,0.48)]"
        >
          <button
            type="button"
            onClick={() => {
              addTab(sidebarCtxMenu.path);
              setSidebarCtxMenu(null);
            }}
            className="flex h-[28px] w-full items-center gap-2 rounded-[5px] px-2.5 text-left text-[12.5px] text-[#1f1f1f] transition-colors hover:bg-black/[0.06] dark:text-[#f0f0f0] dark:hover:bg-white/[0.08]"
          >
            <FolderPlus size={14} className="text-sky-500" />
            <span>Open in New Tab</span>
          </button>

          {sidebarCtxMenu.kind === "qa" && sidebarCtxMenu.qaKey && (
            <button
              type="button"
              onClick={() => {
                toggleQAItem(sidebarCtxMenu.qaKey!);
                setSidebarCtxMenu(null);
              }}
              className="flex h-[28px] w-full items-center gap-2 rounded-[5px] px-2.5 text-left text-[12.5px] text-[#1f1f1f] transition-colors hover:bg-black/[0.06] dark:text-[#f0f0f0] dark:hover:bg-white/[0.08]"
            >
              <EyeOff size={14} className="text-neutral-500" />
              <span>Hide "{sidebarCtxMenu.label}"</span>
            </button>
          )}

          {sidebarCtxMenu.kind === "pinned" && (
            <button
              type="button"
              onClick={() => {
                void handleTogglePinSidebarFolder(sidebarCtxMenu.path);
                setSidebarCtxMenu(null);
              }}
              className="flex h-[28px] w-full items-center gap-2 rounded-[5px] px-2.5 text-left text-[12.5px] text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/15"
            >
              <PinOff size={14} />
              <span>Unpin from Sidebar</span>
            </button>
          )}
        </div>
      )}

      {/* Resizable right edge handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        title="Drag to resize sidebar (double-click to reset)"
        onMouseDown={startResize}
        onDoubleClick={() => {
          setWidth(DEFAULT_SIDEBAR_WIDTH);
          saveSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
        }}
        className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize transition-colors hover:bg-[#0067c0]/45 dark:hover:bg-[#60cdff]/45"
      />
    </aside>
  );
}
