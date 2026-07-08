/**
 * ============================================================================
 * SMS Webhook Controller
 * ============================================================================
 * Parses incoming SMS payloads from the Android mobile gateway.
 * Extracts bKash transaction details using regex patterns, matches against
 * active PROCESSING transactions, and updates the database.
 *
 * bKash SMS formats handled:
 *   1. Send Money confirmation: "Cash Out TkX,XXX.XX from a/c 01XXXXXXXXX. Txn ID XXXXXXXXXX..."
 *   2. Payment confirmation: "Payment of TkX,XXX.XX to 01XXXXXXXXX successful. Txn Id XXXXXXXXXX..."
 *   3. Generic success pattern with Txn ID extraction
 * ============================================================================
 */

const { executeTransaction, query } = require('../config/database');
const logger = require('../config/logger');
const { parseTransactionSms } = require('../utils/smsParser');

/**
 * Store a wallet SMS in the reporting ledger. Idempotent: the UNIQUE key on
 * trx_id means a re-delivered SMS is silently ignored (INSERT IGNORE). Runs for
 * every transaction SMS — including ones made manually on the phone — so reports
 * reflect the full picture, not just system-initiated payouts.
 */
async function storeLedgerRecord({ body, from, deviceId, bkashNumber, timestamp }) {
    const r = parseTransactionSms(body, from);
    if (!r.trxId) return { stored: false, reason: 'no-trxid' };

    // Prefer the timestamp parsed from the SMS; fall back to the delivery time.
    const txnTime = r.txnTime || (timestamp ? new Date(timestamp) : null);

    const [res] = await query(
        `INSERT IGNORE INTO sms_transactions
            (trx_id, payment_method, direction, txn_type, amount, fee, balance,
             counterparty, reference, account_number, device_id, txn_time, raw_sms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            r.trxId, r.paymentMethod, r.direction, r.txnType,
            r.amount ?? 0, r.fee ?? 0, r.balance,
            r.counterparty, r.reference, bkashNumber || null, deviceId || null,
            txnTime, String(body).substring(0, 500),
        ]
    );

    const stored = res.affectedRows > 0;
    logger.info(stored ? 'SMS stored in ledger' : 'SMS ledger duplicate ignored', {
        trxId: r.trxId, type: r.txnType, amount: r.amount, method: r.paymentMethod,
    });
    return { stored, trxId: r.trxId };
}

// --- bKash SMS Regex Patterns ---
const PATTERNS = {
    // Matches bKash transaction ID (usually 8-10 alphanumeric characters), supports TrxID, TxnID, etc.
    txnId: /(?:Txn|Trx)\s*(?:ID|Id|id)[:\s]*([A-Z0-9]{8,12})/i,
    // Matches amount in format Tk1,234.56 or Tk1234.56 or Tk 1,234.56 (global: SMS
    // often contains several — sent amount, fee, and remaining balance)
    amount: /Tk\s?([\d,]+\.?\d*)/gi,
    // Matches 11-digit Bangladeshi phone numbers
    phone: /(01[3-9]\d{8})/g,
    // Matches successful transaction keywords
    success: /(?:successful|সফল|সম্পন্ন|completed)/i,
    // Matches failed transaction keywords
    failure: /(?:failed|ব্যর্থ|unsuccessful)/i,
    // Matches verification codes/OTP
    otp: /(?:verification code|OTP|কোড)[\s:]*(\d{4,6})/i,
};

/**
 * POST /api/webhook/sms
 * Receives SMS payloads from the Android gateway app.
 *
 * Expected body:
 * {
 *   "from": "bKash",              // SMS sender
 *   "body": "Cash Out Tk500...",   // SMS text content
 *   "deviceId": "DEVICE_001",      // Which phone received this SMS
 *   "bkashNumber": "01XXXXXXXXX",  // The bKash number on this device
 *   "timestamp": "2026-06-25T..."  // When the SMS was received
 * }
 */
async function handleSmsWebhook(req, res) {
    try {
        const { from, body: smsBody, deviceId, bkashNumber, timestamp } = req.body;

        // --- Basic validation ---
        if (!smsBody || !bkashNumber) {
            return res.status(400).json({
                success: false,
                error: 'SMS body and bkashNumber are required.',
            });
        }

        logger.info('SMS webhook received', { from, deviceId, bkashNumber, smsPreview: smsBody.substring(0, 80) });

        // --- Parse SMS content ---
        const parsed = parseBkashSms(smsBody);
        // Richer parse: gives direction, sent-amount, and counterparty for strict,
        // direction-aware payout matching (and reused wording for the ledger).
        const ledger = parseTransactionSms(smsBody, from);

        // --- Handle OTP/Verification Code ---
        if (parsed.otp) {
            logger.info('OTP detected in SMS webhook', { from, bkashNumber, otp: parsed.otp });
            const io = req.app.get('io');
            if (io) {
                io.to('dashboard').emit('OTP_RECEIVED', {
                    otp: parsed.otp,
                    bkashNumber,
                    deviceId,
                    timestamp: new Date().toISOString(),
                    rawSms: smsBody
                });
            }
            return res.status(200).json({
                success: true,
                message: 'OTP received and broadcasted to dashboard.',
                data: { otp: parsed.otp, bkashNumber }
            });
        }

        if (!parsed.txnId) {
            logger.warn('Could not extract TxnID or OTP from SMS', { smsBody: smsBody.substring(0, 200) });
            return res.status(200).json({
                success: true,
                message: 'SMS received but no bKash TxnID or OTP found. Ignored.',
                parsed,
            });
        }

        // --- Store in the reporting ledger (every transaction SMS, deduped by TrxID) ---
        // Independent of payout matching below, so manually-made transactions are
        // captured too. Failure here must not block the payout-status update.
        try {
            await storeLedgerRecord({ body: smsBody, from, deviceId, bkashNumber, timestamp });
        } catch (ledgerErr) {
            logger.error('Failed to store SMS in ledger', { error: ledgerErr.message, txnId: parsed.txnId });
        }

        // --- Match with active PROCESSING transaction ---
        const result = await executeTransaction(async (conn) => {
            // Idempotency guard: if this bKash TxnID was already recorded, ignore.
            // (bKash may deliver the same SMS more than once.)
            const [dup] = await conn.query(
                `SELECT txn_internal_id, status FROM transaction_queue WHERE bkash_txn_id = ? LIMIT 1`,
                [parsed.txnId]
            );
            if (dup.length > 0) {
                logger.info('Duplicate bKash TxnID webhook ignored', {
                    bkashTxnId: parsed.txnId, txnId: dup[0].txn_internal_id,
                });
                return { matched: false, duplicate: true };
            }

            // Fetch the active PROCESSING transactions for this number (usually one,
            // since a BUSY device serializes payouts per bKash number).
            const [txns] = await conn.query(
                `SELECT txn_internal_id, sender_bkash_number, receiver_number, amount, device_id
                 FROM transaction_queue
                 WHERE sender_bkash_number = ? AND status = 'PROCESSING'
                 ORDER BY processed_at DESC
                 FOR UPDATE`,
                [bkashNumber]
            );

            if (txns.length === 0) {
                logger.warn('No PROCESSING transaction found for webhook', { bkashNumber, txnId: parsed.txnId });
                return { matched: false };
            }

            // A payout is an OUTGOING transfer, so only an outgoing SMS (Send Money /
            // Payment / Cash Out) can confirm it. An incoming "You have received" SMS
            // must never mark a payout complete — that was stamping the wrong TrxID
            // onto payouts.
            if (ledger.direction === 'CREDIT') {
                logger.info('Incoming (received) SMS — not matched to any payout', {
                    bkashNumber, txnId: parsed.txnId,
                });
                return { matched: false, incoming: true };
            }

            // Require a verified sent-amount before assigning a TrxID. Refusing to
            // guess (instead of blindly taking the newest PROCESSING txn) prevents a
            // stray/partial SMS from confirming the wrong payout.
            if (ledger.amount == null) {
                logger.warn('SMS had no parseable amount — refusing to guess a payout', {
                    bkashNumber, txnId: parsed.txnId,
                });
                return { matched: false, unverifiable: true };
            }

            // Match a PROCESSING payout by sent-amount AND, when the SMS names a
            // receiver, by receiver number too — so the exact transaction is confirmed.
            const amountMatches = txns.filter((t) => Math.abs(ledger.amount - Number(t.amount)) < 0.01);
            let txn = ledger.counterparty
                ? amountMatches.find((t) => t.receiver_number === ledger.counterparty)
                : null;
            if (!txn) txn = amountMatches[0] || null;

            if (!txn) {
                logger.warn('Webhook did not match any PROCESSING transaction', {
                    bkashNumber, txnId: parsed.txnId, smsAmount: ledger.amount,
                    smsReceiver: ledger.counterparty,
                    candidateAmounts: txns.map((t) => Number(t.amount)),
                });
                return { matched: false, amountMismatch: true };
            }

            // Determine final status based on SMS content
            const finalStatus = parsed.isSuccess ? 'SUCCESS' : 'FAILED';
            const errorMsg = parsed.isFailure ? 'Transaction failed per bKash SMS confirmation' : null;

            // Update transaction status (terminal → wipe encrypted PIN)
            await conn.query(
                `UPDATE transaction_queue
                 SET status = ?,
                     bkash_txn_id = ?,
                     error_message = ?,
                     completed_at = NOW(),
                     encrypted_pin = NULL
                 WHERE txn_internal_id = ?`,
                [finalStatus, parsed.txnId, errorMsg, txn.txn_internal_id]
            );

            // On success, debit the sender account balance for accurate reporting.
            if (finalStatus === 'SUCCESS') {
                await conn.query(
                    `UPDATE bkash_accounts SET balance = balance - ? WHERE bkash_number = ?`,
                    [Number(txn.amount), bkashNumber]
                );
            }

            // Release the specific device that handled this transaction back to ONLINE.
            const releaseDeviceId = txn.device_id;
            if (releaseDeviceId) {
                await conn.query(
                    `UPDATE bkash_accounts SET status = 'ONLINE' WHERE device_id = ? AND status = 'BUSY'`,
                    [releaseDeviceId]
                );
            }

            logger.info('Transaction updated via webhook', {
                txnId: txn.txn_internal_id,
                bkashTxnId: parsed.txnId,
                status: finalStatus,
                bkashNumber,
            });

            return {
                matched: true,
                txnInternalId: txn.txn_internal_id,
                bkashTxnId: parsed.txnId,
                status: finalStatus,
                bkashNumber,
                deviceId: releaseDeviceId,
            };
        });

        // Broadcast update to dashboard if matched
        if (result.matched) {
            const io = req.app.get('io');
            if (io) {
                io.to('dashboard').emit('TRANSACTION_UPDATE', {
                    txnId: result.txnInternalId,
                    status: result.status,
                    bkashTxnId: result.bkashTxnId,
                    bkashNumber: result.bkashNumber,
                });
                // Notify device status change
                io.to('dashboard').emit('DEVICE_STATUS_CHANGE', {
                    deviceId: result.deviceId,
                    bkashNumber: result.bkashNumber,
                    status: 'ONLINE',
                });
            }
        }

        return res.status(200).json({ success: true, data: result });
    } catch (error) {
        logger.error('SMS webhook processing failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Webhook processing failed.' });
    }
}

/**
 * Parse a bKash SMS message and extract transaction details.
 * @param {string} smsText - The raw SMS text
 * @returns {Object} Parsed data: { txnId, amount, phones, isSuccess, isFailure }
 */
function parseBkashSms(smsText) {
    const txnMatch = smsText.match(PATTERNS.txnId);
    const phoneMatches = smsText.match(PATTERNS.phone) || [];
    const otpMatch = smsText.match(PATTERNS.otp);
    const isSuccess = PATTERNS.success.test(smsText);
    const isFailure = PATTERNS.failure.test(smsText);

    // Extract every "Tk..." amount present in the SMS.
    const amounts = [...smsText.matchAll(PATTERNS.amount)]
        .map((m) => parseFloat(m[1].replace(/,/g, '')))
        .filter((n) => !isNaN(n));

    return {
        txnId: txnMatch ? txnMatch[1] : null,
        amount: amounts.length > 0 ? amounts[0] : null, // first amount (usually the sent amount)
        amounts,
        phones: [...new Set(phoneMatches)],
        otp: otpMatch ? otpMatch[1] : null,
        isSuccess: isSuccess || (txnMatch && !isFailure), // If we have a TxnID and no failure keyword, assume success
        isFailure,
        raw: smsText.substring(0, 200),
    };
}

module.exports = { handleSmsWebhook, parseBkashSms };
