/**
 * ============================================================================
 * MySQL Connection Pool Configuration
 * ============================================================================
 * Uses mysql2/promise for async/await support with connection pooling.
 * Pool is shared across the entire application via singleton pattern.
 *
 * Key settings:
 *   - waitForConnections: true  → queues requests when pool is exhausted
 *   - connectionLimit: 20       → max concurrent connections (tune for 200+ agents)
 *   - queueLimit: 0             → unlimited queue (never reject connections)
 * ============================================================================
 */

const mysql = require('mysql2/promise');
const logger = require('./logger');

let pool = null;

/**
 * Initialize the MySQL connection pool.
 * Call this once during server startup.
 */
async function initializePool() {
    if (pool) {
        logger.warn('MySQL pool already initialized — skipping');
        return pool;
    }

    try {
        pool = mysql.createPool({
            host: process.env.DB_HOST || 'localhost',
            port: parseInt(process.env.DB_PORT, 10) || 3306,
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            database: process.env.DB_NAME || 'bkash_automation',
            waitForConnections: true,
            connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT, 10) || 20,
            queueLimit: 0,
            // Enable support for multiple statements (needed for some operations)
            multipleStatements: false,
            // Timezone handling
            timezone: '+06:00',
            // Auto-cast DECIMAL to JS number
            decimalNumbers: true,
            // Connection keep-alive
            enableKeepAlive: true,
            keepAliveInitialDelay: 30000,
        });

        // Verify the pool by getting and releasing a test connection
        const testConn = await pool.getConnection();
        const [rows] = await testConn.query('SELECT 1 AS health');
        testConn.release();

        logger.info('✅ MySQL connection pool initialized successfully', {
            host: process.env.DB_HOST || 'localhost',
            database: process.env.DB_NAME || 'bkash_automation',
            connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT, 10) || 20,
        });

        return pool;
    } catch (error) {
        logger.error('❌ Failed to initialize MySQL connection pool', {
            error: error.message,
            code: error.code,
        });
        throw error;
    }
}

/**
 * Get the active connection pool.
 * Throws if pool hasn't been initialized.
 */
function getPool() {
    if (!pool) {
        throw new Error('MySQL pool not initialized. Call initializePool() first.');
    }
    return pool;
}

/**
 * Execute a query using a connection from the pool.
 * Automatically acquires and releases the connection.
 *
 * @param {string} sql - The SQL query string
 * @param {Array} params - Parameterized query values
 * @returns {Promise<Array>} [rows, fields]
 */
async function query(sql, params = []) {
    const db = getPool();
    try {
        const result = await db.query(sql, params);
        return result;
    } catch (error) {
        logger.error('Database query failed', {
            sql: sql.substring(0, 200),
            error: error.message,
        });
        throw error;
    }
}

/**
 * Execute operations within a database transaction.
 * Handles BEGIN, COMMIT, and ROLLBACK automatically.
 *
 * @param {Function} callback - async function receiving the connection object
 * @returns {Promise<*>} Result of the callback
 *
 * @example
 *   const result = await executeTransaction(async (conn) => {
 *       const [rows] = await conn.query('SELECT ... FOR UPDATE SKIP LOCKED');
 *       await conn.query('UPDATE ...', [value]);
 *       return rows;
 *   });
 */
async function executeTransaction(callback) {
    const db = getPool();
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();
        const result = await callback(connection);
        await connection.commit();
        return result;
    } catch (error) {
        await connection.rollback();
        logger.error('Transaction rolled back', { error: error.message });
        throw error;
    } finally {
        connection.release();
    }
}

/**
 * Gracefully close the connection pool.
 * Call this during server shutdown.
 */
async function closePool() {
    if (pool) {
        await pool.end();
        pool = null;
        logger.info('MySQL connection pool closed');
    }
}

module.exports = {
    initializePool,
    getPool,
    query,
    executeTransaction,
    closePool,
};
