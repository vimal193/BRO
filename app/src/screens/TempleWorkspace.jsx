import { useState } from 'react';
import TempleDashboard from './TempleDashboard';
import TempleMasters, { TEMPLE_MASTERS } from './TempleMasters';
import TempleTransactions from './TempleTransactions';
import TempleAccountBook from './TempleAccountBook';

export default function TempleWorkspace({ user }) {
  const [screen, setScreen] = useState('dashboard');
  const tabs = [{ id: 'dashboard', label: 'Dashboard' }, { id: 'contributions', label: 'Contributions' }, { id: 'expenses', label: 'Expenses' }, { id: 'account-book', label: 'Account Book' },
    ...Object.entries(TEMPLE_MASTERS).filter(([, config]) => !config.adminOnly || user.role === 'admin')
      .map(([id, config]) => ({ id, label: config.title }))];
  const selected = tabs.some((tab) => tab.id === screen) ? screen : 'dashboard';
  return <>
    <nav className="tabbar" aria-label="TMS navigation">{tabs.map((tab) =>
      <button key={tab.id} className={`tab${selected === tab.id ? ' on' : ''}`} aria-current={selected === tab.id ? 'page' : undefined}
        onClick={() => setScreen(tab.id)}>{tab.label}</button>)}</nav>
    <main className="content">{selected === 'dashboard' ? <TempleDashboard /> : selected === 'account-book' ? <TempleAccountBook /> : ['contributions', 'expenses'].includes(selected)
      ? <TempleTransactions key={selected} kind={selected} user={user} /> : <TempleMasters key={selected} kind={selected} />}</main>
  </>;
}
