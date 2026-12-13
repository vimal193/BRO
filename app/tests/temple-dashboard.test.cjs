const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

function fixture(empty = false) {
  const states = []; let index = 0; const effects = [];
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/TempleDashboard.jsx'), 'utf8') + '\nexport { initialRange };';
  vm.runInNewContext(esbuild.transformSync(source, { loader: 'jsx', format: 'cjs' }).code, {
    React, module: mod, exports: mod.exports, Date, Intl, URLSearchParams, AbortController,
    require(name) {
      if (name === 'react') return {
        useState(initial) { const slot = index++; if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
          return [states[slot], (value) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }]; },
        useEffect(fn) { effects.push(fn); },
      };
      if (name === 'recharts') return new Proxy({}, { get: () => function Chart() {} });
      return { api: async (route) => {
        const params = new URL(route, 'http://local').searchParams;
        return { from: params.get('from'), to: params.get('to'), totals: { contributions: 500, expenses: empty ? 0 : 300, net: empty ? 500 : 200 }, categories: [], trend: [],
          expenseTypes: empty ? [] : [{ id: 1, name: 'Flower', total: 200, percentage: 66.67 }, { id: 2, name: 'Oil', total: 100, percentage: 33.33 }],
          comparison: { from: '2026-11-18', to: '2026-11-30', days: 13, expenses: { previous: 0, difference: empty ? 0 : 300, percentage: null } } };
      } };
    },
  });
  return { initialRange: mod.exports.initialRange, render() { index = 0; effects.length = 0; return mod.exports.default(); },
    async load() { effects[0](); await new Promise((resolve) => setImmediate(resolve)); } };
}
const nodes = (tree) => !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
const textContent = (node) => typeof node === 'string' || typeof node === 'number' ? String(node) : !node || typeof node !== 'object' ? '' : React.Children.toArray(node.props?.children).map(textContent).join(' ');

test('dashboard displays type amounts/shares and zero-baseline comparison without a fake percentage', async () => {
  const f = fixture(); f.render(); await f.load(); const tree = f.render();
  const chart = nodes(tree).find((node) => node.props?.['aria-label'] === 'Expense type breakdown');
  assert(chart); assert.equal(nodes(chart).filter((node) => node.type === 'li').length, 2);
  assert(/66\.67\s*%/.test(textContent(chart)));
  assert(textContent(tree).includes('No previous expenses'));
  assert(textContent(tree).includes('Compared with'));
  assert(!textContent(tree).includes('Infinity'));
});
test('empty dashboard has no breakdown bars and shows no change', async () => {
  const f = fixture(true); f.render(); await f.load(); const tree = f.render();
  assert(!nodes(tree).some((node) => node.props?.['aria-label'] === 'Expense type breakdown'));
  assert(textContent(tree).includes('No change'));
});
test('dashboard financial-year selection starts on April 1', () => {
  const f = fixture();
  assert.equal(f.initialRange('year', new Date(2026, 2, 31)).from, '2025-04-01');
  assert.equal(f.initialRange('year', new Date(2026, 3, 1)).from, '2026-04-01');
  assert.equal(f.initialRange('month', new Date(2026, 2, 31)).from, '2026-03-01');
});
