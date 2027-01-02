import Foundation

/// A file or folder, or the one at the end of the links there, as it is now: another stamp later means that it
/// changed. Take it before reading the file, so a change in between counts as one.
nonisolated struct FileStamp: Equatable {
  private let device: dev_t
  private let file: ino_t
  private let mode: mode_t
  private let size: off_t
  private let seconds: Int
  private let nanoseconds: Int

  /// Nil if there is nothing.
  init?(_ path: String) {
    var file = stat()
    guard stat(path, &file) == 0 else { return nil }
    (device, self.file, mode, size) = (file.st_dev, file.st_ino, file.st_mode, file.st_size)
    (seconds, nanoseconds) = (file.st_mtimespec.tv_sec, file.st_mtimespec.tv_nsec)
  }
}
