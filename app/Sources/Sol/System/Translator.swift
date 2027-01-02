import Foundation
import SolCore

/// Asks Google Translate. The only thing Sol gets from the network, and only when the user asks for it.
enum Translator {
  private static let session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForResource = 5  // for each request; one waits for the other
    #if SOL_E2E
      configuration.protocolClasses = [NetworkReplay.self]
    #endif
    return URLSession(configuration: configuration)
  }()

  /// The text in each of the languages, in that order; nil if one of them fails.
  static func translate(_ text: String, to languages: [String]) async -> [String]? {
    guard let page = await load(URLRequest(url: URL(string: Translation.service)!)) else { return nil }
    let session = Translation.session(in: page)
    return await withTaskGroup { group in
      for (index, language) in languages.enumerated() {
        group.addTask { (index, await translate(text, to: language, session: session)) }
      }
      var translations: [Int: String] = [:]
      for await (index, translation) in group {
        guard let translation else {
          group.cancelAll()
          return nil
        }
        translations[index] = translation
      }
      return languages.indices.compactMap { translations[$0] }
    }
  }

  private static func translate(_ text: String, to language: String, session: String) async -> String? {
    guard let url = URL(string: Translation.address(session: session, requestID: .random(in: 1000..<10000))) else { return nil }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/x-www-form-urlencoded;charset=UTF-8", forHTTPHeaderField: "Content-Type")
    request.httpBody = Data(Translation.body(text: text, to: language).utf8)
    return await load(request).flatMap(Translation.text)
  }

  private static func load(_ request: URLRequest) async -> String? {
    guard let (data, response) = try? await session.data(for: request),
      (200..<300).contains((response as? HTTPURLResponse)?.statusCode ?? 0)
    else { return nil }
    return String(decoding: data, as: UTF8.self)
  }
}
