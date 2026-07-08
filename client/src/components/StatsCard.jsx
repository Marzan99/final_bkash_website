export default function StatsCard({ icon: Icon, label, value, change, color = '#89b4fa', delay = 0 }) {
  return (
    <div className="glass-card" style={{ ...styles.card, animationDelay: `${delay}ms` }}>
      <div style={{ ...styles.iconBox, background: `${color}15`, color }}>
        <Icon size={22} />
      </div>
      <div>
        <p style={styles.label}>{label}</p>
        <h3 style={styles.value}>{value}</h3>
        {change !== undefined && (
          <p style={{ ...styles.change, color: change >= 0 ? '#a6e3a1' : '#f38ba8' }}>
            {change >= 0 ? '↑' : '↓'} {Math.abs(change)}% today
          </p>
        )}
      </div>
    </div>
  );
}

const styles = {
  card: {
    padding: '22px 24px',
    display: 'flex',
    alignItems: 'center',
    gap: 18,
    animation: 'fadeInUp 0.5s ease forwards',
    opacity: 0,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  label: {
    fontSize: '0.8rem',
    color: '#6c7086',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    marginBottom: 4,
  },
  value: {
    fontSize: '1.75rem',
    fontWeight: 800,
    color: '#fff',
    lineHeight: 1,
    letterSpacing: '-0.5px',
  },
  change: {
    fontSize: '0.75rem',
    fontWeight: 600,
    marginTop: 4,
  },
};
