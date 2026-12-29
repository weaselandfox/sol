import Cocoa

/// The glass every window of Sol is made of: a blur of what is behind the window, a tint that keeps
/// text readable over anything, and a thin edge that is brightest at the top.
/// Give it to a borderless window with a clear background, and add content with `addContent`.
final class GlassView: NSVisualEffectView {
  static let panelRadius: CGFloat = 24
  static let toastRadius: CGFloat = 18

  private let radius: CGFloat
  /// Over the blur, under the content.
  private let tint = NSView()
  /// Holds the content and cuts it off at the round corners.
  private let content = NSView()
  private let edge: GlassEdgeView

  init(frame: NSRect, radius: CGFloat) {
    self.radius = radius
    self.edge = GlassEdgeView(radius: radius)
    super.init(frame: frame)

    autoresizingMask = [.width, .height]
    material = .hudWindow
    blendingMode = .behindWindow
    state = .active
    // Cuts the blur, and with it the window's shadow. A corner radius on the layer wouldn't.
    maskImage = Self.mask(radius: radius)
    wantsLayer = true

    for view in [tint, content, edge] {
      view.frame = bounds
      view.autoresizingMask = [.width, .height]
      view.wantsLayer = true
      addSubview(view)
    }
    // The mask only cuts the blur, not the views on it.
    for view in [tint, content] {
      view.layer?.cornerRadius = radius
      view.layer?.masksToBounds = true
    }
    updateTint()
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  func addContent(_ view: NSView) {
    content.addSubview(view)
  }

  override func viewDidChangeEffectiveAppearance() {
    super.viewDidChangeEffectiveAppearance()
    updateTint()
  }

  private func updateTint() {
    tint.layer?.backgroundColor =
      effectiveAppearance.isDark
      ? NSColor(srgbRed: 0.075, green: 0.078, blue: 0.098, alpha: 0.7).cgColor
      : NSColor(white: 1, alpha: 0.55).cgColor
  }

  private static func mask(radius: CGFloat) -> NSImage {
    let side = radius * 2 + 1
    let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
      NSColor.black.setFill()
      NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius).fill()
      return true
    }
    image.capInsets = NSEdgeInsets(top: radius, left: radius, bottom: radius, right: radius)
    image.resizingMode = .stretch
    return image
  }
}

/// The light on the edge of the glass. Lets every click through.
private final class GlassEdgeView: NSView {
  private let radius: CGFloat
  private let gradient = CAGradientLayer()
  private let line = CAShapeLayer()

  init(radius: CGFloat) {
    self.radius = radius
    super.init(frame: .zero)
    wantsLayer = true
    line.fillColor = nil
    line.strokeColor = NSColor.black.cgColor
    line.lineWidth = 1
    gradient.mask = line
    layer?.addSublayer(gradient)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    gradient.frame = bounds
    line.frame = bounds
    line.path = CGPath(
      roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), cornerWidth: radius - 0.5,
      cornerHeight: radius - 0.5, transform: nil)
    // From the bright top edge to the rest within the height of the corners.
    gradient.startPoint = CGPoint(x: 0.5, y: 1)
    gradient.endPoint = CGPoint(x: 0.5, y: 0)
    gradient.locations = [0, NSNumber(value: Double(min(1, radius / max(bounds.height, 1)))), 1]
    updateColors()
    CATransaction.commit()
  }

  override func viewDidChangeEffectiveAppearance() {
    super.viewDidChangeEffectiveAppearance()
    updateColors()
  }

  private func updateColors() {
    let alphas: [CGFloat] = effectiveAppearance.isDark ? [0.34, 0.12, 0.08] : [0.95, 0.5, 0.4]
    gradient.colors = alphas.map { NSColor(white: 1, alpha: $0).cgColor }
  }
}

extension NSAppearance {
  var isDark: Bool { bestMatch(from: [.aqua, .darkAqua]) == .darkAqua }
}
