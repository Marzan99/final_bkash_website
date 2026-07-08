import { useState } from 'react';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../services/api';

const PAYMENT_METHODS = [
  { id: 'bkash', label: 'bKash', color: '#e2136e' },
  { id: 'nagad', label: 'Nagad', color: '#f7941d' },
  { id: 'rocket', label: 'Rocket', color: '#8c3494' },
];

export default function PayoutModal({ onClose, onSuccess, devices = [] }) {
  const [form, setForm] = useState({ paymentMethod: 'bkash', senderBkashNumber: '', receiverNumber: '', amount: '', pin: '' });
  const [loading, setLoading] = useState(false);

  const onlineDevices = devices.filter(d => d.status === 'ONLINE');
  const method = PAYMENT_METHODS.find(m => m.id === form.paymentMethod) || PAYMENT_METHODS[0];

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.initiatePayout(form.senderBkashNumber, form.receiverNumber, parseFloat(form.amount), form.pin, form.paymentMethod);
      toast.success(`Payout queued! TXN #${res.data.txnInternalId}`);
      onSuccess?.(res.data);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h2 style={{ margin: 0 }}>New Payout</h2>
          <button className="btn-ghost btn" onClick={onClose}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="input-group">
            <label>Payment Method</label>
            <div style={styles.methodSelector}>
              {PAYMENT_METHODS.map(m => {
                const selected = form.paymentMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setForm({ ...form, paymentMethod: m.id })}
                    aria-pressed={selected}
                    style={{
                      ...styles.methodBtn,
                      ...(selected ? {
                        borderColor: m.color,
                        background: `${m.color}22`,
                        color: '#fff',
                        boxShadow: `0 0 0 1px ${m.color}, 0 4px 14px ${m.color}33`,
                      } : {}),
                    }}
                  >
                    <span style={{ ...styles.methodDot, background: m.color }} />
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="input-group">
            <label>Sender {method.label} Number</label>
            {onlineDevices.length > 0 ? (
              <select
                className="input-field"
                value={form.senderBkashNumber}
                onChange={e => setForm({ ...form, senderBkashNumber: e.target.value })}
                required
              >
                <option value="">Select a device...</option>
                {onlineDevices.map(d => (
                  <option key={d.device_id} value={d.bkash_number}>
                    {d.bkash_number} ({d.device_name || d.device_id})
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="input-field"
                placeholder="01XXXXXXXXX"
                value={form.senderBkashNumber}
                onChange={e => setForm({ ...form, senderBkashNumber: e.target.value })}
                required
                pattern="^01[3-9]\d{8}$"
              />
            )}
          </div>

          <div className="input-group">
            <label>Receiver Number</label>
            <input
              className="input-field"
              placeholder="01XXXXXXXXX"
              value={form.receiverNumber}
              onChange={e => setForm({ ...form, receiverNumber: e.target.value })}
              required
              pattern="^01[3-9]\d{8}$"
            />
          </div>

          <div className="input-group">
            <label>{method.label} PIN</label>
            <input
              className="input-field"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              placeholder="••••"
              value={form.pin}
              onChange={e => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })}
              required
              pattern="^\d{4,5}$"
              maxLength={5}
              title={`4 or 5 digit ${method.label} PIN`}
            />
          </div>

          <div className="input-group">
            <label>Amount (BDT)</label>
            <input
              className="input-field"
              type="number"
              placeholder="500"
              min="10"
              max="100000"
              step="0.01"
              value={form.amount}
              onChange={e => setForm({ ...form, amount: e.target.value })}
              required
            />
          </div>

          <button className="btn btn-primary" type="submit" disabled={loading}
            style={{ marginTop: 8, padding: '14px', fontSize: '0.95rem' }}>
            {loading ? 'Processing...' : 'Initiate Payout'}
          </button>
        </form>
      </div>
    </div>
  );
}

const styles = {
  methodSelector: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: 8,
  },
  methodBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: '11px 8px',
    background: 'rgba(15, 15, 26, 0.6)',
    border: '1px solid var(--border-subtle)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-secondary)',
    fontFamily: 'inherit',
    fontSize: '0.9rem',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all var(--transition-fast)',
  },
  methodDot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    flexShrink: 0,
  },
};
