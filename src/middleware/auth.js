/**
 * ============================================================================
 * JWT Authentication Middleware
 * ============================================================================
 * Provides:
 *   1. authenticateToken — Express middleware for REST API routes
 *   2. authenticateSocket — Socket.io handshake middleware for WebSocket auth
 *   3. authorizeRoles — Role-based access control middleware
 * ============================================================================
 */

const jwt = require('jsonwebtoken');
const logger = require('../config/logger');

const JWT_SECRET = process.env.JWT_SECRET || 'default-dev-secret';

/**
 * Express middleware: Verify JWT from Authorization header.
 * Attaches decoded user payload to `req.user`.
 */
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : null;

    if (!token) {
        return res.status(401).json({
            success: false,
            error: 'Access denied. No token provided.',
        });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (error) {
        logger.warn('Invalid JWT token attempt', {
            ip: req.ip,
            error: error.message,
        });

        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                error: 'Token expired. Please login again.',
            });
        }

        return res.status(403).json({
            success: false,
            error: 'Invalid token.',
        });
    }
}

/**
 * Socket.io middleware: Verify JWT during WebSocket handshake.
 * The token can be sent as:
 *   - socket.handshake.auth.token
 *   - socket.handshake.headers.authorization (Bearer token)
 */
function authenticateSocket(socket, next) {
    try {
        // Try auth object first, then Authorization header
        const token =
            socket.handshake.auth?.token ||
            (socket.handshake.headers.authorization?.startsWith('Bearer ')
                ? socket.handshake.headers.authorization.slice(7)
                : null);

        if (!token) {
            return next(new Error('Authentication required'));
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        socket.user = decoded;
        next();
    } catch (error) {
        logger.warn('Socket authentication failed', {
            socketId: socket.id,
            error: error.message,
        });
        next(new Error('Authentication failed'));
    }
}

/**
 * Role-based authorization middleware factory.
 * Usage: router.get('/admin', authenticateToken, authorizeRoles('ADMIN'), handler)
 *
 * @param {...string} roles - Allowed roles
 * @returns {Function} Express middleware
 */
function authorizeRoles(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            logger.warn('Unauthorized role access attempt', {
                userId: req.user?.id,
                requiredRoles: roles,
                userRole: req.user?.role,
                path: req.path,
            });
            return res.status(403).json({
                success: false,
                error: `Access denied. Required role(s): ${roles.join(', ')}`,
            });
        }
        next();
    };
}

/**
 * Generate a JWT token for a user.
 *
 * @param {Object} user - User object with id, username, role
 * @returns {string} Signed JWT token
 */
function generateToken(user) {
    return jwt.sign(
        {
            id: user.id,
            username: user.username,
            role: user.role,
        },
        JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );
}

/**
 * Generate a long-lived token for an Android agent device, so the phone does not
 * need to re-login every 24h. Same signing key/claims as a dashboard token, just
 * a far longer expiry (default 10 years).
 *
 * @param {Object} user - User object with id, username, role
 * @returns {string} Signed JWT token
 */
function generateAgentToken(user) {
    return jwt.sign(
        {
            id: user.id,
            username: user.username,
            role: user.role,
        },
        JWT_SECRET,
        { expiresIn: process.env.AGENT_TOKEN_EXPIRES_IN || '3650d' }
    );
}

module.exports = {
    authenticateToken,
    authenticateSocket,
    authorizeRoles,
    generateToken,
    generateAgentToken,
};
