const db = require('../db');

async function loadUserAccess(id) {
  const [[row]] = await db.query(
    `SELECT u.id, u.name, u.role,
            b.user_id AS bro_access, t.role AS temple_role
       FROM users u
       LEFT JOIN bro_user_access b ON b.user_id = u.id AND b.is_active = 1
       LEFT JOIN temple_user_access t ON t.user_id = u.id AND t.is_active = 1
      WHERE u.id = ? AND u.is_active = 1`, [id]);
  if (!row) return null;
  const apps = [];
  if (row.bro_access != null) apps.push({ id: 'bro', role: row.role });
  if (row.temple_role) apps.push({ id: 'tms', role: row.temple_role });
  return { id: row.id, name: row.name, role: row.role, apps };
}

module.exports = { loadUserAccess };
