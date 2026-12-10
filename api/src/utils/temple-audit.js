async function writeTempleAudit(conn, { entity, entityId, action, oldData = null, newData = null, userId }) {
  await conn.query(
    `INSERT INTO temple_audit_log (entity, entity_id, action, old_data, new_data, user_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [entity, entityId, action, oldData ? JSON.stringify(oldData) : null,
      newData ? JSON.stringify(newData) : null, userId]);
}

module.exports = { writeTempleAudit };
