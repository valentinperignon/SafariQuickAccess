//
//  SafariWebExtensionHandler.swift
//  Quick Access Extension
//
//  Answers browser.runtime.sendNativeMessage from background.js.
//
//  { type: "history", recent, frequent }
//    → { ok: true, path, items: [[url, title, visits, lastVisitMs], …] }
//  { type: "bookmarks" }
//    → { ok: true, path, items: [[url, title, folderPath, inFavorites, readingList], …] }
//
//  { type: "backgrounds" }
//    → { ok: true, items: [{ id, name, thumbnail: dataURL }, …] }   Safari's Start Page backgrounds
//  { type: "background", id }
//    → { ok: true, dataUrl }
//
//  Failures: { ok: false, code: "no-access" | "not-found" | "database", error }
//

import Foundation
import SafariServices
import os.log

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {

    private static let log = Logger(subsystem: "dev.valentin.QuickAccess.Extension", category: "native")

    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem
        let profile: UUID?
        if #available(macOS 14.0, *) {
            profile = request?.userInfo?[SFExtensionProfileKey] as? UUID
        } else {
            profile = request?.userInfo?["profile"] as? UUID
        }
        let message = request?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]

        DispatchQueue.global(qos: .userInitiated).async {
            let reply = Self.reply(to: message, profile: profile)
            let response = NSExtensionItem()
            response.userInfo = [SFExtensionMessageKey: reply]
            context.completeRequest(returningItems: [response], completionHandler: nil)
        }
    }

    private static func reply(to message: [String: Any], profile: UUID?) -> [String: Any] {
        switch message["type"] as? String {
        case "history":
            let recent = min(max(message["recent"] as? Int ?? 3000, 0), 20_000)
            let frequent = min(max(message["frequent"] as? Int ?? 1000, 0), 20_000)
            do {
                let (entries, path) = try SafariHistory.read(profile: profile, recent: recent, frequent: frequent)
                log.info("Read \(entries.count) history entries from \(path, privacy: .public)")
                return [
                    "ok": true,
                    "path": path,
                    "items": entries.map { [$0.url, $0.title, $0.visits, $0.lastVisit] as [Any] },
                ]
            } catch {
                log.error("History unavailable: \(error.message, privacy: .public)")
                return ["ok": false, "code": error.code, "error": error.message]
            }
        case "bookmarks":
            do {
                let (entries, path) = try SafariBookmarks.read()
                log.info("Read \(entries.count) bookmarks from \(path, privacy: .public)")
                return [
                    "ok": true,
                    "path": path,
                    "items": entries.map { [$0.url, $0.title, $0.folder, $0.inFavorites, $0.readingList] as [Any] },
                ]
            } catch {
                log.error("Bookmarks unavailable: \(error.message, privacy: .public)")
                return ["ok": false, "code": error.code, "error": error.message]
            }
        case "backgrounds":
            do {
                let backgrounds = try SafariBackgrounds.list(thumbnailSize: 240)
                return [
                    "ok": true,
                    "items": backgrounds.map {
                        ["id": $0.id, "name": $0.name, "thumbnail": dataURL($0.thumbnail, type: $0.thumbnailType)]
                    },
                ]
            } catch {
                log.error("Backgrounds unavailable: \(error.message, privacy: .public)")
                return ["ok": false, "code": error.code, "error": error.message]
            }
        case "background":
            do {
                let (data, type) = try SafariBackgrounds.image(id: message["id"] as? String ?? "", maxPixels: 2560)
                return ["ok": true, "dataUrl": dataURL(data, type: type)]
            } catch {
                return ["ok": false, "code": error.code, "error": error.message]
            }
        default:
            return ["ok": false, "code": "unknown", "error": "Unknown message"]
        }
    }

    private static func dataURL(_ data: Data, type: String) -> String {
        "data:\(type);base64,\(data.base64EncodedString())"
    }
}
