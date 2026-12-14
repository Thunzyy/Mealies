package expo.modules.mealiemealwidgets

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MealWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MealWidgets")

    /** Stores the timeline prepared by the app and redraws every placed widget. */
    AsyncFunction("update") { timeline: String ->
      val context = checkNotNull(appContext.reactContext)
      MealWidgets.store(context, timeline)
      MealWidgets.refreshAll(context)
    }
  }
}
