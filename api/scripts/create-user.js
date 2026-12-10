// Usage: npm run create-user -- "Vimalan" 9876543210 1234 admin
// Optional final application: bro (default), tms, or both. TMS uses admin/manager.
require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('../src/db');

(async () => {
  const [name, phone, pin, role = 'staff', app = 'bro'] = process.argv.slice(2);
  if (!name || !/^\d{10,15}$/.test(phone || '') || !/^\d{4,6}$/.test(pin || '')
      || !['bro', 'tms', 'both'].includes(app) || !['admin', 'staff', 'manager'].includes(role)
      || (role === 'manager' && app !== 'tms')) {
    console.log('Usage: npm run create-user -- "Name" <phone> <4-6 digit PIN> [admin|staff|manager] [bro|tms|both]');
    process.exit(1);
  }
  const hash = await bcrypt.hash(pin, 10);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      'INSERT INTO users (name, phone, pin_hash, role) VALUES (?,?,?,?)',
      [name, phone, hash, role === 'admin' ? 'admin' : 'staff']);
    if (app !== 'tms') await conn.query('INSERT INTO bro_user_access (user_id) VALUES (?)', [result.insertId]);
    if (app !== 'bro') await conn.query('INSERT INTO temple_user_access (user_id, role) VALUES (?, ?)',
      [result.insertId, role === 'admin' ? 'admin' : 'manager']);
    await conn.commit();
    console.log(`User "${name}" created with ${app} access.`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally { conn.release(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.end());
