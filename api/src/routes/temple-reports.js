const router = require('express').Router();
const { monthRange, loadAccountBook } = require('../utils/temple-account-book');
const { renderAccountBook } = require('../utils/temple-account-book-pdf');

router.use('/monthly-book', (req, res, next) => {
  if (!monthRange(req.query.month)) return res.status(400).json({ error: { code: 'VALIDATION', message: 'Select a valid month (YYYY-MM)' } });
  res.set('Cache-Control', 'no-store');
  next();
});
router.get('/monthly-book', async (req, res, next) => {
  try { res.json(await loadAccountBook(req.query.month)); }
  catch (err) { next(err); }
});
router.get('/monthly-book/pdf', async (req, res, next) => {
  try {
    const book = await loadAccountBook(req.query.month);
    const pdf = await renderAccountBook(book);
    res.type('application/pdf');
    res.attachment(`TMS-Account-Book-${book.month}.pdf`);
    res.send(pdf);
  } catch (err) { next(err); }
});
module.exports = router;
