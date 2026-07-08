import { useState, useEffect } from 'react';
import { useSocket } from '../context/SocketContext';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Smartphone, RefreshCw, Wifi, WifiOff, Clock, CircleDot, KeyRound, Copy, Check, Ticket } from 'lucide-react';
import toast from 'react-hot-toast';

export default function Devices() {
  const { socket } = useSocket();
  const { user } = useAuth();
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [secret, setSecret] = useState(null);
  const [token, setToken] = useState(null);
  const [credLoading, setCredLoading] = useState('');
  const [copied, setCopied] = useState('');

  async function revealSecret() {
    setCredLoading('secret');
    try {
      const res = await api.getWebhookSecret();
      setSecret(res.data.secret || '');
      if (!res.data.configured) toast('No webhook secret set on server — leave the app field blank.', { icon: 'ℹ️' });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCredLoading('');
    }
  }

  async function genToken() {
    setCredLoading('token');
    try {
      const res = await api.getAgentToken();
      setToken(res.data.token);
      toast.success('Agent token generated (valid 10 years)');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCredLoading('');
    }
  }

  async function copyValue(value, which) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      setTimeout(() => setCopied(''), 1500);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Copy failed — select and copy manually');
    }
  }

  async function loadDevices() {
    try {
      const res = await api.getDevices();
      setDevices(res.data);
    } catch (err) {
      toast.error('Failed to load devices');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadDevices(); }, []);

  // Real-time updates
  useEffect(() => {
    if (!socket) return;
    socket.on('DEVICE_STATUS_CHANGE', (data) => {
      setDevices(prev => prev.map(d =>
        (d.device_id === data.deviceId || d.bkash_number === data.bkashNumber)
          ? { ...d, status: data.status, socket_id: data.socketId || d.socket_id }
          : d
      ));
    });
    
    socket.on('OTP_RECEIVED', (data) => {
      toast.success(`OTP Received from ${data.bkashNumber}:\n${data.otp}`, {
        duration: 8000,
        icon: '🔑',
      });
    });

    return () => {
      socket.off('DEVICE_STATUS_CHANGE');
      socket.off('OTP_RECEIVED');
    };
  }, [socket]);

  async function toggleStatus(device) {
    if (user?.role !== 'ADMIN') return toast.error('Admin only');
    const newStatus = device.status === 'ONLINE' ? 'OFFLINE' : 'ONLINE';
    try {
      await api.updateDeviceStatus(device.device_id, newStatus);
      toast.success(`${device.bkash_number} → ${newStatus}`);
      setDevices(prev => prev.map(d =>
        d.device_id === device.device_id ? { ...d, status: newStatus } : d
      ));
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function requestOtp(device) {
    if (user?.role !== 'ADMIN') return toast.error('Admin only');
    try {
      await api.requestOtp(device.device_id);
      toast.success(`Requested OTP from ${device.bkash_number}. Please wait for SMS...`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  function getStatusIcon(status) {
    switch (status) {
      case 'ONLINE': return <Wifi size={16} color="#a6e3a1" />;
      case 'BUSY': return <CircleDot size={16} color="#f9e2af" />;
      default: return <WifiOff size={16} color="#6c7086" />;
    }
  }

  function timeAgo(ts) {
    if (!ts) return 'Never';
    const diff = Date.now() - new Date(ts).getTime();
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    return `${Math.floor(diff / 3600000)}h ago`;
  }

  const online = devices.filter(d => d.status === 'ONLINE').length;
  const busy = devices.filter(d => d.status === 'BUSY').length;
  const offline = devices.filter(d => d.status === 'OFFLINE').length;

  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1>Device Fleet</h1>
          <p>{devices.length} registered devices — {online} online, {busy} busy, {offline} offline</p>
        </div>
        <button className="btn btn-secondary" onClick={loadDevices}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      {/* Agent Setup — credentials for the Android app (admin only) */}
      {user?.role === 'ADMIN' && (
        <div className="glass-card" style={styles.setupCard}>
          <div style={styles.setupHead}>
            <h3 style={styles.setupTitle}><KeyRound size={18} /> Agent Setup</h3>
            <p style={styles.setupSub}>Get the credentials to paste into the Android agent app.</p>
          </div>

          <div style={styles.credRow}>
            <button className="btn btn-secondary" style={styles.credBtn}
              onClick={revealSecret} disabled={credLoading === 'secret'}>
              <KeyRound size={15} /> {credLoading === 'secret' ? 'Loading...' : 'Show Webhook Secret'}
            </button>
            {secret !== null && (
              <div style={styles.credValueWrap}>
                <code style={styles.credValue}>{secret || '(no secret set — leave app field blank)'}</code>
                {secret && (
                  <button style={styles.copyBtn} title="Copy" onClick={() => copyValue(secret, 'secret')}>
                    {copied === 'secret' ? <Check size={15} color="#a6e3a1" /> : <Copy size={15} />}
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={styles.credRow}>
            <button className="btn btn-secondary" style={styles.credBtn}
              onClick={genToken} disabled={credLoading === 'token'}>
              <Ticket size={15} /> {credLoading === 'token' ? 'Generating...' : 'Generate Agent Token'}
            </button>
            {token !== null && (
              <div style={styles.credValueWrap}>
                <code style={{ ...styles.credValue, ...styles.credValueMono }}>{token}</code>
                <button style={styles.copyBtn} title="Copy" onClick={() => copyValue(token, 'token')}>
                  {copied === 'token' ? <Check size={15} color="#a6e3a1" /> : <Copy size={15} />}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Summary bar */}
      <div style={styles.summaryBar} className="stagger-children">
        <div style={{ ...styles.summaryItem, borderColor: '#a6e3a1' }}>
          <span style={{ color: '#a6e3a1', fontWeight: 800, fontSize: '1.5rem' }}>{online}</span>
          <span style={{ color: '#6c7086', fontSize: '0.8rem' }}>Online</span>
        </div>
        <div style={{ ...styles.summaryItem, borderColor: '#f9e2af' }}>
          <span style={{ color: '#f9e2af', fontWeight: 800, fontSize: '1.5rem' }}>{busy}</span>
          <span style={{ color: '#6c7086', fontSize: '0.8rem' }}>Busy</span>
        </div>
        <div style={{ ...styles.summaryItem, borderColor: '#6c7086' }}>
          <span style={{ color: '#6c7086', fontWeight: 800, fontSize: '1.5rem' }}>{offline}</span>
          <span style={{ color: '#6c7086', fontSize: '0.8rem' }}>Offline</span>
        </div>
      </div>

      {/* Devices Grid */}
      {devices.length === 0 ? (
        <div className="glass-card empty-state" style={{ padding: 60 }}>
          <Smartphone size={48} />
          <h3>No devices registered yet</h3>
          <p>Connect an Android agent to see it appear here in real-time</p>
        </div>
      ) : (
        <div style={styles.grid}>
          {devices.map((d, i) => (
            <div key={d.device_id} className="glass-card" style={{ ...styles.deviceCard, animationDelay: `${i * 50}ms` }}>
              {/* Header row */}
              <div style={styles.cardHeader}>
                <div style={styles.cardHeaderLeft}>
                  {getStatusIcon(d.status)}
                  <span className={`badge badge-${d.status?.toLowerCase()}`}>{d.status}</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {user?.role === 'ADMIN' && d.status === 'ONLINE' && (
                    <button className="btn btn-secondary btn-sm" onClick={() => requestOtp(d)}
                      style={{ fontSize: '0.7rem', padding: '4px 8px' }}>
                      Get OTP
                    </button>
                  )}
                  {user?.role === 'ADMIN' && d.status !== 'BUSY' && (
                    <button className="btn btn-ghost btn-sm" onClick={() => toggleStatus(d)}
                      style={{ fontSize: '0.7rem' }}>
                      {d.status === 'ONLINE' ? 'Set Offline' : 'Set Online'}
                    </button>
                  )}
                </div>
              </div>

              {/* bKash Number (prominent) */}
              <h3 style={styles.bkashNum}>{d.bkash_number}</h3>
              <p style={styles.deviceIdText}>{d.device_name || d.device_id}</p>

              {/* Details */}
              <div style={styles.detailGrid}>
                <div style={styles.detailItem}>
                  <span style={styles.detailLabel}>Balance</span>
                  <span style={styles.detailValue}>৳{Number(d.balance || 0).toLocaleString()}</span>
                </div>
                <div style={styles.detailItem}>
                  <span style={styles.detailLabel}>Last Heartbeat</span>
                  <span style={styles.detailValue}>{timeAgo(d.last_heartbeat_at)}</span>
                </div>
                <div style={styles.detailItem}>
                  <span style={styles.detailLabel}>Assigned To</span>
                  <span style={styles.detailValue}>{d.assigned_to || '—'}</span>
                </div>
                <div style={styles.detailItem}>
                  <span style={styles.detailLabel}>Updated</span>
                  <span style={styles.detailValue}>{timeAgo(d.updated_at)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const styles = {
  setupCard: {
    padding: '18px 22px',
    marginBottom: 20,
  },
  setupHead: {
    marginBottom: 14,
  },
  setupTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    fontSize: '1rem',
    fontWeight: 700,
    color: '#fff',
    margin: 0,
  },
  setupSub: {
    fontSize: '0.8rem',
    color: '#6c7086',
    margin: '4px 0 0',
  },
  credRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    flexWrap: 'wrap',
  },
  credBtn: {
    minWidth: 210,
    justifyContent: 'flex-start',
  },
  credValueWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 260,
    padding: '8px 12px',
    background: 'rgba(15,15,26,0.6)',
    border: '1px solid var(--border-subtle)',
    borderRadius: 8,
  },
  credValue: {
    flex: 1,
    color: '#a6e3a1',
    fontSize: '0.85rem',
    wordBreak: 'break-all',
    fontFamily: 'monospace',
  },
  credValueMono: {
    fontSize: '0.72rem',
    color: '#89b4fa',
  },
  copyBtn: {
    background: 'rgba(137,180,250,0.1)',
    border: 'none',
    borderRadius: 6,
    color: '#89b4fa',
    cursor: 'pointer',
    padding: 6,
    display: 'flex',
    flexShrink: 0,
  },
  summaryBar: {
    display: 'flex',
    gap: 16,
    marginBottom: 24,
  },
  summaryItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 4,
    padding: '16px 32px',
    borderRadius: 12,
    background: 'rgba(26, 26, 46, 0.5)',
    borderTop: '3px solid',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
    gap: 16,
  },
  deviceCard: {
    padding: 22,
    animation: 'fadeInUp 0.4s ease forwards',
    opacity: 0,
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  cardHeaderLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  bkashNum: {
    fontSize: '1.3rem',
    fontWeight: 800,
    color: '#fff',
    letterSpacing: '0.5px',
    fontFeatureSettings: '"tnum"',
    marginBottom: 4,
  },
  deviceIdText: {
    fontSize: '0.78rem',
    color: '#6c7086',
    marginBottom: 16,
  },
  detailGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 10,
    paddingTop: 14,
    borderTop: '1px solid rgba(137,180,250,0.06)',
  },
  detailItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  detailLabel: {
    fontSize: '0.7rem',
    color: '#6c7086',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.3px',
  },
  detailValue: {
    fontSize: '0.85rem',
    color: '#a6adc8',
    fontWeight: 500,
  },
};
