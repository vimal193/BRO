import { useEffect, useState } from 'react';
import { api, downloadFile } from '../api';

const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
const currentFinancialYear = (date = new Date()) => String(date.getFullYear() - (date.getMonth() < 3 ? 1 : 0));
const amount = (value) => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateLabel = (value) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;

export default function TempleAccountBook() {
  const [month, setMonth] = useState(currentMonth);
  const [period, setPeriod] = useState('monthly');
  const [year, setYear] = useState(currentFinancialYear);
  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [retry, setRetry] = useState(0);
  const annual = period === 'annual';
  const selected = annual ? year : month;
  const key = annual ? 'year' : 'month';
  const endpoint = annual ? 'annual-book' : 'monthly-book';
  const valid = annual ? /^[1-9]\d{3}$/.test(year) && year !== '9999' : /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);

  useEffect(() => {
    setBook(null); setError(''); setDownloadError('');
    if (!valid) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    api(`/tms/reports/${endpoint}?${new URLSearchParams({ [key]: selected })}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setBook(data); })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, key, endpoint, valid, retry]);

  const current = book?.[key] === selected && (book.period || 'monthly') === period ? book : null;
  const download = async () => {
    setDownloading(true); setDownloadError('');
    const suffix = annual ? `FY-${year}-${String(Number(year) + 1).slice(-2)}` : month;
    try { await downloadFile(`/tms/reports/${endpoint}/pdf?${new URLSearchParams({ [key]: selected })}`, `TMS-Account-Book-${suffix}.pdf`); }
    catch (err) { setDownloadError(err.message); }
    finally { setDownloading(false); }
  };

  return <div className="screen">
    <div className="screen-head"><h2>Account Book</h2></div>
    <div className="account-book-toolbar">
      <div><label htmlFor="account-book-period">Period</label><select id="account-book-period" value={period} disabled={downloading} onChange={(event) => setPeriod(event.target.value)}>
        <option value="monthly">Monthly</option><option value="annual">Annual (Apr-Mar)</option>
      </select></div>
      {annual ? <div><label htmlFor="account-book-year">Financial Year Starting</label><input id="account-book-year" type="number" inputMode="numeric" min="1000" max="9998" step="1" value={year} disabled={downloading} onChange={(event) => setYear(event.target.value)} /></div>
        : <div><label htmlFor="account-book-month">Month</label><input id="account-book-month" type="month" min="1000-01" max="9999-12" value={month} disabled={downloading} onChange={(event) => setMonth(event.target.value)} /></div>}
      <button className="primary" disabled={!valid || !current || loading || downloading || Boolean(error)} onClick={download}>{downloading ? 'Preparing PDF...' : 'Download PDF'}</button>
    </div>
    {!valid && <p className="error" role="alert">Select a valid {annual ? 'financial year starting year' : 'month'}.</p>}
    {loading && <p className="hint" role="status">Loading...</p>}
    {error && <p className="error" role="alert">{error} <button className="linkbtn" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
    {downloadError && <p className="error" role="alert">{downloadError}</p>}
    {valid && current && !loading && !error && <section className="account-book" aria-label={`${current.label} account book`}>
      <header className="account-book-heading"><h3>Nagarani Temple Management</h3><div>{annual ? 'Annual' : 'Monthly'} Account Book</div><strong>{current.label}</strong>
        {annual && <div>{dateLabel(current.from)} - {dateLabel(current.to)}</div>}</header>
      <div className="daily-table-wrap" role="region" tabIndex={0} aria-label={`${annual ? 'Annual' : 'Monthly'} credit and debit entries`}>
        <table className="account-book-table">
          <colgroup><col className="book-date-col" /><col /><col className="book-amount-col" /><col className="book-amount-col" /></colgroup>
          <thead><tr><th scope="col">Date</th><th scope="col">Particulars</th><th scope="col">Credit (INR)</th><th scope="col">Debit (INR)</th></tr></thead>
          <tbody>{current.entries.length ? current.entries.map((entry) => <tr key={entry.id}>
            <td>{dateLabel(entry.date)}</td><td>{entry.particulars}{entry.details && <div className="book-entry-details">{entry.details}</div>}</td>
            <td>{entry.credit ? amount(entry.credit) : '-'}</td><td>{entry.debit ? amount(entry.debit) : '-'}</td>
          </tr>) : <tr><td colSpan={4} className="book-empty">No transactions recorded for this {annual ? 'financial year' : 'month'}.</td></tr>}</tbody>
          <tfoot><tr><th scope="row" colSpan={2}>{annual ? 'Annual' : 'Monthly'} Totals</th><td>{amount(current.totals.credit)}</td><td>{amount(current.totals.debit)}</td></tr></tfoot>
        </table>
      </div>
      <div className="account-book-net"><span>Net for {annual ? 'Financial Year' : 'Month'} (Credit - Debit)</span><strong>{amount(current.totals.net)} INR</strong></div>
    </section>}
  </div>;
}
