import { useState } from 'react';
import TempleDashboard from './TempleDashboard';
import TempleMasters, { TEMPLE_MASTERS } from './TempleMasters';
import TempleTransactions from './TempleTransactions';

export default function TempleWorkspace({ user }) {
  const [screen, setScreen] = useState('dashboard');
  const tabs = [{ id: 'dashboard', label: 'Dashboard' }, { id: 'contributions', label: 'Contributions' }, { id: 'expenses', label: 'Expenses' },
    ...Object.entries(TEMPLE_MASTERS).map(([id, config]) => ({ id, label: config.title }))];
  return <>
    <nav className="tabbar" aria-label="TMS navigation">{tabs.map((tab) =>
      <button key={tab.id} className={`tab${screen === tab.id ? ' on' : ''}`} aria-current={screen === tab.id ? 'page' : undefined}
        onClick={() => setScreen(tab.id)}>{tab.label}</button>)}</nav>
    <main className="content">{screen === 'dashboard' ? <TempleDashboard /> : ['contributions', 'expenses'].includes(screen)
      ? <TempleTransactions key={screen} kind={screen} user={user} /> : <TempleMasters key={screen} kind={screen} />}</main>
  </>;
}
