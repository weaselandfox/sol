#if SOL_E2E
  import Cocoa

  /// What the panel shows, in reading order: the tree that SwiftUI gives screen readers. So a test only
  /// finds what a screen reader finds too.
  struct ViewTree {
    struct Node {
      let id: String
      let text: String?
      let role: String
      let frame: NSRect
      /// The nearest listed element around it, or -1.
      let parent: Int

      var isField: Bool { role == NSAccessibility.Role.textField.rawValue }

      var json: [String: Any] {
        var json: [String: Any] = ["class": role, "hidden": false, "parent": parent]
        if !id.isEmpty { json["id"] = id }
        json["text"] = text
        return json
      }
    }

    private(set) var nodes: [Node] = []
    private let window: NSRect

    init(of panel: NSWindow) {
      // SwiftUI only builds the tree once a screen reader seems to be there.
      Self.pretendScreenReader
      window = panel.frame
      if let content = panel.contentView { add(content, parent: -1) }
    }

    private static let pretendScreenReader: Void = {
      _ = (NSApp as NSObject).perform(
        NSSelectorFromString("accessibilitySetValue:forAttribute:"), with: true as NSNumber,
        with: "AXEnhancedUserInterface")
      PanelManager.shared.drawNow()
    }()

    private mutating func add(_ element: NSObject, parent: Int) {
      // SwiftUI's elements don't say that they are NSAccessibilityProtocol, but have its methods.
      func get(_ name: String) -> Any? {
        let selector = NSSelectorFromString(name)
        return element.responds(to: selector) ? element.perform(selector)?.takeUnretainedValue() : nil
      }
      let id = get("accessibilityIdentifier") as? String ?? ""
      let role = get("accessibilityRole") as? String ?? ""
      let frame = (element.value(forKey: "accessibilityFrame") as? NSValue)?.rectValue ?? .zero
      let value = get("accessibilityValue") as? String
      var text: String?
      switch role {
      case NSAccessibility.Role.textField.rawValue: text = value ?? ""
      case NSAccessibility.Role.staticText.rawValue: text = value ?? get("accessibilityLabel") as? String
      default: text = (get("accessibilityLabel") as? String).flatMap { $0.isEmpty ? nil : $0 }
      }
      var index = parent
      if !id.isEmpty || text != nil {
        guard frame.intersects(window) else { return }
        index = nodes.count
        nodes.append(Node(id: id, text: text, role: role, frame: frame, parent: parent))
      }
      if role == NSAccessibility.Role.textField.rawValue { return }
      for child in get("accessibilityChildren") as? [NSObject] ?? [] { add(child, parent: index) }
    }
  }
#endif
