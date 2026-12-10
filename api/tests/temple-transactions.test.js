const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { todayISO } = require('../src/utils/policy');

function fixture() {
  let store = new Map([['temple_contributions', []], ['temple_expenses', []]]);
  let audits = [];
  let failAudit = false;
  const references = new Map([
    ['temple_contributors', [{ id: 1, name: 'Donor', is_active: 1, monthly_commitment: 500 }, { id: 2, name: 'Inactive Donor', is_active: 0 }]],
    ['temple_employees', [{ id: 1, name: 'Priest', is_active: 1, monthly_salary: 1000 }]],
    ['temple_expense_types', [{ id: 1, name: 'Flower', is_active: 1 }, { id: 3, name: 'Salary', is_active: 1 }]],
    ['temple_expense_categories', [{ id: 1, name: 'Daily Pooja', is_active: 1 }, { id: 2, name: 'Pournami', is_active: 1 }]],
    ['temple_payment_modes', [{ id: 1, name: 'Cash', is_active: 1 }]],
    ['temple_events', [{ id: 1, name: 'Pournami December', expense_category_id: 2, is_deleted: 0 }]],
  ]);
  const queries = [];
  const query = (tables, log, sql, params = []) => {
    queries.push({ sql, params });
    if (sql.startsWith('INSERT INTO temple_audit_log')) {
      if (failAudit) throw new Error('Audit failed');
      log.push(params); return [{}];
    }
    const table = sql.match(/(?:FROM|INTO|UPDATE) (temple_\w+)/)?.[1];
    assert(table, sql);
    if (references.has(table)) {
      const rows = references.get(table);
      return [sql.includes('WHERE id = ?') ? rows.filter((row) => row.id === params[0]) : rows];
    }
    assert(tables.has(table), table);
    const rows = tables.get(table);
    if (sql.startsWith('SELECT')) {
      if (sql.includes('WHERE id = ?')) return [rows.filter((row) => row.id === params[0] && (!sql.includes('is_deleted = 0') || !row.is_deleted))];
      const dateKey = table === 'temple_contributions' ? 'received_date' : 'exp_date';
      const selected = rows.filter((row) => !row.is_deleted && row[dateKey] >= params[0] && row[dateKey] <= params[1]);
      if (sql.includes('COUNT(*)')) return [[{ total: selected.length, amount: selected.reduce((sum, row) => sum + row.amount, 0) }]];
      return [selected.sort((a, b) => b.id - a.id).slice(params[3], params[3] + params[2]).map((row) => ({ ...row, payment_mode_name: 'Cash', contributor_name: 'Donor', type_name: 'Flower', category_name: 'Daily Pooja', created_by_name: 'User' }))];
    }
    if (sql.startsWith('INSERT')) {
      const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(',').map((column) => column.trim());
      const record = { ...Object.fromEntries(columns.map((column, index) => [column, params[index]])), id: Math.max(0, ...rows.map((row) => row.id)) + 1, is_deleted: 0 };
      rows.push(record); return [{ insertId: record.id }];
    }
    const record = rows.find((row) => row.id === params.at(-1));
    if (sql.includes('SET is_deleted = 1')) Object.assign(record, { is_deleted: 1, deleted_by: params[0], delete_reason: params[1] });
    else {
      const columns = sql.match(/SET (.*?) WHERE/)[1].split(',').map((part) => part.trim()).filter((part) => part.endsWith('= ?')).map((part) => part.split(' = ')[0]);
      Object.assign(record, Object.fromEntries(columns.map((column, index) => [column, params[index]])));
    }
    return [{}];
  };
  const db = {
    async query(sql, params) { return query(store, audits, sql, params); },
    async getConnection() {
      const copy = structuredClone(store), log = structuredClone(audits);
      return { async beginTransaction() {}, async query(sql, params) { return query(copy, log, sql, params); },
        async commit() { store = copy; audits = log; }, async rollback() {}, release() {} };
    },
  };
  const mod = { exports: {} };
  new Function('require', 'module', fs.readFileSync(path.join(__dirname, '../src/routes/temple-transactions.js'), 'utf8'))((name) => {
    if (name === '../db') return db;
    if (name === '../utils/policy') return require('../src/utils/policy');
    if (name === '../utils/temple-audit') return require('../src/utils/temple-audit');
    return require(name);
  }, mod);
  const app = express(); app.use(express.json());
  app.use('/transactions', (req, res, next) => { req.user = { id: Number(req.headers['x-user'] || 1), role: req.headers['x-role'] || 'admin' }; next(); }, mod.exports);
  app.use((err, req, res, next) => res.status(500).json({ error: { message: 'Unexpected failure' } }));
  return { app, references, queries, get audits() { return audits; }, failAudit() { failAudit = true; } };
}

test('temple contribution and expense workflows', async (t) => {
  const f = fixture(); const today = todayISO();
  const month = today.slice(0, 7) + '-01';
  const server = f.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const request = async (route, body, method = 'POST', role = 'admin', user = 1) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/transactions${route}`, {
      method, headers: { 'Content-Type': 'application/json', 'x-role': role, 'x-user': String(user) }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const contribution = { received_date: today, contributor_id: 1, kind: 'monthly', contribution_month: month, amount: 200.25, payment_mode_id: 1 };
  const expense = { exp_date: today, head: 'Flowers', expense_type_id: 1, expense_category_id: 1, amount: 100.25, payment_mode_id: 1 };
  const range = `?from=${month}&to=${today}&limit=1`;

  await t.test('bootstrap supplies temple-only options and server date', async () => {
    const result = await request('/bootstrap', undefined, 'GET');
    assert.equal(result.status, 200); assert.equal(result.body.today, today);
    assert.equal(result.body.paymentModes[0].name, 'Cash');
    assert.equal(result.body.contributors.length, 2);
  });
  await t.test('partial monthly contributions and donations coexist; totals cover all pages', async () => {
    assert.equal((await request('/contributions', contribution)).status, 201);
    assert.equal((await request('/contributions', { ...contribution, amount: 50 })).status, 201);
    assert.equal((await request('/contributions', { ...contribution, kind: 'donation', contribution_month: null, amount: 75 })).status, 201);
    const list = await request('/contributions' + range, undefined, 'GET');
    assert.equal(list.body.records.length, 1); assert.equal(list.body.total, 3); assert.equal(list.body.amount, 325.25);
    const page2 = await request('/contributions' + range + '&page=2', undefined, 'GET');
    assert.notEqual(page2.body.records[0].id, list.body.records[0].id);
  });
  await t.test('rejects invalid months, amounts, dates, IDs and protected columns', async () => {
    for (const invalid of [{ contribution_month: null }, { contribution_month: today.slice(0, 7) + '-02' },
      { amount: -1 }, { amount: 1.001 }, { contributor_id: 0 }, { received_date: '2026-02-30' }, { created_by: 99 }]) {
      assert.equal((await request('/contributions', { ...contribution, ...invalid })).status, 400, JSON.stringify(invalid));
    }
    assert.equal((await request('/contributions?from=2026-12-01&to=2026-01-01', undefined, 'GET')).status, 400);
    assert.equal((await request('/contributions' + range + '&page=-1', undefined, 'GET')).status, 400);
    assert.equal((await request('/contributions/nope', contribution, 'PUT')).status, 400);
    assert.equal((await request('/constructor', undefined, 'GET')).status, 404);
  });
  await t.test('inactive selections cannot be used in new transactions but historical references can be retained', async () => {
    assert.equal((await request('/contributions', { ...contribution, contributor_id: 2 })).status, 400);
    f.references.get('temple_contributors')[0].is_active = 0;
    assert.equal((await request('/contributions', contribution)).status, 400);
    assert.equal((await request('/contributions/1', { ...contribution, amount: 210 }, 'PUT')).status, 200);
    f.references.get('temple_contributors')[0].is_active = 1;
  });
  await t.test('expenses enforce salary and pooja category rules', async () => {
    assert.equal((await request('/expenses', expense)).status, 201);
    assert.equal((await request('/expenses', { ...expense, expense_type_id: 3 })).status, 400);
    assert.equal((await request('/expenses', { ...expense, employee_id: 1 })).status, 400);
    assert.equal((await request('/expenses', { ...expense, expense_type_id: 3, employee_id: 1, expense_month: month })).status, 201);
    assert.equal((await request('/expenses', { ...expense, event_id: 1 })).status, 400);
    assert.equal((await request('/expenses', { ...expense, expense_category_id: 2, event_id: 1 })).status, 201);
  });
  await t.test('manager can change only own entries dated today and cannot move them to another date', async () => {
    assert.equal((await request('/expenses/1', { ...expense, amount: 120 }, 'PUT', 'manager')).status, 200);
    assert.equal((await request('/expenses/1', expense, 'PUT', 'manager', 2)).status, 403);
    assert.equal((await request('/expenses/1', { ...expense, exp_date: '2000-01-01' }, 'PUT', 'manager')).status, 403);
    const old = await request('/expenses', { ...expense, exp_date: '2000-01-01' }, 'POST', 'manager');
    assert.equal((await request('/expenses/' + old.body.record.id, expense, 'PUT', 'manager')).status, 403);
    assert.equal((await request('/expenses/' + old.body.record.id, { reason: 'Correction' }, 'DELETE', 'manager')).status, 403);
    assert.equal((await request('/expenses/' + old.body.record.id, { reason: 'Correction' }, 'DELETE')).status, 200);
  });
  await t.test('soft deletion removes records and totals without losing the audit history', async () => {
    assert.equal((await request('/expenses/1', { reason: 'Duplicate' }, 'DELETE', 'manager')).status, 200);
    const list = await request('/expenses' + range, undefined, 'GET');
    assert.equal(list.body.total, 2); assert.equal(list.body.amount, 200.5);
    assert.equal((await request('/expenses/1', expense, 'PUT')).status, 404);
    const audit = f.audits.find((row) => row[0] === 'temple_expenses' && row[1] === 1 && row[2] === 'delete');
    assert.equal(JSON.parse(audit[4]).is_deleted, 1); assert.equal(JSON.parse(audit[4]).delete_reason, 'Duplicate');
  });
  await t.test('audit failure rolls back financial changes', async () => {
    const before = (await request('/contributions' + range, undefined, 'GET')).body;
    f.failAudit();
    assert.equal((await request('/contributions', contribution)).status, 500);
    const after = (await request('/contributions' + range, undefined, 'GET')).body;
    assert.equal(after.total, before.total); assert.equal(after.amount, before.amount);
    assert(!f.queries.some(({ sql }) => /(?:INSERT INTO|UPDATE|DELETE FROM) (?:sales|expenses|funds|audit_log)\b/.test(sql)));
  });
});
