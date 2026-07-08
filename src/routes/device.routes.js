/**
 * Device Routes — /api/devices
 */
const express = require('express');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { query } = require('../config/database');
const logger = require('../config/logger');

router.use(authenticateToken);

/**
 * GET /api/devices — List all registered devices with status
 */
router.get('/', async (req, res) => {
    try {
        const [rows] = await query(
            `SELECT ba.device_id, ba.bkash_number, ba.device_name, ba.status,
                    ba.balance, ba.socket_id, ba.last_heartbeat_at, ba.updated_at,
                    u.username AS assigned_to
             FROM bkash_accounts ba
             LEFT JOIN users u ON ba.assigned_user_id = u.id
             ORDER BY ba.status ASC, ba.updated_at DESC`
        );
        return res.json({ success: true, data: rows });
    } catch (error) {
        logger.error('List devices failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
});

/**
 * GET /api/devices/:deviceId — Single device details with recent transactions
 */
router.get('/:deviceId', async (req, res) => {
    try {
        const [devices] = await query(
            'SELECT * FROM bkash_accounts WHERE device_id = ?',
            [req.params.deviceId]
        );
        if (devices.length === 0) {
            return res.status(404).json({ success: false, error: 'Device not found.' });
        }

        const [recentTxns] = await query(
            `SELECT txn_internal_id, receiver_number, amount, status, bkash_txn_id, created_at
             FROM transaction_queue
             WHERE device_id = ?
             ORDER BY created_at DESC LIMIT 10`,
            [req.params.deviceId]
        );

        return res.json({
            success: true,
            data: { ...devices[0], recentTransactions: recentTxns },
        });
    } catch (error) {
        logger.error('Get device failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
});

/**
 * PATCH /api/devices/:deviceId/status — Manual status override (admin only)
 */
router.patch('/:deviceId/status', authorizeRoles('ADMIN'), async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['ONLINE', 'OFFLINE', 'BUSY'];

        if (!status || !validStatuses.includes(status.toUpperCase())) {
            return res.status(400).json({
                success: false,
                error: `Status must be one of: ${validStatuses.join(', ')}`,
            });
        }

        const [result] = await query(
            'UPDATE bkash_accounts SET status = ? WHERE device_id = ?',
            [status.toUpperCase(), req.params.deviceId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, error: 'Device not found.' });
        }

        // Broadcast status change
        const io = req.app.get('io');
        if (io) {
            io.to('dashboard').emit('DEVICE_STATUS_CHANGE', {
                deviceId: req.params.deviceId,
                status: status.toUpperCase(),
            });
        }

        logger.info('Device status manually updated', {
            deviceId: req.params.deviceId,
            status: status.toUpperCase(),
            by: req.user.id,
        });

        return res.json({ success: true, message: 'Status updated.' });
    } catch (error) {
        logger.error('Update device status failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
});

/**
 * POST /api/devices/:deviceId/request-otp — Request OTP from a device
 */
router.post('/:deviceId/request-otp', authorizeRoles('ADMIN'), async (req, res) => {
    try {
        const [devices] = await query(
            'SELECT socket_id, status FROM bkash_accounts WHERE device_id = ?',
            [req.params.deviceId]
        );

        if (devices.length === 0) {
            return res.status(404).json({ success: false, error: 'Device not found.' });
        }

        const device = devices[0];
        if (device.status !== 'ONLINE' || !device.socket_id) {
            return res.status(400).json({ success: false, error: 'Device must be ONLINE to request OTP.' });
        }

        const io = req.app.get('io');
        if (io) {
            io.to(device.socket_id).emit('REQUEST_OTP', {
                deviceId: req.params.deviceId,
                timestamp: new Date().toISOString()
            });
        }

        logger.info('OTP request sent to device', { deviceId: req.params.deviceId, by: req.user.id });

        return res.json({ success: true, message: 'OTP request sent to device.' });
    } catch (error) {
        logger.error('Request OTP failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
});

module.exports = router;
