/**
 * ============================================================================
 * Mobile-wallet SMS Parser
 * ============================================================================
 * Extracts a structured ledger record from a wallet transaction SMS so it can
 * be stored for weekly/monthly reporting. Built for bKash formats like:
 *
 *   "Send Money Tk 10.00 to 01776558609 successful. Ref 1. Fee Tk 0.00.
 *    Balance Tk 91.13. TrxID DG29WQT9V7 at 02/07/2026 13:10"
 *
 * Also tolerant of Cash Out / Payment / Received Money variants and the
 * Nagad/Rocket wording. Every field is optional except trxId — without a
 * TrxID there is nothing to dedup on, so such SMS are not stored.
 * ============================================================================
 */

// Transaction type keywords → canonical label + money direction.
// Ordered: more specific / credit types first so "Received Money" wins over a
// bare "Money", etc.
const TYPE_RULES = [
    // Incoming (CREDIT). bKash received format: "You have received Tk X from Y".
    { re: /you have received|received\s*money|money\s*received|received\s*tk/i, type: 'Received Money', direction: 'CREDIT' },
    { re: /cash\s*in/i,                          type: 'Cash In',        direction: 'CREDIT' },
    { re: /add\s*money/i,                        type: 'Add Money',      direction: 'CREDIT' },
    // Outgoing (DEBIT).
    { re: /send\s*money/i,                       type: 'Send Money',     direction: 'DEBIT'  },
    { re: /cash\s*out/i,                         type: 'Cash Out',       direction: 'DEBIT'  },
    { re: /pay\s*bill|payment/i,                 type: 'Payment',        direction: 'DEBIT'  },
    { re: /mobile\s*recharge|recharge/i,         type: 'Mobile Recharge',direction: 'DEBIT'  },
];

/** Detect which wallet the SMS is from, using the SMS sender + body. */
function detectMethod(from = '', body = '') {
    const hay = `${from} ${body}`.toLowerCase();
    if (hay.includes('nagad')) return 'NAGAD';
    if (hay.includes('rocket') || hay.includes('dbbl')) return 'ROCKET';
    return 'BKASH';
}

/** Parse "dd/mm/yyyy HH:MM" (optionally with seconds) → MySQL DATETIME string, or null. */
function parseSmsDate(body) {
    const m = body.match(/at\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/i);
    if (!m) return null;
    const [, dd, mm, yyyy, hh, min, ss] = m;
    const p2 = (n) => String(n).padStart(2, '0');
    return `${yyyy}-${p2(mm)}-${p2(dd)} ${p2(hh)}:${p2(min)}:${p2(ss || '00')}`;
}

function toNumber(str) {
    if (str == null) return null;
    const n = parseFloat(String(str).replace(/,/g, ''));
    return isNaN(n) ? null : n;
}

/**
 * Parse a wallet SMS into a ledger record.
 * @param {string} body - The raw SMS text.
 * @param {string} [from] - The SMS sender label (e.g. "bKash", "NAGAD").
 * @returns {{
 *   trxId: string|null, paymentMethod: string, direction: string, txnType: string|null,
 *   amount: number|null, fee: number, balance: number|null, counterparty: string|null,
 *   reference: string|null, txnTime: string|null, isSuccess: boolean
 * }}
 */
function parseTransactionSms(body = '', from = '') {
    const text = String(body);

    // TrxID — bKash: "TrxID DG29WQT9V7"; also tolerate "Txn ID", "TxnID:".
    const trxMatch = text.match(/(?:Trx|Txn)\s*(?:ID|Id)[:\s]*([A-Z0-9]{6,15})/i);
    const trxId = trxMatch ? trxMatch[1].toUpperCase() : null;

    // Transaction type + direction.
    let txnType = null;
    let direction = 'OTHER';
    for (const rule of TYPE_RULES) {
        if (rule.re.test(text)) { txnType = rule.type; direction = rule.direction; break; }
    }

    // Amount = first "Tk ..." occurrence (the transacted amount in these formats).
    const amountMatch = text.match(/Tk\s*([\d,]+\.?\d*)/i);
    const amount = amountMatch ? toNumber(amountMatch[1]) : null;

    // Fee and Balance are explicitly labelled.
    const feeMatch = text.match(/Fee\s*Tk\s*([\d,]+\.?\d*)/i);
    const balanceMatch = text.match(/Balance\s*Tk\s*([\d,]+\.?\d*)/i);
    const fee = feeMatch ? (toNumber(feeMatch[1]) || 0) : 0;
    const balance = balanceMatch ? toNumber(balanceMatch[1]) : null;

    // Counterparty = the number after "to"/"from"; else the first phone number.
    let counterparty = null;
    const cpMatch = text.match(/(?:to|from)\s*(01[3-9]\d{8})/i);
    if (cpMatch) {
        counterparty = cpMatch[1];
    } else {
        const anyPhone = text.match(/01[3-9]\d{8}/);
        counterparty = anyPhone ? anyPhone[0] : null;
    }

    // Reference — "Ref 1", "Ref: 123". Stop at the next word boundary/period.
    const refMatch = text.match(/Ref(?:erence)?[:.\s]*([A-Za-z0-9]+)/i);
    const reference = refMatch ? refMatch[1] : null;

    const isFailure = /failed|unsuccessful|ব্যর্থ/i.test(text);
    const isSuccess = /successful|সফল|সম্পন্ন|completed/i.test(text) || (!!trxId && !isFailure);

    return {
        trxId,
        paymentMethod: detectMethod(from, text),
        direction,
        txnType,
        amount,
        fee,
        balance,
        counterparty,
        reference,
        txnTime: parseSmsDate(text),
        isSuccess,
    };
}

module.exports = { parseTransactionSms, detectMethod, parseSmsDate };
