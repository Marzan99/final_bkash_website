/**
 * Auth Routes — /api/auth
 */
const express = require('express');
const router = express.Router();
const { register, login, getWebhookSecret, getAgentToken } = require('../controllers/auth.controller');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');

// Public: Login
router.post('/login', login);

// Protected: Register new users (admin only)
router.post('/register', authenticateToken, authorizeRoles('ADMIN'), register);

// Protected: Agent setup credentials (admin only)
router.get('/webhook-secret', authenticateToken, authorizeRoles('ADMIN'), getWebhookSecret);
router.get('/agent-token', authenticateToken, authorizeRoles('ADMIN'), getAgentToken);

module.exports = router;
