import SwiftUI

struct BackButton: View {
  let action: () -> Void
  @State private var isHovered = false

  var body: some View {
    Button(action: action) {
      Image(systemName: "chevron.left").font(.system(size: 15, weight: .medium)).foregroundStyle(.strong)
        .frame(width: 30, height: 30)
        .background(isHovered ? .chip : .clear, in: .rect(cornerRadius: 8))
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .onHover { isHovered = $0 }
    .accessibilityLabel("Back")
  }
}

struct PrimaryButton: View {
  let title: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title).font(.system(size: 13, weight: .medium)).foregroundStyle(.onFilled)
        .padding(.horizontal, 16)
        .frame(height: 32)
        .background(.filled, in: .rect(cornerRadius: 8))
    }
    .buttonStyle(.dimming)
  }
}

/// A small button in a card.
struct SmallButton: View {
  let title: String
  let action: () -> Void

  init(_ title: String, action: @escaping () -> Void) { (self.title, self.action) = (title, action) }

  var body: some View {
    Button(action: action) { Text(title).font(.system(size: 12.5)).foregroundStyle(.strong).control() }.buttonStyle(.dimming)
  }
}

struct DimmingButtonStyle: ButtonStyle {
  @State private var isHovered = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .opacity(configuration.isPressed ? 0.6 : isHovered ? 0.8 : 1)
      .contentShape(.rect)
      .onHover { isHovered = $0 }
  }
}

extension ButtonStyle where Self == DimmingButtonStyle {
  static var dimming: DimmingButtonStyle { DimmingButtonStyle() }
}

struct InputField: View {
  let prompt: String
  @Binding var text: String
  let id: String
  @FocusState private var isFocused: Bool

  var body: some View {
    TextField(prompt, text: $text, prompt: Text(prompt).foregroundStyle(.quiet.opacity(0.7)))
      .textFieldStyle(.plain)
      .font(.system(size: 13))
      .foregroundStyle(.strong)
      .accessibilityIdentifier(id)
      .focused($isFocused)
      .padding(.horizontal, 10)
      .frame(height: 30)
      .field(isFocused: isFocused)
  }
}

/// On or off. Not SwiftUI's own look: that one is in the accent colour, which Sol doesn't use.
struct SolToggleStyle: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    let isOn = configuration.isOn
    Button { configuration.isOn.toggle() } label: {
      Circle().fill(isOn ? .onFilled : .white).frame(width: 16, height: 16).padding(2)
        .frame(width: 34, alignment: isOn ? .trailing : .leading)
        .background(isOn ? .filled : Color.adaptive(light: 0x000000, 0.16, dark: 0xFFFFFF, 0.19), in: .capsule)
        .contentShape(.capsule)
        .animation(.easeOut(duration: 0.15), value: isOn)
    }
    .buttonStyle(.plain)
  }
}

/// A button that shows what is chosen; its menu hangs under it. Not macOS' own menu: that one is a window of
/// another look, and can't be filtered.
struct Dropdown<Value: Hashable>: View {
  let options: [(value: Value, label: String)]
  @Binding var selection: Value
  @State private var isOpen = false

  var body: some View {
    Button { isOpen.toggle() } label: {
      HStack(spacing: 8) {
        Text(options.first { $0.value == selection }?.label ?? "").font(.system(size: 12.5))
        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).accessibilityHidden(true)
      }
      .foregroundStyle(.strong)
      .control()
    }
    .buttonStyle(.dimming)
    .overlay(alignment: .topTrailing) {
      if isOpen {
        DropdownMenu(options: options, selection: selection) {
          selection = $0
          isOpen = false
        }
        .offset(y: 32)
      }
    }
  }
}

private struct DropdownMenu<Value: Hashable>: View {
  let options: [(value: Value, label: String)]
  let selection: Value
  let choose: (Value) -> Void
  @State private var filter = ""
  @State private var hovered: Value?
  @FocusState private var isFocused: Bool
  /// One that shows all its options at once needs no filter.
  private var hasFilter: Bool { options.count >= 7 }

  private var shown: [(value: Value, label: String)] {
    let text = filter.trimmingCharacters(in: .whitespaces)
    return text.isEmpty ? options : options.filter { $0.label.localizedCaseInsensitiveContains(text) }
  }

  var body: some View {
    VStack(spacing: 0) {
      if hasFilter {
        TextField("Search...", text: $filter).textFieldStyle(.plain).font(.system(size: 13)).foregroundStyle(.strong)
          .focused($isFocused)
          .padding(.horizontal, 14)
          .frame(height: 36)
          .overlay(alignment: .bottom) { Rectangle().fill(.line).frame(height: 0.5) }
          .onAppear { isFocused = true }
      }
      ScrollView {
        LazyVStack(spacing: 0) { ForEach(shown, id: \.value) { option($0.value, $0.label) } }.padding(4)
      }
      .scrollIndicators(.never)
      .frame(height: min(Double(shown.count) * 30 + 8, 190))
    }
    .frame(width: 200)
    .background(.sheet, in: .rect(cornerRadius: 12))
    .clipShape(.rect(cornerRadius: 12))
    .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(.sheetEdge) }
  }

  private func option(_ value: Value, _ label: String) -> some View {
    Button { choose(value) } label: {
      HStack(spacing: 8) {
        Text(label).font(.system(size: 13)).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        if value == selection {
          Image(systemName: "checkmark").font(.system(size: 11, weight: .semibold)).accessibilityHidden(true)
        }
      }
      .foregroundStyle(.strong)
      .padding(.horizontal, 10)
      .frame(height: 30)
      .background(hovered == value ? .chip : .clear, in: .rect(cornerRadius: 8))
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .onHover { hovered = $0 ? value : nil }
    .accessibilityIdentifier(value == selection ? "dropdown-chosen" : "")
  }
}

extension View {
  /// As high as every control in a card.
  func control() -> some View {
    padding(.horizontal, 10).frame(height: 28).background(.control, in: .rect(cornerRadius: 8))
  }

  /// What can be typed in or opened.
  func field(isFocused: Bool = false) -> some View {
    background(.control, in: .rect(cornerRadius: 8)).overlay {
      RoundedRectangle(cornerRadius: 8).strokeBorder(
        isFocused
          ? Color.adaptive(light: 0x000000, 0.44, dark: 0xFFFFFF, 0.5)
          : Color.adaptive(light: 0x000000, 0.07, dark: 0xFFFFFF, 0.08))
    }
  }
}
