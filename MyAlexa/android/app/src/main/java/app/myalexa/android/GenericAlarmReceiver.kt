package app.myalexa.android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager

class GenericAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "spv:generic_alarm_handoff")
        try { wl.acquire(10_000L) } catch (_: Exception) {}

        val alarmId = intent.getStringExtra("alarm_id") ?: "gen_alarm"
        val title = intent.getStringExtra("title") ?: "Household Reminder"
        val subtitle = intent.getStringExtra("subtitle") ?: ""
        val colorHex = intent.getStringExtra("colorHex") ?: "#10B981"
        val snoozeMinutes = intent.getIntExtra("snoozeMinutes", 60)

        if (intent.action == ACTION_SNOOZE_GENERIC) {
            AlarmBridge.scheduleGenericSnooze(context, alarmId, title, subtitle, colorHex, snoozeMinutes)
            GenericBannerService.hide(context)
            GenericNotificationHelper.cancelAll(context)
            return
        }

        val delivery = (intent.getStringExtra("delivery") ?: "NOTIF").uppercase()
        val useNotif = if (intent.hasExtra("useNotif")) intent.getBooleanExtra("useNotif", true) else true
        val useBanner = if (intent.hasExtra("useBanner")) intent.getBooleanExtra("useBanner", false) else (delivery == "BANNER" || delivery == "FULL_ALARM")
        val useAlarm = if (intent.hasExtra("useAlarm")) intent.getBooleanExtra("useAlarm", false) else (delivery == "FULL_ALARM" || delivery == "SNOOZE")

        val isSnooze = delivery == "SNOOZE"
        if (useNotif || isSnooze) {
            GenericNotificationHelper.show(
                context,
                alarmId,
                title,
                if (subtitle.isNotBlank()) subtitle else "Reminder due now",
                useBanner || useAlarm || isSnooze,
                colorHex,
                snoozeMinutes
            )
        }

        if (useBanner) {
            GenericBannerService.show(context, alarmId, title, subtitle, colorHex, snoozeMinutes)
        }

        if (useAlarm || isSnooze) {
            val ringIntent = Intent(context, GenericAlarmRingActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                putExtra("alarm_id", alarmId)
                putExtra("title", title)
                putExtra("subtitle", subtitle)
                putExtra("colorHex", colorHex)
                putExtra("snoozeMinutes", snoozeMinutes)
            }
            context.startActivity(ringIntent)
        }
    }

    companion object {
        const val ACTION_SNOOZE_GENERIC = "app.myalexa.android.SNOOZE_GENERIC"
    }
}
