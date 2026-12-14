package expo.modules.mealiecookactivity

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** Translated content prepared by the app (see src/lib/cookActivity.ts). */
class CookActivityProps : Record {
  @Field val recipeName: String = ""
  @Field val stepLine: String = ""
  @Field val stepShort: String = ""
  @Field val progress: Double = 0.0
  @Field val timer: String = "none"
  @Field val timerEnd: Double? = null
  @Field val timerText: String? = null
  @Field val pausedText: String = ""
  @Field val channelName: String = "Cooking mode"
}

/** One ongoing, silent notification mirroring cooking mode. The countdown is rendered by
 * the system chronometer from the deadline; on Android 16+ it asks to be promoted to a
 * Live Update (status bar chip). Nothing here rings: the alarm is a separate notification. */
private const val STATIC_TIMEOUT_MS = 12L * 60 * 60 * 1000

class CookActivityModule : Module() {
  private val channelId = "cook-activity"
  private val notificationId = 4201

  override fun definition() = ModuleDefinition {
    Name("CookActivity")

    AsyncFunction("show") { props: CookActivityProps ->
      val context = checkNotNull(appContext.reactContext)
      ensureChannel(context, props.channelName)
      val manager = NotificationManagerCompat.from(context)
      if (!manager.areNotificationsEnabled()) return@AsyncFunction false
      manager.notify(notificationId, build(context, props))
      true
    }

    AsyncFunction("dismiss") {
      val context = checkNotNull(appContext.reactContext)
      NotificationManagerCompat.from(context).cancel(notificationId)
    }

    AsyncFunction("isShown") {
      val context = checkNotNull(appContext.reactContext)
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.activeNotifications.any { it.id == notificationId }
    }

    AsyncFunction("canScheduleExactAlarms") {
      val context = checkNotNull(appContext.reactContext)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@AsyncFunction true
      context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
    }

    AsyncFunction("openExactAlarmSettings") {
      val context = checkNotNull(appContext.reactContext)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@AsyncFunction null
      val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      null
    }
  }

  private fun ensureChannel(context: Context, name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java)
    val channel = NotificationChannel(channelId, name, NotificationManager.IMPORTANCE_LOW).apply {
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun smallIcon(context: Context): Int {
    val id = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (id != 0) id else context.applicationInfo.icon
  }

  private fun build(context: Context, props: CookActivityProps): android.app.Notification {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val content = launch?.let {
      PendingIntent.getActivity(context, notificationId, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    // Once the time is up the notification can be swiped away or removed by a tap.
    val finished = props.timer == "finished"
    val builder = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(smallIcon(context))
      .setContentTitle(props.recipeName)
      .setContentText(props.stepLine)
      .setContentIntent(content)
      .setOngoing(!finished)
      .setAutoCancel(finished)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)

    val end = props.timerEnd?.toLong()
    val now = System.currentTimeMillis()
    var chip: String? = props.stepShort.takeIf { it.isNotBlank() }
    if (props.timer == "running" && end != null && end > now) {
      builder.setUsesChronometer(true)
        .setChronometerCountDown(true)
        .setWhen(end)
        .setShowWhen(true)
        // At the deadline the alarm notification takes over: never show negative time.
        .setTimeoutAfter(end - now)
      chip = null
    } else {
      // Before Android 15 a re-post does not clear an earlier timeout: replace it with a far one,
      // or a paused notification would vanish at the old deadline.
      builder.setShowWhen(false)
        .setTimeoutAfter(STATIC_TIMEOUT_MS)
      val text = props.timerText
      if (text != null) {
        val status = if (props.timer == "paused") "${props.pausedText} $text" else text
        builder.setSubText(status)
        chip = text
      } else if (props.stepShort.isNotBlank()) {
        builder.setProgress(1000, (props.progress.coerceIn(0.0, 1.0) * 1000).toInt(), false)
      }
    }

    if (Build.VERSION.SDK_INT >= 36) {
      builder.setRequestPromotedOngoing(true)
      if (chip != null) builder.setShortCriticalText(chip)
    }
    return builder.build()
  }
}
