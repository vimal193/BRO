import { useEffect, useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

const prettyDate = (iso) => {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};

const relativeDay = (iso, today) => {
  if (iso === today) return 'Today';
  const diff = Math.round((new Date(today) - new Date(iso)) / 86400000);
  if (diff === 1) return 'Yesterday';
  return iso;
};

export default function Home({ user, refreshKey, onAddSale, onAddExpense }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/dashboard/today')
      .then(setData)
      .catch((e) => setErr(e.message));
  }, [refreshKey]);

  if (err) return <div className="error">{err}</div>;
  if (!data) return <p className="hint">Loading…</p>;

  const net = data.sales.total - data.expenses.total;

  return (
    <div className="screen">
      <div className="hero">
        <div className="herodate">{prettyDate(data.date)}</div>
        <div className="heroname">Hello, {user.name.split(' ')[0]}</div>
        <div className="herocards">
          <div className="herocard">
            <span>Today's sales</span>
            <strong>{inr(data.sales.total)}</strong>
            <em>{data.sales.count} {data.sales.count === 1 ? 'entry' : 'entries'}</em>
          </div>
          <div className="herocard">
            <span>Today's expenses</span>
            <strong>{inr(data.expenses.total)}</strong>
            <em>{data.expenses.count} {data.expenses.count === 1 ? 'entry' : 'entries'}</em>
          </div>
          <div className="herocard">
            <span>Difference</span>
            <strong className={net < 0 ? 'neg' : ''}>{net < 0 ? '−' : ''}{inr(Math.abs(net))}</strong>
            <em>{net < 0 ? 'spent more today' : 'earned more today'}</em>
          </div>
        </div>
      </div>

      <div className="quickrow">
        <button className="quick teal" onClick={onAddSale}>
          <span className="quickicon">🐠</span>
          Add sale
        </button>
        <button className="quick coral" onClick={onAddExpense}>
          <span className="quickicon">🧾</span>
          Add expense
        </button>
      </div>

      <h3 className="sectiontitle">Recent entries</h3>
      {data.recent.length === 0 && <p className="hint">Nothing recorded yet.</p>}
      {data.recent.map((r) => (
        <div key={r.kind + r.id} className="row">
          <div className={'pill ' + r.kind}>{r.kind === 'sale' ? '↑' : '↓'}</div>
          <div className="rowmain">
            <div className="rowtitle">{r.label}</div>
            <div className="rowsub">
              {relativeDay(r.date, data.date)} · {r.payment_mode_name}
            </div>
          </div>
          <div className={'rowamt' + (r.kind === 'expense' ? ' coral' : '')}>
            {r.kind === 'sale' ? '+' : '−'}{inr(r.amount)}
          </div>
        </div>
      ))}
    </div>
  );
}
