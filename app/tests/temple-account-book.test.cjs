const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

function fixture({ failDownload = false, failLoad = false, empty = false } = {}) {
  const states = []; let index = 0; const effects = [], requests = [], downloads = [];
  const mod = { exports: {} };
  const code = esbuild.transformSync(fs.readFileSync(path.join(__dirname, '../src/screens/TempleAccountBook.jsx'), 'utf8') + '\nexport { currentFinancialYear };', { loader: 'jsx', format: 'cjs' }).code;
  vm.runInNewContext(code, { React, module: mod, exports: mod.exports, AbortController, URLSearchParams, Intl, Date,
    require(name) {
      if (name === 'react') return {
        useState(initial) { const slot = index++; if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
          return [states[slot], (value) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }]; },
        useEffect(fn) { effects.push(fn); },
      };
      return {
        api: async (route) => {
          requests.push(route); if (failLoad) throw Error('Unavailable');
          const params = new URL(route, 'http://local').searchParams;
          const month = params.get('month'), year = params.get('year');
          const from = year ? `${year}-04-01` : month + '-01';
          return { month, year, period: year ? 'annual' : 'monthly', from, to: year ? `${Number(year) + 1}-03-31` : month + '-28',
            label: year ? `FY ${year}-${String(Number(year) + 1).slice(-2)}` : 'Selected Month',
            entries: empty ? [] : [{ id: 'credit-1', date: from, particulars: 'Monthly contribution - Donor', credit: 100, debit: 0 }], totals: { credit: empty ? 0 : 100, debit: 0, net: empty ? 0 : 100 } };
        },
        downloadFile: async (...args) => { downloads.push(args); if (failDownload) throw Error('PDF unavailable'); },
      };
    },
  });
  return { requests, downloads, effects, currentFinancialYear: mod.exports.currentFinancialYear, render() { index = 0; effects.length = 0; return mod.exports.default(); },
    async load() { effects[0](); await new Promise((resolve) => setImmediate(resolve)); },
  };
}
const nodes = (tree) => !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
const find = (tree, fn) => nodes(tree).find(fn);

test('book displays entries and totals, downloads the selected month PDF, and hides stale results', async () => {
  const f = fixture(); f.render(); await f.load(); let tree = f.render();
  assert(find(tree, (node) => node.type === 'table'));
  assert(find(tree, (node) => node.type === 'tfoot'));
  const month = find(tree, (node) => node.props?.id === 'account-book-month').props.value;
  await find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.onClick();
  assert.equal(f.downloads[0][0], `/tms/reports/monthly-book/pdf?month=${month}`);
  assert.equal(f.downloads[0][1], `TMS-Account-Book-${month}.pdf`);
  find(tree, (node) => node.props?.id === 'account-book-month').props.onChange({ target: { value: '2024-02' } });
  tree = f.render(); assert(!find(tree, (node) => node.type === 'table'));
  await f.load(); tree = f.render();
  assert(find(tree, (node) => node.type === 'table'));
  assert(f.requests.at(-1).includes('month=2024-02'));
});

test('empty month keeps the zero-total book downloadable', async () => {
  const f = fixture({ empty: true }); f.render(); await f.load(); const tree = f.render();
  assert(find(tree, (node) => node.props?.className === 'book-empty'));
  assert.equal(find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.disabled, false);
});

test('download errors keep the visible account book intact', async () => {
  const f = fixture({ failDownload: true }); f.render(); await f.load(); let tree = f.render();
  await find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.onClick(); tree = f.render();
  assert(find(tree, (node) => node.props?.role === 'alert'));
  assert(find(tree, (node) => node.type === 'table'));
});

test('invalid month prevents requests and disables PDF download', async () => {
  const f = fixture(); let tree = f.render();
  find(tree, (node) => node.props?.id === 'account-book-month').props.onChange({ target: { value: '' } });
  f.render(); await f.load(); tree = f.render();
  assert.equal(f.requests.length, 0);
  assert.equal(find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.disabled, true);
});

test('report load errors offer retry and do not display stale totals', async () => {
  const f = fixture({ failLoad: true }); f.render(); await f.load(); const tree = f.render();
  assert(find(tree, (node) => node.type === 'button' && node.props.children === 'Retry'));
  assert(!find(tree, (node) => node.type === 'table'));
});

test('financial-year default changes on April 1 rather than January 1', () => {
  const f = fixture();
  assert.equal(f.currentFinancialYear(new Date(2026, 0, 1)), '2025');
  assert.equal(f.currentFinancialYear(new Date(2026, 2, 31)), '2025');
  assert.equal(f.currentFinancialYear(new Date(2026, 3, 1)), '2026');
});

test('annual selection uses the financial-year endpoint and PDF name', async () => {
  const f = fixture(); f.render(); await f.load(); let tree = f.render();
  find(tree, (node) => node.props?.id === 'account-book-period').props.onChange({ target: { value: 'annual' } });
  tree = f.render(); assert(!find(tree, (node) => node.type === 'table'));
  find(tree, (node) => node.props?.id === 'account-book-year').props.onChange({ target: { value: '2023' } });
  f.render(); await f.load(); tree = f.render();
  assert(f.requests.at(-1).includes('/annual-book?year=2023'));
  assert(find(tree, (node) => node.type === 'table'));
  await find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.onClick();
  assert.equal(f.downloads[0][0], '/tms/reports/annual-book/pdf?year=2023');
  assert.equal(f.downloads[0][1], 'TMS-Account-Book-FY-2023-24.pdf');
  find(tree, (node) => node.props?.id === 'account-book-year').props.onChange({ target: { value: '9999' } });
  f.render(); await f.load(); tree = f.render();
  assert.equal(find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.disabled, true);
});
