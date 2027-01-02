import SwiftUI

struct EmojiPicker: View {
  let model: AppModel

  var body: some View {
    if model.emoji.isEmpty {
      Text("No emoji found").font(.system(size: 13)).foregroundStyle(.quiet)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      grid
    }
  }

  private var grid: some View {
    ScrollViewReader { scroll in
      ScrollView {
        LazyVGrid(columns: Array(repeating: GridItem(.fixed(96), spacing: 0), count: AppModel.columns), spacing: 0) {
          ForEach(Array(model.emoji.enumerated()), id: \.offset) { index, choice in
            // A line under the favourites; the cells' borders make it.
            let isFavourite = model.hasFavouriteEmoji && index < AppModel.columns
            Text(choice.text).font(.system(size: 42))
              .frame(width: 96, height: 96)
              .selection(index == model.selected)
              .contentShape(.rect)
              .onTapGesture { model.click(index) }
              .padding(.bottom, isFavourite ? 12 : 0)
              .overlay(alignment: .bottom) { if isFavourite { Rectangle().fill(.line).frame(height: 1) } }
              .padding(.bottom, isFavourite ? 8 : 0)
          }
        }
        .padding(.top, 8)
      }
      .scrollIndicators(.never)
      .onChange(of: model.selected) { scroll.scrollTo(model.selected) }
    }
  }
}
