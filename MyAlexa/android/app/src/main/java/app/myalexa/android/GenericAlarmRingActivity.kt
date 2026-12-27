package app.myalexa.android

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class GenericAlarmRingActivity : ComponentActivity() {

    private var ringtone: Ringtone? = null
    private var vibrator: Vibrator? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val alarmId = intent.getStringExtra("alarm_id") ?: "gen_snooze"
        val title = intent.getStringExtra("title") ?: "Household Reminder"
        val subtitle = intent.getStringExtra("subtitle") ?: "Reminder due now!"
        val colorHex = intent.getStringExtra("colorHex") ?: "#DC2626"
        val snoozeMinutes = intent.getIntExtra("snoozeMinutes", 60).coerceIn(5, 10080)
        val accentColor = try { Color.parseColor(colorHex) } catch (_: Exception) { Color.parseColor("#34D399") }

        startAlarmSoundAndVibration()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0B0B0C"))
            setPadding(48, 64, 48, 64)
        }

        val badge = TextView(this).apply {
            text = "HOUSEHOLD REMINDER"
            setTextColor(accentColor)
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        val titleView = TextView(this).apply {
            text = title
            setTextColor(Color.parseColor("#F4F4F5"))
            textSize = 26f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 12)
        }
        val msgView = TextView(this).apply {
            text = subtitle
            setTextColor(Color.parseColor("#AEAEB2"))
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 48)
        }

        val dismissBtn = Button(this).apply {
            text = "DISMISS"
            setBackgroundColor(accentColor)
            setTextColor(Color.WHITE)
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
            setPadding(0, 32, 0, 32)
            setOnClickListener {
                stopAlarm()
                AlarmBridge.cancelGenericSnooze(this@GenericAlarmRingActivity)
                GenericBannerService.hide(this@GenericAlarmRingActivity)
                GenericNotificationHelper.cancelAll(this@GenericAlarmRingActivity)
                finish()
            }
        }
        val snoozePrimaryBtn = Button(this).apply {
            text = "SNOOZE ${AlarmBridge.formatSnoozeLabel(snoozeMinutes).uppercase()}"
            setBackgroundColor(Color.parseColor("#1A1A1C"))
            setTextColor(Color.parseColor("#F4F4F5"))
            textSize = 14f
            setPadding(0, 28, 0, 28)
            setOnClickListener {
                stopAlarm()
                AlarmBridge.scheduleGenericSnooze(this@GenericAlarmRingActivity, alarmId, title, subtitle, colorHex, snoozeMinutes)
                GenericBannerService.hide(this@GenericAlarmRingActivity)
                GenericNotificationHelper.cancelAll(this@GenericAlarmRingActivity)
                finish()
            }
        }

        val lp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { setMargins(0, 14, 0, 14) }

        root.addView(badge)
        root.addView(titleView)
        root.addView(msgView)
        root.addView(dismissBtn, lp)
        root.addView(snoozePrimaryBtn, lp)

        if (snoozeMinutes != 1440) {
            val snoozeDayBtn = Button(this).apply {
                text = "SNOOZE 1 DAY"
                setBackgroundColor(Color.parseColor("#121214"))
                setTextColor(Color.parseColor("#93C5FD"))
                textSize = 14f
                setPadding(0, 28, 0, 28)
                setOnClickListener {
                    stopAlarm()
                    AlarmBridge.scheduleGenericSnooze(this@GenericAlarmRingActivity, alarmId, title, subtitle, colorHex, 1440)
                    GenericBannerService.hide(this@GenericAlarmRingActivity)
                    GenericNotificationHelper.cancelAll(this@GenericAlarmRingActivity)
                    finish()
                }
            }
            root.addView(snoozeDayBtn, lp)
        }

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left + 48, bars.top + 64, bars.right + 48, bars.bottom + 64)
            insets
        }
        setContentView(root)
    }

    private fun startAlarmSoundAndVibration() {
        try {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            ringtone = RingtoneManager.getRingtone(applicationContext, uri)?.apply {
                audioAttributes = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
                play()
            }
        } catch (_: Exception) {}

        try {
            vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            val pattern = longArrayOf(0, 600, 400, 600, 400)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createWaveform(pattern, 0))
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(pattern, 0)
            }
        } catch (_: Exception) {}
    }

    private fun stopAlarm() {
        try { ringtone?.stop() } catch (_: Exception) {}
        try { vibrator?.cancel() } catch (_: Exception) {}
    }

    override fun onDestroy() {
        stopAlarm()
        super.onDestroy()
    }
}
