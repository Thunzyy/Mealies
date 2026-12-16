import Foundation
import Intents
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
    let sender = (body?["sender"] ?? info["sender"]) as? [String: String]
    let subject = photoURL(rich?["image"] as? String)
    let avatar = photoURL(sender?["avatar"])
    guard subject != nil || avatar != nil,
          let copy = request.content.mutableCopy() as? UNMutableNotificationContent else {
      finish()
      return
    }

    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForResource = 8
    config.httpShouldSetCookies = false
    let client = URLSession(configuration: config, delegate: self, delegateQueue: nil)
    session = client
    let downloads = DispatchGroup()
    if let url = subject {
      downloads.enter()
      download(url, using: client) { data in
        defer { downloads.leave() }
        guard let data else { return }
        let dest = FileManager.default.temporaryDirectory
          .appendingPathComponent(UUID().uuidString).appendingPathExtension(url.pathExtension)
        do {
          try data.write(to: dest, options: .atomic)
          copy.attachments = [try UNNotificationAttachment(identifier: "subject", url: dest)]
        } catch { try? FileManager.default.removeItem(at: dest) }
      }
    }
    // URLSession delivers both callbacks on the same serial delegate queue.
    if let avatar, let sender, let name = sender["name"], !name.isEmpty,
       let key = sender["key"], key.range(of: #"^[0-9a-f]{64}$"#, options: .regularExpression) != nil {
      downloads.enter()
      download(avatar, using: client) { [weak self] data in
        downloads.leave()
        downloads.notify(queue: .main) {
          guard let data else { self?.finish(copy); return }
          self?.present(copy, sender: name, key: key, avatar: data)
        }
      }
    } else {
      downloads.notify(queue: .main) { [weak self] in self?.finish(copy) }
    }
  }

  private func photoURL(_ raw: String?) -> URL? {
    guard let raw, let url = URL(string: raw), url.scheme == "https",
          url.host != nil, url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
          url.path.range(of: #"/api/mobile-push/v1/photos/[0-9a-f-]{36}\.(jpg|png)$"#,
                         options: .regularExpression) != nil else { return nil }
    return url
  }

  private func download(_ url: URL, using client: URLSession, completion: @escaping (Data?) -> Void) {
    client.downloadTask(with: url) { file, response, error in
      guard error == nil, let file, let http = response as? HTTPURLResponse,
            http.statusCode == 200, http.mimeType == (url.pathExtension == "png" ? "image/png" : "image/jpeg"),
            let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
            size > 0, size <= 48000 else { completion(nil); return }
      completion(try? Data(contentsOf: file))
    }.resume()
  }

  private func present(_ content: UNMutableNotificationContent, sender: String, key: String, avatar: Data) {
    let person = INPerson(personHandle: INPersonHandle(value: key, type: .unknown), nameComponents: nil,
                          displayName: sender, image: INImage(imageData: avatar),
                          contactIdentifier: nil, customIdentifier: key)
    let intent = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText,
                                     content: content.body, speakableGroupName: nil,
                                     conversationIdentifier: content.threadIdentifier + "." + key,
                                     serviceName: nil, sender: person, attachments: nil)
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .incoming
    interaction.donate { [weak self] error in
      guard error == nil, let updated = try? content.updating(from: intent),
            let display = updated.mutableCopy() as? UNMutableNotificationContent else {
        self?.finish(content)
        return
      }
      // Intents supplies the sender treatment. Keep the localized activity and subject.
      display.title = content.title
      display.subtitle = content.subtitle
      display.body = content.body
      display.attachments = content.attachments
      self?.finish(display)
    }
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
