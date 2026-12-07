import { useCallback, useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import AddMoneyPanel from '../components/AddMoneyPanel';
import StatementPanel from '../components/StatementPanel';
import { pinApi, walletApi } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function DashboardPage() {
  const { user, refreshUser, updatePinStatus } = useAuth();

  // Set PIN form
  const [newSetPin, setNewSetPin] = useState('');
  const [confirmSetPin, setConfirmSetPin] = useState('');
  const [setPinFeedback, setSetPinFeedback] = useState({ type: '', text: '' });
  const [settingPin, setSettingPin] = useState(false);

  // Change PIN form
  const [oldPin, setOldPin] = useState('');
  const [newChangePin, setNewChangePin] = useState('');
  const [confirmChangePin, setConfirmChangePin] = useState('');
  const [changePinFeedback, setChangePinFeedback] = useState({ type: '', text: '' });
  const [changingPin, setChangingPin] = useState(false);

  // Verify PIN (Send-Money Gate) form
  const [verifyPinInput, setVerifyPinInput] = useState('');
  const [verifyFeedback, setVerifyFeedback] = useState({ type: '', text: '' });
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Live 30s lockout countdown
  const [blockSecondsLeft, setBlockSecondsLeft] = useState(0);

  // Member 2: Add Money & Statement state
  const [dailySummary, setDailySummary] = useState(null);
  const [statement, setStatement] = useState(null);
  const [stmtLoading, setStmtLoading] = useState(false);
  const [stmtError, setStmtError] = useState('');
  const [filters, setFilters] = useState({
    type: 'All',
    startDate: '',
    endDate: '',
    page: 1,
  });
  const [draftDates, setDraftDates] = useState({
    startDate: '',
    endDate: '',
  });

  const loadWalletSummary = useCallback(async () => {
    try {
      const res = await walletApi.summary();
      setDailySummary(res.dailyAddMoney);
    } catch {
      // Handled via AuthContext session checks
    }
  }, []);

  const loadStatement = useCallback(async (nextFilters) => {
    setStmtLoading(true);
    setStmtError('');
    try {
      const res = await walletApi.statement(nextFilters);
      setStatement(res);
    } catch (err) {
      setStmtError(err.message);
    } finally {
      setStmtLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser().catch(() => {});
    loadWalletSummary();
  }, [refreshUser, loadWalletSummary]);

  useEffect(() => {
    loadStatement(filters);
  }, [filters, loadStatement]);

  useEffect(() => {
    if (!user?.blockedUntil) {
      setBlockSecondsLeft(0);
      return;
    }

    const blockedUntilMs = new Date(user.blockedUntil).getTime();

    const tick = () => {
      const remaining = Math.ceil((blockedUntilMs - Date.now()) / 1000);
      if (remaining <= 0) {
        setBlockSecondsLeft(0);
        pinApi
          .status()
          .then((res) => updatePinStatus(res.pinStatus))
          .catch(() => {});
        return false;
      }
      setBlockSecondsLeft(remaining);
      return true;
    };

    if (!tick()) return;

    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [user?.blockedUntil, updatePinStatus]);

  async function handleSetPin(e) {
    e.preventDefault();
    setSetPinFeedback({ type: '', text: '' });

    if (!/^\d{4}$/.test(newSetPin)) {
      setSetPinFeedback({ type: 'error', text: 'PIN must be exactly 4 numeric digits.' });
      return;
    }
    if (newSetPin !== confirmSetPin) {
      setSetPinFeedback({ type: 'error', text: 'PIN entries do not match.' });
      return;
    }

    setSettingPin(true);
    try {
      const res = await pinApi.set(newSetPin);
      updatePinStatus(res.pinStatus);
      setNewSetPin('');
      setConfirmSetPin('');
      setSetPinFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setSetPinFeedback({ type: 'error', text: err.message });
    } finally {
      setSettingPin(false);
    }
  }

  async function handleChangePin(e) {
    e.preventDefault();
    setChangePinFeedback({ type: '', text: '' });

    if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newChangePin)) {
      setChangePinFeedback({ type: 'error', text: 'Both old and new PIN must be 4 numeric digits.' });
      return;
    }
    if (newChangePin !== confirmChangePin) {
      setChangePinFeedback({ type: 'error', text: 'New PIN confirmation does not match.' });
      return;
    }

    setChangingPin(true);
    try {
      const res = await pinApi.change(oldPin, newChangePin);
      updatePinStatus(res.pinStatus);
      setOldPin('');
      setNewChangePin('');
      setConfirmChangePin('');
      setChangePinFeedback({ type: 'success', text: res.message });
    } catch (err) {
      if (err.data?.pinStatus) {
        updatePinStatus(err.data.pinStatus);
      }
      setChangePinFeedback({ type: 'error', text: err.message });
    } finally {
      setChangingPin(false);
    }
  }

  async function handleVerifyPin(e) {
    e.preventDefault();
    setVerifyFeedback({ type: '', text: '' });

    if (!/^\d{4}$/.test(verifyPinInput)) {
      setVerifyFeedback({ type: 'error', text: 'Enter a 4-digit PIN to verify.' });
      return;
    }

    setVerifyingPin(true);
    try {
      const res = await pinApi.verify(verifyPinInput);
      updatePinStatus(res.pinStatus);
      setVerifyPinInput('');
      setVerifyFeedback({ type: 'success', text: res.message });
    } catch (err) {
      if (err.data?.pinStatus) {
        updatePinStatus(err.data.pinStatus);
      }
      setVerifyFeedback({ type: 'error', text: err.message });
    } finally {
      setVerifyingPin(false);
    }
  }

  const handleMoneyAdded = async (res) => {
    setDailySummary(res.dailyAddMoney);
    await refreshUser().catch(() => {});
    setFilters((prev) => ({ ...prev, page: 1 }));
    await loadStatement({ ...filters, page: 1 });
  };

  const handleTypeChange = (nextType) => {
    setFilters((prev) => ({ ...prev, type: nextType, page: 1 }));
  };

  const handleDateChange = (field, value) => {
    setDraftDates((prev) => ({ ...prev, [field]: value }));
  };

  const handleApplyFilters = (e) => {
    e.preventDefault();
    setFilters((prev) => ({
      ...prev,
      startDate: draftDates.startDate,
      endDate: draftDates.endDate,
      page: 1,
    }));
  };

  const handleResetFilters = () => {
    setDraftDates({ startDate: '', endDate: '' });
    setFilters({ type: 'All', startDate: '', endDate: '', page: 1 });
  };

  const handlePageChange = (nextPage) => {
    setFilters((prev) => ({ ...prev, page: nextPage }));
  };

  const isBlocked = blockSecondsLeft > 0 || Boolean(user?.isBlocked);
  const failedAttempts = user?.failedAttempts ?? 0;

  return (
    <div className="app-shell">
      <Navbar />

      <main className="container">
        <section className="card overview-card">
          <div>
            <p className="eyebrow">Wallet Account (Member 1 · F1)</p>
            <h1>{user?.name}</h1>
            <p className="muted">{user?.email}</p>
          </div>
          <div className="balance-box">
            <span className="balance-label">Available Balance</span>
            <strong className="balance-amount">
              {Number(user?.balance ?? 0).toFixed(2)} <span>BDT</span>
            </strong>
          </div>
        </section>

        <section className="card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Transaction PIN Security (Member 1 · F2)</p>
              <h2>4-Digit Transaction PIN</h2>
            </div>
            <div className="status-badges">
              <span className={`badge ${user?.hasPin ? 'badge-ok' : 'badge-neutral'}`}>
                {user?.hasPin ? 'PIN Active (Hashed)' : 'PIN Not Set'}
              </span>
              <span className={`badge ${isBlocked ? 'badge-danger' : failedAttempts > 0 ? 'badge-warn' : 'badge-neutral'}`}>
                {isBlocked
                  ? `Send Money Blocked: ${blockSecondsLeft || user?.retryAfterSeconds}s`
                  : `Wrong Attempts: ${failedAttempts} / 3`}
              </span>
            </div>
          </div>

          {isBlocked && (
            <div className="alert alert-warn" role="alert">
              Sending money is blocked for <strong>{blockSecondsLeft || user?.retryAfterSeconds}s</strong> after 3 wrong PIN entries in a row.
            </div>
          )}

          {!user?.hasPin ? (
            <div className="pin-grid single">
              <div className="subcard">
                <h3>Set 4-Digit Transaction PIN</h3>
                <p className="muted">Required before sending money. Stored securely hashed in MongoDB.</p>

                {setPinFeedback.text && (
                  <div className={`alert ${setPinFeedback.type === 'success' ? 'alert-success' : 'alert-error'}`}>
                    {setPinFeedback.text}
                  </div>
                )}

                <form onSubmit={handleSetPin} className="form-stack">
                  <div className="field">
                    <label htmlFor="set-pin">4-Digit PIN</label>
                    <input
                      id="set-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={newSetPin}
                      onChange={(e) => setNewSetPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="confirm-set-pin">Confirm 4-Digit PIN</label>
                    <input
                      id="confirm-set-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={confirmSetPin}
                      onChange={(e) => setConfirmSetPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      required
                    />
                  </div>

                  <button type="submit" className="btn btn-primary" disabled={settingPin}>
                    {settingPin ? 'Saving PIN...' : 'Set PIN'}
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="pin-grid">
              <div className="subcard">
                <h3>Verify PIN (Send-Money Gate)</h3>
                <p className="muted">
                  3 wrong PIN entries in a row block sending money for 30 seconds. A correct PIN resets the counter.
                </p>

                {verifyFeedback.text && (
                  <div className={`alert ${verifyFeedback.type === 'success' ? 'alert-success' : 'alert-error'}`}>
                    {verifyFeedback.text}
                  </div>
                )}

                <form onSubmit={handleVerifyPin} className="form-stack">
                  <div className="field">
                    <label htmlFor="verify-pin">Enter 4-Digit PIN</label>
                    <input
                      id="verify-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={verifyPinInput}
                      onChange={(e) => setVerifyPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      required
                    />
                  </div>

                  <button type="submit" className="btn btn-primary" disabled={verifyingPin || isBlocked}>
                    {isBlocked
                      ? `Blocked (${blockSecondsLeft}s)`
                      : verifyingPin
                      ? 'Verifying...'
                      : 'Verify PIN'}
                  </button>
                </form>
              </div>

              <div className="subcard">
                <h3>Change Transaction PIN</h3>
                <p className="muted">Changing your PIN requires verifying your current 4-digit PIN.</p>

                {changePinFeedback.text && (
                  <div className={`alert ${changePinFeedback.type === 'success' ? 'alert-success' : 'alert-error'}`}>
                    {changePinFeedback.text}
                  </div>
                )}

                <form onSubmit={handleChangePin} className="form-stack">
                  <div className="field">
                    <label htmlFor="old-pin">Old 4-Digit PIN</label>
                    <input
                      id="old-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={oldPin}
                      onChange={(e) => setOldPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="new-change-pin">New 4-Digit PIN</label>
                    <input
                      id="new-change-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={newChangePin}
                      onChange={(e) => setNewChangePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="confirm-change-pin">Confirm New PIN</label>
                    <input
                      id="confirm-change-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={confirmChangePin}
                      onChange={(e) => setConfirmChangePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      required
                    />
                  </div>

                  <button type="submit" className="btn btn-secondary" disabled={changingPin || isBlocked}>
                    {isBlocked ? `Blocked (${blockSecondsLeft}s)` : changingPin ? 'Updating...' : 'Change PIN'}
                  </button>
                </form>
              </div>
            </div>
          )}
        </section>

        <AddMoneyPanel dailySummary={dailySummary} onMoneyAdded={handleMoneyAdded} />

        <StatementPanel
          statement={statement}
          filters={{ ...filters, startDate: draftDates.startDate, endDate: draftDates.endDate }}
          loading={stmtLoading}
          error={stmtError}
          onTypeChange={handleTypeChange}
          onDateChange={handleDateChange}
          onApplyFilters={handleApplyFilters}
          onResetFilters={handleResetFilters}
          onPageChange={handlePageChange}
        />

        <section className="card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Member 3 · Upcoming</p>
              <h3>F5: Send Money &amp; F6: Daily Limit &amp; Fee</h3>
              <p className="muted">
                Ready to plug into <code>requireAuth</code> and <code>requireTransactionPin</code> middleware for 4-digit PIN checks and 30-second lockout enforcement.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
