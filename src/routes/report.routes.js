/**
 * Report Routes — /api/reports
 */
const express = require('express');
const router = express.Router();
const { getStats, getSummary, listLedger } = require('../controllers/report.controller');
const { authenticateToken } = require('../middleware/auth');

// All report routes require a valid dashboard JWT.
router.use(authenticateToken);

router.get('/stats', getStats);       // headline totals
router.get('/summary', getSummary);   // weekly/monthly buckets
router.get('/ledger', listLedger);    // paginated transaction list

module.exports = router;
