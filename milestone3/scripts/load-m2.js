require('dotenv').config({ path: __dirname + '/../.env' });
const fs = require('fs');
const path = require('path');
const sql = require('mssql');
const root = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
const batches = (text) => text.split(/^[ \t]*GO[ \t]*(?:--[^\n]*)?$/gim).map((b) => b.trim()).filter(Boolean);
(async () => {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    database: 'master', options: { encrypt: false, trustServerCertificate: true }, pool: { max: 1, min: 1 }, requestTimeout: 300000,
  }).connect();
  await pool.request().batch(`IF DB_ID('LocalDeliveryMarketplace_Team_105') IS NOT NULL BEGIN ALTER DATABASE [LocalDeliveryMarketplace_Team_105] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [LocalDeliveryMarketplace_Team_105]; END`);
  for (const f of ['Team_105.sql', 'seed_data.sql']) {
    let errors = 0;
    const text = read(f).replace(/USE\s+LocalDeliveryMarketplace_Team_XX\s*;/i, 'USE [LocalDeliveryMarketplace_Team_105];');
    for (const b of batches(text)) { try { await pool.request().batch(b); } catch (e) { errors++; console.log(f, 'ERROR:', e.message); } }
    console.log(`${f}: ${errors} error(s)`);
  }
  const r = await pool.request().query(`USE [LocalDeliveryMarketplace_Team_105];
    SELECT DB_NAME() AS db, (SELECT COUNT(*) FROM Users) AS users, (SELECT COUNT(*) FROM Business) AS businesses,
           (SELECT COUNT(*) FROM Orders) AS orders, dbo.AdminLoginValidation('mona.hassan', 'Pass@001') AS admin_login_ok,
           (SELECT COUNT(*) FROM sys.procedures) AS procedures, (SELECT COUNT(*) FROM sys.objects WHERE type IN ('FN','IF','TF')) AS functions,
           (SELECT COUNT(*) FROM sys.views) AS views`);
  console.log('M2 DATABASE READY', JSON.stringify(r.recordset[0]));
  await pool.close();
})().catch((e) => { console.error('LOAD FAILED:', e.message); process.exit(1); });
