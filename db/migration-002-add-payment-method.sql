-- ============================================================================
-- Migration 002: Add payment_method column to transaction_queue
-- ============================================================================
-- Run this against an EXISTING database that was created before multi-wallet
-- support (bKash / Nagad / Rocket). Safe to run once. For fresh installs,
-- schema.sql already includes this column.
--
--   mysql -u root bkash_automation < db/migration-002-add-payment-method.sql
-- ============================================================================

USE bkash_automation;

ALTER TABLE transaction_queue
    ADD COLUMN payment_method ENUM('BKASH', 'NAGAD', 'ROCKET')
        NOT NULL DEFAULT 'BKASH'
        COMMENT 'Mobile wallet the payout is sent through'
        AFTER amount,
    ADD KEY idx_txn_payment_method (payment_method);
