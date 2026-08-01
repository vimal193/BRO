// Usage: npm run create-user -- "Vimalan" 9876543210 1234 admin
require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('../src/db');

(async () => {
  const [name, phone, pin, role = 'staff'] = process.argv.slice(2);
  if (!name || !phone || !pin) {
    console.log('Usage: npm run create-user -- "Name" <phone> <pin> [admin|staff]');
    process.exit(1);
  }
  const hash = await bcrypt.hash(pin, 10);
  await db.query(
    'INSERT INTO users (name, phone, pin_hash, role) VALUES (?,?,?,?)',
    [name, phone, hash, role]
  );
  console.log(`User "${name}" (${role}) created.`);
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
