import { useEffect, useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Mirrors the server policy so the UI only offers what the API would accept.
function mayModify(user, sale) {
  if (user.role === 'admin') return true;
  return sale.created_by === user.id && sale.sale_date === todayISO();
}

export default function SalesList({ user, refreshKey, onAdd, onEdit, onChanged, showToast }) {
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);      // row expanded for detail
  const [detail, setDetail] = useState(null);      // full sale with lines
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    api('/sales?limit=50')
      .then((d) => setSales(d.sales))
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const openRow = async (id) => {
    if (openId === id) { setOpenId(null); setDetail(null); setConfirmDelete(false); return; }
    setOpenId(id);
    setDetail(null);
    setConfirmDelete(false);
    setReason('');
    try {
      const d = await api(`/sales/${id}`);
      setDetail(d.sale);
    } catch (e) {
      setErr(e.message);
    }
  };

  const doDelete = async () => {
    setBusy(true);
    try {
      await api(`/sales/${detail.id}`, { method: 'DELETE', body: { reason } });
      setOpenId(null);
      setDetail(null);
      showToast('Sale deleted');
      onChanged();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const total = sales.reduce((s, x) => s + Number(x.total_amount), 0);

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h2>Sales</h2>
          <div className="sub">{sales.length} entries · {inr(total)}</div>
        </div>
        <button className="primary" onClick={onAdd}>+ Add sale</button>
      </div>

      {loading && <p className="hint">Loading…</p>}
      {err && <div className="error">{err}</div>}
      {!loading && !err && sales.length === 0 && (
        <p className="hint">No sales recorded yet. Tap “Add sale” to record the first one.</p>
      )}

      {sales.map((s) => (
        <div key={s.id} className={'rowwrap' + (openId === s.id ? ' open' : '')}>
          <button className="row rowbtn" onClick={() => openRow(s.id)}>
            <div className="rowmain">
              <div className="rowtitle">{s.summary || 'Sale'}</div>
              <div className="rowsub">
                {s.sale_date} · {s.payment_mode_name} · by {s.created_by_name}
              </div>
            </div>
            <div className="rowamt">{inr(s.total_amount)}</div>
          </button>

          {openId === s.id && (
            <div className="detail">
              {!detail && <p className="hint">Loading…</p>}
              {detail && (
                <>
                  <div className="detailgrid">
                    {detail.lines.map((l) => (
                      <div key={l.id} className="detailline">
                        <span>{l.item_type_name}</span>
                        <strong>{inr(l.amount)}</strong>
                      </div>
                    ))}
                  </div>
                  {detail.note && <div className="rowsub">Note: {detail.note}</div>}
                  <div className="meta">
                    Created by {detail.created_by_name} on {String(detail.created_at).slice(0, 16)}
                    {detail.updated_at && ` · edited on ${String(detail.updated_at).slice(0, 16)}`}
                  </div>

                  {mayModify(user, detail) ? (
                    !confirmDelete ? (
                      <div className="actions">
                        <button className="primary" onClick={() => onEdit(detail)}>Edit</button>
                        <button className="danger" onClick={() => setConfirmDelete(true)}>Delete</button>
                      </div>
                    ) : (
                      <div className="confirmbox">
                        <div className="confirmtitle">Delete this entry?</div>
                        <div className="rowsub">
                          It is removed from lists and totals, and an admin can restore it later.
                        </div>
                        <input
                          placeholder="Reason (optional)"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                        <div className="actions">
                          <button className="danger" disabled={busy} onClick={doDelete}>
                            {busy ? 'Deleting…' : 'Yes, delete'}
                          </button>
                          <button className="linkbtn" onClick={() => setConfirmDelete(false)}>
                            Keep it
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="meta">
                      Only an admin can change entries from earlier dates.
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
