// Writes one row to audit_log. Pass the same connection when inside a transaction
// so the audit row commits or rolls back together with the change it describes.
async function writeAudit(conn, { entity, entityId, action, oldData = null, newData = null, userId }) {
  await conn.query(
    `INSERT INTO audit_log (entity, entity_id, action, old_data, new_data, user_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      entity,
      entityId,
      action,
      oldData ? JSON.stringify(oldData) : null,
      newData ? JSON.stringify(newData) : null,
      userId,
    ]
  );
}

module.exports = { writeAudit };
