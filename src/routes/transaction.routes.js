/**
 * Transaction Routes — /api/transactions
 */
const express = require('express');
const router = express.Router();
const { initiatePayout, getTransaction, listTransactions } = require('../controllers/transaction.controller');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');

// All routes require authentication
router.use(authenticateToken);

// Initiate a payout (ADMIN and OPERATOR only)
router.post('/payout', authorizeRoles('ADMIN', 'OPERATOR'), initiatePayout);

// Get transaction by ID
router.get('/:id', getTransaction);

// List transactions with filters
router.get('/', listTransactions);

module.exports = router;
