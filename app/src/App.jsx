import { useState, useEffect } from 'react';
import { api, setToken } from './api';
import AddSale from './screens/AddSale';
import SalesList from './screens/SalesList';
import AddExpense from './screens/AddExpense';
import ExpensesList from './screens/ExpensesList';
import DeletedItems from './screens/DeletedItems';

export default function App() {
  const [user, setUser] = useState(null);
  const [masters, setMasters] = useState(null);
  const [screen, setScreen] = useState('sales');
  const [editing, setEditing] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState('');

  useEffect(() => {
    api('/users/me').then((d) => setUser(d.user)).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) api('/masters/bootstrap').then(setMasters).catch(console.error);
  }, [user]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };
  const refresh = () => setRefreshKey((k) => k + 1);

  if (!user) return <Login onLogin={setUser} />;
  if (!masters) return <div className="page"><p className="hint pad">Loading…</p></div>;

  const onList = screen === 'sales' || screen === 'expenses';

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <div className="brand">BRO</div>
          <div className="sub">Solai Aqua Farms</div>
        </div>
        <div className="topright">
          {user.role === 'admin' && screen !== 'deleted' && (
            <button className="linkbtn" onClick={() => setScreen('deleted')}>Deleted</button>
          )}
          <span className="who">{user.name} · {user.role}</span>
          <button className="linkbtn" onClick={() => { setToken(null); setUser(null); }}>
            Logout
          </button>
        </div>
      </header>

      {onList && (
        <nav className="tabbar">
          <button
            className={'tab' + (screen === 'sales' ? ' on' : '')}
            onClick={() => setScreen('sales')}
          >
            Sales
          </button>
          <button
            className={'tab' + (screen === 'expenses' ? ' on' : '')}
            onClick={() => setScreen('expenses')}
          >
            Expenses
          </button>
        </nav>
      )}

      <main className="content">
        {screen === 'sales' && (
          <SalesList
            user={user}
            refreshKey={refreshKey}
            showToast={showToast}
            onAdd={() => { setEditing(null); setScreen('addsale'); }}
            onEdit={(sale) => { setEditing(sale); setScreen('addsale'); }}
            onChanged={refresh}
          />
        )}

        {screen === 'addsale' && (
          <AddSale
            masters={masters}
            existing={editing}
            onCancel={() => { setEditing(null); setScreen('sales'); }}
            onSaved={() => {
              const wasEdit = Boolean(editing);
              setEditing(null);
              setScreen('sales');
              refresh();
              showToast(wasEdit ? 'Sale updated' : 'Sale saved');
            }}
          />
        )}

        {screen === 'expenses' && (
          <ExpensesList
            user={user}
            refreshKey={refreshKey}
            showToast={showToast}
            onAdd={() => { setEditing(null); setScreen('addexpense'); }}
            onEdit={(exp) => { setEditing(exp); setScreen('addexpense'); }}
            onChanged={refresh}
          />
        )}

        {screen === 'addexpense' && (
          <AddExpense
            masters={masters}
            existing={editing}
            onCancel={() => { setEditing(null); setScreen('expenses'); }}
            onSaved={() => {
              const wasEdit = Boolean(editing);
              setEditing(null);
              setScreen('expenses');
              refresh();
              showToast(wasEdit ? 'Expense updated' : 'Expense saved');
            }}
          />
        )}

        {screen === 'deleted' && (
          <DeletedItems
            showToast={showToast}
            onChanged={refresh}
            onBack={() => setScreen('sales')}
          />
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Login({ onLogin }) {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      const d = await api('/auth/login', { method: 'POST', body: { phone, pin } });
      setToken(d.token);
      onLogin(d.user);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand big">BRO</div>
        <div className="sub center">Solai Aqua Farms</div>
        <input
          placeholder="Phone number"
          inputMode="numeric"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <input
          placeholder="PIN"
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        {err && <div className="error">{err}</div>}
        <button className="primary" disabled={busy || !phone || !pin} onClick={submit}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </div>
    </div>
  );
}
