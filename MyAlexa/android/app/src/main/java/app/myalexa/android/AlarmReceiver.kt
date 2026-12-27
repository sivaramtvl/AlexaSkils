package app.myalexa.android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "spv:train_alarm_handoff")
        try { wl.acquire(10_000L) } catch (_: Exception) {}

        val alarmId = intent.getStringExtra("alarm_id") ?: ""
        val title = intent.getStringExtra("title") ?: "IRCTC Train Booking"
        val trainNo = intent.getStringExtra("train_no") ?: ""
        val stage = intent.getStringExtra("stage") ?: ""
        val message = intent.getStringExtra("message") ?: "Train booking opens soon!"

        BookingNotificationHelper.show(
            context,
            if (trainNo.isNotBlank()) "$title · #$trainNo" else title,
            message,
            stage
        )

        if (stage == "minus_30m" || stage == "minus_5m") {
            FloatingBannerService.show(context, title, stage)
        }

        if (stage == "minus_5m" || stage == "minus_30m" || stage == "snooze") {
            val ringIntent = Intent(context, AlarmRingActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                putExtra("alarm_id", alarmId)
                putExtra("title", title)
                putExtra("train_no", trainNo)
                putExtra("stage", stage)
                putExtra("message", message)
            }
            context.startActivity(ringIntent)
        }
    }
}
