import Foundation

/// A regular expression that never changes. `NSRegularExpression` is safe to use from any thread.
struct Pattern: Sendable {
  private let expression: NSRegularExpression

  init(_ pattern: String, ignoringCase: Bool = false) {
    // A pattern is a constant of Sol, so a wrong one is a mistake in the code.
    expression = try! NSRegularExpression(
      pattern: pattern, options: ignoringCase ? [.caseInsensitive] : [])
  }

  func matches(_ text: String) -> Bool { groups(text) != nil }

  /// The whole first match and its groups; nil without a match. A group that took no part is nil.
  func groups(_ text: String) -> [String?]? {
    expression.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
      .map { match in
        (0..<match.numberOfRanges).map { Range(match.range(at: $0), in: text).map { String(text[$0]) } }
      }
  }

  func all(in text: String) -> [String] {
    expression.matches(in: text, range: NSRange(text.startIndex..., in: text))
      .compactMap { Range($0.range, in: text).map { String(text[$0]) } }
  }

  func replace(in text: String, with replacement: (String) -> String) -> String {
    var result = ""
    var end = text.startIndex
    for match in expression.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
      guard let range = Range(match.range, in: text) else { continue }
      result += text[end..<range.lowerBound] + replacement(String(text[range]))
      end = range.upperBound
    }
    return result + text[end...]
  }

  func remove(from text: String) -> String { replace(in: text) { _ in "" } }
}
