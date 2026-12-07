import { useAuth } from '../context/AuthContext';

function formatCountdown(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function Navbar() {
  const { user, sessionRemainingSeconds, logout } = useAuth();

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <div className="brand">
          <span className="brand-badge">W</span>
          <div>
            <strong>Mini Digital Wallet</strong>
            <span className="brand-sub">Team 2 · Member 1 (Auth &amp; PIN)</span>
          </div>
        </div>

        {user && (
          <div className="navbar-actions">
            <span
              className={`pill ${sessionRemainingSeconds <= 60 ? 'pill-warn' : 'pill-info'}`}
              title="JWT automatically expires after 10 minutes"
            >
              Session: {formatCountdown(sessionRemainingSeconds)}
            </span>
            <span className="pill pill-balance">
              Balance: {Number(user.balance ?? 0).toFixed(2)} BDT
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={logout}>
              Logout
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
