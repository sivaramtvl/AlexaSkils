package app.myalexa.android

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.AlarmClock
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

class AlarmBridge(private val context: Context) {

    @JavascriptInterface
    fun syncAlarms(alarmsJson: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val oldRaw = prefs.getString(KEY_ALARMS, "[]") ?: "[]"
        cancelStored(oldRaw)
        cancelSnooze(context)

        prefs.edit().putString(KEY_ALARMS, alarmsJson).apply()
        scheduleAll(context, alarmsJson)
    }

    @JavascriptInterface
    fun canScheduleExactAlarms(): Boolean {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) am.canScheduleExactAlarms() else true
    }

    @JavascriptInterface
    fun getPermissionStatus(): String {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val batteryOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } else true
        val exactOk = canScheduleExactAlarms()
        val notifOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else true
        val overlayOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(context)
        } else true
        return JSONObject().apply {
            put("exactAlarm", exactOk)
            put("batteryUnrestricted", batteryOk)
            put("notifications", notifOk)
            put("overlay", overlayOk)
        }.toString()
    }

    @JavascriptInterface
    fun requestOverlay() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        try {
            val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {}
    }

    @JavascriptInterface
    fun clearActiveAlerts() {
        cancelSnooze(context)
        FloatingBannerService.hide(context)
        BookingNotificationHelper.cancelAll(context)
    }

    @JavascriptInterface
    fun syncGenericAlarms(alarmsJson: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val oldRaw = prefs.getString(KEY_GENERIC_ALARMS, "[]") ?: "[]"
        cancelStoredGeneric(oldRaw)
        cancelGenericSnooze(context)

        prefs.edit().putString(KEY_GENERIC_ALARMS, alarmsJson).apply()
        scheduleAllGeneric(context, alarmsJson)
    }

    @JavascriptInterface
    fun clearGenericAlerts() {
        cancelGenericSnooze(context)
        GenericBannerService.hide(context)
        GenericNotificationHelper.cancelAll(context)
    }

    @JavascriptInterface
    fun addToSystemClock(hour: Int, minute: Int, message: String) {
        try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour)
                putExtra(AlarmClock.EXTRA_MINUTES, minute)
                putExtra(AlarmClock.EXTRA_MESSAGE, message)
                putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {}
    }

    @JavascriptInterface
    fun requestBatteryUnrestricted() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            try {
                context.startActivity(
                    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
            } catch (_: Exception) {}
        }
    }

    @JavascriptInterface
    fun requestExactAlarm() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        try {
            val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            try {
                context.startActivity(
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.parse("package:${context.packageName}")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
            } catch (_: Exception) {}
        }
    }

    @JavascriptInterface
    fun requestNotifications() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val act = context as? Activity ?: return
        act.runOnUiThread {
            ActivityCompat.requestPermissions(
                act,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQ_NOTIFICATIONS
            )
        }
    }

    private fun cancelStored(jsonStr: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        try {
            val arr = JSONArray(jsonStr)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id")
                val pi = buildPendingIntent(context, id, obj)
                am.cancel(pi)
            }
        } catch (_: Exception) {
        }
    }

    private fun cancelStoredGeneric(jsonStr: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        try {
            val arr = JSONArray(jsonStr)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id")
                val pi = buildGenericPendingIntent(context, id, obj)
                am.cancel(pi)
            }
        } catch (_: Exception) {
        }
    }

    companion object {
        const val PREFS_NAME = "spv_alexa_alarms"
        const val KEY_ALARMS = "scheduled_alarms_json"
        const val KEY_SNOOZE_ID = "active_snooze_id"
        const val KEY_GENERIC_ALARMS = "scheduled_generic_alarms_json"
        const val KEY_GENERIC_SNOOZE_ID = "active_generic_snooze_id"
        const val REQ_NOTIFICATIONS = 1001

        fun genericRequestCode(id: String): Int {
            val raw = id.hashCode() and 0x7fffffff
            // Reserve 20001–20004 for notification open & snooze actions
            return 20010 + (raw % 9990)
        }

        fun cancelGenericSnooze(context: Context) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val snoozeId = prefs.getString(KEY_GENERIC_SNOOZE_ID, null) ?: return
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = buildGenericPendingIntent(context, snoozeId, JSONObject().put("delivery", "SNOOZE"))
            am.cancel(pi)
            prefs.edit().remove(KEY_GENERIC_SNOOZE_ID).apply()
        }

        fun formatSnoozeShort(minutes: Int): String = when {
            minutes >= 1440 && minutes % 1440 == 0 -> "${minutes / 1440}d"
            minutes >= 60 && minutes % 60 == 0 -> "${minutes / 60}h"
            else -> "${minutes}m"
        }

        fun formatSnoozeLabel(minutes: Int): String = when {
            minutes == 1440 -> "1 day"
            minutes > 1440 && minutes % 1440 == 0 -> "${minutes / 1440} days"
            minutes == 60 -> "1 hr"
            minutes > 60 && minutes % 60 == 0 -> "${minutes / 60} hr"
            else -> "$minutes min"
        }

        fun scheduleGenericSnooze(
            context: Context,
            id: String,
            title: String,
            subtitle: String,
            colorHex: String,
            snoozeMinutes: Int
        ) {
            val mins = snoozeMinutes.coerceIn(5, 10080)
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val triggerMs = System.currentTimeMillis() + mins * 60_000L
            val snoozeId = "${id}_gsnooze"
            cancelGenericSnooze(context)
            val obj = JSONObject().apply {
                put("title", title)
                put("subtitle", subtitle)
                put("delivery", "SNOOZE")
                put("colorHex", colorHex)
                put("snoozeMinutes", mins)
                put("useNotif", true)
                put("useBanner", true)
                put("useAlarm", true)
            }
            val pi = buildGenericPendingIntent(context, snoozeId, obj)
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_GENERIC_SNOOZE_ID, snoozeId)
                .apply()
            val showPi = PendingIntent.getActivity(
                context,
                genericRequestCode(snoozeId),
                Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            try {
                am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerMs, showPi), pi)
            } catch (_: SecurityException) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
            }
        }

        fun scheduleAllGeneric(context: Context, jsonStr: String) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val now = System.currentTimeMillis()
            try {
                val arr = JSONArray(jsonStr)
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val triggerMs = obj.optLong("triggerAtMs", 0L)
                    if (triggerMs <= now) continue
                    val id = obj.optString("id", "gen_$i")
                    val pi = buildGenericPendingIntent(context, id, obj)
                    val showIntent = Intent(context, MainActivity::class.java)
                    val showPi = PendingIntent.getActivity(
                        context,
                        genericRequestCode(id),
                        showIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    try {
                        am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerMs, showPi), pi)
                    } catch (_: SecurityException) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
                    }
                }
            } catch (_: Exception) {
            }
        }

        fun buildGenericPendingIntent(context: Context, id: String, obj: JSONObject): PendingIntent {
            val delivery = obj.optString("delivery", "NOTIF").uppercase()
            val useNotif = if (obj.has("useNotif")) obj.optBoolean("useNotif", true) else true
            val useBanner = if (obj.has("useBanner")) obj.optBoolean("useBanner", false) else (delivery == "BANNER" || delivery == "FULL_ALARM")
            val useAlarm = if (obj.has("useAlarm")) obj.optBoolean("useAlarm", false) else (delivery == "FULL_ALARM" || delivery == "SNOOZE")
            val intent = Intent(context, GenericAlarmReceiver::class.java).apply {
                putExtra("alarm_id", id)
                putExtra("title", obj.optString("title", "Household Reminder"))
                putExtra("subtitle", obj.optString("subtitle", ""))
                putExtra("delivery", delivery)
                putExtra("useNotif", useNotif)
                putExtra("useBanner", useBanner)
                putExtra("useAlarm", useAlarm)
                putExtra("colorHex", obj.optString("colorHex", "#10B981"))
                putExtra("snoozeMinutes", obj.optInt("snoozeMinutes", 60))
                putExtra("actionLabel", obj.optString("actionLabel", ""))
                putExtra("actionPackage", obj.optString("actionPackage", ""))
                putExtra("actionUrl", obj.optString("actionUrl", ""))
            }
            return PendingIntent.getBroadcast(
                context,
                genericRequestCode(id),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        fun cancelSnooze(context: Context) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val snoozeId = prefs.getString(KEY_SNOOZE_ID, null) ?: return
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = buildPendingIntent(context, snoozeId, JSONObject().put("stage", "snooze"))
            am.cancel(pi)
            prefs.edit().remove(KEY_SNOOZE_ID).apply()
        }

        fun scheduleAll(context: Context, jsonStr: String) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val now = System.currentTimeMillis()
            try {
                val arr = JSONArray(jsonStr)
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val triggerMs = obj.optLong("triggerAtMs", 0L)
                    if (triggerMs <= now) continue
                    val id = obj.optString("id", "alarm_$i")
                    val pi = buildPendingIntent(context, id, obj)
                    val showIntent = Intent(context, MainActivity::class.java)
                    val showPi = PendingIntent.getActivity(
                        context,
                        id.hashCode(),
                        showIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    try {
                        am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerMs, showPi), pi)
                    } catch (_: SecurityException) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
                    }
                }
            } catch (_: Exception) {
            }
        }

        fun buildPendingIntent(context: Context, id: String, obj: JSONObject): PendingIntent {
            val intent = Intent(context, AlarmReceiver::class.java).apply {
                putExtra("alarm_id", id)
                putExtra("title", obj.optString("title", "IRCTC Train Booking"))
                putExtra("train_no", obj.optString("trainNo", ""))
                putExtra("stage", obj.optString("stage", ""))
                putExtra("message", obj.optString("message", "Train booking window opening soon!"))
            }
            return PendingIntent.getBroadcast(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }
    }
}
