import SwiftUI

struct TranslationView: View {
  let model: AppModel

  var body: some View {
    switch model.translations {
    case .done(let texts): cards(texts)
    case .failed: note("Couldn't get a translation. Press Enter to try again.")
    case .loading, nil: note("Translating...")
    }
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.system(size: 12)).foregroundStyle(.quiet).frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func cards(_ texts: [String]) -> some View {
    VStack(spacing: 8) {
      // Two languages can be the same
      ForEach(Array(zip(texts, model.languages).enumerated()), id: \.offset) { index, card in
        Text(card.0).font(.system(size: 14)).foregroundStyle(.strong)
          .padding(.horizontal, 16)
          .padding(.vertical, 12)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          .overlay(alignment: .bottomTrailing) {
            Text(card.1).font(.system(size: 12)).foregroundStyle(.quiet).padding(.horizontal, 16).padding(.vertical, 12)
          }
          .selection(index == model.selected)
      }
    }
    .padding([.horizontal, .bottom], 8)
  }
}
