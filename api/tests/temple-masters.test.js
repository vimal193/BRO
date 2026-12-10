const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

function fixture() {
  let tables = new Map(['temple_expense_types', 'temple_expense_categories', 'temple_contributors', 'temple_employees'].map((name) => [name, []]));
  let audits = [];
  let auditFailure = false;
  let rollbacks = 0;
  const queries = [];
  function query(store, log, sql, params = []) {
    queries.push(sql);
    if (sql.startsWith('INSERT INTO temple_audit_log')) {
      if (auditFailure) throw new Error('Audit unavailable');
      log.push(params);
      return [{}];
    }
    const [, operation, name] = sql.match(/^(SELECT \* FROM|INSERT INTO|UPDATE) (temple_\w+)/) || [];
    assert(tables.has(name), `Unexpected query: ${sql}`);
    const records = store.get(name);
    if (operation === 'SELECT * FROM') return [sql.includes('WHERE id = ?') ? records.filter((row) => row.id === params[0]) : records];
    let data;
    let id;
    if (operation === 'INSERT INTO') {
      const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(',').map((column) => column.trim());
      data = Object.fromEntries(columns.map((column, index) => [column, params[index]]));
      id = Math.max(0, ...records.map((row) => row.id)) + 1;
    } else {
      const columns = sql.match(/SET (.*?) WHERE/)[1].split(',').map((part) => part.trim()).filter((part) => part.endsWith('= ?')).map((part) => part.split(' = ')[0]);
      id = params.at(-1);
      data = { ...records.find((row) => row.id === id), ...Object.fromEntries(columns.map((column, index) => [column, params[index]])) };
    }
    if (['temple_expense_types', 'temple_expense_categories'].includes(name)
      && records.some((row) => row.id !== id && row.name.toLowerCase() === data.name.toLowerCase())) {
      throw Object.assign(new Error('Duplicate name'), { code: 'ER_DUP_ENTRY' });
    }
    const row = { ...data, id, is_active: data.is_active ? 1 : 0 };
    store.set(name, [...records.filter((record) => record.id !== id), row]);
    return [{ insertId: id }];
  }
  const db = {
    async query(sql, params) { return query(tables, audits, sql, params); },
    async getConnection() {
      const copy = structuredClone(tables);
      const log = structuredClone(audits);
      return {
        async beginTransaction() {},
        async query(sql, params) { return query(copy, log, sql, params); },
        async commit() { tables = copy; audits = log; },
        async rollback() { rollbacks += 1; },
        release() {},
      };
    },
  };
  const auditModule = { exports: {} };
  new Function('module', fs.readFileSync(path.join(__dirname, '../src/utils/temple-audit.js'), 'utf8'))(auditModule);
  const mod = { exports: {} };
  new Function('require', 'module', fs.readFileSync(path.join(__dirname, '../src/routes/temple-masters.js'), 'utf8'))((name) => {
    if (name === '../db') return db;
    if (name === '../utils/temple-audit') return auditModule.exports;
    return require(name);
  }, mod);
  const app = express();
  app.use(express.json());
  app.use('/masters', (req, res, next) => { req.user = { id: 7, role: req.headers['x-role'] || 'admin' }; next(); }, mod.exports);
  app.use((err, req, res, next) => res.status(500).json({ error: { message: 'Save failed' } }));
  return { app, queries, get audits() { return audits; }, get rollbacks() { return rollbacks; }, failAudit() { auditFailure = true; } };
}

test('TMS master entry validates and audits all four master types', async (t) => {
  const f = fixture();
  const server = f.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const request = async (route, body, method = 'POST', role = 'admin') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/masters${route}`, {
      method, headers: { 'Content-Type': 'application/json', 'x-role': role }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  for (const kind of ['expense-types', 'expense-categories', 'contributors', 'employees']) {
    await t.test(`${kind}: create, list, edit, deactivate, reactivate`, async () => {
      const created = await request('/' + kind, { name: '  Example  ' });
      assert.equal(created.status, 201);
      assert.equal(created.body.record.name, 'Example');
      assert.equal(created.body.record.is_active, true);
      assert.equal(created.body.record.created_by, 7);
      let listed = await request('/' + kind, undefined, 'GET');
      assert.equal(listed.body.records.length, 1);
      let updated = await request('/' + kind + '/1', { name: 'Updated', is_active: false }, 'PUT');
      assert.equal(updated.status, 200);
      assert.equal(updated.body.record.is_active, false);
      assert.equal(updated.body.record.updated_by, 7);
      listed = await request('/' + kind, undefined, 'GET');
      assert.equal(listed.body.records[0].is_active, false);
      updated = await request('/' + kind + '/1', { name: 'Updated', is_active: true }, 'PUT');
      assert.equal(updated.body.record.is_active, true);
    });
  }
  await t.test('rejects invalid names, money, phones, dates, IDs and untrusted columns', async () => {
    const invalid = [
      ['expense-types', { name: '   ' }], ['expense-types', { name: 'x', display_order: -1 }],
      ['expense-types', { name: 'x', is_active: 1 }], ['expense-types', { name: 'x', created_by: 99 }],
      ['contributors', { name: 'x', monthly_commitment: -1 }], ['contributors', { name: 'x', monthly_commitment: 1.001 }],
      ['contributors', { name: 'x', commitment_start_month: '2026-02-02' }],
      ['contributors', { name: 'x', phone: '123' }],
      ['employees', { name: 'x', monthly_salary: 10000000000 }],
      ['employees', { name: 'x', joined_on: '2026-02-30' }],
      ['employees', { name: 'x', joined_on: '2026-03-01', left_on: '2026-02-01' }],
    ];
    for (const [kind, body] of invalid) assert.equal((await request('/' + kind, body)).status, 400, JSON.stringify(body));
    assert.equal((await request('/employees/nope', { name: 'x' }, 'PUT')).status, 400);
    assert.equal((await request('/employees/999', { name: 'x' }, 'PUT')).status, 404);
    assert.equal((await request('/users', undefined, 'GET')).status, 404);
    assert.equal((await request('/constructor', undefined, 'GET')).status, 404);
  });
  await t.test('accepts valid contributor and employee fields and decimal amounts', async () => {
    const contributor = await request('/contributors', { name: 'Donor', phone: '9000000000', address: 'Street',
      monthly_commitment: 500.25, commitment_start_month: '2026-12-01', note: 'Family contribution' });
    assert.equal(contributor.status, 201);
    assert.equal(contributor.body.record.monthly_commitment, 500.25);
    const employee = await request('/employees', { name: 'Priest', designation: 'Priest', monthly_salary: 10000.5,
      joined_on: '2026-01-01', left_on: null, phone: null, note: null });
    assert.equal(employee.status, 201);
    assert.equal(employee.body.record.monthly_salary, 10000.5);
  });
  await t.test('duplicate named types return 409 and retain existing data', async () => {
    assert.equal((await request('/expense-types', { name: 'updated' })).status, 409);
    assert.equal((await request('/expense-types', undefined, 'GET')).body.records.length, 1);
  });
  await t.test('managers cannot read or write restricted masters but can maintain contributors', async () => {
    const before = f.queries.length;
    for (const kind of ['expense-types', 'expense-categories', 'employees']) {
      assert.equal((await request('/' + kind, undefined, 'GET', 'manager')).status, 403);
      assert.equal((await request('/' + kind, { name: 'Blocked' }, 'POST', 'manager')).status, 403);
      assert.equal((await request('/' + kind + '/1', { name: 'Blocked' }, 'PUT', 'manager')).status, 403);
    }
    assert.equal(f.queries.length, before);
    assert.equal((await request('/contributors', undefined, 'GET', 'manager')).status, 200);
    const created = await request('/contributors', { name: 'Manager Contributor' }, 'POST', 'manager');
    assert.equal(created.status, 201);
    assert.equal((await request('/contributors/' + created.body.record.id, { name: 'Edited by Manager' }, 'PUT', 'manager')).status, 200);
  });
  await t.test('changes and audit entries commit together; audit failures roll back', async () => {
    assert(f.audits.length > 0);
    const update = f.audits.find((entry) => entry[2] === 'update');
    assert.equal(JSON.parse(update[3]).name, 'Example');
    assert.equal(JSON.parse(update[4]).name, 'Updated');
    assert.equal(update[5], 7);
    const before = f.audits.length;
    f.failAudit();
    assert.equal((await request('/expense-types/1', { name: 'Not committed' }, 'PUT')).status, 500);
    assert.equal((await request('/expense-types', undefined, 'GET')).body.records[0].name, 'Updated');
    assert.equal((await request('/expense-types', { name: 'Not committed' })).status, 500);
    assert.equal((await request('/expense-types', undefined, 'GET')).body.records.length, 1);
    assert.equal(f.audits.length, before);
    assert(f.rollbacks >= 2);
    assert(!f.queries.some((sql) => /(?:INSERT INTO|UPDATE|DELETE FROM) (?:expenses|sales|audit_log|users)\b/.test(sql)));
  });
});
