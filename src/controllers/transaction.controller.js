/**
 * ============================================================================
 * Transaction Controller — Payout with Row-Level Locking
 * ============================================================================
 */

const { executeTransaction, query } = require('../config/database');
const { encryptPin } = require('../config/crypto');
const logger = require('../config/logger');

/**
 * POST /api/transactions/payout
 * Queue a bKash payout. The transaction is enqueued as PENDING and dispatched
 * to an available device by the background transaction worker — this gives real
 * queuing so requests for a BUSY (or momentarily offline) device wait their turn
 * instead of failing outright.
 *
 * Body: { senderBkashNumber, receiverNumber, amount, pin, paymentMethod }
 * The PIN is encrypted at rest and released to the device only at dispatch time.
 */
const PAYMENT_METHODS = ['BKASH', 'NAGAD', 'ROCKET'];

async function initiatePayout(req, res) {
    try {
        const { senderBkashNumber, receiverNumber, amount, pin, paymentMethod = 'BKASH' } = req.body;
        const userId = req.user.id;

        // --- Input Validation ---
        if (!senderBkashNumber || !receiverNumber || !amount || !pin) {
            return res.status(400).json({ success: false, error: 'senderBkashNumber, receiverNumber, amount, and pin are required.' });
        }

        const method = String(paymentMethod).toUpperCase();
        if (!PAYMENT_METHODS.includes(method)) {
            return res.status(400).json({ success: false, error: `paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}.` });
        }

        const parsedAmount = parseFloat(amount);
        if (isNaN(parsedAmount) || parsedAmount < 10 || parsedAmount > 100000) {
            return res.status(400).json({ success: false, error: 'Amount must be between 10 and 100,000 BDT.' });
        }

        const phoneRegex = /^01[3-9]\d{8}$/;
        if (!phoneRegex.test(senderBkashNumber) || !phoneRegex.test(receiverNumber)) {
            return res.status(400).json({ success: false, error: 'Invalid phone number format.' });
        }

        if (senderBkashNumber === receiverNumber) {
            return res.status(400).json({ success: false, error: 'Sender and receiver cannot be the same.' });
        }

        // bKash PINs are 4–5 digits.
        if (!/^\d{4,5}$/.test(String(pin))) {
            return res.status(400).json({ success: false, error: 'PIN must be 4 or 5 digits.' });
        }

        // --- Ensure the sender bKash account is registered (FK requirement + clear error) ---
        const [accounts] = await query(
            `SELECT device_id FROM bkash_accounts WHERE bkash_number = ?`,
            [senderBkashNumber]
        );
        if (accounts.length === 0) {
            return res.status(404).json({ success: false, error: `No registered device for ${senderBkashNumber}.` });
        }

        // --- Encrypt the PIN before it ever touches the database ---
        const encryptedPin = encryptPin(String(pin));

        // --- Enqueue as PENDING; the worker will claim, lock a device, and dispatch ---
        const [txnResult] = await query(
            `INSERT INTO transaction_queue
                (sender_bkash_number, receiver_number, amount, payment_method, status, encrypted_pin, initiated_by)
             VALUES (?, ?, ?, ?, 'PENDING', ?, ?)`,
            [senderBkashNumber, receiverNumber, parsedAmount, method, encryptedPin, userId]
        );

        const txnId = txnResult.insertId;
        logger.info('Payout queued', { txnId, senderBkashNumber, amount: parsedAmount, paymentMethod: method, initiatedBy: userId });

        // Let the dashboard know a new job is waiting.
        const io = req.app.get('io');
        if (io) {
            io.to('dashboard').emit('TRANSACTION_UPDATE', {
                txnId,
                status: 'PENDING',
                senderBkashNumber,
                receiverNumber,
                amount: parsedAmount,
                paymentMethod: method,
            });
        }

        return res.status(201).json({
            success: true,
            data: {
                txnInternalId: txnId,
                status: 'PENDING',
                senderBkashNumber,
                receiverNumber,
                amount: parsedAmount,
                paymentMethod: method,
            },
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, error: error.message });
        }
        logger.error('Payout failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
}

/**
 * GET /api/transactions/:id
 */
async function getTransaction(req, res) {
    try {
        const [rows] = await query(
            `SELECT tq.*, u.username AS initiated_by_username
             FROM transaction_queue tq
             LEFT JOIN users u ON tq.initiated_by = u.id
             WHERE tq.txn_internal_id = ?`,
            [req.params.id]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, error: 'Not found.' });
        const { encrypted_pin, ...safe } = rows[0];
        return res.json({ success: true, data: safe });
    } catch (error) {
        logger.error('Get transaction failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
}

/**
 * GET /api/transactions
 * List with filtering: ?status=PENDING&senderBkashNumber=01XXXXXXXXX&page=1&limit=50
 */
async function listTransactions(req, res) {
    try {
        const { status, senderBkashNumber, page = 1, limit = 50 } = req.query;
        let sql = `SELECT tq.*, u.username AS initiated_by_username
                    FROM transaction_queue tq LEFT JOIN users u ON tq.initiated_by = u.id WHERE 1=1`;
        const params = [];

        if (status) { sql += ' AND tq.status = ?'; params.push(status.toUpperCase()); }
        if (senderBkashNumber) { sql += ' AND tq.sender_bkash_number = ?'; params.push(senderBkashNumber); }

        const offset = (Math.max(1, parseInt(page)) - 1) * Math.min(100, parseInt(limit));
        sql += ' ORDER BY tq.created_at DESC LIMIT ? OFFSET ?';
        params.push(Math.min(100, parseInt(limit)), offset);

        const [rows] = await query(sql, params);
        const safeRows = rows.map(({ encrypted_pin, ...rest }) => rest);
        return res.json({ success: true, data: safeRows });
    } catch (error) {
        logger.error('List transactions failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
}

module.exports = { initiatePayout, getTransaction, listTransactions };
