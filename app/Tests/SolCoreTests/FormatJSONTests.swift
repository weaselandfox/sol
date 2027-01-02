import Testing

@testable import SolCore

@Test(
  "Paste as JSON changes nothing but whitespace",
  arguments: [
    #"{"id":12345678901234567890}"#, "[1.10,1.0,-0.0]", "[1E400,1e2,1.5E-7]", #"["\u00e9\/","é"]"#,
    #"{"a":1,"a":2}"#, #"{"b":1,"2":1,"1":1}"#,
  ])
func formatKeeps(text: String) throws {
  #expect(try JSON.format(text).filter { !$0.isWhitespace } == text)
}

@Test(
  "Paste as JSON lays out with two spaces",
  arguments: [
    (#"{"a":{"b":[1,[2]]},"d":[true,false]}"#, """
      {
        "a": {
          "b": [
            1,
            [
              2
            ]
          ]
        },
        "d": [
          true,
          false
        ]
      }
      """),
    (#"{"a":{},"b":[ ],"c":[{}]}"#, """
      {
        "a": {},
        "b": [],
        "c": [
          {}
        ]
      }
      """),
    (" {\r\n\t\"a\" :  1 }\n", "{\n  \"a\": 1\n}"),
    (#"{" a  b ":"  c "}"#, "{\n  \" a  b \": \"  c \"\n}"),
    (#"{"a\"b":"\"","c":"\\"}"#, "{\n  \"a\\\"b\": \"\\\"\",\n  \"c\": \"\\\\\"\n}"),
    (#"["{[,:]}","\"],[\"",1]"#, "[\n  \"{[,:]}\",\n  \"\\\"],[\\\"\",\n  1\n]"),
    (#""a: {b}, c""#, #""a: {b}, c""#), (" 12 ", "12"), ("{}", "{}"), ("null", "null"),
  ])
func formatLaysOut(text: String, formatted: String) throws {
  #expect(try JSON.format(text) == formatted)
}

@Test("Paste as JSON refuses what isn't JSON", arguments: ["", "{a:1}", #"{"a":1,}"#, "[1 2]", "\"a", "01"])
func formatRefuses(text: String) {
  #expect(throws: JSON.Invalid.self) { try JSON.format(text) }
}
