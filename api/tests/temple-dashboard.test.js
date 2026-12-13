const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { comparisonWindow, expenseChange } = require('../src/utils/temple-dashboard');

test('expense comparisons use equal-length UTC periods and handle zero baselines', () => {
  assert.deepEqual(comparisonWindow('2026-12-01', '2026-12-13'), { from: '2026-11-18', to: '2026-11-30', days: 13 });
  assert.deepEqual(comparisonWindow('2024-03-01', '2024-03-31'), { from: '2024-01-30', to: '2024-02-29', days: 31 });
  assert.deepEqual(comparisonWindow('2026-01-01', '2026-01-01'), { from: '2025-12-31', to: '2025-12-31', days: 1 });
  assert.deepEqual(expenseChange(30.05, 20), { current: 30.05, previous: 20, difference: 10.05, percentage: 50.25 });
  assert.equal(expenseChange(0, 100).percentage, -100);
  assert.equal(expenseChange(100, 0).percentage, null);
  assert.equal(expenseChange(0, 0).percentage, null);
});

test('TMS dashboard returns expense types, shares and preceding-period totals', async (t) => {
  const queries = []; let empty = false;
  const db = { async query(sql, params) {
    queries.push({ sql, params });
    if (sql.includes(') activity')) return [empty ? [] : [{ month: '2026-12', contributions: '400', expenses: '300' }]];
    if (sql.includes('GROUP BY et.id')) return [empty ? [] : [{ id: 1, name: 'Flower', total: '200' }, { id: 2, name: 'Oil', total: '100' }]];
    if (sql.includes('GROUP BY c.id')) return [empty ? [] : [{ id: 1, name: 'Daily Pooja', total: '300' }]];
    if (sql.includes('COALESCE(SUM(amount)')) return [[{ total: empty ? 0 : '200' }]];
    throw Error('Unexpected query');
  } };
  const mod = { exports: {} };
  new Function('require', 'module', fs.readFileSync(path.join(__dirname, '../src/routes/temple.js'), 'utf8'))((name) => {
    if (name === '../db') return db;
    if (name === '../utils/temple-dashboard') return { comparisonWindow, expenseChange };
    if (name.startsWith('./temple-')) return express.Router();
    return require(name);
  }, mod);
  const app = express(); app.use(mod.exports);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/dashboard?from=2026-12-01&to=2026-12-13`;
  const response = await fetch(url); const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.totals, { contributions: 400, expenses: 300, net: 100 });
  assert.deepEqual(data.expenseTypes.map((row) => row.percentage), [66.67, 33.33]);
  assert.equal(data.expenseTypes.reduce((sum, row) => sum + row.total, 0), data.totals.expenses);
  assert.deepEqual(data.comparison, { from: '2026-11-18', to: '2026-11-30', days: 13,
    expenses: { current: 300, previous: 200, difference: 100, percentage: 50 } });
  const typeQuery = queries.find((query) => query.sql.includes('GROUP BY et.id'));
  assert(typeQuery.sql.includes('e.is_deleted = 0')); assert(!typeQuery.sql.includes('is_active'));
  assert.deepEqual(typeQuery.params, ['2026-12-01', '2026-12-13']);
  assert.deepEqual(queries.at(-1).params, ['2026-11-18', '2026-11-30']);
  empty = true;
  const zero = await (await fetch(url)).json();
  assert.deepEqual(zero.expenseTypes, []); assert.equal(zero.comparison.expenses.percentage, null);
  assert.equal(zero.comparison.expenses.difference, 0);
});
