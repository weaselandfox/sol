#if SOL_E2E
  import Foundation

  /// Answers every request from the fixture's `e2e/network.json`. One without a recording fails and is a test
  /// error, so a test can't silently depend on the network.
  nonisolated final class NetworkReplay: URLProtocol {
    private struct Recording {
      let status: Int
      let headers: [String: String]
      let body: Data
    }

    override class func canInit(with _: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
      let (method, url) = (request.httpMethod ?? "GET", request.url?.absoluteString ?? "")
      let body = String(decoding: request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data(), as: UTF8.self)
      guard let recording = Self.match(method, url, body), let address = request.url,
        let response = HTTPURLResponse(
          url: address, statusCode: recording.status, httpVersion: "HTTP/1.1", headerFields: recording.headers)
      else {
        let message = "no recording for \(method) \(url)"
        let details = ["kind": "network", "message": message, "method": method, "url": url, "body": String(body.prefix(2000))]
        Task { @MainActor in Bridge.shared.errors.append(details) }
        client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
        return
      }
      client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: recording.body)
      client?.urlProtocolDidFinishLoading(self)
    }

    /// The first recording whose method, address and body match.
    private static func match(_ method: String, _ url: String, _ body: String) -> Recording? {
      func matches(_ pattern: Any?, _ text: String) -> Bool {
        (pattern as? String).map { text.range(of: $0, options: .regularExpression) != nil } ?? true
      }
      let all = E2E.fixture("network.json") as? [[String: Any]] ?? []
      let found = all.first { entry in
        (entry["method"] as? String ?? method).uppercased() == method.uppercased()
          && (entry["url"] != nil || entry["urlRegex"] != nil) && entry["url"] as? String ?? url == url
          && matches(entry["urlRegex"], url) && matches(entry["bodyRegex"], body)
      }
      guard let found else { return nil }
      let data =
        (found["bodyBase64"] as? String).flatMap { Data(base64Encoded: $0) } ?? Data((found["body"] as? String ?? "").utf8)
      // Without a type, URLSession holds a small body back to guess it, and the load never completes.
      var headers = ["Content-Type": "text/plain; charset=utf-8"]
      headers.merge(found["headers"] as? [String: String] ?? [:]) { $1 }
      headers["Content-Length"] = String(data.count)
      return Recording(status: found["status"] as? Int ?? 200, headers: headers, body: data)
    }

    private static func read(_ stream: InputStream) -> Data {
      stream.open()
      defer { stream.close() }
      var data = Data()
      var buffer = [UInt8](repeating: 0, count: 16_384)
      while case let count = stream.read(&buffer, maxLength: buffer.count), count > 0 { data.append(buffer, count: count) }
      return data
    }
  }
#endif
