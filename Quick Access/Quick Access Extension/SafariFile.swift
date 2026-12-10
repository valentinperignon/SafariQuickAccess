//
//  SafariFile.swift
//  Quick Access Extension
//
//  Finds Safari's data files (History.db, Bookmarks.plist). Reading them needs:
//  - the sandbox exception for ~/Library/Safari in Quick Access Extension.entitlements, and
//  - Full Disk Access, granted by the user in System Settings (macOS protects that folder).
//

import Foundation

enum SafariFile {

    enum Failure: Error {
        /// The file exists but macOS refused to open it: Full Disk Access isn't granted.
        case noAccess(path: String)
        case notFound(name: String)
        case database(String)

        var code: String {
            switch self {
            case .noAccess: return "no-access"
            case .notFound: return "not-found"
            case .database: return "database"
            }
        }

        var message: String {
            switch self {
            case .noAccess(let path): return "macOS denied access to \(path)."
            case .notFound(let name): return "Safari's \(name) wasn't found."
            case .database(let message): return message
            }
        }
    }

    /// The real home folder: `NSHomeDirectory()` points into the sandbox container.
    static var realHome: URL {
        if let pw = getpwuid(getuid()), let dir = pw.pointee.pw_dir {
            return URL(fileURLWithPath: String(cString: dir), isDirectory: true)
        }
        return URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
    }

    /// Where `name` can live. A profile with its own folder (`Profiles/<UUID>`) only ever reads from it,
    /// even before the file exists there: falling back would hand it another profile's data.
    /// Without such a folder, the profile is the default one, whose files sit in Safari's folder itself.
    static func candidatePaths(_ name: String, profile: UUID?) -> [URL] {
        let roots = [
            realHome.appendingPathComponent("Library/Safari", isDirectory: true),
            realHome.appendingPathComponent("Library/Containers/com.apple.Safari/Data/Library/Safari", isDirectory: true),
        ]
        var paths: [URL] = []
        if let profile {
            for root in roots {
                let profiles = root.appendingPathComponent("Profiles", isDirectory: true)
                let folders = (try? FileManager.default.contentsOfDirectory(atPath: profiles.path)) ?? []
                for folder in folders where folder.caseInsensitiveCompare(profile.uuidString) == .orderedSame {
                    paths.append(profiles.appendingPathComponent(folder).appendingPathComponent(name))
                }
            }
        }
        return paths.isEmpty ? roots.map { $0.appendingPathComponent(name) } : paths
    }

    /// The first candidate that can be opened. Tells "denied" (no Full Disk Access) apart from "missing".
    static func locate(_ name: String, profile: UUID?) throws(Failure) -> URL {
        var denied: String?
        for path in candidatePaths(name, profile: profile) {
            let fd = open(path.path, O_RDONLY)
            if fd >= 0 {
                close(fd)
                return path
            }
            if errno != ENOENT { denied = denied ?? path.path }
        }
        if let denied { throw .noAccess(path: denied) }
        throw .notFound(name: name)
    }
}
