'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.KADER_DATA_DIR || path.join(ROOT, 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
fs.mkdirSync(PHOTO_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'kader.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS company (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  hq TEXT NOT NULL,
  tz TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT,
  radius_m INTEGER NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  dept TEXT,
  title TEXT,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  hire_date TEXT,
  contract TEXT,
  basic_salary INTEGER NOT NULL,
  allow_transport INTEGER NOT NULL DEFAULT 0,
  allow_phone INTEGER NOT NULL DEFAULT 0,
  allow_incentive INTEGER NOT NULL DEFAULT 0,
  shift TEXT NOT NULL DEFAULT 'صباحي',
  status TEXT NOT NULL DEFAULT 'active',
  phone TEXT,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  photo_path TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hr_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  title TEXT,
  role TEXT NOT NULL DEFAULT 'hr_admin',
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('employee','hr')),
  subject_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  ua TEXT
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  kind TEXT NOT NULL CHECK (kind IN ('in','out')),
  work_date TEXT NOT NULL,
  server_ts TEXT NOT NULL,
  lat REAL,
  lng REAL,
  accuracy_m REAL,
  distance_m INTEGER,
  inside_geofence INTEGER,
  photo_path TEXT,
  photo_sha256 TEXT,
  photo_bytes INTEGER,
  device_ua TEXT,
  ip TEXT,
  source TEXT NOT NULL DEFAULT 'app',
  late_min INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  UNIQUE (employee_id, work_date, kind)
);
CREATE INDEX IF NOT EXISTS idx_att_date ON attendance (work_date);
CREATE INDEX IF NOT EXISTS idx_att_emp ON attendance (employee_id, work_date);

CREATE TABLE IF NOT EXISTS payroll_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version TEXT NOT NULL,
  rev TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period TEXT NOT NULL,
  rule_id INTEGER NOT NULL REFERENCES payroll_rules(id),
  rule_version TEXT NOT NULL,
  rule_fingerprint TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  workdays INTEGER NOT NULL,
  employees_count INTEGER NOT NULL,
  totals_json TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  computed_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payroll_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  basic INTEGER NOT NULL,
  allowances INTEGER NOT NULL,
  gross INTEGER NOT NULL,
  present_days INTEGER NOT NULL,
  absence_days INTEGER NOT NULL,
  late_minutes INTEGER NOT NULL,
  overtime_minutes INTEGER NOT NULL,
  overtime_amount INTEGER NOT NULL,
  late_deduction INTEGER NOT NULL,
  absence_deduction INTEGER NOT NULL,
  net INTEGER NOT NULL,
  status TEXT NOT NULL,
  flags_json TEXT NOT NULL,
  UNIQUE (run_id, employee_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
`);

function audit(actor, action, detail) {
  db.prepare('INSERT INTO audit_log (ts, actor, action, detail) VALUES (?,?,?,?)')
    .run(new Date().toISOString(), actor, action, detail ? String(detail) : null);
}

/* مفتاح توقيع الكوكيز — يُولَّد مرة واحدة ويبقى على السيرفر */
function secretKey() {
  const file = path.join(DATA_DIR, 'secret.key');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}

module.exports = { db, DATA_DIR, PHOTO_DIR, DB_PATH, audit, secretKey };
