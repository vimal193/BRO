import { useEffect, useState } from 'react';
import {
  LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend,
} from 'recharts';
import { api, downloadFile } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const short = (n) => (Math.abs(n) >= 1000 ? '₹' + Math.round(n / 1000) + 'k' : '₹' + n);
const PIE_COLORS = ['#E2604C', '#0E7C74', '#5B5BD6', '#B7791F', '#0A5A54', '#9C6ADE'];

const iso = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function presetRange(key) {
  const now = new Date();
  const start = new Date(now);
  switch (key) {
    case 'thismonth':
      return [iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)];
    case 'lastmonth': {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      return [iso(first), iso(last)];
    }
    case '90d':
      start.setDate(start.getDate() - 89);
      return [iso(start), iso(now)];
    case 'thisyear':
      return [iso(new Date(now.getFullYear(), 0, 1)), iso(now)];
    case '30d':
    default:
      start.setDate(start.getDate() - 29);
      return [iso(start), iso(now)];
  }
}

const PRESETS = [
  { key: '30d', label: 'Last 30 days' },
  { key: 'thismonth', label: 'This month' },
  { key: 'lastmonth', label: 'Last month' },
  { key: '90d', label: 'Last 90 days' },
  { key: 'thisyear', label: 'This year' },
];

const prettyRange = (from, to) => {
  const f = new Date(from + 'T00:00:00');
  const t = new Date(to + 'T00:00:00');
  const opts = { day: 'numeric', month: 'short', year: 'numeric' };
  return `${f.toLocaleDateString('en-IN', opts)} — ${t.toLocaleDateString('en-IN', opts)}`;
};

export default function Dashboard({ refreshKey }) {
  const [preset, setPreset] = useState('30d');
  const initial = presetRange('30d');
  const [from, setFrom] = useState(initial[0]);
  const [to, setTo] = useState(initial[1]);
  const [summary, setSummary] = useState(null);
  const [trend, setTrend] = useState(null);
  const [err, setErr] = useState('');
  const [downloading, setDownloading] = useState(false);

  const exportExcel = async () => {
    setDownloading(true);
    setErr('');
    try {
      await downloadFile(
        `/export/excel?from=${from}&to=${to}`,
        `BRO-export-${from}-to-${to}.xlsx`
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setDownloading(false);
    }
  };

  const applyPreset = (key) => {
    const [f, t] = presetRange(key);
    setPreset(key);
    setFrom(f);
    setTo(t);
  };

  useEffect(() => {
    if (!from || !to || from > to) return;
    setErr('');
    Promise.all([
      api(`/dashboard/summary?from=${from}&to=${to}`),
      api(`/dashboard/trend?from=${from}&to=${to}`),
    ])
      .then(([s, t]) => { setSummary(s); setTrend(t); })
      .catch((e) => setErr(e.message));
  }, [from, to, refreshKey]);

  const onManualDate = (which, value) => {
    setPreset('custom');
    which === 'from' ? setFrom(value) : setTo(value);
  };

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h2>Dashboard</h2>
          <div className="sub">{from && to ? prettyRange(from, to) : 'Pick a date range'}</div>
        </div>
        <button className="primary" disabled={downloading || !from || !to} onClick={exportExcel}>
          {downloading ? 'Preparing…' : 'Download Excel'}
        </button>
      </div>

      <section className="panel rangepanel">
        <div className="chiprow">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              className={'chip' + (preset === p.key ? ' on' : '')}
              onClick={() => applyPreset(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="daterow">
          <div>
            <label className="fieldlabel">From</label>
            <input type="date" value={from} max={to} onChange={(e) => onManualDate('from', e.target.value)} />
          </div>
          <div>
            <label className="fieldlabel">To</label>
            <input type="date" value={to} min={from} onChange={(e) => onManualDate('to', e.target.value)} />
          </div>
        </div>
      </section>

      {err && <div className="error">{err}</div>}
      {from > to && <div className="error">“From” date must be on or before “To” date.</div>}
      {!summary || !trend ? <p className="hint">Loading…</p> : (
        <>
          <div className="statrow">
            <div className="stat teal">
              <span>Sales</span>
              <strong>{inr(summary.current.sales)}</strong>
              <em>
                {summary.previous.sales > 0
                  ? `Previous ${summary.days} days: ${inr(summary.previous.sales)}`
                  : `Across ${summary.days} days`}
              </em>
            </div>
            <div className="stat coral">
              <span>Expenses</span>
              <strong>{inr(summary.current.expenses)}</strong>
              <em>
                {summary.previous.expenses > 0
                  ? `Previous ${summary.days} days: ${inr(summary.previous.expenses)}`
                  : `Across ${summary.days} days`}
              </em>
            </div>
            <div className={'stat ' + (summary.net < 0 ? 'negbox' : 'posbox')}>
              <span>Net</span>
              <strong>{summary.net < 0 ? '−' : ''}{inr(Math.abs(summary.net))}</strong>
              <em>{summary.net < 0 ? 'Spent more than earned' : 'Earned more than spent'}</em>
            </div>
          </div>

          <section className="panel">
            <h3 className="cardtitle">
              Sales vs expenses — by {trend.granularity === 'day' ? 'day' : 'month'}
            </h3>
            <div style={{ height: 260 }}>
              <ResponsiveContainer>
                <LineChart data={trend.series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#DCE9E7" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#5F7A76' }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={24}
                  />
                  <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#5F7A76' }}
                         axisLine={false} tickLine={false} width={52} />
                  <Tooltip formatter={(v) => inr(v)} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone" dataKey="sales" name="Sales"
                    stroke="#0E7C74" strokeWidth={2.5}
                    dot={{ r: 3, strokeWidth: 0, fill: '#0E7C74' }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone" dataKey="expenses" name="Expenses"
                    stroke="#E2604C" strokeWidth={2.5}
                    dot={{ r: 3, strokeWidth: 0, fill: '#E2604C' }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="two-col">
            <section className="panel">
              <h3 className="cardtitle">Expenses by category</h3>
              {summary.expenseByCategory.length === 0 ? (
                <p className="hint">No expenses in this range.</p>
              ) : (
                <>
                  <div style={{ height: 200 }}>
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={summary.expenseByCategory} dataKey="total" nameKey="name"
                             innerRadius={48} outerRadius={74} paddingAngle={3}>
                          {summary.expenseByCategory.map((_, i) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v) => inr(v)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="legendlist">
                    {summary.expenseByCategory.map((c, i) => (
                      <div key={c.name} className="legendrow">
                        <span className="dot" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                        <span className="legendname">{c.name}</span>
                        <strong>{inr(c.total)}</strong>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            <section className="panel">
              <h3 className="cardtitle">Sales by item type</h3>
              {summary.salesByItemType.length === 0 ? (
                <p className="hint">No sales in this range.</p>
              ) : (
                <div className="legendlist">
                  {summary.salesByItemType.map((s) => {
                    const pct = summary.current.sales > 0 ? (s.total / summary.current.sales) * 100 : 0;
                    return (
                      <div key={s.name} className="barrow">
                        <div className="barlabel">
                          <span>{s.name}</span>
                          <strong>{inr(s.total)}</strong>
                        </div>
                        <div className="bartrack">
                          <div className="barfill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="two-col">
            <section className="panel">
              <h3 className="cardtitle">Top suppliers</h3>
              {summary.bySupplier.length === 0 ? (
                <p className="hint">No supplier-linked expenses in this range.</p>
              ) : (
                <div className="legendlist">
                  {summary.bySupplier.map((s) => {
                    const max = summary.bySupplier[0].total || 1;
                    return (
                      <div key={s.name} className="barrow">
                        <div className="barlabel">
                          <span>{s.name}</span>
                          <strong>{inr(s.total)}</strong>
                        </div>
                        <div className="bartrack">
                          <div className="barfill coral" style={{ width: `${(s.total / max) * 100}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel">
              <h3 className="cardtitle">By payment mode</h3>
              <div className="pmtable">
                <div className="pmhead">
                  <span>Mode</span><span>Sales in</span><span>Expenses out</span>
                </div>
                {summary.byPaymentMode.map((m) => (
                  <div key={m.name} className="pmrow">
                    <span>{m.name}</span>
                    <span className="pos">{inr(m.sales)}</span>
                    <span className="neg">{inr(m.expenses)}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
