use std::fs::{self, Metadata};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

#[cfg(target_os = "macos")]
mod macos_cf {
    use std::ffi::c_void;
    use std::path::{Path, PathBuf};
    use std::ptr;

    type CFAllocatorRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFMutableStringRef = *mut c_void;
    type CFURLRef = *const c_void;
    type CFDataRef = *const c_void;
    type CFErrorRef = *mut c_void;
    type CFIndex = isize;
    type CFStringEncoding = u32;
    type CFStringNormalizationForm = isize;
    type CFURLBookmarkResolutionOptions = usize;

    const K_CF_STRING_ENCODING_UTF8: CFStringEncoding = 0x0800_0100;
    const K_CF_STRING_NORMALIZATION_FORM_C: CFStringNormalizationForm = 2;
    const K_CF_URL_BOOKMARK_RESOLUTION_WITHOUT_UI_MASK: CFURLBookmarkResolutionOptions = 1 << 8;
    const K_CF_URL_BOOKMARK_RESOLUTION_WITHOUT_MOUNTING_MASK: CFURLBookmarkResolutionOptions =
        1 << 9;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFStringCreateWithBytes(
            alloc: CFAllocatorRef,
            bytes: *const u8,
            num_bytes: CFIndex,
            encoding: CFStringEncoding,
            is_external_representation: u8,
        ) -> CFStringRef;
        fn CFStringCreateMutableCopy(
            alloc: CFAllocatorRef,
            max_length: CFIndex,
            the_string: CFStringRef,
        ) -> CFMutableStringRef;
        fn CFStringNormalize(
            the_string: CFMutableStringRef,
            the_form: CFStringNormalizationForm,
        );
        fn CFStringGetLength(the_string: CFStringRef) -> CFIndex;
        fn CFStringGetMaximumSizeForEncoding(
            length: CFIndex,
            encoding: CFStringEncoding,
        ) -> CFIndex;
        fn CFStringGetCString(
            the_string: CFStringRef,
            buffer: *mut i8,
            buffer_size: CFIndex,
            encoding: CFStringEncoding,
        ) -> u8;
        fn CFURLCreateFromFileSystemRepresentation(
            allocator: CFAllocatorRef,
            buffer: *const u8,
            buf_len: CFIndex,
            is_directory: u8,
        ) -> CFURLRef;
        fn CFURLCreateBookmarkDataFromFile(
            allocator: CFAllocatorRef,
            file_url: CFURLRef,
            error_ref: *mut CFErrorRef,
        ) -> CFDataRef;
        fn CFURLCreateByResolvingBookmarkData(
            allocator: CFAllocatorRef,
            bookmark: CFDataRef,
            options: CFURLBookmarkResolutionOptions,
            relative_to_url: CFURLRef,
            resource_properties_to_include: *const c_void,
            is_stale: *mut u8,
            error: *mut CFErrorRef,
        ) -> CFURLRef;
        fn CFURLGetFileSystemRepresentation(
            url: CFURLRef,
            resolve_against_base: u8,
            buffer: *mut u8,
            max_buf_len: CFIndex,
        ) -> u8;
        fn CFRelease(cf: *const c_void);
    }

    /// Normalizes any UTF-8 string into Unicode Normalization Form C (NFC) using macOS CoreFoundation.
    /// Fixes NFD vs NFC mismatches common on macOS HFS+/APFS/Google Drive FileProvider filenames.
    pub fn normalize_nfc(input: &str) -> String {
        if input.is_ascii() {
            return input.to_string();
        }
        unsafe {
            let cf_str = CFStringCreateWithBytes(
                ptr::null(),
                input.as_ptr(),
                input.len() as CFIndex,
                K_CF_STRING_ENCODING_UTF8,
                0,
            );
            if cf_str.is_null() {
                return input.to_string();
            }

            let mutable = CFStringCreateMutableCopy(ptr::null(), 0, cf_str);
            CFRelease(cf_str);
            if mutable.is_null() {
                return input.to_string();
            }

            CFStringNormalize(mutable, K_CF_STRING_NORMALIZATION_FORM_C);

            let len = CFStringGetLength(mutable as CFStringRef);
            let max_size = CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8) + 1;
            let mut buf = vec![0u8; max_size.max(1) as usize];
            let ok = CFStringGetCString(
                mutable as CFStringRef,
                buf.as_mut_ptr() as *mut i8,
                buf.len() as CFIndex,
                K_CF_STRING_ENCODING_UTF8,
            );
            CFRelease(mutable as *const c_void);

            if ok == 0 {
                return input.to_string();
            }
            let nul_pos = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
            String::from_utf8_lossy(&buf[..nul_pos]).into_owned()
        }
    }

    /// Resolves a macOS Finder Alias file silently (without UI prompts or mounting network drives).
    /// Returns `Some(target_path)` only when `path` is a valid Finder Alias pointing to a different path.
    pub fn resolve_finder_alias(path: &Path) -> Option<PathBuf> {
        let bytes = path.as_os_str().as_encoded_bytes();
        if bytes.is_empty() {
            return None;
        }
        unsafe {
            let url = CFURLCreateFromFileSystemRepresentation(
                ptr::null(),
                bytes.as_ptr(),
                bytes.len() as CFIndex,
                0,
            );
            if url.is_null() {
                return None;
            }

            let mut err: CFErrorRef = ptr::null_mut();
            let bookmark = CFURLCreateBookmarkDataFromFile(ptr::null(), url, &mut err);
            CFRelease(url);
            if !err.is_null() {
                CFRelease(err as *const c_void);
            }
            if bookmark.is_null() {
                return None;
            }

            let mut stale: u8 = 0;
            let mut resolve_err: CFErrorRef = ptr::null_mut();
            let options = K_CF_URL_BOOKMARK_RESOLUTION_WITHOUT_UI_MASK
                | K_CF_URL_BOOKMARK_RESOLUTION_WITHOUT_MOUNTING_MASK;
            let resolved_url = CFURLCreateByResolvingBookmarkData(
                ptr::null(),
                bookmark,
                options,
                ptr::null(),
                ptr::null(),
                &mut stale,
                &mut resolve_err,
            );
            CFRelease(bookmark);
            if !resolve_err.is_null() {
                CFRelease(resolve_err as *const c_void);
            }
            if resolved_url.is_null() {
                return None;
            }

            let mut out_buf = vec![0u8; 4096];
            let ok = CFURLGetFileSystemRepresentation(
                resolved_url,
                1,
                out_buf.as_mut_ptr(),
                out_buf.len() as CFIndex,
            );
            CFRelease(resolved_url);

            if ok == 0 {
                return None;
            }
            let nul_pos = out_buf
                .iter()
                .position(|&b| b == 0)
                .unwrap_or(out_buf.len());
            let target_str = String::from_utf8_lossy(&out_buf[..nul_pos]).into_owned();
            if target_str.is_empty() {
                return None;
            }
            let target = PathBuf::from(target_str);
            if target == path {
                None
            } else {
                Some(target)
            }
        }
    }
}

pub fn normalize_nfc(input: &str) -> String {
    #[cfg(target_os = "macos")]
    {
        macos_cf::normalize_nfc(input)
    }
    #[cfg(not(target_os = "macos"))]
    {
        input.to_string()
    }
}

pub fn resolve_finder_alias(path: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        macos_cf::resolve_finder_alias(path)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        None
    }
}

/// Cleans user-provided filesystem paths: trims whitespace, strips matching surrounding quotes,
/// decodes `file://` URLs, and expands `~`.
pub fn expand_user_path(raw: &str) -> PathBuf {
    let mut cleaned = raw.trim();

    if (cleaned.starts_with('"') && cleaned.ends_with('"') && cleaned.len() >= 2)
        || (cleaned.starts_with('\'') && cleaned.ends_with('\'') && cleaned.len() >= 2)
    {
        cleaned = &cleaned[1..cleaned.len() - 1];
    }

    if cleaned.starts_with("file://") {
        if let Ok(url) = tauri::Url::parse(cleaned) {
            if let Ok(file_path) = url.to_file_path() {
                return file_path;
            }
        }
    }

    if cleaned == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from(cleaned));
    }
    if let Some(rest) = cleaned.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }

    PathBuf::from(cleaned)
}

/// Unescapes POSIX shell-escaped characters (e.g. `My\ Drive/3.\ Recipe\ \&\ Standard`).
pub fn unescape_shell_path(raw: &str) -> Option<PathBuf> {
    if !raw.contains('\\') {
        return None;
    }
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    let mut changed = false;

    while let Some(ch) = chars.next() {
        if ch == '\\' {
            if let Some(&next) = chars.peek() {
                if matches!(
                    next,
                    ' ' | '&'
                        | '('
                        | ')'
                        | '\''
                        | '"'
                        | '['
                        | ']'
                        | '{'
                        | '}'
                        | ';'
                        | '$'
                        | '#'
                        | '~'
                        | ','
                        | '!'
                        | '\\'
                ) {
                    out.push(next);
                    chars.next();
                    changed = true;
                    continue;
                }
            }
        }
        out.push(ch);
    }

    if changed {
        Some(expand_user_path(&out))
    } else {
        None
    }
}

/// Normalizes lexical `.` and `..` components without requiring the path to already exist on disk.
pub fn normalize_lexical_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Prefix(p) => out.push(p.as_os_str()),
            Component::RootDir => out.push(comp.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            Component::Normal(part) => out.push(part),
        }
    }
    out
}

pub fn is_cloud_storage_path(path: &Path) -> bool {
    let s = path.to_string_lossy();
    s.contains("/Library/CloudStorage/")
        || s.ends_with("/Library/CloudStorage")
        || s.starts_with("/Volumes/GoogleDrive")
        || s.contains("/Library/Mobile Documents/")
}

fn format_permission_error(path: &Path, err: &io::Error) -> String {
    format!(
        "Permission denied accessing '{}' ({}). Grant MXplore access in macOS System Settings → Privacy & Security → Files & Folders (or Full Disk Access), then click Try again.",
        path.display(),
        err
    )
}

fn google_drive_folder_aliases(name: &str) -> &'static [&'static str] {
    let lower = name.trim().to_lowercase();
    match lower.as_str() {
        "my drive" | "drive của tôi" => &["My Drive", "Drive của tôi"],
        "shared drives" | "bộ nhớ dùng chung" | "team drives" => {
            &["Shared drives", "Bộ nhớ dùng chung", "Team Drives"]
        }
        "other computers" | "computers" | "máy tính khác" | "máy tính" => {
            &["Other computers", "Computers", "Máy tính khác", "Máy tính"]
        }
        _ => &[],
    }
}

/// Finds alternative mounted Google Drive roots in `~/Library/CloudStorage/GoogleDrive*`
/// when a path references `/Volumes/GoogleDrive/...`, `GoogleDrive/...`, or `GoogleDrive-<account>/...`.
fn candidate_google_drive_remaps(path: &Path) -> Vec<PathBuf> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let cloud_root = home.join("Library").join("CloudStorage");
    let raw_str = path.to_string_lossy();

    // Extract the relative subpath after the GoogleDrive mount root, if any.
    let relative_subpath: Option<PathBuf> = if let Ok(rel) = path.strip_prefix("/Volumes/GoogleDrive")
    {
        Some(rel.to_path_buf())
    } else if let Ok(after_cloud) = path.strip_prefix(&cloud_root) {
        let mut comps = after_cloud.components();
        if let Some(Component::Normal(first)) = comps.next() {
            let first_lower = first.to_string_lossy().to_lowercase();
            if first_lower.starts_with("googledrive") {
                let rest: PathBuf = comps.collect();
                Some(rest)
            } else {
                None
            }
        } else {
            None
        }
    } else if raw_str.starts_with("/Volumes/GoogleDrive-") {
        let mut comps = path.components();
        // Skip `/`, `Volumes`, `GoogleDrive-...`
        let _ = comps.next();
        let _ = comps.next();
        let _ = comps.next();
        Some(comps.collect())
    } else {
        None
    };

    let Some(rel) = relative_subpath else {
        return Vec::new();
    };

    let Ok(read_dir) = fs::read_dir(&cloud_root) else {
        return Vec::new();
    };

    let mut remaps = Vec::new();
    for entry in read_dir.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.to_lowercase().starts_with("googledrive") {
            let candidate = entry.path().join(&rel);
            if candidate != path {
                remaps.push(candidate);
            }
        }
    }
    remaps
}

/// Hydrates a symlink target (such as Google Drive Stream's `../.shortcut-targets-by-id/<id>/<name>`)
/// by enumerating its parent directories so macOS `fileproviderd` populates the target vnode.
pub fn hydrate_symlink_target(link_path: &Path) -> Option<PathBuf> {
    let raw_target = fs::read_link(link_path).ok()?;
    let resolved_target = if raw_target.is_absolute() {
        normalize_lexical_path(&raw_target)
    } else {
        let base = link_path.parent().unwrap_or_else(|| Path::new("/"));
        normalize_lexical_path(&base.join(raw_target))
    };

    if fs::metadata(&resolved_target).is_ok() {
        return Some(resolved_target);
    }

    // Progressively enumerate ancestors of the symlink target (e.g. `.shortcut-targets-by-id/<id>`)
    // to wake up macOS FileProvider / Google Drive Stream on-demand shortcuts.
    if let Ok(hydrated) = hydrate_path_progressive(&resolved_target, 1) {
        return Some(hydrated);
    }

    Some(resolved_target)
}

/// Inspects metadata for a directory entry while gracefully handling Google Drive Stream
/// shortcut symlinks (`.shortcut-targets-by-id`) and macOS Finder Aliases.
pub fn inspect_entry_metadata(path: &Path) -> Result<(Metadata, Metadata), String> {
    let link_meta = fs::symlink_metadata(path)
        .map_err(|e| format!("Failed to inspect '{}': {}", path.display(), e))?;

    if link_meta.file_type().is_symlink() {
        if let Ok(target_meta) = fs::metadata(path) {
            return Ok((link_meta, target_meta));
        }

        // Cold Google Drive Stream shortcut symlink: hydrate its target parent and retry stat once.
        if is_cloud_storage_path(path) {
            if let Some(target_path) = hydrate_symlink_target(path) {
                if let Ok(target_meta) = fs::metadata(&target_path) {
                    return Ok((link_meta, target_meta));
                }
            }
        }

        return Ok((link_meta.clone(), link_meta));
    }

    Ok((link_meta.clone(), link_meta))
}

fn find_matching_child_via_readdir(
    parent: &Path,
    desired_name: &str,
) -> Result<Option<PathBuf>, io::Error> {
    let read_dir = fs::read_dir(parent)?;
    let desired_nfc = normalize_nfc(desired_name);
    let desired_lower = desired_nfc.to_lowercase();
    let desired_trimmed = desired_lower.trim().to_string();
    let aliases = google_drive_folder_aliases(desired_name);

    let mut nfc_match: Option<PathBuf> = None;
    let mut ci_match: Option<PathBuf> = None;
    let mut alias_match: Option<PathBuf> = None;

    for entry in read_dir.flatten() {
        let name_os = entry.file_name();
        let name_str = name_os.to_string_lossy();

        if name_str == desired_name {
            return Ok(Some(entry.path()));
        }

        let entry_nfc = normalize_nfc(&name_str);
        if nfc_match.is_none() && entry_nfc == desired_nfc {
            nfc_match = Some(entry.path());
            continue;
        }

        let entry_lower = entry_nfc.to_lowercase();
        if ci_match.is_none()
            && (entry_lower == desired_lower || entry_lower.trim() == desired_trimmed)
        {
            ci_match = Some(entry.path());
            continue;
        }

        if alias_match.is_none()
            && !aliases.is_empty()
            && aliases
                .iter()
                .any(|alias| alias.eq_ignore_ascii_case(&entry_nfc))
        {
            alias_match = Some(entry.path());
        }
    }

    Ok(nfc_match.or(ci_match).or(alias_match))
}

/// Walks down `target` component-by-component, calling `fs::read_dir` at each missing step to wake up
/// macOS FileProvider (Google Drive Stream / OneDrive / iCloud), resolving symlinks (`.shortcut-targets-by-id`),
/// macOS Finder Aliases, and Unicode NFC/NFD mismatches.
fn hydrate_path_progressive(target: &Path, max_depth: u8) -> Result<PathBuf, String> {
    if max_depth > 3 {
        return Err(format!(
            "Too many levels of shortcuts/symlinks while resolving: {}",
            target.display()
        ));
    }

    let normalized = normalize_lexical_path(target);
    let mut current = PathBuf::new();
    let mut components = normalized.components().peekable();

    while let Some(comp) = components.next() {
        match comp {
            Component::Prefix(p) => {
                current.push(p.as_os_str());
                continue;
            }
            Component::RootDir => {
                current.push(comp.as_os_str());
                continue;
            }
            Component::CurDir => continue,
            Component::ParentDir => {
                current.pop();
                continue;
            }
            Component::Normal(part) => {
                let part_str = part.to_string_lossy();
                let direct = current.join(part);
                let has_more = components.peek().is_some();

                // Fast path: direct stat succeeds
                match fs::metadata(&direct) {
                    Ok(meta) => {
                        if has_more && meta.is_file() {
                            if let Some(alias_target) = resolve_finder_alias(&direct) {
                                current = alias_target;
                                continue;
                            }
                        }
                        current = direct;
                        continue;
                    }
                    Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
                        return Err(format_permission_error(&direct, &err));
                    }
                    Err(_) => {}
                }

                // Check if `direct` is a symlink whose target hasn't hydrated yet (Google Drive shortcut!)
                if let Ok(link_meta) = fs::symlink_metadata(&direct) {
                    if link_meta.file_type().is_symlink() {
                        if let Some(resolved_link) = hydrate_symlink_target(&direct) {
                            if fs::metadata(&resolved_link).is_ok() {
                                current = resolved_link;
                                continue;
                            }
                        }
                    }
                }

                // Trigger FileProvider directory enumeration on `current` (with brief retry for cold cloud wake-up)
                let mut matched: Option<PathBuf> = None;
                let attempts = if is_cloud_storage_path(&current) { 2 } else { 1 };

                for attempt in 0..attempts {
                    match find_matching_child_via_readdir(&current, &part_str) {
                        Ok(Some(found)) => {
                            matched = Some(found);
                            break;
                        }
                        Ok(None) => {
                            // Even if not matched by name directly, re-check direct stat after read_dir hydration
                            if fs::metadata(&direct).is_ok() {
                                matched = Some(direct.clone());
                                break;
                            }
                            if attempt + 1 < attempts {
                                std::thread::sleep(Duration::from_millis(220));
                            }
                        }
                        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
                            return Err(format_permission_error(&current, &err));
                        }
                        Err(err) => {
                            if attempt + 1 >= attempts {
                                return Err(format!(
                                    "Directory does not exist: {} (failed reading '{}': {})",
                                    target.display(),
                                    current.display(),
                                    err
                                ));
                            }
                            std::thread::sleep(Duration::from_millis(220));
                        }
                    }
                }

                let Some(mut resolved_step) = matched else {
                    return Err(format!(
                        "Directory does not exist: {} (not found at '{}')",
                        target.display(),
                        direct.display()
                    ));
                };

                // Follow symlink or Finder Alias on the matched entry if needed
                if let Ok(step_link_meta) = fs::symlink_metadata(&resolved_step) {
                    if step_link_meta.file_type().is_symlink()
                        && fs::metadata(&resolved_step).is_err()
                    {
                        if let Some(link_target) = hydrate_symlink_target(&resolved_step) {
                            resolved_step = link_target;
                        }
                    } else if step_link_meta.is_file() {
                        if let Some(alias_target) = resolve_finder_alias(&resolved_step) {
                            resolved_step = hydrate_path_progressive(&alias_target, max_depth + 1)
                                .unwrap_or(alias_target);
                        }
                    }
                }

                current = resolved_step;
            }
        }
    }

    match fs::metadata(&current) {
        Ok(_) => Ok(current),
        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
            Err(format_permission_error(&current, &err))
        }
        Err(err) => Err(format!(
            "Directory does not exist: {} ({})",
            target.display(),
            err
        )),
    }
}

/// Resolves any user path (local, CloudStorage, Google Drive Stream, shortcuts, Finder Aliases,
/// NFC/NFD Unicode, shell-escaped, or `/Volumes/GoogleDrive` remaps) to an accessible existing path.
/// Never masks `PermissionDenied` as "Directory does not exist".
pub fn resolve_existing_path(raw: &str) -> Result<PathBuf, String> {
    let initial = expand_user_path(raw);

    // 1. Fast path: already directly accessible
    match fs::metadata(&initial) {
        Ok(meta) => {
            // If it's a Finder Alias file pointing to a folder, transparently resolve it
            if meta.is_file() {
                if let Some(alias_target) = resolve_finder_alias(&initial) {
                    if fs::metadata(&alias_target).is_ok() {
                        return Ok(alias_target);
                    }
                }
            }
            return Ok(initial);
        }
        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
            return Err(format_permission_error(&initial, &err));
        }
        Err(_) => {}
    }

    // 2. Try unescaping shell-escaped input (e.g., `My\ Drive/3.\ Recipe\ \&\ Standard`)
    if let Some(unescaped) = unescape_shell_path(raw) {
        match fs::metadata(&unescaped) {
            Ok(_) => return Ok(unescaped),
            Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
                return Err(format_permission_error(&unescaped, &err));
            }
            Err(_) => {
                if let Ok(resolved) = hydrate_path_progressive(&unescaped, 0) {
                    return Ok(resolved);
                }
            }
        }
    }

    // 3. Progressive FileProvider / CloudStorage hydration + symlink/alias + NFC/NFD resolution
    let primary_err = match hydrate_path_progressive(&initial, 0) {
        Ok(resolved) => return Ok(resolved),
        Err(err) => err,
    };

    // If permission was denied along the path, surface that immediately rather than guessing remaps
    if primary_err.starts_with("Permission denied") {
        return Err(primary_err);
    }

    // 4. Try remapping across mounted GoogleDrive* roots in ~/Library/CloudStorage
    for remapped in candidate_google_drive_remaps(&initial) {
        if fs::metadata(&remapped).is_ok() {
            return Ok(remapped);
        }
        if let Ok(resolved) = hydrate_path_progressive(&remapped, 0) {
            return Ok(resolved);
        }
    }

    Err(primary_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn cleans_quotes_file_urls_and_shell_escapes() {
        assert_eq!(
            expand_user_path("'/tmp/My Drive/3. Recipe & Standard'"),
            PathBuf::from("/tmp/My Drive/3. Recipe & Standard")
        );
        assert_eq!(
            expand_user_path("file:///tmp/My%20Drive/3.%20Recipe%20%26%20Standard"),
            PathBuf::from("/tmp/My Drive/3. Recipe & Standard")
        );
        assert_eq!(
            unescape_shell_path("/tmp/My\\ Drive/3.\\ Recipe\\ \\&\\ Standard"),
            Some(PathBuf::from("/tmp/My Drive/3. Recipe & Standard"))
        );
    }

    #[test]
    fn resolves_google_drive_style_shortcut_symlinks_and_unicode_normalization() {
        let base = std::env::temp_dir().join(format!(
            "mxplore_cloud_path_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let shortcut_target = base
            .join(".shortcut-targets-by-id")
            .join("1AbCdEf")
            .join("Candy Team 2025")
            .join("3. Recipe & Standard")
            .join("RECIPE Jelly");
        let my_drive = base.join("My Drive");

        fs::create_dir_all(&shortcut_target).unwrap();
        fs::create_dir_all(&my_drive).unwrap();

        // Simulate Google Drive Stream relative shortcut symlink inside My Drive
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            symlink(
                "../.shortcut-targets-by-id/1AbCdEf/Candy Team 2025",
                my_drive.join("Candy Team 2025"),
            )
            .unwrap();
        }

        // Resolve deep path going through the relative Google Drive shortcut symlink
        let deep_via_shortcut = my_drive
            .join("Candy Team 2025")
            .join("3. Recipe & Standard")
            .join("RECIPE Jelly");
        let resolved = resolve_existing_path(&deep_via_shortcut.to_string_lossy()).unwrap();
        assert!(resolved.is_dir());

        // Resolve shell-escaped version of the same deep path
        let escaped = format!(
            "{}/My\\ Drive/Candy\\ Team\\ 2025/3.\\ Recipe\\ \\&\\ Standard/RECIPE\\ Jelly",
            base.display()
        );
        let resolved_escaped = resolve_existing_path(&escaped).unwrap();
        assert!(resolved_escaped.is_dir());

        // Test Vietnamese NFC vs NFD folder name matching
        let nfc_folder = base.join("Tài liệu"); // NFC
        fs::create_dir_all(&nfc_folder).unwrap();
        let nfd_query = format!("{}/Ta\u{0300}i lie\u{0323}\u{0302}u", base.display()); // NFD
        let resolved_nfd = resolve_existing_path(&nfd_query).unwrap();
        assert!(resolved_nfd.is_dir());

        let _ = fs::remove_dir_all(&base);
    }
}
