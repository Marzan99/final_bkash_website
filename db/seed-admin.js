/**
 * One-time script to seed/reset the admin user with a proper bcrypt hash.
 * Run: node db/seed-admin.js
 */
require('dotenv').config();
const bcrypt = require('bcrypt');
const mysql = require('mysql2/promise');

async function seedAdmin() {
    const pool = await mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT, 10) || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'bkash_automation',
    });

    const password = 'admin123';
    const hash = await bcrypt.hash(password, 12);

    console.log('Generated bcrypt hash:', hash);

    // Upsert admin user
    await pool.query(
        `INSERT INTO users (username, password_hash, role)
         VALUES ('admin', ?, 'ADMIN')
         ON DUPLICATE KEY UPDATE password_hash = ?`,
        [hash, hash]
    );

    console.log('✅ Admin user seeded successfully');
    console.log('   Username: admin');
    console.log('   Password: admin123');

    await pool.end();
}

seedAdmin().catch((err) => {
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
});
