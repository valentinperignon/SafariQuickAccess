//
//  SafariBookmarks.swift
//  Quick Access Extension
//
//  Reads Safari's bookmarks, Favorites and Reading List from Bookmarks.plist, for Safari versions
//  that don't give web extensions the bookmarks API. Same requirements as SafariHistory:
//  the sandbox exception for ~/Library/Safari, and Full Disk Access.
//

import Foundation

enum SafariBookmarks {

    struct Entry {
        let url: String
        let title: String
        /// Folder path, e.g. ["Favorites", "Work"].
        let folder: [String]
        let inFavorites: Bool
        let readingList: Bool
    }

    private static let favoritesFolder = "BookmarksBar"
    private static let readingListFolder = "com.apple.ReadingList"

    /// Safari's internal folder names, as Safari shows them.
    private static let displayNames = [
        favoritesFolder: "Favorites",
        "BookmarksMenu": "Bookmarks Menu",
        readingListFolder: "Reading List",
    ]

    static func read() throws(SafariFile.Failure) -> (entries: [Entry], path: String) {
        let path = try SafariFile.locate("Bookmarks.plist", profile: nil)
        let root: Any
        do {
            let data = try Data(contentsOf: path)
            root = try PropertyListSerialization.propertyList(from: data, format: nil)
        } catch {
            throw .database("Couldn't read Bookmarks.plist: \(error.localizedDescription)")
        }
        guard let root = root as? [String: Any] else { throw .database("Unexpected Bookmarks.plist format") }

        return (parse(root), path.path)
    }

    static func parse(_ root: [String: Any]) -> [Entry] {
        var entries: [Entry] = []
        walk(root, path: [], into: &entries)
        return entries
    }

    private static func walk(_ node: [String: Any], path: [String], into entries: inout [Entry]) {
        switch node["WebBookmarkType"] as? String {
        case "WebBookmarkTypeLeaf":
            guard let url = node["URLString"] as? String, url.hasPrefix("http://") || url.hasPrefix("https://") else { return }
            let title = (node["URIDictionary"] as? [String: Any])?["title"] as? String
            entries.append(Entry(
                url: url,
                title: title?.isEmpty == false ? title! : url,
                folder: path.map { displayNames[$0] ?? $0 },
                inFavorites: path.first == favoritesFolder,
                readingList: path.first == readingListFolder
            ))
        case "WebBookmarkTypeList":
            // The root has no title; its children are the top-level folders.
            let title = (node["Title"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            let next = title.map { path + [$0] } ?? path
            for child in node["Children"] as? [[String: Any]] ?? [] {
                walk(child, path: next, into: &entries)
            }
        default:
            return // WebBookmarkTypeProxy (the History entry) and anything new.
        }
    }
}
