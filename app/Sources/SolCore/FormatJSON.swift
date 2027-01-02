extension JSON {
  /// The JSON text with two spaces of indentation. Only the whitespace changes: written again from its
  /// values, 1.10 would become 1.1, and a long number would lose digits.
  public static func format(_ text: String) throws(Invalid) -> String {
    _ = try JSON(text: text)  // so the rest can count on valid JSON

    var output = String.UnicodeScalarView()
    var depth = 0
    var hasJustOpened = false  // no line break yet: an empty {} or [] stays on one line
    var isInString = false
    var isEscaped = false
    func newLine() {
      output.append("\n")
      output.append(contentsOf: String(repeating: "  ", count: depth).unicodeScalars)
    }

    for character in text.unicodeScalars {
      if isInString {
        output.append(character)
        if isEscaped {
          isEscaped = false
        } else if character == "\\" {
          isEscaped = true
        } else if character == "\"" {
          isInString = false
        }
        continue
      }
      if character.properties.isWhitespace { continue }

      if character == "}" || character == "]" {
        depth -= 1
        if !hasJustOpened { newLine() }
        hasJustOpened = false
        output.append(character)
        continue
      }
      if hasJustOpened { newLine() }
      hasJustOpened = false
      output.append(character)
      switch character {
      case "\"": isInString = true
      case "{", "[":
        depth += 1
        hasJustOpened = true
      case ",": newLine()
      case ":": output.append(" ")
      default: break
      }
    }
    return String(output)
  }
}
