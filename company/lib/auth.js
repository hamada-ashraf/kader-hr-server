'use strict';
const crypto = require('crypto');
const { db, secretKey } = require('./db');

const COOKIE = 'kdr_sid';
const SESSION_HOURS = 12;
const KEY = secretKey();

/* ---------- تشفير الأسرار (PIN و كلمة السر) ---------- */
function makeSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(secret), Buffer.from(salt, 'hex'), 64).toString('hex');
  return { salt, hash };
}

function checkSecret(secret, salt, hash) {
  if (!salt || !hash) return false;
  const got = crypto.scryptSync(String(secret), Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  if (got.length !== want.length) return false;
  return crypto.timingSafeEqual(got, want);
}

/* ---------- الجلسات ---------- */
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const sign = s => crypto.createHmac('sha256', KEY).update(s).digest('base64url');

function createSession(kind, subjectId, req) {
  const id = crypto.randomBytes(24).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_HOURS * 3600 * 1000);
  db.prepare(`INSERT INTO sessions (id, token_hash, kind, subject_id, created_at, expires_at, ip, ua)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(id, sha(id), kind, subjectId, now.toISOString(), expires.toISOString(),
      req.ip || null, String(req.headers['user-agent'] || '').slice(0, 300));
  return { cookie: id + '.' + sign(id), id, expiresAt: expires.toISOString() };
}

function setSessionCookie(res, session) {
  res.cookie(COOKIE, session.cookie, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_HOURS * 3600 * 1000,
    secure: false // السيرفر محلي على شبكة الشركة بدون HTTPS افتراضيًا
  });
}

function readSession(req) {
  const raw = req.cookies && req.cookies[COOKIE];
  if (!raw) return null;
  const [id, mac] = raw.split('.');
  if (!id || !mac) return null;
  if (sign(id) !== mac) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!row) return null;
  if (row.token_hash !== sha(id)) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  if (row.kind === 'employee') {
    const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(row.subject_id);
    if (!employee) return null;
    return { kind: 'employee', employee, session: row };
  }
  const hr = db.prepare('SELECT * FROM hr_users WHERE id = ?').get(row.subject_id);
  if (!hr) return null;
  return { kind: 'hr', hr, session: row };
}

function destroySession(req, res) {
  const raw = req.cookies && req.cookies[COOKIE];
  if (raw) {
    const [id] = raw.split('.');
    if (id) db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  }
  res.clearCookie(COOKIE, { path: '/' });
}

/* ---------- حد لمحاولات الدخول ---------- */
const attempts = new Map();
function tooManyAttempts(key, limit = 6, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (!rec || now > rec.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  rec.count += 1;
  return rec.count > limit;
}
function clearAttempts(key) { attempts.delete(key); }

module.exports = {
  COOKIE, makeSecret, checkSecret, createSession, setSessionCookie,
  readSession, destroySession, tooManyAttempts, clearAttempts
};
