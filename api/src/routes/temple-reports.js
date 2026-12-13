const router = require('express').Router();
const { monthRange, financialYearRange, loadAccountBook } = require('../utils/temple-account-book');
const { renderAccountBook } = require('../utils/temple-account-book-pdf');

for (const report of [
  { path: '/monthly-book', key: 'month', period: 'monthly', range: monthRange, format: 'YYYY-MM' },
  { path: '/annual-book', key: 'year', period: 'annual', range: financialYearRange, format: 'starting year YYYY (April-March)' },
]) {
  router.use(report.path, (req, res, next) => {
    if (!report.range(req.query[report.key])) return res.status(400).json({ error: { code: 'VALIDATION', message: `Select a valid ${report.key} (${report.format})` } });
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get(report.path, async (req, res, next) => {
    try { res.json(await loadAccountBook(req.query[report.key], report.period)); }
    catch (err) { next(err); }
  });
  router.get(`${report.path}/pdf`, async (req, res, next) => {
    try {
      const book = await loadAccountBook(req.query[report.key], report.period);
      const pdf = await renderAccountBook(book);
      res.type('application/pdf');
      const suffix = report.period === 'annual' ? `FY-${book.year}-${String(Number(book.year) + 1).slice(-2)}` : book.month;
      res.attachment(`TMS-Account-Book-${suffix}.pdf`);
      res.send(pdf);
    } catch (err) { next(err); }
  });
}
module.exports = router;
