const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { canModify, todayISO } = require('../utils/policy');
const { writeTempleAudit } = require('../utils/temple-audit');

const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1000-01-01'
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const date = z.string().refine(validDate, 'Enter a valid date');
const month = date.refine((value) => value.endsWith('-01'), 'Choose a valid month').nullable().optional().default(null);
const id = z.number().int().positive().max(4294967295);
const optionalId = id.nullable().optional().default(null);
const text = (length) => z.string().trim().max(length).nullable().optional().default(null);
const common = {
  amount: z.number().finite().positive('Amount must be greater than zero').max(9999999999.99).multipleOf(0.01, 'Use at most two decimal places'),
  payment_mode_id: id, event_id: optionalId, reference: text(100), note: text(255),
};
const kinds = {
  contributions: {
    table: 'temple_contributions', date: 'received_date',
    schema: z.object({ ...common, contributor_id: id, received_date: date, kind: z.enum(['monthly', 'donation']), contribution_month: month }).strict()
      .refine((value) => value.kind === 'monthly' ? Boolean(value.contribution_month) : value.contribution_month === null,
        { message: 'Monthly contributions require a contribution month; donations do not', path: ['contribution_month'] }),
    joins: 'JOIN temple_contributors c ON c.id = t.contributor_id',
    names: 'c.name AS contributor_name',
    references: { contributor_id: 'temple_contributors' },
  },
  expenses: {
    table: 'temple_expenses', date: 'exp_date',
    schema: z.object({ ...common, exp_date: date, expense_type_id: id, expense_category_id: id,
      head: z.string().trim().min(1, 'Description is required').max(150), employee_id: optionalId,
      expense_month: month, payee: text(100),
    }).strict().refine((value) => !value.employee_id || Boolean(value.expense_month),
      { message: 'Select the payment month for this employee', path: ['expense_month'] }),
    joins: `JOIN temple_expense_types et ON et.id = t.expense_type_id
      JOIN temple_expense_categories ec ON ec.id = t.expense_category_id
      LEFT JOIN temple_employees em ON em.id = t.employee_id`,
    names: 'et.name AS type_name, ec.name AS category_name, em.name AS employee_name',
    references: { expense_type_id: 'temple_expense_types', expense_category_id: 'temple_expense_categories', employee_id: 'temple_employees' },
  },
};
const failure = (status, message) => Object.assign(new Error(message), { status });
const serialize = (row) => ({ ...row, amount: Number(row.amount) });

router.get('/bootstrap', async (req, res, next) => {
  try {
    const queries = {
      contributors: 'SELECT id, name, is_active, monthly_commitment FROM temple_contributors ORDER BY name, id',
      employees: 'SELECT id, name, is_active, monthly_salary FROM temple_employees ORDER BY name, id',
      expenseTypes: 'SELECT id, name, is_active FROM temple_expense_types ORDER BY display_order, name',
      expenseCategories: 'SELECT id, name, is_active FROM temple_expense_categories ORDER BY display_order, name',
      paymentModes: 'SELECT id, name, is_active FROM temple_payment_modes ORDER BY display_order, name',
      events: 'SELECT id, name, expense_category_id, is_deleted FROM temple_events ORDER BY start_date DESC, id DESC',
    };
    const results = await Promise.all(Object.entries(queries).map(async ([key, sql]) => {
      const [rows] = await db.query(sql);
      return [key, rows];
    }));
    res.json({ ...Object.fromEntries(results), today: todayISO() });
  } catch (err) { next(err); }
});

router.use('/:kind', (req, res, next) => {
  if (!Object.hasOwn(kinds, req.params.kind)) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown temple transaction' } });
  req.templeTransaction = kinds[req.params.kind];
  next();
});

const selection = (config) => `SELECT t.*, ${config.names}, pm.name AS payment_mode_name,
  ev.name AS event_name, u.name AS created_by_name FROM ${config.table} t ${config.joins}
  JOIN temple_payment_modes pm ON pm.id = t.payment_mode_id
  LEFT JOIN temple_events ev ON ev.id = t.event_id JOIN users u ON u.id = t.created_by`;

router.get('/:kind', async (req, res, next) => {
  const parsed = z.object({ from: date, to: date,
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }).safeParse(req.query);
  if (!parsed.success || parsed.data.from > parsed.data.to) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Provide a valid date range and page' } });
  }
  const { from, to, page, limit } = parsed.data;
  const config = req.templeTransaction;
  const where = `WHERE t.is_deleted = 0 AND t.${config.date} BETWEEN ? AND ?`;
  try {
    const [[totals]] = await db.query(`SELECT COUNT(*) AS total, COALESCE(SUM(t.amount), 0) AS amount FROM ${config.table} t ${where}`, [from, to]);
    const [records] = await db.query(`${selection(config)} ${where} ORDER BY t.${config.date} DESC, t.id DESC LIMIT ? OFFSET ?`, [from, to, limit, (page - 1) * limit]);
    res.json({ from, to, page, limit, total: Number(totals.total), amount: Number(totals.amount), records: records.map(serialize) });
  } catch (err) { next(err); }
});

async function checkReferences(conn, config, data, before) {
  const references = { ...config.references, payment_mode_id: 'temple_payment_modes' };
  let expenseType;
  for (const [field, table] of Object.entries(references)) {
    if (data[field] == null) continue;
    const [[row]] = await conn.query(`SELECT id, name, is_active FROM ${table} WHERE id = ? FOR UPDATE`, [data[field]]);
    if (!row || (!row.is_active && data[field] !== before?.[field])) throw failure(400, 'Select an active contributor, employee, expense type, category and payment mode as applicable');
    if (field === 'expense_type_id') expenseType = row;
  }
  if (expenseType?.name.trim().toLowerCase() === 'salary' && (!data.employee_id || !data.expense_month)) {
    throw failure(400, 'Salary requires an employee and payment month');
  }
  if (data.event_id != null) {
    const [[event]] = await conn.query('SELECT id, expense_category_id, is_deleted FROM temple_events WHERE id = ? FOR UPDATE', [data.event_id]);
    if (!event || (event.is_deleted && data.event_id !== before?.event_id)) throw failure(400, 'Select an available pooja event');
    if (data.expense_category_id && event.expense_category_id !== data.expense_category_id) throw failure(400, 'The pooja event must match the expense category');
  }
}

async function mutate(req, res, next) {
  const config = req.templeTransaction;
  const creating = req.method === 'POST';
  const deleting = req.method === 'DELETE';
  const recordId = Number(req.params.id);
  if (!creating && (!/^\d+$/.test(req.params.id) || !id.safeParse(recordId).success)) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Invalid record ID' } });
  }
  const parsed = (deleting ? z.object({ reason: text(255) }).strict() : config.schema).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0].message } });
  const data = parsed.data;
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    let before = null;
    let entityId = recordId;
    if (!creating) {
      [[before]] = await conn.query(`SELECT * FROM ${config.table} WHERE id = ? AND is_deleted = 0 FOR UPDATE`, [recordId]);
      if (!before) throw failure(404, 'Transaction not found');
      const allowed = canModify(req.user, before, config.date);
      if (!allowed.ok) throw failure(403, allowed.message);
      if (!deleting && req.user.role !== 'admin' && data[config.date] !== todayISO()) throw failure(403, 'Only admin can move an entry to another date');
    }
    if (deleting) {
      await conn.query(`UPDATE ${config.table} SET is_deleted = 1, deleted_by = ?, deleted_at = NOW(), delete_reason = ? WHERE id = ?`, [req.user.id, data.reason, recordId]);
    } else {
      await checkReferences(conn, config, data, before);
      const columns = Object.keys(data);
      const values = columns.map((column) => data[column]);
      if (creating) {
        const [result] = await conn.query(`INSERT INTO ${config.table} (${columns.join(', ')}, created_by) VALUES (${columns.map(() => '?').join(', ')}, ?)`, [...values, req.user.id]);
        entityId = result.insertId;
      } else {
        await conn.query(`UPDATE ${config.table} SET ${columns.map((column) => `${column} = ?`).join(', ')}, updated_by = ?, updated_at = NOW() WHERE id = ?`, [...values, req.user.id, recordId]);
      }
    }
    const [[after]] = await conn.query(`SELECT * FROM ${config.table} WHERE id = ?`, [entityId]);
    await writeTempleAudit(conn, { entity: config.table, entityId, action: creating ? 'create' : deleting ? 'delete' : 'update',
      oldData: before, newData: after, userId: req.user.id });
    await conn.commit();
    res.status(creating ? 201 : 200).json(deleting ? { ok: true } : { record: serialize(after) });
  } catch (err) {
    if (conn) await conn.rollback();
    if (err.status) return res.status(err.status).json({ error: { code: err.status === 403 ? 'FORBIDDEN' : err.status === 404 ? 'NOT_FOUND' : 'VALIDATION', message: err.message } });
    next(err);
  } finally { if (conn) conn.release(); }
}
router.post('/:kind', mutate);
router.put('/:kind/:id', mutate);
router.delete('/:kind/:id', mutate);
module.exports = router;
