import SolCore
import SwiftUI

/// Sizes the panel's height is made of.
nonisolated enum Metrics {
  static let width = 700.0
  static let full = 450.0
  static let field = 62.0
  static let row = 48.0
  /// How many fit.
  static let rows = 7
  static let belowRows = 2.0
  static let footer = 50.0
  static let bar = 38.0
}

/// The glass look: neutral, translucent, no accent colour.
extension ShapeStyle where Self == Color {
  static var strong: Color { .adaptive(light: 0x0F1013, dark: 0xF8F8FA) }
  static var quiet: Color { .adaptive(light: 0x474A53, dark: 0xCDCFD8) }
  /// Small things on the glass: keys, icon backgrounds.
  static var chip: Color { .adaptive(light: 0x000000, 0.06, dark: 0xFFFFFF, 0.11) }
  /// What lies over the content: the question.
  static var sheet: Color { .adaptive(light: 0xFBFBFD, dark: 0x2A2B32) }
  /// Between rows.
  static var line: Color { .adaptive(light: 0x000000, 0.08, dark: 0xFFFFFF, 0.08) }
  /// A group of settings.
  static var card: Color { .adaptive(light: 0xFFFFFF, 0.44, dark: 0xFFFFFF, 0.07) }
  static var cardEdge: Color { .adaptive(light: 0xFFFFFF, 0.6, dark: 0xFFFFFF, 0.12) }
  /// A small button in a row of a card, or a field.
  static var control: Color { .adaptive(light: 0xFFFFFF, 0.62, dark: 0xFFFFFF, 0.11) }
  static var sheetEdge: Color { .adaptive(light: 0x000000, 0.1, dark: 0xFFFFFF, 0.15) }
  /// The one strong colour: the main key and button.
  static var filled: Color { .adaptive(light: 0x101114, dark: 0xF8F8FA) }
  static var onFilled: Color { .adaptive(light: 0xFFFFFF, dark: 0x141519) }
}

extension Color {
  nonisolated static func adaptive(light: Int, _ lightAlpha: Double = 1, dark: Int, _ darkAlpha: Double = 1) -> Color {
    func color(_ hex: Int, _ alpha: Double) -> NSColor {
      NSColor(
        srgbRed: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255,
        alpha: alpha)
    }
    return Color(nsColor: NSColor(name: nil) { $0.isDark ? color(dark, darkAlpha) : color(light, lightAlpha) })
  }
}

extension NSAppearance {
  nonisolated var isDark: Bool { bestMatch(from: [.aqua, .darkAqua]) == .darkAqua }
}

extension View {
  /// What every window of Sol is made of: macOS' glass under a veil that keeps text readable over anything.
  /// A thinner veil lets more through; this one still does it over white in dark mode and black in light.
  func glass(cornerRadius: Double) -> some View {
    let shape = RoundedRectangle(cornerRadius: cornerRadius)
    return background(Color.adaptive(light: 0xFFFFFF, 0.3, dark: 0x1B1C22, 0.45), in: shape)
      .clipShape(shape)
      .glassEffect(.regular, in: shape)
  }

  /// A second piece of glass on the panel, for what is selected.
  func selection(_ isSelected: Bool, cornerRadius: Double = 14) -> some View {
    let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
    return background {
      if isSelected {
        shape.fill(Color.adaptive(light: 0xFFFFFF, 0.68, dark: 0xFFFFFF, 0.13))
          .strokeBorder(Color.adaptive(light: 0xFFFFFF, 0.95, dark: 0xFFFFFF, 0.2), lineWidth: 0.5)
          .shadow(color: .adaptive(light: 0x000000, 0.1, dark: 0x000000, 0.35), radius: 5, y: 3)
      }
    }
  }

  /// One element with parts, for screen readers and for the tests, which read the same tree.
  func group(_ id: String) -> some View {
    accessibilityElement(children: .contain).accessibilityIdentifier(id)
  }
}

/// The keys of a saved shortcut.
struct KeyCaps: View {
  let shortcut: String

  var body: some View {
    HStack(spacing: 4) {
      ForEach(Shortcut.symbols(shortcut), id: \.self) { KeyCap(symbol: $0) }
    }
  }
}

struct KeyCap: View {
  let symbol: String
  var isPrimary = false

  var body: some View {
    Text(symbol)
      .font(.system(size: 11, weight: .medium))
      .foregroundStyle(isPrimary ? .onFilled : .quiet)
      .padding(.horizontal, 4)
      .frame(minWidth: 20, minHeight: 20)
      .background(isPrimary ? .filled : .chip, in: .rect(cornerRadius: 6))
  }
}
