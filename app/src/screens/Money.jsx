import { useEffect, useState } from 'react';
import { api } from '../api';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const todayISO = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const KIND_LABEL = {
  deposit: 'Deposit to bank',
  withdrawal: 'Withdraw from bank',
  capital_in: 'Money added to business',
  capital_out: 'Money taken out',
};

export default function Money({ showToast }) {
  const [tab, setTab] = useState('balances');
  const [accounts, setAccounts] = useState([]);
  const [balances, setBalances] = useState([]);
  const [movements, setMovements] = useState([]);
  const [err, setErr] = useState('');
  const [key, setKey] = useState(0);
  const refresh = () => setKey((k) => k + 1);

  useEffect(() => {
    Promise.all([api('/accounts'), api('/accounts/balances'), api('/movements')])
      .then(([a, b, m]) => {
        setAccounts(a.accounts);
        setBalances(b.accounts);
        setMovements(m.movements);
      })
      .catch((e) => setErr(e.message));
  }, [key]);

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h2>Money</h2>
          <div className="sub">Balances, deposits and capital</div>
        </div>
      </div>

      <div className="chiprow tabs">
        {[['balances', 'Balances'], ['record', 'Record movement'], ['history', 'History'],
          ['ledger', 'Ledger'], ['opening', 'Opening balances']].map(([id, label]) => (
          <button key={id} className={'chip' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {err && <div className="error">{err}</div>}

      {tab === 'balances' && <Balances balances={balances} onGoOpening={() => setTab('opening')} />}
      {tab === 'record' && (
        <RecordMovement accounts={accounts} onSaved={() => { refresh(); setTab('history'); showToast('Movement recorded'); }} />
      )}
      {tab === 'history' && <History movements={movements} onChanged={refresh} showToast={showToast} />}
      {tab === 'ledger' && <Ledger accounts={accounts} />}
      {tab === 'opening' && (
        <Opening accounts={accounts} onSaved={() => { refresh(); showToast('Opening balance set'); }} />
      )}
    </div>
  );
}

/* ── Balances ──────────────────────────────────────────────── */
function Balances({ balances, onGoOpening }) {
  const anySet = balances.some((b) => b.established);
  return (
    <>
      {!anySet && (
        <div className="panel notice">
          <strong>Balances are not tracking yet.</strong>
          <p className="rowsub">
            Set an opening balance for each account on the day you start using BRO for real.
            Everything recorded from that date forward will keep the balance current.
          </p>
          <button className="primary" onClick={onGoOpening}>Set opening balances</button>
        </div>
      )}

      {balances.map((b) => (
        <section key={b.id} className="panel">
          <div className="balancehead">
            <div>
              <div className="cardtitle">{b.name}</div>
              <div className="rowsub">{b.type === 'bank' ? 'Bank account' : b.type === 'cash' ? 'Cash' : 'Wallet'}</div>
            </div>
            <div className={'balanceamt' + (b.established && b.balance < 0 ? ' neg' : '')}>
              {b.established ? inr(b.balance) : '—'}
            </div>
          </div>

          {b.established ? (
            <div className="movegrid">
              <div><span>Opening {b.opening_date}</span><strong>{inr(b.opening)}</strong></div>
              <div><span>Sales received</span><strong className="pos">+{inr(b.sales_in)}</strong></div>
              <div><span>Moved in</span><strong className="pos">+{inr(b.moved_in)}</strong></div>
              <div><span>Expenses paid</span><strong className="neg">−{inr(b.expenses_out)}</strong></div>
              <div><span>Moved out</span><strong className="neg">−{inr(b.moved_out)}</strong></div>
            </div>
          ) : (
            <p className="rowsub">No opening balance set.</p>
          )}
        </section>
      ))}
    </>
  );
}

/* ── Record a movement ─────────────────────────────────────── */
function RecordMovement({ accounts, onSaved }) {
  const cash = accounts.find((a) => a.type === 'cash');
  const bank = accounts.find((a) => a.type === 'bank');

  const [kind, setKind] = useState('deposit');
  const [date, setDate] = useState(todayISO());
  const [amount, setAmount] = useState('');
  const [fromId, setFromId] = useState(cash?.id || '');
  const [toId, setToId] = useState(bank?.id || '');
  const [party, setParty] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Preset the accounts that make sense for each kind.
  const pickKind = (k) => {
    setKind(k);
    if (k === 'deposit') { setFromId(cash?.id || ''); setToId(bank?.id || ''); }
    if (k === 'withdrawal') { setFromId(bank?.id || ''); setToId(cash?.id || ''); }
    if (k === 'capital_in') { setFromId(''); setToId(bank?.id || ''); }
    if (k === 'capital_out') { setFromId(bank?.id || ''); setToId(''); }
  };

  const needsFrom = ['deposit', 'withdrawal', 'capital_out'].includes(kind);
  const needsTo = ['deposit', 'withdrawal', 'capital_in'].includes(kind);
  const needsParty = ['capital_in', 'capital_out'].includes(kind);

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await api('/movements', {
        method: 'POST',
        body: {
          move_date: date,
          kind,
          amount: Number(amount),
          from_account_id: needsFrom ? Number(fromId) : null,
          to_account_id: needsTo ? Number(toId) : null,
          party: needsParty ? party.trim() : null,
          note: note || null,
        },
      });
      onSaved();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const valid = Number(amount) > 0
    && (!needsFrom || fromId) && (!needsTo || toId)
    && (!needsParty || party.trim());

  return (
    <div className="two-col">
      <section className="panel">
        <label className="fieldlabel">What happened</label>
        <div className="kindlist">
          {Object.entries(KIND_LABEL).map(([k, label]) => (
            <button key={k} className={'kindbtn' + (kind === k ? ' on' : '')} onClick={() => pickKind(k)}>
              {label}
            </button>
          ))}
        </div>

        <label className="fieldlabel">Date</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />

        <label className="fieldlabel">Amount</label>
        <input type="number" inputMode="numeric" placeholder="₹" value={amount}
               onChange={(e) => setAmount(e.target.value)} />
      </section>

      <section className="panel">
        {needsFrom && (
          <>
            <label className="fieldlabel">From account</label>
            <select value={fromId} onChange={(e) => setFromId(e.target.value)}>
              <option value="">— Choose —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </>
        )}
        {needsTo && (
          <>
            <label className="fieldlabel">To account</label>
            <select value={toId} onChange={(e) => setToId(e.target.value)}>
              <option value="">— Choose —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </>
        )}
        {needsParty && (
          <>
            <label className="fieldlabel">{kind === 'capital_in' ? 'Money from' : 'Money to'}</label>
            <input placeholder="e.g. Jothi" value={party} onChange={(e) => setParty(e.target.value)} />
          </>
        )}

        <label className="fieldlabel">Note (optional)</label>
        <input placeholder="Anything worth remembering" value={note}
               onChange={(e) => setNote(e.target.value)} />

        <div className="totalbox">
          <span>{KIND_LABEL[kind]}</span>
          <strong>{inr(amount)}</strong>
        </div>

        {err && <div className="error">{err}</div>}
        <button className="primary big" disabled={busy || !valid} onClick={save}>
          {busy ? 'Saving…' : `Record · ${inr(amount)}`}
        </button>
      </section>
    </div>
  );
}

/* ── History ───────────────────────────────────────────────── */
function History({ movements, onChanged, showToast }) {
  const [confirmId, setConfirmId] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const remove = async (id) => {
    setBusy(true);
    try {
      await api(`/movements/${id}`, { method: 'DELETE', body: { reason } });
      setConfirmId(null);
      setReason('');
      showToast('Entry deleted');
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  if (!movements.length) return <p className="hint">No movements recorded yet.</p>;

  return movements.map((m) => (
    <div key={m.id} className="rowwrap">
      <div className="row">
        <div className="rowmain">
          <div className="rowtitle">{KIND_LABEL[m.kind]}</div>
          <div className="rowsub">
            {m.move_date}
            {m.from_account_name ? ` · from ${m.from_account_name}` : ''}
            {m.to_account_name ? ` · to ${m.to_account_name}` : ''}
            {m.party ? ` · ${m.party}` : ''}
            {m.note ? ` · ${m.note}` : ''}
          </div>
        </div>
        <div className="rowamt">{inr(m.amount)}</div>
        <button className="linkbtn" onClick={() => setConfirmId(confirmId === m.id ? null : m.id)}>
          {confirmId === m.id ? 'Close' : 'Delete'}
        </button>
      </div>
      {confirmId === m.id && (
        <div className="detail">
          <div className="confirmbox">
            <div className="confirmtitle">Delete this movement?</div>
            <input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="actions">
              <button className="danger" disabled={busy} onClick={() => remove(m.id)}>
                {busy ? 'Deleting…' : 'Yes, delete'}
              </button>
              <button className="linkbtn" onClick={() => setConfirmId(null)}>Keep it</button>
            </div>
          </div>
        </div>
      )}
    </div>
  ));
}

/* ── Ledger + reconciliation ───────────────────────────────── */
function Ledger({ accounts }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [actual, setActual] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!accountId) return;
    setData(null);
    setResult(null);
    api(`/accounts/${accountId}/ledger`)
      .then(setData)
      .catch((e) => setErr(e.message));
  }, [accountId]);

  const reconcile = async () => {
    try {
      const r = await api(`/accounts/${accountId}/reconcile`, {
        method: 'POST',
        body: { as_of_date: todayISO(), actual_balance: Number(actual) },
      });
      setResult(r);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <>
      <section className="panel">
        <label className="fieldlabel">Account</label>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </section>

      {err && <div className="error">{err}</div>}
      {!data && <p className="hint">Loading…</p>}
      {data && !data.established && (
        <p className="hint">Set an opening balance for this account to see its ledger.</p>
      )}

      {data?.established && (
        <>
          <section className="panel">
            <h3 className="cardtitle">Statement</h3>
            <div className="ledgerrow head">
              <span>Date</span><span>Description</span><span>In</span><span>Out</span><span>Balance</span>
            </div>
            <div className="ledgerrow opening">
              <span>{data.from}</span><span>Opening balance</span><span /><span />
              <strong>{inr(data.opening)}</strong>
            </div>
            {data.entries.map((e, i) => (
              <div key={i} className="ledgerrow">
                <span>{e.date}</span>
                <span className="ldesc">{e.description || e.type}</span>
                <span className="pos">{e.credit ? inr(e.credit) : ''}</span>
                <span className="neg">{e.debit ? inr(e.debit) : ''}</span>
                <strong>{inr(e.balance)}</strong>
              </div>
            ))}
            <div className="ledgerrow closing">
              <span /><span>Closing balance</span><span /><span />
              <strong>{inr(data.closing)}</strong>
            </div>
          </section>

          <section className="panel">
            <h3 className="cardtitle">Check against the real balance</h3>
            <p className="rowsub">
              Enter what the account actually holds today. A difference means an entry is
              missing or wrong.
            </p>
            <label className="fieldlabel">Actual balance today</label>
            <input type="number" inputMode="numeric" placeholder="₹" value={actual}
                   onChange={(e) => setActual(e.target.value)} />
            <div className="actions">
              <button className="primary" disabled={!actual} onClick={reconcile}>Compare</button>
            </div>
            {result && (
              <div className={'reconcile ' + (Math.abs(result.difference) < 1 ? 'ok' : 'off')}>
                {Math.abs(result.difference) < 1 ? (
                  <strong>Matches — BRO says {inr(result.computed_balance)} too.</strong>
                ) : (
                  <>
                    <strong>Off by {inr(Math.abs(result.difference))}</strong>
                    <div className="rowsub">
                      BRO computes {inr(result.computed_balance)}, you entered {inr(result.actual_balance)}.
                      {result.difference > 0
                        ? ' The account holds more than recorded — an entry may be missing.'
                        : ' The account holds less than recorded — an amount may be overstated.'}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

/* ── Opening balances ──────────────────────────────────────── */
function Opening({ accounts, onSaved }) {
  const [edits, setEdits] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [err, setErr] = useState('');

  const set = (id, field, val) =>
    setEdits({ ...edits, [id]: { ...(edits[id] || {}), [field]: val } });

  const save = async (a) => {
    const e = edits[a.id] || {};
    const date = e.date || a.opening_date || todayISO();
    const bal = e.balance !== undefined ? e.balance : a.opening_balance;
    setBusyId(a.id);
    setErr('');
    try {
      await api(`/accounts/${a.id}/opening`, {
        method: 'PUT',
        body: { opening_date: date, opening_balance: Number(bal) },
      });
      onSaved();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <div className="panel notice">
        <strong>Set these on the day you start using BRO for real.</strong>
        <p className="rowsub">
          Enter what each account actually holds on that date. Sales, expenses and movements
          recorded from then on keep the balance current — you never type a balance again.
          Entries dated before this have no effect on it.
        </p>
      </div>

      {err && <div className="error">{err}</div>}

      {accounts.map((a) => {
        const e = edits[a.id] || {};
        return (
          <section key={a.id} className="panel">
            <div className="cardtitle">{a.name}</div>
            <div className="daterow">
              <div>
                <label className="fieldlabel">Starting from</label>
                <input type="date" value={e.date ?? (a.opening_date || todayISO())}
                       onChange={(ev) => set(a.id, 'date', ev.target.value)} />
              </div>
              <div>
                <label className="fieldlabel">Balance on that date</label>
                <input type="number" inputMode="numeric" placeholder="₹"
                       value={e.balance ?? (a.opening_balance ?? '')}
                       onChange={(ev) => set(a.id, 'balance', ev.target.value)} />
              </div>
            </div>
            <div className="actions">
              <button className="primary" disabled={busyId === a.id} onClick={() => save(a)}>
                {busyId === a.id ? 'Saving…' : a.opening_date ? 'Update' : 'Set opening balance'}
              </button>
              {a.opening_date && (
                <span className="rowsub">Currently {inr(a.opening_balance)} from {a.opening_date}</span>
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}
