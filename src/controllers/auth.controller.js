/**
 * ============================================================================
 * Authentication Controller
 * ============================================================================
 * Handles user registration and login with bcrypt password hashing and JWT.
 * ============================================================================
 */

const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { generateToken, generateAgentToken } = require('../middleware/auth');
const logger = require('../config/logger');

const SALT_ROUNDS = 12;

/**
 * POST /api/auth/register
 * Register a new user (admin-only operation).
 */
async function register(req, res) {
    try {
        const { username, password, role } = req.body;

        // --- Validation ---
        if (!username || !password) {
            return res.status(400).json({
                success: false,
                error: 'Username and password are required.',
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                error: 'Password must be at least 6 characters.',
            });
        }

        const validRoles = ['ADMIN', 'OPERATOR', 'VIEWER'];
        const userRole = role && validRoles.includes(role.toUpperCase())
            ? role.toUpperCase()
            : 'OPERATOR';

        // --- Check for existing user ---
        const [existing] = await query(
            'SELECT id FROM users WHERE username = ?',
            [username.toLowerCase().trim()]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                success: false,
                error: 'Username already exists.',
            });
        }

        // --- Hash password and insert ---
        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

        const [result] = await query(
            'INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)',
            [username.toLowerCase().trim(), passwordHash, userRole]
        );

        logger.info('New user registered', {
            userId: result.insertId,
            username: username.toLowerCase().trim(),
            role: userRole,
            registeredBy: req.user?.id,
        });

        return res.status(201).json({
            success: true,
            data: {
                id: result.insertId,
                username: username.toLowerCase().trim(),
                role: userRole,
            },
        });
    } catch (error) {
        logger.error('Registration failed', { error: error.message });
        return res.status(500).json({
            success: false,
            error: 'Internal server error during registration.',
        });
    }
}

/**
 * POST /api/auth/login
 * Authenticate user and return JWT token.
 */
async function login(req, res) {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({
                success: false,
                error: 'Username and password are required.',
            });
        }

        // --- Fetch user ---
        const [users] = await query(
            'SELECT id, username, password_hash, role, is_active FROM users WHERE username = ?',
            [username.toLowerCase().trim()]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                error: 'Invalid username or password.',
            });
        }

        const user = users[0];

        // --- Check if active ---
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                error: 'Account is deactivated. Contact administrator.',
            });
        }

        // --- Verify password ---
        const isValidPassword = await bcrypt.compare(password, user.password_hash);

        if (!isValidPassword) {
            logger.warn('Failed login attempt', {
                username: username.toLowerCase().trim(),
                ip: req.ip,
            });
            return res.status(401).json({
                success: false,
                error: 'Invalid username or password.',
            });
        }

        // --- Generate JWT ---
        const token = generateToken({
            id: user.id,
            username: user.username,
            role: user.role,
        });

        logger.info('User logged in', {
            userId: user.id,
            username: user.username,
            ip: req.ip,
        });

        return res.status(200).json({
            success: true,
            data: {
                token,
                user: {
                    id: user.id,
                    username: user.username,
                    role: user.role,
                },
            },
        });
    } catch (error) {
        logger.error('Login failed', { error: error.message });
        return res.status(500).json({
            success: false,
            error: 'Internal server error during login.',
        });
    }
}

/**
 * GET /api/auth/webhook-secret  (ADMIN only)
 * Reveals the server's WEBHOOK_SECRET so it can be entered into the Android agent.
 * The agent sends this as the `x-webhook-secret` header when forwarding SMS.
 */
async function getWebhookSecret(req, res) {
    const secret = process.env.WEBHOOK_SECRET || '';
    if (!secret) {
        return res.status(200).json({
            success: true,
            data: { secret: '', configured: false },
            message: 'No WEBHOOK_SECRET is set on the server. The webhook accepts requests without a secret — you can leave the app field blank.',
        });
    }
    logger.info('Webhook secret revealed to dashboard', { by: req.user?.id });
    return res.status(200).json({ success: true, data: { secret, configured: true } });
}

/**
 * GET /api/auth/agent-token  (ADMIN only)
 * Generates a long-lived (10-year) JWT for the Android agent to connect with,
 * so the phone doesn't need to re-login. Mirrors tools/get-token.js.
 */
async function getAgentToken(req, res) {
    const token = generateAgentToken({
        id: req.user.id,
        username: req.user.username,
        role: req.user.role,
    });
    logger.info('Agent token generated from dashboard', { by: req.user?.id });
    return res.status(200).json({ success: true, data: { token } });
}

module.exports = { register, login, getWebhookSecret, getAgentToken };
