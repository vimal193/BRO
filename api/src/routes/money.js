const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { writeAudit } = require('../utils/audit');

/* ── Validation ────────────────────────────────────────────── */
const moveSchema = z.object({
  move_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(['deposit', 'withdrawal', 'capital_in', 'capital_out']),
  amount: z.number().positive('Amount must be greater than zero'),
  from_account_id: z.number().int().positive().optional().nullable(),
  to_account_id: z.number().int().positive().optional().nullable(),
  party: z.string().max(60).optional().nullable(),
  note: z.string().max(255).optional().nullable(),
});

// Each kind needs the right accounts, or a balance would move nowhere.
function validateAccounts(d) {
  const needsFrom = ['deposit', 'withdrawal', 'capital_out'].includes(d.kind);
  const needsTo = ['deposit', 'withdrawal', 'capital_in'].includes(d.kind);
  if (needsFrom && !d.from_account_id) return 'Choose the account the money comes from';
  if (needsTo && !d.to_account_id) return 'Choose the account the money goes to';
  if (needsFrom && needsTo && d.from_account_id === d.to_account_id) {
    return 'From and to accounts must be different';
  }
  if (['capital_in', 'capital_out'].includes(d.kind) && !d.party) {
    return 'Enter who the money came from or went to';
  }
  return null;
}

const bad = (res, message, code = 'VALIDATION') =>
  res.status(400).json({ error: { code, message } });

async function loadMove(conn, id, { includeDeleted = false } = {}) {
  const [rows] = await conn.query(
    `SELECT m.*, fa.name AS from_account_name, ta.name AS to_account_name,
            u.name AS created_by_name
       FROM money_movements m
       LEFT JOIN accounts fa ON fa.id = m.from_account_id
       LEFT JOIN accounts ta ON ta.id = m.to_account_id
       JOIN users u ON u.id = m.created_by
      WHERE m.id = ? ${includeDeleted ? '' : 'AND m.is_deleted = 0'}`,
    [id]
  );
  return rows[0] || null;
}

/* ── Accounts & opening balances ───────────────────────────── */

router.get('/accounts', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT id, name, type, opening_balance, opening_date, is_active
         FROM accounts WHERE is_active = 1 ORDER BY id`);
    res.json({ accounts: rows });
  } catch (err) { next(err); }
});

// Set (or change) an account's opening balance — the go-live cutover point.
router.put('/accounts/:id/opening', requireAuth, requireAdmin, async (req, res, next) => {
  const schema = z.object({
    opening_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    opening_balance: z.number(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const id = Number(req.params.id);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[before]] = await conn.query(
      'SELECT id, name, opening_balance, opening_date FROM accounts WHERE id = ?', [id]);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Account not found' } });
    }
    await conn.query(
      'UPDATE accounts SET opening_balance = ?, opening_date = ? WHERE id = ?',
      [parsed.data.opening_balance, parsed.data.opening_date, id]);
    const [[after]] = await conn.query(
      'SELECT id, name, opening_balance, opening_date FROM accounts WHERE id = ?', [id]);
    await writeAudit(conn, {
      entity: 'account', entityId: id, action: 'update',
      oldData: before, newData: after, userId: req.user.id,
    });
    await conn.commit();
    res.json({ account: after });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

/* ── Balances ──────────────────────────────────────────────── */
// opening + sales in + capital/deposits in − expenses out − withdrawals/capital out
router.get('/accounts/balances', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [accounts] = await db.query(
      `SELECT id, name, type, opening_balance, opening_date
         FROM accounts WHERE is_active = 1 ORDER BY id`);

    const out = [];
    for (const a of accounts) {
      if (!a.opening_date) {
        out.push({ ...a, established: false, balance: null });
        continue;
      }
      const since = a.opening_date;

      const [[sales]] = await db.query(
        `SELECT COALESCE(SUM(s.total_amount), 0) t
           FROM sales s JOIN payment_modes pm ON pm.id = s.payment_mode_id
          WHERE s.is_deleted = 0 AND pm.account_id = ? AND s.sale_date >= ?`, [a.id, since]);

      const [[expenses]] = await db.query(
        `SELECT COALESCE(SUM(e.amount), 0) t
           FROM expenses e JOIN payment_modes pm ON pm.id = e.payment_mode_id
          WHERE e.is_deleted = 0 AND pm.account_id = ? AND e.exp_date >= ?`, [a.id, since]);

      const [[moveIn]] = await db.query(
        `SELECT COALESCE(SUM(amount), 0) t FROM money_movements
          WHERE is_deleted = 0 AND to_account_id = ? AND move_date >= ?`, [a.id, since]);

      const [[moveOut]] = await db.query(
        `SELECT COALESCE(SUM(amount), 0) t FROM money_movements
          WHERE is_deleted = 0 AND from_account_id = ? AND move_date >= ?`, [a.id, since]);

      const opening = Number(a.opening_balance || 0);
      out.push({
        ...a,
        established: true,
        opening,
        sales_in: Number(sales.t),
        expenses_out: Number(expenses.t),
        moved_in: Number(moveIn.t),
        moved_out: Number(moveOut.t),
        balance: opening + Number(sales.t) + Number(moveIn.t)
                         - Number(expenses.t) - Number(moveOut.t),
      });
    }
    res.json({ accounts: out });
  } catch (err) { next(err); }
});

/* ── Ledger — a dated statement for one account ────────────── */
router.get('/accounts/:id/ledger', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [[acct]] = await db.query(
      'SELECT id, name, type, opening_balance, opening_date FROM accounts WHERE id = ?', [id]);
    if (!acct) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Account not found' } });
    if (!acct.opening_date) return res.json({ account: acct, established: false, entries: [] });

    const from = req.query.from || acct.opening_date;
    const to = req.query.to || new Date().toISOString().slice(0, 10);

    // Everything before `from` is folded into the opening figure shown at the top.
    const [[priorIn]] = await db.query(
      `SELECT COALESCE(SUM(s.total_amount),0) t FROM sales s
         JOIN payment_modes pm ON pm.id = s.payment_mode_id
        WHERE s.is_deleted = 0 AND pm.account_id = ?
          AND s.sale_date >= ? AND s.sale_date < ?`, [id, acct.opening_date, from]);
    const [[priorOut]] = await db.query(
      `SELECT COALESCE(SUM(e.amount),0) t FROM expenses e
         JOIN payment_modes pm ON pm.id = e.payment_mode_id
        WHERE e.is_deleted = 0 AND pm.account_id = ?
          AND e.exp_date >= ? AND e.exp_date < ?`, [id, acct.opening_date, from]);
    const [[priorMoveIn]] = await db.query(
      `SELECT COALESCE(SUM(amount),0) t FROM money_movements
        WHERE is_deleted = 0 AND to_account_id = ? AND move_date >= ? AND move_date < ?`,
      [id, acct.opening_date, from]);
    const [[priorMoveOut]] = await db.query(
      `SELECT COALESCE(SUM(amount),0) t FROM money_movements
        WHERE is_deleted = 0 AND from_account_id = ? AND move_date >= ? AND move_date < ?`,
      [id, acct.opening_date, from]);

    const openingAtFrom = Number(acct.opening_balance || 0)
      + Number(priorIn.t) + Number(priorMoveIn.t)
      - Number(priorOut.t) - Number(priorMoveOut.t);

    const [entries] = await db.query(
      `(SELECT s.sale_date AS date, 'Sale' AS type,
               COALESCE(s.note, 'Sale') AS description, s.total_amount AS credit, 0 AS debit, s.id AS ref
          FROM sales s JOIN payment_modes pm ON pm.id = s.payment_mode_id
         WHERE s.is_deleted = 0 AND pm.account_id = ? AND s.sale_date BETWEEN ? AND ?)
       UNION ALL
       (SELECT e.exp_date, 'Expense', e.head, 0, e.amount, e.id
          FROM expenses e JOIN payment_modes pm ON pm.id = e.payment_mode_id
         WHERE e.is_deleted = 0 AND pm.account_id = ? AND e.exp_date BETWEEN ? AND ?)
       UNION ALL
       (SELECT m.move_date, CONCAT('In: ', m.kind),
               COALESCE(m.note, COALESCE(m.party, '')), m.amount, 0, m.id
          FROM money_movements m
         WHERE m.is_deleted = 0 AND m.to_account_id = ? AND m.move_date BETWEEN ? AND ?)
       UNION ALL
       (SELECT m.move_date, CONCAT('Out: ', m.kind),
               COALESCE(m.note, COALESCE(m.party, '')), 0, m.amount, m.id
          FROM money_movements m
         WHERE m.is_deleted = 0 AND m.from_account_id = ? AND m.move_date BETWEEN ? AND ?)
       ORDER BY date, type`,
      [id, from, to, id, from, to, id, from, to, id, from, to]);

    let running = openingAtFrom;
    const withBalance = entries.map((e) => {
      running += Number(e.credit) - Number(e.debit);
      return { ...e, credit: Number(e.credit), debit: Number(e.debit), balance: running };
    });

    res.json({
      account: acct, established: true, from, to,
      opening: openingAtFrom, closing: running, entries: withBalance,
    });
  } catch (err) { next(err); }
});

/* ── Reconciliation ────────────────────────────────────────── */
router.post('/accounts/:id/reconcile', requireAuth, requireAdmin, async (req, res, next) => {
  const schema = z.object({
    as_of_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    actual_balance: z.number(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const id = Number(req.params.id);
  const { as_of_date, actual_balance } = parsed.data;

  try {
    const [[acct]] = await db.query(
      'SELECT id, opening_balance, opening_date FROM accounts WHERE id = ?', [id]);
    if (!acct || !acct.opening_date) {
      return bad(res, 'Set an opening balance for this account first', 'NO_OPENING');
    }

    const [[sales]] = await db.query(
      `SELECT COALESCE(SUM(s.total_amount),0) t FROM sales s
         JOIN payment_modes pm ON pm.id = s.payment_mode_id
        WHERE s.is_deleted = 0 AND pm.account_id = ? AND s.sale_date BETWEEN ? AND ?`,
      [id, acct.opening_date, as_of_date]);
    const [[exp]] = await db.query(
      `SELECT COALESCE(SUM(e.amount),0) t FROM expenses e
         JOIN payment_modes pm ON pm.id = e.payment_mode_id
        WHERE e.is_deleted = 0 AND pm.account_id = ? AND e.exp_date BETWEEN ? AND ?`,
      [id, acct.opening_date, as_of_date]);
    const [[mIn]] = await db.query(
      `SELECT COALESCE(SUM(amount),0) t FROM money_movements
        WHERE is_deleted = 0 AND to_account_id = ? AND move_date BETWEEN ? AND ?`,
      [id, acct.opening_date, as_of_date]);
    const [[mOut]] = await db.query(
      `SELECT COALESCE(SUM(amount),0) t FROM money_movements
        WHERE is_deleted = 0 AND from_account_id = ? AND move_date BETWEEN ? AND ?`,
      [id, acct.opening_date, as_of_date]);

    const computed = Number(acct.opening_balance || 0)
      + Number(sales.t) + Number(mIn.t) - Number(exp.t) - Number(mOut.t);
    const difference = Number(actual_balance) - computed;

    await db.query(
      `INSERT INTO account_reconciliations
         (account_id, as_of_date, actual_balance, computed_balance, difference, noted_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, as_of_date, actual_balance, computed, difference, req.user.id]);

    res.json({ as_of_date, computed_balance: computed, actual_balance, difference });
  } catch (err) { next(err); }
});

router.get('/accounts/:id/reconciliations', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT r.*, u.name AS noted_by_name
         FROM account_reconciliations r
         JOIN users u ON u.id = r.noted_by
        WHERE r.account_id = ?
        ORDER BY r.as_of_date DESC LIMIT 24`, [Number(req.params.id)]);
    res.json({ reconciliations: rows });
  } catch (err) { next(err); }
});

/* ── Money movements CRUD ──────────────────────────────────── */

router.post('/movements', requireAuth, requireAdmin, async (req, res, next) => {
  const parsed = moveSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const d = parsed.data;
  const problem = validateAccounts(d);
  if (problem) return bad(res, problem);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO money_movements
         (move_date, kind, amount, from_account_id, to_account_id, party, note, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [d.move_date, d.kind, d.amount, d.from_account_id || null, d.to_account_id || null,
       d.party || null, d.note || null, req.user.id]);
    const movement = await loadMove(conn, result.insertId);
    await writeAudit(conn, {
      entity: 'movement', entityId: result.insertId, action: 'create',
      newData: movement, userId: req.user.id,
    });
    await conn.commit();
    res.status(201).json({ movement });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

router.get('/movements', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { from, to, kind } = req.query;
    const where = ['m.is_deleted = 0'];
    const params = [];
    if (from) { where.push('m.move_date >= ?'); params.push(from); }
    if (to) { where.push('m.move_date <= ?'); params.push(to); }
    if (kind) { where.push('m.kind = ?'); params.push(kind); }

    const [rows] = await db.query(
      `SELECT m.id, m.move_date, m.kind, m.amount, m.party, m.note,
              fa.name AS from_account_name, ta.name AS to_account_name,
              u.name AS created_by_name
         FROM money_movements m
         LEFT JOIN accounts fa ON fa.id = m.from_account_id
         LEFT JOIN accounts ta ON ta.id = m.to_account_id
         JOIN users u ON u.id = m.created_by
        WHERE ${where.join(' AND ')}
        ORDER BY m.move_date DESC, m.id DESC
        LIMIT 100`, params);
    res.json({ movements: rows });
  } catch (err) { next(err); }
});

router.get('/movements/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const movement = await loadMove(db, Number(req.params.id));
    if (!movement) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Entry not found' } });
    res.json({ movement });
  } catch (err) { next(err); }
});

router.put('/movements/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const parsed = moveSchema.safeParse(req.body);
  if (!parsed.success) return bad(res, parsed.error.issues[0].message);
  const d = parsed.data;
  const problem = validateAccounts(d);
  if (problem) return bad(res, problem);
  const id = Number(req.params.id);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await loadMove(conn, id);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Entry not found' } });
    }
    await conn.query(
      `UPDATE money_movements
          SET move_date = ?, kind = ?, amount = ?, from_account_id = ?, to_account_id = ?,
              party = ?, note = ?, updated_by = ?, updated_at = NOW()
        WHERE id = ?`,
      [d.move_date, d.kind, d.amount, d.from_account_id || null, d.to_account_id || null,
       d.party || null, d.note || null, req.user.id, id]);
    const after = await loadMove(conn, id);
    await writeAudit(conn, {
      entity: 'movement', entityId: id, action: 'update',
      oldData: before, newData: after, userId: req.user.id,
    });
    await conn.commit();
    res.json({ movement: after });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

router.delete('/movements/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const id = Number(req.params.id);
  const reason = (req.body?.reason || '').slice(0, 255) || null;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await loadMove(conn, id);
    if (!before) {
      await conn.rollback();
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Entry not found' } });
    }
    await conn.query(
      `UPDATE money_movements
          SET is_deleted = 1, deleted_by = ?, deleted_at = NOW(), delete_reason = ?
        WHERE id = ?`, [req.user.id, reason, id]);
    await writeAudit(conn, {
      entity: 'movement', entityId: id, action: 'delete',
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

module.exports = router;
