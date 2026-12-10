// Renders the extension's PNG icons. Run: swift scripts/make-icons.swift Extension/images
import AppKit

let out = URL(fileURLWithPath: CommandLine.arguments.dropFirst().first ?? "Extension/images")

func render(_ size: Int, to name: String, draw: (CGContext, CGFloat) -> Void) {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    draw(NSGraphicsContext.current!.cgContext, CGFloat(size))
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent(name))
}

func symbol(_ name: String, pointSize: CGFloat, color: NSColor) -> NSImage {
    let config = NSImage.SymbolConfiguration(pointSize: pointSize, weight: .semibold)
        .applying(.init(paletteColors: [color]))
    return NSImage(systemSymbolName: name, accessibilityDescription: nil)!.withSymbolConfiguration(config)!
}

func drawCentered(_ image: NSImage, in s: CGFloat) {
    let r = NSRect(x: (s - image.size.width) / 2, y: (s - image.size.height) / 2,
                   width: image.size.width, height: image.size.height)
    image.draw(in: r)
}

// Coloured icon: gradient squircle with a white command glyph.
for size in [48, 96, 128, 256, 512, 1024] {
    render(size, to: "icon-\(size).png") { ctx, s in
        let inset = s * 0.1
        let rect = CGRect(x: inset, y: inset, width: s - 2 * inset, height: s - 2 * inset)
        let path = CGPath(roundedRect: rect, cornerWidth: rect.width * 0.23, cornerHeight: rect.width * 0.23, transform: nil)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.01), blur: s * 0.03, color: NSColor.black.withAlphaComponent(0.3).cgColor)
        ctx.addPath(path); ctx.setFillColor(NSColor.black.cgColor); ctx.fillPath()
        ctx.restoreGState()
        ctx.addPath(path); ctx.clip()
        let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [
            NSColor(red: 0.36, green: 0.55, blue: 1.0, alpha: 1).cgColor,
            NSColor(red: 0.42, green: 0.22, blue: 0.92, alpha: 1).cgColor,
        ] as CFArray, locations: [0, 1])!
        ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: s), end: CGPoint(x: s, y: 0), options: [])
        drawCentered(symbol("command", pointSize: s * 0.36, color: .white), in: s)
    }
}

// Toolbar icons: black glyph on transparent background (Safari tints them).
for size in [16, 19, 32, 38] {
    render(size, to: "toolbar-\(size).png") { _, s in
        drawCentered(symbol("command", pointSize: s * 0.62, color: .black), in: s)
    }
}
print("Icons written to \(out.path)")
