require('dotenv').config();
const jwt = require('jsonwebtoken');

// Generate a long-lasting token (10 years) specifically for your Android device
// so you don't have to re-login on the phone every 24 hours.
const token = jwt.sign(
    { id: 1, username: 'admin', role: 'ADMIN' },
    process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-this-in-production',
    { expiresIn: '3650d' } 
);

console.log('\n================================================================================');
console.log('✅ YOUR ADMIN JWT TOKEN FOR ANDROID APP (Valid for 10 Years):');
console.log('================================================================================\n');
console.log(token);
console.log('\n================================================================================\n');
