require('dotenv').config();
const express = require('express');
const sql = require('mssql');
const crypto = require('crypto');

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

// Login is kept in a signed cookie, so it works on any number of servers.
const SESSION_COOKIE = 'tayar_session';
const SESSION_DAYS = 7;

function sign(value) {
    return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('base64url');
}

app.use((req, res, next) => {
    req.session = {};
    const raw = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(SESSION_COOKIE + '='));
    if (raw) {
        const [data, signature] = decodeURIComponent(raw.slice(SESSION_COOKIE.length + 1)).split('.');
        const expected = data ? sign(data) : '';
        if (signature && signature.length === expected.length &&
            crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
            try { req.session = JSON.parse(Buffer.from(data, 'base64url').toString()); } catch { req.session = {}; }
        }
    }
    next();
});

function cookieFlags(req) {
    return '; Path=/; HttpOnly; SameSite=Lax' + (req.secure ? '; Secure' : '');
}

function saveSession(req, res) {
    const data = Buffer.from(JSON.stringify(req.session)).toString('base64url');
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${data}.${sign(data)}; Max-Age=${SESSION_DAYS * 86400}` + cookieFlags(req));
}

function clearSession(req, res) {
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Max-Age=0` + cookieFlags(req));
}

const dbConfig = {
    server: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 1433,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    options: { encrypt: process.env.DB_ENCRYPT === 'true', trustServerCertificate: true },
};

const poolPromise = sql.connect(dbConfig);

app.get('/api/health', async (req, res) => {
    const pool = await poolPromise;
    const result = await pool.request().query('SELECT DB_NAME() AS db');
    res.json({ ok: true, database: result.recordset[0].db });
});

const loginFunctions = {
    customer: 'CustomerLoginValidation',
    partner: 'PartnerLoginValidation',
    rider: 'RiderLoginValidation',
    admin: 'AdminLoginValidation',
};

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    const pool = await poolPromise;

    let role = null;
    for (const [type, fn] of Object.entries(loginFunctions)) {
        const check = await pool.request()
            .input('username', sql.VarChar(30), username)
            .input('password', sql.VarChar(30), password)
            .query(`SELECT dbo.${fn}(@username, @password) AS valid`);
        if (check.recordset[0].valid) {
            role = type;
            break;
        }
    }

    if (!role) {
        const customer = await pool.request()
            .input('username', sql.VarChar(30), username)
            .query('SELECT account_status FROM h_CustomerList WHERE username = @username');
        if (customer.recordset[0] && customer.recordset[0].account_status === 'Blacklisted') {
            return res.json({ ok: false, message: 'Your account is blacklisted. Please contact support.' });
        }
        return res.json({ ok: false, message: 'Wrong username or password.' });
    }

    const idResult = await pool.request()
        .input('username', sql.VarChar(30), username)
        .query('SELECT dbo.h_GetUserId(@username) AS id');

    req.session.user = { id: idResult.recordset[0].id, role };
    saveSession(req, res);
    res.json({ ok: true, role });
});

app.get('/api/zones', async (req, res) => {
    const pool = await poolPromise;
    const result = await pool.request().query('SELECT * FROM h_ZoneList');
    res.json(result.recordset);
});

app.get('/api/check-account', async (req, res) => {
    const pool = await poolPromise;
    const result = await pool.request()
        .input('username', sql.VarChar(30), req.query.username || '')
        .input('email', sql.VarChar(100), req.query.email || '')
        .query('SELECT dbo.h_GetUserId(@username) AS user_id, dbo.h105_IsEmailTaken(@email) AS email_taken');
    res.json({
        usernameTaken: result.recordset[0].user_id !== null,
        emailTaken: result.recordset[0].email_taken === true,
    });
});

const registerProcedures = {
    customer: 'Customer_Register',
    partner: 'Partner_Register',
    rider: 'Rider_Register',
};

app.post('/api/register', async (req, res) => {
    const { role, first_name, middle_name, last_name, username, password, email, phone, dob,
        vehicle_type, plate_no, license_no, zone_id } = req.body;
    const proc = registerProcedures[role];
    if (!proc) {
        return res.status(400).json({ ok: false, message: 'Choose an account type to register.' });
    }

    const pool = await poolPromise;
    const request = pool.request()
        .input('first_name', sql.VarChar(30), first_name)
        .input('middle_name', sql.VarChar(30), middle_name || null)
        .input('last_name', sql.VarChar(30), last_name)
        .input('username', sql.VarChar(30), username)
        .input('password', sql.VarChar(30), password)
        .input('email', sql.VarChar(100), email)
        .input('phone', sql.Char(11), phone || null)
        .input('dob', sql.Date, dob || null);

    if (role === 'rider') {
        request
            .input('vehicle_type', sql.VarChar(30), vehicle_type)
            .input('plate_no', sql.VarChar(15), plate_no)
            .input('license_no', sql.VarChar(20), license_no)
            .input('zone_id', sql.Int, zone_id);
    }

    const result = await request.execute(proc);
    const code = result.returnValue;

    if (code === 0 && role === 'customer' && req.body.address && zone_id) {
        const idResult = await pool.request()
            .input('username', sql.VarChar(30), username)
            .query('SELECT dbo.h_GetUserId(@username) AS id');
        await pool.request()
            .input('customer_id', sql.Int, idResult.recordset[0].id)
            .input('description', sql.VarChar(150), req.body.address)
            .input('zone_id', sql.Int, zone_id)
            .execute('Add_Customer_Address');
    }

    if (code === 0) {
        return res.json({ ok: true, message: 'Your account was created. You can log in now.' });
    }
    if (code === -2) {
        return res.json({ ok: false, message: 'This username, email, plate or license is already used. Choose another one.' });
    }
    return res.json({ ok: false, message: 'Some details are missing or invalid. Check the form and try again.' });
});

app.get('/api/me', (req, res) => {
    if (!req.session.user) {
        return res.json({ loggedIn: false });
    }
    res.json({ loggedIn: true, ...req.session.user });
});

app.post('/api/logout', (req, res) => {
    clearSession(req, res);
    res.json({ ok: true });
});

function requireRole(role) {
    return (req, res, next) => {
        if (!req.session.user) {
            return res.status(401).json({ ok: false, message: 'Please log in first.' });
        }
        if (req.session.user.role !== role) {
            return res.status(403).json({ ok: false, message: 'This page is not available for your account type.' });
        }
        next();
    };
}

function defaultMessage(code) {
  if (code === 0) return 'Done.';
  if (code === -1) return 'Some details are missing or invalid. Check them and try again.';
  if (code === -2) return 'This already exists. Choose another value.';
  if (code === -3) return 'You are not allowed to do this.';
  if (code === -4) return 'This can\'t be done in its current status.';
  if (code === -5) return 'This business does not deliver to your active address. Change your active address or choose another business.';
  if (code === -6) return 'You can order at most 10 of one product. Lower the quantity.';
  if (code === -7) return 'This payment cannot be made. Choose another payment method.';
  if (code === -8) return 'No rider is available in your zone right now. Try again in a few minutes.';
  if (code === -9) return 'There is nothing to process.';
  return 'Something went wrong. Please try again.';
}

function reply(res, code, messages = {}) {
  const message = messages[code] || defaultMessage(code) || 'Something went wrong. Please try again.';
  res.json({ ok: code === 0, code, message });
}

app.get('/api/admin/pending-businesses', requireRole('admin'), async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query('SELECT * FROM PendingBusinessApprovals');
  res.json(result.recordset);
});

app.post('/api/admin/businesses/:id/approve', requireRole('admin'), async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request()
    .input('business_id', sql.Int, req.params.id)
    .input('admin_id', sql.Int, req.session.user.id)
    .execute('Approve_Business');
  reply(res, result.returnValue, {
    0: 'The business was approved and is now Active.',
    '-1': 'This business does not exist.',
    '-3': 'You can only approve businesses in your own zone.',
    '-4': 'This business is no longer waiting for approval.',
  });
});

app.post('/api/admin/businesses/:id/reject', requireRole('admin'), async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request()
    .input('business_id', sql.Int, req.params.id)
    .input('admin_id', sql.Int, req.session.user.id)
    .execute('Reject_Business');
  reply(res, result.returnValue, {
    0: 'The business was rejected.',
    '-1': 'This business does not exist.',
    '-3': 'You can only reject businesses in your own zone.',
    '-4': 'This business is no longer waiting for approval.',
  });
});

let dbClockOffset = null;
async function databaseClockOffset() {
  if (dbClockOffset === null) {
    const pool = await poolPromise;
    const result = await pool.request().query('SELECT DATEDIFF(MINUTE, GETUTCDATE(), GETDATE()) AS minutes');
    dbClockOffset = result.recordset[0].minutes;
  }
  return dbClockOffset;
}

async function rows(queryText, inputs = []) {
  const pool = await poolPromise;
  const request = pool.request();
  for (const [name, type, value] of inputs) {
    request.input(name, type, value);
  }
  const result = await request.query(queryText);

  const offset = await databaseClockOffset();
  if (offset) {
    for (const [name, column] of Object.entries(result.recordset.columns || {})) {
      if (column.type === sql.DateTime || column.type === sql.DateTime2 || column.type === sql.SmallDateTime) {
        for (const row of result.recordset) {
          if (row[name]) row[name] = new Date(row[name].getTime() - offset * 60000);
        }
      }
    }
  }
  return result.recordset;
}

async function run(procedure, inputs = []) {
  const pool = await poolPromise;
  const request = pool.request();
  for (const [name, type, value] of inputs) {
    request.input(name, type, value);
  }
  const result = await request.execute(procedure);
  return result.returnValue;
}

function orNull(value) {
  return value === undefined || value === '' ? null : value;
}

app.get('/api/admin/profile', requireRole('admin'), async (req, res) => {
  const result = await rows('SELECT * FROM dbo.h_AdminProfile(@admin_id)', [
    ['admin_id', sql.Int, req.session.user.id],
  ]);
  res.json(result[0]);
});

app.get('/api/admin/businesses', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM allBusinessProfiles'));
});

app.get('/api/admin/suspended-businesses', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM h_SuspendedBusinesses'));
});

app.post('/api/admin/businesses/:id/suspend', requireRole('admin'), async (req, res) => {
  const code = await run('Suspend_Business', [
    ['business_id', sql.Int, req.params.id],
    ['admin_id', sql.Int, req.session.user.id],
    ['reason', sql.VarChar(255), orNull(req.body.reason)],
  ]);
  reply(res, code, {
    0: 'The business was suspended. Its open orders were cancelled and refunded.',
    '-1': 'Write a reason for the suspension.',
    '-3': 'You can only suspend businesses in your own zone.',
    '-4': 'Only an Active business can be suspended.',
  });
});

app.post('/api/admin/businesses/:id/reinstate', requireRole('admin'), async (req, res) => {
  const code = await run('Reinstate_Business', [
    ['business_id', sql.Int, req.params.id],
    ['super_admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: 'The business was reinstated and is Active again.',
    '-3': 'Only a Super Admin can reinstate a business.',
    '-4': 'This business is not suspended.',
  });
});

app.get('/api/admin/admins', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM h_AdminList'));
});

app.post('/api/admin/admins', requireRole('admin'), async (req, res) => {
  const b = req.body;
  const code = await run('Create_Admin', [
    ['first_name', sql.VarChar(30), orNull(b.first_name)],
    ['middle_name', sql.VarChar(30), orNull(b.middle_name)],
    ['last_name', sql.VarChar(30), orNull(b.last_name)],
    ['username', sql.VarChar(30), orNull(b.username)],
    ['password', sql.VarChar(30), orNull(b.password)],
    ['email', sql.VarChar(100), orNull(b.email)],
    ['phone', sql.Char(11), orNull(b.phone)],
    ['dob', sql.Date, orNull(b.dob)],
    ['role', sql.VarChar(20), orNull(b.role)],
    ['zone_id', sql.Int, orNull(b.zone_id)],
    ['super_admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: `The admin ${b.username} was created.`,
    '-1': 'Some details are missing or invalid. A Zone Admin needs a zone; a Super Admin has none.',
    '-2': 'This username or email is already taken. Choose another one.',
    '-3': 'Only a Super Admin can create admins.',
  });
});

app.post('/api/admin/admins/:id/zone', requireRole('admin'), async (req, res) => {
  const code = await run('Assign_Admin_Zone', [
    ['admin_id', sql.Int, req.params.id],
    ['zone_id', sql.Int, orNull(req.body.zone_id)],
    ['super_admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: 'The admin was assigned to the zone.',
    '-1': 'Choose a Zone Admin and an existing zone.',
    '-3': 'Only a Super Admin can assign zones.',
  });
});

app.get('/api/admin/customers', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM h_CustomerList'));
});

app.get('/api/admin/vouchers', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM ActiveVouchers'));
});

app.post('/api/admin/vouchers', requireRole('admin'), async (req, res) => {
  const b = req.body;
  const code = await run('Issue_Voucher', [
    ['customer_id', sql.Int, orNull(b.customer_id)],
    ['promo_code', sql.VarChar(30), orNull(b.promo_code)],
    ['is_percentage', sql.Bit, b.is_percentage ? 1 : 0],
    ['amount', sql.Decimal(10, 2), orNull(b.amount)],
    ['expiry_date', sql.Date, orNull(b.expiry_date)],
    ['admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: `The voucher ${b.promo_code} was issued.`,
    '-1': 'Check the voucher: the amount must be above 0 (a percentage is 1 to 100) and the expiry date cannot be in the past.',
    '-2': 'This promo code already exists. Choose another code.',
    '-3': 'This customer is blacklisted or outside your zone, so you cannot issue them a voucher.',
  });
});

app.get('/api/admin/blacklist', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM h_BlacklistedCustomers'));
});

app.post('/api/admin/customers/:id/blacklist', requireRole('admin'), async (req, res) => {
  const code = await run('Blacklist_Customer', [
    ['customer_id', sql.Int, req.params.id],
    ['admin_id', sql.Int, req.session.user.id],
    ['reason', sql.VarChar(255), orNull(req.body.reason)],
  ]);
  reply(res, code, {
    0: 'The customer was blacklisted. Their open orders were cancelled and their unused vouchers removed.',
    '-1': 'Write a reason for the blacklist.',
    '-3': 'You can only blacklist customers with an address in your zone.',
    '-4': 'This customer is already blacklisted.',
  });
});

app.post('/api/admin/customers/:id/lift', requireRole('admin'), async (req, res) => {
  const code = await run('Lift_Customer_Blacklist', [
    ['customer_id', sql.Int, req.params.id],
    ['admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: 'The blacklist was lifted. The customer can log in again.',
    '-3': 'Only the admin who set this blacklist can lift it.',
    '-4': 'This customer is not blacklisted.',
  });
});

app.get('/api/admin/dashboard', requireRole('admin'), async (req, res) => {
  const health = await rows('SELECT * FROM dbo.Platform_Health_Snapshot()');
  const mismatches = await rows('SELECT * FROM dbo.Reconcile_Order_Totals()');
  res.json({ health: health[0], mismatches });
});

app.post('/api/admin/zones', requireRole('admin'), async (req, res) => {
  const code = await run('Create_Zone', [
    ['zone_name', sql.VarChar(50), orNull(req.body.zone_name)],
    ['delivery_fee', sql.Decimal(10, 2), orNull(req.body.delivery_fee)],
    ['super_admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: `The zone ${req.body.zone_name} was created.`,
    '-1': 'Enter a zone name and a delivery fee of 0 or more.',
    '-2': 'A zone with this name already exists.',
    '-3': 'Only a Super Admin can create zones.',
  });
});

app.post('/api/admin/zones/:id/fee', requireRole('admin'), async (req, res) => {
  const code = await run('Update_Zone_Fee', [
    ['zone_id', sql.Int, req.params.id],
    ['new_fee', sql.Decimal(10, 2), orNull(req.body.new_fee)],
    ['super_admin_id', sql.Int, req.session.user.id],
  ]);
  reply(res, code, {
    0: 'The delivery fee was updated. Existing orders keep their old fee.',
    '-1': 'Enter a delivery fee of 0 or more.',
    '-3': 'Only a Super Admin can change delivery fees.',
  });
});

app.get('/api/admin/zone-comparison', requireRole('admin'), async (req, res) => {
  const { from, to } = req.query;
  const businesses = await rows('SELECT * FROM BusinessesPerZone');
  const delivery = await rows('SELECT * FROM ZoneDeliveryPerformance');
  const zones = await rows('SELECT * FROM h_ZoneList');
  const reports = [];
  for (const zone of zones) {
    const report = await rows('SELECT * FROM dbo.ZoneOrderReport(@zone_id, @from_date, @to_date)', [
      ['zone_id', sql.Int, zone.zone_id],
      ['from_date', sql.Date, from],
      ['to_date', sql.Date, to],
    ]);
    if (report[0]) reports.push({ zone_id: zone.zone_id, ...report[0] });
  }
  res.json({ businesses, delivery, reports });
});

app.get('/api/admin/revenue', requireRole('admin'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.Daily_Revenue_Report(@report_date)', [
    ['report_date', sql.Date, req.query.date],
  ]));
});

app.get('/api/admin/riders', requireRole('admin'), async (req, res) => {
  const top = await rows('SELECT * FROM dbo.TopRiders(@from_date, @to_date)', [
    ['from_date', sql.Date, req.query.from],
    ['to_date', sql.Date, req.query.to],
  ]);
  const all = await rows('SELECT * FROM RiderPerformanceSummary');
  res.json({ top, all });
});

app.get('/api/admin/market', requireRole('admin'), async (req, res) => {
  const products = await rows('SELECT * FROM TopSellingProducts');
  const ratings = await rows('SELECT * FROM BusinessRatingsSummary');
  res.json({ products, ratings });
});

async function myBusinessId(partnerId) {
  const result = await rows('SELECT TOP 1 business_id FROM dbo.h_MyBusiness(@partner_id) ORDER BY CASE WHEN status = \'Rejected\' THEN 1 ELSE 0 END, business_id DESC', [
    ['partner_id', sql.Int, partnerId],
  ]);
  return result[0] ? result[0].business_id : null;
}

app.get('/api/partner/business', requireRole('partner'), async (req, res) => {
  const business = await rows('SELECT TOP 1 * FROM dbo.h_MyBusiness(@partner_id) ORDER BY CASE WHEN status = \'Rejected\' THEN 1 ELSE 0 END, business_id DESC', [
    ['partner_id', sql.Int, req.session.user.id],
  ]);
  if (!business[0]) return res.json({ business: null, phones: [] });
  const phones = await rows('SELECT * FROM dbo.h_BusinessPhones(@business_id)', [
    ['business_id', sql.Int, business[0].business_id],
  ]);
  res.json({ business: business[0], phones: phones.map((p) => p.phone) });
});

app.post('/api/partner/business', requireRole('partner'), async (req, res) => {
  const b = req.body;
  const code = await run('Register_Business', [
    ['partner_id', sql.Int, req.session.user.id],
    ['name', sql.VarChar(100), orNull(b.name)],
    ['description', sql.VarChar(255), orNull(b.description)],
    ['link_website', sql.VarChar(255), orNull(b.link_website)],
    ['zone_id', sql.Int, orNull(b.zone_id)],
    ['opening_hour', sql.VarChar(8), orNull(b.opening_hour)],
    ['closing_hour', sql.VarChar(8), orNull(b.closing_hour)],
    ['expected_delivery_time', sql.Int, orNull(b.expected_delivery_time)],
    ['phone', sql.Char(11), orNull(b.phone)],
    ['business_type', sql.VarChar(20), orNull(b.business_type)],
    ['cuisine_type', sql.VarChar(50), orNull(b.cuisine_type)],
    ['food_category', sql.VarChar(50), orNull(b.food_category)],
    ['pharmacy_type', sql.VarChar(50), orNull(b.pharmacy_type)],
  ]);
  reply(res, code, {
    0: 'Your business was registered and is waiting for an admin to approve it.',
    '-1': 'Some details are missing or invalid. A restaurant needs a cuisine and a food category; a pharmacy needs a pharmacy type.',
    '-2': 'You already have a business. You can only register again if it was Rejected.',
  });
});

app.post('/api/partner/business/update', requireRole('partner'), async (req, res) => {
  const businessId = await myBusinessId(req.session.user.id);
  if (!businessId) return reply(res, -9, { '-9': 'Register your business first.' });
  const b = req.body;
  const code = await run('Update_Business_Info', [
    ['business_id', sql.Int, businessId],
    ['opening_hour', sql.VarChar(8), orNull(b.opening_hour)],
    ['closing_hour', sql.VarChar(8), orNull(b.closing_hour)],
    ['phone', sql.Char(11), orNull(b.phone)],
    ['link_website', sql.VarChar(255), orNull(b.link_website)],
  ]);
  reply(res, code, {
    0: 'Your business details were updated.',
    '-1': 'Check the hours and the phone number (11 digits).',
    '-2': 'This phone number is already saved for your business.',
  });
});

app.get('/api/partner/products', requireRole('partner'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.h_MyProducts(@partner_id)', [
    ['partner_id', sql.Int, req.session.user.id],
  ]));
});

async function ownsProduct(partnerId, productId) {
  const result = await rows('SELECT product_id FROM dbo.h_MyProducts(@partner_id) WHERE product_id = @product_id', [
    ['partner_id', sql.Int, partnerId],
    ['product_id', sql.Int, productId],
  ]);
  return result.length > 0;
}

app.post('/api/partner/products', requireRole('partner'), async (req, res) => {
  const businessId = await myBusinessId(req.session.user.id);
  if (!businessId) return reply(res, -9, { '-9': 'Register your business first.' });
  const b = req.body;
  if (b.product_id && !(await ownsProduct(req.session.user.id, b.product_id))) {
    return reply(res, -3, { '-3': 'This product is not yours.' });
  }
  const code = await run('Upsert_Product', [
    ['business_id', sql.Int, businessId],
    ['product_id', sql.Int, orNull(b.product_id)],
    ['name', sql.VarChar(100), orNull(b.name)],
    ['description', sql.VarChar(255), orNull(b.description)],
    ['category', sql.VarChar(50), orNull(b.category)],
    ['price', sql.Decimal(10, 2), orNull(b.price)],
    ['is_available', sql.Bit, b.is_available === false ? 0 : 1],
  ]);
  reply(res, code, {
    0: b.product_id ? 'The product was updated.' : 'The product was added.',
    '-1': 'Check the product: it needs a name, a category and a price above 0. The current discount must stay at most 50% of the new price.',
    '-3': 'This product is not yours.',
    '-4': 'Your business is suspended, so you cannot change products.',
  });
});

app.post('/api/partner/products/:id/status', requireRole('partner'), async (req, res) => {
  if (!(await ownsProduct(req.session.user.id, req.params.id))) {
    return reply(res, -3, { '-3': 'This product is not yours.' });
  }
  const code = await run('Toggle_Product_Status', [
    ['product_id', sql.Int, req.params.id],
    ['is_available', sql.Bit, req.body.is_available ? 1 : 0],
  ]);
  reply(res, code, {
    0: req.body.is_available ? 'The product is available again.' : 'The product was deactivated.',
    '-4': 'Your business is suspended, so you cannot reactivate products.',
  });
});

app.post('/api/partner/products/:id/discount', requireRole('partner'), async (req, res) => {
  if (!(await ownsProduct(req.session.user.id, req.params.id))) {
    return reply(res, -3, { '-3': 'This product is not yours.' });
  }
  const code = await run('Set_Product_Promotion', [
    ['product_id', sql.Int, req.params.id],
    ['discount_amount', sql.Decimal(10, 2), orNull(req.body.discount_amount)],
  ]);
  reply(res, code, {
    0: Number(req.body.discount_amount) > 0 ? 'The discount was set.' : 'The discount was removed.',
    '-1': 'The discount must be between 0 and 50% of the price. Enter a smaller amount.',
  });
});

app.get('/api/partner/performance', requireRole('partner'), async (req, res) => {
  const businessId = await myBusinessId(req.session.user.id);
  if (!businessId) return res.json({ sales: [], feedback: null });
  const sales = await rows('SELECT * FROM dbo.BusinessSalesReport(@business_id, @from_date, @to_date)', [
    ['business_id', sql.Int, businessId],
    ['from_date', sql.Date, req.query.from],
    ['to_date', sql.Date, req.query.to],
  ]);
  const feedback = await rows('SELECT * FROM dbo.BusinessFeedbackOverview(@business_id)', [
    ['business_id', sql.Int, businessId],
  ]);
  res.json({ sales, feedback: feedback[0] || null });
});

app.get('/api/rider/profile', requireRole('rider'), async (req, res) => {
  const result = await rows('SELECT * FROM dbo.h_RiderProfile(@rider_id)', [
    ['rider_id', sql.Int, req.session.user.id],
  ]);
  res.json(result[0]);
});

app.post('/api/rider/availability', requireRole('rider'), async (req, res) => {
  const code = await run('Set_Rider_Availability', [
    ['rider_id', sql.Int, req.session.user.id],
    ['is_available', sql.Bit, req.body.is_available ? 1 : 0],
  ]);
  reply(res, code, {
    0: req.body.is_available ? 'You are now available for deliveries.' : 'You are now offline.',
  });
});

app.get('/api/rider/deliveries', requireRole('rider'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.My_Active_Deliveries(@rider_id)', [
    ['rider_id', sql.Int, req.session.user.id],
  ]));
});

async function ownsDelivery(riderId, deliveryId) {
  const result = await rows('SELECT delivery_id FROM dbo.My_Active_Deliveries(@rider_id) WHERE delivery_id = @delivery_id', [
    ['rider_id', sql.Int, riderId],
    ['delivery_id', sql.Int, deliveryId],
  ]);
  return result.length > 0;
}

app.post('/api/rider/deliveries/:id/picked-up', requireRole('rider'), async (req, res) => {
  if (!(await ownsDelivery(req.session.user.id, req.params.id))) {
    return reply(res, -3, { '-3': 'This delivery is not one of your active deliveries.' });
  }
  const code = await run('Mark_Picked_Up', [['delivery_id', sql.Int, req.params.id]]);
  reply(res, code, {
    0: 'Marked as picked up. Head to the customer.',
    '-4': 'This delivery cannot be picked up now: it was already picked up, delivered or cancelled.',
  });
});

app.post('/api/rider/deliveries/:id/delivered', requireRole('rider'), async (req, res) => {
  if (!(await ownsDelivery(req.session.user.id, req.params.id))) {
    return reply(res, -3, { '-3': 'This delivery is not one of your active deliveries.' });
  }
  const code = await run('Mark_Delivered', [['delivery_id', sql.Int, req.params.id]]);
  reply(res, code, {
    0: 'Marked as delivered. Well done!',
    '-4': 'Mark the delivery as picked up first.',
  });
});

app.get('/api/rider/performance', requireRole('rider'), async (req, res) => {
  const inputs = [
    ['rider_id', sql.Int, req.session.user.id],
    ['from_date', sql.Date, req.query.from],
    ['to_date', sql.Date, req.query.to],
  ];
  const earnings = await rows('SELECT * FROM dbo.My_Earnings(@rider_id, @from_date, @to_date)', inputs);
  const ratings = await rows('SELECT * FROM dbo.My_Rating_Summary(@rider_id)', [inputs[0]]);
  const history = await rows('SELECT * FROM dbo.My_Delivery_History(@rider_id, @from_date, @to_date)', inputs);
  res.json({ earnings: earnings[0] || null, ratings: ratings[0] || null, history });
});

app.get('/api/customer/profile', requireRole('customer'), async (req, res) => {
  const result = await rows('SELECT * FROM dbo.h_CustomerProfile(@customer_id)', [
    ['customer_id', sql.Int, req.session.user.id],
  ]);
  res.json(result[0]);
});

app.get('/api/customer/addresses', requireRole('customer'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.h_MyAddresses(@customer_id)', [
    ['customer_id', sql.Int, req.session.user.id],
  ]));
});

app.post('/api/customer/addresses', requireRole('customer'), async (req, res) => {
  const code = await run('Add_Customer_Address', [
    ['customer_id', sql.Int, req.session.user.id],
    ['description', sql.VarChar(150), orNull(req.body.description)],
    ['zone_id', sql.Int, orNull(req.body.zone_id)],
  ]);
  reply(res, code, {
    0: 'The address was added and is now your active address.',
    '-1': 'Write the address and choose its zone.',
  });
});

app.post('/api/customer/addresses/:id/activate', requireRole('customer'), async (req, res) => {
  const code = await run('Change_Active_Address', [
    ['customer_id', sql.Int, req.session.user.id],
    ['new_address_id', sql.Int, req.params.id],
  ]);
  reply(res, code, {
    0: 'This is now your active address.',
    '-3': 'This address is not yours.',
  });
});

app.post('/api/customer/addresses/:id/:action', requireRole('customer'), async (req, res) => {
  const action = req.params.action === 'delete' ? 'Delete' : 'Update';
  const code = await run('Update_Delete_Customer_Address', [
    ['customer_id', sql.Int, req.session.user.id],
    ['address_id', sql.Int, req.params.id],
    ['description', sql.VarChar(150), orNull(req.body.description)],
    ['zone_id', sql.Int, orNull(req.body.zone_id)],
    ['action', sql.VarChar(20), action],
  ]);
  reply(res, code, {
    0: action === 'Delete' ? 'The address was deleted.' : 'The address was updated.',
    '-1': 'Write the address and choose its zone.',
    '-3': 'This address is not yours.',
    '-4': action === 'Delete'
      ? 'This address cannot be deleted because it is active or used by a cart or an order.'
      : 'This address cannot be changed while an order to it is still on the way.',
  });
});

app.get('/api/customer/cards', requireRole('customer'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.h_MyCards(@customer_id)', [
    ['customer_id', sql.Int, req.session.user.id],
  ]));
});

app.post('/api/customer/cards', requireRole('customer'), async (req, res) => {
  const code = await run('Add_Card', [
    ['customer_id', sql.Int, req.session.user.id],
    ['card_no', sql.Char(16), orNull(req.body.card_no)],
    ['card_holder_name', sql.VarChar(100), orNull(req.body.card_holder_name)],
    ['expiration_date', sql.Date, orNull(req.body.expiration_date)],
  ]);
  reply(res, code, {
    0: 'Your card was saved.',
    '-1': 'Check the card: 16 digits, the holder name, and an expiry date that has not passed.',
    '-2': 'This card is already saved.',
  });
});

async function myCartId(customerId) {
  const result = await rows('SELECT dbo.h_MyActiveCart(@customer_id) AS cart_id', [
    ['customer_id', sql.Int, customerId],
  ]);
  return result[0].cart_id;
}

app.get('/api/customer/cart', requireRole('customer'), async (req, res) => {
  const cartId = await myCartId(req.session.user.id);
  if (!cartId) return res.json({ cart_id: null, items: [] });
  const items = await rows('SELECT * FROM dbo.h_CartItems(@cart_id)', [['cart_id', sql.Int, cartId]]);
  res.json({ cart_id: cartId, items });
});

app.post('/api/customer/cart', requireRole('customer'), async (req, res) => {
  const code = await run('Create_Cart', [['customer_id', sql.Int, req.session.user.id]]);
  reply(res, code, {
    0: 'Your cart is ready. Start adding products.',
    '-1': 'Choose an active address first.',
    '-2': 'You already have a cart for this address.',
    '-3': 'Your account is blacklisted, so you cannot create a cart. Contact support.',
  });
});

app.post('/api/customer/cart/items', requireRole('customer'), async (req, res) => {
  const cartId = await myCartId(req.session.user.id);
  if (!cartId) return reply(res, -9, { '-9': 'Create a cart for your active address first.' });
  const code = await run('Add_To_Cart', [
    ['cart_id', sql.Int, cartId],
    ['product_id', sql.Int, orNull(req.body.product_id)],
    ['quantity', sql.Int, orNull(req.body.quantity)],
    ['notes', sql.VarChar(255), orNull(req.body.notes)],
  ]);
  reply(res, code, {
    0: 'Added to your cart.',
    '-1': 'Choose a quantity of at least 1.',
    '-4': 'This product cannot be added right now: it is unavailable or your cart cannot be edited.',
    '-5': 'This business does not deliver to your active address. Change your active address or choose another business.',
    '-6': 'You can order at most 10 of one product. Lower the quantity.',
  });
});

app.post('/api/customer/cart/items/:productId/remove', requireRole('customer'), async (req, res) => {
  const cartId = await myCartId(req.session.user.id);
  if (!cartId) return reply(res, -9, { '-9': 'You have no active cart.' });
  const code = await run('Remove_From_Cart', [
    ['cart_id', sql.Int, cartId],
    ['product_id', sql.Int, req.params.productId],
  ]);
  reply(res, code, {
    0: 'Removed from your cart.',
    '-4': 'This cart can no longer be changed.',
    '-9': 'This product is not in your cart.',
  });
});

app.get('/api/customer/vouchers', requireRole('customer'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.h_MyVouchers(@customer_id)', [
    ['customer_id', sql.Int, req.session.user.id],
  ]));
});

app.get('/api/customer/checkout/preview', requireRole('customer'), async (req, res) => {
  const cartId = await myCartId(req.session.user.id);
  if (!cartId) return res.json({ empty: true });
  const items = await rows('SELECT * FROM dbo.h_CartItems(@cart_id)', [['cart_id', sql.Int, cartId]]);
  if (items.length === 0) return res.json({ empty: true });

  const profile = (await rows('SELECT * FROM dbo.h_CustomerProfile(@customer_id)', [
    ['customer_id', sql.Int, req.session.user.id],
  ]))[0];
  const zone = (await rows('SELECT delivery_fee FROM h_ZoneList WHERE zone_id = @zone_id', [
    ['zone_id', sql.Int, profile.active_zone_id],
  ]))[0];
  const fee = Number(zone ? zone.delivery_fee : 0);

  const businesses = [];
  for (const item of items) {
    let group = businesses.find((g) => g.business_id === item.business_id);
    if (!group) {
      group = { business_id: item.business_id, business_name: item.business_name, items: [], subtotal: 0, delivery_fee: fee };
      businesses.push(group);
    }
    group.items.push(item);
    group.subtotal += Number(item.line_total);
  }
  const subtotal = businesses.reduce((sum, g) => sum + g.subtotal, 0);
  const deliveryFees = fee * businesses.length;

  let discount = 0;
  const voucherId = orNull(req.query.voucher_id);
  if (voucherId) {
    const result = await rows('SELECT dbo.Calculate_Voucher_Discount(@voucher_id, @subtotal) AS discount', [
      ['voucher_id', sql.Int, voucherId],
      ['subtotal', sql.Decimal(10, 2), subtotal],
    ]);
    discount = Math.max(0, Number(result[0].discount));
  }

  res.json({
    empty: false,
    businesses,
    subtotal,
    delivery_fees: deliveryFees,
    discount,
    total: subtotal + deliveryFees - discount,
    wallet_balance: Number(profile.wallet_balance),
  });
});

app.post('/api/customer/checkout', requireRole('customer'), async (req, res) => {
  const cartId = await myCartId(req.session.user.id);
  if (!cartId) return reply(res, -9, { '-9': 'Your cart is empty. Add products before checking out.' });
  const b = req.body;
  const code = await run('Checkout_Cart', [
    ['cart_id', sql.Int, cartId],
    ['voucher_id', sql.Int, orNull(b.voucher_id)],
    ['payment_method', sql.VarChar(20), orNull(b.payment_method)],
    ['card_id', sql.Int, orNull(b.card_id)],
  ]);
  reply(res, code, {
    0: 'Your order was placed! Riders are on their way to the businesses.',
    '-1': 'Check your payment method and voucher.',
    '-3': 'Your account is blacklisted, so you cannot check out. Contact support.',
    '-4': 'Your cart cannot be checked out: a product became unavailable or a business is closed right now.',
    '-5': 'A business in your cart does not deliver to your active address.',
    '-7': b.payment_method === 'Wallet'
      ? 'Your wallet balance is not enough. Choose Cash or Card.'
      : 'This card cannot be used. Choose another card or pay with Cash.',
    '-8': 'No rider is available in your zone right now. Try again in a few minutes.',
    '-9': 'Your cart is empty. Add products before checking out.',
  });
});

app.get('/api/customer/search', requireRole('customer'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.Search_Platform(@customer_id, @keyword)', [
    ['customer_id', sql.Int, req.session.user.id],
    ['keyword', sql.VarChar(100), req.query.keyword || ''],
  ]));
});

app.get('/api/customer/categories', requireRole('customer'), async (req, res) => {
  const result = await rows('SELECT DISTINCT category FROM Product WHERE is_available = 1 ORDER BY category');
  res.json(result.map((r) => r.category));
});

app.get('/api/customer/nearby', requireRole('customer'), async (req, res) => {
  const profile = (await rows('SELECT active_address_id FROM dbo.h_CustomerProfile(@customer_id)', [
    ['customer_id', sql.Int, req.session.user.id],
  ]))[0];
  if (!profile || !profile.active_address_id) return res.json([]);
  res.json(await rows('SELECT * FROM dbo.Nearby_Businesses_By_Category(@address_id, @category)', [
    ['address_id', sql.Int, profile.active_address_id],
    ['category', sql.VarChar(50), req.query.category || ''],
  ]));
});

app.get('/api/customer/businesses/:id', requireRole('customer'), async (req, res) => {
  const input = [['business_id', sql.Int, req.params.id]];
  const details = await rows('SELECT * FROM dbo.h_BusinessDetails(@business_id)', input);
  const products = await rows('SELECT * FROM dbo.h_BusinessProducts(@business_id)', input);
  const rating = await rows('SELECT * FROM BusinessRatingsSummary WHERE business_id = @business_id', input);
  res.json({ details: details[0] || null, products, rating: rating[0] || null });
});

app.post('/api/customer/favorites', requireRole('customer'), async (req, res) => {
  const code = await run('Toggle_Favorite', [
    ['customer_id', sql.Int, req.session.user.id],
    ['item_id', sql.Int, orNull(req.body.item_id)],
    ['item_type', sql.VarChar(20), orNull(req.body.item_type)],
  ]);
  reply(res, code, { 0: 'Your favorites were updated.' });
});

app.get('/api/customer/favorites', requireRole('customer'), async (req, res) => {
  const input = [['customer_id', sql.Int, req.session.user.id]];
  const favorites = await rows('SELECT * FROM dbo.My_Favorites(@customer_id)', input);
  const recommended = await rows('SELECT * FROM dbo.Recommended_Products(@customer_id)', input);
  const businesses = await rows('SELECT business_id FROM dbo.h105_MyFavoriteBusinesses(@customer_id)', input);
  res.json({ favorites, recommended, favoriteBusinesses: businesses.map((b) => b.business_id) });
});

app.get('/api/customer/orders', requireRole('customer'), async (req, res) => {
  res.json(await rows('SELECT * FROM dbo.My_Order_History(@customer_id) ORDER BY order_date DESC', [
    ['customer_id', sql.Int, req.session.user.id],
  ]));
});

async function myOrder(customerId, orderId) {
  const result = await rows('SELECT * FROM dbo.My_Order_History(@customer_id) WHERE order_id = @order_id', [
    ['customer_id', sql.Int, customerId],
    ['order_id', sql.Int, orderId],
  ]);
  return result[0] || null;
}

app.get('/api/customer/orders/:id', requireRole('customer'), async (req, res) => {
  const order = await myOrder(req.session.user.id, req.params.id);
  if (!order) return reply(res, -3, { '-3': 'This order is not yours.' });
  const parts = await rows(
    `SELECT s.*, e.estimated_arrival
     FROM dbo.h_OrderSubOrders(@order_id) s
     LEFT JOIN dbo.h105_OrderEta(@order_id) e ON e.suborder_id = s.suborder_id`,
    [['order_id', sql.Int, req.params.id]]
  );
  const refundIfCancelled = Number(order.total_amount) - Number(order.refunded_amount || 0);
  res.json({ order, parts, refund_if_cancelled: refundIfCancelled });
});

app.post('/api/customer/orders/:id/cancel', requireRole('customer'), async (req, res) => {
  const order = await myOrder(req.session.user.id, req.params.id);
  if (!order) return reply(res, -3, { '-3': 'This order is not yours.' });
  const code = await run('Cancel_Order', [['order_id', sql.Int, req.params.id]]);
  reply(res, code, {
    0: order.payment_method === 'Cash'
      ? 'Your order was cancelled.'
      : 'Your order was cancelled and the money was refunded to your wallet.',
    '-4': 'This order cannot be cancelled because a part of it was already picked up, or it is already cancelled.',
  });
});

app.post('/api/customer/orders/:id/reorder', requireRole('customer'), async (req, res) => {
  const order = await myOrder(req.session.user.id, req.params.id);
  if (!order) return reply(res, -3, { '-3': 'This order is not yours.' });
  const code = await run('Reorder', [
    ['order_id', sql.Int, req.params.id],
    ['address_id', sql.Int, orNull(req.body.address_id)],
  ]);
  reply(res, code, {
    0: 'A new cart was created with the same products. Review it and check out.',
    '-2': 'This address already has an active cart. Check out or empty it first.',
    '-3': 'You cannot reorder right now (your account is blacklisted or the address is not yours).',
    '-5': 'This address is in a different zone from the original order. Choose an address in the same zone.',
    '-9': 'None of the products in this order can be ordered anymore.',
  });
});

async function ownsSubOrder(customerId, subOrderId) {
  const result = await rows(
    `SELECT s.suborder_id
     FROM dbo.My_Order_History(@customer_id) o
     JOIN SubOrder s ON s.order_id = o.order_id
     WHERE s.suborder_id = @suborder_id`,
    [['customer_id', sql.Int, customerId], ['suborder_id', sql.Int, subOrderId]]
  );
  return result.length > 0;
}

app.post('/api/customer/suborders/:id/feedback', requireRole('customer'), async (req, res) => {
  if (!(await ownsSubOrder(req.session.user.id, req.params.id))) {
    return reply(res, -3, { '-3': 'This order is not yours.' });
  }
  const code = await run('Submit_Feedback', [
    ['suborder_id', sql.Int, req.params.id],
    ['headline', sql.VarChar(100), orNull(req.body.headline)],
    ['description', sql.VarChar(500), orNull(req.body.description)],
    ['rating', sql.Int, orNull(req.body.rating)],
  ]);
  reply(res, code, {
    0: 'Thank you for your feedback!',
    '-1': 'Write a headline and choose 1 to 5 stars.',
    '-2': 'You already left feedback for this part of the order.',
    '-4': 'You can leave feedback once this part has been delivered.',
  });
});

app.post('/api/customer/suborders/:id/rate-rider', requireRole('customer'), async (req, res) => {
  if (!(await ownsSubOrder(req.session.user.id, req.params.id))) {
    return reply(res, -3, { '-3': 'This order is not yours.' });
  }
  const code = await run('Rate_Rider', [
    ['suborder_id', sql.Int, req.params.id],
    ['rider_rating', sql.Int, orNull(req.body.rating)],
  ]);
  reply(res, code, {
    0: 'Thank you for rating your rider!',
    '-1': 'Choose 1 to 5 stars.',
    '-2': 'You already rated this rider.',
    '-4': 'You can rate the rider once this part has been delivered.',
  });
});

app.get('/api/partner/orders', requireRole('partner'), async (req, res) => {
  const input = [['partner_id', sql.Int, req.session.user.id]];
  const parts = await rows('SELECT * FROM dbo.h105_PartnerIncomingOrders(@partner_id) ORDER BY order_date DESC', input);
  const items = await rows('SELECT * FROM dbo.h105_PartnerIncomingItems(@partner_id)', input);
  for (const part of parts) {
    part.items = items.filter((item) => item.suborder_id === part.suborder_id);
  }
  res.json(parts);
});

async function businessesInMyZone(customerId) {
  const profile = (await rows('SELECT active_zone FROM dbo.h_CustomerProfile(@customer_id)', [
    ['customer_id', sql.Int, customerId],
  ]))[0];
  if (!profile || !profile.active_zone) return [];
  return rows("SELECT business_id, business_name, business_type FROM allBusinessProfiles WHERE status = 'Active' AND zone_name = @zone", [
    ['zone', sql.VarChar(50), profile.active_zone],
  ]);
}

app.get('/api/customer/home', requireRole('customer'), async (req, res) => {
  const businesses = await businessesInMyZone(req.session.user.id);
  const list = [];
  for (const b of businesses) {
    const details = await rows('SELECT * FROM dbo.h_BusinessDetails(@business_id)', [['business_id', sql.Int, b.business_id]]);
    if (details[0]) list.push({ ...details[0], business_type: b.business_type });
  }
  list.sort((a, b) => (b.is_open_now - a.is_open_now) || ((b.avg_rating || 0) - (a.avg_rating || 0)));
  res.json(list);
});

app.get('/api/customer/deals', requireRole('customer'), async (req, res) => {
  const businesses = await businessesInMyZone(req.session.user.id);
  const deals = [];
  for (const b of businesses) {
    const products = await rows('SELECT * FROM dbo.h_BusinessProducts(@business_id) WHERE discount_amount > 0', [
      ['business_id', sql.Int, b.business_id],
    ]);
    for (const p of products) deals.push({ ...p, business_id: b.business_id, business_name: b.business_name });
  }
  deals.sort((a, b) => b.discount_amount - a.discount_amount);
  res.json(deals);
});

app.post('/api/customer/cart/items/:productId/decrease', requireRole('customer'), async (req, res) => {
  const cartId = await myCartId(req.session.user.id);
  if (!cartId) return reply(res, -9, { '-9': 'You have no active cart.' });
  const item = (await rows('SELECT * FROM dbo.h_CartItems(@cart_id) WHERE product_id = @product_id', [
    ['cart_id', sql.Int, cartId],
    ['product_id', sql.Int, req.params.productId],
  ]))[0];
  if (!item) return reply(res, -9, { '-9': 'This product is not in your cart.' });

  let code = await run('Remove_From_Cart', [
    ['cart_id', sql.Int, cartId],
    ['product_id', sql.Int, req.params.productId],
  ]);
  if (code === 0 && item.quantity > 1) {
    code = await run('Add_To_Cart', [
      ['cart_id', sql.Int, cartId],
      ['product_id', sql.Int, req.params.productId],
      ['quantity', sql.Int, item.quantity - 1],
      ['notes', sql.VarChar(255), item.notes],
    ]);
  }
  reply(res, code, {
    0: item.quantity > 1 ? 'Updated the quantity.' : 'Removed from your cart.',
    '-4': 'This product cannot be changed right now.',
  });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ ok: false, message: 'Something went wrong on our side. Please try again.' });
});

if (require.main === module) {
    app.listen(4000, () => console.log('Server running on http://localhost:4000'));
}

module.exports = app;
