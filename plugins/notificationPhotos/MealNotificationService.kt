package mealie.notifications

import android.app.Notification.Builder
import android.content.Context
import android.graphics.BitmapFactory
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.model.NotificationBehaviorRecord
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate
import java.io.File

// Expo handles remote richContent. Its scheduled Android notifications only use the manifest icon.
class MealNotificationService : NotificationsService() {
  override fun getPresentationDelegate(context: Context) = object : ExpoPresentationDelegate(context) {
    override suspend fun createNotification(
      notification: Notification, notificationBehavior: NotificationBehaviorRecord?
    ): android.app.Notification {
      val original = super.createNotification(notification, notificationBehavior)
      val request = notification.notificationRequest
      if (!request.identifier.startsWith("mealie.reminder.meal.")) return original
      val photo = request.content.body?.optString("mealPhoto") ?: return original
      if (!Regex("[0-9a-f]{64}\\.jpg").matches(photo)) return original
      val file = File(context.cacheDir, "meal-reminders/$photo")
      if (file.length() !in 1L..48000L) return original
      return runCatching {
        val bitmap = BitmapFactory.decodeFile(file.path) ?: return original
        Builder.recoverBuilder(context, original).setLargeIcon(bitmap).build()
      }.getOrDefault(original)
    }
  }
}
