import SolCore
import SwiftUI

/// An item's icon.
struct IconView: View {
  let icon: Item.Icon

  var body: some View {
    switch icon {
    case .file(let path):
      Image(nsImage: NSWorkspace.shared.icon(forFile: (path as NSString).expandingTildeInPath))
        .resizable().scaledToFit().accessibilityHidden(true)
    case .emoji(let text):
      Text(text).font(.system(size: 19)).fixedSize()
    case .image(let name):
      Image(sol: name).resizable().scaledToFit().frame(width: 24, height: 24).accessibilityHidden(true)
    case .tinted(let name, let color):
      Image(sol: name).renderingMode(.template).resizable().scaledToFit().frame(width: 16, height: 16)
        .foregroundStyle(color)
        .frame(width: 28, height: 28)
        .background(.chip, in: .rect(cornerRadius: 8))
        .accessibilityHidden(true)
    case .bookmark(let data, let browser):
      let icon = data.flatMap(NSImage.init(data:))
      (icon.map(Image.init(nsImage:)) ?? Image(sol: "_network"))
        .resizable().scaledToFit().frame(width: 20, height: 20).clipShape(.rect(cornerRadius: 4))
        .accessibilityLabel(Text(verbatim: ""))
        .accessibilityIdentifier(icon == nil ? "bookmark-icon-generic" : "bookmark-icon")
        .overlay(alignment: .bottomTrailing) {
          Image(sol: "_\(browser.rawValue)").resizable().scaledToFit().frame(width: 16, height: 16)
            .offset(x: 4, y: 4).accessibilityHidden(true)
        }
    }
  }
}

extension Image {
  /// One of Sol's own; those whose name starts with `_` aren't offered for quick links.
  init(sol name: String) {
    self.init(nsImage: SolImages.image(name) ?? NSImage())
  }
}

enum SolImages {
  private static let folder: URL? = {
    let bundle = Bundle.main.resourceURL.flatMap { Bundle(url: $0.appending(path: "Sol_Sol.bundle")) } ?? .module
    return bundle.resourceURL?.appending(path: "icons")
  }()
  private static var loaded: [String: NSImage] = [:]

  static func image(_ name: String) -> NSImage? {
    if let image = loaded[name] { return image }
    let image = folder.flatMap { NSImage(contentsOf: $0.appending(path: "\(name).png")) }
    loaded[name] = image
    return image
  }

  static let forQuickLinks: [String] = {
    let files = folder.flatMap { try? FileManager.default.contentsOfDirectory(atPath: $0.path) } ?? []
    return files.filter { !$0.hasPrefix("_") && $0.hasSuffix(".png") }.map { String($0.dropLast(4)) }.sorted()
  }()
}
