import Foundation

/// A shell script that runs, and the end of what it prints.
@Observable final class ScriptRun {
  private(set) var output: String
  /// Nil while it runs.
  private(set) var hasSucceeded: Bool?

  /// What fits in the window, many times over.
  nonisolated private static let maxBytes = 20_000
  @ObservationIgnored private let script: String

  init(_ script: String) {
    self.script = script
    output = script + "\n\n"
  }

  /// Returns once the script has ended.
  func run() async {
    let process = Process()
    let pipe = Pipe()
    process.executableURL = URL(filePath: "/bin/zsh")
    process.arguments = ["-l", "-c", script]
    process.standardInput = nil
    process.standardOutput = pipe
    process.standardError = pipe

    var printed = Data((script + "\n\n").utf8)
    // The script waits for the window: it can print faster than that shows it.
    pipe.fileHandleForReading.readabilityHandler = { file in
      let data = file.availableData
      if data.isEmpty { file.readabilityHandler = nil }
      DispatchQueue.main.sync {
        MainActor.assumeIsolated {
          printed = (printed + data).suffix(Self.maxBytes)
          self.output = String(decoding: printed, as: UTF8.self)
        }
      }
    }
    do {
      let status = try await withCheckedThrowingContinuation { (ended: CheckedContinuation<Int32, Error>) in
        process.terminationHandler = { ended.resume(returning: $0.terminationStatus) }
        do { try process.run() } catch { ended.resume(throwing: error) }
      }
      hasSucceeded = status == 0
    } catch {
      output += "Could not run the script: \(error.localizedDescription)\n"
      hasSucceeded = false
    }
  }
}
