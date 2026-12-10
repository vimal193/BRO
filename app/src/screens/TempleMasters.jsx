import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

const orderedFields = [
  { key: 'name', label: 'Name', required: true, maxLength: 80 },
  { key: 'display_order', label: 'Display Order', type: 'number', required: true, default: 0, max: 2147483647 },
];
const contactFields = [
  { key: 'name', label: 'Name', required: true, maxLength: 100 },
  { key: 'phone', label: 'Phone', type: 'tel', maxLength: 15 },
];
const noteField = { key: 'note', label: 'Notes', type: 'textarea', maxLength: 255 };
export const TEMPLE_MASTERS = {
  'expense-types': { title: 'Expense Types', singular: 'Expense Type', fields: orderedFields, adminOnly: true },
  'expense-categories': { title: 'Expense Categories', singular: 'Expense Category', fields: orderedFields, adminOnly: true },
  contributors: { title: 'Contributors', singular: 'Contributor', fields: [
    ...contactFields,
    { key: 'address', label: 'Address', type: 'textarea', maxLength: 255 },
    { key: 'monthly_commitment', label: 'Monthly Contribution', type: 'number', step: '0.01', max: 9999999999.99 },
    { key: 'commitment_start_month', label: 'Contribution Start Month', type: 'month' },
    noteField,
  ] },
  employees: { title: 'Employees', singular: 'Employee', adminOnly: true, fields: [
    ...contactFields,
    { key: 'designation', label: 'Designation', maxLength: 80 },
    { key: 'monthly_salary', label: 'Monthly Salary', type: 'number', step: '0.01', max: 9999999999.99, default: 0, required: true },
    { key: 'joined_on', label: 'Joining Date', type: 'date' },
    { key: 'left_on', label: 'Leaving Date', type: 'date' },
    noteField,
  ] },
};
const money = (value) => value == null ? '-' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);

function MasterForm({ kind, record, onSaved, onCancel }) {
  const config = TEMPLE_MASTERS[kind];
  const [values, setValues] = useState(() => Object.fromEntries(config.fields.map((field) => [field.key,
    field.type === 'month' ? (record?.[field.key] || '').slice(0, 7) : record?.[field.key] ?? field.default ?? '',
  ])));
  const [active, setActive] = useState(record?.is_active ?? true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const body = { is_active: active };
    for (const field of config.fields) {
      const value = String(values[field.key]).trim();
      body[field.key] = value === '' ? null : field.type === 'number' ? Number(value) : field.type === 'month' ? `${value}-01` : value;
    }
    setSaving(true);
    setError('');
    const controller = new AbortController();
    request.current = controller;
    try {
      const data = await api(`/tms/masters/${kind}${record ? `/${record.id}` : ''}`, {
        method: record ? 'PUT' : 'POST', body, signal: controller.signal,
      });
      if (!controller.signal.aborted) onSaved(data.record);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally { if (!controller.signal.aborted) setSaving(false); }
  };

  return (
    <div className="screen">
      <div className="screen-head"><h2>{record ? 'Edit' : 'Add'} {config.singular}</h2></div>
      <form className="temple-master-form" onSubmit={submit}>
        <fieldset disabled={saving}>
          <div className="temple-form-grid">
            {config.fields.map((field) => {
              const id = `temple-${kind}-${field.key}`;
              const props = { id, name: field.key, value: values[field.key], required: field.required,
                maxLength: field.maxLength,
                onChange: (event) => setValues((current) => ({ ...current, [field.key]: event.target.value })),
              };
              return <div key={field.key} className={field.type === 'textarea' ? 'temple-full-field' : ''}>
                <label htmlFor={id}>{field.label}{field.required ? ' *' : ''}</label>
                {field.type === 'textarea' ? <textarea {...props} rows={3} /> : <input {...props} type={field.type || 'text'}
                  min={field.type === 'number' ? 0 : field.key === 'left_on' ? values.joined_on || '1000-01-01' : ['date', 'month'].includes(field.type) ? (field.type === 'month' ? '1000-01' : '1000-01-01') : undefined}
                  max={field.max ?? (field.type === 'date' ? '9999-12-31' : field.type === 'month' ? '9999-12' : undefined)}
                  step={field.type === 'number' ? field.step || '1' : undefined}
                  pattern={field.type === 'tel' ? '[0-9]{10,15}' : undefined} />}
              </div>;
            })}
          </div>
          <label className="temple-active-toggle"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />Active</label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><button className="primary" type="submit">{saving ? 'Saving...' : 'Save'}</button>
            <button className="linkbtn" type="button" onClick={onCancel}>Cancel</button></div>
        </fieldset>
      </form>
    </div>
  );
}

export default function TempleMasters({ kind }) {
  const config = TEMPLE_MASTERS[kind];
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [editor, setEditor] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api(`/tms/masters/${kind}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setRecords(data.records); })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, retry]);

  if (editor) return <MasterForm kind={kind} record={editor.record} onCancel={() => setEditor(null)} onSaved={(record) => {
    setRecords((current) => [...current.filter((item) => item.id !== record.id), record]);
    setMessage(`${config.singular} saved.`);
    setSearch('');
    setStatus('all');
    setEditor(null);
  }} />;

  const ordered = kind.startsWith('expense-');
  const needle = search.trim().toLocaleLowerCase();
  const visible = records.filter((record) => (status === 'all' || Boolean(record.is_active) === (status === 'active'))
    && [record.name, record.phone, record.designation, record.address].filter(Boolean).some((value) => value.toLocaleLowerCase().includes(needle)))
    .sort((a, b) => (ordered ? a.display_order - b.display_order : 0) || a.name.localeCompare(b.name) || a.id - b.id);

  return (
    <div className="screen">
      <div className="screen-head"><h2>{config.title}</h2><button className="primary" disabled={loading} onClick={() => { setMessage(''); setEditor({ record: null }); }}>+ Add</button></div>
      <div className="temple-master-filters">
        <div><label htmlFor="temple-master-search">Search</label><input id="temple-master-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        <div><label htmlFor="temple-master-status">Status</label><select id="temple-master-status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
        </select></div>
      </div>
      {message && <p className="temple-master-message pos" role="status">{message}</p>}
      {loading && <p className="hint" role="status">Loading...</p>}
      {error && <p className="error" role="alert">{error} <button className="linkbtn" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
      {!loading && !error && (!visible.length ? <p className="hint">No {config.title.toLowerCase()} found.</p> :
        <div className="daily-table-wrap"><table className="daily-table temple-master-table">
          <thead><tr><th scope="col">Name</th><th scope="col">{ordered ? 'Order' : 'Phone'}</th>
            {!ordered && <th scope="col">{kind === 'employees' ? 'Monthly Salary' : 'Monthly Contribution'}</th>}
            <th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>{visible.map((record) => <tr key={record.id}>
            <th scope="row">{record.name}{kind === 'employees' && record.designation && <div className="rowsub">{record.designation}</div>}</th>
            <td>{ordered ? record.display_order : record.phone || '-'}</td>
            {!ordered && <td>{money(kind === 'employees' ? record.monthly_salary : record.monthly_commitment)}</td>}
            <td>{record.is_active ? 'Active' : 'Inactive'}</td>
            <td><button className="linkbtn" aria-label={`Edit ${record.name}`} onClick={() => { setMessage(''); setEditor({ record }); }}>Edit</button></td>
          </tr>)}</tbody>
        </table></div>)}
    </div>
  );
}
