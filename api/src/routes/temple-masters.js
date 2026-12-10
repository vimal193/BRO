const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { writeTempleAudit } = require('../utils/temple-audit');

const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1000-01-01'
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const date = z.string().refine(validDate, 'Enter a valid date (YYYY-MM-DD)');
const money = z.number().finite().min(0, 'Amount cannot be negative')
  .max(9999999999.99, 'Amount is too large').multipleOf(0.01, 'Use at most two decimal places');
const optionalText = (max) => z.string().trim().max(max).nullable().optional().default(null);
const common = { name: z.string().trim().min(1, 'Name is required'), is_active: z.boolean().default(true) };
const orderedSchema = z.object({ ...common, name: common.name.max(80), display_order: z.number().int().min(0).max(2147483647).default(0) }).strict();
const contact = { phone: z.string().trim().regex(/^\d{10,15}$/, 'Phone must contain 10 to 15 digits').nullable().optional().default(null), note: optionalText(255) };

// SQL identifiers come only from this fixed registry, never request input.
const masters = {
  'expense-types': { table: 'temple_expense_types', schema: orderedSchema, order: 'display_order, name, id', adminOnly: true },
  'expense-categories': { table: 'temple_expense_categories', schema: orderedSchema, order: 'display_order, name, id', adminOnly: true },
  contributors: {
    table: 'temple_contributors', order: 'name, id',
    schema: z.object({ ...common, name: common.name.max(100), ...contact, address: optionalText(255),
      monthly_commitment: money.nullable().optional().default(null),
      commitment_start_month: date.refine((value) => value.endsWith('-01'), 'Choose the first day of the commitment month').nullable().optional().default(null),
    }).strict(),
  },
  employees: {
    table: 'temple_employees', order: 'name, id', adminOnly: true,
    schema: z.object({ ...common, name: common.name.max(100), ...contact, designation: optionalText(80),
      monthly_salary: money.default(0), joined_on: date.nullable().optional().default(null), left_on: date.nullable().optional().default(null),
    }).strict().refine((value) => !value.joined_on || !value.left_on || value.left_on >= value.joined_on,
      { message: 'Leaving date must be on or after joining date', path: ['left_on'] }),
  },
};

router.use('/:kind', (req, res, next) => {
  if (!Object.hasOwn(masters, req.params.kind)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown temple master' } });
  }
  req.templeMaster = masters[req.params.kind];
  if (req.templeMaster.adminOnly && req.user.role !== 'admin') {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only admins can access this master' } });
  }
  next();
});

const serialize = (row) => {
  const result = { ...row, is_active: Boolean(row.is_active) };
  for (const key of ['monthly_commitment', 'monthly_salary']) {
    if (result[key] != null) result[key] = Number(result[key]);
  }
  return result;
};

router.get('/:kind', async (req, res, next) => {
  try {
    const master = req.templeMaster;
    const [rows] = await db.query(`SELECT * FROM ${master.table} ORDER BY ${master.order}`);
    res.json({ records: rows.map(serialize) });
  } catch (err) { next(err); }
});

async function save(req, res, next) {
  const updating = req.method === 'PUT';
  const id = Number(req.params.id);
  if (updating && (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1 || id > 4294967295)) {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'Invalid record ID' } });
  }
  const master = req.templeMaster;
  const parsed = master.schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION', message: parsed.error.issues[0].message } });
  const data = parsed.data;
  const columns = Object.keys(data);
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    let before = null;
    let entityId = id;
    if (updating) {
      [[before]] = await conn.query(`SELECT * FROM ${master.table} WHERE id = ? FOR UPDATE`, [id]);
      if (!before) {
        await conn.rollback();
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
      }
      await conn.query(`UPDATE ${master.table} SET ${columns.map((column) => `${column} = ?`).join(', ')}, updated_by = ?, updated_at = NOW() WHERE id = ?`,
        [...columns.map((column) => data[column]), req.user.id, id]);
    } else {
      const [result] = await conn.query(`INSERT INTO ${master.table} (${columns.join(', ')}, created_by) VALUES (${columns.map(() => '?').join(', ')}, ?)`,
        [...columns.map((column) => data[column]), req.user.id]);
      entityId = result.insertId;
    }
    const [[record]] = await conn.query(`SELECT * FROM ${master.table} WHERE id = ?`, [entityId]);
    await writeTempleAudit(conn, { entity: master.table, entityId, action: updating ? 'update' : 'create',
      oldData: before, newData: record, userId: req.user.id });
    await conn.commit();
    res.status(updating ? 200 : 201).json({ record: serialize(record) });
  } catch (err) {
    if (conn) await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'DUPLICATE', message: 'This name already exists. Edit the existing record instead.' } });
    next(err);
  } finally { if (conn) conn.release(); }
}

router.post('/:kind', save);
router.put('/:kind/:id', save);
module.exports = router;
