import { useEffect, useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

export default function DeletedItems({ onChanged, showToast, onBack }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = () => {
    setLoading(true);
    api('/sales/deleted/list')
      .then((d) => setRows(d.sales))
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const restore = async (id) => {
    setBusyId(id);
    try {
      await api(`/sales/${id}/restore`, { method: 'POST' });
      showToast('Sale restored');
      load();
      onChanged();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h2>Deleted entries</h2>
          <div className="sub">Nothing is permanently removed — restore anything here</div>
        </div>
        <button className="linkbtn" onClick={onBack}>Back</button>
      </div>

      {loading && <p className="hint">Loading…</p>}
      {err && <div className="error">{err}</div>}
      {!loading && !err && rows.length === 0 && <p className="hint">No deleted entries.</p>}

      {rows.map((r) => (
        <div key={r.id} className="row">
          <div className="rowmain">
            <div className="rowtitle">Sale #{r.id} · {r.sale_date}</div>
            <div className="rowsub">
              Deleted by {r.deleted_by_name || '—'} on {String(r.deleted_at).slice(0, 16)}
              {r.delete_reason ? ` · ${r.delete_reason}` : ''}
            </div>
          </div>
          <div className="rowamt">{inr(r.total_amount)}</div>
          <button className="primary" disabled={busyId === r.id} onClick={() => restore(r.id)}>
            {busyId === r.id ? '…' : 'Restore'}
          </button>
        </div>
      ))}
    </div>
  );
}
