import Foundation

/// JSON that keeps the order of its keys and its numbers as they were written. Foundation's doesn't, and
/// these are files that the user edits by hand.
public enum JSON: Sendable {
  case null
  case bool(Bool)
  /// As text: `1.10` and a number with more digits than a Double holds stay what they are.
  case number(String)
  case string(String)
  case array([JSON])
  case object(Object)

  public struct Object: Sendable {
    public private(set) var keys: [String] = []
    private var values: [String: JSON] = [:]

    public init() {}

    public subscript(key: String) -> JSON? {
      get { values[key] }
      set {
        if newValue == nil { keys.removeAll { $0 == key } } else if values[key] == nil { keys.append(key) }
        values[key] = newValue
      }
    }

    public var entries: [(key: String, value: JSON)] { keys.map { ($0, values[$0]!) } }

    /// The same, in the order of `other` as far as that has the keys.
    func ordered(as other: Object) -> Object {
      var result = Object()
      for key in other.keys + keys { result[key] = values[key] }
      return result
    }
  }

  /// The JSON in a text. Throws when it isn't valid.
  public init(text: String) throws(Invalid) {
    var parser = Parser(text)
    self = try parser.document()
  }

  public struct Invalid: Error {}

  // MARK: Reading and making values

  public var string: String? { if case .string(let text) = self { text } else { nil } }
  public var bool: Bool? { if case .bool(let value) = self { value } else { nil } }
  public var array: [JSON]? { if case .array(let values) = self { values } else { nil } }
  public var object: Object? { if case .object(let object) = self { object } else { nil } }
  public var double: Double? { if case .number(let text) = self { Double(text) } else { nil } }

  public static func double(_ value: Double) -> JSON {
    guard value.isFinite else { return .null }
    return .number(value == value.rounded() && abs(value) < 1e15 ? String(Int(value)) : "\(value)")
  }

  /// An object from a dictionary, which has no order of its own: by the alphabet.
  public static func object<Value>(_ values: [String: Value], _ json: (Value) -> JSON) -> JSON {
    var object = Object()
    for (key, value) in values.sorted(by: { $0.key < $1.key }) { object[key] = json(value) }
    return .object(object)
  }

  // MARK: Writing

  /// Two spaces of indentation; without, all on one line.
  public func text(indented: Bool = true) -> String {
    var text = ""
    write(to: &text, indentation: indented ? "\n" : nil)
    return text
  }

  private func write(to text: inout String, indentation: String?) {
    func list(_ open: String, _ close: String, _ count: Int, _ item: (Int, String?) -> Void) {
      text += open
      let inner = indentation.map { $0 + "  " }
      for index in 0..<count {
        if index > 0 { text += "," }
        text += inner ?? ""
        item(index, inner)
      }
      if count > 0 { text += indentation ?? "" }
      text += close
    }
    switch self {
    case .null: text += "null"
    case .bool(let value): text += value ? "true" : "false"
    case .number(let number): text += number
    case .string(let string): Self.write(string, to: &text)
    case .array(let values):
      list("[", "]", values.count) { values[$0].write(to: &text, indentation: $1) }
    case .object(let object):
      let entries = object.entries
      list("{", "}", entries.count) {
        Self.write(entries[$0].key, to: &text)
        text += $1 == nil ? ":" : ": "
        entries[$0].value.write(to: &text, indentation: $1)
      }
    }
  }

  private static func write(_ string: String, to text: inout String) {
    text += "\""
    for scalar in string.unicodeScalars {
      switch scalar {
      case "\"": text += "\\\""
      case "\\": text += "\\\\"
      case "\n": text += "\\n"
      case "\r": text += "\\r"
      case "\t": text += "\\t"
      case "\u{8}": text += "\\b"
      case "\u{c}": text += "\\f"
      case ..<" ": text += "\\u" + String(format: "%04x", scalar.value)
      default: text.unicodeScalars.append(scalar)
      }
    }
    text += "\""
  }
}

extension JSON: Equatable {
  /// The same values, whatever the order of the keys and the way numbers are written.
  public static func == (a: JSON, b: JSON) -> Bool {
    switch (a, b) {
    case (.null, .null): true
    case (.bool(let a), .bool(let b)): a == b
    case (.number(let x), .number(let y)): x == y || a.double == b.double
    case (.string(let a), .string(let b)): a == b
    case (.array(let a), .array(let b)): a == b
    case (.object(let a), .object(let b)): a == b
    default: false
    }
  }
}

extension JSON.Object: Equatable {
  public static func == (a: Self, b: Self) -> Bool { a.values == b.values }
}

private struct Parser {
  private let bytes: [UInt8]
  private var index = 0
  private var depth = 0
  // Deeper than anyone writes, and far from what the stack can take
  private static let maxDepth = 500

  init(_ text: String) { bytes = Array(text.utf8) }

  private var next: UInt8? { index < bytes.count ? bytes[index] : nil }

  mutating func document() throws(JSON.Invalid) -> JSON {
    let value = try value()
    guard next == nil else { throw JSON.Invalid() }
    return value
  }

  private mutating func skipSpace() {
    while let byte = next, byte == 0x20 || byte == 0x0A || byte == 0x0D || byte == 0x09 { index += 1 }
  }

  /// Takes this character if it comes next.
  private mutating func take(_ character: Unicode.Scalar) -> Bool {
    guard next == UInt8(ascii: character) else { return false }
    index += 1
    return true
  }

  private mutating func value() throws(JSON.Invalid) -> JSON {
    skipSpace()
    defer { skipSpace() }
    switch next {
    case UInt8(ascii: "{"): return .object(try object())
    case UInt8(ascii: "["): return .array(try array())
    case UInt8(ascii: "\""): return .string(try string())
    default: break
    }
    let start = index
    while let byte = next, byte >= 0x2B, byte != UInt8(ascii: ","), byte != UInt8(ascii: "]"), byte != UInt8(ascii: "}") {
      index += 1
    }
    let word = String(decoding: bytes[start..<index], as: UTF8.self)
    switch word {
    case "null": return .null
    case "true": return .bool(true)
    case "false": return .bool(false)
    default:
      guard Self.number.matches(word) else { throw JSON.Invalid() }
      return .number(word)
    }
  }

  private static let number = Pattern(#"^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$"#)

  private mutating func open() throws(JSON.Invalid) {
    index += 1
    depth += 1
    guard depth < Self.maxDepth else { throw JSON.Invalid() }
    skipSpace()
  }

  private mutating func array() throws(JSON.Invalid) -> [JSON] {
    try open()
    defer { depth -= 1 }
    var values: [JSON] = []
    if take("]") { return values }
    repeat { values.append(try value()) } while take(",")
    guard take("]") else { throw JSON.Invalid() }
    return values
  }

  private mutating func object() throws(JSON.Invalid) -> JSON.Object {
    try open()
    defer { depth -= 1 }
    var object = JSON.Object()
    if take("}") { return object }
    repeat {
      skipSpace()
      guard next == UInt8(ascii: "\"") else { throw JSON.Invalid() }
      let key = try string()
      skipSpace()
      guard take(":") else { throw JSON.Invalid() }
      object[key] = try value()
    } while take(",")
    guard take("}") else { throw JSON.Invalid() }
    return object
  }

  private mutating func string() throws(JSON.Invalid) -> String {
    index += 1
    var result: [UInt8] = []
    while let byte = next {
      index += 1
      switch byte {
      case UInt8(ascii: "\""): return String(decoding: result, as: UTF8.self)
      case UInt8(ascii: "\\"): result += try escaped()
      case ..<0x20: throw JSON.Invalid()
      default: result.append(byte)
      }
    }
    throw JSON.Invalid()
  }

  private mutating func escaped() throws(JSON.Invalid) -> [UInt8] {
    guard let byte = next else { throw JSON.Invalid() }
    index += 1
    switch byte {
    case UInt8(ascii: "\""), UInt8(ascii: "\\"), UInt8(ascii: "/"): return [byte]
    case UInt8(ascii: "b"): return [0x08]
    case UInt8(ascii: "f"): return [0x0C]
    case UInt8(ascii: "n"): return [0x0A]
    case UInt8(ascii: "r"): return [0x0D]
    case UInt8(ascii: "t"): return [0x09]
    case UInt8(ascii: "u"):
      var units = [try hex()]
      if UTF16.isLeadSurrogate(units[0]), take("\\"), take("u") { units.append(try hex()) }
      // Half a character has no place in a Swift text, so Sol can't write it back either.
      guard let text = String(validating: units, as: UTF16.self) else { throw JSON.Invalid() }
      return Array(text.utf8)
    default: throw JSON.Invalid()
    }
  }

  private mutating func hex() throws(JSON.Invalid) -> UInt16 {
    guard index + 4 <= bytes.count else { throw JSON.Invalid() }
    let digits = String(decoding: bytes[index..<index + 4], as: UTF8.self)
    guard digits.allSatisfy(\.isHexDigit), let unit = UInt16(digits, radix: 16) else { throw JSON.Invalid() }
    index += 4
    return unit
  }
}
