package app.myalexa.android

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat

class GenericBannerService : Service() {

    private var windowManager: WindowManager? = null
    private var bannerView: View? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val alarmId = intent?.getStringExtra("alarm_id") ?: "gen_banner"
        val title = intent?.getStringExtra("title") ?: "Household Reminder"
        val subtitle = intent?.getStringExtra("subtitle") ?: ""
        val colorHex = intent?.getStringExtra("colorHex") ?: "#D97706"
        val snoozeMinutes = intent?.getIntExtra("snoozeMinutes", 60) ?: 60

        val bgColor = try { Color.parseColor(colorHex) } catch (_: Exception) { Color.parseColor("#D97706") }
        val notif = GenericNotificationHelper.buildNotification(
            this,
            alarmId,
            title,
            if (subtitle.isNotBlank()) subtitle else "Tap to view in SPV Alexa",
            true,
            colorHex,
            snoozeMinutes
        )
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    GenericNotificationHelper.FG_NOTIF_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(GenericNotificationHelper.FG_NOTIF_ID, notif)
            }
        } catch (_: Exception) {}

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        val bannerText = if (subtitle.isNotBlank()) "$title · $subtitle" else title
        showBanner(alarmId, title, subtitle, bannerText, colorHex, bgColor, snoozeMinutes)
        return START_NOT_STICKY
    }

    private fun stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {}
    }

    private fun getStatusBarHeight(): Int {
        val resId = resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (resId > 0) resources.getDimensionPixelSize(resId) else 72
    }

    private fun showBanner(
        alarmId: String,
        rawTitle: String,
        subtitle: String,
        text: String,
        colorHex: String,
        bgColor: Int,
        snoozeMinutes: Int
    ) {
        removeBanner()
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(bgColor)
            setPadding(24, 20, 12, 20)
        }

        val tv = TextView(this).apply {
            this.text = text
            setTextColor(Color.WHITE)
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        row.addView(tv)

        val btnLp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { setMargins(8, 0, 0, 0) }

        val mkSnoozeBtn = { label: String, mins: Int ->
            Button(this).apply {
                this.text = label
                setTextColor(bgColor)
                setBackgroundColor(Color.WHITE)
                textSize = 11f
                setTypeface(null, Typeface.BOLD)
                setPadding(16, 6, 16, 6)
                setOnClickListener {
                    AlarmBridge.scheduleGenericSnooze(this@GenericBannerService, alarmId, rawTitle, subtitle, colorHex, mins)
                    GenericNotificationHelper.cancelAll(this@GenericBannerService)
                    removeBanner()
                    stopForegroundCompat()
                    stopSelf()
                }
            }
        }

        row.addView(mkSnoozeBtn("+${AlarmBridge.formatSnoozeShort(snoozeMinutes)}", snoozeMinutes), btnLp)
        if (snoozeMinutes != 1440) {
            row.addView(mkSnoozeBtn("+1d", 1440), btnLp)
        }

        val closeBtn = Button(this).apply {
            this.text = "✕"
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.TRANSPARENT)
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            setPadding(16, 4, 16, 4)
            setOnClickListener {
                removeBanner()
                stopForegroundCompat()
                stopSelf()
            }
        }
        row.addView(closeBtn)

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP
            y = getStatusBarHeight()
        }

        try {
            wm.addView(row, params)
            bannerView = row
        } catch (_: Exception) {
            stopForegroundCompat()
            stopSelf()
        }
    }

    private fun removeBanner() {
        bannerView?.let {
            try { windowManager?.removeView(it) } catch (_: Exception) {}
            bannerView = null
        }
    }

    override fun onDestroy() {
        removeBanner()
        super.onDestroy()
    }

    companion object {
        fun show(
            context: Context,
            alarmId: String,
            title: String,
            subtitle: String,
            colorHex: String,
            snoozeMinutes: Int = 60
        ) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) return
            val intent = Intent(context, GenericBannerService::class.java).apply {
                putExtra("alarm_id", alarmId)
                putExtra("title", title)
                putExtra("subtitle", subtitle)
                putExtra("colorHex", colorHex)
                putExtra("snoozeMinutes", snoozeMinutes)
            }
            try { ContextCompat.startForegroundService(context, intent) } catch (_: Exception) {}
        }

        fun hide(context: Context) {
            try { context.stopService(Intent(context, GenericBannerService::class.java)) } catch (_: Exception) {}
        }
    }
}
