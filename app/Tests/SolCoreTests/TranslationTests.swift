import Foundation
import Testing

@testable import SolCore

/// An answer as Google Translate sends it, with `translation`, a JSON text, where the translation is.
private func answer(_ translation: String) -> String {
  let inner = JSON.string("[null,[[\(translation)],null,null,\"nl\"],\"nl\"]").text(indented: false)
  let first = "\n[[\"wrb.fr\",\"MkEWBc\",\(inner),null,\"generic\"]]\n"
  return ")]}'\n\n\(first.utf16.count)\(first)25\n[[\"e\",4,null,null,237]]\n"
}

@Test(
  "Finds the translation in an answer",
  arguments: [
    // Its sentences joined
    (answer(#"["",null,null,null,null,[["One. "],[null],["Twee 🦊."]]]"#), "One. Twee 🦊."),
    // The text itself when there are no sentences, as for a link
    (answer(#"["https://example.com"]"#), "https://example.com"),
    ("", nil),
    ("<html>Sorry</html>", nil),
    (#")]}'\#n\#n32[["wrb.fr","MkEWBc",null,null,1]]"#, nil),
    (answer(#"["",null,null,null,null,[[""]]]"#), nil),
    (answer("[]"), nil),
  ])
func translation(answer: String, text: String?) {
  #expect(Translation.text(in: answer) == text)
}

@Test("Asks with the session of the page, for exactly what its page asks")
func translationRequest() {
  let session = Translation.session(in: #"<script>{"FdrFJe":"-123","cfb2h":"boq_1"}</script>"#)
  let address = Translation.address(session: session, requestID: 1234)
  #expect(address.hasPrefix("https://translate.google.com/_/TranslateWebserverUi/data/batchexecute?"))
  #expect(address.contains("f.sid=-123&bl=boq_1&"))

  #expect(
    Translation.body(text: #"één & "twee" + 1"#, to: "de")
      == "f.req=%5B%5B%5B%22MkEWBc%22%2C%22%5B%5B%5C%22%C3%A9%C3%A9n%20%26%20%5C%5C%5C%22twee%5C%5C%5C%22%20%2B%201%5C%22%2C%5C%22auto%5C%22%2C%5C%22de%5C%22%2Ctrue%5D%2C%5Bnull%5D%5D%22%2Cnull%2C%22generic%22%5D%5D%5D&"
  )
}
