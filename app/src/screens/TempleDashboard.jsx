import { useEffect, useState } from 'react';
import { LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { api } from '../api';

const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const initialRange = (period, now = new Date()) => {
  const year = now.getFullYear() - (period === 'year' && now.getMonth() < 3 ? 1 : 0);
  return { from: iso(new Date(year, period === 'year' ? 3 : now.getMonth(), 1)), to: iso(now) };
};
const inr = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
const TYPE_COLORS = ['#0E7C74', '#E2604C', '#7762A6', '#AE7A17', '#287649', '#B14778'];
const shortDate = (value) => new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function TempleDashboard() {
  const [period, setPeriod] = useState('month');
  const [range, setRange] = useState(() => initialRange('month'));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const { from, to } = range;
  const valid = Boolean(from && to && from <= to);

  useEffect(() => {
    setData(null);
    setError('');
    if (!valid) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    api(`/tms/dashboard?${new URLSearchParams({ from, to })}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [from, to, valid, retry]);

  const current = data?.from === from && data?.to === to ? data : null;
  const comparison = current?.comparison?.expenses;
  return (
    <div className="screen temple-dashboard">
      <div className="screen-head"><h2>Dashboard</h2></div>
      <section className="daily-filters" aria-label="Temple report period">
        <div><label htmlFor="temple-period">Period</label><select id="temple-period" value={period} onChange={(event) => {
          setPeriod(event.target.value);
          if (event.target.value !== 'custom') setRange(initialRange(event.target.value));
        }}><option value="month">Current Month</option><option value="year">Current Financial Year</option><option value="custom">Custom Range</option></select></div>
        <div><label htmlFor="temple-from">From</label><input id="temple-from" type="date" value={from} max={to || undefined}
          onChange={(event) => { setPeriod('custom'); setRange((value) => ({ ...value, from: event.target.value })); }} /></div>
        <div><label htmlFor="temple-to">To</label><input id="temple-to" type="date" value={to} min={from || undefined}
          onChange={(event) => { setPeriod('custom'); setRange((value) => ({ ...value, to: event.target.value })); }} /></div>
      </section>
      {!valid && <p className="error" role="alert">Select both dates, with From on or before To.</p>}
      {error && <p className="error" role="alert">{error} <button className="linkbtn" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
      {valid && loading && <p className="hint" role="status">Loading...</p>}
      {valid && current && !loading && !error && <>
        <dl className="temple-totals">
          <div><dt>Contributions Received</dt><dd>{inr(current.totals.contributions)}</dd></div>
          <div><dt>Expenses Paid</dt><dd>{inr(current.totals.expenses)}</dd>
            {comparison && <div className="temple-expense-change">
              <span>Previous: {inr(comparison.previous)}</span>
              <span className={comparison.difference > 0 ? 'neg' : comparison.difference < 0 ? 'pos' : ''}>
                {comparison.difference === 0 ? 'No change' : `${comparison.difference > 0 ? 'Up' : 'Down'} ${inr(Math.abs(comparison.difference))}`}
                {comparison.percentage !== null ? ` (${Math.abs(comparison.percentage)}%)` : ' - No previous expenses'}
              </span>
            </div>}
          </div>
          <div><dt>Net</dt><dd className={current.totals.net < 0 ? 'neg' : 'pos'}>{inr(current.totals.net)}</dd></div>
        </dl>
        {current.comparison && <p className="sub temple-comparison-range">Compared with {shortDate(current.comparison.from)} - {shortDate(current.comparison.to)} ({current.comparison.days} days)</p>}
        <section className="temple-report"><h3>Expenses by Type</h3>
          {!current.expenseTypes?.length ? <p className="hint">No expenses recorded in this period.</p> :
            <ol className="temple-expense-types" aria-label="Expense type breakdown">
              {current.expenseTypes.map((type, index) => <li key={type.id}>
                <div className="temple-type-label"><span>{type.name}</span><span>{inr(type.total)} <small>({type.percentage}%)</small></span></div>
                <div className="temple-type-track" aria-hidden="true"><div style={{ width: `${Math.min(100, type.percentage)}%`, background: TYPE_COLORS[index % TYPE_COLORS.length] }} /></div>
              </li>)}
            </ol>}
        </section>
        <section className="temple-report"><h3>Expenses by Category</h3>
          {!current.categories.length ? <p className="hint">No expenses recorded in this period.</p> : <div className="daily-table-wrap">
            <table className="daily-table"><thead><tr><th scope="col">Category</th><th scope="col">Amount</th></tr></thead>
              <tbody>{current.categories.map((category) => <tr key={category.id}><th scope="row">{category.name}</th><td>{inr(category.total)}</td></tr>)}</tbody>
              <tfoot><tr><th scope="row">Total</th><td>{inr(current.totals.expenses)}</td></tr></tfoot>
            </table></div>}
        </section>
        <section className="temple-report"><h3>Monthly Trend</h3>
          {current.trend.every((row) => row.contributions === 0 && row.expenses === 0) ? <p className="hint">No transactions recorded in this period.</p> :
            <div className="temple-trend" role="img" aria-label="Monthly contributions and expenses trend">
              <ResponsiveContainer width="100%" height="100%"><LineChart data={current.trend} margin={{ top: 10, right: 15, bottom: 10, left: 0 }}>
                <CartesianGrid stroke="#DCE9E7" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis width={60} tick={{ fontSize: 12 }} /><Tooltip formatter={inr} /><Legend />
                <Line dataKey="contributions" name="Contributions" stroke="#0E7C74" strokeWidth={2} />
                <Line dataKey="expenses" name="Expenses" stroke="#E2604C" strokeWidth={2} />
              </LineChart></ResponsiveContainer>
            </div>}
        </section>
      </>}
    </div>
  );
}
