package app.myalexa.android

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.net.Uri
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

class FloatingBannerService : Service() {

    private var windowManager: WindowManager? = null
    private var bannerView: View? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_HIDE) {
            removeBanner()
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        val title = intent?.getStringExtra("title") ?: "IRCTC Booking"
        val stage = intent?.getStringExtra("stage") ?: "minus_30m"
        val bgColor = if (stage == "minus_5m") Color.parseColor("#DC2626") else Color.parseColor("#D97706")
        val prefix = if (stage == "minus_5m") "T-5m · " else "T-30m · "
        val fgMessage = if (stage == "minus_5m") "Booking opens in 5 minutes! Tap to open IRCTC." else "Booking opens in 30 minutes. Log into IRCTC."

        val notif = BookingNotificationHelper.buildNotification(this, "$prefix$title", fgMessage, stage)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    BookingNotificationHelper.FG_NOTIF_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(BookingNotificationHelper.FG_NOTIF_ID, notif)
            }
        } catch (_: Exception) {}

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        showBanner("$prefix$title", bgColor)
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

    private fun showBanner(text: String, bgColor: Int) {
        removeBanner()
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(bgColor)
            setPadding(28, 22, 16, 22)
        }

        val tv = TextView(this).apply {
            this.text = text
            setTextColor(Color.WHITE)
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val irctcBtn = Button(this).apply {
            this.text = "IRCTC"
            setTextColor(bgColor)
            setBackgroundColor(Color.WHITE)
            textSize = 11f
            setTypeface(null, Typeface.BOLD)
            setPadding(18, 8, 18, 8)
            setOnClickListener {
                val launch = packageManager.getLaunchIntentForPackage("cris.org.in.prs.ima")
                    ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://www.irctc.co.in/nget/train-search"))
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(launch)
            }
        }

        val closeBtn = Button(this).apply {
            this.text = "✕"
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.TRANSPARENT)
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            setPadding(18, 4, 18, 4)
            setOnClickListener {
                removeBanner()
                stopForegroundCompat()
                stopSelf()
            }
        }

        row.addView(tv)
        row.addView(irctcBtn)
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
        const val ACTION_HIDE = "app.myalexa.android.HIDE_BANNER"

        fun show(context: Context, title: String, stage: String) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) return
            val intent = Intent(context, FloatingBannerService::class.java).apply {
                putExtra("title", title)
                putExtra("stage", stage)
            }
            try { ContextCompat.startForegroundService(context, intent) } catch (_: Exception) {}
        }

        fun hide(context: Context) {
            val intent = Intent(context, FloatingBannerService::class.java)
            try { context.stopService(intent) } catch (_: Exception) {}
        }
    }
}
