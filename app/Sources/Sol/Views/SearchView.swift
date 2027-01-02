import SolCore
import SwiftUI

struct SearchView: View {
  let model: AppModel

  var body: some View {
    VStack(spacing: 0) {
      if model.query.isEmpty {
        if model.hasBar { bar }
      } else {
        rows
        Footer(model: model)
      }
    }
  }

  private var rows: some View {
    ScrollViewReader { scroll in
      ScrollView {
        LazyVStack(spacing: 0) {
          if model.results.isEmpty { emptyRow }
          ForEach(Array(model.results.enumerated()), id: \.element.id) { index, item in
            row(item, index)
          }
        }
        .padding(.horizontal, 8)
        .padding(.bottom, Metrics.belowRows)
      }
      .scrollIndicators(.never)
      .onChange(of: model.selected) { if let item = model.current { scroll.scrollTo(item.id) } }
      .onChange(of: model.query) { if let item = model.results.first { scroll.scrollTo(item.id, anchor: .top) } }
    }
  }

  @ViewBuilder private func row(_ item: Item, _ index: Int) -> some View {
    let isSelected = index == model.selected
    if item.kind == .answer {
      if let answer = model.answer {
        ZStack {
          AnswerView(answer: answer)
          // For screen readers. Without it SwiftUI also makes the row and the answer one element.
          Color.clear.accessibilityElement().accessibilityLabel("Copy").accessibilityAddTraits(.isButton)
            .accessibilityAction { model.click(index) }
        }
        .frame(height: 2 * Metrics.row)
        .selection(isSelected)
        .contentShape(.rect)
        .onTapGesture { model.click(index) }
        .group("search-row-\(index)")
      }
    } else {
      ItemRow(item: item, isSelected: isSelected, shortcut: model.settings.shortcuts[item.id])
        .onTapGesture { model.click(index) }
        .group("search-row-\(index)")
        .accessibilityAction { model.click(index) }
    }
  }

  @ViewBuilder private var emptyRow: some View {
    if model.isEmojiMode {
      Text("No emoji for '\(model.query)'")
        .foregroundStyle(.quiet)
        .frame(maxWidth: .infinity, minHeight: Metrics.row, alignment: .leading)
        .padding(.horizontal, 16)
        .group("search-row-0")
    } else {
      row(model.webSearch, 0)
    }
  }

  private var bar: some View {
    HStack(spacing: 4) {
      Text(
        model.isMissingAccess
          ? "Sol needs access to work fully" : "Seems you just installed Sol, check out the getting started"
      )
      .font(.system(size: 12)).foregroundStyle(.quiet).padding(.trailing, 4)
      KeyCap(symbol: "⏎", isPrimary: !model.isMissingAccess)
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
    .padding(.horizontal, 24)
    .padding(.bottom, 14)
    .frame(height: Metrics.bar)
    .group("access-bar")
  }
}

private struct ItemRow: View {
  let item: Item
  let isSelected: Bool
  let shortcut: String?

  var body: some View {
    HStack(spacing: 12) {
      if let icon = item.icon { IconView(icon: icon).frame(width: 28, height: 28) }
      Text(item.title).font(.system(size: 14)).foregroundStyle(.strong)
      if item.kind == .emoji, let description = item.subName {
        Text(description).font(.system(size: 13)).foregroundStyle(.quiet)
      }
      if item.isRunning {
        Circle().fill(.strong.opacity(0.5)).frame(width: 4, height: 4).padding(.leading, -4)
      }
      Spacer(minLength: 0)
      if let shortcut, !shortcut.isEmpty {
        HStack(spacing: 4) {
          ForEach(shortcut.components(separatedBy: "+"), id: \.self) { KeyCap(symbol: Self.symbols[$0] ?? $0) }
        }
      }
      if isSelected, item.kind != .emoji {
        Text(item.kind.rawValue).font(.system(size: 12)).foregroundStyle(.quiet)
      }
    }
    .lineLimit(1)
    .padding(.horizontal, 16)
    .frame(height: Metrics.row)
    .selection(isSelected)
    .contentShape(.rect)
  }

  private static let symbols = [
    "control": "⌃", "option": "⌥", "command": "⌘", "cmd": "⌘", "shift": "⇧", "return": "↩", "space": "␣",
    "right": "→", "left": "←", "up": "↑", "down": "↓",
  ]
}

private struct IconView: View {
  let icon: Item.Icon

  var body: some View {
    switch icon {
    case .file(let path):
      Image(nsImage: NSWorkspace.shared.icon(forFile: (path as NSString).expandingTildeInPath))
        .resizable().scaledToFit().accessibilityHidden(true)
    case .emoji(let text):
      Text(text).font(.system(size: 19)).fixedSize()
    case .image(let name):
      image(name).resizable().scaledToFit().frame(width: 24, height: 24).accessibilityHidden(true)
    case .tinted(let name, let color):
      image(name).renderingMode(.template).resizable().scaledToFit().frame(width: 16, height: 16)
        .foregroundStyle(color)
        .frame(width: 28, height: 28)
        .background(.chip, in: .rect(cornerRadius: 8))
        .accessibilityHidden(true)
    }
  }

  private func image(_ name: String) -> Image {
    Image(nsImage: Self.folder.flatMap { NSImage(contentsOf: $0.appending(path: "\(name).png")) } ?? NSImage())
  }

  private static let folder: URL? = {
    let bundle = Bundle.main.resourceURL.flatMap { Bundle(url: $0.appending(path: "Sol_Sol.bundle")) } ?? .module
    return bundle.resourceURL?.appending(path: "icons")
  }()
}

private struct AnswerView: View {
  let answer: Answer

  var body: some View {
    Group {
      switch answer {
      case .text(let value):
        Text(value).font(.system(size: 32, weight: .medium)).foregroundStyle(.strong)
          .frame(maxWidth: .infinity, alignment: .leading)
      case .comparison(let from, let to):
        HStack(spacing: 16) {
          side(from, .leading)
          Text("→").font(.system(size: 18)).foregroundStyle(.quiet)
          side(to, .trailing)
        }
      }
    }
    .lineLimit(1)
    .padding(.horizontal, 16)
    .group("search-temporary-result")
  }

  private func side(_ side: Answer.Side, _ alignment: HorizontalAlignment) -> some View {
    VStack(alignment: alignment, spacing: 0) {
      Text(side.label.uppercased()).font(.system(size: 12)).foregroundStyle(.quiet)
      Text(side.value).font(.system(size: 20, weight: .semibold)).foregroundStyle(.strong)
    }
    .frame(maxWidth: .infinity, alignment: Alignment(horizontal: alignment, vertical: .center))
  }
}

/// What Enter does with the selected row. The other keys only show while ⌘ is held.
private struct Footer: View {
  let model: AppModel

  var body: some View {
    HStack(spacing: 20) {
      Spacer()
      if !model.isCommandHeld {
        hint("More", "⌘")
      } else if model.isEmojiMode {
        hint("Copy Shortcode", "⌥⏎")
        hint("Copy", "⌘⏎")
      } else {
        if !model.results.isEmpty { hint("Search the web", "⌘⏎") }
      }
      HStack(spacing: 8) {
        Text(action).font(.system(size: 12, weight: .semibold)).foregroundStyle(.strong)
        KeyCap(symbol: "⏎", isPrimary: true)
      }
    }
    .padding(.horizontal, 24)
    .frame(height: Metrics.footer)
    .group("search-footer")
  }

  private var action: String {
    if model.isEmojiMode { return "Paste" }
    guard let item = model.current else { return "Search" }
    return item.kind == .answer ? "Copy" : "Open"
  }

  private func hint(_ title: String, _ keys: String) -> some View {
    HStack(spacing: 4) {
      Text(title).font(.system(size: 12)).foregroundStyle(.quiet).padding(.trailing, 4)
      ForEach(Array(keys), id: \.self) { KeyCap(symbol: String($0)) }
    }
  }
}
