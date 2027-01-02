#if SOL_E2E
  import Cocoa
  import Network

  /// The test bridge: lets a test use Sol as a user would, over the protocol in e2e/PROTOCOL.md.
  ///
  /// It runs on the main actor like the rest of Sol. Input has been handled when its command replies, so
  /// there is nothing to catch up with before the next; only what SwiftUI draws comes later (`settle`).
  final class Bridge {
    static let shared = Bridge()

    private struct Failure: Error { let message: String }
    private typealias Reply = (Result<Any, Failure>) -> Void

    private static let version = 10
    private var listener: NWListener?
    private var effects: [[String: Any]] = []
    private var effectCount = 0
    private var hotkeys: [String: String] = [:]
    /// What a test must not do, such as a request without a recording.
    var errors: [[String: Any]] = []

    private var panel: Panel { PanelManager.shared.panel }

    func record(_ kind: String, _ details: [String: Any]) {
      effectCount += 1
      effects.append(details.merging(["kind": kind, "seq": effectCount]) { $1 })
      if kind == "updateHotkeys" { hotkeys = details["hotkeys"] as? [String: String] ?? [:] }
    }

    // MARK: Connection

    func start() {
      guard let token = ProcessInfo.processInfo.environment["SOL_E2E_TOKEN"], !token.isEmpty else {
        fatalError("sol-e2e: launch with SOL_E2E_TOKEN set")
      }
      let socket = NWProtocolWebSocket.Options()
      socket.autoReplyPing = true
      let parameters = NWParameters.tcp
      parameters.defaultProtocolStack.applicationProtocols.insert(socket, at: 0)
      let port = UInt16(exactly: UserDefaults.standard.integer(forKey: "SolBridgePort")) ?? 0
      parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port) ?? .any)
      do {
        let listener = try NWListener(using: parameters)
        listener.newConnectionHandler = { connection in
          MainActor.assumeIsolated {
            connection.start(queue: .main)
            self.receive(from: connection, token: token)
          }
        }
        listener.stateUpdateHandler = { state in
          MainActor.assumeIsolated {
            if case .ready = state { self.announce() }
            if case .failed(let error) = state { fatalError("sol-e2e: bridge failed: \(error)") }
          }
        }
        listener.start(queue: .main)
        self.listener = listener
      } catch {
        fatalError("sol-e2e: bridge failed: \(error)")
      }
    }

    /// Tells the driver the port.
    private func announce() {
      NSLog("sol-e2e: ready for the driver")
      let info: [String: Any] = [
        "port": Int(listener?.port?.rawValue ?? 0), "pid": Int(getpid()), "protocol": Self.version,
      ]
      try? JSONSerialization.data(withJSONObject: info)
        .write(to: E2E.configRoot.appending(path: "e2e-bridge.json"), options: .atomic)
    }

    /// `token` is nil once the client has given the right one.
    private func receive(from connection: NWConnection, token: String?) {
      connection.receiveMessage { data, context, _, error in
        MainActor.assumeIsolated {
          guard error == nil, let data, context?.isFinal != true else { return connection.cancel() }
          guard let request = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            self.send(["id": NSNull(), "ok": false, "error": "not a JSON object"], to: connection)
            return token == nil ? self.receive(from: connection, token: nil) : connection.cancel()
          }
          let id = request["id"] ?? NSNull()
          let command = request["cmd"] as? String ?? ""
          if let token, command != "hello" || request["token"] as? String != token {
            self.send(["id": id, "ok": false, "error": "unauthorized"], to: connection)
            return connection.cancel()
          }
          self.run(command, request) { result in
            switch result {
            case .success(let value): self.send(["id": id, "ok": true, "result": value], to: connection)
            case .failure(let error): self.send(["id": id, "ok": false, "error": error.message], to: connection)
            }
            if command == "quit" { DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { exit(0) } }
          }
          self.receive(from: connection, token: nil)
        }
      }
    }

    private func send(_ reply: [String: Any], to connection: NWConnection) {
      let context = NWConnection.ContentContext(
        identifier: "reply", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
      let data = try? JSONSerialization.data(withJSONObject: reply)
      connection.send(content: data, contentContext: context, completion: .idempotent)
    }

    // MARK: Commands

    private func run(_ command: String, _ request: [String: Any], _ reply: @escaping Reply) {
      let start = now
      switch command {
      case "settled":
        settle { reply(.success(["ms": Int((self.now - start) * 1000)])) }
      case "reset":
        reset(request, reply)
      case "show", "hide":
        command == "show" ? PanelManager.shared.show() : PanelManager.shared.hide()
        if atOnce { return reply(.success([:])) }
        Task {
          await PanelManager.shared.model.loading?.value
          settle { reply(.success([:])) }
        }
      case "click":
        settle { reply(self.attempt { try self.click(request) }) }
      default:
        reply(attempt { try self.answer(command, request) })
      }
    }

    private func attempt(_ work: () throws -> Any) -> Result<Any, Failure> {
      do { return .success(try work()) } catch {
        return .failure(error as? Failure ?? Failure(message: "\(error)"))
      }
    }

    private func answer(_ command: String, _ request: [String: Any]) throws -> Any {
      switch command {
      case "hello":
        guard request["protocol"] as? Int == Self.version else {
          throw Failure(message: "this app speaks protocol \(Self.version)")
        }
        return ["protocol": Self.version, "app": "sol", "pid": Int(getpid())]
      case "key", "type":
        // Once Sol has hidden, the keyboard is another app's: macOS has no key for it then.
        if panel.isVisible { try deliver(command, request) }
        stayBusy()
      case "hotkey":
        guard let item = request["item"] as? String, hotkeys[item]?.isEmpty == false else {
          throw Failure(message: "no global shortcut registered for \(request["item"] ?? "nothing")")
        }
        PanelManager.shared.model.pressShortcut(of: item)
        keepLayingOut()
      case "tree":
        return ViewTree(of: panel).nodes.map(\.json)
      case "clipboard":
        return ["string": NSPasteboard.general.string(forType: .string) ?? NSNull() as Any]
      case "effects":
        let since = request["since"] as? Int ?? 0
        return effects.filter { $0["seq"] as? Int ?? 0 > since }
      case "errors":
        defer { if request["clear"] as? Bool == true { errors = [] } }
        return errors
      case "clock":
        if let time = request["set"] { Clock.frozen = (time as? String).flatMap(E2E.date) }
        if let milliseconds = request["advance"] as? Double { Clock.frozen = Clock.now + milliseconds / 1000 }
        return ["now": Clock.now.ISO8601Format(.init(includingFractionalSeconds: true))]
      case "window":
        return [
          "visible": panel.isVisible, "key": panel.isKeyWindow, "alpha": panel.alphaValue,
          "appActive": NSApp.isActive, "inputFocused": panel.firstResponder is NSTextInputClient,
          "firstResponder": panel.firstResponder.map { "\(type(of: $0))" } ?? NSNull() as Any,
        ]
      case "state":
        let model = PanelManager.shared.model
        return ["query": model.query, "selected": model.selected, "results": model.results.map(\.name)]
      case "screenshot":
        return try screenshot()
      case "quit": break
      default: throw Failure(message: "unknown command \(command)")
      }
      return [String: Any]()
    }

    // MARK: Settling

    private var now: Double { ProcessInfo.processInfo.systemUptime }

    /// Replies once the main thread has nothing left to do and what the model holds is on screen.
    private func settle(_ done: @escaping () -> Void) {
      let observer = CFRunLoopObserverCreateWithHandler(
        nil, CFRunLoopActivity.beforeWaiting.rawValue, false, .max
      ) { _, _ in
        MainActor.assumeIsolated {
          PanelManager.shared.drawNow()
          done()
        }
      }
      CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    }

    // The launch knobs, for tests of what a busy app does
    private let atOnce = ProcessInfo.processInfo.environment["SOL_E2E_INPUT_AT_ONCE"] == "1"
    private let busy = Bridge.seconds("SOL_E2E_BUSY_AFTER_INPUT_MS")
    private let blocked = Bridge.seconds("SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS")
    private let layingOut = Bridge.seconds("SOL_E2E_RESIZE_AFTER_INPUT_MS")

    private static func seconds(_ name: String) -> Double {
      (ProcessInfo.processInfo.environment[name].flatMap(Double.init) ?? 0) / 1000
    }

    /// Sol's logic runs on the main thread, so keeping it busy blocks that.
    private func stayBusy() {
      if blocked > 0 { DispatchQueue.main.async { Thread.sleep(forTimeInterval: self.blocked) } }
      keepMainThreadGoing(until: now + busy)
      keepLayingOut()
    }

    private func keepLayingOut() {
      keepMainThreadGoing(until: now + layingOut) {
        guard let content = self.panel.contentView else { return }
        content.needsLayout = true
        content.layoutSubtreeIfNeeded()
        PanelManager.shared.drawNow()
      }
    }

    /// It handles what comes in but never gets to rest: a run loop with a source to handle doesn't.
    private func keepMainThreadGoing(until end: Double, each: @escaping () -> Void = {}) {
      guard now < end else { return }
      busyUntil = end
      eachRound = each
      if busySource == nil {
        var context = CFRunLoopSourceContext()
        context.perform = { _ in MainActor.assumeIsolated { Bridge.shared.goRound() } }
        busySource = CFRunLoopSourceCreate(nil, 0, &context)
        CFRunLoopAddSource(CFRunLoopGetMain(), busySource, .commonModes)
      }
      CFRunLoopSourceSignal(busySource)
      CFRunLoopWakeUp(CFRunLoopGetMain())
    }

    private var busySource: CFRunLoopSource?
    private var busyUntil = 0.0
    private var eachRound: () -> Void = {}

    private func goRound() {
      guard now < busyUntil else { return }
      eachRound()
      CFRunLoopSourceSignal(busySource)
    }

    // MARK: Reset

    private func reset(_ request: [String: Any], _ reply: @escaping Reply) {
      let start = now
      PanelManager.shared.show()
      settle {
        Task {
          // A translation the last test left behind can still fail: its error is that test's.
          await PanelManager.shared.model.translating?.value
          // A look at the apps that still runs must not meet half of the new files.
          await PanelManager.shared.model.loading?.value
          let late = self.errors
          self.errors = []
          E2E.opensAtLogin = false
          let written = self.attempt { try self.replaceFiles(request) }
          if case .failure = written { return reply(written) }
          NSPasteboard.general.clearContents()
          E2E.loadClock()
          await PanelManager.shared.startAnew()
          self.settle {
            guard self.panel.firstResponder is NSTextInputClient else {
              return reply(.failure(Failure(message: "reset failed: the search field has no focus")))
            }
            self.effects = []
            reply(.success(["ms": Int((self.now - start) * 1000), "lateErrors": late]))
          }
        }
      }
    }

    private func replaceFiles(_ request: [String: Any]) throws -> Any {
      let (files, root) = (FileManager.default, E2E.configRoot)
      let kept = ["e2e-bridge.json", "app.log", "app.err.log"]
      for name in try files.contentsOfDirectory(atPath: root.path) where !kept.contains(name) {
        try files.removeItem(at: root.appending(path: name))
      }
      if let fixture = (request["fixture"] as? String).map({ URL(filePath: $0) }) {
        for name in try files.contentsOfDirectory(atPath: fixture.path) {
          try files.copyItem(at: fixture.appending(path: name), to: root.appending(path: name))
        }
      }
      for (path, content) in request["files"] as? [String: String] ?? [:] {
        let file = root.appending(path: path).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path + "/") else {
          throw Failure(message: "reset: \(path) is outside the config root")
        }
        try files.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(content.utf8).write(to: file)
      }
      return [:]
    }

    // MARK: Input

    private func deliver(_ command: String, _ request: [String: Any]) throws {
      if command == "key" {
        guard let code = (request["code"] as? Int).flatMap(UInt16.init(exactly:)) else {
          throw Failure(message: "key needs a code from 0 to 65535")
        }
        return try press(
          code, request["chars"] as? String, try flags(request["mods"] as? [String] ?? []),
          isRepeat: request["repeat"] as? Bool ?? false)
      }
      guard let text = request["text"] as? String else { throw Failure(message: "type needs text") }
      if request["via"] as? String == "insert" { return try insert(text) }
      for character in text {
        if let (code, isShifted) = Keys.code(for: character) {
          try press(code, String(character), isShifted ? .shift : [])
        } else {
          try insert(String(character))
        }
      }
    }

    private func flags(_ modifiers: [String]) throws -> NSEvent.ModifierFlags {
      let known: [String: NSEvent.ModifierFlags] = [
        "cmd": .command, "shift": .shift, "ctrl": .control, "alt": .option,
      ]
      return try modifiers.reduce(into: []) { flags, name in
        guard let flag = known[name] else { throw Failure(message: "unknown modifier \(name)") }
        flags.insert(flag)
      }
    }

    /// As macOS gives the focused window a key press: ⌘ keys to the window and the menu first.
    private func press(
      _ code: UInt16, _ characters: String?, _ flags: NSEvent.ModifierFlags, isRepeat: Bool = false
    ) throws {
      if code == Keys.command, flags.isEmpty { return holdCommand() }
      let characters = characters ?? Keys.characters(for: code)
      func event(_ type: NSEvent.EventType, _ flags: NSEvent.ModifierFlags) throws -> NSEvent {
        let isKey = type != .flagsChanged
        guard
          let event = NSEvent.keyEvent(
            with: type, location: .zero, modifierFlags: flags, timestamp: now, windowNumber: panel.windowNumber,
            context: nil, characters: isKey ? characters : "",
            charactersIgnoringModifiers: isKey ? Keys.unshifted(characters) : "",
            isARepeat: isRepeat && type == .keyDown, keyCode: isKey ? code : Keys.command)
        else { throw Failure(message: "could not make key event \(code)") }
        return event
      }
      let recorder = PanelManager.shared.model.recorder
      if recorder.state == .listening {
        _ = recorder.press(try event(.keyDown, flags))
        return
      }
      // SwiftUI hears of these only from the app's queue of events.
      if !flags.isEmpty { NSApp.postEvent(try event(.flagsChanged, flags), atStart: false) }
      let down = try event(.keyDown, flags)
      if !flags.contains(.command) || !performKeyEquivalent(down) { panel.sendEvent(down) }
      panel.sendEvent(try event(.keyUp, flags))
      if !flags.isEmpty { NSApp.postEvent(try event(.flagsChanged, []), atStart: false) }
    }

    /// ⌘ goes down and stays so, until Sol hides.
    private func holdCommand() {
      let event = NSEvent.keyEvent(
        with: .flagsChanged, location: .zero, modifierFlags: .command, timestamp: now, windowNumber: panel.windowNumber,
        context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: Keys.command)
      if let event { NSApp.postEvent(event, atStart: false) }
    }

    /// The panel never has the keyboard in a test, so the menu's actions are sent to it by hand.
    private func performKeyEquivalent(_ event: NSEvent) -> Bool {
      if panel.performKeyEquivalent(with: event) { return true }
      let pressed = event.modifierFlags.intersection([.command, .shift, .option, .control])
      for item in NSApp.mainMenu?.items.compactMap(\.submenu).flatMap(\.items) ?? [] {
        let key = item.keyEquivalent
        let flags = item.keyEquivalentModifierMask.union(key == key.lowercased() ? [] : .shift)
        guard key.lowercased() == event.charactersIgnoringModifiers?.lowercased(), flags == pressed,
          let action = item.action
        else { continue }
        return panel.firstResponder?.tryToPerform(action, with: item) == true || NSApp.tryToPerform(action, with: item)
      }
      return false
    }

    private func insert(_ text: String) throws {
      guard let field = panel.firstResponder as? NSTextInputClient else {
        throw Failure(message: "no text field has the focus")
      }
      field.insertText(text, replacementRange: NSRange(location: NSNotFound, length: 0))
    }

    private func click(_ request: [String: Any]) throws -> Any {
      let (id, text) = (request["element"] as? String, request["text"] as? String)
      guard (id == nil) != (text == nil) else { throw Failure(message: "click needs an element or a text") }
      let node = ViewTree(of: panel).nodes.first { id == nil ? $0.text == text : $0.id == id }
      guard let node else { throw Failure(message: "no visible element with \(id ?? text ?? "")") }
      let center = panel.convertPoint(fromScreen: NSPoint(x: node.frame.midX, y: node.frame.midY))
      if node.isField {  // its mouse tracking would block the app
        var view = panel.contentView?.hitTest(center)
        while let found = view, !(found is NSTextField) { view = found.superview }
        guard let view else { throw Failure(message: "the field is covered") }
        panel.makeFirstResponder(view)
        PanelManager.shared.drawNow()
        return [String: Any]()
      }
      for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        guard
          let event = NSEvent.mouseEvent(
            with: type, location: center, modifierFlags: [], timestamp: now, windowNumber: panel.windowNumber,
            context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseDown ? 1 : 0)
        else { throw Failure(message: "could not make a mouse event") }
        panel.sendEvent(event)
      }
      return [String: Any]()
    }

    private func screenshot() throws -> Any {
      guard let view = panel.contentView, let image = view.bitmapImageRepForCachingDisplay(in: view.bounds) else {
        throw Failure(message: "no panel to draw")
      }
      view.cacheDisplay(in: view.bounds, to: image)
      guard let png = image.representation(using: .png, properties: [:]) else {
        throw Failure(message: "could not encode the screenshot")
      }
      return ["png": png.base64EncodedString(), "width": image.pixelsWide, "height": image.pixelsHigh]
    }
  }
#endif
