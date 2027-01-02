import Foundation

/// Google Translate, through the requests its own web page makes: what to ask and how to read the answers.
public enum Translation {
  public static let service = "https://translate.google.com"

  /// What the page holds that a request must send along.
  public static func session(in page: String) -> String {
    let value = { (key: String) in Pattern("\"\(key)\":\"(.*?)\"").groups(page)?[1] ?? "" }
    return "f.sid=\(value("FdrFJe"))&bl=\(value("cfb2h"))"
  }

  public static func address(session: String, requestID: Int) -> String {
    "\(service)/_/TranslateWebserverUi/data/batchexecute?rpcids=MkEWBc&\(session)"
      + "&hl=en-US&soc-app=1&soc-platform=1&soc-device=1&_reqid=\(requestID)&rt=c"
  }

  public static func body(text: String, to language: String) -> String {
    let query = JSON.array([.array([.string(text), .string("auto"), .string(language), .bool(true)]), .array([.null])])
    let request = JSON.array([.string("MkEWBc"), .string(query.text(indented: false)), .null, .string("generic")])
    let body = JSON.array([.array([.array([request])])]).text(indented: false)
    // As JavaScript's encodeURIComponent
    let plain = CharacterSet(charactersIn: "!'()*-.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz~")
    return "f.req=\(body.addingPercentEncoding(withAllowedCharacters: plain) ?? "")&"
  }

  /// The translation in an answer; nil if there is none.
  public static func text(in answer: String) -> String? {
    // After )]}' and an empty line: the length of the first part, then that part
    let body = Array(answer.utf16.dropFirst(6))
    let digits = body.prefix { (48...57).contains($0) }
    guard let length = Int(String(decoding: digits, as: UTF16.self)) else { return nil }
    let part = String(decoding: body.dropFirst(digits.count).prefix(length), as: UTF16.self)
    guard let inner = (try? JSON(text: part))?[0]?[2]?.string, let translation = (try? JSON(text: inner))?[1]?[0]?[0]
    else { return nil }
    // Per sentence, or only a text: for a link, for example
    let sentences = translation[5]?.array.map { $0.map { $0[0]?.string ?? "" }.joined() }
    return (sentences ?? translation[0]?.string).flatMap { $0.isEmpty ? nil : $0 }
  }

  public static let languages: [(code: String, name: String)] = [
    ("af", "Afrikaans"), ("sq", "Albanian"), ("am", "Amharic"), ("ar", "Arabic"), ("hy", "Armenian"),
    ("az", "Azerbaijani"), ("eu", "Basque"), ("be", "Belarusian"), ("bn", "Bengali"), ("bs", "Bosnian"),
    ("bg", "Bulgarian"), ("ca", "Catalan"), ("ceb", "Cebuano"), ("zh-CN", "Chinese Simplified"),
    ("zh-TW", "Chinese Traditional"), ("co", "Corsican"), ("hr", "Croatian"), ("cs", "Czech"), ("da", "Danish"),
    ("nl", "Dutch"), ("en", "English"), ("eo", "Esperanto"), ("et", "Estonian"), ("fi", "Finnish"), ("fr", "French"),
    ("fy", "Frisian"), ("gl", "Galician"), ("ka", "Georgian"), ("de", "German"), ("el", "Greek"), ("gu", "Gujarati"),
    ("ht", "Haitian Creole"), ("ha", "Hausa"), ("haw", "Hawaiian"), ("he", "Hebrew"), ("hi", "Hindi"),
    ("hmn", "Hmong"), ("hu", "Hungarian"), ("is", "Icelandic"), ("ig", "Igbo"), ("id", "Indonesian"),
    ("ga", "Irish"), ("it", "Italian"), ("ja", "Japanese"), ("jv", "Javanese"), ("kn", "Kannada"), ("kk", "Kazakh"),
    ("km", "Khmer"), ("rw", "Kinyarwanda"), ("ko", "Korean"), ("ku", "Kurdish"), ("ky", "Kyrgyz"), ("lo", "Lao"),
    ("lv", "Latvian"), ("lt", "Lithuanian"), ("lb", "Luxembourgish"), ("mk", "Macedonian"), ("mg", "Malagasy"),
    ("ms", "Malay"), ("ml", "Malayalam"), ("mt", "Maltese"), ("mi", "Maori"), ("mr", "Marathi"), ("mn", "Mongolian"),
    ("my", "Myanmar (Burmese)"), ("ne", "Nepali"), ("no", "Norwegian"), ("ny", "Nyanja (Chichewa)"),
    ("or", "Odia (Oriya)"), ("ps", "Pashto"), ("fa", "Persian"), ("pl", "Polish"), ("pt", "Portuguese"),
    ("pa", "Punjabi"), ("ro", "Romanian"), ("ru", "Russian"), ("sm", "Samoan"), ("gd", "Scots Gaelic"),
    ("sr", "Serbian"), ("st", "Sesotho"), ("sn", "Shona"), ("sd", "Sindhi"), ("si", "Sinhala (Sinhalese)"),
    ("sk", "Slovak"), ("sl", "Slovenian"), ("so", "Somali"), ("es", "Spanish"), ("su", "Sundanese"),
    ("sw", "Swahili"), ("sv", "Swedish"), ("tl", "Tagalog (Filipino)"), ("tg", "Tajik"), ("ta", "Tamil"),
    ("tt", "Tatar"), ("te", "Telugu"), ("th", "Thai"), ("tr", "Turkish"), ("tk", "Turkmen"), ("uk", "Ukrainian"),
    ("ur", "Urdu"), ("ug", "Uyghur"), ("uz", "Uzbek"), ("vi", "Vietnamese"), ("cy", "Welsh"), ("xh", "Xhosa"),
    ("yi", "Yiddish"), ("yo", "Yoruba"), ("zu", "Zulu"),
  ]
}

extension JSON {
  fileprivate subscript(index: Int) -> JSON? { array.flatMap { $0.indices.contains(index) ? $0[index] : nil } }
}
