const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

// Load the real Express routes with an in-memory DB boundary; never read .env.
function fixture() {
  const users = new Map([
    [1, { id: 1, name: 'Farm Admin', role: 'admin', bro_access: 1, temple_role: null }],
    [2, { id: 2, name: 'Temple Manager', role: 'staff', bro_access: null, temple_role: 'manager' }],
    [3, { id: 3, name: 'Both Admin', role: 'admin', bro_access: 3, temple_role: 'admin' }],
    [4, { id: 4, name: 'No Access', role: 'staff', bro_access: null, temple_role: null }],
  ]);
  const pinHash = bcrypt.hashSync('1234', 4);
  const queries = [];
  let failDatabase = false;
  const db = { async query(sql, params = []) {
    queries.push({ sql, params });
    if (failDatabase) throw new Error('Simulated database failure');
    if (sql.includes('FROM users u')) return [[users.get(params[0])].filter(Boolean)];
    if (sql.includes('WHERE phone = ?')) {
      const user = users.get(Number(params[0].slice(-1)));
      return [user ? [{ ...user, pin_hash: pinHash }] : []];
    }
    if (sql.includes('GROUP BY month ORDER BY month')) {
      return [[{ month: '2026-01', contributions: '100.10', expenses: '30.05' }]];
    }
    if (sql.includes('GROUP BY c.id, c.name')) return [[{ id: 1, name: 'Daily Pooja', total: '30.05' }]];
    if (sql.includes('GROUP BY et.id, et.name')) return [[{ id: 1, name: 'Flower', total: '30.05' }]];
    if (sql.includes('COALESCE(SUM(amount), 0) AS total FROM temple_expenses')) return [[{ total: '20.00' }]];
    if (sql.includes('COUNT(*)')) return [[{ total: 0 }]];
    return [[]];
  } };
  const cache = new Map();
  function load(filename) {
    if (filename === path.resolve(__dirname, '../src/db.js')) return db;
    if (cache.has(filename)) return cache.get(filename).exports;
    const mod = { exports: {} };
    cache.set(filename, mod);
    const baseRequire = createRequire(filename);
    const localRequire = (name) => {
      if (name === 'dotenv') return { config() {} };
      if (name.startsWith('.')) return load(baseRequire.resolve(name));
      return baseRequire(name);
    };
    new Function('require', 'module', 'exports', '__filename', '__dirname', fs.readFileSync(filename, 'utf8'))(
      localRequire, mod, mod.exports, filename, path.dirname(filename));
    return mod.exports;
  }
  return { app: load(path.resolve(__dirname, '../src/index.js')), users, queries,
    fail() { failDatabase = true; } };
}

test('shared login enforces independent BRO and TMS access', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'application-access-test-only';
  const { app, users, queries, fail } = fixture();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function request(route, id, options = {}) {
    // Deliberately stale admin claim: access and role must come from the database.
    const token = id == null ? null : jwt.sign({ id, role: 'admin' }, process.env.JWT_SECRET);
    const response = await fetch(base + route, { ...options, headers: {
      'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}),
    } });
    const body = response.headers.get('content-type')?.startsWith('application/pdf')
      ? Buffer.from(await response.arrayBuffer()) : await response.json();
    return { status: response.status, body };
  }

  await t.test('health stays public; business endpoints require login', async () => {
    assert.equal((await request('/health')).status, 200);
    assert.equal((await request('/sales')).status, 401);
    assert.equal((await request('/tms/dashboard?from=2026-01-01&to=2026-02-28')).status, 401);
  });
  await t.test('BRO-only users retain BRO access and cannot enter TMS', async () => {
    assert.equal((await request('/sales', 1)).status, 200);
    assert.equal((await request('/masters/bootstrap', 1)).status, 200);
    assert.equal((await request('/tms/dashboard?from=2026-01-01&to=2026-02-28', 1)).status, 403);
  });
  await t.test('temple managers cannot use any BRO endpoint, including mutations', async () => {
    for (const route of ['/sales', '/expenses', '/masters/bootstrap', '/dashboard/summary', '/export/excel', '/accounts']) {
      assert.equal((await request(route, 2)).status, 403, route);
    }
    assert.equal((await request('/sales', 2, { method: 'POST', body: '{}' })).status, 403);
    assert.equal((await request('/tms/masters/expense-types', 1)).status, 403);
    assert.equal((await request('/tms/transactions/contributions', 1, { method: 'POST', body: '{}' })).status, 403);
    assert.equal((await request('/tms/transactions/bootstrap', 2)).status, 200);
    assert.equal((await request('/tms/reports/monthly-book?month=2026-12', 1)).status, 403);
    assert.equal((await request('/tms/reports/monthly-book?month=2026-12', 2)).status, 200);
    assert.equal((await request('/tms/reports/monthly-book/pdf?month=2026-12', 2)).status, 200);
    assert.equal((await request('/tms/reports/annual-book?year=2026', 1)).status, 403);
    assert.equal((await request('/tms/reports/annual-book?year=2026', 2)).status, 200);
    assert.equal((await request('/tms/reports/annual-book/pdf?year=2026', 2)).status, 200);
    assert.equal((await request('/tms/masters/expense-types', 1, { method: 'POST', body: JSON.stringify({ name: 'Blocked' }) })).status, 403);
    assert.equal((await request('/tms/masters/expense-types', 2)).status, 403);
    assert.equal((await request('/tms/masters/expense-categories', 2)).status, 403);
    assert.equal((await request('/tms/masters/employees', 2)).status, 403);
    assert.equal((await request('/tms/masters/contributors', 2)).status, 200);
    const result = await request('/tms/dashboard?from=2026-01-01&to=2026-02-28', 2);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.totals, { contributions: 100.1, expenses: 30.05, net: 70.05 });
    assert.equal(result.body.trend.length, 2);
    assert.equal(result.body.trend[1].expenses, 0);
    assert.equal(result.body.expenseTypes[0].percentage, 100);
    assert.equal(result.body.comparison.expenses.previous, 20);
    assert.equal(result.body.comparison.expenses.difference, 10.05);
  });
  await t.test('both-app admin sees both memberships on login and reload', async () => {
    const login = await request('/auth/login', null, { method: 'POST', body: JSON.stringify({ phone: '9000000003', pin: '1234' }) });
    assert.equal(login.status, 200);
    assert(login.body.token);
    assert.deepEqual(login.body.user.apps, [{ id: 'bro', role: 'admin' }, { id: 'tms', role: 'admin' }]);
    assert.deepEqual((await request('/users/me', 3)).body.user.apps, login.body.user.apps);
    assert.equal((await request('/sales', 3)).status, 200);
    assert.equal((await request('/tms/dashboard?from=2026-01-01&to=2026-02-28', 3)).status, 200);
  });
  await t.test('wrong PIN and accounts without app access are rejected', async () => {
    assert.equal((await request('/auth/login', null, { method: 'POST', body: JSON.stringify({ phone: '9000000003', pin: '9999' }) })).status, 401);
    assert.equal((await request('/auth/login', null, { method: 'POST', body: JSON.stringify({ phone: '9000000004', pin: '1234' }) })).status, 403);
    assert.equal((await request('/sales', 4)).status, 403);
  });
  await t.test('role changes and app revocation apply to existing tokens', async () => {
    users.get(1).role = 'staff';
    assert.equal((await request('/accounts', 1)).status, 403);
    users.get(3).temple_role = null;
    assert.equal((await request('/tms/dashboard?from=2026-01-01&to=2026-02-28', 3)).status, 403);
    assert.equal((await request('/sales', 3)).status, 200);
    users.delete(1);
    assert.equal((await request('/sales', 1)).status, 401);
  });
  await t.test('temple dashboard validates dates and reads only temple transactions', async () => {
    for (const query of ['', '?from=2026-02-30&to=2026-03-01', '?from=2026-03-01&to=2026-01-01']) {
      assert.equal((await request('/tms/dashboard' + query, 2)).status, 400);
    }
    const dashboardQueries = queries.filter((entry) => entry.sql.includes('temple_expenses e') || entry.sql.includes(') activity'));
    assert(dashboardQueries.length > 0);
    assert(dashboardQueries.every((entry) => entry.sql.includes('is_deleted = 0')));
    assert.equal((await request('/tms/missing', 2)).status, 404);
  });
  await t.test('database failures fail closed', async () => {
    fail();
    const original = console.error;
    console.error = () => {};
    try { assert.equal((await request('/sales', 3)).status, 500); }
    finally { console.error = original; }
  });
});
