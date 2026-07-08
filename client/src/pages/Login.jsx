import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Lock, User, ArrowRight, Zap } from 'lucide-react';
import toast from 'react-hot-toast';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      await login(username, password);
      toast.success('Welcome back!');
      navigate('/');
    } catch (err) {
      toast.error(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.page}>
      {/* Decorative orbs */}
      <div style={styles.orb1} />
      <div style={styles.orb2} />

      <div style={styles.card} className="animate-fadeInUp">
        {/* Logo */}
        <div style={styles.logoArea}>
          <div style={styles.logoIcon}>
            <span style={styles.logoLetter}>b</span>
          </div>
          <h1 style={styles.title}>bKash Automation</h1>
          <p style={styles.subtitle}>Distributed Transaction Management System</p>
        </div>

        <form onSubmit={handleSubmit} style={styles.form}>
          <div className="input-group">
            <label>Username</label>
            <div style={styles.inputWrap}>
              <User size={16} style={styles.inputIcon} />
              <input
                className="input-field"
                style={styles.input}
                placeholder="Enter username"
                value={username}
                onChange={e => setUsername(e.target.value)}
                required
                autoFocus
              />
            </div>
          </div>

          <div className="input-group">
            <label>Password</label>
            <div style={styles.inputWrap}>
              <Lock size={16} style={styles.inputIcon} />
              <input
                className="input-field"
                style={styles.input}
                type="password"
                placeholder="Enter password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <button className="btn btn-primary" type="submit" disabled={loading}
            style={styles.submitBtn}>
            {loading ? (
              <span>Authenticating...</span>
            ) : (
              <><span>Sign In</span><ArrowRight size={16} /></>
            )}
          </button>
        </form>

        <div style={styles.footer}>
          <Zap size={12} />
          <span>Enterprise-Grade Security — 256-bit Encryption</span>
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  orb1: {
    position: 'absolute',
    width: 400,
    height: 400,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(226,19,110,0.12) 0%, transparent 70%)',
    top: -100,
    right: -100,
    filter: 'blur(60px)',
  },
  orb2: {
    position: 'absolute',
    width: 350,
    height: 350,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(137,180,250,0.1) 0%, transparent 70%)',
    bottom: -80,
    left: -80,
    filter: 'blur(60px)',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    padding: '40px 36px',
    background: 'rgba(26, 26, 46, 0.85)',
    backdropFilter: 'blur(24px)',
    border: '1px solid rgba(137, 180, 250, 0.12)',
    borderRadius: 24,
    boxShadow: '0 30px 80px rgba(0,0,0,0.5), 0 0 40px rgba(226,19,110,0.08)',
    position: 'relative',
    zIndex: 1,
  },
  logoArea: {
    textAlign: 'center',
    marginBottom: 36,
  },
  logoIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    background: 'linear-gradient(135deg, #e2136e, #c4105d)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    boxShadow: '0 8px 25px rgba(226, 19, 110, 0.35)',
  },
  logoLetter: {
    color: 'white',
    fontSize: '1.6rem',
    fontWeight: 800,
    fontStyle: 'italic',
  },
  title: {
    fontSize: '1.5rem',
    fontWeight: 800,
    color: '#fff',
    letterSpacing: '-0.5px',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: '0.82rem',
    color: '#6c7086',
    fontWeight: 500,
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },
  inputWrap: {
    position: 'relative',
  },
  inputIcon: {
    position: 'absolute',
    left: 14,
    top: '50%',
    transform: 'translateY(-50%)',
    color: '#6c7086',
    pointerEvents: 'none',
  },
  input: {
    paddingLeft: 42,
    width: '100%',
  },
  submitBtn: {
    padding: '14px',
    fontSize: '0.95rem',
    marginTop: 8,
    width: '100%',
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 28,
    fontSize: '0.7rem',
    color: '#6c7086',
    fontWeight: 500,
  },
};
