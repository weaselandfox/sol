import Foundation

/// A number with any mix of commas and dots, for the calculator and unit conversions
/// (docs/fork/specs/01-calculator-separators.md).
struct TypedNumber {
  /// The number as Swift reads it: `1234.5`.
  let text: String
  /// The separator typed before the decimals; nil when there are none.
  let decimal: Character?

  // A separator counts only between digits, so the comma in `max(1, 2)` is not part of a number.
  // A number that starts with a dot is left as typed: `max(.5,200)` has two arguments.
  static let pattern = Pattern(#"(?<![.\d])\d+(?:[.,]\d+)+(?:e[+-]?\d+)?"#, ignoringCase: true)
  // Digits, or groups of three with the same separator before each.
  private static let whole = Pattern(#"^(?:\d*|\d{1,3}([.,])\d{3}(?:\1\d{3})*)$"#)
  private static let thousands = Pattern(#"^[1-9]\d{0,2}$"#)

  /// Nil when its thousands aren't groups of three (`1.2.3`).
  init?(_ typed: String) {
    let exponentStart = typed.firstIndex { $0 == "e" || $0 == "E" } ?? typed.endIndex
    let (mantissa, exponent) = (typed[..<exponentStart], typed[exponentStart...])
    decimal = Self.decimalSeparator(mantissa, hasExponent: !exponent.isEmpty)
    let end = decimal.flatMap { mantissa.lastIndex(of: $0) } ?? mantissa.endIndex
    guard Self.whole.matches(String(mantissa[..<end])) else { return nil }
    let digits = mantissa[..<end].filter { $0 != "." && $0 != "," }
    let fraction = decimal == nil ? "" : "." + mantissa[end...].dropFirst()
    text = digits + fraction + exponent
  }

  /// The separator before the decimals; nil when there are none, only thousands.
  private static func decimalSeparator(_ mantissa: Substring, hasExponent: Bool) -> Character? {
    let separators = mantissa.filter { $0 == "." || $0 == "," }
    guard let last = separators.last else { return nil }
    if separators.count > 1 { return separators.allSatisfy { $0 == last } ? nil : last }
    let parts = mantissa.split(separator: last, omittingEmptySubsequences: false)
    let isThousands =
      parts[1].count == 3 && thousands.matches(String(parts[0]))  // not 0.125 or 1234.567
      && !hasExponent  // nor 1.234e3
    return isThousands ? nil : last
  }

  /// The query with its numbers as Swift reads them.
  static func normalize(_ query: String) -> String {
    pattern.replace(in: query) { TypedNumber($0)?.text ?? $0 }
  }

  /// A decimal comma if the query has one.
  static func usesComma(_ query: String) -> Bool {
    pattern.all(in: query).contains { TypedNumber($0)?.decimal == "," }
  }
}

/// How Sol writes numbers: as short as possible, and without an exponent up to 21 digits.
enum NumberText {
  static func short(_ value: Double) -> String {
    if value.isNaN { return "NaN" }
    if value.isInfinite { return value < 0 ? "-Infinity" : "Infinity" }
    if value == 0 { return "0" }
    // Swift gives the shortest digits; only where it puts the point and the exponent differs.
    let parts = "\(abs(value))".lowercased().split(separator: "e")
    let mantissa = parts[0].split(separator: ".")
    let fraction = mantissa.count > 1 && mantissa[1] != "0" ? mantissa[1] : ""
    var digits = String(mantissa[0] + fraction)
    var point = mantissa[0].count + (parts.count > 1 ? Int(parts[1]) ?? 0 : 0)
    while digits.hasPrefix("0") {
      digits.removeFirst()
      point -= 1
    }
    while digits.hasSuffix("0") { digits.removeLast() }

    let text: String
    if point > 21 || point < -5 {
      let exponent = point - 1
      let rest = digits.dropFirst()
      text = "\(digits.prefix(1))\(rest.isEmpty ? "" : ".\(rest)")e\(exponent < 0 ? "-" : "+")\(abs(exponent))"
    } else if point <= 0 {
      text = "0." + String(repeating: "0", count: -point) + digits
    } else if digits.count <= point {
      text = digits + String(repeating: "0", count: point - digits.count)
    } else {
      text = "\(digits.prefix(point)).\(digits.dropFirst(point))"
    }
    return value < 0 ? "-" + text : text
  }

  /// Rounded to a number of decimals, halves up.
  static func round(_ value: Double, decimals: Double) -> Double {
    let scale = pow(10, decimals)
    return ((value + .ulpOfOne) * scale + 0.5).rounded(.down) / scale
  }

  static func withDecimal(_ text: String, comma: Bool) -> String {
    comma ? text.replacing(".", with: ",", maxReplacements: 1) : text
  }
}
