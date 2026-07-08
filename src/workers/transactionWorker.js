/**
 * ============================================================================
 * Transaction Worker — Background Queue Processor
 * ============================================================================
 * Runs on a polling interval to:
 *   1. Atomically claim PENDING transactions (MariaDB-compatible)
 *   2. Assign them to available ONLINE devices
 *   3. Emit PROCESS_PAYMENT commands to the device agents
 *   4. Handle timeouts for stale PROCESSING transactions
 *
 * Concurrency Safety (MariaDB-compatible):
 *   Uses an atomic UPDATE...LIMIT 1 pattern instead of FOR UPDATE SKIP LOCKED.
 *   The UPDATE atomically claims exactly one PENDING row, preventing any other
 *   worker or request from double-claiming. The LAST_INSERT_ID(expr) trick
 *   lets us retrieve the claimed row's ID without a race condition.
 * ============================================================================
 */

const { executeTransaction, query } = require('../config/database');
const { decryptPin } = require('../config/crypto');
const logger = require('../config/logger');

let workerInterval = null;
let ioInstance = null;
let isProcessing = false; // Guard against overlapping poll cycles

const WORKER_INTERVAL = parseInt(process.env.TXN_WORKER_INTERVAL_MS, 10) || 2000;
const TIMEOUT_MINUTES = parseInt(process.env.TXN_TIMEOUT_MINUTES, 10) || 5;

/**
 * Start the background transaction worker.
 * @param {import('socket.io').Server} io - Socket.io server for emitting events
 */
function startWorker(io) {
    ioInstance = io;

    logger.info('Transaction worker starting', {
        intervalMs: WORKER_INTERVAL,
        timeoutMinutes: TIMEOUT_MINUTES,
    });

    // Run immediately once, then on interval
    processQueue();
    handleTimeouts();

    workerInterval = setInterval(async () => {
        await processQueue();
        await handleTimeouts();
    }, WORKER_INTERVAL);
}

/**
 * Stop the background worker gracefully.
 */
function stopWorker() {
    if (workerInterval) {
        clearInterval(workerInterval);
        workerInterval = null;
        logger.info('Transaction worker stopped');
    }
}

/**
 * Process PENDING transactions from the queue.
 * Uses an atomic UPDATE + SELECT pattern safe for MariaDB.
 */
async function processQueue() {
    // Prevent overlapping executions
    if (isProcessing) return;
    isProcessing = true;

    try {
        const result = await executeTransaction(async (conn) => {
            // ============================================================
            // ATOMIC CLAIM: UPDATE one PENDING row and capture its ID.
            // The LAST_INSERT_ID(txn_internal_id) trick stores the claimed
            // row's ID in the session variable, retrievable immediately.
            // This is atomic — no two connections can claim the same row.
            // ============================================================
            const [claimResult] = await conn.query(
                `UPDATE transaction_queue
                 SET status = 'CLAIMED',
                     txn_internal_id = LAST_INSERT_ID(txn_internal_id)
                 WHERE status = 'PENDING'
                 ORDER BY created_at ASC
                 LIMIT 1`
            );

            if (claimResult.affectedRows === 0) {
                return null; // No pending transactions
            }

            // Retrieve the claimed transaction using the captured ID
            const [pending] = await conn.query(
                `SELECT txn_internal_id, sender_bkash_number, receiver_number, amount, payment_method, encrypted_pin
                 FROM transaction_queue
                 WHERE txn_internal_id = LAST_INSERT_ID()`
            );

            if (pending.length === 0) {
                return null; // No pending transactions
            }

            const txn = pending[0];

            // Find an available ONLINE device for this bKash number
            const [devices] = await conn.query(
                `SELECT device_id, socket_id
                 FROM bkash_accounts
                 WHERE bkash_number = ? AND status = 'ONLINE' AND socket_id IS NOT NULL
                 FOR UPDATE`,
                [txn.sender_bkash_number]
            );

            if (devices.length === 0) {
                // No available device — revert CLAIMED back to PENDING
                await conn.query(
                    `UPDATE transaction_queue SET status = 'PENDING' WHERE txn_internal_id = ?`,
                    [txn.txn_internal_id]
                );
                return null;
            }

            const device = devices[0];

            // Mark transaction as PROCESSING. The encrypted PIN is kept until the
            // transaction reaches a terminal state so that a timeout retry can be
            // re-dispatched; it is wiped on SUCCESS/FAILED/TIMEOUT.
            await conn.query(
                `UPDATE transaction_queue
                 SET status = 'PROCESSING', device_id = ?, processed_at = NOW()
                 WHERE txn_internal_id = ?`,
                [device.device_id, txn.txn_internal_id]
            );

            // Mark device as BUSY
            await conn.query(
                `UPDATE bkash_accounts SET status = 'BUSY' WHERE device_id = ?`,
                [device.device_id]
            );

            return {
                txnId: txn.txn_internal_id,
                socketId: device.socket_id,
                deviceId: device.device_id,
                senderBkashNumber: txn.sender_bkash_number,
                receiverNumber: txn.receiver_number,
                amount: txn.amount,
                paymentMethod: txn.payment_method,
                encryptedPin: txn.encrypted_pin,
            };
        });

        if (result && ioInstance) {
            // Decrypt the PIN only in-memory, at the moment of dispatch.
            let pin = null;
            try {
                if (result.encryptedPin) pin = decryptPin(result.encryptedPin);
            } catch (err) {
                logger.error('Failed to decrypt PIN for dispatch — failing transaction', {
                    txnId: result.txnId,
                });
                // Fail the transaction and release the device rather than dispatch without a PIN.
                await query(
                    `UPDATE transaction_queue
                     SET status = 'FAILED', error_message = 'PIN decryption failed', completed_at = NOW()
                     WHERE txn_internal_id = ?`,
                    [result.txnId]
                );
                await query(
                    `UPDATE bkash_accounts SET status = 'ONLINE' WHERE device_id = ? AND status = 'BUSY'`,
                    [result.deviceId]
                );
                ioInstance.to('dashboard').emit('TRANSACTION_UPDATE', { txnId: result.txnId, status: 'FAILED' });
                return;
            }

            // Emit payment command to device (PIN travels over the authenticated socket only)
            ioInstance.to(result.socketId).emit('PROCESS_PAYMENT', {
                txnInternalId: result.txnId,
                receiverNumber: result.receiverNumber,
                amount: result.amount,
                senderBkashNumber: result.senderBkashNumber,
                paymentMethod: result.paymentMethod,
                pin,
            });

            ioInstance.to('dashboard').emit('TRANSACTION_UPDATE', {
                txnId: result.txnId,
                status: 'PROCESSING',
                deviceId: result.deviceId,
            });

            logger.info('Worker dispatched transaction', {
                txnId: result.txnId,
                deviceId: result.deviceId,
            });
        }
    } catch (error) {
        logger.error('Transaction worker processQueue error', { error: error.message });
    } finally {
        isProcessing = false;
    }
}

/**
 * Handle timed-out PROCESSING transactions.
 * If a transaction has been PROCESSING for longer than TIMEOUT_MINUTES,
 * mark it as TIMEOUT and release the device.
 */
async function handleTimeouts() {
    try {
        const [stale] = await query(
            `SELECT txn_internal_id, device_id, sender_bkash_number
             FROM transaction_queue
             WHERE status = 'PROCESSING'
               AND processed_at < DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
            [TIMEOUT_MINUTES]
        );

        for (const txn of stale) {
            // No auto-retry for payouts: re-dispatching a timed-out transaction risks
            // double-sending real money if the first attempt partially went through.
            // A timeout is terminal; an operator reviews and re-initiates manually.
            const newStatus = 'TIMEOUT';

            await query(
                `UPDATE transaction_queue
                 SET status = ?,
                     error_message = ?,
                     completed_at = NOW(),
                     encrypted_pin = NULL
                 WHERE txn_internal_id = ?`,
                [newStatus, `Timeout after ${TIMEOUT_MINUTES} min`, txn.txn_internal_id]
            );

            // Release the device if it's still marked BUSY
            if (txn.device_id) {
                await query(
                    `UPDATE bkash_accounts SET status = 'ONLINE'
                     WHERE device_id = ? AND status = 'BUSY'`,
                    [txn.device_id]
                );
            }

            logger.warn('Transaction timeout handled', {
                txnId: txn.txn_internal_id,
                newStatus,
                deviceId: txn.device_id,
            });

            if (ioInstance) {
                ioInstance.to('dashboard').emit('TRANSACTION_UPDATE', {
                    txnId: txn.txn_internal_id,
                    status: newStatus,
                });
                if (txn.device_id) {
                    ioInstance.to('dashboard').emit('DEVICE_STATUS_CHANGE', {
                        deviceId: txn.device_id,
                        status: 'ONLINE',
                    });
                }
            }
        }
    } catch (error) {
        logger.error('Timeout handler error', { error: error.message });
    }
}

module.exports = { startWorker, stopWorker };
