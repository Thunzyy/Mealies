package expo.modules.mealielauncher

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues

class LauncherIconModule : Module() {
  private val styles = listOf("default", "white", "black")

  override fun definition() = ModuleDefinition {
    Name("MealieLauncherIcon")

    AsyncFunction("getIcon") {
      val context = checkNotNull(appContext.reactContext)
      styles.firstOrNull { style -> isEnabled(context, style) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setIcon") { style: String ->
      require(style in styles)
      val context = checkNotNull(appContext.reactContext)
      val manager = context.packageManager
      val flags = PackageManager.DONT_KILL_APP
      // On older Android, enable the new alias before disabling the previous one.
      val orderedStyles = listOf(style) + styles.filterNot { it == style }
      val changes = orderedStyles.filter { isEnabled(context, it) != (it == style) }
      if (changes.isNotEmpty()) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          manager.setComponentEnabledSettings(changes.map {
            PackageManager.ComponentEnabledSetting(component(context, it), enabledState(it == style), flags)
          })
        } else {
          changes.forEach { manager.setComponentEnabledSetting(component(context, it), enabledState(it == style), flags) }
        }
      }
    }.runOnQueue(Queues.MAIN)
  }

  private fun component(context: Context, style: String) =
    ComponentName(context.packageName, "${context.packageName}.LauncherIcon_$style")

  private fun isEnabled(context: Context, style: String): Boolean =
    when (context.packageManager.getComponentEnabledSetting(component(context, style))) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> style == "default"
      else -> false
    }

  private fun enabledState(enabled: Boolean) =
    if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
}
