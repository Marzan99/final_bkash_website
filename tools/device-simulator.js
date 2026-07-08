/**
 * ============================================================================
 * bKash Device Agent Simulator
 * ============================================================================
 * Simulates an Android phone agent connecting to the master server.
 * Run: node tools/device-simulator.js
 * 
 * What it does:
 *   1. Logs in as admin to get a JWT token
 *   2. Connects via WebSocket (Socket.io)
 *   3. Registers as a device with a bKash number
 *   4. Listens for PROCESS_PAYMENT commands
 *   5. Simulates payment execution and sends back results
 *   6. Sends periodic heartbeats
 *
 * Usage:
 *   node tools/device-simulator.js                          (uses defaults)
 *   node tools/device-simulator.js DEVICE_002 01712345678   (custom device)
 * ============================================================================
 */

const { io } = require('socket.io-client');
const http = require('http');

// --- Configuration ---
const SERVER_URL = 'http://localhost:3000';
const DEVICE_ID = process.argv[2] || 'DEVICE_001';
const BKASH_NUMBER = process.argv[3] || '01712345678';
const USERNAME = 'admin';
const PASSWORD = 'admin123';
const HEARTBEAT_INTERVAL = 15000; // 15 seconds
const PAYMENT_DELAY = 3000;       // Simulate 3-second payment processing

// --- Colors for console output ---
const C = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    magenta: '\x1b[35m',
    cyan: '\x1b[36m',
    red: '\x1b[31m',
    dim: '\x1b[2m',
};

function log(color, prefix, msg) {
    const time = new Date().toLocaleTimeString();
    console.log(`${C.dim}[${time}]${C.reset} ${color}${C.bright}[${prefix}]${C.reset} ${msg}`);
}

// --- Step 1: Login to get JWT token ---
function login() {
    return new Promise((resolve, reject) => {
        const data = JSON.stringify({ username: USERNAME, password: PASSWORD });

        const req = http.request(`${SERVER_URL}/api/auth/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': data.length,
            },
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body);
                    if (parsed.success && parsed.data.token) {
                        resolve(parsed.data.token);
                    } else {
                        reject(new Error(parsed.error || 'Login failed'));
                    }
                } catch (e) {
                    reject(e);
                }
            });
        });

        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

// --- Step 2: Connect and run the agent ---
async function startAgent() {
    console.log('');
    console.log(`${C.magenta}${C.bright}╔═══════════════════════════════════════════════════╗${C.reset}`);
    console.log(`${C.magenta}${C.bright}║   bKash Device Agent Simulator                    ║${C.reset}`);
    console.log(`${C.magenta}${C.bright}║   Device ID:    ${DEVICE_ID.padEnd(33)}║${C.reset}`);
    console.log(`${C.magenta}${C.bright}║   bKash Number: ${BKASH_NUMBER.padEnd(33)}║${C.reset}`);
    console.log(`${C.magenta}${C.bright}╚═══════════════════════════════════════════════════╝${C.reset}`);
    console.log('');

    // Get JWT token
    log(C.blue, 'AUTH', 'Logging in to master server...');
    let token;
    try {
        token = await login();
        log(C.green, 'AUTH', '✅ Login successful, JWT token received');
    } catch (err) {
        log(C.red, 'AUTH', `❌ Login failed: ${err.message}`);
        log(C.yellow, 'TIP', 'Make sure the server is running and admin user is seeded.');
        log(C.yellow, 'TIP', 'Run: node db/seed-admin.js');
        process.exit(1);
    }

    // Connect Socket.io
    log(C.blue, 'SOCKET', `Connecting to ${SERVER_URL}...`);

    const socket = io(SERVER_URL, {
        auth: { token },
        transports: ['websocket'],
        reconnection: true,
        reconnectionDelay: 2000,
    });

    // --- Connection Events ---
    socket.on('connect', () => {
        log(C.green, 'SOCKET', `✅ Connected! Socket ID: ${socket.id}`);

        // Register as a device
        log(C.blue, 'REGISTER', `Registering as ${DEVICE_ID} (${BKASH_NUMBER})...`);
        socket.emit('DEVICE_REGISTER', {
            deviceId: DEVICE_ID,
            bkashNumber: BKASH_NUMBER,
        });
    });

    socket.on('REGISTERED', (data) => {
        log(C.green, 'REGISTER', `✅ ${data.message}`);
        log(C.cyan, 'STATUS', '📱 Device is ONLINE and ready to process payments');
        console.log('');
        log(C.dim, 'INFO', 'Waiting for PROCESS_PAYMENT commands...');
        log(C.dim, 'INFO', 'Press Ctrl+C to disconnect and go OFFLINE');
        console.log('');
    });

    // --- Payment Processing ---
    socket.on('PROCESS_PAYMENT', async (data) => {
        console.log('');
        log(C.yellow, '💰 PAYMENT', '═══════════════════════════════════════');
        log(C.yellow, 'PAYMENT', `Received payment command!`);
        log(C.cyan, 'DETAILS', `  TXN ID:    #${data.txnInternalId}`);
        log(C.cyan, 'DETAILS', `  Method:    ${data.paymentMethod || 'BKASH'}`);
        log(C.cyan, 'DETAILS', `  Receiver:  ${data.receiverNumber}`);
        log(C.cyan, 'DETAILS', `  Amount:    ৳${Number(data.amount).toLocaleString()}`);
        log(C.cyan, 'DETAILS', `  Sender:    ${data.senderBkashNumber}`);
        log(C.cyan, 'DETAILS', `  PIN:       ${data.pin ? '•'.repeat(String(data.pin).length) + ` (received, ${String(data.pin).length} digits)` : '❌ MISSING'}`);

        // Simulate payment processing delay
        log(C.yellow, 'PROCESS', `⏳ Processing payment (${PAYMENT_DELAY / 1000}s delay)...`);

        await new Promise(resolve => setTimeout(resolve, PAYMENT_DELAY));

        // Simulate success (90% chance) or failure (10% chance)
        const isSuccess = Math.random() > 0.1;
        const fakeTxnId = isSuccess ? `TXN${Date.now().toString().slice(-8)}` : null;

        if (isSuccess) {
            log(C.green, 'RESULT', `✅ Payment successful! bKash TxnID: ${fakeTxnId}`);
        } else {
            log(C.red, 'RESULT', '❌ Payment failed (simulated failure)');
        }

        // Send result back to server
        socket.emit('PAYMENT_RESULT', {
            txnInternalId: data.txnInternalId,
            success: isSuccess,
            bkashTxnId: fakeTxnId,
            errorMessage: isSuccess ? null : 'Insufficient balance (simulated)',
        });

        log(C.green, 'RESULT', 'Result sent to master server');
        log(C.yellow, 'PAYMENT', '═══════════════════════════════════════');
        console.log('');
        log(C.cyan, 'STATUS', '📱 Device is back ONLINE, waiting for next command...');
        console.log('');
    });

    // --- Heartbeat ---
    const heartbeatTimer = setInterval(() => {
        if (socket.connected) {
            socket.emit('HEARTBEAT');
        }
    }, HEARTBEAT_INTERVAL);

    socket.on('HEARTBEAT_ACK', () => {
        // Silent heartbeat — uncomment below to see them:
        // log(C.dim, 'HEARTBEAT', '♥ ACK received');
    });

    // --- Error Handling ---
    socket.on('ERROR', (data) => {
        log(C.red, 'ERROR', data.message);
    });

    socket.on('connect_error', (err) => {
        log(C.red, 'SOCKET', `Connection error: ${err.message}`);
    });

    socket.on('disconnect', (reason) => {
        log(C.red, 'SOCKET', `Disconnected: ${reason}`);
    });

    socket.on('reconnect', (attempt) => {
        log(C.yellow, 'SOCKET', `Reconnected after ${attempt} attempts`);
    });

    // --- Graceful shutdown ---
    process.on('SIGINT', () => {
        console.log('');
        log(C.yellow, 'SHUTDOWN', 'Disconnecting agent...');
        clearInterval(heartbeatTimer);
        socket.disconnect();
        log(C.red, 'STATUS', '📱 Device is now OFFLINE');
        process.exit(0);
    });
}

// --- Run ---
startAgent();
