const router = require('express').Router();
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

// One call at app launch: everything the entry screens need.
router.get('/masters/bootstrap', requireAuth, async (req, res) => {
  const [itemTypes] = await db.query(
    'SELECT id, name FROM item_types WHERE is_active = 1 ORDER BY display_order');
  const [expenseCategories] = await db.query(
    'SELECT id, name FROM expense_categories WHERE is_active = 1 ORDER BY display_order');
  const [paymentModes] = await db.query(
    'SELECT id, name, account_id FROM payment_modes WHERE is_active = 1');
  const [suppliers] = await db.query(
    'SELECT id, name, place FROM suppliers WHERE is_active = 1 ORDER BY name');
  res.json({ itemTypes, expenseCategories, paymentModes, suppliers });
});

module.exports = router;
