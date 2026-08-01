import { useEffect, useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mayModify(user, exp) {
  if (user.role === 'admin') return true;
  return exp.created_by === user.id && exp.exp_date === todayISO();
}

export default function ExpensesList({ user, refreshKey, onAdd, onEdit, onChanged, showToast }) {
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    api('/expenses?limit=50')
      .then((d) => setExpenses(d.expenses))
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
      const d = await api(`/expenses/${id}`);
      setDetail(d.expense);
    } catch (e) {
      setErr(e.message);
    }
  };

  const doDelete = async () => {
    setBusy(true);
    try {
      await api(`/expenses/${detail.id}`, { method: 'DELETE', body: { reason } });
      setOpenId(null);
      setDetail(null);
      showToast('Expense deleted');
      onChanged();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const total = expenses.reduce((s, x) => s + Number(x.amount), 0);

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h2>Expenses</h2>
          <div className="sub">{expenses.length} entries · {inr(total)}</div>
        </div>
        <button className="danger" onClick={onAdd}>+ Add expense</button>
      </div>

      {loading && <p className="hint">Loading…</p>}
      {err && <div className="error">{err}</div>}
      {!loading && !err && expenses.length === 0 && (
        <p className="hint">No expenses recorded yet. Tap “Add expense” to record the first one.</p>
      )}

      {expenses.map((e) => (
        <div key={e.id} className={'rowwrap' + (openId === e.id ? ' open' : '')}>
          <button className="row rowbtn" onClick={() => openRow(e.id)}>
            <div className="rowmain">
              <div className="rowtitle">{e.head}</div>
              <div className="rowsub">
                {e.exp_date} · {e.category_name}{e.supplier_name ? ` · ${e.supplier_name}` : ''} · {e.payment_mode_name} · by {e.created_by_name}
                {e.source !== 'manual' ? ` · ${e.source}` : ''}
              </div>
            </div>
            <div className="rowamt coral">{inr(e.amount)}</div>
          </button>

          {openId === e.id && (
            <div className="detail">
              {!detail && <p className="hint">Loading…</p>}
              {detail && (
                <>
                  <div className="detailgrid">
                    <div className="detailline"><span>Category</span><strong>{detail.category_name}</strong></div>
                    <div className="detailline"><span>Payment mode</span><strong>{detail.payment_mode_name}</strong></div>
                    <div className="detailline"><span>Paid to</span><strong>{detail.supplier_name || '—'}</strong></div>
                    <div className="detailline"><span>Done by</span><strong>{detail.done_by || '—'}</strong></div>
                    <div className="detailline"><span>Amount</span><strong>{inr(detail.amount)}</strong></div>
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
                          onChange={(ev) => setReason(ev.target.value)}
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
                    <div className="meta">Only an admin can change entries from earlier dates.</div>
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
