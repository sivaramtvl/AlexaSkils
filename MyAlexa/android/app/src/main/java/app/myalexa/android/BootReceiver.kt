package app.myalexa.android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            val prefs = context.getSharedPreferences(AlarmBridge.PREFS_NAME, Context.MODE_PRIVATE)
            val saved = prefs.getString(AlarmBridge.KEY_ALARMS, "[]") ?: "[]"
            AlarmBridge.scheduleAll(context, saved)
            val savedGeneric = prefs.getString(AlarmBridge.KEY_GENERIC_ALARMS, "[]") ?: "[]"
            AlarmBridge.scheduleAllGeneric(context, savedGeneric)
            AlarmSyncWorker.enqueuePeriodic(context)
        }
    }
}
