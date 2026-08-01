// Edit / delete policy — Design Document v1.0, Section 5.
// Staff: may edit or soft-delete only their OWN entries, and only on the entry's own date.
// Admin: may edit or soft-delete anything, any date. Nobody hard-deletes.

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// entry: { created_by, <dateField> }  e.g. sale_date / exp_date / fund_date
function canModify(user, entry, dateField) {
  if (user.role === 'admin') return { ok: true };
  if (entry.created_by !== user.id) {
    return { ok: false, message: 'You can only change entries you created' };
  }
  if (String(entry[dateField]) !== todayISO()) {
    return { ok: false, message: 'Older entries can only be changed by admin' };
  }
  return { ok: true };
}

module.exports = { canModify, todayISO };
