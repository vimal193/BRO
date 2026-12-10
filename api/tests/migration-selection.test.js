const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('targeted migrations skip unrelated supplier changes and record only selected files', async () => {
  const queries = [];
  const files = ['001_init.sql', '005_suppliers_seed.sql', '006_temple_schema.sql', '007_bro_user_access.sql'];
  const conn = {
    async query(sql, params) {
      queries.push({ sql, params });
      return sql === 'SELECT name FROM schema_migrations' ? [[{ name: '001_init.sql' }]] : [[]];
    }, async end() {},
  };
  const script = fs.readFileSync(path.join(__dirname, '../scripts/migrate.js'), 'utf8');
  let ended;
  const complete = new Promise((resolve) => { ended = resolve; });
  conn.end = async () => ended();
  new Function('require', '__dirname', 'process', 'console', script)((name) => {
    if (name === 'dotenv') return { config() {} };
    if (name === 'fs') return { readdirSync: () => files, readFileSync: (filename) => 'SQL ' + path.basename(filename) };
    if (name === 'path') return path;
    if (name === 'mysql2/promise') return { createConnection: async () => conn };
    throw new Error(name);
  }, path.join(__dirname, '../scripts'), { argv: ['node', 'migrate.js', '--only', '007_bro_user_access.sql', '006_temple_schema.sql'], env: {}, exit() { throw new Error('Unexpected migration failure'); } }, { log() {}, error() {} });
  await complete;
  assert.deepEqual(queries.filter((row) => row.sql.startsWith('SQL')).map((row) => row.sql), ['SQL 006_temple_schema.sql', 'SQL 007_bro_user_access.sql']);
  assert.deepEqual(queries.filter((row) => row.sql.startsWith('INSERT INTO schema_migrations')).map((row) => row.params[0]), ['006_temple_schema.sql', '007_bro_user_access.sql']);
});

test('production migrations use the Railway connection URL and skip already-applied files', async () => {
  let connectionConfig;
  const queries = [];
  let finished;
  const done = new Promise((resolve) => { finished = resolve; });
  const files = ['005_suppliers_seed.sql', '006_temple_schema.sql', '007_bro_user_access.sql'];
  const conn = {
    async query(sql) {
      queries.push(sql);
      return sql === 'SELECT name FROM schema_migrations' ? [[{ name: files[1] }, { name: files[2] }]] : [[]];
    }, async end() { finished(); },
  };
  const url = 'mysql://test:test@mysql.railway.internal:3306/railway';
  const script = fs.readFileSync(path.join(__dirname, '../scripts/migrate.js'), 'utf8');
  new Function('require', '__dirname', 'process', 'console', script)((name) => {
    if (name === 'dotenv') return { config() {} };
    if (name === 'fs') return { readdirSync: () => files, readFileSync() { throw new Error('Applied files must not run again'); } };
    if (name === 'path') return path;
    if (name === 'mysql2/promise') return { createConnection: async (config) => { connectionConfig = config; return conn; } };
    throw new Error(name);
  }, path.join(__dirname, '../scripts'), {
    argv: ['node', 'migrate.js', '--only', files[1], files[2]],
    env: { MYSQL_URL: url, DB_HOST: 'wrong-host', DATABASE_URL: 'wrong-url' },
    exit() { throw new Error('Unexpected migration failure'); },
  }, { log() {}, error() {} });
  await done;
  assert.equal(connectionConfig.uri, url);
  assert.equal(connectionConfig.multipleStatements, true);
  assert.equal(connectionConfig.host, undefined);
  assert.equal(queries.length, 2);
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../railway.json'), 'utf8'));
  assert.deepEqual(config.deploy.preDeployCommand, ['npm run migrate -- --only 006_temple_schema.sql 007_bro_user_access.sql']);
});
