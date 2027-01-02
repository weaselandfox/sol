import CoreImage.CIFilterBuiltins
import SwiftUI

/// The small window at the bottom of the screen: what Sol has to say while it is hidden. It holds one thing at
/// a time; a click closes it.
@Observable final class Toast {
  static let shared = Toast()

  enum Content {
    case message(String, System.Variant)
    /// A code to scan, and what is in it.
    case code(CGImage?, String)
    case output(ScriptRun)
  }

  private(set) var content = Content.message("", .success)
  @ObservationIgnored private lazy var panel = Panel(takesKeyboard: false) { ToastView(toast: self) }
  @ObservationIgnored private var closing: Task<Void, Never>?

  /// Without a duration, until 5 seconds after the script has ended.
  func show(_ content: Content, for duration: Duration = .seconds(5)) {
    closing?.cancel()
    self.content = content
    place()
    panel.orderFrontRegardless()
    closing = Task {
      if case .output(let run) = content { await run.run() }
      try? await Task.sleep(for: duration)
      if !Task.isCancelled { close() }
    }
  }

  func show(network: String, password: String) {
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data(WiFi.code(network: network, password: password).utf8)
    let image = filter.outputImage.flatMap { CIContext().createCGImage($0, from: $0.extent) }
    show(.code(image, "SSID: \(network)\nPassword: \(password)"), for: .seconds(30))
  }

  func close() {
    closing?.cancel()
    panel.orderOut(nil)
  }

  private func place() {
    guard let screen = PanelManager.shared.screen?.frame else { return }
    let size = panel.fittingSize
    let origin =
      switch content {
      case .message: NSPoint(x: screen.midX - size.width / 2, y: screen.minY + screen.height * 0.1)
      case .code: NSPoint(x: screen.midX - size.width / 2, y: screen.minY + size.height)
      case .output: NSPoint(x: screen.maxX - size.width - 20, y: screen.minY + 20)
      }
    panel.setFrame(NSRect(origin: origin, size: size), display: true)
    panel.invalidateShadow()
  }
}

private struct ToastView: View {
  let toast: Toast

  var body: some View {
    content
      .glass(cornerRadius: 16)
      .contentShape(.rect)
      .onTapGesture { toast.close() }
      .fixedSize()
      .ignoresSafeArea()
  }

  @ViewBuilder private var content: some View {
    switch toast.content {
    case .message(let text, let variant):
      HStack(spacing: 10) {
        Circle().fill(variant == .success ? .green : .red).frame(width: 8, height: 8)
        Text(text).font(.system(size: 13, weight: .medium)).multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 13)
      .frame(minWidth: 120)
    case .code(let image, let text):
      VStack(spacing: 12) {
        if let image { Image(image, scale: 1, label: Text("QR code")).interpolation(.none).resizable().scaledToFit() }
        Text(text).font(.system(size: 13, weight: .medium)).multilineTextAlignment(.center)
      }
      .padding(20)
      .frame(width: 400, height: 400)
    case .output(let run):
      ScrollView {
        Text(run.output).font(.system(size: 11, design: .monospaced))
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 10)
          .padding(.vertical, 12)
      }
      .defaultScrollAnchor(.bottom)
      .scrollDisabled(true)
      .scrollIndicators(.never)
      .frame(width: 500, height: 200)
      .background {
        if let hasSucceeded = run.hasSucceeded {
          LinearGradient(
            colors: [0.02, 0.15].map { (hasSucceeded ? Color.green : .red).opacity($0) }, startPoint: .top, endPoint: .bottom)
        }
      }
    }
  }
}
