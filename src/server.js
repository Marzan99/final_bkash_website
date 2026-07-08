/**
 * ============================================================================
 * bKash Automation Master Server — Entry Point
 * ============================================================================
 * Initializes:
 *   1. Environment configuration (dotenv)
 *   2. Express HTTP server with security middleware
 *   3. Socket.io WebSocket server
 *   4. MySQL connection pool
 *   5. REST API routes
 *   6. Background transaction worker
 *   7. Graceful shutdown handlers
 * ============================================================================
 */

require('dotenv').config();

const http = require('http');
const express = require('express');
const { Server: SocketIOServer } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const logger = require('./config/logger');
const { initializePool, closePool } = require('./config/database');
const { initializeSocketHandlers } = require('./socket/socketManager');
const { startWorker, stopWorker } = require('./workers/transactionWorker');

// --- Route imports ---
const authRoutes = require('./routes/auth.routes');
const transactionRoutes = require('./routes/transaction.routes');
const deviceRoutes = require('./routes/device.routes');
const webhookRoutes = require('./routes/webhook.routes');
const reportRoutes = require('./routes/report.routes');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// ============================================================================
// 1. Create Express App + HTTP Server
// ============================================================================
const app = express();
const server = http.createServer(app);

// ============================================================================
// 2. Socket.io Server — attached to the same HTTP server
// ============================================================================
const io = new SocketIOServer(server, {
    cors: {
        origin: NODE_ENV === 'production'
            ? process.env.ALLOWED_ORIGINS?.split(',') || []
            : '*',
        methods: ['GET', 'POST'],
        credentials: true,
    },
    // Performance tuning for 200+ agents
    pingTimeout: 60000,
    pingInterval: 25000,
    maxHttpBufferSize: 1e6, // 1MB max message size
    transports: ['websocket', 'polling'],
});

// Make io accessible in route handlers via req.app.get('io')
app.set('io', io);

// ============================================================================
// 3. Express Middleware
// ============================================================================

// Security headers
app.use(helmet({
    contentSecurityPolicy: false, // Disable for API server
}));

// CORS
app.use(cors({
    origin: NODE_ENV === 'production'
        ? process.env.ALLOWED_ORIGINS?.split(',') || []
        : '*',
    credentials: true,
}));

// Body parsers
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting — 100 requests per minute per IP
const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 100,
    message: { success: false, error: 'Too many requests. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
});
app.use('/api/', apiLimiter);

// Request logging middleware
app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
        const duration = Date.now() - start;
        if (req.path !== '/api/health') {
            logger.http(`${req.method} ${req.path}`, {
                status: res.statusCode,
                duration: `${duration}ms`,
                ip: req.ip,
            });
        }
    });
    next();
});

// ============================================================================
// 4. API Routes
// ============================================================================

// Health check (public)
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        status: 'healthy',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        environment: NODE_ENV,
    });
});

// Mount routes
app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/webhook', webhookRoutes);
app.use('/api/reports', reportRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        error: `Route ${req.method} ${req.path} not found.`,
    });
});

// Global error handler
app.use((err, req, res, next) => {
    logger.error('Unhandled error', {
        error: err.message,
        stack: err.stack,
        path: req.path,
    });
    res.status(500).json({
        success: false,
        error: NODE_ENV === 'production'
            ? 'Internal server error.'
            : err.message,
    });
});

// ============================================================================
// 5. Server Startup
// ============================================================================
async function startServer() {
    try {
        // Initialize MySQL connection pool
        logger.info('Connecting to MySQL database...');
        await initializePool();

        // Initialize Socket.io event handlers
        initializeSocketHandlers(io);

        // Start background transaction worker
        startWorker(io);

        // Start HTTP server
        server.listen(PORT, () => {
            logger.info(`
╔══════════════════════════════════════════════════════════════╗
║   bKash Automation Master Server                             ║
║   Environment: ${NODE_ENV.padEnd(43)}║
║   HTTP + WebSocket: http://localhost:${String(PORT).padEnd(24)}║
║   Health Check: http://localhost:${PORT}/api/health${' '.repeat(14)}║
╚══════════════════════════════════════════════════════════════╝
            `);
        });
    } catch (error) {
        logger.error('Failed to start server', { error: error.message });
        process.exit(1);
    }
}

// ============================================================================
// 6. Graceful Shutdown
// ============================================================================
async function gracefulShutdown(signal) {
    logger.info(`${signal} received. Starting graceful shutdown...`);

    // Stop the transaction worker
    stopWorker();

    // Close Socket.io connections
    io.close(() => {
        logger.info('Socket.io connections closed');
    });

    // Close HTTP server (stop accepting new connections)
    server.close(() => {
        logger.info('HTTP server closed');
    });

    // Close MySQL pool
    await closePool();

    logger.info('Graceful shutdown complete');
    process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', { error: error.message, stack: error.stack });
    gracefulShutdown('uncaughtException');
});
process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', { reason: String(reason) });
});

// --- Start the server ---
startServer();
