const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

/* ── GET /masters/bootstrap ────────────────────────────────── */
router.get('/masters/bootstrap', requireAuth, async (req, res, next) => {
  try {
    const [itemTypes] = await db.query(
      'SELECT id, name FROM item_types WHERE is_active = 1 ORDER BY display_order');
    const [expenseCategories] = await db.query(
      'SELECT id, name FROM expense_categories WHERE is_active = 1 ORDER BY display_order');
    const [paymentModes] = await db.query(
      'SELECT id, name, account_id FROM payment_modes WHERE is_active = 1');
    const [suppliers] = await db.query(
      'SELECT id, name, place, phone FROM suppliers WHERE is_active = 1 ORDER BY name');
    res.json({ itemTypes, expenseCategories, paymentModes, suppliers });
  } catch (err) { next(err); }
});

/* ── GET /suppliers ────────────────────────────────────────── */
router.get('/suppliers', requireAuth, async (req, res, next) => {
  try {
    const search = req.query.search;
    const params = [];
    let sql = 'SELECT id, name, place, phone FROM suppliers WHERE is_active = 1';
    if (search) {
      sql += ' AND name LIKE ?';
      params.push(`%${search}%`);
    }
    sql += ' ORDER BY name';
    const [rows] = await db.query(sql, params);
    res.json({ suppliers: rows });
  } catch (err) { next(err); }
});

/* ── POST /suppliers — staff may create during entry ───────── */
const supplierSchema = z.object({
  name: z.string().min(1, 'Supplier name is required').max(100),
  place: z.string().max(80).optional().nullable(),
  phone: z.string().max(15).optional().nullable(),
});

router.post('/suppliers', requireAuth, async (req, res, next) => {
  const parsed = supplierSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0].message } });
  }
  const { name, place, phone } = parsed.data;
  try {
    // Avoid accidental duplicates from the counter.
    const [existing] = await db.query(
      'SELECT id, name, place, phone FROM suppliers WHERE is_active = 1 AND LOWER(name) = LOWER(?)',
      [name.trim()]
    );
    if (existing.length) return res.status(200).json({ supplier: existing[0], existed: true });

    const [result] = await db.query(
      'INSERT INTO suppliers (name, place, phone, created_by) VALUES (?, ?, ?, ?)',
      [name.trim(), place || null, phone || null, req.user.id]
    );
    const [rows] = await db.query(
      'SELECT id, name, place, phone FROM suppliers WHERE id = ?', [result.insertId]);
    res.status(201).json({ supplier: rows[0] });
  } catch (err) { next(err); }
});

/* ── PUT /suppliers/:id — admin ────────────────────────────── */
router.put('/suppliers/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const parsed = supplierSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0].message } });
  }
  const { name, place, phone } = parsed.data;
  try {
    await db.query(
      'UPDATE suppliers SET name = ?, place = ?, phone = ? WHERE id = ?',
      [name.trim(), place || null, phone || null, Number(req.params.id)]
    );
    const [rows] = await db.query(
      'SELECT id, name, place, phone FROM suppliers WHERE id = ?', [Number(req.params.id)]);
    res.json({ supplier: rows[0] });
  } catch (err) { next(err); }
});

module.exports = router;
