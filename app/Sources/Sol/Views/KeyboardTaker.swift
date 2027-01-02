import SwiftUI

extension View {
  /// Gives the text field this is on the keyboard each time `isWanted` becomes true. Unlike with SwiftUI's
  /// `FocusState`, the next key is sure to go there.
  func takesKeyboard(when isWanted: Bool = true) -> some View { background(KeyboardTaker(isWanted: isWanted)) }
}

/// Lies behind a field, as SwiftUI doesn't tell which AppKit field it made.
struct KeyboardTaker: NSViewRepresentable {
  let isWanted: Bool

  final class Marker: NSView {
    fileprivate var isWaiting = false
    fileprivate var isWanted = false {
      didSet { if isWanted != oldValue { isWaiting = isWanted } }
    }
  }

  func makeNSView(context: Context) -> Marker { Marker() }

  func updateNSView(_ marker: Marker, context: Context) {
    marker.isWanted = isWanted
    // For the caret; a key that is sooner sees to it itself.
    if marker.isWaiting { Task { (marker.window as? Panel)?.drawNow() } }
  }

  static func giveKeyboard(in content: NSView) {
    guard let marker = content.first(where: { ($0 as? Marker)?.isWaiting == true }) as? Marker else { return }
    let place = marker.convert(marker.bounds, to: nil)
    let field = content.first { $0 is NSTextField && $0.convert($0.bounds, to: nil).intersects(place) }
    guard let field else { return }
    marker.isWaiting = false
    if (field as? NSTextField)?.currentEditor() == nil { content.window?.makeFirstResponder(field) }
  }
}

extension NSView {
  fileprivate func first(where isIt: (NSView) -> Bool) -> NSView? {
    if isIt(self) { return self }
    for view in subviews { if let found = view.first(where: isIt) { return found } }
    return nil
  }
}
