import SolCore
import SwiftUI

struct SettingsView: View {
  let model: AppModel
  let page: AppModel.SettingsPage

  var body: some View {
    HStack(spacing: 0) {
      sidebar
      Group {
        switch page {
        case .general: GeneralPage(model: model)
        case .translation: TranslationPage(model: model)
        case .items: ItemsPage(model: model)
        case .scripts: ScriptsPage(model: model)
        case .access: AccessPage(model: model)
        case .about: AboutPage()
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
    .overlay { if let state = model.recorder.state { RecorderView(state: state, close: { model.recorder.close() }) } }
  }

  private var sidebar: some View {
    VStack(alignment: .leading, spacing: 2) {
      BackButton(action: model.leave).padding(.leading, 4).padding(.bottom, 10)
      ForEach(AppModel.SettingsPage.allCases, id: \.self) { page in
        SidebarButton(page: page, isSelected: page == self.page) { model.screen = .settings(page) }
      }
      Spacer()
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 14)
    .frame(width: 196)
  }
}

private struct SidebarButton: View {
  let page: AppModel.SettingsPage
  let isSelected: Bool
  let action: () -> Void
  @State private var isHovered = false

  var body: some View {
    Button(action: action) {
      HStack(spacing: 10) {
        Image(systemName: symbol).font(.system(size: 13)).frame(width: 16).accessibilityHidden(true)
        Text(page.rawValue.capitalized).font(.system(size: 14))
        Spacer(minLength: 0)
      }
      .foregroundStyle(isSelected || isHovered ? .strong : .quiet)
      .padding(.horizontal, 11)
      .frame(height: 34)
      .selection(isSelected, cornerRadius: 11)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .onHover { isHovered = $0 }
  }

  private var symbol: String {
    switch page {
    case .general: "slider.horizontal.3"
    case .translation: "character.bubble"
    case .items: "square.grid.2x2"
    case .scripts: "terminal"
    case .access: "lock"
    case .about: "info.circle"
    }
  }
}

private struct RecorderView: View {
  let state: ShortcutRecorder.State
  let close: () -> Void

  private var texts: (String, String) {
    switch state {
    case .listening: ("Enter Key Combination", "Press your Hotkey...")
    case .recorded(let keys): ("Enter Key Combination", keys.map { $0.count > 1 ? Shortcut.symbols($0).joined() : $0 }.joined(separator: " "))
    case .denied: ("Sol needs Accessibility access", "Allow it in Settings → Access")
    }
  }

  var body: some View {
    VStack(spacing: 10) {
      Text(texts.0).font(.system(size: 13, weight: .semibold))
      Text(texts.1).font(.system(size: 13, weight: .medium, design: .monospaced))
    }
    .foregroundStyle(.strong)
    .frame(width: 320, height: 96)
    .background(.sheet, in: .rect(cornerRadius: 16))
    .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(.sheetEdge) }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(.black.opacity(0.4))
    // A click anywhere closes it.
    .overlay {
      Button(action: close) { Color.clear.contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel("Close")
    }
  }
}

// MARK: What the pages are made of

private struct Page<Content: View>: View {
  let title: String
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        PageTitle(title)
        Stacked(spacing: 12) { content }
      }
      .padding(EdgeInsets(top: 14, leading: 8, bottom: 18, trailing: 18))
    }
    .scrollIndicators(.never)
  }
}

private struct PageTitle: View {
  let title: String
  init(_ title: String) { self.title = title }

  var body: some View {
    Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(.strong)
      .padding(.leading, 4)
      .frame(maxWidth: .infinity, minHeight: 28, alignment: .leading)
  }
}

/// An open dropdown hangs over what comes after it, so what comes first lies on top.
private struct Stacked<Content: View>: View {
  let spacing: Double
  var hasLines = false
  @ViewBuilder let content: Content

  var body: some View {
    Group(subviews: content) { subviews in
      VStack(spacing: spacing) {
        ForEach(Array(subviews.enumerated()), id: \.element.id) { index, subview in
          subview
            .overlay(alignment: .top) { if hasLines, index > 0 { Rectangle().fill(.line).frame(height: 0.5) } }
            .zIndex(Double(subviews.count - index))
        }
      }
    }
  }
}

struct Card<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View { Stacked(spacing: 0, hasLines: true) { content }.card() }
}

extension View {
  fileprivate func card() -> some View {
    background(.card, in: .rect(cornerRadius: 16)).overlay {
      RoundedRectangle(cornerRadius: 16).strokeBorder(.cardEdge, lineWidth: 0.5).allowsHitTesting(false)
    }
  }
}

struct Row<Control: View>: View {
  let title: String
  /// Behind the title, for a word such as "Optional".
  var mark: String?
  var note: String?
  @ViewBuilder let control: Control

  init(_ title: String, mark: String? = nil, note: String? = nil, @ViewBuilder control: () -> Control = { EmptyView() }) {
    (self.title, self.mark, self.note, self.control) = (title, mark, note, control())
  }

  var body: some View {
    HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 1) {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          Text(title).font(.system(size: 14)).foregroundStyle(.strong)
          if let mark { Text(mark).font(.system(size: 12)).foregroundStyle(.quiet) }
        }
        if let note { Text(note).font(.system(size: 12)).foregroundStyle(.quiet) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      control
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 6)
    .frame(minHeight: 48)
  }
}

// MARK: The pages

private struct GeneralPage: View {
  @Bindable var model: AppModel

  var body: some View {
    Page(title: "General") {
      Card {
        Row("Open at login", note: model.loginItemNote) {
          Toggle("Open at login", isOn: Binding { model.opensAtLogin } set: { model.setOpensAtLogin($0) })
            .toggleStyle(SolToggleStyle())
            .accessibilityIdentifier(model.opensAtLogin ? "launch-at-login-on" : "launch-at-login-off")
        }
        Row("Global shortcut") {
          Dropdown(
            options: [.command, .option, .control].map { ($0, "\($0.symbol) Space") }, selection: $model.settings.mainShortcut)
        }
      }
      Card {
        Row("Search engine") {
          Dropdown(
            options: SearchEngine.allCases.map { ($0, $0.title) }, selection: $model.settings.searchEngine)
        }
        if model.settings.searchEngine == .custom {
          Row("Address", note: "%s is the search term") {
            let isValid = SearchEngine.custom.url(for: "", customURL: model.settings.customSearchURL) != nil
            Circle().fill(isValid ? .green : .red).frame(width: 8, height: 8)
            InputField(prompt: "https://google.com/search?q=%s", text: $model.settings.customSearchURL, id: "").frame(width: 260)
          }
        }
        Row("Emoji skin tone") {
          Dropdown(
            options: SkinTone.allCases.map { ($0, "\($0.example) \($0.label)") }, selection: $model.settings.skinTone)
        }
        Row("Show window on") {
          Dropdown(
            options: [(.screenWithFrontmost, "Frontmost window"), (.screenWithCursor, "Cursor screen")],
            selection: $model.settings.screen)
        }
        Row("Browser bookmarks") {
          Toggle("Browser bookmarks", isOn: $model.settings.showsBookmarks).toggleStyle(SolToggleStyle())
        }
      }
      Card {
        Row("Reload config") {
          SmallButton("Reload") { model.loadFiles(over: (model.settings, model.memory)) }
        }
      }
    }
    // The user may have changed it in System Settings
    .task { model.loginItem = await LoginItem.status() }
  }
}

extension SearchEngine {
  fileprivate var title: String {
    switch self {
    case .duckduckgo: "DuckDuckGo"
    default: rawValue.capitalized
    }
  }
}

private struct TranslationPage: View {
  @Bindable var model: AppModel
  private let languages = Translation.languages.map { (value: $0.code, label: $0.name) }

  var body: some View {
    Page(title: "Translation") {
      Card {
        Row("First language") { Dropdown(options: languages, selection: $model.settings.firstLanguage) }
        Row("Second language") { Dropdown(options: languages, selection: $model.settings.secondLanguage) }
        Row("Third language") {
          Dropdown(
            options: [("", "None")] + languages,
            selection: Binding {
              model.settings.thirdLanguage ?? ""
            } set: {
              model.settings.thirdLanguage = $0.isEmpty ? nil : $0
            })
        }
      }
    }
  }
}

private struct ScriptsPage: View {
  let model: AppModel

  var body: some View {
    Page(title: "Scripts") {
      Card {
        Row("Folder", note: Scripts.folder.path)
        Row("Name and icon", note: "Two comments in the script: # name: Script Name and # icon: 🚀")
      }
      if !model.scripts.items.isEmpty {
        Card {
          ForEach(model.scripts.items) { script in
            Row("\(script.iconText)  \(script.name)") {
              Text(script.id.trimmingPrefix("script-")).font(.system(size: 12.5)).foregroundStyle(.quiet)
            }
          }
        }
      }
    }
  }
}

extension Item {
  fileprivate var iconText: String { if case .emoji(let text) = icon { text } else { "" } }
}

/// Everything Sol needs access to, what for, and how to give it.
private struct AccessPage: View {
  let model: AppModel

  var body: some View {
    Page(title: "Access") {
      Card {
        row(
          "accessibility", "Accessibility", "Pastes into other apps.", isGranted: model.access.isAccessibilityTrusted,
          "Grant accessibility access", model.requestAccessibility)
        row(
          "full-disk-access", "Full Disk Access", "Safari bookmarks, after a restart.",
          isGranted: model.access.hasFullDiskAccess, isOptional: true, "Open disk access settings", model.openDiskAccess)
        row(
          "location", "Location", "Name and password of your Wi-Fi.", isGranted: model.access.location == .authorized,
          isOptional: true,
          model.access.location == .notDetermined ? "Grant location access" : "Open location settings", model.requestLocation)
      }
      SmallButton("Restart Sol", action: System.relaunch).frame(maxWidth: .infinity, alignment: .trailing)
    }
    .onAppear { model.access.location = LocationAccess.shared.status }
  }

  private func row(
    _ id: String, _ title: String, _ use: String, isGranted: Bool, isOptional: Bool = false, _ action: String,
    _ act: @escaping () -> Void
  ) -> some View {
    Row(title, mark: isOptional ? "Optional" : nil, note: use) {
      if isGranted {
        Text("Granted").font(.system(size: 12.5)).foregroundStyle(.quiet)
      } else {
        SmallButton(action, action: act)
      }
    }
    .group("access-\(id)")
  }
}

private struct AboutPage: View {
  var body: some View {
    VStack(spacing: 0) {
      PageTitle("About")
      Spacer()
      Image(sol: "_logoMinimal").resizable().scaledToFit().frame(width: 128, height: 128).accessibilityHidden(true)
      Text("Sol").font(.system(size: 22, weight: .semibold)).foregroundStyle(.strong).padding(.top, 18)
      Text(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
        .font(.system(size: 12)).foregroundStyle(.quiet)
      HStack(spacing: 7) {
        Text("by").foregroundStyle(.quiet)
        Image(sol: "_osp").resizable().frame(width: 20, height: 20).clipShape(.circle).accessibilityHidden(true)
        Text("ospfranco").foregroundStyle(.strong)
      }
      .font(.system(size: 13))
      .padding(.top, 14)
      HStack(spacing: 8) {
        SmallButton("Follow on X") { System.open(url: "https://x.com/ospfranco") }
        SmallButton("Website") { System.open(url: "https://sol.ospfranco.com/") }
      }
      .padding(.top, 22)
      Spacer()
    }
    .padding(EdgeInsets(top: 14, leading: 8, bottom: 46, trailing: 18))
  }
}

private struct ItemsPage: View {
  @Bindable var model: AppModel
  @State private var query = ""

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        PageTitle("Items")
        SmallButton("Restore defaults") {
          model.ask("Restore Default Shortcuts", model.restoreShortcuts)
        }
      }
      .padding(.bottom, 8)
      HStack(spacing: 8) {
        InputField(prompt: "Type to search...", text: $query, id: "items-search")
        if let filter = model.shortcutFilter {
          HStack(spacing: 8) {
            KeyCaps(shortcut: filter)
            CloseButton(label: "Show all items") { model.shortcutFilter = nil }
          }
          .control()
        }
        Button(action: model.recordShortcutFilter) {
          Image(systemName: "keyboard").font(.system(size: 13)).foregroundStyle(.quiet).control()
        }
        .buttonStyle(.dimming)
        .accessibilityLabel("Find by shortcut")
      }
      .padding(.bottom, 12)
      ScrollView {
        LazyVStack(spacing: 0) { ForEach(model.listedItems(query)) { ItemSettingsRow(model: model, item: $0) } }
      }
      .scrollIndicators(.never)
      .clipShape(.rect(cornerRadius: 16))
      .card()
    }
    .padding(EdgeInsets(top: 14, leading: 8, bottom: 18, trailing: 18))
    .onDisappear { model.shortcutFilter = nil }
  }
}

private struct ItemSettingsRow: View {
  let model: AppModel
  let item: Item
  @State private var isHovered = false

  var body: some View {
    let isEnabled = !model.settings.disabled.contains(item.id)
    HStack(spacing: 12) {
      if let icon = item.icon { IconView(icon: icon).frame(width: 24, height: 24) }
      Text(item.name).font(.system(size: 14)).foregroundStyle(.strong).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
      shortcut(isEnabled)
        .frame(minWidth: 96, maxHeight: .infinity, alignment: .trailing)
        .contentShape(.rect)
        .onTapGesture { if isEnabled { model.recordShortcut(of: item.id) } }
        .group("item-shortcut")
        .accessibilityAction { if isEnabled { model.recordShortcut(of: item.id) } }
      Toggle(item.name, isOn: Binding { isEnabled } set: { model.setEnabled($0, item.id) }).toggleStyle(SolToggleStyle())
    }
    .padding(.horizontal, 14)
    .frame(height: 48)
    .opacity(isEnabled ? 1 : 0.5)
    .overlay(alignment: .bottom) { Rectangle().fill(.line).frame(height: 0.5) }
    .onHover { isHovered = $0 }
  }

  @ViewBuilder private func shortcut(_ isEnabled: Bool) -> some View {
    if isEnabled, let shortcut = model.settings.shortcuts[item.id], !shortcut.isEmpty {
      HStack(spacing: 4) {
        KeyCaps(shortcut: shortcut)
        CloseButton(label: "Clear shortcut") { model.settings.shortcuts[item.id] = "" }
          .accessibilityIdentifier("item-shortcut-clear")
      }
    } else {
      Text("Set shortcut").font(.system(size: 12)).foregroundStyle(.quiet).opacity(isHovered && isEnabled ? 1 : 0)
    }
  }
}

private struct CloseButton: View {
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "xmark").font(.system(size: 10, weight: .semibold)).foregroundStyle(.quiet).padding(3)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }
}
