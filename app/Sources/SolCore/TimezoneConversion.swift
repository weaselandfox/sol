import Foundation

/// Conversions such as `3pm CET to JST` and `tomorrow 9:30 EST`: a time, a day or both, then a zone.
enum TimezoneConversion {
  private static let query = Pattern(
    #"^(.+?)\s+([A-Za-z]{2,5})(?:\s+to\s+([A-Za-z]{2,10}))?$"#, ignoringCase: true)

  static func answer(_ text: String, now: Date, local: TimeZone = .current) -> Answer? {
    guard let groups = query.groups(text.singleSpaced), let phrase = groups[1],
      let source = groups[2]?.uppercased(), let sourceZone = zone(source)
    else { return nil }

    let target = groups[3]?.uppercased()
    var targetZone = local
    if let target, target != "LOCAL" {
      guard let named = zone(target) else { return nil }
      targetZone = named
    }
    guard let date = date(phrase.lowercased(), in: sourceZone, now: now, local: local) else { return nil }

    let label =
      target.flatMap { $0 == "LOCAL" ? nil : $0 } ?? abbreviation(of: targetZone, at: date)
      ?? local.identifier
    return .comparison(
      from: .init(label: source, value: format(date, in: sourceZone)),
      to: .init(label: label, value: format(date, in: targetZone)))
  }

  // MARK: The phrase

  private static let words = Pattern(
    #"^(?:(?:(DAY)\s+)?(?:at\s+)?(TIME)|(TIME)\s+(?:on\s+)?(DAY)|(DAY))$"#
      .replacing("DAY", with: "(?!at |on )[a-z]+").replacing("TIME", with: #"noon|midnight|\d[\d:.]*\s?(?:[ap]\.?m\.?)?"#))
  private static let clock = Pattern(#"^(\d{1,2})(?:[:.](\d{2}))?(?::(\d{2}))?\s?([ap])?\.?(?:m\.?)?$"#)

  /// The day counts from today here, the time is in `zone`.
  private static func date(_ phrase: String, in zone: TimeZone, now: Date, local: TimeZone) -> Date? {
    if phrase == "now" { return now }
    guard let groups = words.groups(phrase) else { return nil }
    let day = groups[1] ?? groups[4] ?? groups[5]
    let typed = groups[2] ?? groups[3]

    var here = Calendar(identifier: .gregorian)
    here.timeZone = local
    var offset = 0
    var isWeekday = false
    switch day {
    case nil, "today": break
    case "tomorrow": offset = 1
    case "yesterday": offset = -1
    case let name?:
      guard name.count >= 3, let index = weekdays.firstIndex(where: { $0 == name || $0.prefix(3) == name })
      else { return nil }
      // The nearest one, at most three days away: it can be past.
      offset = (index - (here.component(.weekday, from: now) - 1) + 10) % 7 - 3
      isWeekday = true
    }

    var parts = here.dateComponents([.year, .month, .day, .hour, .minute], from: now)
    if let typed {
      // A lone digit is no time, unless "at" says so.
      if typed.count == 1, !phrase.contains("at \(typed)") { return nil }
      guard let time = time(typed) else { return nil }
      if typed == "midnight" { offset += 1 }
      (parts.hour, parts.minute) = (time.hour, time.minute)
    } else if isWeekday {
      (parts.hour, parts.minute) = (12, 0)
    }

    var there = Calendar(identifier: .gregorian)
    there.timeZone = zone
    return there.date(from: parts).flatMap { there.date(byAdding: .day, value: offset, to: $0) }
  }

  private static func time(_ typed: String) -> (hour: Int, minute: Int)? {
    if typed == "noon" { return (12, 0) }
    if typed == "midnight" { return (0, 0) }
    guard let groups = clock.groups(typed), var hour = groups[1].flatMap({ Int($0) }) else { return nil }
    let minute = groups[2].flatMap { Int($0) } ?? 0
    if let half = groups[4] {
      guard typed.contains("m"), (1...12).contains(hour) else { return nil }
      hour = hour % 12 + (half == "p" ? 12 : 0)
    }
    return hour < 24 && minute < 60 ? (hour, minute) : nil
  }

  private static let weekdays = [
    "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
  ]

  // MARK: Zones

  private static func zone(_ name: String) -> TimeZone? {
    offsets[name].flatMap { TimeZone(secondsFromGMT: $0 * 60) }
  }

  /// Nil when macOS only knows it as GMT with an offset.
  private static func abbreviation(of zone: TimeZone, at date: Date) -> String? {
    let name = date.formatted(
      Date.VerbatimFormatStyle(
        format: "\(timeZone: .specificName(.short))", locale: Locale(identifier: "en_US"), timeZone: zone,
        calendar: Calendar(identifier: .gregorian)))
    return name.isEmpty || name.hasPrefix("GMT") || name.hasPrefix("UTC") ? nil : name
  }

  private static func format(_ date: Date, in zone: TimeZone) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = zone
    formatter.dateFormat = "EEE dd MMM HH:mm"
    return formatter.string(from: date)
  }

  /// In minutes.
  private static let offsets: [String: Int] = [
    "UTC": 0, "GMT": 0, "EST": -300, "EDT": -240, "CST": -360, "CDT": -300, "MST": -420, "MDT": -360,
    "PST": -480, "PDT": -420, "CET": 60, "CEST": 120, "EET": 120, "EEST": 180, "BST": 60, "IST": 330,
    "JST": 540, "AEST": 600, "AEDT": 660, "ACST": 570, "ACDT": 630, "AWST": 480,
  ]
}
