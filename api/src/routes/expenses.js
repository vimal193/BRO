const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { writeAudit } = require('../utils/audit');
const { canModify } = require('../utils/policy');

/* ── Validation ────────────────────────────────────────────── */
const expenseSchema = z.object({
  exp_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  head: z.string().min(1, 'Head is required').max(150),
  expense_category_id: z.number().int().positive(),
  amount: z.number().positive('Amount must be greater than zero'),
  payment_mode_id: z.number().int().positive(),
  supplier_id: z.number().int().positive().optional().nullable(),
  done_by: z.string().max(60).optional().nullable(),
  note: z.string().max(255).optional().nullable(),
});

const bad = (res, message, code = 'VALIDATION') =>
  res.status(400).json({ error: { code, message } });

/* ── Load one expense ──────────────────────────────────────── */
async function loadExpense(conn, id, { includeDeleted = false } = {}) {
  const [rows] = await conn.query(
    `SELECT e.*, ec.name AS category_name, pm.name AS payment_mode_name,
            sup.name AS supplier_name, u.name AS created_by_name
       FROM expenses e
       JOIN expense_categories ec ON ec.id = e.expense_category_id
       JOIN payment_modes pm ON pm.id = e.payment_mode_id
       LEFT JOIN suppliers sup ON sup.id = e.supplier_id
       JOIN users u ON u.id = e.created_by
      WHERE e.id = ? ${includeDeleted ? '' : 'AND e.is_deleted = 0'}`,
    [id]
  );
  return rows[0] || null;
}

/* ── GET /expenses/deleted/list — admin (must precede /:id) ── */
router.get('/expenses/deleted/list', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT e.id, e.exp_date, e.head, e.amount, e.delete_reason, e.deleted_at,
              u.name AS deleted_by_name
         FROM expenses e
         LEFT JOIN users u ON u.id = e.deleted_by
        WHERE e.is_deleted = 1
        ORDER BY e.deleted_at DESC`
    );
    res.json({ expenses: rows });
  } catch (err) { next(err); }
});

/* ── POST /expenses — create ───────────────────────────────── */
router.post('/expenses', requireAuth, async (req, res, next) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const d = parsed.data;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [result] = await conn.query(
      `INSERT INTO expenses
         (exp_date, head, expense_category_id, amount, payment_mode_id, supplier_id,
          done_by, note, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`,
      [d.exp_date, d.head, d.expense_category_id, d.amount, d.payment_mode_id,
       d.supplier_id || null, d.done_by || req.user.name, d.note || null, req.user.id]
    );
    const id = result.insertId;

    const expense = await loadExpense(conn, id);
    await writeAudit(conn, {
      entity: 'expense', entityId: id, action: 'create',
      newData: expense, userId: req.user.id,
    });

    await conn.commit();
    res.status(201).json({ expense });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

/* ── GET /expenses — list with filters ─────────────────────── */
router.get('/expenses', requireAuth, async (req, res, next) => {
  try {
    const { from, to, expense_category_id, payment_mode_id, source } = req.query;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 50);

    const where = ['e.is_deleted = 0'];
    const params = [];
    if (from) { where.push('e.exp_date >= ?'); params.push(from); }
    if (to) { where.push('e.exp_date <= ?'); params.push(to); }
    if (expense_category_id) { where.push('e.expense_category_id = ?'); params.push(Number(expense_category_id)); }
    if (payment_mode_id) { where.push('e.payment_mode_id = ?'); params.push(Number(payment_mode_id)); }
    if (source) { where.push('e.source = ?'); params.push(source); }
    if (req.query.supplier_id) { where.push('e.supplier_id = ?'); params.push(Number(req.query.supplier_id)); }
    const whereSql = 'WHERE ' + where.join(' AND ');

    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM expenses e ${whereSql}`, params);

    const [rows] = await db.query(
      `SELECT e.id, e.created_by, e.exp_date, e.head, e.amount, e.note, e.source,
              ec.name AS category_name, pm.name AS payment_mode_name,
              sup.name AS supplier_name, u.name AS created_by_name
         FROM expenses e
         JOIN expense_categories ec ON ec.id = e.expense_category_id
         JOIN payment_modes pm ON pm.id = e.payment_mode_id
         LEFT JOIN suppliers sup ON sup.id = e.supplier_id
         JOIN users u ON u.id = e.created_by
         ${whereSql}
         ORDER BY e.exp_date DESC, e.id DESC
         LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit]
    );

    res.set('X-Total-Count', total);
    res.json({ expenses: rows, page, limit, total });
  } catch (err) { next(err); }
});

/* ── GET /expenses/:id ─────────────────────────────────────── */
router.get('/expenses/:id', requireAuth, async (req, res, next) => {
  try {
    const expense = await loadExpense(db, Number(req.params.id));
    if (!expense) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    res.json({ expense });
  } catch (err) { next(err); }
});

/* ── PUT /expenses/:id — edit ──────────────────────────────── */
router.put('/expenses/:id', requireAuth, async (req, res, next) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const d = parsed.data;
  const id = Number(req.params.id);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const before = await loadExpense(conn, id);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    }

    const check = canModify(req.user, before, 'exp_date');
    if (!check.ok) {
      await conn.rollback();
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: check.message } });
    }

    await conn.query(
      `UPDATE expenses
          SET exp_date = ?, head = ?, expense_category_id = ?, amount = ?,
              payment_mode_id = ?, supplier_id = ?, done_by = ?, note = ?,
              updated_by = ?, updated_at = NOW()
        WHERE id = ?`,
      [d.exp_date, d.head, d.expense_category_id, d.amount, d.payment_mode_id,
       d.supplier_id || null, d.done_by || null, d.note || null, req.user.id, id]
    );

    const after = await loadExpense(conn, id);
    await writeAudit(conn, {
      entity: 'expense', entityId: id, action: 'update',
      oldData: before, newData: after, userId: req.user.id,
    });

    await conn.commit();
    res.json({ expense: after });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

/* ── DELETE /expenses/:id — soft delete ────────────────────── */
router.delete('/expenses/:id', requireAuth, async (req, res, next) => {
  const id = Number(req.params.id);
  const reason = (req.body?.reason || '').slice(0, 255) || null;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const before = await loadExpense(conn, id);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    }

    const check = canModify(req.user, before, 'exp_date');
    if (!check.ok) {
      await conn.rollback();
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: check.message } });
    }

    await conn.query(
      `UPDATE expenses SET is_deleted = 1, deleted_by = ?, deleted_at = NOW(), delete_reason = ?
        WHERE id = ?`,
      [req.user.id, reason, id]
    );
    await writeAudit(conn, {
      entity: 'expense', entityId: id, action: 'delete',
      oldData: before, newData: { delete_reason: reason }, userId: req.user.id,
    });

    await conn.commit();
    res.json({ ok: true, id });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

/* ── POST /expenses/:id/restore — admin only ───────────────── */
router.post('/expenses/:id/restore', requireAuth, requireAdmin, async (req, res, next) => {
  const id = Number(req.params.id);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const before = await loadExpense(conn, id, { includeDeleted: true });
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Expense not found' } });
    }

    await conn.query(
      `UPDATE expenses SET is_deleted = 0, deleted_by = NULL, deleted_at = NULL, delete_reason = NULL
        WHERE id = ?`,
      [id]
    );
    await writeAudit(conn, {
      entity: 'expense', entityId: id, action: 'restore', userId: req.user.id,
    });

    await conn.commit();
    res.json({ ok: true, id });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
