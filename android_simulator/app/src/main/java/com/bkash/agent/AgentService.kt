package com.bkash.agent

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat

/**
 * Foreground service that keeps the agent's socket connection alive at ALL times —
 * across screen-lock, app-backgrounding, task-swipe from Recents, and (via
 * [BootReceiver]) device reboot.
 *
 * It holds a partial wake lock + a wifi lock so the CPU and Wi-Fi radio stay
 * available for the persistent connection while the device is idle/locked. This
 * trades some battery for the "always connected, never needs reopening" behaviour
 * the operator wants; a battery-optimisation exemption (requested from the app)
 * keeps the OS from dozing it.
 */
class AgentService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    companion object {
        const val CHANNEL_ID = "bkash_agent_service"
        const val NOTIF_ID = 1001
        const val ACTION_START = "com.bkash.agent.action.START"
        const val ACTION_STOP = "com.bkash.agent.action.STOP"

        /** Start the service in the foreground (safe from background on O+). */
        fun start(context: Context) {
            val i = Intent(context, AgentService::class.java).setAction(ACTION_START)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(i)
            } else {
                context.startService(i)
            }
        }

        fun stop(context: Context) {
            context.startService(Intent(context, AgentService::class.java).setAction(ACTION_STOP))
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            releaseLocks()
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        // Must promote to foreground within ~5s of startForegroundService().
        startForegroundCompat("Starting agent...")
        acquireLocks()
        connect()

        // START_STICKY: if the OS kills us under memory pressure it re-creates the
        // service (with a null intent) and we reconnect.
        return START_STICKY
    }

    private fun connect() {
        val prefs = getSharedPreferences("AgentPrefs", Context.MODE_PRIVATE)
        val url = prefs.getString("serverUrl", "") ?: ""
        val token = prefs.getString("token", "") ?: ""
        val deviceId = prefs.getString("deviceId", "") ?: ""
        val bkashNumber = prefs.getString("bkashNumber", "") ?: ""

        if (url.isEmpty() || token.isEmpty() || deviceId.isEmpty()) {
            Log.w("AgentService", "Missing credentials — open the app to connect")
            updateNotification("Not configured — open the app and press Connect")
            return
        }

        // The socket lives in the SocketManager singleton; the service just keeps the
        // hosting process alive. Uses applicationContext to avoid leaking the Activity.
        SocketManager.connect(url, token, deviceId, bkashNumber, applicationContext) { status ->
            updateNotification(
                when {
                    status == "ONLINE" -> "Connected — agent is online"
                    status == "OFFLINE" -> "Reconnecting…"
                    else -> status
                }
            )
        }
    }

    private fun acquireLocks() {
        try {
            if (wakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "bkashAgent::socket").apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld != true) wakeLock?.acquire()

            if (wifiLock == null) {
                val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                @Suppress("DEPRECATION")
                wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "bkashAgent::wifi").apply {
                    setReferenceCounted(false)
                }
            }
            if (wifiLock?.isHeld != true) wifiLock?.acquire()
        } catch (e: Exception) {
            Log.e("AgentService", "Lock acquire failed: ${e.message}")
        }
    }

    private fun releaseLocks() {
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
        try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
    }

    /** If the user swipes the app off Recents, reschedule ourselves so we keep running. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        try {
            val restart = Intent(applicationContext, AgentService::class.java).setAction(ACTION_START)
            val pi = PendingIntent.getService(
                this, 1, restart,
                PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
            )
            val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
            am.set(AlarmManager.RTC, System.currentTimeMillis() + 1000, pi)
        } catch (e: Exception) {
            Log.e("AgentService", "onTaskRemoved restart failed: ${e.message}")
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        releaseLocks()
        super.onDestroy()
    }

    // --- Notification plumbing ---

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID, "bKash Agent", NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps the agent connected in the background"
                setShowBadge(false)
            }
            (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                .createNotificationChannel(ch)
        }
    }

    private fun buildNotification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("bKash Agent running")
            .setContentText(text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun startForegroundCompat(text: String) {
        val n = buildNotification(text)
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIF_ID, n)
        }
    }

    private fun updateNotification(text: String) {
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
            .notify(NOTIF_ID, buildNotification(text))
    }

    private fun stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }
}
