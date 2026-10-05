import { Fragment, useEffect, useState } from 'react';
import { api } from '../api';

const iso = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

function presetRange(preset) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  switch (preset) {
    case 'today': return { from: iso(now), to: iso(now) };
    case 'lastmonth': return { from: iso(new Date(year, month - 1, 1)), to: iso(new Date(year, month, 0)) };
    case 'thisyear': return { from: iso(new Date(year, 0, 1)), to: iso(now) };
    case 'lastyear': return { from: iso(new Date(year - 1, 0, 1)), to: iso(new Date(year - 1, 11, 31)) };
    case '30d': {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      return { from: iso(start), to: iso(now) };
    }
    default: return { from: iso(new Date(year, month, 1)), to: iso(now) };
  }
}

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const displayDate = (value) => new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
  day: '2-digit', month: 'short', year: 'numeric',
});

async function loadDailyTransactions(kind, date, signal) {
  const records = [];
  let page = 1;
  while (!signal.aborted) {
    const query = new URLSearchParams({ from: date, to: date, limit: '100', page: String(page) });
    const data = await api(`/${kind}?${query}`, { signal });
    records.push(...data[kind]);
    if (records.length >= data.total) return records;
    if (!data[kind].length) throw new Error('Unable to load all transactions. Please retry.');
    page += 1;
  }
  return records;
}

function DayTransactions({ date }) {
  const [transactions, setTransactions] = useState(null);
  const [err, setErr] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setTransactions(null);
    setErr('');
    Promise.all([
      loadDailyTransactions('sales', date, controller.signal),
      loadDailyTransactions('expenses', date, controller.signal),
    ])
      .then(([sales, expenses]) => {
        if (!controller.signal.aborted) setTransactions({ sales, expenses });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setErr(error.message);
          controller.abort();
        }
      });
    return () => controller.abort();
  }, [date, retry]);

  return (
    <div id={`transactions-${date}`} className="daily-transactions" aria-label={`Transactions for ${displayDate(date)}`}>
      {err ? <p className="error" role="alert">{err} <button className="linkbtn" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>
        : !transactions ? <p className="hint" role="status">Loading transactions...</p>
          : <>
            <section>
              <h3>Sales ({transactions.sales.length})</h3>
              {!transactions.sales.length && <p className="hint">No sales recorded.</p>}
              <ul className="daily-transaction-list">
                {transactions.sales.map((sale) => (
                  <li key={sale.id}>
                    <div className="daily-transaction-description">
                      <strong>{sale.summary || 'Sale'}</strong>
                      <div className="rowsub">{sale.payment_mode_name} - {sale.created_by_name}</div>
                      {sale.note && <div className="rowsub">{sale.note}</div>}
                    </div>
                    <span className="daily-transaction-amount">{money.format(sale.total_amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3>Expenses ({transactions.expenses.length})</h3>
              {!transactions.expenses.length && <p className="hint">No expenses recorded.</p>}
              <ul className="daily-transaction-list">
                {transactions.expenses.map((expense) => (
                  <li key={expense.id}>
                    <div className="daily-transaction-description">
                      <strong>{expense.head}</strong>
                      <div className="rowsub">{[expense.category_name, expense.supplier_name, expense.payment_mode_name, expense.created_by_name].filter(Boolean).join(' - ')}</div>
                      {expense.note && <div className="rowsub">{expense.note}</div>}
                    </div>
                    <span className="daily-transaction-amount">{money.format(expense.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>}
    </div>
  );
}

export default function DailySummary({ refreshKey }) {
  const [preset, setPreset] = useState('thismonth');
  const [range, setRange] = useState(() => presetRange('thismonth'));
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [retry, setRetry] = useState(0);
  const [expandedDate, setExpandedDate] = useState(null);
  const { from, to } = range;
  const validRange = Boolean(from && to && from <= to);

  useEffect(() => {
    setSummary(null);
    setExpandedDate(null);
    setErr('');
    if (!validRange) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    api(`/dashboard/daily-summary?${new URLSearchParams({ from, to })}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setSummary(data); })
      .catch((error) => { if (!controller.signal.aborted) setErr(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [from, to, validRange, refreshKey, retry]);

  const changeDate = (field, value) => {
    setPreset('custom');
    setRange((current) => ({ ...current, [field]: value }));
  };
  const currentSummary = validRange && summary?.from === from && summary?.to === to ? summary : null;
  const noActivity = currentSummary && currentSummary.daily.every((row) => row.sales === 0 && row.expenses === 0);

  return (
    <div className="screen daily-summary">
      <div className="screen-head"><h2>Daily Summary</h2></div>
      <section className="daily-filters" aria-label="Summary filters">
        <div>
          <label htmlFor="summary-period">Period</label>
          <select id="summary-period" value={preset} onChange={(event) => {
            const value = event.target.value;
            setPreset(value);
            if (value !== 'custom') setRange(presetRange(value));
          }}>
            <option value="thismonth">Current Month</option>
            <option value="today">Today</option>
            <option value="lastmonth">Last Month</option>
            <option value="30d">Last 30 Days</option>
            <option value="thisyear">Current Year</option>
            <option value="lastyear">Last Year</option>
            <option value="custom">Custom Range</option>
          </select>
        </div>
        <div>
          <label htmlFor="summary-from">From</label>
          <input id="summary-from" type="date" value={from} max={to || undefined}
            onChange={(event) => changeDate('from', event.target.value)} />
        </div>
        <div>
          <label htmlFor="summary-to">To</label>
          <input id="summary-to" type="date" value={to} min={from || undefined}
            onChange={(event) => changeDate('to', event.target.value)} />
        </div>
      </section>

      {!validRange && <p className="error" role="alert">Select both dates, with From on or before To.</p>}
      {err && <div role="alert" className="error">{err} <button className="linkbtn" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
      {validRange && loading && <p className="hint" role="status">Loading...</p>}
      {currentSummary && !loading && !err && (
        <>
          {noActivity && <p className="hint daily-empty">No sales or expenses recorded in this period.</p>}
          <div className="daily-table-wrap" tabIndex={0} role="region" aria-label="Daily sales and expenses">
            <table className="daily-table">
              <caption>{displayDate(from)} - {displayDate(to)}</caption>
              <thead><tr><th scope="col">Date</th><th scope="col">Sales</th><th scope="col">Expenses</th><th scope="col">Net</th></tr></thead>
              <tbody>
                {currentSummary.daily.map((row) => (
                  <Fragment key={row.date}>
                  <tr>
                    <th scope="row">
                      <button className="daily-date-button" aria-expanded={expandedDate === row.date}
                        aria-controls={expandedDate === row.date ? `transactions-${row.date}` : undefined}
                        onClick={() => setExpandedDate((current) => current === row.date ? null : row.date)}>
                        {displayDate(row.date)}
                      </button>
                    </th>
                    <td>{money.format(row.sales)}</td>
                    <td>{money.format(row.expenses)}</td>
                    <td className={row.net < 0 ? 'neg' : 'pos'}>{money.format(row.net)}</td>
                  </tr>
                  {expandedDate === row.date && (
                    <tr className="daily-detail-row"><td colSpan={4}><DayTransactions key={row.date} date={row.date} /></td></tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
              <tfoot><tr>
                <th scope="row">Total</th>
                <td>{money.format(currentSummary.totals.sales)}</td>
                <td>{money.format(currentSummary.totals.expenses)}</td>
                <td className={currentSummary.totals.net < 0 ? 'neg' : 'pos'}>{money.format(currentSummary.totals.net)}</td>
              </tr></tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
