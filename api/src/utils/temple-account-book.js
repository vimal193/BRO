const db = require('../db');

function monthRange(month) {
  if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, number] = month.split('-').map(Number);
  return { from: `${month}-01`, to: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10),
    label: new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

function financialYearRange(year) {
  if (typeof year !== 'string' || !/^[1-9]\d{3}$/.test(year) || year === '9999') return null;
  const endYear = Number(year) + 1;
  return { from: `${year}-04-01`, to: `${endYear}-03-31`, label: `FY ${year}-${String(endYear).slice(-2)}` };
}

async function loadAccountBook(value, period = 'monthly') {
  const annual = period === 'annual';
  const range = annual ? financialYearRange(value) : monthRange(value);
  if (!range) throw new Error('Invalid account-book period');
  const [rows] = await db.query(
    `SELECT * FROM (
       SELECT c.id, 'credit' AS kind, c.received_date AS date, c.amount, d.name AS label,
              c.kind AS contribution_kind, DATE_FORMAT(c.contribution_month, '%Y-%m') AS contribution_month,
              NULL AS category, pm.name AS payment_mode, c.reference, c.note, c.created_at
         FROM temple_contributions c JOIN temple_contributors d ON d.id = c.contributor_id
         JOIN temple_payment_modes pm ON pm.id = c.payment_mode_id
        WHERE c.is_deleted = 0 AND c.received_date BETWEEN ? AND ?
       UNION ALL
       SELECT e.id, 'debit', e.exp_date, e.amount, e.head, NULL, NULL,
              CONCAT(et.name, ' / ', ec.name), pm.name, e.reference, e.note, e.created_at
         FROM temple_expenses e JOIN temple_expense_types et ON et.id = e.expense_type_id
         JOIN temple_expense_categories ec ON ec.id = e.expense_category_id
         JOIN temple_payment_modes pm ON pm.id = e.payment_mode_id
        WHERE e.is_deleted = 0 AND e.exp_date BETWEEN ? AND ?
     ) entries ORDER BY date, created_at, kind, id`, [range.from, range.to, range.from, range.to]);
  let credit = 0;
  let debit = 0;
  const entries = rows.map((row) => {
    const cents = Math.round(Number(row.amount) * 100);
    const receipt = row.kind === 'credit';
    if (receipt) credit += cents;
    else debit += cents;
    const particulars = receipt ? `${row.contribution_kind === 'monthly' ? 'Monthly contribution' : 'Donation'} - ${row.label}` : row.label;
    const details = [row.category, receipt && row.contribution_month ? `For ${row.contribution_month}` : null,
      row.payment_mode, row.reference ? `Ref: ${row.reference}` : null, row.note].filter(Boolean).join(' | ');
    return { id: `${row.kind}-${row.id}`, date: row.date, particulars, details,
      credit: receipt ? cents / 100 : 0, debit: receipt ? 0 : cents / 100 };
  });
  return { period, ...(annual ? { year: value } : { month: value }), ...range, entries,
    totals: { credit: credit / 100, debit: debit / 100, net: (credit - debit) / 100 } };
}

module.exports = { monthRange, financialYearRange, loadAccountBook };
