import Foundation

/// What Sol works out from the query itself, above the results.
public enum Answer: Equatable, Sendable {
  public struct Side: Equatable, Sendable {
    public let label: String
    public let value: String
  }

  case text(String)
  case comparison(from: Side, to: Side)

  /// The first that fits: time zones, units, then the calculator.
  public init?(query: String, now: Date) {
    if let answer = TimezoneConversion.answer(query, now: now) ?? UnitConversion.answer(query) {
      self = answer
    } else if let value = try? Calculator.evaluate(TypedNumber.normalize(query)), !value.isNaN {
      let rounded = value.isFinite ? NumberText.round(value, decimals: 12) : value
      self = .text(NumberText.withDecimal(NumberText.short(rounded), comma: TypedNumber.usesComma(query)))
    } else {
      return nil
    }
  }

  /// Only the result itself, ready to paste (docs/fork/specs/02-copy-only-the-result.md).
  public var copied: String {
    switch self {
    case .text(let value): value
    case .comparison(_, let to): "\(to.value) \(to.label)"
    }
  }
}

extension String {
  var singleSpaced: String { split(whereSeparator: \.isWhitespace).joined(separator: " ") }

  /// The search field holds one line: each line break in pasted text becomes a space.
  public var singleLine: String {
    String(map { $0.isNewline ? " " : $0 })
  }
}
