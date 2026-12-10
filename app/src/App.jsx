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
import TempleWorkspace from './screens/TempleWorkspace';

const APPLICATIONS = {
  bro: { name: 'BRO', title: 'Solai Aqua Farms' },
  tms: { name: 'TMS', title: 'Nagarani Temple Management' },
};

function AppHeader({ user, activeApp, onSwitch, onLogout, children }) {
  const brand = APPLICATIONS[activeApp];
  return (
    <header className="topbar application-header">
      <div className="application-brand"><div className="brand">{brand.name}</div><div className="sub">{brand.title}</div></div>
      {user.apps.length > 1 && (
        <div className="application-switcher">
          <label htmlFor="application-switch">Application</label>
          <select id="application-switch" value={activeApp} onChange={(event) => onSwitch(event.target.value)}>
            {user.apps.map((app) => <option key={app.id} value={app.id}>{APPLICATIONS[app.id].name} - {APPLICATIONS[app.id].title}</option>)}
          </select>
        </div>
      )}
      <div className="topright">{children}<span className="who">{user.name}</span><button className="linkbtn" onClick={onLogout}>Logout</button></div>
    </header>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [activeApp, setActiveApp] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api('/users/me', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setUser(data.user); })
      .catch((error) => { if (!controller.signal.aborted && error.message !== 'Login required' && !error.message.startsWith('Session expired')) setSessionError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, []);

  const logout = () => { setToken(null); setUser(null); setActiveApp(null); setSessionError(''); };
  if (checking) return <p className="hint pad" role="status">Loading...</p>;
  if (!user) return <Login sessionError={sessionError} onLogin={(profile) => { setUser(profile); setActiveApp(null); setSessionError(''); }} />;
  const apps = (user.apps || []).filter((app) => APPLICATIONS[app.id]);
  if (!apps.length) return <div className="content"><p role="alert">No application access assigned.</p><button className="linkbtn" onClick={logout}>Logout</button></div>;
  const remembered = sessionStorage.getItem(`active_app_${user.id}`);
  const selected = apps.find((app) => app.id === (activeApp || remembered)) || apps[0];
  const switchApp = (id) => {
    if (!apps.some((app) => app.id === id)) return;
    setActiveApp(id);
    sessionStorage.setItem(`active_app_${user.id}`, id);
  };
  const profile = { ...user, apps, role: selected.role };
  const header = { user: profile, activeApp: selected.id, onSwitch: switchApp, onLogout: logout };
  return selected.id === 'bro'
    ? <BroApp key={`${user.id}-bro`} {...header} />
    : <div className="page" key={`${user.id}-tms`}><AppHeader {...header} /><TempleWorkspace user={profile} /></div>;
}

const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'sales', label: 'Sales' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'daily-summary', label: 'Daily Summary' },
  { id: 'dashboard', label: 'Dashboard', adminOnly: true },
  { id: 'money', label: 'Money', adminOnly: true },
];

function BroApp({ user, activeApp, onSwitch, onLogout }) {
  const [masters, setMasters] = useState(null);
  const [screen, setScreen] = useState('home');
  const [editing, setEditing] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState('');
  const [masterError, setMasterError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api('/masters/bootstrap', { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setMasters(data);
    }).catch((error) => { if (!controller.signal.aborted) setMasterError(error.message); });
    return () => controller.abort();
  }, []);

  // Called after a supplier is created inline, so the picker shows it immediately.
  const reloadMasters = () => api('/masters/bootstrap').then(setMasters).catch((error) => setMasterError(error.message));

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };
  const refresh = () => setRefreshKey((k) => k + 1);

  if (!masters) return <div className="page"><AppHeader {...{ user, activeApp, onSwitch, onLogout }} /><main className="content">{masterError
    ? <p className="error" role="alert">{masterError} <button className="linkbtn" onClick={() => { setMasterError(''); reloadMasters(); }}>Retry</button></p>
    : <p className="hint" role="status">Loading...</p>}</main></div>;

  const tabs = TABS.filter((t) => !t.adminOnly || user.role === 'admin');
  const showTabs = tabs.some((t) => t.id === screen);

  return (
    <div className="page">
      <AppHeader {...{ user, activeApp, onSwitch, onLogout }}>
          {user.role === 'admin' && screen !== 'deleted' && (
            <button className="linkbtn" onClick={() => setScreen('deleted')}>Deleted</button>
          )}
      </AppHeader>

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

function Login({ onLogin, sessionError }) {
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
        {(err || sessionError) && <div className="error" role="alert">{err || sessionError}</div>}
        <button className="primary" disabled={busy || !phone || !pin} onClick={submit}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </div>
    </div>
  );
}
