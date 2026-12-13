const router = require('express').Router();
const db = require('../db');
const { comparisonWindow, expenseChange } = require('../utils/temple-dashboard');

router.use('/masters', require('./temple-masters'));
router.use('/transactions', require('./temple-transactions'));
router.use('/reports', require('./temple-reports'));

router.get('/dashboard', async (req, res, next) => {
  const { from, to } = req.query;
  const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!validDate(from) || !validDate(to) || from > to) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Provide a valid from and to date range' } });
  }
  try {
    const [monthly] = await db.query(
      `SELECT month, SUM(contributions) AS contributions, SUM(expenses) AS expenses
         FROM (
           SELECT DATE_FORMAT(received_date, '%Y-%m') AS month, SUM(amount) AS contributions, 0 AS expenses
             FROM temple_contributions WHERE is_deleted = 0 AND received_date BETWEEN ? AND ?
            GROUP BY month
           UNION ALL
           SELECT DATE_FORMAT(exp_date, '%Y-%m') AS month, 0 AS contributions, SUM(amount) AS expenses
             FROM temple_expenses WHERE is_deleted = 0 AND exp_date BETWEEN ? AND ?
            GROUP BY month
         ) activity GROUP BY month ORDER BY month`, [from, to, from, to]);
    const [categories] = await db.query(
      `SELECT c.id, c.name, SUM(e.amount) AS total
         FROM temple_expenses e JOIN temple_expense_categories c ON c.id = e.expense_category_id
        WHERE e.is_deleted = 0 AND e.exp_date BETWEEN ? AND ?
        GROUP BY c.id, c.name ORDER BY total DESC`, [from, to]);
    const [expenseTypes] = await db.query(
      `SELECT et.id, et.name, SUM(e.amount) AS total
         FROM temple_expenses e JOIN temple_expense_types et ON et.id = e.expense_type_id
        WHERE e.is_deleted = 0 AND e.exp_date BETWEEN ? AND ?
        GROUP BY et.id, et.name ORDER BY total DESC, et.id`, [from, to]);
    const previous = comparisonWindow(from, to);
    const [[previousExpenses]] = await db.query(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM temple_expenses
        WHERE is_deleted = 0 AND exp_date BETWEEN ? AND ?`, [previous.from, previous.to]);
    const byMonth = new Map(monthly.map((row) => [row.month, row]));
    const trend = [];
    const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
    const end = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
    while (cursor <= end) {
      const month = cursor.toISOString().slice(0, 7);
      const row = byMonth.get(month);
      trend.push({ month, contributions: Number(row?.contributions || 0), expenses: Number(row?.expenses || 0) });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    const contributions = trend.reduce((total, row) => total + Math.round(row.contributions * 100), 0);
    const expenses = trend.reduce((total, row) => total + Math.round(row.expenses * 100), 0);
    res.json({ from, to, totals: { contributions: contributions / 100, expenses: expenses / 100, net: (contributions - expenses) / 100 },
      categories: categories.map((row) => ({ ...row, total: Number(row.total) })), trend,
      expenseTypes: expenseTypes.map((row) => ({ ...row, total: Number(row.total),
        percentage: expenses > 0 ? Math.round(Number(row.total) / (expenses / 100) * 10000) / 100 : 0 })),
      comparison: { ...previous, expenses: expenseChange(expenses / 100, Number(previousExpenses.total)) } });
  } catch (err) { next(err); }
});

router.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such TMS endpoint' } }));
module.exports = router;
