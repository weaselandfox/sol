import Cocoa
import CoreLocation
import CoreWLAN

/// What macOS allows Sol.
struct Access: Equatable {
  enum Location: String { case authorized, denied, restricted, notDetermined }

  var isAccessibilityTrusted = Self.isAccessibilityTrusted
  /// Only asked when the Access page shows.
  var location = Location.notDetermined
  var hasFullDiskAccess = Self.hasFullDiskAccess

  static var isAccessibilityTrusted: Bool {
    E2E.fixturePermission("accessibility").map { $0 == "authorized" } ?? AXIsProcessTrusted()
  }

  /// macOS lets only apps with Full Disk Access open Safari's bookmarks.
  static var hasFullDiskAccess: Bool {
    let file = try? FileHandle(forReadingFrom: E2E.homeDirectory.appending(path: "Library/Safari/Bookmarks.plist"))
    try? file?.close()
    return file != nil
  }

  /// Opens the list with this access in System Settings.
  static func openSettings(_ list: String) {
    System.open(url: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(list)")
  }

  /// Asking puts Sol in the list of System Settings. macOS can leave its prompt out (it skips one it showed
  /// recently), so the list opens as well.
  static func requestAccessibility() async {
    if !isAccessibilityTrusted { await clearAccessibilityEntry() }
    if !E2E.intercept("requestAccessibilityAccess") {
      _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
    }
    if !isAccessibilityTrusted { openSettings("Accessibility") }
  }

  /// An entry made for a build with another signature looks switched on in System Settings but never
  /// applies, and it keeps macOS from asking again.
  private static func clearAccessibilityEntry() async {
    guard let id = Bundle.main.bundleIdentifier else { return }
    if E2E.intercept("clearAccessibilityEntry", ["bundleId": id]) { return }
    let tccutil = Process()
    tccutil.executableURL = URL(filePath: "/usr/bin/tccutil")
    tccutil.arguments = ["reset", "Accessibility", id]
    await withCheckedContinuation { done in
      tccutil.terminationHandler = { _ in done.resume() }
      do { try tccutil.run() } catch { done.resume() }
    }
  }
}

/// Asks for the location: macOS gives the name of the Wi-Fi network only to apps that may know it.
final class LocationAccess: NSObject, CLLocationManagerDelegate {
  static let shared = LocationAccess()

  // Kept: letting go of it closes the prompt.
  private lazy var manager = CLLocationManager()
  private var waiting: [CheckedContinuation<Void, Never>] = []

  var status: Access.Location {
    if let status = E2E.fixturePermission("location") { return Access.Location(rawValue: status) ?? .notDetermined }
    return switch manager.authorizationStatus {
    case .notDetermined: .notDetermined
    case .restricted: .restricted
    case .denied: .denied
    default: .authorized
    }
  }

  /// Returns once the user has answered.
  func request() async {
    if E2E.intercept("requestLocationAccess") { return }
    guard status == .notDetermined else { return }
    manager.delegate = self
    await withCheckedContinuation {
      waiting.append($0)
      manager.requestAlwaysAuthorization()
    }
  }

  func locationManagerDidChangeAuthorization(_: CLLocationManager) {
    guard status != .notDetermined else { return }
    for answered in waiting { answered.resume() }
    waiting = []
  }
}

/// The Wi-Fi network the Mac is on.
enum WiFi {
  struct Failure: Error { let message: String }

  /// Nil if macOS has no password for it.
  static func password() async throws(Failure) -> (network: String, password: String)? {
    if E2E.intercept("getWifiPassword") { throw Failure(message: "Wi-Fi is not available in the E2E build") }
    let list = "System Settings > Privacy & Security > Location Services"
    guard await areLocationServicesOn() else {
      throw Failure(message: "Location Services are turned off. Enable them in \(list)")
    }
    switch LocationAccess.shared.status {
    case .authorized: break
    case .notDetermined:
      Task { await LocationAccess.shared.request() }
      throw Failure(message: "Allow location access for Sol in the prompt, then try again")
    case .denied, .restricted: throw Failure(message: "Sol doesn't have location access. Enable it in \(list)")
    }
    return try await read()
  }

  @concurrent private static func areLocationServicesOn() async -> Bool { CLLocationManager.locationServicesEnabled() }

  /// Waits until the user has answered the Keychain's question.
  @concurrent private static func read() async throws(Failure) -> (network: String, password: String)? {
    guard let interface = CWWiFiClient.shared().interface(), interface.powerOn() else {
      throw Failure(message: "Wi-Fi is turned off")
    }
    guard let name = interface.ssid() else { throw Failure(message: "Not connected to a Wi-Fi network") }
    var password: NSString?
    let status = CWKeychainFindWiFiPassword(.system, Data(name.utf8), &password)
    guard status == errSecSuccess else { throw Failure(message: "OS error code: \(status)") }
    return password.map { (name, $0 as String) }
  }

  /// What a phone's camera reads to join the network.
  static func code(network: String, password: String) -> String {
    // These characters have a meaning in the format, also with an accent on them.
    func escaped(_ text: String) -> String {
      text.unicodeScalars.map { #"\;,:""#.unicodeScalars.contains($0) ? "\\\($0)" : String($0) }.joined()
    }
    return "WIFI:T:WPA;S:\(escaped(network));P:\(escaped(password));;"
  }
}
