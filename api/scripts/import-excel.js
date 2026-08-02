/**
 * One-time import of SAF.xlsx history into BRO.
 *
 *   npm run import-excel -- "D:\\path\\to\\SAF.xlsx"
 *   npm run import-excel -- "D:\\path\\to\\SAF.xlsx" --undo
 *
 * Safe to re-run: --undo removes everything a previous run inserted
 * (identified by the `migrated` note tag) and nothing else.
 *
 * What it imports
 *   Expenses sheet   → expenses     (394 rows, dates + amounts required)
 *   Sales sheet      → sales        (100 weekly rows, dated at week end, item type "Historical")
 *   Fund Source B:E  → funds        (254 rows; personal columns to the right are ignored)
 *
 * Rows that are summaries ("Total", "Cash On Hand", "Balance Available") or
 * missing a date/amount are skipped and reported at the end.
 */

require('dotenv').config();
const path = require('path');
const XLSX = require('xlsx');
const db = require('../src/db');

const TAG = 'migrated from SAF.xlsx';

/* ── Helpers ───────────────────────────────────────────────── */

/**
 * Excel stores dates as a serial number: whole days since 1899-12-30.
 * Converting that through a JavaScript Date is unsafe, because Date carries a
 * timezone and any UTC/local conversion can push the value across midnight and
 * report the previous day. So the serial is converted arithmetically instead —
 * XLSX.SSF.parse_date_code returns the calendar parts directly, with no
 * timezone involved at any point.
 *
 * Dates are read with cellDates disabled (see sheetRows) so they arrive here as
 * numbers. The Date branch below exists only as a fallback for oddly formatted
 * cells, and uses UTC getters for the same reason.
 */
function toISODate(v) {
  if (v == null || v === '') return null;
  const pad = (n) => String(n).padStart(2, '0');

  if (typeof v === 'number') {
    const p = XLSX.SSF.parse_date_code(v);
    if (!p || !p.y) return null;
    return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  }

  if (v instanceof Date) {
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }

  // "09-06-2024" or "09/06/2024" — day first, as written in the sheet
  const m = String(v).trim().match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;

  const iso = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}

function toAmount(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) || n === 0 ? null : Math.round(n * 100) / 100;
}

// "UPI-Phonepay", "UPI - PhonePe", "UPI -Gpay" … → a seeded payment mode name
function normalisePaymentMode(raw) {
  const s = String(raw || '').toLowerCase().replace(/[\s\-_]/g, '');
  if (s.includes('phonepay') || s.includes('phonepe')) return 'UPI - PhonePe';
  if (s.includes('gpay') || s.includes('googlepay')) return 'UPI - GPay';
  if (s.includes('cash')) return 'Cash';
  return null;
}

/**
 * The sheet's categories predate the current master list, so each row is
 * re-classified from its own category plus keywords in the Head text.
 *
 *   Shop Purchase → Fish Purchase | Accessories Purchase | Pets
 *   Operations    → Utility Bills (EB, water, recharge) | Operations
 *   Land Dev      → skipped (one TreePlanting row, no longer a category)
 *
 * Returns a category name, or null to skip the row entirely.
 */
const PETS_RE = /hamster|persian|\bcat\b|rabbit|\bbird\b|parrot|puppy|\bdog\b|guinea/;
const UTIL_RE = /electric|eb bill|current bill|\bwater\b|recharge|internet|wifi/;
const ACC_RE  = /accessor|aqua ?soil|\bsoil\b|filter|pump|light|medicine|gravel|plant|sea ?star|best aquarium|electrical|imported tank/;
const LIVE_RE = /fish|betta|fighter/;

function classifyCategory(rawCategory, rawHead) {
  const c = String(rawCategory || '').trim().toLowerCase();
  const h = String(rawHead || '').toLowerCase();

  if (c === 'land dev') return null;              // skip
  if (PETS_RE.test(h)) return 'Pets';             // pets win over any source category

  if (c === 'shop purchase') {
    if (ACC_RE.test(h) && !LIVE_RE.test(h)) return 'Accessories Purchase';
    return 'Fish Purchase';
  }
  if (c === 'operations') return UTIL_RE.test(h) ? 'Utility Bills' : 'Operations';
  if (c === 'setup') return 'Setup';
  if (c === 'bus') return 'BUS';
  return 'Operations';
}

/**
 * Match a supplier from the expense head text.
 * Order matters: the most specific pattern that fits wins, so "Betta MDU"
 * is checked before the generic betta/Madurai names. Unmatched rows keep
 * supplier_id NULL — salary, rent and setup materials have no supplier.
 */
const SUPPLIER_PATTERNS = [
  ['Betta MDU',        /betta mdu/],
  ['Chathirapatti',    /chathirapatti/],
  ['Surya Electrical', /surya/],
  ['Best Aquarium',    /best aquarium/],
  ['Muthu Pandi Fish', /muthu ?pandi/],
  ['Chinnasamy',       /chinnasamy/],
  ['Chinathambi',      /chinathambi/],
  ['Irfan Farm',       /irfan/],
  ['Sea Star',         /sea ?star/],
  ['Pollachi Farm',    /pollachi/],
  ['AM Aquarium',      /\bam purchase|am aquarium/],
  ['Kanyakumari',      /kanyakumari/],
  ['DGL Bettas',       /\bdgl\b/],
  ['Arjun Farms',      /arjun/],
  ['Mary Aquatics',    /mary/],
  ['Ramesh',           /ramesh/],
  ['TNEB',             /eb bill|electricity bill|current bill/],
  ['Water',            /\bwater\b|1000 lit/],
];

function matchSupplier(head) {
  const h = String(head || '').toLowerCase();
  for (const [name, re] of SUPPLIER_PATTERNS) {
    if (re.test(h)) return name;
  }
  return null;
}

function isSummaryRow(name) {
  const s = String(name || '').trim().toLowerCase();
  return ['total', 'cash on hand', 'balance available', 'difference',
          'cash in hand (sud)', 'moved to amma account', 'moved to solai account',
          'in hand cash'].includes(s);
}

// Several headers in SAF.xlsx carry stray spaces (" Amount ", " Payment Mode ").
// Trim every key so lookups below can use the clean name.
function sheetRows(wb, name) {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Sheet "${name}" not found in the workbook`);
  // cellDates is deliberately off: raw serial numbers are converted by
  // toISODate without a timezone ever being applied.
  const rows = XLSX.utils.sheet_to_json(ws, { defval: null, raw: true });
  return rows.map((r) => {
    const clean = {};
    for (const [k, v] of Object.entries(r)) clean[String(k).trim()] = v;
    return clean;
  });
}

/* ── Undo ──────────────────────────────────────────────────── */
async function undo() {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [s] = await conn.query('SELECT id FROM sales WHERE note = ?', [TAG]);
    if (s.length) {
      const ids = s.map((r) => r.id);
      await conn.query('DELETE FROM sale_items WHERE sale_id IN (?)', [ids]);
      await conn.query('DELETE FROM audit_log WHERE entity = ? AND entity_id IN (?)', ['sale', ids]);
      await conn.query('DELETE FROM sales WHERE id IN (?)', [ids]);
    }
    const [e] = await conn.query('DELETE FROM expenses WHERE note = ?', [TAG]);
    // Earlier versions of this script imported the Fund Source sheet; clear those too.
    const [f] = await conn.query('DELETE FROM funds WHERE note = ?', [TAG]);
    await conn.commit();
    console.log(`Removed ${s.length} sales, ${e.affectedRows} expenses, ${f.affectedRows} funds.`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/* ── Import ────────────────────────────────────────────────── */
async function run(file) {
  const wb = XLSX.readFile(file);
  console.log(`Reading ${path.basename(file)} — sheets: ${wb.SheetNames.join(', ')}\n`);

  const conn = await db.getConnection();
  const skipped = [];

  try {
    // Admin user owns every migrated row.
    const [[admin]] = await conn.query(
      "SELECT id, name FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
    if (!admin) throw new Error('No admin user found — create one with npm run create-user first.');

    // Lookup maps
    const [pmRows] = await conn.query('SELECT id, name FROM payment_modes');
    const pm = Object.fromEntries(pmRows.map((r) => [r.name, r.id]));
    const [catRows] = await conn.query('SELECT id, name FROM expense_categories');
    const cat = Object.fromEntries(catRows.map((r) => [r.name, r.id]));
    const [supRows] = await conn.query('SELECT id, name FROM suppliers WHERE is_active = 1');
    const sup = Object.fromEntries(supRows.map((r) => [r.name, r.id]));
    const [accRows] = await conn.query("SELECT id, name FROM accounts ORDER BY id");
    const bankAccountId = (accRows.find((a) => a.type !== 'cash') || accRows[0]).id;

    // "Historical" item type for weekly sales with no item breakdown.
    let [[hist]] = await conn.query("SELECT id FROM item_types WHERE name = 'Historical'");
    if (!hist) {
      const [r] = await conn.query(
        "INSERT INTO item_types (name, display_order, is_active) VALUES ('Historical', 99, 1)");
      hist = { id: r.insertId };
      console.log('Created item type "Historical" for imported weekly sales.\n');
    }

    // Show the first few dates as read, so an off-by-one is obvious immediately.
    const preview = sheetRows(wb, 'Expenses').slice(0, 3)
      .map((r) => `${toISODate(r['Date'])}  ${String(r['Head'] || '').slice(0, 28)}`);
    console.log('First rows as read from the sheet:');
    preview.forEach((p) => console.log('  ' + p));
    console.log('Compare these against SAF.xlsx before trusting the rest.\n');

    await conn.beginTransaction();

    /* ── Expenses ── */
    const expRows = sheetRows(wb, 'Expenses');
    let expCount = 0;
    let supCount = 0;
    const byCat = {};
    const bySup = {};
    const missingSuppliers = new Set();
    for (const r of expRows) {
      const date = toISODate(r['Date']);
      const amount = toAmount(r['Amount']);
      const head = String(r['Head'] || '').trim();
      if (!date || !amount || amount < 0 || !head) {
        if (head || amount || date) skipped.push(`Expense "${head || '(no head)'}" — missing date, amount or head`);
        continue;
      }
      const catName = classifyCategory(r['Category'], head);
      if (!catName) { skipped.push(`Expense "${head}" — category no longer used, not imported`); continue; }
      if (!cat[catName]) throw new Error(
        `Expense category "${catName}" is missing. Run npm run migrate first.`);
      const pmName = normalisePaymentMode(r['Payment Mode']) || 'UPI - PhonePe';
      const comments = r['Comments'] ? String(r['Comments']).slice(0, 200) : null;

      const supName = matchSupplier(head);
      const supplierId = supName ? (sup[supName] || null) : null;
      if (supName && !supplierId) missingSuppliers.add(supName);

      await conn.query(
        `INSERT INTO expenses
           (exp_date, head, expense_category_id, amount, payment_mode_id, supplier_id,
            done_by, note, source, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
        [date, head.slice(0, 150), cat[catName], amount, pm[pmName], supplierId,
         r['Done By'] ? String(r['Done By']).trim().slice(0, 60) : null,
         comments ? `${TAG} · ${comments}`.slice(0, 255) : TAG,
         admin.id, `${date} 12:00:00`]
      );
      expCount++;
      byCat[catName] = (byCat[catName] || 0) + 1;
      if (supplierId) { supCount++; bySup[supName] = (bySup[supName] || 0) + 1; }
    }
    console.log(`Expenses: ${expCount} imported`);
    Object.entries(byCat).sort((a, b) => b[1] - a[1])
      .forEach(([k, v]) => console.log(`            ${v.toString().padStart(3)}  ${k}`));
    console.log(`\nSuppliers matched on ${supCount} of ${expCount} expenses ` +
      `(${expCount - supCount} have no supplier, e.g. salary, rent, setup materials)`);
    Object.entries(bySup).sort((a, b) => b[1] - a[1])
      .forEach(([k, v]) => console.log(`            ${v.toString().padStart(3)}  ${k}`));
    if (missingSuppliers.size) {
      console.log('\nThese suppliers are referenced in the sheet but not in the suppliers table:');
      [...missingSuppliers].forEach((s) => console.log('  · ' + s));
      console.log('Add them and re-run with --undo first to attach those expenses.');
    }

    /* ── Sales (weekly) ── */
    const saleRows = sheetRows(wb, 'Sales');
    let saleCount = 0;
    for (const r of saleRows) {
      if (isSummaryRow(r['S.NO'])) continue;
      const date = toISODate(r['Date To']);
      const amount = toAmount(r['Sales Amount']);
      if (!date || !amount || amount < 0) continue;

      const from = toISODate(r['Date From']);
      const [res] = await conn.query(
        `INSERT INTO sales (sale_date, payment_mode_id, total_amount, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [date, pm['Cash'], amount, TAG, admin.id, `${date} 12:00:00`]
      );
      await conn.query(
        'INSERT INTO sale_items (sale_id, item_type_id, amount) VALUES (?, ?, ?)',
        [res.insertId, hist.id, amount]
      );
      saleCount++;
      if (!from) skipped.push(`Sale week ending ${date} — no start date in sheet`);
    }
    console.log(`Sales:    ${saleCount} weekly entries imported (item type "Historical")`);

    /* ── Funds ──
     * Deliberately not imported. The Fund Source sheet records which person's
     * money paid for each expense, so its monthly totals mirror the Expenses
     * sheet to the rupee (correlation 0.99 across two years). Importing it as
     * money coming in would double-count every rupee and make balances wrong.
     * Real capital contributions are recorded in the app under Money → Record
     * movement, from the go-live opening balance onward.
     */

    await conn.commit();

    /* ── Report ── */
    const [[es]] = await conn.query('SELECT COALESCE(SUM(amount),0) t FROM expenses WHERE is_deleted = 0');
    const [[ss]] = await conn.query('SELECT COALESCE(SUM(total_amount),0) t FROM sales WHERE is_deleted = 0');

    const fmt = (n) => '₹' + Number(n).toLocaleString('en-IN');

    console.log('\nTotals now in the database');
    console.log(`  Sales    ${fmt(ss.t)}`);
    console.log(`  Expenses ${fmt(es.t)}`);
    console.log('\n  (Fund Source sheet not imported — it mirrors expenses; see note in this script)');

    if (skipped.length) {
      console.log(`\nSkipped ${skipped.length} row(s):`);
      skipped.slice(0, 20).forEach((s) => console.log('  · ' + s));
      if (skipped.length > 20) console.log(`  … and ${skipped.length - 20} more`);
    }
    console.log('\nDone. To reverse this import: npm run import-excel -- <file> --undo');
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/* ── Entry point ───────────────────────────────────────────── */
(async () => {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const isUndo = args.includes('--undo');

  if (isUndo) {
    await undo();
  } else {
    if (!file) {
      console.log('Usage: npm run import-excel -- "D:\\path\\to\\SAF.xlsx" [--undo]');
      process.exit(1);
    }
    await run(file);
  }
  process.exit(0);
})().catch((e) => {
  console.error('\nImport failed:', e.message);
  console.error('Nothing was saved — the transaction rolled back.');
  process.exit(1);
});
