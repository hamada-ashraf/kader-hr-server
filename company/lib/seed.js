'use strict';
/* تعبئة أولية: شركة + فروع + موظفون + مستخدم موارد بشرية + قواعد + سجلات تجريبية */
const crypto = require('crypto');
const { db, audit } = require('./db');
const { makeSecret } = require('./auth');
const T = require('./time');
const payroll = require('./payroll');

const EMPLOYEES = require('./employees.seed.json');
const BRANCHES = require('./branches.seed.json');

const DEMO_PASSWORD = 'Kader#2026';
const DEMO_PIN = DEMO_PASSWORD;
const DEMO_HR = { phone: '01000000001', password: 'Kader#2026', name: 'منى عبد الرحمن', title: 'مديرة الموارد البشرية' };
const DEMO_MANAGER = { phone: '01000000002', password: 'Kader#2026', name: 'طارق سليم', title: 'مدير الفرع' };

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = hash(seed);
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function utcFromCairo(y, mo, d, H, M) {
  let guess = Date.UTC(y, mo - 1, d, H, M);
  for (let i = 0; i < 3; i++) {
    const p = T.parts(new Date(guess));
    const diff = (H * 60 + M) - (p.H * 60 + p.M);
    const dayDiff = d - p.d;
    guess += (diff + dayDiff * 1440) * 60000;
  }
  return new Date(guess);
}

function isSeeded() {
  return !!db.prepare('SELECT id FROM company WHERE id = 1').get();
}

function seed() {
  if (isSeeded()) return { seeded: false };

  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO company (id, name, hq, tz, created_at) VALUES (1,?,?,?,?)')
      .run('شركة دلتا للتجارة والتوزيع', 'فرع القاهرة — المقر الرئيسي', T.TZ, nowIso);

    const bStmt = db.prepare('INSERT INTO branches (id, name, city, radius_m, lat, lng) VALUES (?,?,?,?,?,?)');
    for (const b of BRANCHES) bStmt.run(b.id, b.name, b.city, b.radius, b.lat, b.lng);

    const pw = makeSecret(DEMO_PASSWORD);
    const eStmt = db.prepare(`INSERT INTO employees
      (code, name, dept, title, branch_id, hire_date, contract, basic_salary,
       allow_transport, allow_phone, allow_incentive, shift, status, phone,
       password_salt, password_hash, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const e of EMPLOYEES) {
      eStmt.run(e.c, e.n, e.d, e.t, e.b, e.h, e.ct, e.basic,
        e.al.trans, e.al.phone, e.al.inc, e.sh, e.st, e.ph, pw.salt, pw.hash, nowIso);
    }

    const deptStmt = db.prepare('INSERT INTO departments (name, active, created_at) VALUES (?,?,?) ON CONFLICT (name) DO NOTHING');
    for (const dn of [...new Set(EMPLOYEES.map(x => x.d).filter(Boolean))]) deptStmt.run(dn, 1, nowIso);

    const hrPw = makeSecret(DEMO_HR.password);
    const hrStmt = db.prepare(`INSERT INTO hr_users (phone, name, title, role, password_salt, password_hash, created_at)
                VALUES (?,?,?,?,?,?,?)`);
    hrStmt.run(DEMO_HR.phone, DEMO_HR.name, DEMO_HR.title, 'hr_admin', hrPw.salt, hrPw.hash, nowIso);
    const mgrPw = makeSecret(DEMO_MANAGER.password);
    hrStmt.run(DEMO_MANAGER.phone, DEMO_MANAGER.name, DEMO_MANAGER.title, 'manager', mgrPw.salt, mgrPw.hash, nowIso);
  });
  tx();

  payroll.ensureDefaultRule('seed');

  const counts = seedAttendance();
  const period = previousPeriod();
  const rule = payroll.activeRule();
  const computed = payroll.computePeriod(period, rule);
  payroll.storeRun(computed, 'seed');

  audit('seed', 'demo.seed', `employees=${EMPLOYEES.length} attendance=${counts.rows} payroll=${period}`);
  return { seeded: true, employees: EMPLOYEES.length, attendance: counts.rows, payrollPeriod: period };
}

function previousPeriod() {
  const p = T.parts();
  const m = p.m === 1 ? 12 : p.m - 1;
  const y = p.m === 1 ? p.y - 1 : p.y;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/* سجلات حضور تجريبية لشهرين: الشهر الماضي كامل، والشهر الحالي حتى أمس.
   هذه السجلات معلَّمة source='seed' وبدون صور — لتشغيل المسير على بيانات حقيقية الشكل. */
function seedAttendance() {
  const employees = db.prepare(`SELECT e.*, b.lat AS b_lat, b.lng AS b_lng, b.radius_m
                                FROM employees e JOIN branches b ON b.id = e.branch_id`).all();
  const COLS = '(employee_id, kind, work_date, server_ts, lat, lng, accuracy_m, distance_m, inside_geofence, photo_path, photo_sha256, photo_bytes, device_ua, ip, source, late_min, note)';
  const pending = [];
  const flush = () => {
    while (pending.length) {
      const chunk = pending.splice(0, 120);
      const marks = chunk.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',');
      const params = [].concat(...chunk);
      db.prepare(`INSERT INTO attendance ${COLS} VALUES ${marks} ON CONFLICT (employee_id, work_date, kind) DO NOTHING`).run(...params);
    }
  };

  const today = T.workDate();
  const p = T.parts();
  const startMonth = p.m === 1 ? { y: p.y - 1, m: 12 } : { y: p.y, m: p.m - 1 };
  let rows = 0;

  const dates = [];
  const cursor = new Date(Date.UTC(startMonth.y, startMonth.m - 1, 1));
  while (true) {
    const y = cursor.getUTCFullYear(), m = cursor.getUTCMonth() + 1, d = cursor.getUTCDate();
    const ds = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (ds >= today) break;
    if (cursor.getUTCDay() !== 5) dates.push({ y, m, d, ds });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const tx = db.transaction(() => {
    for (const { y, m, d, ds } of dates) {
      for (const e of employees) {
        const r = rng(e.code + '|' + ds);
        const roll = r();
        if (roll < 0.035) continue; // غياب بدون إذن
        const start = e.shift === 'مسائي' ? 14 * 60 : 9 * 60;
        const end = e.shift === 'مسائي' ? 22 * 60 : 17 * 60;
        const late = roll > 0.90;
        const inMin = late ? start + 8 + Math.floor(r() * 40) : start - (1 + Math.floor(r() * 13));
        const outMin = end + Math.floor(r() * 45) - 3;
        const outside = r() < 0.006;
        const dist = outside ? 260 + Math.floor(r() * 120) : Math.round(9 + r() * 110);
        const jitter = outside ? 0.004 : 0.0016;
        const lat = e.b_lat + (r() - 0.5) * jitter;
        const lng = e.b_lng + (r() - 0.5) * jitter;
        const inTs = utcFromCairo(y, m, d, Math.floor(inMin / 60), inMin % 60).toISOString();
        const outTs = utcFromCairo(y, m, d, Math.floor(outMin / 60), outMin % 60).toISOString();
        const lateMin = Math.max(0, inMin - start);
        const note = outside ? 'خارج نطاق الفرع — يحتاج مراجعة' : null;

        pending.push([e.id, 'in', ds, inTs, lat, lng, 8, dist, outside ? 0 : 1,
          null, null, null, 'سجل مستورد (بيانات تجريبية)', null, 'seed', lateMin, note]);
        pending.push([e.id, 'out', ds, outTs, lat, lng, 8, dist, outside ? 0 : 1,
          null, null, null, 'سجل مستورد (بيانات تجريبية)', null, 'seed', 0, note]);
        rows += 2;
        if (pending.length >= 120) flush();
      }
    }
    flush();
  });
  tx();
  return { rows };
}

module.exports = { seed, isSeeded, DEMO_PIN, DEMO_PASSWORD, DEMO_HR, DEMO_MANAGER, previousPeriod, EMPLOYEES };
