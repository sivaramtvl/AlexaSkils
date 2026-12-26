package app.myalexa.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

object GenericNotificationHelper {
    const val CHANNEL_ID = "spv_generic_alerts"
    const val NOTIF_ID = 4301
    const val FG_NOTIF_ID = 4302

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Household Reminders",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Bills, deadlines, errands, and custom household reminders"
            lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
            enableVibration(true)
        }
        nm.createNotificationChannel(channel)
    }

    private fun buildSnoozeActionPi(
        context: Context,
        requestCode: Int,
        alarmId: String,
        title: String,
        subtitle: String,
        colorHex: String,
        snoozeMinutes: Int
    ): PendingIntent {
        val intent = Intent(context, GenericAlarmReceiver::class.java).apply {
            action = GenericAlarmReceiver.ACTION_SNOOZE_GENERIC
            putExtra("alarm_id", alarmId)
            putExtra("title", title)
            putExtra("subtitle", subtitle)
            putExtra("colorHex", colorHex)
            putExtra("snoozeMinutes", snoozeMinutes)
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun buildNotification(
        context: Context,
        alarmId: String,
        title: String,
        subtitle: String,
        ongoing: Boolean,
        colorHex: String = "#10B981",
        snoozeMinutes: Int = 60
    ): Notification {
        ensureChannel(context)

        val openAppPi = PendingIntent.getActivity(
            context,
            20001,
            Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val primaryMins = snoozeMinutes.coerceIn(5, 10080)
        val primaryPi = buildSnoozeActionPi(context, 20003, alarmId, title, subtitle, colorHex, primaryMins)
        val dayPi = buildSnoozeActionPi(context, 20004, alarmId, title, subtitle, colorHex, 1440)

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(ongoing)
            .setContentIntent(openAppPi)
            .addAction(android.R.drawable.ic_lock_idle_alarm, "Snooze ${AlarmBridge.formatSnoozeLabel(primaryMins)}", primaryPi)

        if (primaryMins != 1440) {
            builder.addAction(android.R.drawable.ic_menu_recent_history, "Snooze 1 day", dayPi)
        }

        return builder.build()
    }

    fun show(
        context: Context,
        alarmId: String,
        title: String,
        subtitle: String,
        ongoing: Boolean,
        colorHex: String = "#10B981",
        snoozeMinutes: Int = 60
    ) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notif = buildNotification(context, alarmId, title, subtitle, ongoing, colorHex, snoozeMinutes)
        try {
            nm.notify(NOTIF_ID, notif)
        } catch (_: SecurityException) {
        }
    }

    fun cancelAll(context: Context) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_ID)
        nm.cancel(FG_NOTIF_ID)
    }
}
