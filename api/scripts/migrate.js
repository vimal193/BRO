// Simple forward-only migration runner: applies migrations/*.sql in name order once.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

(async () => {
  const dir = path.join(__dirname, '..', 'migrations');
  const available = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const args = process.argv.slice(2);
  if (args.length && (args[0] !== '--only' || args.length < 2)) {
    throw new Error('Usage: npm run migrate -- [--only <migration.sql> ...]');
  }
  const requested = args.slice(1);
  if (requested.some(name => !available.includes(name))) throw new Error('Unknown migration filename');
  const files = requested.length ? available.filter(name => requested.includes(name)) : available;
  const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
  const config = url ? {
    uri: url,
    ssl: url.includes('proxy.rlwy.net') ? { rejectUnauthorized: false } : undefined,
  } : {
    host: process.env.DB_HOST, port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASS,
    database: process.env.DB_NAME,
  };
  const conn = await mysql.createConnection({ ...config, multipleStatements: true });
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(120) PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  const [done] = await conn.query('SELECT name FROM schema_migrations');
  const applied = new Set(done.map(r => r.name));
  for (const f of files) {
    if (applied.has(f)) { console.log('skip ', f); continue; }
    console.log('apply', f);
    await conn.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
  }
  console.log('migrations complete');
  await conn.end();
})().catch(e => { console.error(e.message); process.exit(1); });
