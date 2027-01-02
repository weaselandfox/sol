import Foundation

/// Reads an expression such as `2 * (3 + 4)`: numbers, the operators below and the names in the tables,
/// nothing else.
///
/// From loose to tight: + -, then * / %, then a sign or a function without parentheses (`sqrt 16`),
/// then ^ (from the right), then ! (factorial).
public struct Calculator {
  public struct NotAnExpression: Error {}

  public static func evaluate(_ expression: String) throws -> Double {
    var calculator = Calculator(tokens: try tokenize(expression))
    let value = try calculator.sum()
    guard calculator.position == calculator.tokens.count else { throw NotAnExpression() }
    return value
  }

  // MARK: Names

  private static let constants: [String: Double] = ["E": M_E, "PI": .pi]

  /// One argument, with or without parentheses.
  private static let unary: [String: @Sendable (Double) -> Double] = [
    "sin": { sin($0) }, "cos": { cos($0) }, "tan": { tan($0) },
    "asin": { asin($0) }, "acos": { acos($0) }, "atan": { atan($0) },
    "sinh": { sinh($0) }, "cosh": { cosh($0) }, "tanh": { tanh($0) },
    "asinh": { asinh($0) }, "acosh": { acosh($0) }, "atanh": { atanh($0) },
    "sqrt": { sqrt($0) }, "cbrt": { cbrt($0) },
    "log": { log($0) }, "ln": { log($0) }, "log2": { log2($0) }, "lg": { log10($0) },
    "log10": { log10($0) }, "log1p": { log1p($0) }, "exp": { exp($0) }, "expm1": { expm1($0) },
    "abs": { abs($0) }, "ceil": { ceil($0) }, "floor": { floor($0) },
    "round": { ($0 + 0.5).rounded(.down) }, "trunc": { trunc($0) },
    "sign": { $0 > 0 ? 1 : $0 < 0 ? -1 : $0 },
  ]

  /// Arguments always in parentheses. An argument that is missing is not a number.
  private static let functions: [String: @Sendable ([Double]) -> Double] = [
    "min": { values in values.contains(where: \.isNaN) ? .nan : values.min() ?? .infinity },
    "max": { values in values.contains(where: \.isNaN) ? .nan : values.max() ?? -.infinity },
    "pow": { $0.count > 1 ? power($0[0], $0[1]) : .nan },
    "atan2": { $0.count > 1 ? atan2($0[0], $0[1]) : .nan },
    "hypot": { $0.reduce(0) { hypot($0, $1) } },
    "pyt": { $0.reduce(0) { hypot($0, $1) } },
    "fac": { gamma($0[0] + 1) },
    "gamma": { gamma($0[0]) },
    "roundTo": { roundTo($0[0], decimals: $0.count > 1 ? $0[1] : 0) },
    "random": { .random(in: 0..<1) * ($0.first.flatMap { $0 == 0 ? nil : $0 } ?? 1) },
  ]

  // MARK: Tokens

  private enum Token: Equatable {
    case number(Double)
    case name(String)
    case symbol(Character)
  }

  private static let number = Pattern(
    #"^(?:0x[\da-f]+|0b[01]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)"#, ignoringCase: true)
  private static let name = Pattern(#"^[a-z_][a-z0-9_]*"#, ignoringCase: true)

  private static func tokenize(_ expression: String) throws -> [Token] {
    var rest = Substring(expression)
    var tokens: [Token] = []
    while true {
      rest = rest.drop(while: \.isWhitespace)
      guard let first = rest.first else { return tokens }
      if let text = number.groups(String(rest))?[0] {
        tokens.append(.number(value(of: text)))
        rest = rest.dropFirst(text.count)
      } else if let text = name.groups(String(rest))?[0] {
        tokens.append(.name(text))
        rest = rest.dropFirst(text.count)
      } else if "-+*/%^!(),•∙".contains(first) {
        tokens.append(.symbol("•∙".contains(first) ? "*" : first))
        rest = rest.dropFirst()
      } else {
        throw NotAnExpression()
      }
    }
  }

  private static func value(of text: String) -> Double {
    let digits = text.lowercased()
    for (prefix, radix) in [("0x", 16.0), ("0b", 2.0)] where digits.hasPrefix(prefix) {
      return digits.dropFirst(2).reduce(0) { $0 * radix + Double($1.hexDigitValue ?? 0) }
    }
    return Double(digits.replacing(".e", with: "e")) ?? Double(digits + "0") ?? .nan
  }

  // MARK: Grammar

  private let tokens: [Token]
  private var position = 0

  private init(tokens: [Token]) { self.tokens = tokens }

  private var next: Token? { position < tokens.count ? tokens[position] : nil }

  /// Takes the next token when it is one of these symbols.
  private mutating func accept(_ symbols: String) -> Character? {
    guard case .symbol(let symbol)? = next, symbols.contains(symbol) else { return nil }
    position += 1
    return symbol
  }

  private mutating func expect(_ symbol: String) throws {
    if accept(symbol) == nil { throw NotAnExpression() }
  }

  private mutating func sum() throws -> Double {
    var value = try term()
    while let sign = accept("+-") {
      let right = try term()
      value = sign == "+" ? value + right : value - right
    }
    return value
  }

  private mutating func term() throws -> Double {
    var value = try factor()
    while let sign = accept("*/%") {
      let right = try factor()
      switch sign {
      case "*": value *= right
      case "/": value /= right
      default: value = fmod(value, right)
      }
    }
    return value
  }

  private mutating func factor() throws -> Double {
    if let sign = accept("+-") {
      let value = try factor()
      return sign == "-" ? -value : value
    }
    // `sqrt 16`. With parentheses it is a value: `sqrt(16)^2` squares the root.
    if case .name(let name)? = next, let apply = Self.unary[name],
      position + 1 >= tokens.count || tokens[position + 1] != .symbol("(")
    {
      position += 1
      return apply(try factor())
    }
    var value = try atom()
    while accept("!") != nil { value = Self.gamma(value + 1) }
    return accept("^") == nil ? value : Self.power(value, try factor())
  }

  private mutating func atom() throws -> Double {
    guard let token = next else { throw NotAnExpression() }
    position += 1
    switch token {
    case .number(let value):
      return value
    case .symbol("("):
      let value = try sum()
      try expect(")")
      return value
    case .name(let name):
      if let constant = Self.constants[name] { return constant }
      if let apply = Self.unary[name] {
        try expect("(")
        let value = try sum()
        try expect(")")
        return apply(value)
      }
      guard let apply = Self.functions[name] else { throw NotAnExpression() }
      try expect("(")
      if name == "random", accept(")") != nil { return apply([]) }
      var values = [try sum()]
      while accept(",") != nil { values.append(try sum()) }
      try expect(")")
      return apply(values)
    case .symbol:
      throw NotAnExpression()
    }
  }

  // MARK: Arithmetic

  /// As in JavaScript, 1 to the power of infinity isn't a number.
  private static func power(_ base: Double, _ exponent: Double) -> Double {
    exponent.isNaN || (abs(base) == 1 && exponent.isInfinite) ? .nan : pow(base, exponent)
  }

  /// Rounds to a number of decimals; below zero, to tens, hundreds and so on.
  private static func roundTo(_ value: Double, decimals: Double) -> Double {
    guard decimals == decimals.rounded(), abs(decimals) < 400 else { return .nan }
    // By moving the decimal point in the text: 1.005 * 100 is 100.49999999999999.
    func shift(_ number: Double, _ places: Int) -> Double {
      let parts = "\(number)".split(separator: "e")
      let exponent = parts.count > 1 ? Int(parts[1]) ?? 0 : 0
      return Double("\(parts[0])e\(exponent + places)") ?? .nan
    }
    return shift((shift(value, Int(decimals)) + 0.5).rounded(.down), -Int(decimals))
  }

  // Lanczos approximation, g = 7, n = 9.
  private static let lanczos = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ]

  /// The gamma function: `gamma(n + 1)` is `n!`, also for a number with decimals.
  private static func gamma(_ value: Double) -> Double {
    let isWhole = value == value.rounded()
    // Beyond 171.6 it is more than a number can hold.
    if value > 171.62 || (isWhole && value <= 0) { return .infinity }
    if isWhole {
      return stride(from: value - 1, to: 1, by: -1).reduce(1, *)
    }
    if value < 0.5 { return .pi / (sin(.pi * value) * gamma(1 - value)) }
    let x = value - 1
    let base = x + 7.5
    let series = lanczos.enumerated().dropFirst().reduce(lanczos[0]) { total, part in
      total + part.element / (x + Double(part.offset))
    }
    // In two halves: the whole power overflows from about 143 on.
    let half = pow(base, (x + 0.5) / 2)
    return sqrt(2 * .pi) * half * exp(-base) * half * series
  }
}
