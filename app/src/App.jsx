import { useState, useEffect } from 'react';
import { api, setToken } from './api';

export default function App() {
  const [user, setUser] = useState(null);
  const [masters, setMasters] = useState(null);

  useEffect(() => {
    // Restore session if a token exists
    api('/users/me')
      .then(d => setUser(d.user))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user) api('/masters/bootstrap').then(setMasters).catch(console.error);
  }, [user]);

  if (!user) return <Login onLogin={setUser} />;

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <div className="brand">BRO</div>
          <div className="sub">Solai Aqua Farms</div>
        </div>
        <button className="linkbtn" onClick={() => { setToken(null); setUser(null); }}>Logout</button>
      </header>
      <main className="content">
        <h2>Welcome, {user.name}</h2>
        <p>Role: {user.role}</p>
        {masters && (
          <p className="hint">
            Masters loaded: {masters.itemTypes.length} item types, {masters.expenseCategories.length} expense
            categories, {masters.paymentModes.length} payment modes, {masters.suppliers.length} suppliers.
          </p>
        )}
        <p className="hint">Next build steps: Home, Add Sale, Add Expense screens (see prototype).</p>
      </main>
    </div>
  );
}

function Login({ onLogin }) {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true); setErr('');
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
        <input placeholder="Phone number" inputMode="numeric" value={phone}
          onChange={e => setPhone(e.target.value)} />
        <input placeholder="PIN" type="password" inputMode="numeric" value={pin}
          onChange={e => setPin(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} />
        {err && <div className="error">{err}</div>}
        <button className="primary" disabled={busy || !phone || !pin} onClick={submit}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </div>
    </div>
  );
}
