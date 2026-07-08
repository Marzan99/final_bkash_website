import { useState, useEffect } from 'react';
import { useSocket } from '../context/SocketContext';
import { api } from '../services/api';
import StatsCard from '../components/StatsCard';
import PayoutModal from '../components/PayoutModal';
import {
  Smartphone, ArrowLeftRight, CheckCircle2, AlertTriangle,
  TrendingUp, Send, Clock, Wifi,
} from 'lucide-react';

export default function Dashboard() {
  const { socket } = useSocket();
  const [devices, setDevices] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [showPayout, setShowPayout] = useState(false);
  const [loading, setLoading] = useState(true);

  // Fetch initial data
  useEffect(() => {
    async function load() {
      try {
        const [devRes, txnRes] = await Promise.all([
          api.getDevices(),
          api.getTransactions({ limit: 10 }),
        ]);
        setDevices(devRes.data);
        setTransactions(txnRes.data);
      } catch (err) {
        console.error('Dashboard load error:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // Real-time updates
  useEffect(() => {
    if (!socket) return;

    socket.on('DEVICE_STATUS_CHANGE', (data) => {
      setDevices(prev => prev.map(d =>
        (d.device_id === data.deviceId || d.bkash_number === data.bkashNumber)
          ? { ...d, status: data.status }
          : d
      ));
    });

    socket.on('TRANSACTION_UPDATE', (data) => {
      setTransactions(prev => {
        const exists = prev.find(t => t.txn_internal_id === data.txnId);
        if (exists) {
          return prev.map(t => t.txn_internal_id === data.txnId
            ? { ...t, status: data.status, bkash_txn_id: data.bkashTxnId }
            : t
          );
        }
        return [{ txn_internal_id: data.txnId, status: data.status, ...data }, ...prev].slice(0, 10);
      });
    });

    return () => {
      socket.off('DEVICE_STATUS_CHANGE');
      socket.off('TRANSACTION_UPDATE');
    };
  }, [socket]);

  const onlineDevices = devices.filter(d => d.status === 'ONLINE').length;
  const busyDevices = devices.filter(d => d.status === 'BUSY').length;
  const successTxns = transactions.filter(t => t.status === 'SUCCESS').length;
  const pendingTxns = transactions.filter(t => ['PENDING', 'PROCESSING', 'CLAIMED'].includes(t.status)).length;

  function getStatusBadge(status) {
    return <span className={`badge badge-${status?.toLowerCase()}`}>{status}</span>;
  }

  function formatTime(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
        <div style={{ textAlign: 'center', color: '#6c7086' }}>
          <Clock size={40} style={{ marginBottom: 12, opacity: 0.3 }} />
          <p>Loading dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fadeIn">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p>Real-time overview of all operations</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowPayout(true)}>
          <Send size={16} /> New Payout
        </button>
      </div>

      {/* Stats Cards */}
      <div className="stats-grid stagger-children">
        <StatsCard icon={Smartphone} label="Total Devices" value={devices.length}
          color="#89b4fa" delay={0} />
        <StatsCard icon={Wifi} label="Online Now" value={onlineDevices}
          color="#a6e3a1" delay={50} />
        <StatsCard icon={ArrowLeftRight} label="Active Txns" value={pendingTxns}
          color="#f9e2af" delay={100} />
        <StatsCard icon={CheckCircle2} label="Successful" value={successTxns}
          color="#a6e3a1" delay={150} />
      </div>

      {/* Two-column layout */}
      <div style={styles.grid2}>
        {/* Device Status Panel */}
        <div className="glass-card" style={styles.panel}>
          <h3 style={styles.panelTitle}>
            <Smartphone size={18} /> Device Fleet
          </h3>
          {devices.length === 0 ? (
            <div className="empty-state">
              <Smartphone size={40} />
              <h3>No devices registered</h3>
              <p>Connect Android agents to see them here</p>
            </div>
          ) : (
            <div style={styles.deviceList}>
              {devices.map(d => (
                <div key={d.device_id} style={styles.deviceRow}>
                  <div style={styles.deviceInfo}>
                    <span style={styles.deviceNumber}>{d.bkash_number}</span>
                    <span style={styles.deviceId}>{d.device_name || d.device_id}</span>
                  </div>
                  {getStatusBadge(d.status)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Transactions */}
        <div className="glass-card" style={styles.panel}>
          <h3 style={styles.panelTitle}>
            <ArrowLeftRight size={18} /> Recent Transactions
          </h3>
          {transactions.length === 0 ? (
            <div className="empty-state">
              <ArrowLeftRight size={40} />
              <h3>No transactions yet</h3>
              <p>Initiate a payout to get started</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Receiver</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map(t => (
                    <tr key={t.txn_internal_id}>
                      <td style={{ fontWeight: 600, color: '#cdd6f4' }}>#{t.txn_internal_id}</td>
                      <td>{t.receiver_number || t.receiverNumber || '—'}</td>
                      <td style={{ fontWeight: 600 }}>৳{Number(t.amount || 0).toLocaleString()}</td>
                      <td>{getStatusBadge(t.status)}</td>
                      <td>{formatTime(t.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {showPayout && (
        <PayoutModal
          devices={devices}
          onClose={() => setShowPayout(false)}
          onSuccess={() => api.getTransactions({ limit: 10 }).then(r => setTransactions(r.data))}
        />
      )}
    </div>
  );
}

const styles = {
  grid2: {
    display: 'grid',
    gridTemplateColumns: '1fr 1.5fr',
    gap: 20,
  },
  panel: {
    padding: '24px',
    maxHeight: 480,
    overflow: 'auto',
  },
  panelTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    fontSize: '1rem',
    fontWeight: 700,
    color: '#fff',
    marginBottom: 20,
    paddingBottom: 14,
    borderBottom: '1px solid rgba(137,180,250,0.08)',
  },
  deviceList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  deviceRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '10px 12px',
    borderRadius: 10,
    background: 'rgba(255,255,255,0.02)',
    transition: 'background 150ms',
  },
  deviceInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  deviceNumber: {
    fontSize: '0.9rem',
    fontWeight: 600,
    color: '#cdd6f4',
    fontFeatureSettings: '"tnum"',
  },
  deviceId: {
    fontSize: '0.75rem',
    color: '#6c7086',
  },
};
