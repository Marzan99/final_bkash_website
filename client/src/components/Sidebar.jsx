import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import {
  LayoutDashboard, Smartphone, ArrowLeftRight, LogOut,
  Wifi, WifiOff, Shield, BarChart3,
} from 'lucide-react';

const navItems = [
  { path: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { path: '/devices', icon: Smartphone, label: 'Devices' },
  { path: '/transactions', icon: ArrowLeftRight, label: 'Transactions' },
  { path: '/reports', icon: BarChart3, label: 'Reports' },
];

export default function Sidebar() {
  const { user, logout } = useAuth();
  const { connected } = useSocket();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <aside style={styles.sidebar}>
      {/* Brand */}
      <div style={styles.brand}>
        <div style={styles.brandIcon}>
          <span style={styles.brandLetter}>b</span>
        </div>
        <div>
          <h2 style={styles.brandTitle}>bKash Auto</h2>
          <p style={styles.brandSub}>Management System</p>
        </div>
      </div>

      {/* Navigation */}
      <nav style={styles.nav}>
        {navItems.map(({ path, icon: Icon, label }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            style={({ isActive }) => ({
              ...styles.navItem,
              ...(isActive ? styles.navItemActive : {}),
            })}
          >
            <Icon size={18} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Connection Status */}
      <div style={styles.statusBox}>
        <div style={styles.statusRow}>
          {connected ? (
            <><Wifi size={14} color="#a6e3a1" /><span style={{ color: '#a6e3a1' }}>Connected</span></>
          ) : (
            <><WifiOff size={14} color="#f38ba8" /><span style={{ color: '#f38ba8' }}>Disconnected</span></>
          )}
        </div>
      </div>

      {/* User Info + Logout */}
      <div style={styles.userBox}>
        <div style={styles.avatar}>
          <Shield size={16} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={styles.userName}>{user?.username || 'Admin'}</p>
          <p style={styles.userRole}>{user?.role || 'ADMIN'}</p>
        </div>
        <button onClick={handleLogout} style={styles.logoutBtn} title="Logout">
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );
}

const styles = {
  sidebar: {
    position: 'fixed',
    left: 0,
    top: 0,
    bottom: 0,
    width: 260,
    background: 'rgba(15, 15, 26, 0.95)',
    borderRight: '1px solid rgba(137, 180, 250, 0.08)',
    display: 'flex',
    flexDirection: 'column',
    padding: '20px 16px',
    zIndex: 100,
    backdropFilter: 'blur(20px)',
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '8px 8px 24px',
    borderBottom: '1px solid rgba(137, 180, 250, 0.08)',
    marginBottom: 24,
  },
  brandIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    background: 'linear-gradient(135deg, #e2136e, #c4105d)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 15px rgba(226, 19, 110, 0.3)',
  },
  brandLetter: {
    color: 'white',
    fontSize: '1.25rem',
    fontWeight: 800,
    fontStyle: 'italic',
  },
  brandTitle: {
    fontSize: '1.05rem',
    fontWeight: 700,
    color: '#fff',
    lineHeight: 1.2,
  },
  brandSub: {
    fontSize: '0.7rem',
    color: '#6c7086',
    fontWeight: 500,
  },
  nav: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    flex: 1,
  },
  navItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '11px 14px',
    borderRadius: 10,
    color: '#a6adc8',
    fontSize: '0.9rem',
    fontWeight: 500,
    textDecoration: 'none',
    transition: 'all 150ms ease',
  },
  navItemActive: {
    background: 'rgba(226, 19, 110, 0.12)',
    color: '#e2136e',
    fontWeight: 600,
  },
  statusBox: {
    padding: '12px 14px',
    borderRadius: 10,
    background: 'rgba(255,255,255,0.02)',
    marginBottom: 12,
  },
  statusRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: '0.8rem',
    fontWeight: 600,
  },
  userBox: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '12px 10px',
    borderTop: '1px solid rgba(137, 180, 250, 0.08)',
    paddingTop: 16,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 10,
    background: 'rgba(137, 180, 250, 0.1)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#89b4fa',
  },
  userName: {
    fontSize: '0.85rem',
    fontWeight: 600,
    color: '#cdd6f4',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  userRole: {
    fontSize: '0.7rem',
    color: '#6c7086',
    fontWeight: 500,
  },
  logoutBtn: {
    background: 'none',
    border: 'none',
    color: '#6c7086',
    cursor: 'pointer',
    padding: 6,
    borderRadius: 6,
    display: 'flex',
    transition: 'color 150ms',
  },
};
