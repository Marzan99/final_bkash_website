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
        private var paymentMethod = "BKASH"
        private var currentStep = 0
        @Volatile private var isWaitingForNextDialog = false
        private var pinEntered = false
        private var lastProcessedText = ""

        // Fixed-sequence "script" for wallets whose menus are not reliably keyword-
        // detectable (e.g. Nagad, whose dialogs are often in Bangla). Each entry is
        // the reply typed into the Nth USSD dialog, in order. Empty for wallets that
        // use the text-aware flow (bKash).
        private var stepScript: List<String> = emptyList()
        private var pinStepIndex = -1

        // Keywords that mean the transaction cannot proceed — abort immediately.
        private val ERROR_KEYWORDS = listOf(
            "invalid", "incorrect", "wrong", "insufficient", "not registered",
            "not enough", "failed", "unsuccessful", "cannot", "unable",
            "declined", "cancelled", "canceled", "expired", "limit", "try again",
            "not allowed", "blocked"
        )

        fun startTransaction(id: Long, receiver: String, amount: String, pin: String, method: String = "BKASH") {
            txnId = id
            targetReceiver = receiver
            targetAmount = amount
            targetPin = pin
            paymentMethod = method.uppercase()
            currentStep = 0
            pinEntered = false
            isWaitingForNextDialog = false
            lastProcessedText = ""

            // Build the per-wallet input plan.
            when (paymentMethod) {
                "NAGAD" -> {
                    // *167# → 2 (Send Money) → receiver → amount → reference(12) → PIN
                    stepScript = listOf("2", receiver, amount, "12", pin)
                    pinStepIndex = 4
                }
                "ROCKET" -> {
                    // *322# → 2 (Send Money) → receiver → amount → PIN (4-digit)
                    stepScript = listOf("2", receiver, amount, pin)
                    pinStepIndex = 3
                }
                else -> {
                    // bKash uses the text-aware flow below (no fixed script).
                    stepScript = emptyList()
                    pinStepIndex = -1
                }
            }

            isTransactionActive = true
            Log.d("UssdService", "Transaction configured [$paymentMethod] for txn $id → $receiver, Amount: $amount")
        }

        private fun stop() {
            isTransactionActive = false
            isWaitingForNextDialog = false
            lastProcessedText = ""
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        Log.d("UssdService", "Accessibility Service Connected")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !isTransactionActive) return

        // USSD dialogs surface as window state/content changes.
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&
            event.eventType != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) return

        val className = event.className?.toString() ?: ""
        Log.d("UssdService", "Event: $className from ${event.packageName}")

        if (className.contains("Dialog", ignoreCase = true) ||
            className.contains("AlertDialog", ignoreCase = true) ||
            event.packageName?.contains("com.android.phone") == true) {

            // rootInActiveWindow gives a more complete tree than event.source.
            val rootNode = rootInActiveWindow ?: event.source ?: return

            CoroutineScope(Dispatchers.Main).launch {
                delay(200) // let the UI finish drawing
                handleUssdMenu(rootNode)
            }
        }
    }

    private fun handleUssdMenu(node: AccessibilityNodeInfo) {
        if (isWaitingForNextDialog || !isTransactionActive) return

        val dialogText = extractAllText(node).trim()
        val lower = dialogText.lowercase()

        // Avoid double-processing the same screen
        if (dialogText == lastProcessedText) {
            return
        }
        
        Log.d("UssdService", "USSD content: $dialogText")
        lastProcessedText = dialogText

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

        // A dialog with no input field is a terminal/info screen (e.g. "request is
        // being processed"). Nothing more to type — stop and wait for the SMS.
        if (inputNodes.isEmpty() || buttonNodes.isEmpty()) {
            Log.d("UssdService", "No input/button (inputs=${inputNodes.size}, buttons=${buttonNodes.size})")
            if (pinEntered) {
                Log.d("UssdService", "PIN submitted; awaiting bKash SMS confirmation.")
                stop()
            }
            return
        }

        val inputField = inputNodes[0]

        // Prefer an explicit send-style button; fall back to the first button.
        val sendKeywords = listOf("Send", "Ok", "Reply", "Submit", "Yes")
        val sendButton = buttonNodes.firstOrNull { btn ->
            val t = btn.text?.toString()?.trim() ?: ""
            sendKeywords.any { it.equals(t, ignoreCase = true) }
        } ?: buttonNodes[0]

        // 2) Decide the input for this dialog.
        val inputText: String = if (stepScript.isNotEmpty()) {
            // --- Fixed-sequence wallet (Nagad) ---
            // Reply to each USSD dialog strictly in order. Once we've sent every
            // scripted reply (including the PIN), the remaining screen is the
            // "processing" info dialog — nothing left to type, await the SMS.
            if (currentStep >= stepScript.size) {
                Log.d("UssdService", "Script complete; awaiting confirmation SMS.")
                stop()
                return
            }
            if (currentStep == pinStepIndex) pinEntered = true
            stepScript[currentStep]
        } else when {
            // --- Text-aware wallet (bKash *247#) ---
            // Decide the input from what the dialog is asking for (keyword-driven).
            isMainMenu(lower) -> sendMoneyOption(dialogText)

            // PRIORITY 1: Menu PIN (Terminal step, very specific)
            lower.contains("menu pin") || lower.contains("enter pin") -> {
                pinEntered = true
                targetPin
            }

            // PRIORITY 2: Reference (Specific bKash step after Amount)
            lower.contains("reference") -> "1"

            // PRIORITY 3: Amount (Check this BEFORE receiver to avoid confusion on "Send Money to [Number] ... Enter Amount" screens)
            lower.contains("amount") -> targetAmount

            // PRIORITY 4: Receiver/Account (Earlier steps)
            lower.contains("receiver") || lower.contains("account") ||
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
        Log.d("UssdService", "Step $currentStep: entering '$logged' and clicking ${sendButton.text}")

        isWaitingForNextDialog = true
        CoroutineScope(Dispatchers.Main).launch {
            delay(150) // Short delay before clicking
            sendButton.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            currentStep++
            delay(300) // Brief lock out while the next USSD menu loads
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
        stop()
    }
}
