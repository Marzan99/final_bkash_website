-- ============================================================================
-- Migration 001: Add encrypted_pin column to transaction_queue
-- ============================================================================
-- Run this against an EXISTING database that was created before per-transaction
-- PIN support. Safe to run once. For fresh installs, schema.sql already includes
-- this column.
--
--   mysql -u root bkash_automation < db/migration-001-add-encrypted-pin.sql
-- ============================================================================

USE bkash_automation;

ALTER TABLE transaction_queue
    ADD COLUMN encrypted_pin VARCHAR(255) DEFAULT NULL
        COMMENT 'AES-256-GCM encrypted bKash PIN; wiped by worker after dispatch'
        AFTER bkash_txn_id;
