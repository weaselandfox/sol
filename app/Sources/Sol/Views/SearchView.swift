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
        .accessibilityLabel(item.spoken(isSelected: isSelected))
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
    Button(action: model.useBar) {
      HStack(spacing: 4) {
        Text(
          model.isMissingAccess
            ? "Sol needs access to work fully" : "Seems you just installed Sol, check out the getting started"
        )
        .font(.system(size: 12)).foregroundStyle(.quiet).padding(.trailing, 4)
        KeyCap(symbol: "⏎", isPrimary: !model.isMissingAccess).accessibilityHidden(true)
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
      .padding(.horizontal, 24)
      .padding(.bottom, 14)
      .frame(height: Metrics.bar)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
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
        KeyCaps(shortcut: shortcut)
      }
      if item.kind == .bookmark, let folder = item.subName {
        Text(folder).font(.system(size: 12)).foregroundStyle(.quiet)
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
}

extension Item {
  /// The whole row in one, for screen readers.
  fileprivate func spoken(isSelected: Bool) -> String {
    var parts = [title]
    if case .emoji(let text) = icon { parts.insert(text, at: 0) }
    if let subName { parts.append(subName) }
    if isSelected, kind != .emoji { parts.append(kind.rawValue) }
    return parts.joined(separator: ", ")
  }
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
        if model.selectedLink != nil {
          hint("Edit", "⌘E")
          hint("Delete", "⇧⌫")
        }
        hint("Translate", "⇧⏎")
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
