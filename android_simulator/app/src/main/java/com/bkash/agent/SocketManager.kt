package com.bkash.agent

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import io.socket.client.IO
import io.socket.client.Socket
import org.json.JSONObject
import java.net.URI

object SocketManager {
    var socket: Socket? = null
    var isConnected = false

    // Last known connection status, and an optional UI listener so the Activity can
    // reflect live status while it's open. The foreground service keeps the socket
    // alive when the Activity is closed / the screen is locked.
    @Volatile var lastStatus: String = "OFFLINE"
    @Volatile var uiStatusListener: ((String) -> Unit)? = null

    private fun emitStatus(status: String, cb: (String) -> Unit) {
        lastStatus = status
        cb(status)
        uiStatusListener?.invoke(status)
    }

    fun connect(serverUrl: String, token: String, deviceId: String, bkashNumber: String, context: Context, onStatusChange: (String) -> Unit) {
        // Idempotent: if a live socket already exists, don't open a duplicate.
        if (socket != null && socket?.connected() == true) {
            emitStatus("ONLINE", onStatusChange)
            return
        }
        // Clean up any stale (disconnected) socket before reconnecting.
        socket?.off()
        socket?.close()
        try {
            val options = IO.Options()
            options.auth = mutableMapOf<String, String>("token" to token)
            options.reconnection = true
            options.reconnectionAttempts = Int.MAX_VALUE
            options.reconnectionDelay = 1000

            socket = IO.socket(URI.create(serverUrl), options)

            socket?.on(Socket.EVENT_CONNECT) {
                isConnected = true
                Log.d("SocketManager", "Connected to Server")

                // Register Device
                val regData = JSONObject()
                regData.put("deviceId", deviceId)
                regData.put("bkashNumber", bkashNumber)
                socket?.emit("DEVICE_REGISTER", regData)

                emitStatus("ONLINE", onStatusChange)
            }

            socket?.on(Socket.EVENT_DISCONNECT) {
                isConnected = false
                Log.d("SocketManager", "Disconnected")
                emitStatus("OFFLINE", onStatusChange)
            }

            socket?.on("PROCESS_PAYMENT") { args ->
                if (args.isNotEmpty()) {
                    val data = args[0] as JSONObject
                    val txnId = data.optLong("txnInternalId", -1L)
                    val receiver = data.getString("receiverNumber")
                    val amount = data.getDouble("amount")
                    // Which mobile wallet to drive: BKASH (default), NAGAD, or ROCKET.
                    val method = data.optString("paymentMethod", "BKASH").uppercase()
                    // PIN is supplied per-transaction by the server (operator-entered, encrypted at rest).
                    val pin = data.optString("pin", "")

                    Log.d("SocketManager", "Payment Triggered [$method]: Tk $amount to $receiver (txn $txnId)")

                    if (pin.isBlank()) {
                        Log.e("SocketManager", "No PIN in PROCESS_PAYMENT — aborting and reporting failure")
                        reportResult(txnId, false, null, "No PIN provided by server")
                        return@on
                    }

                    val amountStr = if (amount % 1 == 0.0) amount.toLong().toString() else amount.toString()

                    // Configure the Accessibility Service for the selected wallet's menu flow.
                    UssdAccessibilityService.startTransaction(txnId, receiver, amountStr, pin, method)

                    // Dial the USSD code for the selected wallet to open its menu.
                    //   bKash  → *247#   Nagad → *167#   Rocket → *322#
                    // Must run on main thread to start activity.
                    Handler(Looper.getMainLooper()).post {
                        val ussdCode = when (method) {
                            "NAGAD" -> "*167#"
                            "ROCKET" -> "*322#"
                            else -> "*247#"
                        }
                        val callIntent = Intent(Intent.ACTION_CALL)
                        callIntent.data = Uri.parse("tel:" + Uri.encode(ussdCode))
                        callIntent.flags = Intent.FLAG_ACTIVITY_NEW_TASK
                        try {
                            context.startActivity(callIntent)
                            Log.d("SocketManager", "Dialing $ussdCode initiated for $method")
                        } catch (e: Exception) {
                            Log.e("SocketManager", "Failed to start call: ${e.message}")
                            reportResult(txnId, false, null, "Dialer error: ${e.message}")
                        }
                    }
                }
            }

            socket?.connect()

        } catch (e: Exception) {
            e.printStackTrace()
            emitStatus("ERROR: ${e.message}", onStatusChange)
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
