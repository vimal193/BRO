require('dotenv').config();
const db = require('../src/db');

(async () => {
  const [phone, app, role] = process.argv.slice(2);
  const roles = { bro: ['admin', 'staff'], tms: ['admin', 'manager'] };
  if (!/^\d{10,15}$/.test(phone || '') || !roles[app]?.includes(role)) {
    throw new Error('Usage: npm run grant-app-access -- <phone> <bro|tms> <role> (BRO: admin/staff; TMS: admin/manager)');
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[user]] = await conn.query('SELECT id FROM users WHERE phone = ? AND is_active = 1 FOR UPDATE', [phone]);
    if (!user) throw new Error('Active user not found');
    if (app === 'bro') {
      await conn.query('UPDATE users SET role = ? WHERE id = ?', [role, user.id]);
      await conn.query('INSERT INTO bro_user_access (user_id) VALUES (?) ON DUPLICATE KEY UPDATE is_active = 1', [user.id]);
    } else {
      await conn.query(`INSERT INTO temple_user_access (user_id, role) VALUES (?, ?)
        ON DUPLICATE KEY UPDATE role = VALUES(role), is_active = 1`, [user.id, role]);
    }
    await conn.commit();
    console.log(`${app.toUpperCase()} ${role} access granted. Existing access to other apps is unchanged.`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally { conn.release(); }
})().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => db.end());
