import SolCore
import SwiftUI

/// Makes a quick link, or changes one.
struct QuickLinkFormView: View {
  let model: AppModel
  @State private var isChoosingIcon = false

  var body: some View {
    if let shown = model.form {
      // `Binding($model.form)` crashes when the form goes while its fields are still there.
      let form = Binding { model.form ?? shown } set: { if model.form != nil { model.form = $0 } }
      let isNew = shown.original == nil
      VStack(spacing: 0) {
        HStack(spacing: 8) {
          BackButton(action: model.leave)
          Text(isNew ? "New quick link" : "Edit quick link").font(.system(size: 14, weight: .semibold)).foregroundStyle(.strong)
          Spacer()
        }
        .padding(.horizontal, 14)
        .frame(height: Metrics.field)
        Group {
          if isChoosingIcon {
            IconPicker(form: form) { isChoosingIcon = false }
          } else {
            Fields(form: form, isShown: model.isShown) { isChoosingIcon = true }
          }
        }
        .padding(.horizontal, 24)
        .frame(maxHeight: .infinity, alignment: .top)
        PrimaryButton(title: isNew ? "Create" : "Update", action: model.saveForm)
          .frame(maxWidth: .infinity, alignment: .trailing)
          .padding(.horizontal, 24)
          .padding(.bottom, 20)
      }
    }
  }
}

private struct Fields: View {
  @Binding var form: QuickLinkForm
  let isShown: Bool
  let chooseIcon: () -> Void
  private enum Field { case name, link }
  @FocusState private var focused: Field?

  var body: some View {
    Card {
      Row("Icon") {
        Button(action: chooseIcon) {
          Image(sol: form.icon).renderingMode(.template).resizable().scaledToFit().frame(width: 16, height: 16)
            .foregroundStyle(Color(hex: form.color))
            .frame(width: 30, height: 30)
            .field()
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Choose an icon")
      }
      Row("Name") {
        InputField(prompt: "My Quick Link", text: $form.name, id: "quick-link-name")
          .focused($focused, equals: .name)
          .takesKeyboard(when: isShown && !form.isInLink)
          .frame(width: 440)
      }
      Row("Link") {
        InputField(prompt: "https://google.com", text: $form.text, id: "quick-link-link")
          .focused($focused, equals: .link)
          .takesKeyboard(when: isShown && form.isInLink)
          .frame(width: 440)
      }
    }
    .onChange(of: focused) { if let focused { form.isInLink = focused == .link } }
  }
}

private struct IconPicker: View {
  @Binding var form: QuickLinkForm
  let done: () -> Void

  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 0) {
        ForEach(QuickLink.colors, id: \.self) { color in
          Button { form.color = color } label: {
            Circle().fill(Color(hex: color)).frame(width: 16, height: 16).padding(8)
              .background(color == form.color ? .chip : .clear, in: .rect(cornerRadius: 8))
          }
          .accessibilityLabel(color)
        }
        Spacer()
      }
      ScrollView {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 40), spacing: 0)], spacing: 0) {
          ForEach(SolImages.forQuickLinks, id: \.self) { icon in
            Button {
              form.icon = icon
              done()
            } label: {
              Image(sol: icon).renderingMode(.template).resizable().scaledToFit().frame(width: 24, height: 24)
                .foregroundStyle(Color(hex: form.color)).padding(8).contentShape(.rect)
            }
            .accessibilityLabel(icon)
          }
        }
      }
      .scrollIndicators(.never)
    }
    .buttonStyle(.plain)
  }
}
