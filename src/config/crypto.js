/**
 * ============================================================================
 * PIN Encryption Utility — AES-256-GCM
 * ============================================================================
 * The bKash PIN is a highly sensitive secret. It is NEVER stored in plaintext
 * and NEVER logged. When an operator submits a payout, the PIN is encrypted at
 * rest inside transaction_queue.encrypted_pin until the transaction worker
 * dispatches the job to a device — at which point it is decrypted, sent over the
 * (authenticated) WebSocket exactly once, and the DB column is wiped.
 *
 * Format of the stored value:  <iv_hex>:<authTag_hex>:<ciphertext_hex>
 *
 * Key management:
 *   PIN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes / 256 bits).
 *   Generate one with:  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 * ============================================================================
 */

const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit nonce, recommended for GCM

/**
 * Resolve and validate the 32-byte encryption key from the environment.
 * Throws loudly at first use if misconfigured — we never fall back to a weak key.
 * @returns {Buffer} 32-byte key
 */
function getKey() {
    const hexKey = process.env.PIN_ENCRYPTION_KEY;

    if (!hexKey || hexKey.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(hexKey)) {
        throw new Error(
            'PIN_ENCRYPTION_KEY is missing or invalid. It must be a 64-char hex string ' +
            '(32 bytes). Generate one with: ' +
            'node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
        );
    }

    return Buffer.from(hexKey, 'hex');
}

/**
 * Encrypt a PIN for at-rest storage.
 * @param {string} pin - The plaintext PIN (digits only)
 * @returns {string} Encrypted payload "iv:authTag:ciphertext" (all hex)
 */
function encryptPin(pin) {
    const key = getKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

    const ciphertext = Buffer.concat([
        cipher.update(String(pin), 'utf8'),
        cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return `${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
}

/**
 * Decrypt a stored PIN payload back to plaintext.
 * @param {string} payload - The "iv:authTag:ciphertext" string from the DB
 * @returns {string} The plaintext PIN
 */
function decryptPin(payload) {
    if (!payload || typeof payload !== 'string') {
        throw new Error('Cannot decrypt an empty PIN payload.');
    }

    const [ivHex, authTagHex, ciphertextHex] = payload.split(':');
    if (!ivHex || !authTagHex || !ciphertextHex) {
        throw new Error('Malformed encrypted PIN payload.');
    }

    const key = getKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));

    const plaintext = Buffer.concat([
        decipher.update(Buffer.from(ciphertextHex, 'hex')),
        decipher.final(),
    ]);

    return plaintext.toString('utf8');
}

module.exports = { encryptPin, decryptPin };
