package com.bkash.agent

import android.accessibilityservice.AccessibilityService
import android.os.Bundle
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlinx.coroutines.*

/**
 * Text-aware bKash USSD (*247#) automation.
 *
 * Unlike a "blind" fixed-step sequence, this service reads the text of each USSD
 * dialog and decides what to enter based on what the dialog is actually asking
 * for (recipient number, amount, reference, PIN). It aborts and reports a
 * failure if it sees an error/decline dialog, so it never keeps feeding inputs
 * into an unexpected screen — important because real money is involved.
 *
 * Success is NOT declared here; the authoritative confirmation is the bKash SMS
 * processed by the server webhook. This service only reports early FAILURES.
 */
class UssdAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile var isTransactionActive = false
        private var txnId: Long = -1L
        private var targetReceiver = ""
        private var targetAmount = ""
        private var targetPin = ""
        private var currentStep = 0
        @Volatile private var isWaitingForNextDialog = false
        private var pinEntered = false

        // Keywords that mean the transaction cannot proceed — abort immediately.
        private val ERROR_KEYWORDS = listOf(
            "invalid", "incorrect", "wrong", "insufficient", "not registered",
            "not enough", "failed", "unsuccessful", "cannot", "unable",
            "declined", "cancelled", "canceled", "expired", "limit", "try again",
            "not allowed", "blocked"
        )

        fun startTransaction(id: Long, receiver: String, amount: String, pin: String) {
            txnId = id
            targetReceiver = receiver
            targetAmount = amount
            targetPin = pin
            currentStep = 0
            pinEntered = false
            isWaitingForNextDialog = false
            isTransactionActive = true
            Log.d("UssdService", "Transaction configured for txn $id → $receiver")
        }

        private fun stop() {
            isTransactionActive = false
            isWaitingForNextDialog = false
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        Log.d("UssdService", "Accessibility Service Connected")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !isTransactionActive) return

        val source = event.source ?: return
        val className = event.className?.toString() ?: ""

        // USSD dialogs surface as AlertDialogs.
        if (className.contains("AlertDialog") || className.contains("Dialog")) {
            CoroutineScope(Dispatchers.Main).launch {
                delay(500) // let the UI finish drawing
                handleUssdMenu(source)
            }
        }
    }

    private fun handleUssdMenu(node: AccessibilityNodeInfo) {
        if (isWaitingForNextDialog || !isTransactionActive) return

        val dialogText = extractAllText(node).trim()
        val lower = dialogText.lowercase()
        Log.d("UssdService", "Dialog text: $dialogText")

        // 1) Abort on any error/decline dialog.
        if (ERROR_KEYWORDS.any { lower.contains(it) }) {
            Log.e("UssdService", "Error dialog detected — aborting: $dialogText")
            SocketManager.reportResult(txnId, false, null, "USSD error: " + dialogText.take(120))
            dismissDialog(node)
            stop()
            return
        }

        val inputNodes = findNodesByClassName(node, "android.widget.EditText")
        val buttonNodes = findNodesByClassName(node, "android.widget.Button")

        // A dialog with no input field is a terminal/info screen (e.g. "request
        // is being processed"). Nothing more to type — stop and wait for the SMS.
        if (inputNodes.isEmpty() || buttonNodes.isEmpty()) {
            if (pinEntered) {
                Log.d("UssdService", "PIN submitted; awaiting bKash SMS confirmation.")
                stop()
            }
            return
        }

        val inputField = inputNodes[0]
        val sendButton = buttonNodes.firstOrNull {
            val t = it.text?.toString()?.trim()
            t.equals("Send", true) || t.equals("Ok", true) || t.equals("OK", true)
        } ?: return

        // 2) Decide the input from what the dialog is asking for (keyword-driven),
        //    falling back to the ordered step sequence when text is unrecognised.
        val inputText: String = when {
            lower.contains("pin") -> {
                pinEntered = true
                targetPin
            }
            lower.contains("reference") -> "1"
            lower.contains("amount") -> targetAmount
            isMainMenu(lower) -> sendMoneyOption(dialogText)
            lower.contains("recipient") || lower.contains("receiver") ||
                lower.contains("send money to") ||
                (lower.contains("number") && currentStep <= 1) -> targetReceiver
            else -> fallbackForStep() ?: run {
                Log.w("UssdService", "Unrecognised dialog, no safe fallback — aborting.")
                SocketManager.reportResult(txnId, false, null, "Unrecognised USSD dialog")
                stop()
                return
            }
        }

        // 3) Set the text and click Send.
        val args = Bundle()
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, inputText)
        inputField.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)

        val logged = if (pinEntered && inputText == targetPin) "****" else inputText
        Log.d("UssdService", "Entering '$logged' (step $currentStep) and clicking Send")

        isWaitingForNextDialog = true
        CoroutineScope(Dispatchers.Main).launch {
            delay(300)
            sendButton.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            currentStep++
            delay(1500) // lock out events while the next USSD menu loads
            isWaitingForNextDialog = false
            // If the PIN was the last thing we sent, we're done driving the flow.
            if (pinEntered) {
                Log.d("UssdService", "PIN sent; automation complete, awaiting SMS.")
                stop()
            }
        }
    }

    /** Heuristic: a numbered main menu that lists Send Money among other options. */
    private fun isMainMenu(lower: String): Boolean {
        return lower.contains("send money") &&
            (lower.contains("cash out") || lower.contains("mobile recharge") ||
             lower.contains("payment") || lower.contains("my bkash"))
    }

    /** Extract the menu digit that maps to "Send Money", defaulting to "1". */
    private fun sendMoneyOption(text: String): String {
        val match = Regex("(\\d)\\s*[.\\)]?\\s*Send\\s*Money", RegexOption.IGNORE_CASE).find(text)
        return match?.groupValues?.get(1) ?: "1"
    }

    /** Ordered fallback used only when the dialog text is not recognised. */
    private fun fallbackForStep(): String? = when (currentStep) {
        0 -> "1"             // main menu → Send Money
        1 -> targetReceiver
        2 -> targetAmount
        3 -> "1"             // reference
        4 -> { pinEntered = true; targetPin }
        else -> null
    }

    private fun dismissDialog(node: AccessibilityNodeInfo) {
        val cancel = findNodesByClassName(node, "android.widget.Button").firstOrNull {
            val t = it.text?.toString()?.trim()
            t.equals("Cancel", true) || t.equals("Dismiss", true) || t.equals("Ok", true)
        }
        cancel?.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    private fun extractAllText(root: AccessibilityNodeInfo?): String {
        if (root == null) return ""
        val sb = StringBuilder()
        if (root.text != null) sb.append(root.text.toString()).append(" ")
        for (i in 0 until root.childCount) {
            sb.append(extractAllText(root.getChild(i)))
        }
        return sb.toString()
    }

    private fun findNodesByClassName(root: AccessibilityNodeInfo, className: String): List<AccessibilityNodeInfo> {
        val result = mutableListOf<AccessibilityNodeInfo>()
        if (root.className?.toString() == className) result.add(root)
        for (i in 0 until root.childCount) {
            root.getChild(i)?.let { result.addAll(findNodesByClassName(it, className)) }
        }
        return result
    }

    override fun onInterrupt() {
        Log.d("UssdService", "Service Interrupted")
    }
}
