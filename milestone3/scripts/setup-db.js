// Rebuilds the database from database.sql on a fresh database. Run with: npm run setup-db
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

const name = process.env.DB_NAME;
const file = path.join(__dirname, '..', 'database.sql');

(async () => {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: 'master',
    options: { encrypt: false, trustServerCertificate: true },
    pool: { max: 1, min: 1 },
  }).connect();

  await pool.request().batch(
    `IF DB_ID('${name}') IS NOT NULL
     BEGIN
       ALTER DATABASE [${name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
       DROP DATABASE [${name}];
     END`
  );
  // database.sql (TAs' script + seed data), then our own helpers in Team_105.sql
  for (const f of [file, path.join(__dirname, '..', 'Team_105.sql')]) {
    if (!fs.existsSync(f)) continue;
    const batches = fs.readFileSync(f, 'utf8').split(/^\s*GO\s*;?\s*$/gim).map((b) => b.trim()).filter(Boolean);
    for (const batch of batches) await pool.request().batch(batch);
  }

  await pool.request().batch(`USE [${name}]`);
  const check = await pool.request().query(
    `SELECT (SELECT COUNT(*) FROM Users) AS users, (SELECT COUNT(*) FROM Business) AS businesses,
            (SELECT COUNT(*) FROM Orders) AS orders, dbo.AdminLoginValidation('mona.hassan', 'Pass@001') AS admin_login_ok`
  );
  console.log('Check:', JSON.stringify(check.recordset[0]));
  console.log('DATABASE READY');
  await pool.close();
})().catch((err) => {
  console.error('SETUP FAILED:', err.message);
  process.exit(1);
});
