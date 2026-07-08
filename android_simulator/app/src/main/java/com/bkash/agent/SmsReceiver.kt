package com.bkash.agent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class SmsReceiver : BroadcastReceiver() {

    private val client = OkHttpClient()

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Telephony.Sms.Intents.SMS_RECEIVED_ACTION) {
            val smsMessages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
            if (smsMessages.isNullOrEmpty()) return

            // A long wallet SMS arrives as MULTIPLE segments (multipart/concatenated
            // SMS). We must JOIN every segment into one body — otherwise only a
            // fragment (e.g. just the tail with the TrxID) is seen and the amount /
            // receiver / type are lost. All parts share the same originating address.
            val sender = smsMessages[0].displayOriginatingAddress ?: ""
            val body = smsMessages.joinToString("") { it.displayMessageBody ?: "" }

            // Forward messages from any supported wallet (bKash / Nagad / Rocket).
            // Match on the sender ID, or fall back to the body carrying a TrxID so
            // wallets that send from a numeric shortcode are still captured.
            if (isWalletSms(sender, body)) {
                Log.d("SmsReceiver", "Wallet SMS Received from $sender (${smsMessages.size} part(s)): $body")

                // Read preferences
                val prefs = context.getSharedPreferences("AgentPrefs", Context.MODE_PRIVATE)
                val serverUrl = prefs.getString("serverUrl", "")
                val deviceId = prefs.getString("deviceId", "")
                val bkashNumber = prefs.getString("bkashNumber", "")
                val webhookSecret = prefs.getString("webhookSecret", "")

                if (!serverUrl.isNullOrEmpty()) {
                    forwardSmsToWebhook(serverUrl, deviceId ?: "", bkashNumber ?: "", sender, body, webhookSecret ?: "")
                }
            }
        }
    }

    /** True if the SMS looks like a mobile-wallet transaction message. */
    private fun isWalletSms(sender: String, body: String): Boolean {
        val s = sender.lowercase()
        val known = s.contains("bkash") || s.contains("nagad") ||
                    s.contains("rocket") || s.contains("dbbl")
        // Numeric shortcodes: accept if the body carries a transaction id.
        val looksTransactional = Regex("(?i)(trx|txn)\\s*id").containsMatchIn(body)
        return known || looksTransactional
    }

    private fun forwardSmsToWebhook(url: String, deviceId: String, bkashNumber: String, from: String, body: String, webhookSecret: String) {
        val json = JSONObject()
        json.put("from", from)
        json.put("body", body)
        json.put("deviceId", deviceId)
        json.put("bkashNumber", bkashNumber)
        // ISO-8601 (UTC) receive time; the server uses this as a fallback when the
        // SMS body has no parseable timestamp. SimpleDateFormat keeps this safe on
        // minSdk 24 (java.time.Instant would require API 26).
        val ts = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US).apply {
            timeZone = java.util.TimeZone.getTimeZone("UTC")
        }.format(java.util.Date())
        json.put("timestamp", ts)

        val requestBody = json.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())

        val requestBuilder = Request.Builder()
            .url("$url/api/webhook/sms")
            .post(requestBody)

        // Authenticate to the webhook when a shared secret is configured on the server.
        if (webhookSecret.isNotEmpty()) {
            requestBuilder.addHeader("x-webhook-secret", webhookSecret)
        }

        val request = requestBuilder.build()

        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                Log.e("SmsReceiver", "Webhook Failed", e)
            }

            override fun onResponse(call: Call, response: Response) {
                Log.d("SmsReceiver", "Webhook Success: ${response.code}")
                response.close()
            }
        })
    }
}
