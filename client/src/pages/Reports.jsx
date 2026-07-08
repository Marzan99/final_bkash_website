import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import StatsCard from '../components/StatsCard';
import {
  BarChart3, RefreshCw, Search, TrendingUp, TrendingDown,
  Receipt, Wallet, Calendar,
} from 'lucide-react';
import toast from 'react-hot-toast';

const METHOD_META = {
  BKASH: { label: 'bKash', color: '#e2136e' },
  NAGAD: { label: 'Nagad', color: '#f7941d' },
  ROCKET: { label: 'Rocket', color: '#8c3494' },
};

const money = (n) => '৳' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function periodLabel(period, granularity) {
  if (!period) return '—';
  if (granularity === 'weekly') {
    const [year, wk] = period.split('-W');
    return `Week ${wk}, ${year}`;
  }
  const [year, mon] = period.split('-');
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[parseInt(mon, 10)] || mon} ${year}`;
}

export default function Reports() {
  const [period, setPeriod] = useState('monthly');
  const [stats, setStats] = useState(null);
  const [summary, setSummary] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const filters = methodFilter ? { method: methodFilter } : {};
      const [statsRes, summaryRes, ledgerRes] = await Promise.all([
        api.getReportStats(filters),
        api.getReportSummary({ period, ...filters }),
        api.getLedger({ limit: 100, ...(search ? { search } : {}), ...filters }),
      ]);
      setStats(statsRes.data);
      setSummary(summaryRes.data);
      setLedger(ledgerRes.data);
    } catch (err) {
      toast.error('Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [period, methodFilter, search]);

  useEffect(() => { load(); }, [period, methodFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  function fmtTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
           d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  function renderMethod(m) {
    const meta = METHOD_META[String(m || 'BKASH').toUpperCase()] || METHOD_META.BKASH;
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 600, color: meta.color }}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: meta.color }} />
        {meta.label}
      </span>
    );
  }

  return (
    <div className="animate-fadeIn">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1>Reports</h1>
          <p>Weekly &amp; monthly transaction reports from wallet SMS</p>
        </div>
        <button className="btn btn-secondary" onClick={load}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      {/* Headline stats */}
      <div className="stats-grid stagger-children">
        <StatsCard icon={TrendingDown} label="Total Sent Out" value={money(stats?.total_out)} color="#f38ba8" delay={0} />
        <StatsCard icon={TrendingUp} label="Total Received" value={money(stats?.total_in)} color="#a6e3a1" delay={50} />
        <StatsCard icon={Receipt} label="Total Fees" value={money(stats?.total_fee)} color="#f9e2af" delay={100} />
        <StatsCard icon={Wallet} label="Total Transactions" value={stats?.total_txns ?? 0} color="#89b4fa" delay={150} />
      </div>

      {/* Period summary */}
      <div className="glass-card" style={styles.panel}>
        <div style={styles.panelHead}>
          <h3 style={styles.panelTitle}><Calendar size={18} /> {period === 'weekly' ? 'Weekly' : 'Monthly'} Summary</h3>
          <div style={styles.toggle}>
            <button
              onClick={() => setPeriod('weekly')}
              style={{ ...styles.toggleBtn, ...(period === 'weekly' ? styles.toggleActive : {}) }}
            >Weekly</button>
            <button
              onClick={() => setPeriod('monthly')}
              style={{ ...styles.toggleBtn, ...(period === 'monthly' ? styles.toggleActive : {}) }}
            >Monthly</button>
          </div>
        </div>

        {summary.length === 0 ? (
          <div className="empty-state">
            <BarChart3 size={40} />
            <h3>No data yet</h3>
            <p>Transaction SMS forwarded from the phone will appear here.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{period === 'weekly' ? 'Week' : 'Month'}</th>
                  <th>Transactions</th>
                  <th>Money Out</th>
                  <th>Money In</th>
                  <th>Fees</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr key={r.period}>
                    <td style={{ fontWeight: 700, color: '#cdd6f4' }}>{periodLabel(r.period, period)}</td>
                    <td>{r.txn_count}</td>
                    <td style={{ color: '#f38ba8', fontWeight: 600 }}>{money(r.total_out)}</td>
                    <td style={{ color: '#a6e3a1', fontWeight: 600 }}>{money(r.total_in)}</td>
                    <td style={{ color: '#f9e2af' }}>{money(r.total_fee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Ledger */}
      <div className="glass-card" style={{ ...styles.panel, marginTop: 16 }}>
        <div style={styles.panelHead}>
          <h3 style={styles.panelTitle}><Receipt size={18} /> Transaction Ledger</h3>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <select className="input-field" style={styles.select}
              value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)}>
              <option value="">All Wallets</option>
              <option value="BKASH">bKash</option>
              <option value="NAGAD">Nagad</option>
              <option value="ROCKET">Rocket</option>
            </select>
            <div style={styles.searchWrap}>
              <Search size={15} color="#6c7086" />
              <input className="input-field" style={styles.searchInput}
                placeholder="Search TrxID / number / ref..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && load()}
              />
            </div>
          </div>
        </div>

        {ledger.length === 0 ? (
          <div className="empty-state">
            <Receipt size={40} />
            <h3>No transactions</h3>
            <p>{loading ? 'Loading...' : 'Nothing matches your filters yet.'}</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>TrxID</th>
                  <th>Wallet</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Fee</th>
                  <th>To / From</th>
                  <th>Ref</th>
                  <th>Balance</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((t, i) => (
                  <tr key={t.id} style={{ animation: `fadeInUp 0.3s ease ${i * 20}ms forwards`, opacity: 0 }}>
                    <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{fmtTime(t.txn_time || t.created_at)}</td>
                    <td style={{ fontWeight: 700, color: '#89b4fa', fontFamily: 'monospace' }}>{t.trx_id}</td>
                    <td>{renderMethod(t.payment_method)}</td>
                    <td style={{ fontSize: '0.85rem' }}>{t.txn_type || '—'}</td>
                    <td style={{ fontWeight: 700, color: t.direction === 'CREDIT' ? '#a6e3a1' : '#f38ba8' }}>
                      {t.direction === 'CREDIT' ? '+' : '−'}{money(t.amount)}
                    </td>
                    <td style={{ fontSize: '0.85rem', color: '#f9e2af' }}>{money(t.fee)}</td>
                    <td style={{ fontFeatureSettings: '"tnum"' }}>{t.counterparty || '—'}</td>
                    <td style={{ fontSize: '0.85rem', color: '#6c7086' }}>{t.reference || '—'}</td>
                    <td style={{ fontSize: '0.85rem' }}>{t.balance != null ? money(t.balance) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const styles = {
  panel: { padding: '20px 24px', marginTop: 20 },
  panelHead: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: 16, flexWrap: 'wrap', gap: 12,
  },
  panelTitle: {
    display: 'flex', alignItems: 'center', gap: 10,
    fontSize: '1rem', fontWeight: 700, color: '#fff', margin: 0,
  },
  toggle: {
    display: 'flex', gap: 4, padding: 4,
    background: 'rgba(15,15,26,0.6)', borderRadius: 10,
    border: '1px solid var(--border-subtle)',
  },
  toggleBtn: {
    padding: '7px 18px', border: 'none', background: 'transparent',
    color: '#a6adc8', fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 600,
    borderRadius: 7, cursor: 'pointer', transition: 'all 150ms',
  },
  toggleActive: {
    background: 'linear-gradient(135deg, #e2136e, #c4105d)', color: '#fff',
    boxShadow: '0 2px 10px rgba(226,19,110,0.3)',
  },
  select: { padding: '8px 12px', fontSize: '0.85rem', minWidth: 130 },
  searchWrap: { display: 'flex', alignItems: 'center', gap: 8 },
  searchInput: { padding: '8px 12px', fontSize: '0.85rem', minWidth: 220 },
};
