import Cocoa

class ScreenDetector {

  // Window bounds use the top-left-origin Accessibility/Window Server space.
  // Unknown or off-screen bounds must not silently select Sol's previous screen.
  func detectScreens(containing windowRect: CGRect?) -> UsableScreens? {
    let screens = NSScreen.screens
    guard let firstScreen = screens.first,
          let windowRect = windowRect,
          Self.isUsableWindowRect(windowRect) else { return nil }

    var normalizedRect = windowRect
    normalizedRect.origin.y = firstScreen.frame.maxY - windowRect.maxY
    guard Self.isUsableWindowRect(normalizedRect),
          let sourceScreen = screenContaining(normalizedRect, screens: screens) else { return nil }

    return UsableScreens(currentScreen: sourceScreen)
  }

  static func isUsableWindowRect(_ rect: CGRect) -> Bool {
    return !rect.isNull && !rect.isInfinite && !rect.isEmpty
      && rect.origin.x.isFinite && rect.origin.y.isFinite
      && rect.width.isFinite && rect.height.isFinite
      && rect.maxX.isFinite && rect.maxY.isFinite
  }

  private func screenContaining(_ rect: CGRect, screens: [NSScreen]) -> NSScreen? {
    var result: NSScreen?
    var largestIntersectionArea: CGFloat = 0
    for screen in screens {
      let intersection = rect.intersection(screen.frame)
      guard !intersection.isNull && !intersection.isEmpty else { continue }
      let area = intersection.width * intersection.height
      if area > largestIntersectionArea {
        largestIntersectionArea = area
        result = screen
      }
    }
    return result
  }

}

struct UsableScreens {
  let currentScreen: NSScreen
}
