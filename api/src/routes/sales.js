const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { writeAudit } = require('../utils/audit');
const { canModify, todayISO } = require('../utils/policy');

/* ── Validation ────────────────────────────────────────────── */
const saleSchema = z.object({
  sale_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payment_mode_id: z.number().int().positive(),
  note: z.string().max(255).optional().nullable(),
  lines: z.array(z.object({
    item_type_id: z.number().int().positive(),
    amount: z.number().positive(),
  })).min(1, 'At least one line is required'),
});

const bad = (res, message, code = 'VALIDATION') =>
  res.status(400).json({ error: { code, message } });

/* ── Load one sale with its lines ──────────────────────────── */
async function loadSale(conn, id, { includeDeleted = false } = {}) {
  const [rows] = await conn.query(
    `SELECT s.*, pm.name AS payment_mode_name, u.name AS created_by_name
       FROM sales s
       JOIN payment_modes pm ON pm.id = s.payment_mode_id
       JOIN users u ON u.id = s.created_by
      WHERE s.id = ? ${includeDeleted ? '' : 'AND s.is_deleted = 0'}`,
    [id]
  );
  if (!rows.length) return null;
  const sale = rows[0];
  const [lines] = await conn.query(
    `SELECT si.id, si.item_type_id, it.name AS item_type_name, si.amount
       FROM sale_items si
       JOIN item_types it ON it.id = si.item_type_id
      WHERE si.sale_id = ?
      ORDER BY si.id`,
    [id]
  );
  sale.lines = lines;
  return sale;
}

/* ── POST /sales — create ──────────────────────────────────── */
router.post('/sales', requireAuth, async (req, res, next) => {
  const parsed = saleSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const { sale_date, payment_mode_id, note, lines } = parsed.data;

  // Server computes the total — never trust a client-sent total.
  const total = lines.reduce((s, l) => s + l.amount, 0);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [result] = await conn.query(
      `INSERT INTO sales (sale_date, payment_mode_id, total_amount, note, created_by)
       VALUES (?, ?, ?, ?, ?)`,
      [sale_date, payment_mode_id, total, note || null, req.user.id]
    );
    const saleId = result.insertId;

    await conn.query(
      `INSERT INTO sale_items (sale_id, item_type_id, amount) VALUES ?`,
      [lines.map(l => [saleId, l.item_type_id, l.amount])]
    );

    const sale = await loadSale(conn, saleId);
    await writeAudit(conn, {
      entity: 'sale', entityId: saleId, action: 'create',
      newData: sale, userId: req.user.id,
    });

    await conn.commit();
    res.status(201).json({ sale });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

/* ── GET /sales — list with filters ────────────────────────── */
router.get('/sales', requireAuth, async (req, res, next) => {
  try {
    const { from, to, payment_mode_id, item_type_id } = req.query;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 50);

    const where = ['s.is_deleted = 0'];
    const params = [];
    if (from) { where.push('s.sale_date >= ?'); params.push(from); }
    if (to) { where.push('s.sale_date <= ?'); params.push(to); }
    if (payment_mode_id) { where.push('s.payment_mode_id = ?'); params.push(Number(payment_mode_id)); }
    if (item_type_id) {
      where.push('EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = s.id AND si.item_type_id = ?)');
      params.push(Number(item_type_id));
    }
    const whereSql = 'WHERE ' + where.join(' AND ');

    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM sales s ${whereSql}`, params);

    const [rows] = await db.query(
      `SELECT s.id, s.sale_date, s.total_amount, s.note,
              pm.name AS payment_mode_name, u.name AS created_by_name,
              GROUP_CONCAT(CONCAT(it.name, ' ', si.amount) ORDER BY si.id SEPARATOR ' · ') AS summary
         FROM sales s
         JOIN payment_modes pm ON pm.id = s.payment_mode_id
         JOIN users u ON u.id = s.created_by
         LEFT JOIN sale_items si ON si.sale_id = s.id
         LEFT JOIN item_types it ON it.id = si.item_type_id
         ${whereSql}
         GROUP BY s.id
         ORDER BY s.sale_date DESC, s.id DESC
         LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit]
    );

    res.set('X-Total-Count', total);
    res.json({ sales: rows, page, limit, total });
  } catch (err) { next(err); }
});

/* ── GET /sales/:id ────────────────────────────────────────── */
router.get('/sales/:id', requireAuth, async (req, res, next) => {
  try {
    const sale = await loadSale(db, Number(req.params.id));
    if (!sale) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sale not found' } });
    res.json({ sale });
  } catch (err) { next(err); }
});

/* ── PUT /sales/:id — edit (replaces header + lines) ───────── */
router.put('/sales/:id', requireAuth, async (req, res, next) => {
  const parsed = saleSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const { sale_date, payment_mode_id, note, lines } = parsed.data;
  const id = Number(req.params.id);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const before = await loadSale(conn, id);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sale not found' } });
    }

    const check = canModify(req.user, before, 'sale_date');
    if (!check.ok) {
      await conn.rollback();
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: check.message } });
    }

    const total = lines.reduce((s, l) => s + l.amount, 0);
    await conn.query(
      `UPDATE sales
          SET sale_date = ?, payment_mode_id = ?, total_amount = ?, note = ?,
              updated_by = ?, updated_at = NOW()
        WHERE id = ?`,
      [sale_date, payment_mode_id, total, note || null, req.user.id, id]
    );
    await conn.query('DELETE FROM sale_items WHERE sale_id = ?', [id]);
    await conn.query(
      'INSERT INTO sale_items (sale_id, item_type_id, amount) VALUES ?',
      [lines.map(l => [id, l.item_type_id, l.amount])]
    );

    const after = await loadSale(conn, id);
    await writeAudit(conn, {
      entity: 'sale', entityId: id, action: 'update',
      oldData: before, newData: after, userId: req.user.id,
    });

    await conn.commit();
    res.json({ sale: after });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

/* ── DELETE /sales/:id — soft delete ───────────────────────── */
router.delete('/sales/:id', requireAuth, async (req, res, next) => {
  const id = Number(req.params.id);
  const reason = (req.body?.reason || '').slice(0, 255) || null;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const before = await loadSale(conn, id);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sale not found' } });
    }

    const check = canModify(req.user, before, 'sale_date');
    if (!check.ok) {
      await conn.rollback();
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: check.message } });
    }

    await conn.query(
      `UPDATE sales SET is_deleted = 1, deleted_by = ?, deleted_at = NOW(), delete_reason = ?
        WHERE id = ?`,
      [req.user.id, reason, id]
    );
    await writeAudit(conn, {
      entity: 'sale', entityId: id, action: 'delete',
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

/* ── POST /sales/:id/restore — admin only ──────────────────── */
router.post('/sales/:id/restore', requireAuth, requireAdmin, async (req, res, next) => {
  const id = Number(req.params.id);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const before = await loadSale(conn, id, { includeDeleted: true });
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sale not found' } });
    }

    await conn.query(
      `UPDATE sales SET is_deleted = 0, deleted_by = NULL, deleted_at = NULL, delete_reason = NULL
        WHERE id = ?`,
      [id]
    );
    await writeAudit(conn, {
      entity: 'sale', entityId: id, action: 'restore', userId: req.user.id,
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

/* ── GET /sales/deleted/list — admin: Deleted Items screen ─── */
router.get('/sales/deleted/list', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT s.id, s.sale_date, s.total_amount, s.delete_reason, s.deleted_at,
              u.name AS deleted_by_name
         FROM sales s
         LEFT JOIN users u ON u.id = s.deleted_by
        WHERE s.is_deleted = 1
        ORDER BY s.deleted_at DESC`
    );
    res.json({ sales: rows });
  } catch (err) { next(err); }
});

module.exports = router;
