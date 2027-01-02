import SolCore
import SwiftUI

/// Welcomes the user at the first launch.
struct OnboardingView: View {
  let model: AppModel

  var body: some View {
    ZStack {
      switch model.memory.onboarding {
      case .start: page(welcome) { footer("Continue", "⏎") }
      case .shortcut:
        page(shortcuts) {
          footer("Open System Settings", "⇧⏎")
          footer("Select", "⏎")
        }
      case .quickActions, .skipped, .completed: page(quickActions) { footer("Continue", "⏎") }
      }
    }
    .animation(.easeInOut(duration: 0.25), value: model.memory.onboarding)
  }

  private func page(_ content: some View, @ViewBuilder footer: () -> some View) -> some View {
    VStack(spacing: 0) {
      content.frame(maxWidth: .infinity, maxHeight: .infinity)
      HStack(spacing: 24, content: footer)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.horizontal, 24)
        .frame(height: Metrics.footer)
    }
    .transition(.opacity)
  }

  private func footer(_ title: String, _ keys: String) -> some View {
    HStack(spacing: 8) {
      Text(title).font(.system(size: 13)).foregroundStyle(.strong)
      ForEach(Array(keys), id: \.self) { KeyCap(symbol: String($0)) }
    }
  }

  private var welcome: some View {
    VStack(spacing: 8) {
      Image(sol: "_logoMinimal").resizable().scaledToFit().frame(width: 120, height: 120).padding(.bottom, 16)
        .accessibilityHidden(true)
      Text("Welcome to your new launcher").foregroundStyle(.strong)
      Text("Press return to continue").foregroundStyle(.quiet)
    }
    .font(.system(size: 14))
  }

  private var shortcuts: some View {
    VStack(spacing: 0) {
      Text("Pick a global shortcut").font(.system(size: 14)).foregroundStyle(.quiet).padding(.bottom, 16)
      ForEach(Settings.MainShortcut.allCases, id: \.self) { shortcut in
        Button { model.settings.mainShortcut = shortcut } label: {
          HStack(spacing: 4) {
            Text(shortcut.symbol).font(.system(size: 16, weight: .bold))
            Text("then")
            Text("Space").bold()
          }
          .font(.system(size: 14))
          .foregroundStyle(.strong)
          .padding(.horizontal, 20)
          .padding(.vertical, 10)
          .selection(model.settings.mainShortcut == shortcut)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(shortcut.symbol) then Space")
      }
      VStack(spacing: 8) {
        Text("Unbind the Spotlight shortcut via").foregroundStyle(.quiet)
        Text("System Settings → Keyboard Shortcuts → Spotlight").foregroundStyle(.strong)
        Text("Open this panel again with ⌘ then Space").foregroundStyle(.quiet)
      }
      .font(.system(size: 12))
      .padding(.top, 24)
      .opacity(model.settings.mainShortcut == .command ? 1 : 0)
      .accessibilityHidden(model.settings.mainShortcut != .command)
    }
  }

  private var quickActions: some View {
    VStack(spacing: 40) {
      Text("Here are some shortcuts to get you started").foregroundStyle(.quiet)
      HStack(spacing: 16) {
        Text("Emoji Picker").foregroundStyle(.strong)
        KeyCaps(shortcut: Shortcut.defaults["emoji_picker"] ?? "")
      }
    }
    .font(.system(size: 14))
  }
}

extension Settings.MainShortcut {
  var symbol: String {
    switch self {
    case .option: "⌥"
    case .control: "⌃"
    case .command: "⌘"
    }
  }
}
