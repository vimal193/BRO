const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { renderAccountBook } = require('../src/utils/temple-account-book-pdf');

function fixture() {
  let rows = [
    { id: 1, kind: 'credit', date: '2024-02-01', amount: '100.10', label: 'Donor', contribution_kind: 'monthly', contribution_month: '2024-01', payment_mode: 'Cash', note: null },
    { id: 1, kind: 'debit', date: '2024-02-02', amount: '25.05', label: 'Flowers', category: 'Flower / Daily Pooja', payment_mode: 'UPI', reference: 'ABC', note: 'Morning pooja' },
  ];
  const queries = [];
  const mod = { exports: {} };
  new Function('require', 'module', fs.readFileSync(path.join(__dirname, '../src/utils/temple-account-book.js'), 'utf8'))(() => ({
    async query(sql, params) { queries.push({ sql, params }); return [rows.filter((row) => row.date >= params[0] && row.date <= params[1])]; },
  }), mod);
  const routes = { exports: {} };
  new Function('require', 'module', fs.readFileSync(path.join(__dirname, '../src/routes/temple-reports.js'), 'utf8'))((name) => {
    if (name === '../utils/temple-account-book') return mod.exports;
    if (name === '../utils/temple-account-book-pdf') return { renderAccountBook };
    return require(name);
  }, routes);
  const app = express(); app.use('/reports', routes.exports);
  app.use((err, req, res, next) => res.status(500).json({ error: { message: err.message } }));
  return { app, ...mod.exports, queries, setRows(value) { rows = value; } };
}

test('monthly account book uses cash dates, complete entries, accurate totals, and a PDF export', async (t) => {
  const f = fixture();
  const server = f.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/reports/monthly-book`;
  await t.test('month boundaries include leap days and validate month input', () => {
    assert.equal(f.monthRange('2024-02').to, '2024-02-29');
    assert.equal(f.monthRange('2025-02').to, '2025-02-28');
    assert.equal(f.monthRange('2026-12').to, '2026-12-31');
    assert.equal(f.monthRange('9999-12').to, '9999-12-31');
    for (const value of [null, '', '2026-00', '2026-13', '2026-1', '0000-01', ['2026-01']]) assert.equal(f.monthRange(value), null);
  });
  await t.test('JSON book preserves both sides, receipt month details, and decimal totals', async () => {
    const response = await fetch(base + '?month=2024-02'); const book = await response.json();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(book.totals, { credit: 100.1, debit: 25.05, net: 75.05 });
    assert.equal(book.entries.length, 2);
    assert.notEqual(book.entries[0].id, book.entries[1].id);
    assert.equal(book.entries[0].debit, 0);
    assert(book.entries[0].details.includes('For 2024-01'));
    assert(book.entries[1].details.includes('Flower / Daily Pooja'));
    const query = f.queries[0];
    assert.deepEqual(query.params, ['2024-02-01', '2024-02-29', '2024-02-01', '2024-02-29']);
    assert.equal((query.sql.match(/is_deleted = 0/g) || []).length, 2);
    assert(query.sql.includes('received_date BETWEEN ? AND ?'));
    assert(query.sql.includes('exp_date BETWEEN ? AND ?'));
    assert(query.sql.includes('UNION ALL'));
    assert(query.sql.includes('ORDER BY date, created_at, kind, id'));
    assert(!query.sql.includes('LIMIT'));
  });
  await t.test('download has a valid PDF body and month-specific filename', async () => {
    const response = await fetch(base + '/pdf?month=2024-02');
    const pdf = Buffer.from(await response.arrayBuffer());
    assert.equal(response.status, 200);
    assert(response.headers.get('content-type').startsWith('application/pdf'));
    assert(response.headers.get('content-disposition').includes('TMS-Account-Book-2024-02.pdf'));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
    assert(pdf.toString('latin1').includes('/FontFile2'));
  });
  await t.test('invalid months fail before querying for JSON and PDF', async () => {
    const before = f.queries.length;
    for (const route of ['', '?month=2026-13', '/pdf?month=2026-00', '?month[]=2026-01']) assert.equal((await fetch(base + route)).status, 400);
    assert.equal(f.queries.length, before);
  });
  await t.test('empty month still returns a printable book and zero totals', async () => {
    f.setRows([]);
    const book = await f.loadAccountBook('2026-12');
    assert.deepEqual(book.totals, { credit: 0, debit: 0, net: 0 });
    const pdf = await renderAccountBook(book);
    assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
  });
  await t.test('negative month net, many entries, Tamil, and long text render across pages', async () => {
    f.setRows([{ id: 1, kind: 'debit', date: '2026-12-01', amount: '999.99', label: 'Expense', payment_mode: 'Cash' }]);
    const book = await f.loadAccountBook('2026-12');
    assert.equal(book.totals.net, -999.99);
    book.entries = Array.from({ length: 85 }, (_, index) => ({ ...book.entries[0], id: `debit-${index}`,
      particulars: 'Monthly pooja expense ' + index, details: 'Note: '.repeat(40) + '\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD' }));
    const pdf = await renderAccountBook(book);
    assert((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length > 2);
    const font = require('fontkit').openSync(path.join(__dirname, '../assets/fonts/NotoSansTamil.ttf'));
    for (const point of [0x4e, 0x31, 0x0ba4, 0x20b9]) assert(font.hasGlyphForCodePoint(point));
  });
  await t.test('financial-year bounds run April to March, including leap days', () => {
    assert.deepEqual(f.financialYearRange('2023'), { from: '2023-04-01', to: '2024-03-31', label: 'FY 2023-24' });
    assert.equal(f.financialYearRange('9998').to, '9999-03-31');
    for (const value of ['9999', '0000', '2026-27', '26', '', null, ['2026']]) assert.equal(f.financialYearRange(value), null);
  });
  await t.test('annual JSON/PDF uses the financial year and excludes adjacent-year entries', async () => {
    f.setRows(['2023-03-31', '2023-04-01', '2024-02-29', '2024-03-31', '2024-04-01'].map((date, index) => ({
      id: index + 1, kind: index === 2 ? 'debit' : 'credit', date, amount: '10.25', label: 'Test entry', contribution_kind: 'donation', payment_mode: 'Cash',
    })));
    const annual = base.replace('monthly-book', 'annual-book');
    const response = await fetch(annual + '?year=2023'); const book = await response.json();
    assert.equal(response.status, 200); assert.equal(book.period, 'annual'); assert.equal(book.label, 'FY 2023-24');
    assert.equal(book.from, '2023-04-01'); assert.equal(book.to, '2024-03-31');
    assert.deepEqual(book.entries.map((row) => row.date), ['2023-04-01', '2024-02-29', '2024-03-31']);
    assert.deepEqual(book.totals, { credit: 20.5, debit: 10.25, net: 10.25 });
    const pdf = await fetch(annual + '/pdf?year=2023');
    assert.equal(pdf.status, 200); assert(pdf.headers.get('content-disposition').includes('TMS-Account-Book-FY-2023-24.pdf'));
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    for (const suffix of ['', '?year=9999', '/pdf?year=2023-24']) assert.equal((await fetch(annual + suffix)).status, 400);
  });
});
