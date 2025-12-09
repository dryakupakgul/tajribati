const express = require('express');
const path = require('path');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const csurf = require('csurf');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcrypt');
const axios = require('axios');
const db = require('./db');
const { createTransportFromEnv } = require('./mailer');
const { toCSV } = require('./utils/csv');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'pug');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());
app.use(cookieParser());

if (!process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET not set — do not use in production');
}
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: process.env.NODE_ENV === 'production' }
}));

const csrfProtection = csurf({ cookie: true });

// Basic rate limiter for submit route
const submitLimiter = rateLimit({ windowMs: 60 * 1000, max: 10, message: 'Too many submissions, slow down' });

// Ensure initial admin exists if env provided
async function ensureInitialAdmin() {
  const row = db.prepare('SELECT * FROM admin LIMIT 1').get();
  if (!row && process.env.ADMIN_INITIAL_PASSWORD) {
    const hash = await bcrypt.hash(process.env.ADMIN_INITIAL_PASSWORD, 10);
    db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run('admin', hash);
    console.log('Initial admin created: username=admin');
  }
}

ensureInitialAdmin().catch(console.error);

// Public form
app.get('/', (req, res) => {
  res.render('form', { csrfToken: req.csrfToken ? req.csrfToken() : '' });
});

// We will use csrf token for public POSTs too; attach csrf middleware conditionally
app.get('/form', csrfProtection, (req, res) => {
  res.render('form', { csrfToken: req.csrfToken() });
});

app.post('/submit', submitLimiter, csrfProtection, async (req, res) => {
  try {
    const { name, email, message, hcaptcha_token, hp } = req.body;
    // honeypot
    if (hp && hp.trim() !== '') {
      return res.status(400).send('Spam detected');
    }

    // hCaptcha verification if secret provided
    if (process.env.HCAPTCHA_SECRET) {
      if (!hcaptcha_token) return res.status(400).send('Captcha required');
      const resp = await axios.post('https://hcaptcha.com/siteverify', null, {
        params: { secret: process.env.HCAPTCHA_SECRET, response: hcaptcha_token }
      });
      if (!resp.data || !resp.data.success) return res.status(400).send('Captcha failed');
    }

    const ip = req.ip;
    const ua = req.get('User-Agent') || '';
    db.prepare('INSERT INTO submissions (name, email, message, ip, ua) VALUES (?, ?, ?, ?, ?)')
      .run(name || null, email || null, message || null, ip, ua);

    // send email notification if SMTP configured
    const transporter = createTransportFromEnv();
    if (transporter) {
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: process.env.NOTIFY_EMAIL || process.env.SMTP_USER,
        subject: 'New submission',
        text: `Name: ${name}\nEmail: ${email}\nMessage:\n${message}`
      });
    }

    res.send('Thank you for your submission');
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// Admin routes
function requireAuth(req, res, next) {
  if (req.session && req.session.admin) return next();
  return res.redirect('/admin/login');
}

app.get('/admin/login', csrfProtection, (req, res) => {
  res.render('admin_login', { csrfToken: req.csrfToken(), error: null });
});

app.post('/admin/login', csrfProtection, async (req, res) => {
  const { username, password } = req.body;
  const row = db.prepare('SELECT * FROM admin WHERE username = ?').get(username);
  if (!row) return res.render('admin_login', { csrfToken: req.csrfToken(), error: 'Invalid credentials' });
  const ok = await bcrypt.compare(password, row.password_hash);
  if (!ok) return res.render('admin_login', { csrfToken: req.csrfToken(), error: 'Invalid credentials' });
  req.session.admin = { id: row.id, username: row.username };
  res.redirect('/admin');
});

app.get('/admin/logout', requireAuth, (req, res) => { req.session.destroy(() => res.redirect('/admin/login')); });

app.get('/admin', requireAuth, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page || '1', 10));
  const per = Math.max(1, Math.min(100, parseInt(req.query.per || '10', 10)));
  const filter = req.query.filter || '';
  const offset = (page - 1) * per;
  const params = [];
  let where = '';
  if (filter) { where = 'WHERE email LIKE ? OR name LIKE ?'; params.push('%' + filter + '%', '%' + filter + '%'); }
  const total = db.prepare(`SELECT COUNT(*) as c FROM submissions ${where}`).get(...params).c;
  const rows = db.prepare(`SELECT * FROM submissions ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, per, offset);
  res.render('admin', { rows, page, per, total, filter, csrfToken: req.csrfToken() });
});

app.get('/admin/export.csv', requireAuth, (req, res) => {
  const filter = req.query.filter || '';
  const params = [];
  let where = '';
  if (filter) { where = 'WHERE email LIKE ? OR name LIKE ?'; params.push('%' + filter + '%', '%' + filter + '%'); }
  const rows = db.prepare(`SELECT id, name, email, message, ip, ua, created_at FROM submissions ${where} ORDER BY created_at DESC`).all(...params);
  const csv = toCSV(rows, ['id','name','email','message','ip','ua','created_at']);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="submissions.csv"');
  res.send(csv);
});

// change password
app.get('/admin/password', requireAuth, csrfProtection, (req, res) => {
  res.render('admin_password', { csrfToken: req.csrfToken(), error: null, success: null });
});

app.post('/admin/password', requireAuth, csrfProtection, async (req, res) => {
  const { current, password } = req.body;
  const row = db.prepare('SELECT * FROM admin WHERE id = ?').get(req.session.admin.id);
  if (!row) return res.redirect('/admin/login');
  const ok = await bcrypt.compare(current, row.password_hash);
  if (!ok) return res.render('admin_password', { csrfToken: req.csrfToken(), error: 'Current password incorrect', success: null });
  const hash = await bcrypt.hash(password, 10);
  db.prepare('UPDATE admin SET password_hash = ? WHERE id = ?').run(hash, req.session.admin.id);
  res.render('admin_password', { csrfToken: req.csrfToken(), error: null, success: 'Password updated' });
});

// simple health
app.get('/health', (req, res) => res.json({ ok: true }));

// error handling
app.use((err, req, res, next) => {
  if (err && err.code === 'EBADCSRFTOKEN') return res.status(403).send('CSRF token invalid');
  console.error(err);
  res.status(500).send('Server error');
});

if (require.main === module) {
  app.listen(PORT, () => console.log('Server listening on', PORT));
}

module.exports = app;
