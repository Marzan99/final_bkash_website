/** API Service — Centralized fetch wrapper with JWT auth */

const API_BASE = '/api';

function getToken() {
  return localStorage.getItem('bkash_token');
}

async function request(endpoint, options = {}) {
  const token = getToken();
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...options.headers,
    },
    ...options,
  };

  const res = await fetch(`${API_BASE}${endpoint}`, config);
  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }

  return data;
}

export const api = {
  // Auth
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),

  register: (username, password, role) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify({ username, password, role }) }),

  // Agent setup credentials (admin only)
  getWebhookSecret: () => request('/auth/webhook-secret'),
  getAgentToken: () => request('/auth/agent-token'),

  // Devices
  getDevices: () => request('/devices'),
  getDevice: (id) => request(`/devices/${id}`),
  updateDeviceStatus: (id, status) =>
    request(`/devices/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  requestOtp: (id) => request(`/devices/${id}/request-otp`, { method: 'POST' }),

  // Transactions
  getTransactions: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/transactions${qs ? `?${qs}` : ''}`);
  },
  getTransaction: (id) => request(`/transactions/${id}`),
  initiatePayout: (senderBkashNumber, receiverNumber, amount, pin, paymentMethod = 'bkash') =>
    request('/transactions/payout', {
      method: 'POST',
      body: JSON.stringify({ senderBkashNumber, receiverNumber, amount, pin, paymentMethod }),
    }),

  // Reports (SMS ledger)
  getReportStats: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/reports/stats${qs ? `?${qs}` : ''}`);
  },
  getReportSummary: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/reports/summary${qs ? `?${qs}` : ''}`);
  },
  getLedger: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/reports/ledger${qs ? `?${qs}` : ''}`);
  },

  // Health
  health: () => request('/health'),
};
