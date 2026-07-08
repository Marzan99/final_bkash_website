-- ============================================================================
-- Migration 003: Add sms_transactions ledger table
-- ============================================================================
-- Stores every wallet transaction confirmation SMS forwarded from the agent
-- phones, deduplicated by the wallet's TrxID. Powers weekly/monthly reports.
-- Safe to run once. For fresh installs, schema.sql already includes this table.
--
--   mysql -u root bkash_automation < db/migration-003-add-sms-transactions.sql
-- ============================================================================

USE bkash_automation;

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
    UNIQUE KEY uq_sms_trx_id (trx_id),
    KEY idx_sms_txn_time (txn_time),
    KEY idx_sms_method (payment_method),
    KEY idx_sms_account (account_number),
    KEY idx_sms_direction (direction)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Ledger of all wallet transaction SMS for weekly/monthly reporting';
