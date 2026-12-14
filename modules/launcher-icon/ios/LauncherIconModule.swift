import ExpoModulesCore
import UIKit

public final class LauncherIconModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MealieLauncherIcon")

    AsyncFunction("getIcon") { () -> String? in
      let app = UIApplication.shared
      guard app.supportsAlternateIcons else { return nil }
      switch app.alternateIconName {
      case "AppIcon-white": return "white"
      case "AppIcon-black": return "black"
      default: return "default"
      }
    }.runOnQueue(.main)

    AsyncFunction("setIcon") { (style: String, promise: Promise) in
      let app = UIApplication.shared
      guard app.supportsAlternateIcons, ["default", "white", "black"].contains(style) else {
        promise.reject("ERR_LAUNCHER_ICON", "Unsupported launcher icon")
        return
      }
      let name = style == "default" ? nil : "AppIcon-\(style)"
      guard app.alternateIconName != name else {
        promise.resolve()
        return
      }
      app.setAlternateIconName(name) { error in
        if let error {
          promise.reject("ERR_LAUNCHER_ICON", error.localizedDescription)
        } else {
          promise.resolve()
        }
      }
    }.runOnQueue(.main)
  }
}
