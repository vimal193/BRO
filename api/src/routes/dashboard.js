const router = require('express').Router();
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

/* ── GET /dashboard/today — Home screen, all roles ─────────── */
router.get('/dashboard/today', requireAuth, async (req, res, next) => {
  try {
    const [[sales]] = await db.query(
      `SELECT COALESCE(SUM(total_amount), 0) AS total, COUNT(*) AS count
         FROM sales WHERE is_deleted = 0 AND sale_date = CURDATE()`
    );
    const [[expenses]] = await db.query(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
         FROM expenses WHERE is_deleted = 0 AND exp_date = CURDATE()`
    );

    // Recent activity across both, newest first
    const [recent] = await db.query(
      `(SELECT 'sale' AS kind, s.id, s.sale_date AS date, s.total_amount AS amount,
               COALESCE(GROUP_CONCAT(CONCAT(it.name, ' ', si.amount) ORDER BY si.id SEPARATOR ' · '), 'Sale') AS label,
               pm.name AS payment_mode_name, s.created_at
          FROM sales s
          JOIN payment_modes pm ON pm.id = s.payment_mode_id
          LEFT JOIN sale_items si ON si.sale_id = s.id
          LEFT JOIN item_types it ON it.id = si.item_type_id
         WHERE s.is_deleted = 0
         GROUP BY s.id)
       UNION ALL
       (SELECT 'expense', e.id, e.exp_date, e.amount, e.head, pm.name, e.created_at
          FROM expenses e
          JOIN payment_modes pm ON pm.id = e.payment_mode_id
         WHERE e.is_deleted = 0)
       ORDER BY date DESC, created_at DESC
       LIMIT 8`
    );

    res.json({
      date: new Date().toISOString().slice(0, 10),
      sales: { total: Number(sales.total), count: sales.count },
      expenses: { total: Number(expenses.total), count: expenses.count },
      recent,
    });
  } catch (err) { next(err); }
});

/* ── GET /dashboard/summary?from=&to= — admin, any date range ── */
router.get('/dashboard/summary', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { from, to } = req.query;
    if (!from || !to) {
      return res.status(400).json({
        error: { code: 'VALIDATION', message: 'from and to dates are required' },
      });
    }

    // Same-length preceding window, for comparison.
    const days = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
    const prevTo = new Date(new Date(from).getTime() - 86400000);
    const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86400000);
    const iso = (d) => d.toISOString().slice(0, 10);

    const rangeTotals = async (f, t) => {
      const [[s]] = await db.query(
        `SELECT COALESCE(SUM(total_amount), 0) AS total FROM sales
          WHERE is_deleted = 0 AND sale_date BETWEEN ? AND ?`, [f, t]);
      const [[e]] = await db.query(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
          WHERE is_deleted = 0 AND exp_date BETWEEN ? AND ?`, [f, t]);
      return { sales: Number(s.total), expenses: Number(e.total) };
    };

    const current = await rangeTotals(from, to);
    const previous = await rangeTotals(iso(prevFrom), iso(prevTo));

    const [expenseByCategory] = await db.query(
      `SELECT ec.name, COALESCE(SUM(e.amount), 0) AS total
         FROM expenses e
         JOIN expense_categories ec ON ec.id = e.expense_category_id
        WHERE e.is_deleted = 0 AND e.exp_date BETWEEN ? AND ?
        GROUP BY ec.id, ec.name
        HAVING total > 0
        ORDER BY total DESC`, [from, to]);

    const [salesByItemType] = await db.query(
      `SELECT it.name, COALESCE(SUM(si.amount), 0) AS total
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         JOIN item_types it ON it.id = si.item_type_id
        WHERE s.is_deleted = 0 AND s.sale_date BETWEEN ? AND ?
        GROUP BY it.id, it.name
        HAVING total > 0
        ORDER BY total DESC`, [from, to]);

    const [bySupplier] = await db.query(
      `SELECT sup.name, COALESCE(SUM(e.amount), 0) AS total
         FROM expenses e
         JOIN suppliers sup ON sup.id = e.supplier_id
        WHERE e.is_deleted = 0 AND e.exp_date BETWEEN ? AND ?
        GROUP BY sup.id, sup.name
        HAVING total > 0
        ORDER BY total DESC
        LIMIT 8`, [from, to]);

    const [byPaymentMode] = await db.query(
      `SELECT pm.name,
              COALESCE(SUM(CASE WHEN t.kind = 'sale' THEN t.amount END), 0) AS sales,
              COALESCE(SUM(CASE WHEN t.kind = 'expense' THEN t.amount END), 0) AS expenses
         FROM payment_modes pm
         LEFT JOIN (
           SELECT 'sale' AS kind, payment_mode_id, total_amount AS amount, sale_date AS d
             FROM sales WHERE is_deleted = 0
           UNION ALL
           SELECT 'expense', payment_mode_id, amount, exp_date FROM expenses WHERE is_deleted = 0
         ) t ON t.payment_mode_id = pm.id AND t.d BETWEEN ? AND ?
        GROUP BY pm.id, pm.name
        ORDER BY pm.id`, [from, to]);

    res.json({
      from, to, days,
      current,
      previous,
      net: current.sales - current.expenses,
      expenseByCategory: expenseByCategory.map(r => ({ ...r, total: Number(r.total) })),
      salesByItemType: salesByItemType.map(r => ({ ...r, total: Number(r.total) })),
      bySupplier: bySupplier.map(r => ({ ...r, total: Number(r.total) })),
      byPaymentMode: byPaymentMode.map(r => ({
        ...r, sales: Number(r.sales), expenses: Number(r.expenses),
      })),
    });
  } catch (err) { next(err); }
});

/* ── GET /dashboard/trend?from=&to= — buckets by day or month ── */
router.get('/dashboard/trend', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { from, to } = req.query;
    if (!from || !to) {
      return res.status(400).json({
        error: { code: 'VALIDATION', message: 'from and to dates are required' },
      });
    }
    const days = Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
    // Short ranges read better day by day; longer ones by month.
    const byDay = days <= 62;
    const fmt = byDay ? '%Y-%m-%d' : '%Y-%m';

    const [salesRows] = await db.query(
      `SELECT DATE_FORMAT(sale_date, ?) AS bucket, SUM(total_amount) AS total
         FROM sales WHERE is_deleted = 0 AND sale_date BETWEEN ? AND ?
        GROUP BY bucket ORDER BY bucket`, [fmt, from, to]);
    const [expenseRows] = await db.query(
      `SELECT DATE_FORMAT(exp_date, ?) AS bucket, SUM(amount) AS total
         FROM expenses WHERE is_deleted = 0 AND exp_date BETWEEN ? AND ?
        GROUP BY bucket ORDER BY bucket`, [fmt, from, to]);

    const salesMap = Object.fromEntries(salesRows.map(r => [r.bucket, Number(r.total)]));
    const expMap = Object.fromEntries(expenseRows.map(r => [r.bucket, Number(r.total)]));

    const names = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const series = [];
    const cursor = new Date(from + 'T00:00:00');
    const end = new Date(to + 'T00:00:00');
    while (cursor <= end) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, '0');
      if (byDay) {
        const dd = String(cursor.getDate()).padStart(2, '0');
        const bucket = `${y}-${m}-${dd}`;
        series.push({
          bucket,
          label: `${cursor.getDate()} ${names[cursor.getMonth()]}`,
          sales: salesMap[bucket] || 0,
          expenses: expMap[bucket] || 0,
        });
        cursor.setDate(cursor.getDate() + 1);
      } else {
        const bucket = `${y}-${m}`;
        series.push({
          bucket,
          label: `${names[cursor.getMonth()]} ${String(y).slice(2)}`,
          sales: salesMap[bucket] || 0,
          expenses: expMap[bucket] || 0,
        });
        cursor.setDate(1);
        cursor.setMonth(cursor.getMonth() + 1);
      }
    }

    res.json({ from, to, granularity: byDay ? 'day' : 'month', series });
  } catch (err) { next(err); }
});

// Daily summary for both roles; dates are inclusive.
router.get('/dashboard/daily-summary', requireAuth, async (req, res, next) => {
  const { from, to } = req.query;
  const validDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  if (!validDate(from) || !validDate(to) || from > to) {
    return res.status(400).json({
      error: { code: 'VALIDATION', message: 'Provide valid from and to dates (YYYY-MM-DD), with from on or before to' },
    });
  }

  try {
    // Aggregate independently before combining, so sales and expenses cannot multiply each other.
    const [rows] = await db.query(
      `SELECT DATE_FORMAT(d, '%Y-%m-%d') AS date,
              SUM(sales) AS sales, SUM(expenses) AS expenses
         FROM (
           SELECT sale_date AS d, SUM(total_amount) AS sales, 0 AS expenses
             FROM sales WHERE is_deleted = 0 AND sale_date BETWEEN ? AND ?
            GROUP BY sale_date
           UNION ALL
           SELECT exp_date AS d, 0 AS sales, SUM(amount) AS expenses
             FROM expenses WHERE is_deleted = 0 AND exp_date BETWEEN ? AND ?
            GROUP BY exp_date
         ) daily
        GROUP BY d ORDER BY d`, [from, to, from, to]);

    const byDate = new Map(rows.map(row => [row.date, row]));
    const daily = [];
    let salesCents = 0;
    let expensesCents = 0;
    const cursor = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    while (cursor <= end) {
      const date = cursor.toISOString().slice(0, 10);
      const row = byDate.get(date);
      const sales = Math.round(Number(row?.sales || 0) * 100);
      const expenses = Math.round(Number(row?.expenses || 0) * 100);
      salesCents += sales;
      expensesCents += expenses;
      daily.push({ date, sales: sales / 100, expenses: expenses / 100, net: (sales - expenses) / 100 });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    res.json({
      from, to, daily,
      totals: {
        sales: salesCents / 100,
        expenses: expensesCents / 100,
        net: (salesCents - expensesCents) / 100,
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
