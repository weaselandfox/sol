import Foundation

/// Conversions such as `5 kg to lb`.
enum UnitConversion {
  private static let query = Pattern(
    #"^(-?)([.,]?\d+(?:[.,]\d+)*)\s*([a-zA-Z]+)\s*(?:to|in)\s*([a-zA-Z]+)$"#, ignoringCase: true)

  static func answer(_ text: String) -> Answer? {
    guard let groups = query.groups(text.singleSpaced), let sign = groups[1], let amount = groups[2],
      let from = groups[3].map(name), let to = groups[4].map(name),
      let typed = TypedNumber(amount), let value = Double(sign + typed.text),
      let converted = convert(value, from: from, to: to)
    else { return nil }
    let comma = typed.decimal == ","
    return .comparison(
      from: .init(label: from, value: NumberText.withDecimal(shortened(value), comma: comma)),
      to: .init(label: to, value: NumberText.withDecimal(result(converted), comma: comma)))
  }

  private static func shortened(_ value: Double) -> String {
    NumberText.short(value.isFinite ? NumberText.round(value, decimals: 6) : value)
  }

  /// Two decimals, or four significant digits below 1: 1 ft is 0.3048 m, 1 mm is 0.001 m.
  private static func result(_ value: Double) -> String {
    guard value.isFinite else { return NumberText.short(value) }
    let rounded = NumberText.round(value, decimals: 6)
    guard rounded != 0 else { return "0" }
    let decimals = abs(rounded) < 1 ? 3 - Int(log10(abs(rounded)).rounded(.down)) : 2
    return NumberText.short(rounded.roundedHalfAway(decimals: decimals))
  }

  // MARK: Converting

  static func convert(_ value: Double, from: String, to: String) -> Double? {
    guard let origin = units[from], let target = units[to], origin.measure == target.measure
    else { return nil }
    if from == to { return value }
    var result = value * origin.toAnchor - origin.shift
    if origin.system != target.system {
      if origin.measure == .temperature {
        result = origin.system == .metric ? result / 0.5555555555555556 + 32 : (result - 32) * 0.5555555555555556
      } else {
        result *= ratios[origin.measure]?[origin.system] ?? 1
      }
    }
    return (result + target.shift) / target.toAnchor
  }

  private static func name(_ typed: String) -> String {
    let lower = typed.lowercased()
    return aliases[lower] ?? (["c", "f", "k"].contains(lower) ? lower.uppercased() : lower)
  }

  private enum Measure {
    case area, digital, each, frequency, illuminance, length, mass, partsPer, pressure, speed
    case temperature, time, volume, voltage, current, power, apparentPower, reactivePower, energy
    case reactiveEnergy, volumeFlowRate, pace, angle
  }
  private enum System { case metric, imperial, bits, bytes }

  private struct Unit {
    let measure: Measure
    let system: System
    let toAnchor: Double
    let shift: Double

    init(_ measure: Measure, _ system: System, _ toAnchor: Double, shift: Double = 0) {
      (self.measure, self.system, self.toAnchor, self.shift) = (measure, system, toAnchor, shift)
    }
  }

  /// From the anchor of one system to that of the other.
  private static let ratios: [Measure: [System: Double]] = [
    .area: [.metric: 10.7639, .imperial: 0.09290312990644656],
    .length: [.metric: 3.28084, .imperial: 0.3047999902464003],
    .mass: [.metric: 0.0022046244201837776, .imperial: 453.592],
    .pressure: [.metric: 0.00014503768078, .imperial: 6894.76000045014],
    .volume: [.metric: 33.8140226, .imperial: 0.02957352965157124],
  ]

  // Generated from convert-units 2.3.4, without what the query can't name (capitals, digits).
  private static let units: [String: Unit] = [
    "C": Unit(.temperature, .metric, 1),
    "F": Unit(.temperature, .imperial, 1),
    "K": Unit(.temperature, .metric, 1, shift: 273.15),
    "ac": Unit(.area, .imperial, 43560),
    "b": Unit(.digital, .bits, 1),
    "bar": Unit(.pressure, .metric, 100),
    "cl": Unit(.volume, .metric, 0.01),
    "cm": Unit(.length, .metric, 0.01),
    "cup": Unit(.volume, .imperial, 8),
    "d": Unit(.time, .metric, 86400),
    "dl": Unit(.volume, .metric, 0.1),
    "dz": Unit(.each, .metric, 12),
    "ea": Unit(.each, .metric, 1),
    "ft": Unit(.length, .imperial, 1),
    "g": Unit(.mass, .metric, 1),
    "gal": Unit(.volume, .imperial, 128),
    "glas": Unit(.volume, .metric, 0.2),
    "h": Unit(.time, .metric, 3600),
    "ha": Unit(.area, .metric, 10000),
    "in": Unit(.length, .imperial, 0.08333333333333333),
    "kanna": Unit(.volume, .metric, 2.617),
    "kg": Unit(.mass, .metric, 1000),
    "kkp": Unit(.volume, .metric, 0.15),
    "kl": Unit(.volume, .metric, 1000),
    "km": Unit(.length, .metric, 1000),
    "knot": Unit(.speed, .imperial, 1.150779),
    "krm": Unit(.volume, .metric, 0.001),
    "ksi": Unit(.pressure, .imperial, 1),
    "l": Unit(.volume, .metric, 1),
    "lb": Unit(.mass, .imperial, 1),
    "lx": Unit(.illuminance, .metric, 1),
    "m": Unit(.length, .metric, 1),
    "mcg": Unit(.mass, .metric, 0.000001),
    "mg": Unit(.mass, .metric, 0.001),
    "mi": Unit(.length, .imperial, 5280),
    "min": Unit(.time, .metric, 60),
    "ml": Unit(.volume, .metric, 0.001),
    "mm": Unit(.length, .metric, 0.001),
    "month": Unit(.time, .metric, 2629800),
    "ms": Unit(.time, .metric, 0.001),
    "msk": Unit(.volume, .metric, 0.015),
    "mt": Unit(.mass, .metric, 1000000),
    "mu": Unit(.time, .metric, 0.000001),
    "ns": Unit(.time, .metric, 1e-9),
    "oz": Unit(.mass, .imperial, 0.0625),
    "pnt": Unit(.volume, .imperial, 16),
    "ppb": Unit(.partsPer, .metric, 0.001),
    "ppm": Unit(.partsPer, .metric, 1),
    "ppq": Unit(.partsPer, .metric, 1e-9),
    "ppt": Unit(.partsPer, .metric, 0.000001),
    "psi": Unit(.pressure, .imperial, 0.001),
    "qt": Unit(.volume, .imperial, 32),
    "rpm": Unit(.frequency, .metric, 0.016666666666666666),
    "s": Unit(.time, .metric, 1),
    "t": Unit(.mass, .imperial, 2000),
    "torr": Unit(.pressure, .metric, 0.13332236842105263),
    "tsk": Unit(.volume, .metric, 0.005),
    "tsp": Unit(.volume, .imperial, 0.16666666666666666),
    "week": Unit(.time, .metric, 604800),
    "yd": Unit(.length, .imperial, 3),
    "year": Unit(.time, .metric, 31557600),

  ]

  private static let aliases: [String: String] = [
    "meter": "m", "meters": "m", "metre": "m", "metres": "m",
    "kilometer": "km", "kilometers": "km", "kilometre": "km", "kilometres": "km",
    "centimeter": "cm", "centimeters": "cm", "centimetre": "cm", "centimetres": "cm",
    "millimeter": "mm", "millimeters": "mm", "millimetre": "mm", "millimetres": "mm",
    "inch": "in", "inches": "in", "foot": "ft", "feet": "ft", "yard": "yd", "yards": "yd",
    "mile": "mi", "miles": "mi", "gram": "g", "grams": "g", "kilogram": "kg", "kilograms": "kg",
    "milligram": "mg", "milligrams": "mg", "lbs": "lb", "pound": "lb", "pounds": "lb",
    "ounce": "oz", "ounces": "oz", "liter": "l", "liters": "l", "litre": "l", "litres": "l",
    "milliliter": "ml", "milliliters": "ml", "millilitre": "ml", "millilitres": "ml",
    "second": "s", "seconds": "s", "sec": "s", "minute": "min", "minutes": "min",
    "hour": "h", "hours": "h", "day": "d", "days": "d",
    "celsius": "C", "fahrenheit": "F", "kelvin": "K",
  ]
}

extension Double {
  /// Rounded on its exact decimal digits, as `toFixed` in JavaScript: halves away from zero.
  fileprivate func roundedHalfAway(decimals: Int) -> Double {
    let exact = String(format: "%.60f", abs(self))
    guard let point = exact.firstIndex(of: "."), decimals < 50 else { return self }
    let end = exact.index(point, offsetBy: decimals + 1)
    let kept = Double(exact[..<end]) ?? 0
    let isUp = exact[end] >= "5"
    let step = Double("1e-\(decimals)") ?? 0
    let rounded = Double(String(format: "%.\(decimals)f", kept + (isUp ? step : 0))) ?? self
    return self < 0 ? -rounded : rounded
  }
}
