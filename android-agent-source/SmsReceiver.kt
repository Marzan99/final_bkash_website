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
            
            for (sms in smsMessages) {
                val sender = sms.displayOriginatingAddress
                val body = sms.displayMessageBody
                
                // Only forward messages from bKash
                if (sender.equals("bKash", ignoreCase = true) || sender.equals("bkash", ignoreCase = true)) {
                    Log.d("SmsReceiver", "bKash SMS Received: $body")
                    
                    // Read preferences
                    val prefs = context.getSharedPreferences("AgentPrefs", Context.MODE_PRIVATE)
                    val serverUrl = prefs.getString("serverUrl", "")
                    val deviceId = prefs.getString("deviceId", "")
                    val bkashNumber = prefs.getString("bkashNumber", "")

                    if (!serverUrl.isNullOrEmpty()) {
                        forwardSmsToWebhook(serverUrl, deviceId ?: "", bkashNumber ?: "", sender, body)
                    }
                }
            }
        }
    }

    private fun forwardSmsToWebhook(url: String, deviceId: String, bkashNumber: String, from: String, body: String) {
        val json = JSONObject()
        json.put("from", from)
        json.put("body", body)
        json.put("deviceId", deviceId)
        json.put("bkashNumber", bkashNumber)

        val requestBody = json.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())

        val request = Request.Builder()
            .url("$url/api/webhook/sms")
            .post(requestBody)
            .build()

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
