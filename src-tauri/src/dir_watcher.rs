use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

/// Emitted whenever one or more watched directories change on disk.
/// Payload is `Vec<String>` of logical directory paths that changed.
pub const FS_CHANGED_EVENT: &str = "mxplore:fs-changed";

fn expand_path(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn clean_path_string(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    if s.len() > 1 && s.ends_with('/') {
        s.trim_end_matches('/').to_string()
    } else {
        s
    }
}

fn is_zip_virtual_path(raw: &str) -> bool {
    raw.contains("::")
}

fn is_external_or_network_volume(path: &Path) -> bool {
    path.starts_with("/Volumes")
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct WatchedEntry {
    logical_path: String,
    canonical_path: PathBuf,
}

impl WatchedEntry {
    fn from_raw(raw: &str) -> Option<Self> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || is_zip_virtual_path(trimmed) {
            return None;
        }
        let expanded = crate::cloud_path::resolve_existing_path(trimmed)
            .unwrap_or_else(|_| expand_path(trimmed));
        if !expanded.is_dir() {
            return None;
        }
        let logical_path = clean_path_string(&expanded);
        let canonical = fs::canonicalize(&expanded).unwrap_or(expanded);
        let canonical_str = clean_path_string(&canonical);
        Some(Self {
            logical_path,
            canonical_path: PathBuf::from(canonical_str),
        })
    }
}

/// Computes a lightweight fingerprint for all direct children of a directory.
/// Used as a fallback poller for `/Volumes/*` (SMB/AFP/NFS network mounts where
/// remote changes do not trigger macOS FSEvents) and non-macOS platforms.
fn compute_dir_fingerprint(dir: &Path) -> Option<Vec<(String, bool, u64, u128)>> {
    let read_dir = fs::read_dir(dir).ok()?;
    let mut items = Vec::new();
    for entry in read_dir.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let is_dir = meta.is_dir();
        let size = if is_dir { 0 } else { meta.len() };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        items.push((name, is_dir, size, mtime));
    }
    items.sort_unstable();
    Some(items)
}

#[cfg(target_os = "macos")]
mod macos_fsevents {
    use super::WatchedEntry;
    use std::collections::HashSet;
    use std::ffi::{c_char, c_void, CStr, CString};
    use std::path::{Path, PathBuf};
    use std::ptr;
    use std::sync::Arc;

    type CFAllocatorRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFArrayRef = *const c_void;
    type CFIndex = isize;
    type CFStringEncoding = u32;
    type FSEventStreamRef = *mut c_void;
    type ConstFSEventStreamRef = *const c_void;
    type FSEventStreamEventId = u64;
    type FSEventStreamEventFlags = u32;
    type FSEventStreamCreateFlags = u32;

    const K_CF_STRING_ENCODING_UTF8: CFStringEncoding = 0x0800_0100;
    const K_FS_EVENT_STREAM_EVENT_ID_SINCE_NOW: FSEventStreamEventId = 0xFFFF_FFFF_FFFF_FFFF;
    const K_FS_EVENT_STREAM_CREATE_FLAG_NO_DEFER: FSEventStreamCreateFlags = 0x0000_0002;
    const K_FS_EVENT_STREAM_CREATE_FLAG_FILE_EVENTS: FSEventStreamCreateFlags = 0x0000_0010;
    const K_FS_EVENT_STREAM_EVENT_FLAG_MUST_SCAN_SUB_DIRS: FSEventStreamEventFlags = 0x0000_0001;
    const K_FS_EVENT_STREAM_EVENT_FLAG_ROOT_CHANGED: FSEventStreamEventFlags = 0x0000_0020;

    #[repr(C)]
    struct FSEventStreamContext {
        version: CFIndex,
        info: *mut c_void,
        retain: Option<extern "C" fn(*const c_void) -> *const c_void>,
        release: Option<extern "C" fn(*const c_void)>,
        copy_description: Option<extern "C" fn(*const c_void) -> CFStringRef>,
    }

    type FSEventStreamCallback = extern "C" fn(
        stream_ref: ConstFSEventStreamRef,
        client_callback_info: *mut c_void,
        num_events: usize,
        event_paths: *mut c_void,
        event_flags: *const FSEventStreamEventFlags,
        event_ids: *const FSEventStreamEventId,
    );

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFTypeArrayCallBacks: c_void;
        fn CFStringCreateWithBytes(
            alloc: CFAllocatorRef,
            bytes: *const u8,
            num_bytes: CFIndex,
            encoding: CFStringEncoding,
            is_external_representation: u8,
        ) -> CFStringRef;
        fn CFArrayCreate(
            allocator: CFAllocatorRef,
            values: *const *const c_void,
            num_values: CFIndex,
            call_backs: *const c_void,
        ) -> CFArrayRef;
        fn CFRelease(cf: *const c_void);
    }

    #[link(name = "CoreServices", kind = "framework")]
    extern "C" {
        fn FSEventStreamCreate(
            allocator: CFAllocatorRef,
            callback: FSEventStreamCallback,
            context: *mut FSEventStreamContext,
            paths_to_watch: CFArrayRef,
            since_when: FSEventStreamEventId,
            latency: f64,
            flags: FSEventStreamCreateFlags,
        ) -> FSEventStreamRef;
        fn FSEventStreamSetDispatchQueue(stream: FSEventStreamRef, q: *mut c_void);
        fn FSEventStreamStart(stream: FSEventStreamRef) -> u8;
        fn FSEventStreamStop(stream: FSEventStreamRef);
        fn FSEventStreamInvalidate(stream: FSEventStreamRef);
        fn FSEventStreamRelease(stream: FSEventStreamRef);
    }

    extern "C" {
        fn dispatch_queue_create(label: *const c_char, attr: *const c_void) -> *mut c_void;
        fn dispatch_release(object: *mut c_void);
    }

    struct CallbackContext {
        entries: Vec<WatchedEntry>,
        on_changed: Arc<dyn Fn(Vec<String>) + Send + Sync>,
    }

    extern "C" fn release_callback_context(info: *const c_void) {
        if !info.is_null() {
            unsafe {
                drop(Box::from_raw(info as *mut CallbackContext));
            }
        }
    }

    fn normalize_event_path(raw: &str) -> PathBuf {
        if raw.len() > 1 && raw.ends_with('/') {
            PathBuf::from(raw.trim_end_matches('/'))
        } else {
            PathBuf::from(raw)
        }
    }

    fn event_affects_dir(
        event_path: &Path,
        event_flags: FSEventStreamEventFlags,
        watched_canonical: &Path,
    ) -> bool {
        if event_path == watched_canonical {
            return true;
        }
        if event_path.parent() == Some(watched_canonical) {
            return true;
        }
        let broad_rescan = (event_flags
            & (K_FS_EVENT_STREAM_EVENT_FLAG_MUST_SCAN_SUB_DIRS
                | K_FS_EVENT_STREAM_EVENT_FLAG_ROOT_CHANGED))
            != 0;
        if broad_rescan
            && (event_path.starts_with(watched_canonical)
                || watched_canonical.starts_with(event_path))
        {
            return true;
        }
        false
    }

    extern "C" fn fsevents_callback(
        _stream_ref: ConstFSEventStreamRef,
        client_callback_info: *mut c_void,
        num_events: usize,
        event_paths: *mut c_void,
        event_flags: *const FSEventStreamEventFlags,
        _event_ids: *const FSEventStreamEventId,
    ) {
        if client_callback_info.is_null() || event_paths.is_null() || num_events == 0 {
            return;
        }

        let ctx = unsafe { &*(client_callback_info as *const CallbackContext) };
        let path_ptrs = event_paths as *const *const c_char;
        let mut affected: HashSet<String> = HashSet::new();

        for idx in 0..num_events {
            let c_ptr = unsafe { *path_ptrs.add(idx) };
            if c_ptr.is_null() {
                continue;
            }
            let flag = if event_flags.is_null() {
                0
            } else {
                unsafe { *event_flags.add(idx) }
            };
            let Ok(path_str) = unsafe { CStr::from_ptr(c_ptr) }.to_str() else {
                continue;
            };
            let event_path = normalize_event_path(path_str);

            for entry in &ctx.entries {
                if event_affects_dir(&event_path, flag, &entry.canonical_path) {
                    affected.insert(entry.logical_path.clone());
                }
            }
        }

        if !affected.is_empty() {
            let mut dirs: Vec<String> = affected.into_iter().collect();
            dirs.sort();
            (ctx.on_changed)(dirs);
        }
    }

    pub struct MacFsEventStream {
        stream: FSEventStreamRef,
        queue: *mut c_void,
    }

    // FSEventStreamRef + GCD serial queue are only mutated under DirWatcherState's Mutex.
    unsafe impl Send for MacFsEventStream {}

    impl MacFsEventStream {
        pub fn start(
            entries: Vec<WatchedEntry>,
            on_changed: Arc<dyn Fn(Vec<String>) + Send + Sync>,
        ) -> Option<Self> {
            if entries.is_empty() {
                return None;
            }

            let mut cf_strings: Vec<CFStringRef> = Vec::with_capacity(entries.len());
            for entry in &entries {
                let path_str = entry.canonical_path.to_string_lossy();
                let bytes = path_str.as_bytes();
                let cf_str = unsafe {
                    CFStringCreateWithBytes(
                        ptr::null(),
                        bytes.as_ptr(),
                        bytes.len() as CFIndex,
                        K_CF_STRING_ENCODING_UTF8,
                        0,
                    )
                };
                if cf_str.is_null() {
                    for s in cf_strings {
                        unsafe { CFRelease(s) };
                    }
                    return None;
                }
                cf_strings.push(cf_str);
            }

            let cf_array = unsafe {
                CFArrayCreate(
                    ptr::null(),
                    cf_strings.as_ptr(),
                    cf_strings.len() as CFIndex,
                    &kCFTypeArrayCallBacks as *const c_void,
                )
            };

            // CFArray retained each CFString, so release our local references.
            for s in cf_strings {
                unsafe { CFRelease(s) };
            }

            if cf_array.is_null() {
                return None;
            }

            let ctx_ptr = Box::into_raw(Box::new(CallbackContext {
                entries,
                on_changed,
            })) as *mut c_void;

            let mut stream_ctx = FSEventStreamContext {
                version: 0,
                info: ctx_ptr,
                retain: None,
                release: Some(release_callback_context),
                copy_description: None,
            };

            // Latency 0.12s + NoDefer: first change fires immediately, burst changes coalesce cleanly.
            let flags =
                K_FS_EVENT_STREAM_CREATE_FLAG_NO_DEFER | K_FS_EVENT_STREAM_CREATE_FLAG_FILE_EVENTS;
            let stream = unsafe {
                FSEventStreamCreate(
                    ptr::null(),
                    fsevents_callback,
                    &mut stream_ctx,
                    cf_array,
                    K_FS_EVENT_STREAM_EVENT_ID_SINCE_NOW,
                    0.12,
                    flags,
                )
            };

            unsafe { CFRelease(cf_array) };

            if stream.is_null() {
                // FSEventStreamCreate failed -> release callback context ourselves.
                release_callback_context(ctx_ptr);
                return None;
            }

            let label = CString::new("com.mxplore.fsevents").ok()?;
            let queue = unsafe { dispatch_queue_create(label.as_ptr(), ptr::null()) };
            if queue.is_null() {
                unsafe { FSEventStreamRelease(stream) };
                return None;
            }

            unsafe {
                FSEventStreamSetDispatchQueue(stream, queue);
            }

            let started = unsafe { FSEventStreamStart(stream) };
            if started == 0 {
                unsafe {
                    FSEventStreamInvalidate(stream);
                    FSEventStreamRelease(stream);
                    dispatch_release(queue);
                }
                return None;
            }

            Some(Self { stream, queue })
        }
    }

    impl Drop for MacFsEventStream {
        fn drop(&mut self) {
            unsafe {
                FSEventStreamStop(self.stream);
                FSEventStreamInvalidate(self.stream);
                FSEventStreamRelease(self.stream);
                dispatch_release(self.queue);
            }
        }
    }
}

struct WatcherInner {
    owners: HashMap<String, Vec<String>>,
    active_entries: Vec<WatchedEntry>,
    #[cfg(target_os = "macos")]
    active_stream: Option<macos_fsevents::MacFsEventStream>,
    poll_generation: Arc<AtomicU64>,
}

pub struct DirWatcherState {
    inner: Mutex<WatcherInner>,
}

impl Default for DirWatcherState {
    fn default() -> Self {
        Self::new()
    }
}

impl DirWatcherState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(WatcherInner {
                owners: HashMap::new(),
                active_entries: Vec::new(),
                #[cfg(target_os = "macos")]
                active_stream: None,
                poll_generation: Arc::new(AtomicU64::new(0)),
            }),
        }
    }

    pub fn update_watched_paths(
        &self,
        owner: String,
        paths: Vec<String>,
        on_changed: Arc<dyn Fn(Vec<String>) + Send + Sync>,
    ) {
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };

        if paths.is_empty() {
            inner.owners.remove(&owner);
        } else {
            inner.owners.insert(owner, paths);
        }

        // Deduplicate valid directory paths across all owners (e.g. main window + Quick Cabinet)
        let mut seen_logical: HashSet<String> = HashSet::new();
        let mut next_entries: Vec<WatchedEntry> = Vec::new();
        for owner_paths in inner.owners.values() {
            for raw in owner_paths {
                if let Some(entry) = WatchedEntry::from_raw(raw) {
                    if seen_logical.insert(entry.logical_path.clone()) {
                        next_entries.push(entry);
                    }
                }
            }
        }
        next_entries.sort_by(|a, b| a.logical_path.cmp(&b.logical_path));

        if inner.active_entries == next_entries {
            return;
        }

        inner.active_entries = next_entries.clone();

        // Bump fallback poll generation to terminate any prior polling thread
        let gen_id = inner.poll_generation.fetch_add(1, Ordering::SeqCst) + 1;
        let poll_gen = Arc::clone(&inner.poll_generation);

        #[cfg(target_os = "macos")]
        {
            // Drop old stream cleanly before starting new one
            inner.active_stream = None;
            let fsevents_ok = if !next_entries.is_empty() {
                inner.active_stream =
                    macos_fsevents::MacFsEventStream::start(next_entries.clone(), on_changed.clone());
                inner.active_stream.is_some()
            } else {
                true
            };

            // Also run lightweight fallback polling for `/Volumes/*` (SMB/AFP/NFS mounts where
            // remote modifications don't emit local FSEvents), or for all dirs if FSEvents failed.
            let poll_entries: Vec<WatchedEntry> = if fsevents_ok {
                next_entries
                    .into_iter()
                    .filter(|e| is_external_or_network_volume(&e.canonical_path))
                    .collect()
            } else {
                next_entries
            };

            if !poll_entries.is_empty() {
                spawn_fallback_poller(poll_entries, poll_gen, gen_id, on_changed);
            }
        }

        #[cfg(not(target_os = "macos"))]
        {
            if !next_entries.is_empty() {
                spawn_fallback_poller(next_entries, poll_gen, gen_id, on_changed);
            }
        }
    }
}

fn spawn_fallback_poller(
    entries: Vec<WatchedEntry>,
    poll_generation: Arc<AtomicU64>,
    my_gen: u64,
    on_changed: Arc<dyn Fn(Vec<String>) + Send + Sync>,
) {
    std::thread::spawn(move || {
        let mut snapshots: HashMap<String, Option<Vec<(String, bool, u64, u128)>>> = entries
            .iter()
            .map(|e| (e.logical_path.clone(), compute_dir_fingerprint(&e.canonical_path)))
            .collect();

        loop {
            std::thread::sleep(Duration::from_millis(1800));
            if poll_generation.load(Ordering::SeqCst) != my_gen {
                break;
            }

            let mut changed = Vec::new();
            for entry in &entries {
                if poll_generation.load(Ordering::SeqCst) != my_gen {
                    return;
                }
                let next_fp = compute_dir_fingerprint(&entry.canonical_path);
                let prev_fp = snapshots.get(&entry.logical_path);
                if prev_fp != Some(&next_fp) {
                    snapshots.insert(entry.logical_path.clone(), next_fp);
                    changed.push(entry.logical_path.clone());
                }
            }

            if !changed.is_empty() {
                on_changed(changed);
            }
        }
    });
}

#[tauri::command]
pub fn watch_directories(
    app: AppHandle,
    state: State<DirWatcherState>,
    owner: String,
    paths: Vec<String>,
) {
    let emit_handle = app.clone();
    let on_changed: Arc<dyn Fn(Vec<String>) + Send + Sync> = Arc::new(move |dirs: Vec<String>| {
        let _ = emit_handle.emit(FS_CHANGED_EVENT, dirs);
    });
    state.update_watched_paths(owner, paths, on_changed);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::SystemTime;

    #[test]
    fn watches_real_directory_copy_rename_delete_quickly() {
        let base = std::env::temp_dir().join(format!(
            "mxplore_dir_watcher_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&base).unwrap();

        let (tx, rx) = mpsc::channel::<Vec<String>>();
        let on_changed: Arc<dyn Fn(Vec<String>) + Send + Sync> = Arc::new(move |dirs| {
            let _ = tx.send(dirs);
        });

        let watcher = DirWatcherState::new();
        let watched_path = clean_path_string(&base);
        watcher.update_watched_paths("main".to_string(), vec![watched_path.clone()], on_changed);

        // Brief settle so FSEvents stream is fully registered
        std::thread::sleep(Duration::from_millis(80));

        // Simulate external Finder file copy into watched folder
        let copied_file = base.join("copied_from_finder.txt");
        fs::write(&copied_file, b"hello macos").unwrap();

        let mut received = false;
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < deadline {
            if let Ok(dirs) = rx.recv_timeout(Duration::from_millis(150)) {
                if dirs.iter().any(|d| d == &watched_path) {
                    received = true;
                    break;
                }
            }
        }
        assert!(
            received,
            "Expected FSEvents callback for copied file in {}",
            watched_path
        );

        // Drain any trailing coalesced event
        while rx.try_recv().is_ok() {}

        // Simulate external rename / delete
        fs::remove_file(&copied_file).unwrap();
        let mut delete_received = false;
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < deadline {
            if let Ok(dirs) = rx.recv_timeout(Duration::from_millis(150)) {
                if dirs.iter().any(|d| d == &watched_path) {
                    delete_received = true;
                    break;
                }
            }
        }
        assert!(
            delete_received,
            "Expected FSEvents callback for deleted file in {}",
            watched_path
        );

        // Clean shutdown by clearing watched paths
        watcher.update_watched_paths(
            "main".to_string(),
            vec![],
            Arc::new(|_| {}),
        );

        let _ = fs::remove_dir_all(&base);
    }
}
