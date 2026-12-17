require('dotenv').config({ path: __dirname + '/../.env' });
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

const root = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
const batches = (text) => text.split(/^[ \t]*GO[ \t]*(?:--[^\n]*)?$/gim).map((b) => b.trim()).filter(Boolean);

(async () => {
  const cfg = (database) => ({
    server: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database, options: { encrypt: false, trustServerCertificate: true },
    pool: { max: 1, min: 1 }, requestTimeout: 300000,
  });
  const team = read('Team_105.sql');
  const db = team.match(/CREATE\s+DATABASE\s+\[?(LocalDeliveryMarketplace_Team_\w+)\]?/i)[1];

  let pool = await new sql.ConnectionPool(cfg('master')).connect();
  await pool.request().batch(`IF DB_ID('${db}') IS NOT NULL BEGIN ALTER DATABASE [${db}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${db}]; END`);
  const errors = [];
  for (const b of batches(team)) {
    try { await pool.request().batch(b); } catch (e) { errors.push(e.message); }
  }
  console.log(errors.length ? `Your file raised ${errors.length} error(s):\n  ` + errors.slice(0, 10).join('\n  ') : 'Your file ran without errors.');
  await pool.close();

  pool = await new sql.ConnectionPool(cfg(db)).connect();
  const tests = read('public_tests.sql').replace(/USE\s+LocalDeliveryMarketplace_Team_\w+\s*;/i, `USE [${db}];`);
  for (const b of batches(tests)) {
    try { await pool.request().batch(b); } catch (e) { /* the grader also keeps going */ }
  }
  const res = await pool.request().query(`SELECT test_id, CASE WHEN finished = 1 AND fail_count = 0 THEN 'PASS' ELSE 'FAIL' END AS result,
    description, details FROM #TestResults ORDER BY seq`);
  const rows = res.recordset;
  for (const r of rows) console.log(`${r.test_id.padEnd(10)} ${r.result}  ${r.description}${r.result === 'FAIL' ? '\n             ' + r.details : ''}`);
  const passed = rows.filter((r) => r.result === 'PASS').length;
  console.log(`\nPASSED ${passed} of ${rows.length} public tests.`);
  await pool.close();
})().catch((e) => { console.error('TEST RUN FAILED:', e.message); process.exit(1); });
