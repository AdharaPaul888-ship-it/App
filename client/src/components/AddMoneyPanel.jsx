import { useState } from 'react';
import { walletApi } from '../api/client';

const QUICK_AMOUNTS = ['50', '500', '1000', '5000', '10000'];

function formatCurrency(value) {
  return Number(value ?? 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function AddMoneyPanel({ dailySummary, onMoneyAdded }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [submitting, setSubmitting] = useState(false);

  const dailyLimit = dailySummary?.dailyLimit ?? 20000;
  const addedToday = dailySummary?.addedToday ?? 0;
  const remainingToday = dailySummary?.remainingToday ?? 20000;
  const progressPct = Math.min(100, Math.round((addedToday / dailyLimit) * 100));

  async function handleSubmit(e) {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    setSubmitting(true);

    try {
      const res = await walletApi.addMoney({ amount, note });
      setAmount('');
      setNote('');
      setFeedback({ type: 'success', text: res.message });
      if (onMoneyAdded) {
        await onMoneyAdded(res);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <p className="eyebrow">Add Money (Member 2 · F3)</p>
          <h2>Top Up Wallet Balance</h2>
        </div>
        <div className="status-badges">
          <span className="badge badge-ok">
            Added Today: {formatCurrency(addedToday)} / {formatCurrency(dailyLimit)} BDT
          </span>
          <span className={`badge ${remainingToday === 0 ? 'badge-danger' : 'badge-neutral'}`}>
            Remaining: {formatCurrency(remainingToday)} BDT
          </span>
        </div>
      </div>

      <div className="limit-progress-wrap" aria-hidden="true">
        <div className="limit-progress-track">
          <div className="limit-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="wallet-grid">
        <div className="subcard">
          <h3>Add Money Form</h3>
          <p className="muted">
            Enter an amount between <strong>10</strong> and <strong>10,000 BDT</strong> (up to 2 decimal places).
          </p>

          <div className="preset-row" aria-label="Quick amount presets">
            {QUICK_AMOUNTS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="preset-chip"
                onClick={() => setAmount(preset)}
              >
                ৳{Number(preset).toLocaleString('en-US')}
              </button>
            ))}
          </div>

          {feedback.text && (
            <div className={`alert ${feedback.type === 'success' ? 'alert-success' : 'alert-error'}`}>
              {feedback.text}
            </div>
          )}

          <form onSubmit={handleSubmit} className="form-stack" noValidate>
            <div className="field">
              <label htmlFor="add-money-amount">Amount (BDT)</label>
              <input
                id="add-money-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 1500.50"
                required
              />
              <span className="hint">Allowed: 10 to 10,000 BDT, max 2 decimal places.</span>
            </div>

            <div className="field">
              <label htmlFor="add-money-note">Note (Optional)</label>
              <input
                id="add-money-note"
                type="text"
                maxLength={255}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. bKash top-up or monthly allowance"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Adding Money...' : 'Add Money'}
            </button>
          </form>
        </div>

        <div className="subcard">
          <h3>Add Money Rules</h3>
          <ul className="rules-list">
            <li>Minimum deposit per transaction: <strong>10.00 BDT</strong></li>
            <li>Maximum deposit per transaction: <strong>10,000.00 BDT</strong></li>
            <li>Precision limit: <strong>Maximum 2 decimal places</strong></li>
            <li>Daily limit per user: <strong>20,000.00 BDT per day</strong></li>
            <li>Each deposit atomically increases balance and creates an <code>Added</code> transaction record.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
