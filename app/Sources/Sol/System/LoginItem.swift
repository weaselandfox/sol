import ServiceManagement

/// Whether macOS opens Sol at login. Off the main actor: macOS can take its time to answer.
enum LoginItem {
  nonisolated enum Status: String {
    case enabled, requiresApproval, notRegistered, notFound

    /// Sol asked for it; the user may still have to allow it.
    var isRegistered: Bool { self == .enabled || self == .requiresApproval }
  }

  @concurrent static func status() async -> Status {
    if E2E.isOn { return await E2E.fixtureLoginItem() }
    return switch SMAppService.mainApp.status {
    case .enabled: .enabled
    case .requiresApproval: .requiresApproval
    case .notRegistered: .notRegistered
    default: .notFound
    }
  }

  /// Returns the status after it, and macOS' reason if it refused.
  @concurrent static func set(_ isOn: Bool) async -> (status: Status, error: String?) {
    if await E2E.intercept("setLaunchAtLogin", ["enabled": isOn]) {
      await MainActor.run { E2E.opensAtLogin = isOn }
      return (await status(), nil)
    }
    let (service, now) = (SMAppService.mainApp, await status())
    do {
      if isOn {
        if now != .enabled { try service.register() }
      } else if now.isRegistered {
        // Also while it waits for the user's approval: given later, that would switch it on.
        try await service.unregister()
      }
      return (await status(), nil)
    } catch {
      return (await status(), error.localizedDescription)
    }
  }
}
