/**
 * Webhook Routes — /api/webhook
 */
const express = require('express');
const router = express.Router();
const { handleSmsWebhook } = require('../controllers/webhook.controller');

// SMS Gateway Webhook — receives SMS payloads from Android agents
// Note: Webhook auth uses a shared secret, not JWT
router.post('/sms', (req, res, next) => {
    const webhookSecret = process.env.WEBHOOK_SECRET;

    // If a webhook secret is configured, validate it
    if (webhookSecret) {
        const providedSecret =
            req.headers['x-webhook-secret'] ||
            req.query.secret;

        if (providedSecret !== webhookSecret) {
            return res.status(401).json({
                success: false,
                error: 'Invalid webhook secret.',
            });
        }
    }

    next();
}, handleSmsWebhook);

module.exports = router;
