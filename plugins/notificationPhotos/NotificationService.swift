import Foundation
import UserNotifications

final class NotificationService: UNNotificationServiceExtension, URLSessionTaskDelegate {
  private let lock = NSLock()
  private var handler: ((UNNotificationContent) -> Void)?
  private var original: UNNotificationContent?
  private var session: URLSession?

  override func didReceive(_ request: UNNotificationRequest,
                           withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
    handler = contentHandler
    original = request.content
    let info = request.content.userInfo
    let body = info["body"] as? [String: Any]
    let rich = (body?["_richContent"] ?? info["_richContent"]) as? [String: Any]
    guard let raw = rich?["image"] as? String, let url = URL(string: raw),
          url.scheme == "https", url.host != nil, url.user == nil, url.password == nil,
          url.path.range(of: #"/api/mobile-push/v1/photos/[0-9a-f-]{36}\.jpg$"#, options: .regularExpression) != nil,
          let copy = request.content.mutableCopy() as? UNMutableNotificationContent else {
      finish()
      return
    }
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForResource = 8
    config.httpShouldSetCookies = false
    let client = URLSession(configuration: config, delegate: self, delegateQueue: nil)
    session = client
    client.downloadTask(with: url) { [weak self] file, response, error in
      guard let self else { return }
      guard error == nil, let file, let http = response as? HTTPURLResponse,
            http.statusCode == 200, http.mimeType == "image/jpeg",
            let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
            size > 0, size <= 48000 else { self.finish(); return }
      let dest = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".jpg")
      do {
        try FileManager.default.moveItem(at: file, to: dest)
        copy.attachments = [try UNNotificationAttachment(identifier: "photo", url: dest)]
        self.finish(copy)
      } catch {
        try? FileManager.default.removeItem(at: dest)
        self.finish()
      }
    }.resume()
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }

  override func serviceExtensionTimeWillExpire() { finish() }

  private func finish(_ content: UNNotificationContent? = nil) {
    lock.lock()
    let send = handler
    handler = nil
    lock.unlock()
    guard let send, let value = content ?? original else { return }
    session?.invalidateAndCancel()
    send(value)
  }
}
