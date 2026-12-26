package app.myalexa.android

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

object BookingNotificationHelper {
    const val CHANNEL_ID = "spv_train_alerts"
    private const val NOTIF_ID = 4201
    const val FG_NOTIF_ID = 4202

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "IRCTC Train Booking Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Pinned countdown and urgent booking-window alerts"
            lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
            enableVibration(true)
        }
        nm.createNotificationChannel(channel)
    }

    fun buildNotification(context: Context, title: String, message: String, stage: String): android.app.Notification {
        ensureChannel(context)

        val openAppPi = PendingIntent.getActivity(
            context,
            10,
            Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val irctcIntent = context.packageManager.getLaunchIntentForPackage("cris.org.in.prs.ima")
            ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://www.irctc.co.in/nget/train-search"))
        val irctcPi = PendingIntent.getActivity(
            context,
            11,
            irctcIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(message)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(stage == "minus_30m" || stage == "minus_5m")
            .setContentIntent(openAppPi)
            .addAction(android.R.drawable.ic_menu_directions, "Open IRCTC", irctcPi)
            .build()
    }

    fun show(context: Context, title: String, message: String, stage: String) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notif = buildNotification(context, title, message, stage)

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
