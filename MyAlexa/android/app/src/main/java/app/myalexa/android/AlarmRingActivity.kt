package app.myalexa.android

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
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
import org.json.JSONObject

class AlarmRingActivity : ComponentActivity() {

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

        val title = intent.getStringExtra("title") ?: "IRCTC Train Booking"
        val trainNo = intent.getStringExtra("train_no") ?: ""
        val stage = intent.getStringExtra("stage") ?: ""
        val message = intent.getStringExtra("message") ?: "Booking window opens soon!"
        val alarmId = intent.getStringExtra("alarm_id") ?: "snooze_alarm"
        val snoozeMins = if (stage == "minus_5m" || stage == "snooze") 5 else 2

        startAlarmSoundAndVibration()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0B0B0C"))
            setPadding(48, 64, 48, 64)
        }

        val badge = TextView(this).apply {
            text = "TRAIN BOOKING ALARM"
            setTextColor(Color.parseColor("#34D399"))
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        val titleView = TextView(this).apply {
            text = if (trainNo.isNotBlank()) "$title · #$trainNo" else title
            setTextColor(Color.parseColor("#F4F4F5"))
            textSize = 26f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 12)
        }
        val msgView = TextView(this).apply {
            text = message
            setTextColor(Color.parseColor("#AEAEB2"))
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 48)
        }

        val dismissBtn = Button(this).apply {
            text = "DISMISS"
            setBackgroundColor(Color.parseColor("#34D399"))
            setTextColor(Color.parseColor("#0B0B0C"))
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
            setPadding(0, 32, 0, 32)
            setOnClickListener {
                stopAlarm()
                FloatingBannerService.hide(this@AlarmRingActivity)
                BookingNotificationHelper.cancelAll(this@AlarmRingActivity)
                finish()
            }
        }
        val snoozeBtn = Button(this).apply {
            text = "SNOOZE $snoozeMins MIN"
            setBackgroundColor(Color.parseColor("#1A1A1C"))
            setTextColor(Color.parseColor("#F4F4F5"))
            textSize = 14f
            setPadding(0, 28, 0, 28)
            setOnClickListener {
                stopAlarm()
                scheduleSnooze(alarmId, title, trainNo, message, snoozeMins)
                finish()
            }
        }
        val irctcBtn = Button(this).apply {
            text = "OPEN IRCTC"
            setBackgroundColor(Color.parseColor("#121214"))
            setTextColor(Color.parseColor("#93C5FD"))
            textSize = 14f
            setPadding(0, 28, 0, 28)
            setOnClickListener {
                stopAlarm()
                FloatingBannerService.hide(this@AlarmRingActivity)
                BookingNotificationHelper.cancelAll(this@AlarmRingActivity)
                val launch = packageManager.getLaunchIntentForPackage("cris.org.in.prs.ima")
                    ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://www.irctc.co.in/nget/train-search"))
                startActivity(launch)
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
        root.addView(snoozeBtn, lp)
        root.addView(irctcBtn, lp)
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
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    isLooping = true
                }
                play()
            }
        } catch (_: Exception) {
        }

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
        } catch (_: Exception) {
        }
    }

    private fun scheduleSnooze(id: String, title: String, trainNo: String, message: String, snoozeMins: Int = 5) {
        val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val triggerMs = System.currentTimeMillis() + snoozeMins * 60 * 1000L
        val obj = JSONObject().apply {
            put("title", title)
            put("trainNo", trainNo)
            put("message", message)
            put("stage", "snooze")
        }
        val snoozeId = "${id}_snooze"
        val pi = AlarmBridge.buildPendingIntent(this, snoozeId, obj)
        getSharedPreferences(AlarmBridge.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(AlarmBridge.KEY_SNOOZE_ID, snoozeId)
            .apply()
        val showPi = PendingIntent.getActivity(
            this,
            AlarmBridge.trainRequestCode(snoozeId),
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        try {
            am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerMs, showPi), pi)
        } catch (_: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
        }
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
