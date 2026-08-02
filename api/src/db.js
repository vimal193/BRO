const mysql = require('mysql2/promise');
require('dotenv').config();

/**
 * Railway exposes its MySQL service as a single MYSQL_URL connection string.
 * Locally we use the individual DB_* variables from .env. Supporting both means
 * the same code runs in either place with no edits.
 */
const url = process.env.MYSQL_URL || process.env.DATABASE_URL;

const config = url
  ? {
      uri: url,
      // Railway's internal network is private, so a CA chain isn't available.
      ssl: url.includes('proxy.rlwy.net') ? { rejectUnauthorized: false } : undefined,
    }
  : {
      host: process.env.DB_HOST,
      port: process.env.DB_PORT || 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
    };

const pool = mysql.createPool({
  ...config,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  decimalNumbers: true,
  dateStrings: true,
  timezone: 'Z',
});

module.exports = pool;
