import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const periodRange = (period) => {
  const now = new Date();
  return { from: iso(new Date(now.getFullYear(), period === 'year' ? 0 : now.getMonth(), 1)), to: iso(now) };
};
const configFor = (kind) => kind === 'contributions'
  ? { title: 'Contributions Received', singular: 'Contribution', date: 'received_date' }
  : { title: 'Expenses', singular: 'Expense', date: 'exp_date' };
const mayModify = (user, record, dateField, today) => user.role === 'admin'
  || (record.created_by === user.id && record[dateField] === today);

function TransactionForm({ kind, record, masters, onSaved, onCancel }) {
  const contribution = kind === 'contributions';
  const config = configFor(kind);
  const [values, setValues] = useState(() => ({
    [config.date]: record?.[config.date] || masters.today,
    amount: record?.amount ?? '', payment_mode_id: record?.payment_mode_id ?? masters.paymentModes.find((row) => row.is_active)?.id ?? '',
    event_id: record?.event_id ?? '', reference: record?.reference || '', note: record?.note || '',
    ...(contribution ? { contributor_id: record?.contributor_id ?? '', kind: record?.kind || 'monthly', contribution_month: (record?.contribution_month || masters.today).slice(0, 7) }
      : { expense_type_id: record?.expense_type_id ?? '', expense_category_id: record?.expense_category_id ?? '', head: record?.head || '',
        employee_id: record?.employee_id ?? '', expense_month: (record?.expense_month || masters.today).slice(0, 7), payee: record?.payee || '' }),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const salary = !contribution && masters.expenseTypes.find((row) => row.id === Number(values.expense_type_id))?.name.trim().toLowerCase() === 'salary';
  const set = (field, value) => setValues((current) => {
    const next = { ...current, [field]: value };
    if (field === 'expense_category_id') next.event_id = '';
    if (!record && current.amount === '' && ['contributor_id', 'employee_id'].includes(field)) {
      const row = (field === 'contributor_id' ? masters.contributors : masters.employees).find((item) => item.id === Number(value));
      next.amount = (field === 'contributor_id' ? row?.monthly_commitment : row?.monthly_salary) ?? '';
    }
    return next;
  });
  const select = (field, label, options, required = true) => (
    <div><label htmlFor={`transaction-${field}`}>{label}{required ? ' *' : ''}</label>
      <select id={`transaction-${field}`} name={field} value={values[field]} required={required} onChange={(event) => set(field, event.target.value)}>
        <option value="">{required ? 'Select' : 'None'}</option>
        {options.filter((row) => (row.is_deleted === undefined ? Boolean(row.is_active) : !row.is_deleted) || row.id === record?.[field])
          .map((row) => <option key={row.id} value={row.id}>{row.name}{row.is_active === 0 || row.is_deleted ? ' (Inactive)' : ''}</option>)}
      </select>
    </div>
  );
  const input = (field, label, type = 'text', required = false, maxLength) => (
    <div><label htmlFor={`transaction-${field}`}>{label}{required ? ' *' : ''}</label>
      <input id={`transaction-${field}`} name={field} type={type} value={values[field]} required={required} maxLength={maxLength}
        min={type === 'number' ? '0.01' : type === 'date' ? '1000-01-01' : type === 'month' ? '1000-01' : undefined}
        max={type === 'number' ? '9999999999.99' : type === 'date' ? '9999-12-31' : type === 'month' ? '9999-12' : undefined}
        step={type === 'number' ? '0.01' : undefined} onChange={(event) => set(field, event.target.value)} />
    </div>
  );
  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const body = { ...values, amount: Number(values.amount), payment_mode_id: Number(values.payment_mode_id),
      event_id: values.event_id ? Number(values.event_id) : null, reference: values.reference.trim() || null, note: values.note.trim() || null };
    if (contribution) {
      body.contributor_id = Number(values.contributor_id);
      body.contribution_month = values.kind === 'monthly' && values.contribution_month ? `${values.contribution_month}-01` : null;
    } else {
      body.expense_type_id = Number(values.expense_type_id);
      body.expense_category_id = Number(values.expense_category_id);
      body.employee_id = values.employee_id ? Number(values.employee_id) : null;
      body.expense_month = values.expense_month ? `${values.expense_month}-01` : null;
      body.head = values.head.trim();
      body.payee = values.payee.trim() || null;
    }
    const controller = new AbortController();
    request.current = controller;
    setSaving(true); setError('');
    try {
      const data = await api(`/tms/transactions/${kind}${record ? `/${record.id}` : ''}`, { method: record ? 'PUT' : 'POST', body, signal: controller.signal });
      if (!controller.signal.aborted) onSaved(data.record);
    } catch (err) { if (!controller.signal.aborted) setError(err.message); }
    finally { if (!controller.signal.aborted) setSaving(false); }
  };
  const events = masters.events.filter((row) => contribution || row.expense_category_id === Number(values.expense_category_id));

  return <div className="screen">
    <div className="screen-head"><h2>{record ? 'Edit' : 'Add'} {config.singular}</h2></div>
    <form className="temple-master-form" onSubmit={submit}><fieldset disabled={saving}>
      <div className="temple-form-grid">
        {input(config.date, contribution ? 'Received Date' : 'Payment Date', 'date', true)}
        {contribution ? <>
          {select('contributor_id', 'Contributor', masters.contributors)}
          <div><label htmlFor="transaction-kind">Contribution Type</label><select id="transaction-kind" value={values.kind} onChange={(event) => set('kind', event.target.value)}>
            <option value="monthly">Monthly Contribution</option><option value="donation">One-time Donation</option>
          </select></div>
          {values.kind === 'monthly' && input('contribution_month', 'Contribution Month', 'month', true)}
        </> : <>
          {input('head', 'Description', 'text', true, 150)}
          {select('expense_type_id', 'Expense Type', masters.expenseTypes)}
          {select('expense_category_id', 'Expense Category', masters.expenseCategories)}
          {select('employee_id', 'Employee', masters.employees, salary)}
          {input('expense_month', 'Payment Month', 'month', salary || Boolean(values.employee_id))}
          {input('payee', 'Payee', 'text', false, 100)}
        </>}
        {input('amount', 'Amount (INR)', 'number', true)}
        {select('payment_mode_id', 'Payment Mode', masters.paymentModes)}
        {(events.length > 0 || values.event_id) && select('event_id', 'Pooja Event', events, false)}
        {input('reference', 'Payment Reference', 'text', false, 100)}
        <div className="temple-full-field"><label htmlFor="transaction-note">Notes</label><textarea id="transaction-note" value={values.note} maxLength={255} rows={3} onChange={(event) => set('note', event.target.value)} /></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button type="submit" className="primary">{saving ? 'Saving...' : 'Save'}</button><button type="button" className="linkbtn" onClick={onCancel}>Cancel</button></div>
    </fieldset></form>
  </div>;
}

export default function TempleTransactions({ kind, user }) {
  const config = configFor(kind);
  const [range, setRange] = useState(() => periodRange('month'));
  const [period, setPeriod] = useState('month');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [masters, setMasters] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { from, to } = range;
  const valid = Boolean(from && to && from <= to);
  useEffect(() => {
    setData(null); setError('');
    if (!valid) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    Promise.all([api(`/tms/transactions/${kind}?${new URLSearchParams({ from, to, page, limit: 50 })}`, { signal: controller.signal }),
      api('/tms/transactions/bootstrap', { signal: controller.signal })])
      .then(([result, bootstrap]) => {
        if (controller.signal.aborted) return;
        setData(result); setMasters(bootstrap);
        if (page > 1 && (page - 1) * 50 >= result.total) setPage(Math.max(1, Math.ceil(result.total / 50)));
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, from, to, page, valid, refresh]);

  if (editor) return <TransactionForm kind={kind} record={editor.record} masters={masters} onCancel={() => setEditor(null)} onSaved={(record) => {
    setEditor(null); setMessage(`${config.singular} saved.`); setPage(1); setData(null); setLoading(true);
    const paid = record[config.date];
    if (paid < from || paid > to) {
      setRange({ from: paid, to: paid }); setPeriod('custom');
    }
    setRefresh((value) => value + 1);
  }} />;

  const doDelete = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await api(`/tms/transactions/${kind}/${deleting.id}`, { method: 'DELETE', body: { reason: reason.trim() || null } });
      setDeleting(null); setReason(''); setData(null); setLoading(true); setMessage(`${config.singular} deleted.`); setRefresh((value) => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const changeRange = (field, value) => { setRange((current) => ({ ...current, [field]: value })); setPeriod('custom'); setPage(1); setDeleting(null); };
  const current = data?.from === from && data?.to === to && data?.page === page ? data : null;
  return <div className="screen">
    <div className="screen-head"><h2>{config.title}</h2><button className="primary" disabled={loading || !masters || busy} onClick={() => { setMessage(''); setEditor({ record: null }); }}>+ Add</button></div>
    <section className="daily-filters" aria-label="Transaction period">
      <div><label htmlFor="transactions-period">Period</label><select id="transactions-period" value={period} disabled={busy} onChange={(event) => {
        setPeriod(event.target.value); if (event.target.value !== 'custom') setRange(periodRange(event.target.value)); setPage(1); setDeleting(null);
      }}><option value="month">Current Month</option><option value="year">Current Year</option><option value="custom">Custom Range</option></select></div>
      <div><label htmlFor="transactions-from">From</label><input id="transactions-from" type="date" value={from} max={to || undefined} disabled={busy} onChange={(event) => changeRange('from', event.target.value)} /></div>
      <div><label htmlFor="transactions-to">To</label><input id="transactions-to" type="date" value={to} min={from || undefined} disabled={busy} onChange={(event) => changeRange('to', event.target.value)} /></div>
    </section>
    {!valid && <p className="error" role="alert">Select both dates, with From on or before To.</p>}
    {message && <p className="temple-master-message pos" role="status">{message}</p>}
    {error && <p className="error" role="alert">{error} <button className="linkbtn" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Retry</button></p>}
    {loading && <p className="hint" role="status">Loading...</p>}
    {deleting && <form className="temple-delete-confirm temple-master-form" onSubmit={doDelete} aria-label="Confirm deletion"><fieldset disabled={busy}>
      <h3>Delete {config.singular.toLowerCase()} of {money(deleting.amount)}?</h3>
      <label htmlFor="transaction-delete-reason">Reason (optional)</label><input id="transaction-delete-reason" value={reason} maxLength={255} onChange={(event) => setReason(event.target.value)} />
      <div className="actions"><button type="submit" className="danger">{busy ? 'Deleting...' : 'Delete'}</button><button type="button" className="linkbtn" onClick={() => setDeleting(null)}>Cancel</button></div>
    </fieldset></form>}
    {valid && current && !loading && !error && <>
      <div className="temple-transaction-total"><span>{current.total} entries</span><strong>Period Total: {money(current.amount)}</strong></div>
      {!current.records.length ? <p className="hint">No {kind} recorded in this period.</p> : <>
        <div className="daily-table-wrap"><table className="daily-table temple-transaction-table">
          <thead><tr><th scope="col">Date</th><th scope="col">{kind === 'contributions' ? 'Contributor' : 'Description'}</th><th scope="col">Payment</th><th scope="col">Amount</th><th scope="col">Actions</th></tr></thead>
          <tbody>{current.records.map((record) => <tr key={record.id}>
            <th scope="row">{record[config.date]}</th>
            <td className="temple-transaction-description"><strong>{kind === 'contributions' ? record.contributor_name : record.head}</strong>
              <div className="rowsub">{kind === 'contributions' ? (record.kind === 'monthly' ? `Monthly - ${record.contribution_month.slice(0, 7)}` : 'One-time Donation') : `${record.type_name} - ${record.category_name}`}</div>
              {(record.employee_name || record.expense_month) && <div className="rowsub">{[record.employee_name, record.expense_month?.slice(0, 7)].filter(Boolean).join(' - ')}</div>}
              {record.event_name && <div className="rowsub">{record.event_name}</div>}
              {record.payee && <div className="rowsub">{record.payee}</div>}
              {record.note && <div className="rowsub">{record.note}</div>}
              <div className="rowsub">{record.created_by_name}</div>
            </td>
            <td>{record.payment_mode_name}{record.reference && <div className="rowsub">{record.reference}</div>}</td><td>{money(record.amount)}</td>
            <td>{mayModify(user, record, config.date, masters.today) ? <div className="temple-row-actions">
              <button className="linkbtn" disabled={busy} onClick={() => { setDeleting(null); setMessage(''); setEditor({ record }); }}>Edit</button>
              <button className="linkbtn neg" disabled={busy} onClick={() => { setDeleting(record); setReason(''); }}>Delete</button>
            </div> : '-'}</td>
          </tr>)}</tbody>
        </table></div>
        <nav className="temple-pagination" aria-label="Transaction pages"><button className="linkbtn" disabled={page === 1 || busy} onClick={() => { setPage((value) => value - 1); setDeleting(null); }}>Previous</button>
          <span>Page {page} of {Math.max(1, Math.ceil(current.total / 50))}</span>
          <button className="linkbtn" disabled={page * 50 >= current.total || busy} onClick={() => { setPage((value) => value + 1); setDeleting(null); }}>Next</button></nav>
      </>}
    </>}
  </div>;
}
