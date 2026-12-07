function formatCurrency(value) {
  return Number(value ?? 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString || '');
  return date.toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

const FILTER_TYPES = ['All', 'Added', 'Sent', 'Received'];

export default function StatementPanel({
  statement,
  filters,
  loading,
  error,
  onTypeChange,
  onDateChange,
  onApplyFilters,
  onResetFilters,
  onPageChange,
}) {
  const pagination = statement?.pagination || {
    page: 1,
    pageSize: 10,
    totalRows: 0,
    totalPages: 1,
    hasPrevPage: false,
    hasNextPage: false,
  };
  const transactions = statement?.transactions || [];

  const startIdx = pagination.totalRows === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const endIdx = Math.min(pagination.totalRows, pagination.page * pagination.pageSize);

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <p className="eyebrow">Statement &amp; Filters (Member 2 · F4)</p>
          <h2>Transaction Statement</h2>
        </div>

        <div className="filter-tabs" role="tablist" aria-label="Filter by transaction type">
          {FILTER_TYPES.map((typeOption) => (
            <button
              key={typeOption}
              type="button"
              role="tab"
              aria-selected={filters.type === typeOption}
              className={`filter-tab ${filters.type === typeOption ? 'active' : ''}`}
              onClick={() => onTypeChange(typeOption)}
            >
              {typeOption}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={onApplyFilters} className="date-filter-bar" noValidate>
        <div className="field">
          <label htmlFor="stmt-start-date">From Date</label>
          <input
            id="stmt-start-date"
            type="date"
            value={filters.startDate}
            onChange={(e) => onDateChange('startDate', e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="stmt-end-date">To Date</label>
          <input
            id="stmt-end-date"
            type="date"
            value={filters.endDate}
            onChange={(e) => onDateChange('endDate', e.target.value)}
          />
        </div>

        <div className="date-filter-actions">
          <button type="submit" className="btn btn-primary btn-sm">
            Apply Filters
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onResetFilters}>
            Reset
          </button>
        </div>
      </form>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table className="statement-table">
          <thead>
            <tr>
              <th>Date &amp; Time</th>
              <th>Type</th>
              <th>Details</th>
              <th className="num">Amount (BDT)</th>
              <th className="num">Fee (BDT)</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="empty-cell">
                  Loading statement...
                </td>
              </tr>
            ) : transactions.length === 0 ? (
              <tr>
                <td colSpan={5} className="empty-cell">
                  No transactions match the selected filters.
                </td>
              </tr>
            ) : (
              transactions.map((tx) => {
                const isNeg = tx.signedAmount < 0;
                const typeClass = `tx-badge tx-${tx.type.toLowerCase()}`;
                const detailsTitle = tx.counterpartyEmail
                  ? `${tx.counterpartyName} (${tx.counterpartyEmail})`
                  : tx.counterpartyName;

                return (
                  <tr key={tx.id}>
                    <td>{formatDateTime(tx.createdAt)}</td>
                    <td>
                      <span className={typeClass}>{tx.type}</span>
                    </td>
                    <td>
                      <div className="tx-detail-title">{detailsTitle}</div>
                      {tx.note && <div className="tx-detail-note">{tx.note}</div>}
                    </td>
                    <td className={`num ${isNeg ? 'tx-amount-neg' : 'tx-amount-pos'}`}>
                      {isNeg ? '-' : '+'}
                      {formatCurrency(tx.amount)}
                    </td>
                    <td className="num">{tx.fee > 0 ? formatCurrency(tx.fee) : '—'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination-bar">
        <span className="muted">
          Showing {startIdx}–{endIdx} of {pagination.totalRows} transactions &middot; Page {pagination.page} of{' '}
          {pagination.totalPages} (10 rows/page)
        </span>
        <div className="pagination-controls">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!pagination.hasPrevPage || loading}
            onClick={() => onPageChange(pagination.page - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!pagination.hasNextPage || loading}
            onClick={() => onPageChange(pagination.page + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
