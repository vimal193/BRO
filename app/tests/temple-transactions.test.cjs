const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

const masters = {
  today: '2026-12-10', contributors: [{ id: 1, name: 'Donor', is_active: 1, monthly_commitment: 500.25 }, { id: 2, name: 'Inactive', is_active: 0 }],
  employees: [{ id: 1, name: 'Priest', is_active: 1, monthly_salary: 1000 }],
  expenseTypes: [{ id: 1, name: 'Flower', is_active: 1 }, { id: 3, name: 'Salary', is_active: 1 }],
  expenseCategories: [{ id: 1, name: 'Daily Pooja', is_active: 1 }, { id: 2, name: 'Pournami', is_active: 1 }],
  paymentModes: [{ id: 1, name: 'Cash', is_active: 1 }], events: [],
};
function fixture(handler) {
  const states = []; let index = 0; const effects = [], requests = [];
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/TempleTransactions.jsx'), 'utf8') + '\nexport { TransactionForm, mayModify };';
  const mod = { exports: {} };
  vm.runInNewContext(esbuild.transformSync(source, { loader: 'jsx', format: 'cjs' }).code, {
    React, module: mod, exports: mod.exports, AbortController, URLSearchParams, Intl,
    require(name) {
      if (name === 'react') return {
        useState(initial) { const slot = index++; if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
          return [states[slot], (value) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }]; },
        useRef(initial) { const slot = index++; if (!(slot in states)) states[slot] = { current: initial }; return states[slot]; },
        useEffect(fn) { effects.push(fn); },
      };
      return { api: async (...args) => { requests.push(args); return handler(...args); } };
    },
  });
  return { ...mod.exports, effects, requests, render(Component, props) { index = 0; effects.length = 0; return Component(props); } };
}
const nodes = (tree) => !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
const find = (tree, predicate) => nodes(tree).find(predicate);
const control = (tree, name) => find(tree, (node) => node.props?.id === `transaction-${name}`);

test('monthly contribution uses separate payment/month dates, optional defaults, and a numeric amount', async () => {
  let saved;
  const f = fixture(async (route, options) => ({ record: options.body }));
  const props = { kind: 'contributions', record: null, masters, onSaved: (record) => { saved = record; }, onCancel() {} };
  let tree = f.render(f.TransactionForm, props);
  assert.equal(control(tree, 'received_date').props.value, '2026-12-10');
  assert.equal(nodes(control(tree, 'contributor_id')).filter((node) => node.type === 'option').length, 2);
  control(tree, 'contributor_id').props.onChange({ target: { value: '1' } }); tree = f.render(f.TransactionForm, props);
  assert.equal(control(tree, 'amount').props.value, 500.25);
  control(tree, 'contribution_month').props.onChange({ target: { value: '2026-11' } }); tree = f.render(f.TransactionForm, props);
  await find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(f.requests[0][0], '/tms/transactions/contributions'); assert.equal(f.requests[0][1].method, 'POST');
  assert.equal(saved.received_date, '2026-12-10'); assert.equal(saved.contribution_month, '2026-11-01');
  assert.equal(saved.amount, 500.25); assert.equal(saved.contributor_id, 1); assert.equal(saved.event_id, null);
});

test('donation clears the hidden contribution month', async () => {
  let saved;
  const f = fixture(async (route, options) => ({ record: options.body }));
  const props = { kind: 'contributions', record: null, masters, onSaved: (record) => { saved = record; }, onCancel() {} };
  let tree = f.render(f.TransactionForm, props);
  control(tree, 'kind').props.onChange({ target: { value: 'donation' } }); tree = f.render(f.TransactionForm, props);
  assert(!control(tree, 'contribution_month'));
  await find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(saved.kind, 'donation'); assert.equal(saved.contribution_month, null);
});

test('salary entry requires employee and month, and employee selection suggests salary', async () => {
  let saved;
  const f = fixture(async (route, options) => ({ record: options.body }));
  const props = { kind: 'expenses', record: null, masters, onSaved: (record) => { saved = record; }, onCancel() {} };
  let tree = f.render(f.TransactionForm, props);
  const change = (key, value) => { control(tree, key).props.onChange({ target: { value } }); tree = f.render(f.TransactionForm, props); };
  change('expense_type_id', '3');
  assert.equal(control(tree, 'employee_id').props.required, true); assert.equal(control(tree, 'expense_month').props.required, true);
  change('employee_id', '1'); change('expense_category_id', '1'); change('head', 'Salary');
  assert.equal(control(tree, 'amount').props.value, 1000);
  await find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(saved.employee_id, 1); assert.equal(saved.expense_month, '2026-12-01'); assert.equal(saved.amount, 1000);
});

test('editing retains an inactive original contributor and uses PUT', async () => {
  const f = fixture(async (route, options) => ({ record: options.body }));
  const props = { kind: 'contributions', record: { id: 9, contributor_id: 2, received_date: '2026-11-10', kind: 'monthly', contribution_month: '2026-10-01', amount: 50, payment_mode_id: 1 }, masters, onSaved() {}, onCancel() {} };
  const tree = f.render(f.TransactionForm, props);
  assert(nodes(control(tree, 'contributor_id')).some((node) => node.type === 'option' && node.props.value === 2));
  await find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(f.requests[0][0], '/tms/transactions/contributions/9'); assert.equal(f.requests[0][1].method, 'PUT');
});

test('list shows full-period totals, pagination, and confirms deletion before sending it', async () => {
  const f = fixture(async (route) => {
    if (route.endsWith('/bootstrap')) return masters;
    if (!route.includes('?')) return { ok: true };
    const query = new URL(route, 'http://local').searchParams;
    return { from: query.get('from'), to: query.get('to'), page: Number(query.get('page')), total: 51, amount: 1000,
      records: [{ id: 1, contributor_name: 'Donor', kind: 'monthly', contribution_month: '2026-12-01', received_date: '2026-12-10', amount: 10, created_by: 1, payment_mode_name: 'Cash' }] };
  });
  const props = { kind: 'contributions', user: { id: 1, role: 'admin' } };
  let tree = f.render(f.default, props); f.effects[0](); await new Promise((resolve) => setImmediate(resolve)); tree = f.render(f.default, props);
  assert(find(tree, (node) => node.props?.className === 'temple-transaction-total'));
  assert(find(tree, (node) => node.props?.['aria-label'] === 'Transaction pages'));
  const button = find(tree, (node) => node.type === 'button' && node.props.children === 'Delete');
  button.props.onClick(); tree = f.render(f.default, props);
  assert.equal(f.requests.filter((entry) => entry[1]?.method === 'DELETE').length, 0);
  const confirmation = find(tree, (node) => node.props?.['aria-label'] === 'Confirm deletion');
  await confirmation.props.onSubmit({ preventDefault() {} });
  const deletion = f.requests.find((entry) => entry[1]?.method === 'DELETE');
  assert.equal(deletion[0], '/tms/transactions/contributions/1'); assert.equal(deletion[1].body.reason, null);
});

test('manager action visibility matches same-day ownership rules', () => {
  const f = fixture(async () => ({}));
  const record = { created_by: 1, exp_date: '2026-12-10' };
  assert(f.mayModify({ id: 1, role: 'manager' }, record, 'exp_date', '2026-12-10'));
  assert(!f.mayModify({ id: 2, role: 'manager' }, record, 'exp_date', '2026-12-10'));
  assert(!f.mayModify({ id: 1, role: 'manager' }, record, 'exp_date', '2026-12-11'));
  assert(f.mayModify({ id: 2, role: 'admin' }, record, 'exp_date', '2026-12-11'));
});
