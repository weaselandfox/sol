import SwiftUI

struct RootView: View {
  let current: PanelManager.CurrentModel
  private var model: AppModel { current.model }

  var body: some View {
    VStack(spacing: 0) {
      switch model.screen {
      case .search, .emoji, .translation:
        // One field for all three, so the keyboard focus never has to move.
        QueryField(model: model)
        switch model.screen {
        case .emoji: EmojiPicker(model: model)
        case .translation: TranslationView(model: model)
        default: SearchView(model: model)
        }
      case .quickLink: QuickLinkFormView(model: model)
      case .settings(let page): SettingsView(model: model, page: page)
      case .onboarding: OnboardingView(model: model)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .overlay { if let question = model.question { QuestionView(model: model, question: question) } }
    .glass(cornerRadius: 24)
    .ignoresSafeArea()
    .onKeyPress(phases: [.down, .repeat]) { key in
      guard !PanelManager.shared.isComposing, model.press(key) else { return .ignored }
      // The field must hold what the key put there before the next key types in it.
      PanelManager.shared.drawNow()
      return .handled
    }
    .onModifierKeysChanged(mask: .command) { model.isCommandHeld = $1.contains(.command) }
    .onChange(of: model.height) { PanelManager.shared.place(height: model.height) }
  }
}

/// The field at the top of the search, the emoji picker and the translation.
struct QueryField: View {
  let model: AppModel
  @FocusState private var isFocused: Bool

  private var prompt: String {
    switch model.screen {
    case .emoji: "Search emojis..."
    case .translation: "Translate..."
    default: "Search your Mac..."
    }
  }

  var body: some View {
    HStack(spacing: 12) {
      if model.screen != .search { BackButton(action: model.leave).padding(.leading, -12) }
      TextField(
        prompt, text: Binding { model.query } set: { if $0 != model.query { model.setQuery($0) } },
        prompt: Text(prompt).foregroundStyle(Color.adaptive(light: 0x000000, 0.4, dark: 0xFFFFFF, 0.44))
      )
      .textFieldStyle(.plain)
      .font(.system(size: 22))
      .foregroundStyle(.strong)
      .focused($isFocused)
      .accessibilityIdentifier(model.screen == .search ? "search-input" : "")
    }
    .padding(.horizontal, 24)
    .frame(height: Metrics.field)
    .overlay(alignment: .bottom) {
      if case .loading = model.translations {
        Rectangle().fill(.strong.opacity(0.45)).frame(height: 1).padding(.horizontal, 24).transition(.opacity)
      }
    }
    .onAppear { isFocused = true }
  }
}

extension View {
  /// For a screen without a field: it has the keyboard focus itself, or its keys would go nowhere.
  func takesKeys() -> some View { modifier(KeyTaker()) }
}

private struct KeyTaker: ViewModifier {
  @FocusState private var isFocused: Bool

  func body(content: Content) -> some View {
    content.focusable().focusEffectDisabled().focused($isFocused).onAppear { isFocused = true }
  }
}

private struct QuestionView: View {
  let model: AppModel
  let question: AppModel.Question

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(question.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(.strong)
      Text("Are you sure you want to proceed?")
        .font(.system(size: 13)).foregroundStyle(.quiet).padding(.bottom, 12)
      button("Proceed", text: .onFilled, background: .filled, model.proceed)
      button("Cancel", text: .strong, background: .chip) { model.question = nil }
    }
    .padding(20)
    .frame(width: 320)
    .background(.sheet, in: .rect(cornerRadius: 16))
    .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(.sheetEdge) }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(.black.opacity(0.3))
  }

  private func button(_ title: String, text: Color, background: Color, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(title).font(.system(size: 13, weight: .medium)).foregroundStyle(text)
        .frame(maxWidth: .infinity, minHeight: 32)
        .background(background, in: .rect(cornerRadius: 8))
    }
    .buttonStyle(.plain)
  }
}
