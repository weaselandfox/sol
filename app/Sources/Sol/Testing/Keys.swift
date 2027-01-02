#if SOL_E2E
  /// The US keyboard, so typed text takes the way of real keys.
  enum Keys {
    static let command: UInt16 = 55

    private static let plain: [Character: UInt16] = [
      "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12,
      "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23,
      "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34,
      "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46,
      ".": 47, " ": 49, "`": 50, "\r": 36, "\t": 48, "\u{7f}": 51, "\u{1b}": 53, "\u{f702}": 123,
      "\u{f703}": 124, "\u{f701}": 125, "\u{f700}": 126,
    ]
    private static let shifted = Dictionary(uniqueKeysWithValues: zip(#"!@#$%^&*()_+{}|:"<>?~"#, #"1234567890-=[]\;',./`"#))

    /// The key and whether Shift goes with it; nil for what no key types.
    static func code(for character: Character) -> (UInt16, Bool)? {
      if let code = plain[character] { return (code, false) }
      let base = shifted[character] ?? character.lowercased().first ?? character
      return plain[base].map { ($0, true) }
    }

    static func characters(for code: UInt16) -> String {
      plain.first { $0.value == code }.map { String($0.key) } ?? ""
    }

    static func unshifted(_ characters: String) -> String {
      characters.count == 1 ? characters.lowercased().map { String(shifted[$0] ?? $0) }.joined() : characters
    }
  }
#endif
