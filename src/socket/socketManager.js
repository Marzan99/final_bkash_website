/**
 * ============================================================================
 * Socket.io Manager — WebSocket Lifecycle & Device Routing
 * ============================================================================
 * Manages the persistent WebSocket connections from mobile device agents.
 *
 * Events:
 *   Incoming (from agents):
 *     - DEVICE_REGISTER   → Agent announces itself with deviceId + bkashNumber
 *     - PAYMENT_RESULT    → Agent reports payment completion/failure
 *     - HEARTBEAT         → Keep-alive ping from agent
 *     - disconnect         → Agent disconnected
 *
 *   Outgoing (to agents):
 *     - PROCESS_PAYMENT   → Command to initiate a bKash payment
 *     - REGISTERED        → Confirmation of successful registration
 *
 *   Dashboard:
 *     - DEVICE_STATUS_CHANGE → Broadcast device status changes
 *     - TRANSACTION_UPDATE   → Broadcast transaction state changes
 * ============================================================================
 */

const { query } = require('../config/database');
const { authenticateSocket } = require('../middleware/auth');
const logger = require('../config/logger');

// In-memory map for fast socket routing: deviceId → socketId
const deviceSocketMap = new Map();

/**
 * Initialize Socket.io event handlers.
 * @param {import('socket.io').Server} io - The Socket.io server instance
 */
function initializeSocketHandlers(io) {
    // --- Apply authentication middleware ---
    io.use(authenticateSocket);

    io.on('connection', (socket) => {
        logger.info('Socket connected', {
            socketId: socket.id,
            userId: socket.user?.id,
            role: socket.user?.role,
        });

        // Dashboard users join the 'dashboard' room for broadcasts
        if (socket.user?.role && ['ADMIN', 'OPERATOR', 'VIEWER'].includes(socket.user.role)) {
            socket.join('dashboard');
            logger.info('User joined dashboard room', { socketId: socket.id, userId: socket.user.id });
        }

        // ================================================================
        // EVENT: DEVICE_REGISTER
        // Agent phone registers itself with its deviceId and bkashNumber.
        // Updates the DB with the new socket_id and sets status ONLINE.
        // ================================================================
        socket.on('DEVICE_REGISTER', async (data) => {
            try {
                let { deviceId, bkashNumber } = data;

                if (!deviceId || !bkashNumber) {
                    socket.emit('ERROR', { message: 'deviceId and bkashNumber are required.' });
                    return;
                }

                // Clean the bkash number (remove +88, spaces, etc.)
                bkashNumber = bkashNumber.replace(/[^0-9]/g, '');
                if (bkashNumber.startsWith('880')) {
                    bkashNumber = bkashNumber.substring(2);
                }

                // Check if device_id exists
                const [existingDevice] = await query(
                    'SELECT device_id FROM bkash_accounts WHERE device_id = ?',
                    [deviceId]
                );

                if (existingDevice.length === 0) {
                    // device_id not found, check if bkash_number exists
                    const [existingBkash] = await query(
                        'SELECT device_id FROM bkash_accounts WHERE bkash_number = ?',
                        [bkashNumber]
                    );

                    if (existingBkash.length > 0) {
                        // bkash_number exists but with a different device_id. Update it to the new device_id.
                        await query(
                            `UPDATE bkash_accounts
                             SET device_id = ?, socket_id = ?, status = 'ONLINE', last_heartbeat_at = NOW()
                             WHERE bkash_number = ?`,
                            [deviceId, socket.id, bkashNumber]
                        );
                        logger.info('Device ID updated for existing bKash number', { oldDeviceId: existingBkash[0].device_id, newDeviceId: deviceId, bkashNumber });
                    } else {
                        // Completely new device and bkash number
                        await query(
                            `INSERT INTO bkash_accounts (device_id, bkash_number, status, socket_id)
                             VALUES (?, ?, 'ONLINE', ?)`,
                            [deviceId, bkashNumber, socket.id]
                        );
                        logger.info('New device auto-registered', { deviceId, bkashNumber });
                    }
                } else {
                    // Update existing device with new socket connection
                    await query(
                        `UPDATE bkash_accounts
                         SET socket_id = ?, status = 'ONLINE', bkash_number = ?, last_heartbeat_at = NOW()
                         WHERE device_id = ?`,
                        [socket.id, bkashNumber, deviceId]
                    );
                }

                // Update in-memory map
                deviceSocketMap.set(deviceId, socket.id);

                // Tag the socket with device info for disconnect handling
                socket.deviceId = deviceId;
                socket.bkashNumber = bkashNumber;

                // Join a room named after the deviceId for targeted messaging
                socket.join(`device:${deviceId}`);

                socket.emit('REGISTERED', {
                    success: true,
                    message: `Device ${deviceId} registered successfully.`,
                    deviceId,
                    bkashNumber,
                });

                // Broadcast to dashboard
                io.to('dashboard').emit('DEVICE_STATUS_CHANGE', {
                    deviceId,
                    bkashNumber,
                    status: 'ONLINE',
                    socketId: socket.id,
                });

                logger.info('Device registered', { deviceId, bkashNumber, socketId: socket.id });
            } catch (error) {
                logger.error('DEVICE_REGISTER failed', { error: error.message, socketId: socket.id });
                socket.emit('ERROR', { message: 'Registration failed. ' + error.message });
            }
        });

        // ================================================================
        // EVENT: PAYMENT_RESULT
        // Agent reports the outcome of a PROCESS_PAYMENT command.
        // ================================================================
        socket.on('PAYMENT_RESULT', async (data) => {
            try {
                const { txnInternalId, success, bkashTxnId, errorMessage } = data;

                if (!txnInternalId) {
                    socket.emit('ERROR', { message: 'txnInternalId is required.' });
                    return;
                }

                const finalStatus = success ? 'SUCCESS' : 'FAILED';

                // Update transaction (terminal state → wipe the encrypted PIN)
                await query(
                    `UPDATE transaction_queue
                     SET status = ?, bkash_txn_id = ?, error_message = ?, completed_at = NOW(), encrypted_pin = NULL
                     WHERE txn_internal_id = ?`,
                    [finalStatus, bkashTxnId || null, errorMessage || null, txnInternalId]
                );

                // Release device back to ONLINE
                if (socket.deviceId) {
                    await query(
                        `UPDATE bkash_accounts SET status = 'ONLINE' WHERE device_id = ?`,
                        [socket.deviceId]
                    );

                    io.to('dashboard').emit('DEVICE_STATUS_CHANGE', {
                        deviceId: socket.deviceId,
                        bkashNumber: socket.bkashNumber,
                        status: 'ONLINE',
                    });
                }

                // Broadcast to dashboard
                io.to('dashboard').emit('TRANSACTION_UPDATE', {
                    txnId: txnInternalId,
                    status: finalStatus,
                    bkashTxnId,
                    errorMessage,
                });

                logger.info('Payment result received', { txnInternalId, status: finalStatus, deviceId: socket.deviceId });
            } catch (error) {
                logger.error('PAYMENT_RESULT handler failed', { error: error.message });
            }
        });

        // ================================================================
        // EVENT: HEARTBEAT — Keep-alive from agent
        // ================================================================
        socket.on('HEARTBEAT', async () => {
            if (socket.deviceId) {
                await query(
                    'UPDATE bkash_accounts SET last_heartbeat_at = NOW() WHERE device_id = ?',
                    [socket.deviceId]
                ).catch((err) => logger.error('Heartbeat update failed', { error: err.message }));
            }
            socket.emit('HEARTBEAT_ACK', { timestamp: new Date().toISOString() });
        });

        // ================================================================
        // EVENT: disconnect — Clean up device state
        // ================================================================
        socket.on('disconnect', async (reason) => {
            logger.info('Socket disconnected', {
                socketId: socket.id,
                deviceId: socket.deviceId,
                reason,
            });

            if (socket.deviceId) {
                try {
                    // Mark device as OFFLINE and clear socket_id
                    await query(
                        `UPDATE bkash_accounts
                         SET status = 'OFFLINE', socket_id = NULL
                         WHERE device_id = ? AND socket_id = ?`,
                        [socket.deviceId, socket.id]
                    );

                    deviceSocketMap.delete(socket.deviceId);

                    // Broadcast to dashboard
                    io.to('dashboard').emit('DEVICE_STATUS_CHANGE', {
                        deviceId: socket.deviceId,
                        bkashNumber: socket.bkashNumber,
                        status: 'OFFLINE',
                    });

                    // Check if there's a PROCESSING transaction that will be orphaned
                    const [orphaned] = await query(
                        `SELECT txn_internal_id FROM transaction_queue
                         WHERE device_id = ? AND status = 'PROCESSING'`,
                        [socket.deviceId]
                    );

                    if (orphaned.length > 0) {
                        logger.warn('Orphaned PROCESSING transactions detected on disconnect', {
                            deviceId: socket.deviceId,
                            count: orphaned.length,
                        });
                        // The transactionWorker will handle timeout for these
                    }
                } catch (error) {
                    logger.error('Disconnect cleanup failed', { error: error.message });
                }
            }
        });
    });

    logger.info('Socket.io handlers initialized');
}

/**
 * Get the socket ID for a device from the in-memory map.
 * @param {string} deviceId
 * @returns {string|undefined}
 */
function getSocketIdForDevice(deviceId) {
    return deviceSocketMap.get(deviceId);
}

/**
 * Get the count of connected devices.
 * @returns {number}
 */
function getConnectedDeviceCount() {
    return deviceSocketMap.size;
}

module.exports = {
    initializeSocketHandlers,
    getSocketIdForDevice,
    getConnectedDeviceCount,
};
