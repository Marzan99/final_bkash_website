/**
 * ============================================================================
 * Winston Logger Configuration
 * ============================================================================
 * Structured JSON logging for production, colorized console output for dev.
 * Logs are written to:
 *   - Console (always)
 *   - logs/error.log (error level only)
 *   - logs/combined.log (all levels)
 * ============================================================================
 */

const winston = require('winston');
const path = require('path');
const fs = require('fs');

// Ensure logs directory exists
const logDir = process.env.LOG_DIR || './logs';
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
}

const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
        winston.format.errors({ stack: true }),
        winston.format.json()
    ),
    defaultMeta: { service: 'bkash-automation' },
    transports: [
        // Error-only log file
        new winston.transports.File({
            filename: path.join(logDir, 'error.log'),
            level: 'error',
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 5,
        }),
        // Combined log file (all levels)
        new winston.transports.File({
            filename: path.join(logDir, 'combined.log'),
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 10,
        }),
    ],
});

// In development, also log to console with colors
if (process.env.NODE_ENV !== 'production') {
    logger.add(
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.printf(({ timestamp, level, message, service, ...meta }) => {
                    const metaStr = Object.keys(meta).length
                        ? ` ${JSON.stringify(meta)}`
                        : '';
                    return `[${timestamp}] ${level}: ${message}${metaStr}`;
                })
            ),
        })
    );
}

module.exports = logger;
