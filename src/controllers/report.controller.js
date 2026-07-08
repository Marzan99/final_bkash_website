/**
 * ============================================================================
 * Reports Controller — Weekly / Monthly wallet SMS reporting
 * ============================================================================
 * Reads the sms_transactions ledger (populated by the SMS webhook) to produce:
 *   • GET /api/reports/stats    — headline totals (today / week / month / all)
 *   • GET /api/reports/summary  — per-period buckets (weekly or monthly)
 *   • GET /api/reports/ledger   — paginated, filterable transaction list
 *
 * Reporting time = the timestamp in the SMS (txn_time) when available, else the
 * row's created_at.
 * ============================================================================
 */

const { query } = require('../config/database');
const logger = require('../config/logger');

// The instant a transaction happened, for grouping/sorting/filtering.
const TIME_EXPR = 'COALESCE(txn_time, created_at)';

/**
 * Build a shared WHERE clause + params from query filters.
 * Supported: method, direction, account, from (YYYY-MM-DD), to (YYYY-MM-DD).
 */
function buildFilters(q) {
    const clauses = [];
    const params = [];

    if (q.method) {
        clauses.push('payment_method = ?');
        params.push(String(q.method).toUpperCase());
    }
    if (q.direction) {
        clauses.push('direction = ?');
        params.push(String(q.direction).toUpperCase());
    }
    if (q.account) {
        clauses.push('account_number = ?');
        params.push(q.account);
    }
    if (q.from) {
        clauses.push(`DATE(${TIME_EXPR}) >= ?`);
        params.push(q.from);
    }
    if (q.to) {
        clauses.push(`DATE(${TIME_EXPR}) <= ?`);
        params.push(q.to);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return { where, params };
}

/**
 * GET /api/reports/stats
 * Headline totals for dashboard cards.
 */
async function getStats(req, res) {
    try {
        const { where, params } = buildFilters(req.query);
        const [rows] = await query(
            `SELECT
                COUNT(*)                                                   AS total_txns,
                COALESCE(SUM(CASE WHEN direction='DEBIT'  THEN amount END), 0) AS total_out,
                COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount END), 0) AS total_in,
                COALESCE(SUM(fee), 0)                                       AS total_fee,
                COALESCE(SUM(CASE WHEN DATE(${TIME_EXPR}) = CURDATE() THEN amount ELSE 0 END), 0)            AS today_amount,
                COALESCE(SUM(CASE WHEN YEARWEEK(${TIME_EXPR}, 3) = YEARWEEK(CURDATE(), 3) THEN amount ELSE 0 END), 0) AS week_amount,
                COALESCE(SUM(CASE WHEN DATE_FORMAT(${TIME_EXPR}, '%Y-%m') = DATE_FORMAT(CURDATE(), '%Y-%m') THEN amount ELSE 0 END), 0) AS month_amount
             FROM sms_transactions ${where}`,
            params
        );
        return res.json({ success: true, data: rows[0] });
    } catch (error) {
        logger.error('Reports getStats failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
}

/**
 * GET /api/reports/summary?period=weekly|monthly
 * Aggregated buckets per week or month.
 */
async function getSummary(req, res) {
    try {
        const period = String(req.query.period || 'monthly').toLowerCase();
        const limit = Math.min(104, Math.max(1, parseInt(req.query.limit, 10) || 26));

        // Period key + human label.
        const periodExpr = period === 'weekly'
            ? `DATE_FORMAT(${TIME_EXPR}, '%x-W%v')`   // ISO year-week, e.g. 2026-W27
            : `DATE_FORMAT(${TIME_EXPR}, '%Y-%m')`;   // e.g. 2026-07

        const { where, params } = buildFilters(req.query);

        const [rows] = await query(
            `SELECT
                ${periodExpr}                                              AS period,
                COUNT(*)                                                   AS txn_count,
                COALESCE(SUM(CASE WHEN direction='DEBIT'  THEN amount END), 0) AS total_out,
                COALESCE(SUM(CASE WHEN direction='CREDIT' THEN amount END), 0) AS total_in,
                COALESCE(SUM(fee), 0)                                       AS total_fee,
                MIN(${TIME_EXPR})                                          AS period_start,
                MAX(${TIME_EXPR})                                          AS period_end
             FROM sms_transactions
             ${where}
             GROUP BY period
             ORDER BY period DESC
             LIMIT ?`,
            [...params, limit]
        );

        return res.json({ success: true, period, data: rows });
    } catch (error) {
        logger.error('Reports getSummary failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
}

/**
 * GET /api/reports/ledger
 * Paginated, filterable list of individual transactions.
 * Extra filter: search (matches trx_id, counterparty, or reference).
 */
async function listLedger(req, res) {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const offset = (page - 1) * limit;

        const { where, params } = buildFilters(req.query);
        let whereClause = where;
        const listParams = [...params];

        if (req.query.search) {
            const like = `%${req.query.search}%`;
            whereClause = whereClause
                ? `${whereClause} AND (trx_id LIKE ? OR counterparty LIKE ? OR reference LIKE ?)`
                : `WHERE (trx_id LIKE ? OR counterparty LIKE ? OR reference LIKE ?)`;
            listParams.push(like, like, like);
        }

        const [countRows] = await query(
            `SELECT COUNT(*) AS total FROM sms_transactions ${whereClause}`,
            listParams
        );

        const [rows] = await query(
            `SELECT id, trx_id, payment_method, direction, txn_type, amount, fee, balance,
                    counterparty, reference, account_number, device_id, txn_time, created_at
             FROM sms_transactions
             ${whereClause}
             ORDER BY ${TIME_EXPR} DESC
             LIMIT ? OFFSET ?`,
            [...listParams, limit, offset]
        );

        return res.json({
            success: true,
            data: rows,
            pagination: { page, limit, total: countRows[0].total },
        });
    } catch (error) {
        logger.error('Reports listLedger failed', { error: error.message });
        return res.status(500).json({ success: false, error: 'Internal server error.' });
    }
}

module.exports = { getStats, getSummary, listLedger };
