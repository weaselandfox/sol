import Foundation
import Testing

@testable import SolCore

/// 19 December 2026, 11:00 in Amsterdam, a Saturday.
private let now = Date(timeIntervalSince1970: 1_797_674_400)

private func text(_ query: String) -> String? {
  if case .text(let text) = Answer(query: query, now: now) { text } else { nil }
}

/// What a conversion shows: typed and converted, each with its label.
private func sides(_ query: String) -> [String]? {
  guard case .comparison(let from, let to) = Answer(query: query, now: now) else { return nil }
  return [from.label, from.value, to.label, to.value]
}

@Test(
  "The calculator reads any mix of commas and dots",
  arguments: [
    ("1,234.5 + 1", "1235.5"),
    ("1.234,5 + 1", "1235,5"),
    ("1,5 * 2", "3"),
    ("1,5 + 1", "2,5"),
    ("1.5 + 1", "2.5"),
    ("1.000 * 3", "3000"),
    ("2,500 / 2", "1250"),
    ("0,125 * 8", "1"),
    ("1.000.000 / 4", "250000"),
    ("1.000 + 2,5", "1002,5"),
    ("max(1, 2)", "2"),
    ("1.234.567,8 + 0", "1234567,8"),
    ("1,234,567.8 + 0", "1234567.8"),
    ("1,000,000 / 4", "250000"),
    ("12.345 + 0", "12345"),
    ("0.125 * 1", "0.125"),
    ("1.25 * 1", "1.25"),
    ("3,14159 * 1", "3,14159"),
    ("1.000 / 3", "333.333333333333"),
    ("1,5 + 2.5 + 0.25", "4,25"),
    ("max(1,5, 2,5)", "2,5"),
    ("max(1.000, 2.5)", "1000"),
    ("1234.567 + 1", "1235.567"),
    ("1234,567 + 1", "1235,567"),
    ("123.456 + 1", "123457"),
    ("2.998e8 / 2", "149900000"),
    ("1,234e3", "1234"),
    ("1.234e-3 * 1000", "1.234"),
    ("1,5e3", "1500"),
    ("1,234.5e3", "1234500"),
    ("max(.5,200)", "200"),
  ])
func calculates(query: String, shown: String) {
  #expect(text(query) == shown)
}

@Test(
  "What is no number gives no result",
  arguments: [
    "1.2.3",
    "192.168.1.1",
    "19.12.2026",
    "1,23.4",
    "1,234.567,8",
    "1234.567,8",
    "1234,567,890",
    ".123.456",
  ])
func noNumber(query: String) {
  #expect(text(query) == nil)
}

@Test(
  "Unit conversions read and show numbers the same way",
  arguments: [
    ("1,5 m to ft", "1,5", "4,92"),
    ("1.5 m to ft", "1.5", "4.92"),
    ("1.000 m to km", "1000", "1"),
    ("1,234.5 m to km", "1234.5", "1.23"),
    ("-1,5 c to f", "-1,5", "29,3"),
    (".5 m to cm", "0.5", "50"),
    ("1.234,567 m to m", "1234,567", "1234,57"),
    ("1234.567 m to km", "1234.567", "1.23"),
    ("1 ft to m", "1", "0.3048"),
    ("1 mm to m", "1", "0.001"),
    ("12,5 mm to m", "12,5", "0,0125"),
    ("1 km to mi", "1", "0.6214"),
    ("1000 mm to km", "1000", "0.001"),
    ("0.01 mm to km", "0.01", "0"),
  ])
func convertsUnits(query: String, typed: String, converted: String) {
  let sides = sides(query)
  #expect([sides?[1], sides?[3]] == [typed, converted])
}

@Test func aNumberThatDoesNotAddUpIsNotConverted() {
  #expect(sides("1.2.3 m to ft") == nil)
}

@Test(
  "Times convert between zones, today, tomorrow or on a weekday",
  arguments: [
    ("15:00 CET to JST", "Sat 19 Dec 15:00", "Sat 19 Dec 23:00"),
    ("3pm pst to cet", "Sat 19 Dec 15:00", "Sun 20 Dec 00:00"),
    ("tomorrow 3pm CET to JST", "Sun 20 Dec 15:00", "Sun 20 Dec 23:00"),
    ("now CET to JST", "Sat 19 Dec 11:00", "Sat 19 Dec 19:00"),
    ("now pst to cet", "Sat 19 Dec 02:00", "Sat 19 Dec 11:00"),
  ])
func convertsTimes(query: String, from: String, to: String) {
  let sides = sides(query)
  #expect([sides?[1], sides?[3]] == [from, to])
}

@Test(
  "Copying a result copies only the result",
  arguments: [
    ("1,5 + 1", "2,5"), ("1 m to ft", "3.28 ft"), ("15:00 CET to JST", "Sat 19 Dec 23:00 JST"),
  ])
func copies(query: String, copied: String) {
  #expect(Answer(query: query, now: now)?.copied == copied)
}

@Test(
  "Pasted text becomes one line",
  arguments: [
    ("a\nb\nc", "a b c"),
    ("a\r\nb\r\nc", "a b c"),
    ("a\rb\rc", "a b c"),
    ("a\n\nb\n", "a  b "),
    ("a\u{2028}b\u{2029}c", "a b c"),
    ("a\u{0085}b\u{b}c\u{c}d", "a b c d"),
    ("a b", "a b"),
  ])
func becomesOneLine(text: String, line: String) {
  #expect(text.singleLine == line)
}
