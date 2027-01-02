import Foundation

public enum SearchEngine: String, CaseIterable, Sendable {
  case google, bing, duckduckgo, perplexity, custom

  private var template: String? {
    switch self {
    case .google: "https://google.com/search?q=%s"
    case .bing: "https://bing.com/search?q=%s"
    case .duckduckgo: "https://duckduckgo.com/?q=%s"
    case .perplexity: "https://perplexity.ai/search/new?q=%s"
    case .custom: nil
    }
  }

  private static let customURL = Pattern(
    #"^https?:\/\/(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?|localhost|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?(\/[^\s?#]*)?\?[\w-]+=%s$"#)
  private static let customHost = Pattern(
    #"^https?:\/\/(?:www\.)?([\w.-]+)(?::\d+)?(?:[/?#]|$)"#, ignoringCase: true)
  // What encodeURIComponent leaves as it is.
  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

  /// Nil when the user's own address isn't one of a search engine.
  public func url(for query: String, customURL custom: String) -> String? {
    if self == .custom, !Self.customURL.matches(custom) { return nil }
    let encoded = query.addingPercentEncoding(withAllowedCharacters: Self.unreserved) ?? ""
    return (template ?? custom).replacing("%s", with: encoded, maxReplacements: 1)
  }

  /// A custom one is named by its host.
  public func name(customURL: String) -> String {
    switch self {
    case .google: "Google"
    case .bing: "Bing"
    case .duckduckgo: "DuckDuckGo"
    case .perplexity: "Perplexity"
    case .custom: Self.customHost.groups(customURL)?[1] ?? "the web"
    }
  }

  /// What the row without results says, with a long query cut by an ellipsis.
  public func label(for query: String, customURL: String) -> String {
    var shown = query
    if query.unicodeScalars.count > 40 {  // fits the row on one line for ordinary text
      shown = String(String.UnicodeScalarView(query.unicodeScalars.prefix(39)))
      while shown.last?.isWhitespace == true { shown.removeLast() }
      shown += "…"
    }
    return "Search \(name(customURL: customURL)) for \"\(shown)\""
  }
}

/// Tells whether the text in the search bar is a web address.
public enum WebAddress {
  private static let scheme = Pattern(#"^https?:\/\/"#, ignoringCase: true)
  // Letters outside ASCII count too: münchen.de
  private static let label = Pattern(#"^[a-z0-9\u00a1-\x{10ffff}-]+$"#, ignoringCase: true)
  private static let topLevel = Pattern(#"^[a-z\u00a1-\x{10ffff}]{2,}$"#, ignoringCase: true)
  // Public addresses only: not 0.x, nor from 224 up, nor ending in 0 or 255 (network, broadcast)
  private static let ipv4 = Pattern(
    #"^(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4])$"#)
  private static let privateIPv4 = Pattern(#"^(?:10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\."#)
  // The host, the port, and where the path starts
  private static let hostAndPort = Pattern(#"^([^:/?#]+)(?::\d{2,5})?([/?#]|$)"#)

  /// The address to open when `text` is a public web address, with or without `http(s)://`.
  public static func url(_ text: String) -> String? {
    guard !text.contains(where: \.isWhitespace), isAddress(text) || isAddress(scheme.remove(from: text))
    else { return nil }
    return scheme.matches(text) ? text : "https://\(text)"
  }

  /// `[user@]host[:port][/path]`. The user part and the path may hold more `@`s.
  private static func isAddress(_ text: String) -> Bool {
    let parts = text.components(separatedBy: "@")
    return parts.enumerated().contains { index, part in
      if index == 1, parts[0].isEmpty { return false }  // no user before the @
      guard let groups = hostAndPort.groups(part), let host = groups[1] else { return false }
      // An @ after the host is only possible in a path
      if (groups[2] ?? "").isEmpty, index < parts.count - 1 { return false }
      return ipv4.matches(host) ? !privateIPv4.matches(host) : isHostName(host)
    }
  }

  private static func isHostName(_ host: String) -> Bool {
    var labels = host.components(separatedBy: ".")
    if labels.last == "" { labels.removeLast() }  // example.com. is complete
    return labels.count > 1 && topLevel.matches(labels[labels.count - 1])
      && labels.allSatisfy { label.matches($0) && !$0.hasPrefix("-") && !$0.hasSuffix("-") }
  }
}
