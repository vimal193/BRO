import { useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// `existing` = a full sale object (with .lines) when editing; null when creating.
export default function AddSale({ masters, existing, onSaved, onCancel }) {
  const isEdit = Boolean(existing);

  const [saleDate, setSaleDate] = useState(existing?.sale_date || todayISO());
  const [lines, setLines] = useState(
    existing?.lines?.length
      ? existing.lines.map((l) => ({ item_type_id: l.item_type_id, amount: String(l.amount) }))
      : [{ item_type_id: masters.itemTypes[0]?.id, amount: '' }]
  );
  const [paymentModeId, setPaymentModeId] = useState(
    existing?.payment_mode_id || masters.paymentModes[0]?.id
  );
  const [note, setNote] = useState(existing?.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const setLine = (i, key, val) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, [key]: val } : l)));
  const removeLine = (i) => setLines(lines.filter((_, j) => j !== i));

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      const payload = {
        sale_date: saleDate,
        payment_mode_id: Number(paymentModeId),
        note: note || null,
        lines: lines
          .filter((l) => Number(l.amount) > 0)
          .map((l) => ({ item_type_id: Number(l.item_type_id), amount: Number(l.amount) })),
      };
      const data = isEdit
        ? await api(`/sales/${existing.id}`, { method: 'PUT', body: payload })
        : await api('/sales', { method: 'POST', body: payload });
      onSaved(data.sale);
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
          <h2>{isEdit ? 'Edit sale' : 'Add sale'}</h2>
          <div className="sub">
            {isEdit ? `Entry #${existing.id} · created by ${existing.created_by_name}` : 'Record what was sold today'}
          </div>
        </div>
        <button className="linkbtn" onClick={onCancel}>Cancel</button>
      </div>

      <div className="two-col">
        <section className="panel">
          <label className="fieldlabel">Date</label>
          <input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />

          <label className="fieldlabel">Items sold</label>
          {lines.map((line, i) => (
            <div key={i} className="lineblock">
              <div className="chiprow">
                {masters.itemTypes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={'chip' + (Number(line.item_type_id) === t.id ? ' on' : '')}
                    onClick={() => setLine(i, 'item_type_id', t.id)}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
              <div className="amountrow">
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="Amount ₹"
                  value={line.amount}
                  onChange={(e) => setLine(i, 'amount', e.target.value)}
                />
                {lines.length > 1 && (
                  <button type="button" className="removebtn" onClick={() => removeLine(i)}>
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}

          <button
            type="button"
            className="linkbtn add"
            onClick={() =>
              setLines([...lines, { item_type_id: masters.itemTypes[0]?.id, amount: '' }])
            }
          >
            + Add another item type
          </button>
        </section>

        <section className="panel">
          <label className="fieldlabel">Payment mode</label>
          <div className="chiprow">
            {masters.paymentModes.map((m) => (
              <button
                key={m.id}
                type="button"
                className={'chip' + (Number(paymentModeId) === m.id ? ' on' : '')}
                onClick={() => setPaymentModeId(m.id)}
              >
                {m.name}
              </button>
            ))}
          </div>

          <label className="fieldlabel">Note (optional)</label>
          <input
            placeholder="Anything worth remembering"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          <div className="totalbox">
            <span>Total</span>
            <strong>{inr(total)}</strong>
          </div>

          {err && <div className="error">{err}</div>}

          <button className="primary big" disabled={busy || total <= 0} onClick={save}>
            {busy ? 'Saving…' : `${isEdit ? 'Update' : 'Save'} sale · ${inr(total)}`}
          </button>
        </section>
      </div>
    </div>
  );
}
