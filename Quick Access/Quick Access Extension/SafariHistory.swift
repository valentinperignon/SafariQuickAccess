//
//  SafariHistory.swift
//  Quick Access Extension
//
//  Reads Safari's browsing history from its SQLite database (History.db).
//  Safari doesn't expose history to web extensions. See SafariFile for the access it needs.
//

import Foundation
import SQLite3

enum SafariHistory {

    struct Entry {
        let url: String
        let title: String
        let visits: Int
        /// Last visit, in milliseconds since 1970.
        let lastVisit: Double
    }

    /// Seconds between 1970 and 2001 (Safari stores visit times as Core Data timestamps).
    private static let referenceDateOffset = 978_307_200.0

    /// Recently and frequently visited pages, one entry per URL. Safari profiles keep their own history.
    static func read(profile: UUID?, recent: Int, frequent: Int) throws(SafariFile.Failure) -> (entries: [Entry], path: String) {
        let path = try SafariFile.locate("History.db", profile: profile)
        return (try read(databaseAt: path, recent: recent, frequent: frequent), path.path)
    }

    /// Copies the database (with its WAL, which holds the latest visits) and queries the copy:
    /// Safari keeps the original open, and a read-only sandbox can't create the shared-memory file SQLite needs.
    static func read(databaseAt source: URL, recent: Int, frequent: Int) throws(SafariFile.Failure) -> [Entry] {
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent("history-\(UUID().uuidString)", isDirectory: true)
        defer { try? fm.removeItem(at: folder) }
        do {
            try fm.createDirectory(at: folder, withIntermediateDirectories: true)
            let copy = folder.appendingPathComponent("History.db")
            try fm.copyItem(at: source, to: copy)
            for suffix in ["-wal", "-shm"] {
                let sidecar = URL(fileURLWithPath: source.path + suffix)
                if fm.fileExists(atPath: sidecar.path) {
                    try? fm.copyItem(at: sidecar, to: URL(fileURLWithPath: copy.path + suffix))
                }
            }
            return try query(copy, recent: recent, frequent: frequent)
        } catch let failure as SafariFile.Failure {
            throw failure
        } catch {
            throw .database("Couldn't copy \(source.lastPathComponent): \(error.localizedDescription)")
        }
    }

    private static func query(_ path: URL, recent: Int, frequent: Int) throws(SafariFile.Failure) -> [Entry] {
        var db: OpaquePointer?
        guard sqlite3_open_v2(path.path, &db, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK, let db else {
            let message = db.map { String(cString: sqlite3_errmsg($0)) } ?? "unknown error"
            sqlite3_close(db)
            throw .database("Couldn't open History.db: \(message)")
        }
        defer { sqlite3_close(db) }

        // Only visits that loaded and didn't redirect elsewhere; the title is the latest one known for the URL.
        func sql(orderBy: String) -> String {
            """
            SELECT i.url,
                   (SELECT t.title FROM history_visits t
                     WHERE t.history_item = i.id AND t.title IS NOT NULL AND t.title != ''
                     ORDER BY t.visit_time DESC LIMIT 1),
                   i.visit_count,
                   MAX(v.visit_time) AS last
              FROM history_items i
              JOIN history_visits v ON v.history_item = i.id
             WHERE v.load_successful = 1 AND v.redirect_destination IS NULL
             GROUP BY i.id
             ORDER BY \(orderBy)
             LIMIT ?
            """
        }

        var entries: [Entry] = []
        var seen = Set<String>()
        for (order, limit) in [("last DESC", recent), ("i.visit_count DESC", frequent)] where limit > 0 {
            for entry in try rows(db, sql(orderBy: order), limit: limit) where seen.insert(entry.url).inserted {
                entries.append(entry)
            }
        }
        return entries
    }

    private static func rows(_ db: OpaquePointer, _ sql: String, limit: Int) throws(SafariFile.Failure) -> [Entry] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else {
            throw .database("Unexpected History.db format: \(String(cString: sqlite3_errmsg(db)))")
        }
        defer { sqlite3_finalize(statement) }
        sqlite3_bind_int(statement, 1, Int32(limit))

        var entries: [Entry] = []
        while true {
            let step = sqlite3_step(statement)
            if step == SQLITE_DONE { break }
            guard step == SQLITE_ROW else {
                throw .database("Couldn't read History.db: \(String(cString: sqlite3_errmsg(db)))")
            }
            guard let urlText = sqlite3_column_text(statement, 0) else { continue }
            let url = String(cString: urlText)
            guard url.hasPrefix("http://") || url.hasPrefix("https://") else { continue }
            let title = sqlite3_column_text(statement, 1).map { String(cString: $0) } ?? ""
            entries.append(Entry(
                url: url,
                title: title,
                visits: Int(sqlite3_column_int64(statement, 2)),
                lastVisit: ((sqlite3_column_double(statement, 3) + referenceDateOffset) * 1000).rounded()
            ))
        }
        return entries
    }
}
