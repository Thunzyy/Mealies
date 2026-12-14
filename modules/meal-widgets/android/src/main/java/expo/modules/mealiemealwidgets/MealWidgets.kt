package expo.modules.mealiemealwidgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject

/**
 * Home-screen widgets fed by the app (see src/lib/homeWidgets.ts). The app stores a timeline of
 * ready-to-show, already translated snapshots; each widget shows the latest entry whose time has
 * come and an alarm redraws them at the next one. Nothing here reaches Mealie.
 */
object MealWidgets {
  private const val PREFS = "mealie.home-widgets"
  private const val KEY_TIMELINE = "timeline"
  private const val TICK_REQUEST = 4310
  const val ACTION_TICK = "expo.modules.mealiemealwidgets.TICK"

  fun store(context: Context, timeline: String) {
    // Validate before replacing what the widgets show.
    JSONArray(timeline)
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_TIMELINE, timeline).apply()
  }

  fun refreshAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    var placed = false
    for (kind in Kind.values()) {
      val ids = manager.getAppWidgetIds(ComponentName(context, kind.provider))
      if (ids.isNotEmpty()) {
        placed = true
        render(context, manager, ids, kind)
      }
    }
    // No widget on the home screen: no reason to wake the app at the next meal.
    scheduleNext(context, placed)
  }

  fun render(context: Context, manager: AppWidgetManager, ids: IntArray, kind: Kind) {
    val props = current(context)
    for (id in ids) {
      val views = when (kind) {
        Kind.NEXT -> nextMeal(context, props)
        Kind.TODAY -> today(context, props)
        Kind.CALORIES -> calories(context, props)
      }
      views.setOnClickPendingIntent(R.id.widget_root, openApp(context))
      manager.updateAppWidget(id, views)
    }
  }

  private fun timeline(context: Context): List<Pair<Long, JSONObject>> {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_TIMELINE, null) ?: return emptyList()
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).map { index ->
        val item = array.getJSONObject(index)
        item.getLong("t") to item.getJSONObject("p")
      }.sortedBy { it.first }
    } catch (error: Exception) {
      emptyList()
    }
  }

  /** The latest entry whose time has come; null before the app's first sync. */
  private fun current(context: Context): JSONObject? {
    val entries = timeline(context)
    val now = System.currentTimeMillis()
    return entries.lastOrNull { it.first <= now }?.second ?: entries.firstOrNull()?.second
  }

  private fun scheduleNext(context: Context, placed: Boolean) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val intent = Intent(context, MealWidgetsTickReceiver::class.java).setAction(ACTION_TICK)
    val pending = PendingIntent.getBroadcast(context, TICK_REQUEST, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val now = System.currentTimeMillis()
    val next = if (placed) timeline(context).firstOrNull { it.first > now }?.first else null
    if (next == null) {
      alarms.cancel(pending)
      return
    }
    // Inexact on purpose: a widget a few minutes late is fine and needs no exact-alarm permission.
    alarms.setAndAllowWhileIdle(AlarmManager.RTC, next, pending)
  }

  private fun openApp(context: Context): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
    return PendingIntent.getActivity(context, TICK_REQUEST, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun JSONObject.text(name: String): String? = if (isNull(name)) null else optString(name).takeIf { it.isNotBlank() }

  private fun RemoteViews.show(id: Int, value: String?) {
    if (value == null) {
      setViewVisibility(id, View.GONE)
    } else {
      setTextViewText(id, value)
      setViewVisibility(id, View.VISIBLE)
    }
  }

  private fun nextMeal(context: Context, props: JSONObject?): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_next_meal)
    if (props == null) return views
    views.setTextViewText(R.id.heading, props.optString("nextHeading"))
    val next = props.optJSONObject("next")
    if (next == null) {
      views.setViewVisibility(R.id.label, View.GONE)
      views.setViewVisibility(R.id.`when`, View.GONE)
      views.setTextViewText(R.id.dishes, props.optString("emptyText"))
      views.setViewVisibility(R.id.kcal, View.GONE)
    } else {
      views.show(R.id.label, next.text("label"))
      views.show(R.id.`when`, next.text("when"))
      views.setTextViewText(R.id.dishes, next.optString("dishes"))
      views.show(R.id.kcal, next.text("kcal"))
    }
    return views
  }

  private val rows = listOf(
    intArrayOf(R.id.row0, R.id.row0_marker, R.id.row0_meta, R.id.row0_meta_next, R.id.row0_dishes, R.id.row0_kcal),
    intArrayOf(R.id.row1, R.id.row1_marker, R.id.row1_meta, R.id.row1_meta_next, R.id.row1_dishes, R.id.row1_kcal),
    intArrayOf(R.id.row2, R.id.row2_marker, R.id.row2_meta, R.id.row2_meta_next, R.id.row2_dishes, R.id.row2_kcal),
  )

  private fun today(context: Context, props: JSONObject?): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_today)
    if (props == null) return views
    views.setTextViewText(R.id.heading, props.optString("dayTitle"))
    val meals = props.optJSONArray("shortMeals") ?: JSONArray()
    views.setViewVisibility(R.id.empty, if (meals.length() == 0) View.VISIBLE else View.GONE)
    views.setTextViewText(R.id.empty, props.optString("emptyText"))
    rows.forEachIndexed { index, row ->
      val meal = if (index < meals.length()) meals.optJSONObject(index) else null
      if (meal == null) {
        views.setViewVisibility(row[0], View.GONE)
        return@forEachIndexed
      }
      val isNext = meal.optBoolean("next")
      val time = meal.text("time")
      val meta = if (time == null) meal.optString("label") else "${meal.optString("label")} · $time"
      views.setViewVisibility(row[0], View.VISIBLE)
      // The next meal is marked by its icon and weight as well as its colour.
      views.setImageViewResource(row[1], if (isNext) R.drawable.ic_widget_utensils else R.drawable.ic_widget_dot)
      views.show(row[2], if (isNext) null else meta)
      views.show(row[3], if (isNext) meta else null)
      views.setTextViewText(row[4], meal.optString("dishes"))
      views.show(row[5], meal.text("kcal"))
    }
    views.show(R.id.more, props.text("shortMore"))
    val calories = props.optJSONObject("calories")
    val over = calories?.optBoolean("over") == true
    views.setViewVisibility(R.id.calories_icon, if (calories == null) View.GONE else View.VISIBLE)
    views.setImageViewResource(R.id.calories_icon, if (over) R.drawable.ic_widget_alert else R.drawable.ic_widget_flame)
    views.show(R.id.remaining, if (calories != null && !over) calories.optString("remainingText") else null)
    views.show(R.id.remaining_over, if (over) calories?.optString("remainingText") else null)
    return views
  }

  private fun calories(context: Context, props: JSONObject?): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_calories)
    if (props == null) return views
    views.setTextViewText(R.id.heading, props.optString("caloriesHeading"))
    val calories = props.optJSONObject("calories")
    if (calories == null) {
      val message = if (props.optString("state") == "ready") props.optString("noGoalText") else props.optString("emptyText")
      views.show(R.id.remaining, message)
      views.setViewVisibility(R.id.remaining_over, View.GONE)
      views.setViewVisibility(R.id.progress, View.GONE)
      views.setViewVisibility(R.id.progress_over, View.GONE)
      views.setViewVisibility(R.id.planned, View.GONE)
      views.setViewVisibility(R.id.missing, View.GONE)
      views.setImageViewResource(R.id.icon, R.drawable.ic_widget_flame)
      return views
    }
    val over = calories.optBoolean("over")
    val remaining = calories.optString("remainingText")
    // An excess carries a warning icon and its words as well as the colour.
    views.setImageViewResource(R.id.icon, if (over) R.drawable.ic_widget_alert else R.drawable.ic_widget_flame)
    views.show(R.id.remaining, if (over) null else remaining)
    views.show(R.id.remaining_over, if (over) remaining else null)
    views.setViewVisibility(R.id.progress, if (over) View.GONE else View.VISIBLE)
    views.setViewVisibility(R.id.progress_over, if (over) View.VISIBLE else View.GONE)
    views.setProgressBar(R.id.progress, 1000, (calories.optDouble("progress", 0.0) * 1000).toInt().coerceIn(0, 1000), false)
    views.show(R.id.planned, calories.text("plannedText"))
    views.show(R.id.missing, calories.text("missingText"))
    return views
  }

  enum class Kind(val provider: Class<out AppWidgetProvider>) {
    NEXT(NextMealWidgetProvider::class.java),
    TODAY(TodayWidgetProvider::class.java),
    CALORIES(CaloriesWidgetProvider::class.java),
  }
}

/** A placed, resized or periodically updated widget redraws all of them and re-arms the alarm. */
abstract class MealWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    MealWidgets.refreshAll(context)
  }

  /** The last widget of this kind was removed: drop the alarm if no other widget remains. */
  override fun onDisabled(context: Context) {
    MealWidgets.refreshAll(context)
  }
}

class NextMealWidgetProvider : MealWidgetProvider()
class TodayWidgetProvider : MealWidgetProvider()
class CaloriesWidgetProvider : MealWidgetProvider()

/** The alarm set for the next timeline entry, and clock or time-zone changes. */
class MealWidgetsTickReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    MealWidgets.refreshAll(context)
  }
}
