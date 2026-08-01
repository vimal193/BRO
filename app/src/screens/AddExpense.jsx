import { useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function AddExpense({ masters, existing, onSaved, onCancel, onSupplierAdded }) {
  const isEdit = Boolean(existing);

  const [expDate, setExpDate] = useState(existing?.exp_date || todayISO());
  const [head, setHead] = useState(existing?.head || '');
  const [categoryId, setCategoryId] = useState(
    existing?.expense_category_id || masters.expenseCategories[0]?.id
  );
  const [amount, setAmount] = useState(existing ? String(existing.amount) : '');
  const [paymentModeId, setPaymentModeId] = useState(
    existing?.payment_mode_id || masters.paymentModes[0]?.id
  );
  const [supplierId, setSupplierId] = useState(existing?.supplier_id || '');
  const [doneBy, setDoneBy] = useState(existing?.done_by || '');
  const [note, setNote] = useState(existing?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Inline new-supplier form
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPlace, setNewSupPlace] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [supBusy, setSupBusy] = useState(false);

  const suppliers = masters.suppliers || [];

  const createSupplier = async () => {
    setSupBusy(true);
    setErr('');
    try {
      const d = await api('/suppliers', {
        method: 'POST',
        body: { name: newSupName.trim(), place: newSupPlace || null, phone: newSupPhone || null },
      });
      onSupplierAdded(d.supplier);      // refreshes masters in App
      setSupplierId(d.supplier.id);     // select it straight away
      setAddingSupplier(false);
      setNewSupName(''); setNewSupPlace(''); setNewSupPhone('');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSupBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      const payload = {
        exp_date: expDate,
        head: head.trim(),
        expense_category_id: Number(categoryId),
        amount: Number(amount),
        payment_mode_id: Number(paymentModeId),
        supplier_id: supplierId ? Number(supplierId) : null,
        done_by: doneBy || null,
        note: note || null,
      };
      const data = isEdit
        ? await api(`/expenses/${existing.id}`, { method: 'PUT', body: payload })
        : await api('/expenses', { method: 'POST', body: payload });
      onSaved(data.expense);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h2>{isEdit ? 'Edit expense' : 'Add expense'}</h2>
          <div className="sub">
            {isEdit ? `Entry #${existing.id} · created by ${existing.created_by_name}` : 'Record what was spent'}
          </div>
        </div>
        <button className="linkbtn" onClick={onCancel}>Cancel</button>
      </div>

      <div className="two-col">
        <section className="panel">
          <label className="fieldlabel">Date</label>
          <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />

          <label className="fieldlabel">Head / description</label>
          <input
            placeholder="e.g. August shop rent"
            value={head}
            onChange={(e) => setHead(e.target.value)}
          />

          <label className="fieldlabel">Category</label>
          <div className="chiprow">
            {masters.expenseCategories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={'chip coral' + (Number(categoryId) === c.id ? ' on' : '')}
                onClick={() => setCategoryId(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>

          <label className="fieldlabel">Amount</label>
          <input
            type="number"
            inputMode="numeric"
            placeholder="₹"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </section>

        <section className="panel">
          <label className="fieldlabel">Paid to (optional)</label>
          {!addingSupplier ? (
            <>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">— No supplier —</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.place ? `, ${s.place}` : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="linkbtn add" onClick={() => setAddingSupplier(true)}>
                + New supplier
              </button>
            </>
          ) : (
            <div className="inlineform">
              <input
                placeholder="Supplier name"
                value={newSupName}
                onChange={(e) => setNewSupName(e.target.value)}
              />
              <input
                placeholder="Place (optional)"
                value={newSupPlace}
                onChange={(e) => setNewSupPlace(e.target.value)}
              />
              <input
                placeholder="Phone (optional)"
                inputMode="numeric"
                value={newSupPhone}
                onChange={(e) => setNewSupPhone(e.target.value)}
              />
              <div className="actions">
                <button
                  type="button"
                  className="primary"
                  disabled={supBusy || !newSupName.trim()}
                  onClick={createSupplier}
                >
                  {supBusy ? 'Saving…' : 'Save supplier'}
                </button>
                <button type="button" className="linkbtn" onClick={() => setAddingSupplier(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <label className="fieldlabel">Payment mode</label>
          <div className="chiprow">
            {masters.paymentModes.map((m) => (
              <button
                key={m.id}
                type="button"
                className={'chip coral' + (Number(paymentModeId) === m.id ? ' on' : '')}
                onClick={() => setPaymentModeId(m.id)}
              >
                {m.name}
              </button>
            ))}
          </div>

          <label className="fieldlabel">Done by (optional)</label>
          <input
            placeholder="Leave blank to use your name"
            value={doneBy}
            onChange={(e) => setDoneBy(e.target.value)}
          />

          <label className="fieldlabel">Note (optional)</label>
          <input
            placeholder="Anything worth remembering"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          <div className="totalbox coral">
            <span>Amount</span>
            <strong>{inr(amount)}</strong>
          </div>

          {err && <div className="error">{err}</div>}

          <button
            className="danger big"
            disabled={busy || !head.trim() || !(Number(amount) > 0)}
            onClick={save}
          >
            {busy ? 'Saving…' : `${isEdit ? 'Update' : 'Save'} expense · ${inr(amount)}`}
          </button>
        </section>
      </div>
    </div>
  );
}
