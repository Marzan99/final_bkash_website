import { useState, useEffect } from 'react';
import { useSocket } from '../context/SocketContext';
import { api } from '../services/api';
import PayoutModal from '../components/PayoutModal';
import { ArrowLeftRight, Send, RefreshCw, Filter, Search } from 'lucide-react';
import toast from 'react-hot-toast';

const METHOD_META = {
  BKASH: { label: 'bKash', color: '#e2136e' },
  NAGAD: { label: 'Nagad', color: '#f7941d' },
  ROCKET: { label: 'Rocket', color: '#8c3494' },
};

export default function Transactions() {
  const { socket } = useSocket();
  const [transactions, setTransactions] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPayout, setShowPayout] = useState(false);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');

  async function loadData() {
    try {
      const params = {};
      if (filter) params.status = filter;
      if (search) params.senderBkashNumber = search;
      const [txnRes, devRes] = await Promise.all([
        api.getTransactions(params),
        api.getDevices(),
      ]);
      setTransactions(txnRes.data);
      setDevices(devRes.data);
    } catch (err) {
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [filter]);

  // Real-time updates
  useEffect(() => {
    if (!socket) return;
    socket.on('TRANSACTION_UPDATE', (data) => {
      setTransactions(prev => {
        const idx = prev.findIndex(t => t.txn_internal_id === data.txnId);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], status: data.status, bkash_txn_id: data.bkashTxnId };
          return updated;
        }
        return [{ txn_internal_id: data.txnId, status: data.status, ...data }, ...prev];
      });
    });
    return () => socket.off('TRANSACTION_UPDATE');
  }, [socket]);

  function formatDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
           d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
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

  const statuses = ['', 'PENDING', 'CLAIMED', 'PROCESSING', 'SUCCESS', 'FAILED', 'TIMEOUT'];

  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1>Transactions</h1>
          <p>{transactions.length} transactions loaded</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-secondary" onClick={loadData}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button className="btn btn-primary" onClick={() => setShowPayout(true)}>
            <Send size={16} /> New Payout
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="glass-card" style={styles.filterBar}>
        <div style={styles.filterGroup}>
          <Filter size={15} color="#6c7086" />
          <select className="input-field" style={styles.select}
            value={filter} onChange={e => setFilter(e.target.value)}>
            {statuses.map(s => (
              <option key={s} value={s}>{s || 'All Statuses'}</option>
            ))}
          </select>
        </div>
        <div style={styles.filterGroup}>
          <Search size={15} color="#6c7086" />
          <input className="input-field" style={styles.searchInput}
            placeholder="Search by sender number..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && loadData()}
          />
        </div>
      </div>

      {/* Table */}
      <div className="glass-card" style={{ overflow: 'auto', maxHeight: 'calc(100vh - 280px)' }}>
        {transactions.length === 0 ? (
          <div className="empty-state">
            <ArrowLeftRight size={48} />
            <h3>No transactions found</h3>
            <p>{filter ? `No ${filter} transactions` : 'Initiate a payout to get started'}</p>
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>TXN ID</th>
                <th>Method</th>
                <th>Sender</th>
                <th>Receiver</th>
                <th>Amount</th>
                <th>Status</th>
                <th>bKash TxnID</th>
                <th>Device</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t, i) => (
                <tr key={t.txn_internal_id} style={{ animation: `fadeInUp 0.3s ease ${i * 30}ms forwards`, opacity: 0 }}>
                  <td style={{ fontWeight: 700, color: '#cdd6f4' }}>#{t.txn_internal_id}</td>
                  <td>{renderMethod(t.payment_method)}</td>
                  <td style={{ fontFeatureSettings: '"tnum"' }}>{t.sender_bkash_number}</td>
                  <td style={{ fontFeatureSettings: '"tnum"' }}>{t.receiver_number}</td>
                  <td style={{ fontWeight: 700, color: '#f9e2af' }}>৳{Number(t.amount || 0).toLocaleString()}</td>
                  <td><span className={`badge badge-${t.status?.toLowerCase()}`}>{t.status}</span></td>
                  <td style={{ fontSize: '0.8rem', color: t.bkash_txn_id ? '#a6e3a1' : '#6c7086' }}>
                    {t.bkash_txn_id || '—'}
                  </td>
                  <td style={{ fontSize: '0.8rem' }}>{t.device_id || '—'}</td>
                  <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{formatDate(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showPayout && (
        <PayoutModal
          devices={devices}
          onClose={() => setShowPayout(false)}
          onSuccess={() => loadData()}
        />
      )}
    </div>
  );
}

const styles = {
  filterBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    padding: '14px 20px',
    marginBottom: 16,
  },
  filterGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  select: {
    padding: '8px 12px',
    fontSize: '0.85rem',
    minWidth: 160,
  },
  searchInput: {
    padding: '8px 12px',
    fontSize: '0.85rem',
    minWidth: 220,
  },
};
