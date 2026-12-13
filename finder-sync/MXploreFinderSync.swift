import Cocoa
import FinderSync

@objc(MXploreFinderSync)
class MXploreFinderSync: FIFinderSync {
    private let toolbarIcon: NSImage

    override init() {
        self.toolbarIcon = MXploreFinderSync.makeToolbarTemplateImage()
        super.init()

        // Monitor all mounted paths so MXplore's toolbar icon and top-level
        // Finder right-click menu work in Home, Desktop, Downloads, CloudStorage, and Volumes.
        FIFinderSyncController.default().directoryURLs = [URL(fileURLWithPath: "/")]
    }

    // MARK: - Finder Toolbar Item

    override var toolbarItemName: String {
        return "MXplore"
    }

    override var toolbarItemToolTip: String {
        return "Open current Finder folder or selection in MXplore"
    }

    override var toolbarItemImage: NSImage {
        return toolbarIcon
    }

    // MARK: - Finder Menus (Top-level Right-Click + Toolbar Dropdown)

    override func menu(for menuKind: FIMenuKind) -> NSMenu? {
        let menu = NSMenu(title: "MXplore")
        let selectedURLs = FIFinderSyncController.default().selectedItemURLs() ?? []
        let targetURL = FIFinderSyncController.default().targetedURL()

        switch menuKind {
        case .contextualMenuForItems:
            let openTitle = selectedURLs.count == 1 && isDirectory(selectedURLs[0])
                ? "Open Folder in MXplore"
                : "Show in MXplore"

            let openItem = NSMenuItem(
                title: openTitle,
                action: #selector(openSelectedInMXplore(_:)),
                keyEquivalent: ""
            )
            openItem.image = toolbarIcon
            menu.addItem(openItem)

            let dualItem = NSMenuItem(
                title: "Open in MXplore Dual Pane",
                action: #selector(openSelectedInDualPane(_:)),
                keyEquivalent: ""
            )
            menu.addItem(dualItem)

            if !selectedURLs.isEmpty {
                let inboxItem = NSMenuItem(
                    title: selectedURLs.count == 1
                        ? "Copy to MXplore Inbox"
                        : "Copy \(selectedURLs.count) Items to MXplore Inbox",
                    action: #selector(copySelectedToInbox(_:)),
                    keyEquivalent: ""
                )
                menu.addItem(inboxItem)
            }

            return menu

        case .contextualMenuForContainer, .contextualMenuForSidebar:
            let openItem = NSMenuItem(
                title: "Open This Folder in MXplore",
                action: #selector(openTargetFolderInMXplore(_:)),
                keyEquivalent: ""
            )
            openItem.image = toolbarIcon
            menu.addItem(openItem)

            let dualItem = NSMenuItem(
                title: "Open This Folder in MXplore Dual Pane",
                action: #selector(openTargetFolderInDualPane(_:)),
                keyEquivalent: ""
            )
            menu.addItem(dualItem)

            return menu

        case .toolbarItemMenu:
            if targetURL != nil {
                let openFolderItem = NSMenuItem(
                    title: "Open This Folder in MXplore",
                    action: #selector(openTargetFolderInMXplore(_:)),
                    keyEquivalent: ""
                )
                openFolderItem.image = toolbarIcon
                menu.addItem(openFolderItem)

                let dualItem = NSMenuItem(
                    title: "Open This Folder in Dual Pane",
                    action: #selector(openTargetFolderInDualPane(_:)),
                    keyEquivalent: ""
                )
                menu.addItem(dualItem)
            }

            if !selectedURLs.isEmpty {
                let revealItem = NSMenuItem(
                    title: "Reveal Selection in MXplore",
                    action: #selector(openSelectedInMXplore(_:)),
                    keyEquivalent: ""
                )
                menu.addItem(revealItem)

                let inboxItem = NSMenuItem(
                    title: selectedURLs.count == 1
                        ? "Copy Selection to MXplore Inbox"
                        : "Copy \(selectedURLs.count) Items to MXplore Inbox",
                    action: #selector(copySelectedToInbox(_:)),
                    keyEquivalent: ""
                )
                menu.addItem(inboxItem)
            }

            if !menu.items.isEmpty {
                menu.addItem(NSMenuItem.separator())
            }

            let launchItem = NSMenuItem(
                title: "Bring MXplore to Front",
                action: #selector(focusMXplore(_:)),
                keyEquivalent: ""
            )
            menu.addItem(launchItem)

            return menu

        @unknown default:
            return nil
        }
    }

    // MARK: - Actions

    @IBAction func openSelectedInMXplore(_ sender: AnyObject?) {
        let selected = FIFinderSyncController.default().selectedItemURLs() ?? []
        if let first = selected.first {
            let action = isDirectory(first) ? "open" : "reveal"
            dispatchMXploreURL(action: action, paths: [first.path])
            return
        }
        if let target = FIFinderSyncController.default().targetedURL() {
            dispatchMXploreURL(action: "open", paths: [target.path])
        }
    }

    @IBAction func openTargetFolderInMXplore(_ sender: AnyObject?) {
        guard let target = FIFinderSyncController.default().targetedURL() else {
            focusMXplore(sender)
            return
        }
        dispatchMXploreURL(action: "open", paths: [target.path])
    }

    @IBAction func openSelectedInDualPane(_ sender: AnyObject?) {
        let selected = FIFinderSyncController.default().selectedItemURLs() ?? []
        if let first = selected.first {
            dispatchMXploreURL(action: "dual", paths: [first.path])
            return
        }
        if let target = FIFinderSyncController.default().targetedURL() {
            dispatchMXploreURL(action: "dual", paths: [target.path])
        }
    }

    @IBAction func openTargetFolderInDualPane(_ sender: AnyObject?) {
        guard let target = FIFinderSyncController.default().targetedURL() else {
            focusMXplore(sender)
            return
        }
        dispatchMXploreURL(action: "dual", paths: [target.path])
    }

    @IBAction func copySelectedToInbox(_ sender: AnyObject?) {
        let selected = FIFinderSyncController.default().selectedItemURLs() ?? []
        guard !selected.isEmpty else { return }
        dispatchMXploreURL(action: "inbox", paths: selected.map { $0.path })
    }

    @IBAction func focusMXplore(_ sender: AnyObject?) {
        dispatchMXploreURL(action: "focus", paths: [])
    }

    // MARK: - Helpers

    private func isDirectory(_ url: URL) -> Bool {
        let resolved = url.resolvingSymlinksInPath()
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: resolved.path, isDirectory: &isDir) else {
            return resolved.hasDirectoryPath || url.hasDirectoryPath
        }
        let lower = resolved.lastPathComponent.lowercased()
        if lower.hasSuffix(".app") || lower.hasSuffix(".pkg") {
            return false
        }
        return isDir.boolValue
    }

    /// Strictly RFC 3986 percent-encodes query values so `&`, `+`, `#`, `?`, `%`, spaces,
    /// and Vietnamese Unicode characters in Google Drive Stream paths survive intact.
    private static let strictQueryValueAllowed: CharacterSet = {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~/")
        return allowed
    }()

    private func dispatchMXploreURL(action: String, paths: [String]) {
        var urlString = "mxplore://\(action)"
        if !paths.isEmpty {
            let encodedPairs = paths.compactMap { path -> String? in
                guard let encoded = path.addingPercentEncoding(withAllowedCharacters: Self.strictQueryValueAllowed) else {
                    return nil
                }
                return "path=\(encoded)"
            }
            if !encodedPairs.isEmpty {
                urlString += "?" + encodedPairs.joined(separator: "&")
            }
        }
        guard let url = URL(string: urlString) else { return }
        NSWorkspace.shared.open(url)
    }

    /// Draws a crisp monochrome template folder-split icon for Finder's Toolbar & Context Menu.
    private static func makeToolbarTemplateImage() -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let image = NSImage(size: size, flipped: false) { _ in
            NSColor.labelColor.setStroke()
            NSColor.labelColor.setFill()

            // Outer folder silhouette
            let folderPath = NSBezierPath()
            folderPath.lineWidth = 1.4
            folderPath.lineJoinStyle = .round
            folderPath.lineCapStyle = .round

            folderPath.move(to: NSPoint(x: 2.0, y: 13.5))
            folderPath.line(to: NSPoint(x: 2.0, y: 4.5))
            folderPath.curve(
                to: NSPoint(x: 3.8, y: 2.8),
                controlPoint1: NSPoint(x: 2.0, y: 3.4),
                controlPoint2: NSPoint(x: 2.8, y: 2.8)
            )
            folderPath.line(to: NSPoint(x: 14.2, y: 2.8))
            folderPath.curve(
                to: NSPoint(x: 16.0, y: 4.5),
                controlPoint1: NSPoint(x: 15.2, y: 2.8),
                controlPoint2: NSPoint(x: 16.0, y: 3.4)
            )
            folderPath.line(to: NSPoint(x: 16.0, y: 11.4))
            folderPath.curve(
                to: NSPoint(x: 14.2, y: 13.1),
                controlPoint1: NSPoint(x: 16.0, y: 12.4),
                controlPoint2: NSPoint(x: 15.2, y: 13.1)
            )
            folderPath.line(to: NSPoint(x: 8.8, y: 13.1))
            folderPath.line(to: NSPoint(x: 7.4, y: 14.8))
            folderPath.line(to: NSPoint(x: 3.6, y: 14.8))
            folderPath.curve(
                to: NSPoint(x: 2.0, y: 13.5),
                controlPoint1: NSPoint(x: 2.6, y: 14.8),
                controlPoint2: NSPoint(x: 2.0, y: 14.2)
            )
            folderPath.close()
            folderPath.stroke()

            // Subtle vertical dual-pane divider inside folder (MXplore signature)
            let divider = NSBezierPath()
            divider.lineWidth = 1.25
            divider.lineCapStyle = .round
            divider.move(to: NSPoint(x: 9.0, y: 4.6))
            divider.line(to: NSPoint(x: 9.0, y: 10.6))
            divider.stroke()

            // Tiny sidebar lines on left pane
            let line1 = NSBezierPath()
            line1.lineWidth = 1.15
            line1.lineCapStyle = .round
            line1.move(to: NSPoint(x: 4.3, y: 9.2))
            line1.line(to: NSPoint(x: 6.9, y: 9.2))
            line1.move(to: NSPoint(x: 4.3, y: 6.6))
            line1.line(to: NSPoint(x: 6.9, y: 6.6))
            line1.stroke()

            // Right-pointing arrow on right pane
            let arrow = NSBezierPath()
            arrow.lineWidth = 1.2
            arrow.lineCapStyle = .round
            arrow.lineJoinStyle = .round
            arrow.move(to: NSPoint(x: 11.1, y: 9.4))
            arrow.line(to: NSPoint(x: 13.4, y: 7.9))
            arrow.line(to: NSPoint(x: 11.1, y: 6.4))
            arrow.stroke()

            return true
        }
        image.isTemplate = true
        return image
    }
}
