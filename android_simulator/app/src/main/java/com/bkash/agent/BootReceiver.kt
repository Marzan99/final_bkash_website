package com.bkash.agent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Restarts the agent's foreground service after the device boots (or is updated),
 * so the operator never has to reopen the app. Only auto-starts if the user had
 * previously connected — i.e. valid credentials are saved and the agent was left
 * enabled. Clearing the app data / pressing Stop disables this.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val bootish = action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == "android.intent.action.QUICKBOOT_POWERON" ||
            action == "com.htc.intent.action.QUICKBOOT_POWERON"
        if (!bootish) return

        val prefs = context.getSharedPreferences("AgentPrefs", Context.MODE_PRIVATE)
        val enabled = prefs.getBoolean("serviceEnabled", false)
        val url = prefs.getString("serverUrl", "") ?: ""
        val token = prefs.getString("token", "") ?: ""

        if (enabled && url.isNotEmpty() && token.isNotEmpty()) {
            Log.d("BootReceiver", "Boot detected — restarting AgentService")
            AgentService.start(context)
        }
    }
}
