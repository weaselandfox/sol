#if SOL_E2E
  import Foundation

  // Fork: per-test coverage for the e2e suite's change-based selection (spec 0 § D,
  // e2e/PROTOCOL.md → Coverage). The JS side reports the files istanbul saw run
  // (src/testing/coverage.ts); this side writes the LLVM raw profile of the app's own Swift
  // and Objective-C code, which the caller turns into files with llvm-cov. The E2E app
  // exits with `_exit` (E2EProcess.exit), so the profile runtime's at-exit dump never runs:
  // profiles are written here, when the driver asks. (At launch the runtime creates an empty
  // `default.profraw` in the working directory; the driver starts the app in its config root.)
  enum E2ECoverage {
    /// The build has LLVM coverage (the E2E configuration's `CLANG_COVERAGE_MAPPING`).
    #if SOL_E2E_COVERAGE
      static let native = true
    #else
      static let native = false
    #endif

    /// Writes the counters to `path` (when given) and then, with `reset`, zeroes them.
    /// Returns the path written, or nil without native coverage or a path.
    static func writeProfile(to path: String?, reset: Bool) throws -> String? {
      #if SOL_E2E_COVERAGE
        var written: String?
        if let path {
          try FileManager.default.createDirectory(
            at: URL(fileURLWithPath: path).deletingLastPathComponent(),
            withIntermediateDirectories: true)
          path.withCString { llvmProfileSetFilename($0) }
          guard llvmProfileWriteFile() == 0 else {
            throw E2EBridge.BridgeError(description: "coverage: could not write \(path)")
          }
          written = path
        }
        if reset { llvmProfileResetCounters() }
        return written
      #else
        return nil
      #endif
    }
  }

  extension E2EBridge {
    /// `coverage`: the JS files run since the last reset, and the native profile.
    func coverage(_ request: [String: Any], _ done: @escaping (Result<Any, Error>) -> Void) {
      let reset = request["reset"] as? Bool ?? false
      let profile = request["profile"] as? String
      if let profile, !profile.hasPrefix("/") {
        return done(.failure(BridgeError(description: "coverage: profile must be an absolute path")))
      }
      askJS("coverage", ["reset": reset]) { result in
        switch result {
        case .failure(let error):
          done(.failure(error))
        case .success(let value):
          let js = value as? [String: Any] ?? [:]
          do {
            let written = try E2ECoverage.writeProfile(to: profile, reset: reset)
            done(
              .success([
                "files": js["files"] ?? [],
                "profile": written.map { $0 as Any } ?? NSNull(),
                "instrumented": [
                  "js": js["instrumented"] as? Bool ?? false, "native": E2ECoverage.native,
                ],
              ]))
          } catch {
            done(.failure(error))
          }
        }
      }
    }
  }
#endif

#if SOL_E2E_COVERAGE
  // The LLVM profile runtime, linked in by `-fprofile-instr-generate`.
  @_silgen_name("__llvm_profile_set_filename")
  private func llvmProfileSetFilename(_ name: UnsafePointer<CChar>)
  @_silgen_name("__llvm_profile_write_file")
  private func llvmProfileWriteFile() -> Int32
  @_silgen_name("__llvm_profile_reset_counters")
  private func llvmProfileResetCounters()
#endif
