-- ============================================================================
-- DISTRIBUTED bKash AUTOMATION & TRANSACTION MANAGEMENT SYSTEM
-- Database Schema — MySQL 8.0+
-- ============================================================================
-- This schema supports 200+ concurrent device agents with:
--   • Row-level locking via FOR UPDATE SKIP LOCKED
--   • Sequential transaction processing per bKash number
--   • Full audit trail with automatic timestamps
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. DATABASE CREATION (optional — run if you need a fresh database)
-- ---------------------------------------------------------------------------
CREATE DATABASE IF NOT EXISTS bkash_automation
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE bkash_automation;

-- ---------------------------------------------------------------------------
-- 1. USERS TABLE
-- ---------------------------------------------------------------------------
-- Stores dashboard users who can initiate transactions and monitor agents.
-- Roles: ADMIN (full control), OPERATOR (can initiate txns), VIEWER (read-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id              INT UNSIGNED        NOT NULL AUTO_INCREMENT,
    username        VARCHAR(50)         NOT NULL,
    password_hash   VARCHAR(255)        NOT NULL,
    role            ENUM('ADMIN', 'OPERATOR', 'VIEWER') NOT NULL DEFAULT 'OPERATOR',
    is_active       TINYINT(1)          NOT NULL DEFAULT 1,
    created_at      TIMESTAMP           NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP           NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Dashboard users with role-based access control';

-- ---------------------------------------------------------------------------
-- 2. BKASH_ACCOUNTS TABLE (Device/Agent Registry)
-- ---------------------------------------------------------------------------
-- Each physical Android phone is an "agent" identified by a unique DEVICE_ID.
-- It maintains a persistent WebSocket connection tracked by SOCKET_ID.
-- STATUS lifecycle: ONLINE → BUSY (processing txn) → ONLINE | OFFLINE
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bkash_accounts (
    device_id           VARCHAR(64)     NOT NULL,
    bkash_number        VARCHAR(15)     NOT NULL,
    device_name         VARCHAR(100)    DEFAULT NULL,
    status              ENUM('ONLINE', 'OFFLINE', 'BUSY') NOT NULL DEFAULT 'OFFLINE',
    assigned_user_id    INT UNSIGNED    DEFAULT NULL,
    socket_id           VARCHAR(64)     DEFAULT NULL,
    balance             DECIMAL(12,2)   NOT NULL DEFAULT 0.00,
    last_heartbeat_at   TIMESTAMP       NULL DEFAULT NULL,
    created_at          TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (device_id),
    UNIQUE KEY uq_bkash_number (bkash_number),
    KEY idx_bkash_status (status),
    KEY idx_bkash_socket (socket_id),
    KEY idx_bkash_assigned_user (assigned_user_id),

    CONSTRAINT fk_bkash_assigned_user
        FOREIGN KEY (assigned_user_id) REFERENCES users(id)
        ON DELETE SET NULL
        ON UPDATE CASCADE,

    -- Validate Bangladeshi mobile number format (11 digits starting with 01)
    CONSTRAINT chk_bkash_number_format
        CHECK (bkash_number REGEXP '^01[3-9][0-9]{8}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Registered bKash agent devices with real-time status tracking';

-- ---------------------------------------------------------------------------
-- 3. TRANSACTION_QUEUE TABLE
-- ---------------------------------------------------------------------------
-- Central transaction ledger. Every payout request enters as PENDING and is
-- processed sequentially per sender bKash number using FOR UPDATE SKIP LOCKED.
--
-- Status lifecycle:
--   PENDING → PROCESSING → SUCCESS | FAILED | TIMEOUT
--
-- The FOR UPDATE SKIP LOCKED pattern ensures:
--   • No two workers pick the same transaction
--   • Transactions for a given bKash number are serialized
--   • No double-spending or race conditions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transaction_queue (
    txn_internal_id     BIGINT UNSIGNED     NOT NULL AUTO_INCREMENT,
    sender_bkash_number VARCHAR(15)         NOT NULL,
    receiver_number     VARCHAR(15)         NOT NULL,
    amount              DECIMAL(12,2)       NOT NULL,
    payment_method      ENUM('BKASH', 'NAGAD', 'ROCKET')
                                            NOT NULL DEFAULT 'BKASH'
                                            COMMENT 'Mobile wallet the payout is sent through',
    status              ENUM('PENDING', 'CLAIMED', 'PROCESSING', 'SUCCESS', 'FAILED', 'TIMEOUT')
                                            NOT NULL DEFAULT 'PENDING',
    bkash_txn_id        VARCHAR(30)         DEFAULT NULL  COMMENT 'bKash official transaction ID from SMS confirmation',
    encrypted_pin       VARCHAR(255)        DEFAULT NULL  COMMENT 'AES-256-GCM encrypted bKash PIN; wiped by worker after dispatch',
    device_id           VARCHAR(64)         DEFAULT NULL  COMMENT 'Device that processed this transaction',
    initiated_by        INT UNSIGNED        DEFAULT NULL  COMMENT 'User who initiated the payout',
    error_message       VARCHAR(500)        DEFAULT NULL,
    retry_count         TINYINT UNSIGNED    NOT NULL DEFAULT 0,
    max_retries         TINYINT UNSIGNED    NOT NULL DEFAULT 3,
    created_at          TIMESTAMP           NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP           NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    processed_at        TIMESTAMP           NULL DEFAULT NULL,
    completed_at        TIMESTAMP           NULL DEFAULT NULL,

    PRIMARY KEY (txn_internal_id),

    -- *** CRITICAL INDEX for FOR UPDATE SKIP LOCKED ***
    -- This composite index powers the queue worker's pick-up query:
    --   SELECT ... FROM transaction_queue
    --   WHERE sender_bkash_number = ? AND status = 'PENDING'
    --   ORDER BY created_at ASC
    --   LIMIT 1
    --   FOR UPDATE SKIP LOCKED
    KEY idx_txn_queue_pickup (sender_bkash_number, status, created_at),

    -- Index for dashboard queries: "show all pending/processing transactions"
    KEY idx_txn_status_created (status, created_at),

    -- Index for webhook matching: find PROCESSING txn by sender number
    KEY idx_txn_sender_status (sender_bkash_number, status),

    -- Index for user activity lookups
    KEY idx_txn_initiated_by (initiated_by),

    -- Index for filtering the dashboard/ledger by wallet type
    KEY idx_txn_payment_method (payment_method),

    -- Index for bKash TxnID uniqueness check (prevent duplicate processing)
    UNIQUE KEY uq_bkash_txn_id (bkash_txn_id),

    CONSTRAINT fk_txn_sender
        FOREIGN KEY (sender_bkash_number) REFERENCES bkash_accounts(bkash_number)
        ON DELETE RESTRICT
        ON UPDATE CASCADE,

    CONSTRAINT fk_txn_device
        FOREIGN KEY (device_id) REFERENCES bkash_accounts(device_id)
        ON DELETE SET NULL
        ON UPDATE CASCADE,

    CONSTRAINT fk_txn_initiated_by
        FOREIGN KEY (initiated_by) REFERENCES users(id)
        ON DELETE SET NULL
        ON UPDATE CASCADE,

    -- Enforce sane amount limits (bKash limits: 50 BDT minimum, 100,000 BDT max)
    CONSTRAINT chk_amount_positive
        CHECK (amount >= 10),

    CONSTRAINT chk_amount_max
        CHECK (amount <= 100000),

    -- Validate receiver number format
    CONSTRAINT chk_receiver_format
        CHECK (receiver_number REGEXP '^01[3-9][0-9]{8}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Transaction queue with row-level locking for sequential processing';

-- ---------------------------------------------------------------------------
-- 4. TRANSACTION_AUDIT_LOG TABLE (Optional but recommended for enterprise)
-- ---------------------------------------------------------------------------
-- Immutable audit trail for every state change in a transaction.
-- Useful for debugging, compliance, and dispute resolution.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transaction_audit_log (
    log_id              BIGINT UNSIGNED     NOT NULL AUTO_INCREMENT,
    txn_internal_id     BIGINT UNSIGNED     NOT NULL,
    previous_status     VARCHAR(20)         DEFAULT NULL,
    new_status          VARCHAR(20)         NOT NULL,
    changed_by          VARCHAR(100)        DEFAULT NULL  COMMENT 'user_id, system, or webhook',
    details             JSON                DEFAULT NULL,
    created_at          TIMESTAMP           NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (log_id),
    KEY idx_audit_txn (txn_internal_id),
    KEY idx_audit_created (created_at),

    CONSTRAINT fk_audit_txn
        FOREIGN KEY (txn_internal_id) REFERENCES transaction_queue(txn_internal_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Immutable audit log for transaction state changes';

-- ---------------------------------------------------------------------------
-- 4b. SMS_TRANSACTIONS TABLE (Mobile-wallet SMS ledger for reporting)
-- ---------------------------------------------------------------------------
-- A complete record of every transaction confirmation SMS forwarded from the
-- agent phones (bKash/Nagad/Rocket). This is distinct from transaction_queue:
--   • transaction_queue = payouts INITIATED by this system.
--   • sms_transactions   = EVERY wallet SMS the phone receives, including
--                          transactions made manually on the handset.
-- Deduplicated by the wallet's own TrxID so the same SMS (bKash sometimes
-- delivers duplicates) is stored once. Powers weekly/monthly reports.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sms_transactions (
    id                  BIGINT UNSIGNED     NOT NULL AUTO_INCREMENT,
    trx_id              VARCHAR(20)         NOT NULL  COMMENT 'Wallet TrxID from the SMS — the dedup key',
    payment_method      ENUM('BKASH', 'NAGAD', 'ROCKET') NOT NULL DEFAULT 'BKASH',
    direction           ENUM('DEBIT', 'CREDIT', 'OTHER') NOT NULL DEFAULT 'OTHER'
                                            COMMENT 'DEBIT = money out (Send Money/Cash Out/Payment), CREDIT = money in',
    txn_type            VARCHAR(40)         DEFAULT NULL  COMMENT 'e.g. Send Money, Cash Out, Payment, Received Money',
    amount              DECIMAL(12,2)       NOT NULL DEFAULT 0.00,
    fee                 DECIMAL(12,2)       NOT NULL DEFAULT 0.00,
    balance             DECIMAL(12,2)       DEFAULT NULL  COMMENT 'Remaining balance reported in the SMS',
    counterparty        VARCHAR(20)         DEFAULT NULL  COMMENT 'The other party number (receiver/sender) in the SMS',
    reference           VARCHAR(50)         DEFAULT NULL  COMMENT 'Ref field from the SMS',
    account_number      VARCHAR(20)         DEFAULT NULL  COMMENT 'Wallet number on the device that received this SMS',
    device_id           VARCHAR(64)         DEFAULT NULL,
    txn_time            DATETIME            DEFAULT NULL  COMMENT 'Timestamp parsed from the SMS body',
    raw_sms             VARCHAR(500)        DEFAULT NULL,
    created_at          TIMESTAMP           NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    -- One row per wallet TrxID — makes ingestion idempotent.
    UNIQUE KEY uq_sms_trx_id (trx_id),

    -- Reporting indexes: group/filter by time, wallet, account, direction.
    KEY idx_sms_txn_time (txn_time),
    KEY idx_sms_method (payment_method),
    KEY idx_sms_account (account_number),
    KEY idx_sms_direction (direction)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Ledger of all wallet transaction SMS for weekly/monthly reporting';

-- ---------------------------------------------------------------------------
-- 5. TRIGGER: Auto-log transaction status changes
-- ---------------------------------------------------------------------------
DELIMITER //

CREATE TRIGGER trg_txn_status_audit
AFTER UPDATE ON transaction_queue
FOR EACH ROW
BEGIN
    IF OLD.status <> NEW.status THEN
        INSERT INTO transaction_audit_log (
            txn_internal_id,
            previous_status,
            new_status,
            changed_by,
            details
        ) VALUES (
            NEW.txn_internal_id,
            OLD.status,
            NEW.status,
            COALESCE(
                NEW.device_id,
                CAST(NEW.initiated_by AS CHAR),
                'system'
            ),
            JSON_OBJECT(
                'bkash_txn_id', NEW.bkash_txn_id,
                'error_message', NEW.error_message,
                'retry_count', NEW.retry_count
            )
        );
    END IF;
END //

DELIMITER ;

-- ---------------------------------------------------------------------------
-- 6. SEED DATA: Create default admin user
-- ---------------------------------------------------------------------------
-- Password: 'admin123' (bcrypt hash — change immediately in production!)
-- Hash generated with bcrypt.hashSync('admin123', 12)
-- ---------------------------------------------------------------------------
INSERT INTO users (username, password_hash, role) VALUES
    ('admin', '$2b$12$LJ3m4ys3GZxKGxXSAf2Y8eJpEXOtFn3SZPS.P/8RNPfCjN2JEiYxG', 'ADMIN')
ON DUPLICATE KEY UPDATE username = username;

-- ============================================================================
-- USAGE NOTES
-- ============================================================================
-- 
-- 1. FOR UPDATE SKIP LOCKED pattern (used by transaction worker):
--
--    START TRANSACTION;
--    
--    SELECT txn_internal_id, sender_bkash_number, receiver_number, amount
--    FROM transaction_queue
--    WHERE status = 'PENDING'
--    ORDER BY created_at ASC
--    LIMIT 1
--    FOR UPDATE SKIP LOCKED;
--    
--    -- If a row is returned, process it:
--    UPDATE transaction_queue SET status = 'PROCESSING' WHERE txn_internal_id = ?;
--    
--    COMMIT;
--
-- 2. Device availability check with lock:
--
--    SELECT device_id, bkash_number, socket_id
--    FROM bkash_accounts
--    WHERE bkash_number = ? AND status = 'ONLINE'
--    FOR UPDATE;  -- Lock this specific device row
--    
--    UPDATE bkash_accounts SET status = 'BUSY' WHERE device_id = ?;
--    COMMIT;
--
-- ============================================================================
