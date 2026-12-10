//
//  SafariBackgrounds.swift
//  Quick Access Extension
//
//  The Start Page backgrounds that ship with Safari, for the new tab page. They're HEIC (and one PNG)
//  at 6016 px, so they're scaled down and re-encoded as JPEG, which any page can show.
//  Safari's bundle is outside ~/Library, so this needs no Full Disk Access, only the sandbox exception
//  for these folders in Quick Access Extension.entitlements.
//

import Foundation
import ImageIO
import UniformTypeIdentifiers

enum SafariBackgrounds {

    struct Background {
        /// The file name, which identifies the background.
        let id: String
        let name: String
        let thumbnail: Data
        let thumbnailType: String
    }

    /// Safari lives in the system's app cryptex since macOS 13; older systems keep it in /Applications.
    private static let folders = [
        "/System/Cryptexes/App/System/Applications/Safari.app/Contents/Resources/Background Images",
        "/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app/Contents/Resources/Background Images",
        "/Applications/Safari.app/Contents/Resources/Background Images",
    ].map { URL(fileURLWithPath: $0, isDirectory: true) }

    private static let imageExtensions: Set<String> = ["heic", "png", "jpg", "jpeg"]

    private static func folder() throws(SafariFile.Failure) -> URL {
        for folder in folders where FileManager.default.fileExists(atPath: folder.path) {
            return folder
        }
        throw .notFound(name: "Background Images")
    }

    private static func files(in folder: URL) -> [URL] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names
            .filter { imageExtensions.contains(($0 as NSString).pathExtension.lowercased()) }
            .sorted()
            .map { folder.appendingPathComponent($0) }
    }

    /// Every background, with a small thumbnail (from Safari's own thumbnails when it has one).
    static func list(thumbnailSize: Int) throws(SafariFile.Failure) -> [Background] {
        let folder = try folder()
        let thumbnails = folder.appendingPathComponent("thumbnails", isDirectory: true)
        return files(in: folder).compactMap { file in
            let base = file.deletingPathExtension().lastPathComponent
            let thumbnailSource = files(in: thumbnails).first { $0.deletingPathExtension().lastPathComponent == base } ?? file
            guard let (data, type) = encode(thumbnailSource, maxPixels: thumbnailSize, quality: 0.8) else { return nil }
            return Background(id: file.lastPathComponent, name: displayName(base), thumbnail: data, thumbnailType: type)
        }
    }

    /// One background, scaled to `maxPixels` on its longest side.
    static func image(id: String, maxPixels: Int) throws(SafariFile.Failure) -> (data: Data, type: String) {
        // Only names from the folder's own listing: never a path built from the message.
        let folder = try folder()
        guard let file = files(in: folder).first(where: { $0.lastPathComponent == id }) else {
            throw .notFound(name: id)
        }
        guard let encoded = encode(file, maxPixels: maxPixels, quality: 0.85) else {
            throw .database("Couldn't decode \(id)")
        }
        return encoded
    }

    /// "Safari-Background_California-Grizzly-Bear.497" → "California Grizzly Bear", "Safari_Background_1NE45_Blue.449" → "Blue".
    static func displayName(_ base: String) -> String {
        var name = base
        if let dot = name.lastIndex(of: "."), name[name.index(after: dot)...].allSatisfy(\.isNumber) {
            name = String(name[..<dot])
        }
        for pattern in [#"^Safari[_-]Background_"#, #"^\d+NE\d+_"#, #"^Emoji_"#] {
            name = name.replacingOccurrences(of: pattern, with: "", options: .regularExpression)
        }
        return name.replacingOccurrences(of: "[-_]+", with: " ", options: .regularExpression)
    }

    /// Scales and re-encodes: JPEG, or PNG when the image has transparency.
    private static func encode(_ url: URL, maxPixels: Int, quality: Double) -> (Data, String)? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }

        // Ask the file, not the scaled image: scaling always adds an alpha channel.
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let hasAlpha = properties?[kCGImagePropertyHasAlpha] as? Bool ?? false
        let type = hasAlpha ? UTType.png : UTType.jpeg
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return (data as Data, type.preferredMIMEType ?? "image/jpeg")
    }
}
