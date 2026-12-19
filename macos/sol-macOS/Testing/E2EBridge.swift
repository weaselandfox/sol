#if SOL_E2E
  import Cocoa
  import Network

  // Fork: the E2E test bridge (docs/fork/specs/00-e2e-test-suite.md, protocol in
  // e2e/PROTOCOL.md). Compiled only into the E2E build. A WebSocket server on 127.0.0.1
  // that drives the app the way a user would (show, keys, typing) and reports only what a
  // user could observe: the view tree and recorded side effects.
  final class E2EBridge {
    static let shared = E2EBridge()
    static let protocolVersion = 1

    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.weaselandfox.sol.e2e.bridge")
    // Effects come from the main thread and from React Native's module queues.
    private let effectsLock = NSLock()
    private var effects: [[String: Any]] = []
    private var effectSeq = 0

    // MARK: Startup

    func start() {
      // The token comes from the environment, which other users can't read (argv they can).
      guard let token = ProcessInfo.processInfo.environment["SOL_E2E_TOKEN"], !token.isEmpty
      else { fatalError("sol-e2e: launch with SOL_E2E_TOKEN set") }
      guard let requested = UInt16(exactly: UserDefaults.standard.integer(forKey: "SolBridgePort"))
      else { fatalError("sol-e2e: -SolBridgePort out of range") }

      let parameters = NWParameters.tcp
      let ws = NWProtocolWebSocket.Options()
      ws.autoReplyPing = true
      parameters.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
      parameters.requiredLocalEndpoint = .hostPort(
        host: "127.0.0.1", port: NWEndpoint.Port(rawValue: requested) ?? .any)
      parameters.allowLocalEndpointReuse = true

      do {
        listener = try NWListener(using: parameters)
      } catch {
        fatalError("sol-e2e: bridge listener failed: \(error)")
      }
      listener?.newConnectionHandler = { [weak self] connection in
        self?.accept(connection, token: token)
      }
      listener?.stateUpdateHandler = { [weak self] state in
        switch state {
        case .ready:
          self?.announce()
        case .failed(let error):
          fatalError("sol-e2e: bridge failed: \(error)")
        default:
          break
        }
      }
      listener?.start(queue: queue)
    }

    /// Writes `<configRoot>/e2e-bridge.json` once listening, so the driver learns the port.
    private func announce() {
      guard let port = listener?.port?.rawValue else { return }
      let info: [String: Any] = [
        "port": Int(port), "pid": Int(ProcessInfo.processInfo.processIdentifier),
        "protocol": E2EBridge.protocolVersion,
      ]
      let url = E2E.configRoot.appendingPathComponent("e2e-bridge.json")
      if let data = try? JSONSerialization.data(withJSONObject: info) {
        let tmp = url.appendingPathExtension("tmp")
        try? data.write(to: tmp)
        _ = try? FileManager.default.replaceItemAt(url, withItemAt: tmp)
        if !FileManager.default.fileExists(atPath: url.path) {
          try? FileManager.default.moveItem(at: tmp, to: url)
        }
      }
    }

    // MARK: Connections

    private func accept(_ connection: NWConnection, token: String) {
      var authenticated = false
      connection.start(queue: queue)

      func receive() {
        connection.receiveMessage { [weak self] data, context, _, error in
          guard let self else { return }
          if error != nil { connection.cancel(); return }
          let request = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
          if !authenticated {
            // The first frame must be a valid hello with the token; anything else closes.
            guard let request, request["cmd"] as? String == "hello",
              request["token"] as? String == token
            else {
              self.send(connection, ["id": request?["id"] ?? NSNull(), "ok": false, "error": "unauthorized"])
              connection.cancel()
              return
            }
            authenticated = true
          }
          if request == nil {
            self.send(connection, ["id": NSNull(), "ok": false, "error": "not a JSON object"])
          }
          if let request {
            let id = request["id"] ?? NSNull()
            let cmd = request["cmd"] as? String ?? ""
            DispatchQueue.main.async {
              let reply: [String: Any]
              do {
                reply = ["id": id, "ok": true, "result": try self.handle(cmd, request)]
              } catch {
                reply = ["id": id, "ok": false, "error": "\(error)"]
              }
              self.send(connection, reply)
              if cmd == "quit" {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { E2EProcess.exit() }
              }
            }
          }
          if context?.isFinal == true { connection.cancel(); return }
          receive()
        }
      }
      receive()
    }

    private func send(_ connection: NWConnection, _ object: [String: Any]) {
      guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
      let metadata = NWProtocolWebSocket.Metadata(opcode: .text)
      let context = NWConnection.ContentContext(identifier: "reply", metadata: [metadata])
      connection.send(content: data, contentContext: context, isComplete: true, completion: .idempotent)
    }

    // MARK: Effects

    func record(_ kind: String, _ payload: [String: Any]) {
      effectsLock.lock()
      defer { effectsLock.unlock() }
      effectSeq += 1
      var effect = payload
      effect["kind"] = kind
      effect["seq"] = effectSeq
      effects.append(effect)
    }

    private func effects(since: Int) -> [[String: Any]] {
      effectsLock.lock()
      defer { effectsLock.unlock() }
      return effects.filter { ($0["seq"] as? Int ?? 0) > since }
    }

    // MARK: Commands (main thread)

    struct BridgeError: Error, CustomStringConvertible {
      let description: String
    }

    private var panel: NSWindow? {
      NSApp.windows.first { $0 is Panel }
    }

    private func handle(_ cmd: String, _ request: [String: Any]) throws -> Any {
      switch cmd {
      case "hello":
        guard request["protocol"] as? Int == E2EBridge.protocolVersion else {
          throw BridgeError(
            description: "protocol \(request["protocol"] ?? "none") not supported; this app speaks \(E2EBridge.protocolVersion)")
        }
        return [
          "protocol": E2EBridge.protocolVersion, "app": "sol",
          "pid": Int(ProcessInfo.processInfo.processIdentifier),
        ]
      case "show":
        PanelManager.shared.showWindow()
        return [:]
      case "hide":
        PanelManager.shared.hideWindow()
        return [:]
      case "key":
        guard let code = (request["code"] as? Int).flatMap({ UInt16(exactly: $0) }) else {
          throw BridgeError(description: "key needs a code from 0 to 65535")
        }
        let mods = request["mods"] as? [String] ?? []
        let chars = request["chars"] as? String
        try press(keyCode: code, characters: chars, mods: mods)
        return [:]
      case "type":
        guard let text = request["text"] as? String else { throw BridgeError(description: "type needs text") }
        if (request["via"] as? String) == "insert" {
          try insert(text)
        } else {
          for ch in text { try typeCharacter(ch) }
        }
        return [:]
      case "tree":
        guard let content = panel?.contentView else { return [] }
        var nodes: [[String: Any]] = []
        walk(content, into: &nodes)
        return nodes
      case "clipboard":
        // NSPasteboard.general is this instance's private pasteboard (E2E.configureProcess).
        let string: Any = NSPasteboard.general.string(forType: .string) ?? NSNull()
        return ["string": string]
      case "effects":
        return effects(since: request["since"] as? Int ?? 0)
      case "window":
        guard let panel else { return [:] }
        return [
          "visible": panel.isVisible, "key": panel.isKeyWindow, "alpha": panel.alphaValue,
          "appActive": NSApp.isActive,
          "inputFocused": panel.firstResponder is NSTextInputClient,
          "firstResponder": panel.firstResponder.map { String(describing: type(of: $0)) } ?? NSNull(),
        ]
      case "quit":
        return [:]
      default:
        throw BridgeError(description: "unknown command \(cmd)")
      }
    }

    // MARK: Input

    /// Delivers a key the way AppKit does for the key window: the app's local keyDown
    /// monitor (HotKeyManager) first, then, unless it swallowed the event, the panel.
    private func press(keyCode: UInt16, characters: String?, mods: [String]) throws {
      guard let panel else { throw BridgeError(description: "no panel") }
      var flags: NSEvent.ModifierFlags = []
      for mod in mods {
        switch mod {
        case "cmd": flags.insert(.command)
        case "shift": flags.insert(.shift)
        case "ctrl": flags.insert(.control)
        case "alt": flags.insert(.option)
        default: throw BridgeError(description: "unknown modifier \(mod)")
        }
      }
      let chars = characters ?? E2EKeys.characters(for: keyCode) ?? ""
      let unmodified = E2EKeys.unshifted(chars)
      func event(_ type: NSEvent.EventType) -> NSEvent? {
        NSEvent.keyEvent(
          with: type, location: .zero, modifierFlags: flags,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber,
          context: nil, characters: chars, charactersIgnoringModifiers: unmodified,
          isARepeat: false, keyCode: keyCode)
      }
      guard let down = event(.keyDown), let up = event(.keyUp) else {
        throw BridgeError(description: "could not make key event \(keyCode)")
      }
      guard let handler = HotKeyManager.shared.keyDownHandler else {
        throw BridgeError(description: "key handler not installed")
      }
      if let passed = handler(down) { panel.sendEvent(passed) }
      panel.sendEvent(up)
    }

    private func typeCharacter(_ character: Character) throws {
      let text = String(character)
      if let (code, shift) = E2EKeys.usKey(for: character) {
        try press(keyCode: code, characters: text, mods: shift ? ["shift"] : [])
      } else {
        try insert(text)
      }
    }

    /// Fallback input path: insertText on the panel's first responder (the field editor).
    private func insert(_ text: String) throws {
      guard let client = panel?.firstResponder as? NSTextInputClient else {
        throw BridgeError(description: "first responder is not a text input")
      }
      client.insertText(text, replacementRange: NSRange(location: NSNotFound, length: 0))
    }

    // MARK: Tree

    private func walk(_ view: NSView, into nodes: inout [[String: Any]]) {
      let id = view.accessibilityIdentifier()
      var text: String?
      if let field = view as? NSTextField {
        text = field.stringValue
      } else if let textView = view as? NSTextView {
        text = textView.string
      } else if let label = view.accessibilityLabel(), !label.isEmpty {
        text = label
      }
      if !id.isEmpty || text != nil {
        var node: [String: Any] = ["class": String(describing: type(of: view))]
        if !id.isEmpty { node["id"] = id }
        if let text { node["text"] = text }
        node["hidden"] = view.isHiddenOrHasHiddenAncestor
        nodes.append(node)
      }
      for sub in view.subviews { walk(sub, into: &nodes) }
    }
  }

  /// US ANSI virtual key codes for printable ASCII, so typed text takes the same path as a
  /// real keyboard. Characters outside the table are inserted through the text input client.
  enum E2EKeys {
    private static let plain: [Character: UInt16] = [
      "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
      "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19,
      "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28,
      "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38,
      "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47,
      "`": 50, " ": 49,
    ]
    private static let shifted: [Character: Character] = [
      "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8",
      "(": "9", ")": "0", "_": "-", "+": "=", "{": "[", "}": "]", "|": "\\", ":": ";",
      "\"": "'", "<": ",", ">": ".", "?": "/", "~": "`",
    ]
    private static let special: [UInt16: String] = [
      36: "\r", 48: "\t", 49: " ", 51: "\u{7f}", 53: "\u{1b}",
      123: "\u{f702}", 124: "\u{f703}", 125: "\u{f701}", 126: "\u{f700}",
    ]

    static func usKey(for character: Character) -> (UInt16, Bool)? {
      if let code = plain[character] { return (code, false) }
      if character.isUppercase, let lower = character.lowercased().first,
        let code = plain[lower]
      {
        return (code, true)
      }
      if let base = shifted[character], let code = plain[base] { return (code, true) }
      return nil
    }

    static func characters(for keyCode: UInt16) -> String? {
      if let s = special[keyCode] { return s }
      return plain.first { $0.value == keyCode }.map { String($0.key) }
    }

    static func unshifted(_ chars: String) -> String {
      guard chars.count == 1, let c = chars.first else { return chars }
      if let base = shifted[c] { return String(base) }
      return c.isUppercase ? c.lowercased() : chars
    }
  }
#endif
