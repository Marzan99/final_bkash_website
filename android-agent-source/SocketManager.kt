package com.bkash.agent

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import io.socket.client.IO
import io.socket.client.Socket
import org.json.JSONObject
import java.net.URI

object SocketManager {
    var socket: Socket? = null
    var isConnected = false

    fun connect(serverUrl: String, token: String, deviceId: String, bkashNumber: String, context: Context, onStatusChange: (String) -> Unit) {
        try {
            val options = IO.Options()
            options.auth = mutableMapOf<String, String>("token" to token)
            
            socket = IO.socket(URI.create(serverUrl), options)

            socket?.on(Socket.EVENT_CONNECT) {
                isConnected = true
                Log.d("SocketManager", "Connected to Server")
                
                // Register Device
                val regData = JSONObject()
                regData.put("deviceId", deviceId)
                regData.put("bkashNumber", bkashNumber)
                socket?.emit("DEVICE_REGISTER", regData)
                
                onStatusChange("ONLINE")
            }

            socket?.on(Socket.EVENT_DISCONNECT) {
                isConnected = false
                Log.d("SocketManager", "Disconnected")
                onStatusChange("OFFLINE")
            }

            socket?.on("PROCESS_PAYMENT") { args ->
                if (args.isNotEmpty()) {
                    val data = args[0] as JSONObject
                    val txnId = data.optLong("txnInternalId", -1L)
                    val receiver = data.getString("receiverNumber")
                    val amount = data.getDouble("amount")
                    // PIN is supplied per-transaction by the server (operator-entered, encrypted at rest).
                    val pin = data.optString("pin", "")

                    Log.d("SocketManager", "Payment Triggered: Tk $amount to $receiver (txn $txnId)")

                    if (pin.isBlank()) {
                        Log.e("SocketManager", "No PIN in PROCESS_PAYMENT — aborting and reporting failure")
                        reportResult(txnId, false, null, "No PIN provided by server")
                        return@on
                    }

                    val amountStr = if (amount % 1 == 0.0) amount.toLong().toString() else amount.toString()

                    // Configure the Accessibility Service, then dial *247# to open the bKash USSD menu.
                    UssdAccessibilityService.startTransaction(txnId, receiver, amountStr, pin)

                    val callIntent = Intent(Intent.ACTION_CALL)
                    callIntent.data = Uri.parse("tel:" + Uri.encode("*247#"))
                    callIntent.flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    context.startActivity(callIntent)
                }
            }

            socket?.connect()

        } catch (e: Exception) {
            e.printStackTrace()
            onStatusChange("ERROR: ${e.message}")
        }
    }

    /**
     * Report the outcome of a payment attempt back to the server. Used by the
     * accessibility automation to signal an early, definite failure (e.g. an
     * unexpected USSD dialog) instead of relying on the server-side timeout.
     * Successful confirmations still primarily arrive via the bKash SMS webhook.
     */
    fun reportResult(txnInternalId: Long, success: Boolean, bkashTxnId: String?, errorMessage: String?) {
        if (txnInternalId <= 0L) return
        val payload = JSONObject()
        payload.put("txnInternalId", txnInternalId)
        payload.put("success", success)
        if (bkashTxnId != null) payload.put("bkashTxnId", bkashTxnId)
        if (errorMessage != null) payload.put("errorMessage", errorMessage)
        socket?.emit("PAYMENT_RESULT", payload)
        Log.d("SocketManager", "Reported result for txn $txnInternalId: success=$success")
    }
}
