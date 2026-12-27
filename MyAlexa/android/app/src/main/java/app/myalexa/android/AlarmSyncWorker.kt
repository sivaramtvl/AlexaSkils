package app.myalexa.android

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

class AlarmSyncWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {

    override fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(AlarmBridge.PREFS_NAME, Context.MODE_PRIVATE)
        val apiBase = prefs.getString(AlarmBridge.KEY_SYNC_API_BASE, "")?.trimEnd('/') ?: ""
        var accessToken = prefs.getString(AlarmBridge.KEY_SYNC_ACCESS_TOKEN, "") ?: ""
        val refreshToken = prefs.getString(AlarmBridge.KEY_SYNC_REFRESH_TOKEN, "") ?: ""
        val clientId = prefs.getString(AlarmBridge.KEY_SYNC_CLIENT_ID, "") ?: ""
        val startRev = prefs.getLong(AlarmBridge.KEY_SYNC_REVISION, 0L)

        if (apiBase.isBlank() || (accessToken.isBlank() && refreshToken.isBlank())) {
            return Result.success()
        }

        if (accessToken.isBlank() && refreshToken.isNotBlank() && clientId.isNotBlank()) {
            val refreshed = refreshAccessToken(clientId, refreshToken)
            if (!refreshed.isNullOrBlank()) {
                accessToken = refreshed
                prefs.edit().putString(AlarmBridge.KEY_SYNC_ACCESS_TOKEN, accessToken).apply()
            } else {
                return Result.retry()
            }
        }

        var trainsResp = httpGet("$apiBase/v1/trains", accessToken)
        if (trainsResp.code == 401 && refreshToken.isNotBlank() && clientId.isNotBlank()) {
            val refreshed = refreshAccessToken(clientId, refreshToken)
            if (!refreshed.isNullOrBlank()) {
                accessToken = refreshed
                prefs.edit().putString(AlarmBridge.KEY_SYNC_ACCESS_TOKEN, accessToken).apply()
                trainsResp = httpGet("$apiBase/v1/trains", accessToken)
            } else {
                return Result.success()
            }
        }

        val remindersResp = httpGet("$apiBase/v1/reminders", accessToken)
        if (trainsResp.code !in 200..299 && remindersResp.code !in 200..299) {
            return Result.retry()
        }

        val nowMs = System.currentTimeMillis()
        val firedList = loadFiredList(prefs.getString(KEY_CATCHUP_FIRED_JSON, "[]") ?: "[]")

        if (trainsResp.code in 200..299) {
            val activeTrainIds = collectActiveIds(trainsResp.body)
            val mappedTrains = mapTrainsToAlarms(trainsResp.body, nowMs, firedList)
            val storedSnooze = prefs.getString(AlarmBridge.KEY_SNOOZE_ID, null)
            val snoozeStillActive = storedSnooze == null || activeTrainIds.any { storedSnooze.startsWith(it) }
            AlarmBridge.replaceTrainAlarms(
                applicationContext,
                mappedTrains.toString(),
                preserveSnooze = snoozeStillActive,
                expectedRevision = startRev
            )
        }

        if (remindersResp.code in 200..299) {
            val activeGenericIds = collectActiveIds(remindersResp.body)
            val mappedGeneric = mapGenericToAlarms(remindersResp.body, nowMs, firedList)
            val storedGenericSnooze = prefs.getString(AlarmBridge.KEY_GENERIC_SNOOZE_ID, null)
            val genericSnoozeStillActive = storedGenericSnooze == null || activeGenericIds.any { storedGenericSnooze.startsWith(it) }
            AlarmBridge.replaceGenericAlarms(
                applicationContext,
                mappedGeneric.toString(),
                preserveSnooze = genericSnoozeStillActive,
                expectedRevision = startRev
            )
        }

        saveFiredList(prefs, firedList, nowMs)
        return Result.success()
    }

    private fun loadFiredList(rawJson: String): MutableList<String> {
        val list = mutableListOf<String>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val id = arr.optString(i)
                if (id.isNotBlank()) list.add(id)
            }
        } catch (_: Exception) {
        }
        return list
    }

    private fun saveFiredList(
        prefs: android.content.SharedPreferences,
        firedList: MutableList<String>,
        nowMs: Long
    ) {
        while (firedList.size > MAX_CATCHUP_IDS) {
            firedList.removeAt(0)
        }
        val arr = JSONArray()
        firedList.forEach { arr.put(it) }
        prefs.edit()
            .putString(KEY_CATCHUP_FIRED_JSON, arr.toString())
            .putLong(AlarmBridge.KEY_SYNC_LAST_OK_MS, nowMs)
            .apply()
    }

    private fun collectActiveIds(body: String): Set<String> {
        val set = mutableSetOf<String>()
        try {
            val list = JSONObject(body).optJSONArray("reminders") ?: return set
            for (i in 0 until list.length()) {
                val r = list.optJSONObject(i) ?: continue
                if (r.optString("status") == "ACTIVE") {
                    val id = r.optString("id")
                    if (id.isNotBlank()) set.add(id)
                }
            }
        } catch (_: Exception) {
        }
        return set
    }

    private data class HttpResp(val code: Int, val body: String)

    private fun httpGet(urlStr: String, token: String): HttpResp {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10_000
                readTimeout = 10_000
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.let { BufferedReader(InputStreamReader(it)).use { r -> r.readText() } } ?: ""
            HttpResp(code, body)
        } catch (_: Exception) {
            HttpResp(0, "")
        } finally {
            conn?.disconnect()
        }
    }

    private fun refreshAccessToken(clientId: String, refreshToken: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            val payload = JSONObject().apply {
                put("AuthFlow", "REFRESH_TOKEN_AUTH")
                put("ClientId", clientId)
                put("AuthParameters", JSONObject().put("REFRESH_TOKEN", refreshToken))
            }.toString()
            conn = (URL(COGNITO_ENDPOINT).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 10_000
                readTimeout = 10_000
                setRequestProperty("Content-Type", "application/x-amz-json-1.1")
                setRequestProperty("X-Amz-Target", "AWSCognitoIdentityProviderService.InitiateAuth")
            }
            OutputStreamWriter(conn.outputStream).use { it.write(payload) }
            if (conn.responseCode !in 200..299) return null
            val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
            JSONObject(body).optJSONObject("AuthenticationResult")?.optString("AccessToken")
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun mapTrainsToAlarms(body: String, nowMs: Long, firedList: MutableList<String>): JSONArray {
        val out = JSONArray()
        val catchupCutoff = nowMs - CATCHUP_WINDOW_MS
        try {
            val list = JSONObject(body).optJSONArray("reminders") ?: return out
            for (i in 0 until list.length()) {
                val r = list.optJSONObject(i) ?: continue
                if (r.optString("status") != "ACTIVE") continue
                val id = r.optString("id")
                val label = r.optString("label", "IRCTC Train Booking")
                val trainNo = r.optString("train_no", "")
                val stages = r.optJSONObject("stages") ?: continue
                val keys = stages.keys()
                while (keys.hasNext()) {
                    val stageKey = keys.next()
                    val st = stages.optJSONObject(stageKey) ?: continue
                    val epoch = st.optLong("epoch_ms", 0L)
                    if (!st.optBoolean("enabled", false)) continue
                    val stageId = "${id}_$stageKey"
                    val triggerAtMs = when {
                        epoch > nowMs -> epoch
                        epoch > catchupCutoff && !firedList.contains(stageId) -> {
                            firedList.add(stageId)
                            nowMs + 5_000L
                        }
                        else -> continue
                    }
                    val msg = when (stageKey) {
                        "minus_5m" -> "Booking opens in 5 minutes! Open IRCTC now."
                        "minus_30m" -> "Booking opens in 30 minutes. Log into IRCTC."
                        else -> "Booking opens tomorrow. Check passengers & UPI."
                    }
                    out.put(JSONObject().apply {
                        put("id", stageId)
                        put("title", label)
                        put("trainNo", trainNo)
                        put("stage", stageKey)
                        put("triggerAtMs", triggerAtMs)
                        put("message", msg)
                    })
                }
            }
        } catch (_: Exception) {
        }
        return out
    }

    private fun mapGenericToAlarms(body: String, nowMs: Long, firedList: MutableList<String>): JSONArray {
        val out = JSONArray()
        val catchupCutoff = nowMs - CATCHUP_WINDOW_MS
        try {
            val list = JSONObject(body).optJSONArray("reminders") ?: return out
            for (i in 0 until list.length()) {
                val r = list.optJSONObject(i) ?: continue
                if (r.optString("status") != "ACTIVE") continue
                val id = r.optString("id")
                val title = r.optString("title", "Household Reminder")
                val notes = r.optString("notes", "")
                val snoozeMinutes = r.optInt("snooze_minutes", 60)
                val stages = r.optJSONArray("stages") ?: continue
                for (j in 0 until stages.length()) {
                    val st = stages.optJSONObject(j) ?: continue
                    val epoch = st.optLong("epoch_ms", 0L)
                    if (!st.optBoolean("enabled", false)) continue
                    val stageId = "${id}_${st.optString("key", "stage_$j")}"
                    val triggerAtMs = when {
                        epoch > nowMs -> epoch
                        epoch > catchupCutoff && !firedList.contains(stageId) -> {
                            firedList.add(stageId)
                            nowMs + 5_000L
                        }
                        else -> continue
                    }
                    val delivery = st.optString("delivery", "NOTIF")
                    val ch = st.optJSONObject("channels")
                    val useNotif = ch?.optBoolean("notif", true) ?: true
                    val useBanner = ch?.optBoolean("banner", false) ?: (delivery == "BANNER" || delivery == "FULL_ALARM")
                    val useAlarm = ch?.optBoolean("alarm", false) ?: (delivery == "FULL_ALARM")
                    out.put(JSONObject().apply {
                        put("id", stageId)
                        put("title", title)
                        put("subtitle", st.optString("label", notes))
                        put("delivery", delivery)
                        put("useNotif", useNotif)
                        put("useBanner", useBanner)
                        put("useAlarm", useAlarm)
                        put("colorHex", st.optString("color", "#10B981"))
                        put("snoozeMinutes", snoozeMinutes)
                        put("triggerAtMs", triggerAtMs)
                    })
                }
            }
        } catch (_: Exception) {
        }
        return out
    }

    companion object {
        private const val WORK_NAME = "spv_alexa_alarm_sync"
        private const val KEY_CATCHUP_FIRED_JSON = "sync_catchup_fired_json"
        private const val MAX_CATCHUP_IDS = 200
        private const val CATCHUP_WINDOW_MS = 30 * 60_000L
        private const val COGNITO_ENDPOINT = "https://cognito-idp.us-east-1.amazonaws.com/"

        fun enqueuePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<AlarmSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME)
        }
    }
}
