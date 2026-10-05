import { useState, useEffect } from 'react';
import { api, setToken } from './api';
import Home from './screens/Home';
import AddSale from './screens/AddSale';
import SalesList from './screens/SalesList';
import AddExpense from './screens/AddExpense';
import ExpensesList from './screens/ExpensesList';
import Dashboard from './screens/Dashboard';
import Money from './screens/Money';
import DeletedItems from './screens/DeletedItems';
import DailySummary from './screens/DailySummary';

const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'sales', label: 'Sales' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'daily-summary', label: 'Daily Summary' },
  { id: 'dashboard', label: 'Dashboard', adminOnly: true },
  { id: 'money', label: 'Money', adminOnly: true },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [masters, setMasters] = useState(null);
  const [screen, setScreen] = useState('home');
  const [editing, setEditing] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState('');

  useEffect(() => {
    api('/users/me').then((d) => setUser(d.user)).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) api('/masters/bootstrap').then(setMasters).catch(console.error);
  }, [user]);

  // Called after a supplier is created inline, so the picker shows it immediately.
  const reloadMasters = () => api('/masters/bootstrap').then(setMasters).catch(console.error);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };
  const refresh = () => setRefreshKey((k) => k + 1);

  if (!user) return <Login onLogin={setUser} />;
  if (!masters) return <div className="page"><p className="hint pad">Loading…</p></div>;

  const tabs = TABS.filter((t) => !t.adminOnly || user.role === 'admin');
  const showTabs = tabs.some((t) => t.id === screen);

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
          <span className="who">{user.name}</span>
          <button className="linkbtn" onClick={() => { setToken(null); setUser(null); }}>
            Logout
          </button>
        </div>
      </header>

      {showTabs && (
        <nav className="tabbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={'tab' + (screen === t.id ? ' on' : '')}
              onClick={() => setScreen(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      )}

      <main className="content">
        {screen === 'home' && (
          <Home
            user={user}
            refreshKey={refreshKey}
            onAddSale={() => { setEditing(null); setScreen('addsale'); }}
            onAddExpense={() => { setEditing(null); setScreen('addexpense'); }}
          />
        )}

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
            onCancel={() => { setEditing(null); setScreen(editing ? 'sales' : 'home'); }}
            onSaved={() => {
              const wasEdit = Boolean(editing);
              setEditing(null);
              setScreen(wasEdit ? 'sales' : 'home');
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
            onSupplierAdded={reloadMasters}
            onCancel={() => { setEditing(null); setScreen(editing ? 'expenses' : 'home'); }}
            onSaved={() => {
              const wasEdit = Boolean(editing);
              setEditing(null);
              setScreen(wasEdit ? 'expenses' : 'home');
              refresh();
              showToast(wasEdit ? 'Expense updated' : 'Expense saved');
            }}
          />
        )}

        {screen === 'dashboard' && <Dashboard refreshKey={refreshKey} />}
        {screen === 'daily-summary' && <DailySummary refreshKey={refreshKey} />}

        {screen === 'money' && <Money showToast={showToast} />}

        {screen === 'deleted' && (
          <DeletedItems
            showToast={showToast}
            onChanged={refresh}
            onBack={() => setScreen('home')}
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
