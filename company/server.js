'use strict';
/* كادر — سيرفر الحضور والمرتبات
   تطبيق واحد + قاعدة بيانات SQLite محلية + صور على القرص. */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');

const { db, DATA_DIR, PHOTO_DIR, DB_PATH, audit, savePhoto, readPhoto } = require('./lib/db');
const auth = require('./lib/auth');
const T = require('./lib/time');
const payroll = require('./lib/payroll');
const seedLib = require('./lib/seed');
const { adminPage, adminLoginPage } = require('./views/render');

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
/* قراءة الكوكيز بدون أي مكتبة إضافية */
app.use((req, res, next) => {
  req.cookies = {};
  const header = req.headers.cookie;
  if (header) {
    for (const part of header.split(';')) {
      const i = part.indexOf('=');
      if (i > 0) {
        const k = part.slice(0, i).trim();
        const v = part.slice(i + 1).trim();
        try { req.cookies[k] = decodeURIComponent(v); } catch (e) { req.cookies[k] = v; }
      }
    }
  }
  next();
});
/* بصمة الملفات: كل نشر بيغيّرها، فالملف الجديد يوصل للمتصفح من غير ما حد يعمل تحديث يدوي */
const ASSET_VER = (() => {
  const h = crypto.createHash('sha256');
  for (const f of ['public/js/admin.js', 'public/css/admin.css']) {
    try { h.update(fs.readFileSync(path.join(ROOT, f))); } catch (e) { /* ملف مش موجود */ }
  }
  return h.digest('hex').slice(0, 10);
})();

/* صفحات الـ HTML من غير كاش أبداً */
app.use((req, res, next) => {
  if (!req.path.startsWith('/static') && !req.path.startsWith('/vendor')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

app.use('/static', express.static(path.join(ROOT, 'public'), { maxAge: '1h' }));
app.use('/vendor', express.static(path.join(ROOT, 'public/vendor'), { maxAge: '7d' }));

/* ---------- أدوات ---------- */
function haversine(aLat, aLng, bLat, bLng) {
  const R = 6371000;
  const toR = x => x * Math.PI / 180;
  const dLat = toR(bLat - aLat), dLng = toR(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(aLat)) * Math.cos(toR(bLat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

function company() {
  return db.prepare('SELECT * FROM company WHERE id = 1').get();
}
function branches() {
  return db.prepare('SELECT * FROM branches ORDER BY id').all();
}
/* بيانات الموظف اللي تتطلع للتطبيق — من غير أي هاش أو ملح */
function publicEmployee(emp) {
  return {
    id: emp.id, code: emp.code, name: emp.name, dept: emp.dept, title: emp.title,
    branch_id: emp.branch_id, hire_date: emp.hire_date, contract: emp.contract,
    shift: emp.shift, status: emp.status, phone: emp.phone
  };
}

function branchOf(id) {
  return db.prepare('SELECT * FROM branches WHERE id = ?').get(id);
}
function shiftBounds(rules, shift) {
  const s = rules.shiftStart[shift] || rules.shiftStart['صباحي'];
  const e = rules.shiftEnd[shift] || rules.shiftEnd['صباحي'];
  return { start: T.hhmm(s), end: T.hhmm(e), label: `${T.timeStr(T.hhmm(s))} — ${T.timeStr(T.hhmm(e))}` };
}

function requireEmployee(req, res, next) {
  const s = auth.readSession(req);
  if (!s || s.kind !== 'employee') return res.redirect('/login');
  req.auth = s;
  next();
}
function requireHr(req, res, next) {
  const s = auth.readSession(req);
  if (!s || s.kind !== 'hr') return res.redirect('/admin/login');
  req.auth = s;
  next();
}
function apiEmployee(req, res, next) {
  const s = auth.readSession(req);
  if (!s || s.kind !== 'employee') return res.status(401).json({ error: 'unauthorized' });
  req.auth = s;
  next();
}
function apiHr(req, res, next) {
  const s = auth.readSession(req);
  if (!s || s.kind !== 'hr') return res.status(401).json({ error: 'unauthorized' });
  req.auth = s;
  next();
}
/* كل طلب كتابة من الواجهة لازم يحمل هذا الهيدر */
function sameOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (req.get('x-kdr-request') !== '1') return res.status(400).json({ error: 'missing_request_header' });
  next();
}
app.use('/api', sameOrigin);

/* ================= واجهة الموظف (API للتطبيق المنفصل) ================= */

app.get('/api/health', (req, res) => {
  const c = company();
  res.json({
    ok: true,
    product: 'kader-company',
    company: { name: c.name, hq: c.hq },
    serverTime: new Date().toISOString()
  });
});

app.post('/api/login', (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const password = String(req.body.password || '');
  if (!phone || !password) return res.status(400).json({ error: 'missing' });
  const key = 'emp:' + (req.ip || '') + ':' + phone;
  if (auth.tooManyAttempts(key)) return res.status(429).json({ error: 'too_many' });

  const emp = db.prepare('SELECT * FROM employees WHERE phone = ?').get(phone);
  if (!emp || !auth.checkSecret(password, emp.password_salt, emp.password_hash)) {
    audit('employee:' + phone, 'login.failed', req.ip);
    return res.status(401).json({ error: 'bad_credentials' });
  }
  auth.clearAttempts(key);
  const session = auth.createSession('employee', emp.id, req);
  auth.setSessionCookie(res, session);
  audit('employee:' + emp.code, 'login.ok', req.ip);
  res.json({ ok: true, redirect: '/' });
});

app.post('/api/logout', (req, res) => {
  auth.destroySession(req, res);
  res.json({ ok: true });
});

/* قراءة الموقع والصورة من الطلب — نفس التحقق في الحضور والانصراف */
function readCapture(req) {
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  const accuracy = Number(req.body.accuracy);
  const photo = String(req.body.photo || '');

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { error: { status: 400, body: { error: 'bad_location', message: 'إحداثيات الموقع غير صالحة' } } };
  }
  if (!/^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(photo)) {
    return { error: { status: 400, body: { error: 'bad_photo', message: 'صورة التسجيل مطلوبة' } } };
  }

  const bytes = Buffer.from(photo.split(',')[1], 'base64');
  if (bytes.length < 2000) return { error: { status: 400, body: { error: 'photo_too_small', message: 'الصورة غير صالحة' } } };
  if (bytes.length > 3 * 1024 * 1024) return { error: { status: 413, body: { error: 'photo_too_large', message: 'حجم الصورة أكبر من المسموح' } } };

  return { lat, lng, accuracy, bytes };
}

/* الصورة تُخزَّن داخل قاعدة البيانات نفسها، والبصمة محفوظة معها */
function saveCapturePhoto(emp, workDate, bytes, tag, stamp) {
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  return { sha, absPath: null, relPath: 'db' };
}

/* توحيد رقم الموبايل: أرقام إنجليزية فقط، ويقبل ‎+20 أو 0020 أو 0 في البداية */
function normalizePhone(value) {
  let s = String(value == null ? '' : value);
  const ar = '٠١٢٣٤٥٦٧٨٩', fa = '۰۱۲۳۴۵۶۷۸۹';
  s = s.replace(/[٠-٩]/g, (d) => String(ar.indexOf(d))).replace(/[۰-۹]/g, (d) => String(fa.indexOf(d)));
  s = s.replace(/[^0-9]/g, '');
  if (s.startsWith('0020')) s = '0' + s.slice(4);
  else if (s.startsWith('20') && s.length === 12) s = '0' + s.slice(2);
  return s;
}

app.get('/', (req, res) => res.redirect('/admin'));

app.get('/api/employee/session', requireEmployee, (req, res) => {
  const emp = req.auth.employee;
  const rule = payroll.activeRule().rules;
  const branch = branchOf(emp.branch_id);
  const now = new Date();
  const wd = T.workDate(now);
  const bounds = shiftBounds(rule, emp.shift);
  const pick = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ? AND kind = ?');
  const today = pick.get(emp.id, wd, 'in');
  const outRec = pick.get(emp.id, wd, 'out');
  const minutes = T.minutesOfDay(now);
  res.json({
    company: company(),
    employee: publicEmployee(emp),
    branch,
    now: {
      iso: now.toISOString(),
      time: T.timeAr(minutes),
      date: T.dateTimeAr(now),
      workDate: wd
    },
    shift: bounds,
    late: minutes > bounds.start + rule.graceMinutes,
    serverIso: now.toISOString(),
    today: today ? {
      id: today.id,
      time: T.timeAr(T.parts(new Date(today.server_ts)).H * 60 + T.parts(new Date(today.server_ts)).M),
      distance: today.distance_m,
      inside: !!today.inside_geofence,
      lateMin: today.late_min,
      photo: !!today.photo_path
    } : null,
    out: outRec ? {
      id: outRec.id,
      time: T.timeAr(T.parts(new Date(outRec.server_ts)).H * 60 + T.parts(new Date(outRec.server_ts)).M),
      distance: outRec.distance_m,
      inside: !!outRec.inside_geofence,
      photo: !!outRec.photo_path,
      workedMin: Math.max(0, Math.round((new Date(outRec.server_ts) - new Date(today.server_ts)) / 60000)),
      earlyMin: Math.max(0, bounds.end - (T.parts(new Date(outRec.server_ts)).H * 60 + T.parts(new Date(outRec.server_ts)).M)),
      overtimeMin: Math.max(0, (T.parts(new Date(outRec.server_ts)).H * 60 + T.parts(new Date(outRec.server_ts)).M) - bounds.end)
    } : null
  });
});

app.post('/api/checkin', apiEmployee, (req, res) => {
  const emp = req.auth.employee;
  const branch = branchOf(emp.branch_id);
  const rule = payroll.activeRule().rules;

  const cap = readCapture(req);
  if (cap.error) return res.status(cap.error.status).json(cap.error.body);
  const { lat, lng, accuracy, bytes } = cap;

  const now = new Date();
  const wd = T.workDate(now);
  const existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ? AND kind = ?')
    .get(emp.id, wd, 'in');
  if (existing) {
    return res.status(409).json({
      error: 'already_checked_in',
      message: 'سجلت حضورك النهاردة بالفعل',
      record: { id: existing.id, serverTs: existing.server_ts }
    });
  }

  const distance = haversine(lat, lng, branch.lat, branch.lng);
  const inside = distance <= branch.radius_m ? 1 : 0;
  const bounds = shiftBounds(rule, emp.shift);
  const inMin = T.minutesOfDay(now);
  const lateMin = Math.max(0, inMin - bounds.start);
  const shot = saveCapturePhoto(emp, wd, bytes, 'in', now.getTime());
  const sha = shot.sha;
  const relPath = shot.relPath;

  const note = accuracy > 200 ? 'دقة موقع ضعيفة (أكثر من ٢٠٠ متر)' : null;
  let info;
  try {
    info = db.prepare(`INSERT INTO attendance
      (employee_id, kind, work_date, server_ts, lat, lng, accuracy_m, distance_m, inside_geofence,
       photo_path, photo_sha256, photo_bytes, device_ua, ip, source, late_min, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(emp.id, 'in', wd, now.toISOString(), lat, lng, accuracy, distance, inside,
        relPath, sha, bytes.length, String(req.get('user-agent') || '').slice(0, 300),
        req.ip, 'app', lateMin, note);
  } catch (err) {
    throw err;
  }
  savePhoto(info.lastInsertRowid, bytes, 'image/jpeg', sha);

  audit('employee:' + emp.code, 'attendance.checkin',
    `id=${info.lastInsertRowid} date=${wd} distance=${distance}m inside=${inside} photo=${sha.slice(0, 12)}`);

  res.json({
    ok: true,
    record: {
      id: info.lastInsertRowid,
      serverTs: now.toISOString(),
      time: T.timeAr(inMin),
      distance,
      inside: !!inside,
      radius: branch.radius_m,
      lateMin,
      photoUrl: '/media/attendance/' + info.lastInsertRowid,
      sha256: sha
    }
  });
});

app.post('/api/checkout', apiEmployee, (req, res) => {
  const emp = req.auth.employee;
  const branch = branchOf(emp.branch_id);
  const rule = payroll.activeRule().rules;

  const cap = readCapture(req);
  if (cap.error) return res.status(cap.error.status).json(cap.error.body);
  const { lat, lng, accuracy, bytes } = cap;

  const now = new Date();
  const wd = T.workDate(now);
  const pick = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ? AND kind = ?');
  const inRec = pick.get(emp.id, wd, 'in');
  const outRec = pick.get(emp.id, wd, 'out');

  if (!inRec) {
    return res.status(409).json({
      error: 'not_checked_in',
      message: 'مسجّلتش حضورك النهاردة — سجّل الحضور الأول'
    });
  }
  if (outRec) {
    return res.status(409).json({
      error: 'already_checked_out',
      message: 'سجلت انصرافك النهاردة بالفعل',
      record: { id: outRec.id, serverTs: outRec.server_ts }
    });
  }

  const distance = haversine(lat, lng, branch.lat, branch.lng);
  const inside = distance <= branch.radius_m ? 1 : 0;
  const bounds = shiftBounds(rule, emp.shift);
  const outMin = T.minutesOfDay(now);
  const earlyMin = Math.max(0, bounds.end - outMin);
  const overtimeMin = Math.max(0, outMin - bounds.end);
  const workedMin = Math.max(0, Math.round((now.getTime() - new Date(inRec.server_ts).getTime()) / 60000));

  const shot = saveCapturePhoto(emp, wd, bytes, 'out', now.getTime());

  const notes = [];
  if (accuracy > 200) notes.push('دقة موقع ضعيفة (أكثر من ٢٠٠ متر)');
  if (overtimeMin > 0) notes.push('انصراف بعد نهاية الوردية بـ ' + overtimeMin + ' دقيقة');
  if (earlyMin > 0) notes.push('انصراف قبل نهاية الوردية بـ ' + earlyMin + ' دقيقة');
  const note = notes.length ? notes.join(' — ') : null;

  let info;
  try {
    info = db.prepare(`INSERT INTO attendance
      (employee_id, kind, work_date, server_ts, lat, lng, accuracy_m, distance_m, inside_geofence,
       photo_path, photo_sha256, photo_bytes, device_ua, ip, source, late_min, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(emp.id, 'out', wd, now.toISOString(), lat, lng, accuracy, distance, inside,
        shot.relPath, shot.sha, bytes.length, String(req.get('user-agent') || '').slice(0, 300),
        req.ip, 'app', 0, note);
  } catch (err) {
    throw err;
  }
  savePhoto(info.lastInsertRowid, bytes, 'image/jpeg', shot.sha);

  audit('employee:' + emp.code, 'attendance.checkout',
    `id=${info.lastInsertRowid} date=${wd} distance=${distance}m inside=${inside} worked=${workedMin}m overtime=${overtimeMin}m photo=${shot.sha.slice(0, 12)}`);

  res.json({
    ok: true,
    record: {
      id: info.lastInsertRowid,
      kind: 'out',
      serverTs: now.toISOString(),
      time: T.timeAr(outMin),
      distance,
      inside: !!inside,
      radius: branch.radius_m,
      workedMin,
      earlyMin,
      overtimeMin,
      photoUrl: '/media/attendance/' + info.lastInsertRowid,
      sha256: shot.sha
    }
  });
});

app.get('/api/employee/records', requireEmployee, (req, res) => {
  const emp = req.auth.employee;
  const rule = payroll.activeRule().rules;
  const branch = branchOf(emp.branch_id);
  const rows = db.prepare(`SELECT * FROM attendance WHERE employee_id = ? ORDER BY work_date DESC LIMIT 40`).all(emp.id);
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.work_date)) byDate.set(r.work_date, {});
    byDate.get(r.work_date)[r.kind] = r;
  }
  const list = [...byDate.entries()].map(([date, rec]) => {
    const inRec = rec.in, outRec = rec.out;
    const state = !inRec ? 'absent'
      : inRec.inside_geofence === 0 ? 'outside'
        : inRec.late_min > rule.graceMinutes ? 'late' : 'present';
    return {
      date,
      dateAr: T.dateAr(date),
      inTime: inRec ? T.timeAr(T.parts(new Date(inRec.server_ts)).H * 60 + T.parts(new Date(inRec.server_ts)).M) : null,
      outTime: outRec ? T.timeAr(T.parts(new Date(outRec.server_ts)).H * 60 + T.parts(new Date(outRec.server_ts)).M) : null,
      distance: inRec ? inRec.distance_m : null,
      state,
      source: inRec ? inRec.source : 'seed',
      id: inRec ? inRec.id : null
    };
  });
  res.json({ records: list });
});

app.get('/api/employee/payslip', requireEmployee, (req, res) => {
  const emp = req.auth.employee;
  const branch = branchOf(emp.branch_id);
  const run = db.prepare('SELECT * FROM payroll_runs ORDER BY id DESC LIMIT 1').get();
  let line = null, runInfo = null;
  if (run) {
    line = db.prepare('SELECT * FROM payroll_lines WHERE run_id = ? AND employee_id = ?').get(run.id, emp.id);
    runInfo = {
      period: run.period,
      label: T.periodLabel(run.period),
      stamp: `${run.rule_version} · #${run.rule_fingerprint}`,
      computedAt: T.dateTimeAr(new Date(run.computed_at)),
      workdays: run.workdays
    };
  }
  res.json({ line, runInfo });
});

app.get('/api/employee/me', requireEmployee, (req, res) => {
  const emp = req.auth.employee;
  const branch = branchOf(emp.branch_id);
  res.json({
    company: company(),
    employee: publicEmployee(emp),
    branch,
    now: { time: T.timeAr(T.minutesOfDay()), date: T.dateTimeAr() },
    shift: shiftBounds(payroll.activeRule().rules, emp.shift)
  });
});

/* ---------- الأقسام ---------- */
function ensureDepartments() {
  const rows = db.prepare('SELECT DISTINCT dept FROM employees WHERE dept IS NOT NULL AND dept <> ?').all('');
  const ins = db.prepare('INSERT INTO departments (name, active, created_at) VALUES (?,?,?) ON CONFLICT (name) DO NOTHING');
  for (const r of rows) ins.run(r.dept, 1, new Date().toISOString());
}

app.get('/api/admin/departments', apiHr, (req, res) => {
  const rows = db.prepare('SELECT * FROM departments ORDER BY active DESC, name').all();
  const counts = db.prepare(`SELECT dept, COUNT(*)::int AS n FROM employees WHERE dept IS NOT NULL GROUP BY dept`).all();
  const map = new Map(counts.map(c => [c.dept, c.n]));
  res.json({
    departments: rows.map(d => ({
      id: d.id, name: d.name, active: !!d.active, employees: map.get(d.name) || 0
    }))
  });
});

app.post('/api/admin/departments', apiHr, (req, res) => {
  const action = String(req.body.action || '').trim();
  const name = String(req.body.name || '').trim().slice(0, 80);
  const id = Number(req.body.id);
  const nowIso = new Date().toISOString();

  if (action === 'create') {
    if (name.length < 2) return res.status(400).json({ error: 'bad_name', message: 'اسم القسم مطلوب' });
    if (db.prepare('SELECT id FROM departments WHERE name = ?').get(name)) {
      return res.status(409).json({ error: 'exists', message: 'القسم موجود بالفعل' });
    }
    const info = db.prepare('INSERT INTO departments (name, active, created_at) VALUES (?,?,?)').run(name, 1, nowIso);
    audit('hr:' + req.auth.hr.phone, 'department.create', `id=${info.lastInsertRowid} name=${name}`);
    return res.json({ ok: true, id: info.lastInsertRowid, name });
  }

  const dep = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
  if (!dep) return res.status(404).json({ error: 'not_found', message: 'القسم مش موجود' });

  if (action === 'rename') {
    if (name.length < 2) return res.status(400).json({ error: 'bad_name', message: 'اسم القسم مطلوب' });
    if (name !== dep.name && db.prepare('SELECT id FROM departments WHERE name = ?').get(name)) {
      return res.status(409).json({ error: 'exists', message: 'فيه قسم تاني بالاسم ده' });
    }
    db.prepare('UPDATE departments SET name = ? WHERE id = ?').run(name, id);
    db.prepare('UPDATE employees SET dept = ? WHERE dept = ?').run(name, dep.name);
    audit('hr:' + req.auth.hr.phone, 'department.rename', `id=${id} ${dep.name} -> ${name}`);
    return res.json({ ok: true });
  }

  if (action === 'deactivate' || action === 'activate') {
    const active = action === 'activate' ? 1 : 0;
    db.prepare('UPDATE departments SET active = ? WHERE id = ?').run(active, id);
    audit('hr:' + req.auth.hr.phone, 'department.' + action, `id=${id} name=${dep.name}`);
    return res.json({ ok: true });
  }

  return res.status(400).json({ error: 'bad_action' });
});

/* ---------- الإعدادات: الفروع ونطاق التسجيل وقواعد المرتبات ---------- */
function isHm(v) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : null;
}

app.get('/api/admin/settings', apiHr, (req, res) => {
  const rule = payroll.activeRule();
  res.json({
    company: company(),
    branches: branches(),
    rule: {
      id: rule.row.id,
      version: rule.row.version,
      rev: rule.row.rev,
      fingerprint: rule.row.fingerprint,
      effectiveFrom: rule.row.effective_from,
      rules: rule.rules
    }
  });
});

app.post('/api/admin/settings/branch', apiHr, (req, res) => {
  const id = String(req.body.id || '').trim();
  const b = db.prepare('SELECT * FROM branches WHERE id = ?').get(id);
  if (!b) return res.status(404).json({ error: 'not_found', message: 'الفرع مش موجود' });

  const name = String(req.body.name || '').trim().slice(0, 120) || b.name;
  const city = String(req.body.city || '').trim().slice(0, 120) || b.city;
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const radius = Math.round(Number(req.body.radius));
  if (!Number.isFinite(lat) || Math.abs(lat) > 90) return res.status(400).json({ error: 'bad_lat', message: 'خط العرض غير صالح' });
  if (!Number.isFinite(lng) || Math.abs(lng) > 180) return res.status(400).json({ error: 'bad_lng', message: 'خط الطول غير صالح' });
  if (!Number.isFinite(radius) || radius < 30 || radius > 5000) {
    return res.status(400).json({ error: 'bad_radius', message: 'نطاق التسجيل لازم يكون بين ٣٠ و٥٠٠٠ متر' });
  }

  db.prepare('UPDATE branches SET name = ?, city = ?, lat = ?, lng = ?, radius_m = ? WHERE id = ?')
    .run(name, city, lat, lng, radius, id);
  audit('hr:' + req.auth.hr.phone, 'settings.branch',
    `id=${id} radius=${radius} lat=${lat} lng=${lng}`);
  res.json({ ok: true, branch: db.prepare('SELECT * FROM branches WHERE id = ?').get(id) });
});

app.post('/api/admin/settings/rules', apiHr, (req, res) => {
  const cur = payroll.activeRule();
  const num = (key, min, max, label) => {
    const v = Number(req.body[key]);
    if (!Number.isFinite(v) || v < min || v > max) {
      const e = new Error(label + ' لازم يكون بين ' + min + ' و' + max);
      e.status = 400;
      throw e;
    }
    return v;
  };
  try {
    const shifts = Object.keys(cur.rules.shiftStart);
    const shiftStart = {}, shiftEnd = {};
    for (const sh of shifts) {
      const st = isHm((req.body.shiftStart || {})[sh]);
      const en = isHm((req.body.shiftEnd || {})[sh]);
      if (!st || !en) {
        return res.status(400).json({ error: 'bad_shift_time', message: 'وقت بداية ونهاية وردية ' + sh + ' لازم يكون بصيغة HH:MM' });
      }
      shiftStart[sh] = st;
      shiftEnd[sh] = en;
    }
    const next = {
      graceMinutes: Math.round(num('graceMinutes', 0, 120, 'سماح التأخير')),
      workingHours: num('workingHours', 1, 24, 'ساعات العمل اليومية'),
      overtimeFactor: num('overtimeFactor', 0.5, 5, 'معامل الوقت الإضافي'),
      lateFactor: num('lateFactor', 0.5, 5, 'معامل خصم التأخير'),
      absenceFactor: num('absenceFactor', 1, 5, 'معامل خصم الغياب'),
      daysInMonth: Math.round(num('daysInMonth', 20, 31, 'أيام الشهر المحاسبية')),
      maxDeductionPct: Math.round(num('maxDeductionPct', 0, 100, 'أقصى نسبة خصم')),
      shiftStart,
      shiftEnd
    };
    const row = payroll.saveRules(next, 'hr:' + req.auth.hr.phone);
    audit('hr:' + req.auth.hr.phone, 'settings.rules',
      `rule=${row.id} ${row.version}/${row.rev} fp=${row.fingerprint}`);
    res.json({
      ok: true,
      rule: {
        id: row.id, version: row.version, rev: row.rev,
        fingerprint: row.fingerprint, effectiveFrom: row.effective_from,
        rules: JSON.parse(row.rules_json)
      }
    });
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: 'bad_value', message: e.message });
    throw e;
  }
});

/* ---------- الموظفون: إضافة موظف بكلمة سر خاصة ---------- */
app.get('/api/admin/employees', apiHr, (req, res) => {
  const rows = db.prepare(`SELECT e.id, e.code, e.name, e.dept, e.title, e.phone, e.shift,
                                  e.basic_salary, e.allow_transport, e.allow_phone, e.allow_incentive,
                                  e.status, e.hire_date, b.name AS branch_name, b.id AS branch_id
                           FROM employees e JOIN branches b ON b.id = e.branch_id
                           ORDER BY e.code`).all();
  const branchesList = branches().map(b => ({ id: b.id, name: b.name, radius: b.radius_m }));
  const rule = payroll.activeRule();
  const depts = db.prepare('SELECT name FROM departments WHERE active = 1 ORDER BY name').all().map(d => d.name);
  res.json({
    departments: depts,
    employees: rows.map(r => ({
      id: r.id, code: r.code, name: r.name, dept: r.dept, title: r.title, phone: r.phone,
      shift: r.shift, basic: r.basic_salary,
      allowances: r.allow_transport + r.allow_phone + r.allow_incentive,
      status: r.status, hireDate: r.hire_date, branch: r.branch_name, branchId: r.branch_id
    })),
    branches: branchesList,
    shifts: Object.keys(rule.rules.shiftStart)
  });
});

app.post('/api/admin/employees', apiHr, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 120);
  const phone = normalizePhone(req.body.phone);
  const dept = String(req.body.dept || '').trim().slice(0, 80);
  const title = String(req.body.title || '').trim().slice(0, 80);
  const branchId = String(req.body.branchId || '').trim();
  const shift = String(req.body.shift || '').trim();
  const basic = Math.round(Number(req.body.basic));
  const transport = Math.round(Number(req.body.transport || 0));
  const phoneAllow = Math.round(Number(req.body.phoneAllow || 0));
  const incentive = Math.round(Number(req.body.incentive || 0));
  const password = String(req.body.password || '');

  const rule = payroll.activeRule();
  const shifts = Object.keys(rule.rules.shiftStart);
  if (name.length < 3) return res.status(400).json({ error: 'bad_name', message: 'اسم الموظف مطلوب' });
  if (phone.length < 8 || phone.length > 15) return res.status(400).json({ error: 'bad_phone', message: 'رقم الموبايل غير صالح' });
  if (!db.prepare('SELECT id FROM branches WHERE id = ?').get(branchId)) {
    return res.status(400).json({ error: 'bad_branch', message: 'اختار الفرع' });
  }
  if (!shifts.includes(shift)) return res.status(400).json({ error: 'bad_shift', message: 'اختار الوردية' });
  if (dept) {
    const dep = db.prepare('SELECT * FROM departments WHERE name = ? AND active = 1').get(dept);
    if (!dep) return res.status(400).json({ error: 'bad_dept', message: 'القسم مش موجود أو متوقف' });
  }
  if (!Number.isFinite(basic) || basic < 1000 || basic > 1000000) {
    return res.status(400).json({ error: 'bad_salary', message: 'المرتب الأساسي لازم يكون بين ١٠٠٠ و١٠٠٠٠٠٠' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'bad_password', message: 'كلمة السر لازم ٦ حروف على الأقل' });
  if (db.prepare('SELECT id FROM employees WHERE phone = ?').get(phone)) {
    return res.status(409).json({ error: 'phone_taken', message: 'الرقم ده مسجّل لموظف تاني' });
  }

  const codes = db.prepare('SELECT code FROM employees').all();
  let maxN = 1030;
  for (const c of codes) {
    const m = /^M-(\d+)$/.exec(c.code);
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  const code = 'M-' + (maxN + 1);
  const secret = auth.makeSecret(password);
  const nowIso = new Date().toISOString();

  const info = db.prepare(`INSERT INTO employees
    (code, name, dept, title, branch_id, hire_date, contract, basic_salary,
     allow_transport, allow_phone, allow_incentive, shift, status, phone,
     password_salt, password_hash, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(code, name, dept || null, title || null, branchId, T.workDate(), 'دائم', basic,
      transport, phoneAllow, incentive, shift, 'active', phone,
      secret.salt, secret.hash, nowIso);

  audit('hr:' + req.auth.hr.phone, 'employee.create', `id=${info.lastInsertRowid} code=${code} phone=${phone}`);
  res.json({ ok: true, employee: { id: info.lastInsertRowid, code, name, phone, shift, basic } });
});

app.post('/api/admin/employees/:id/password', apiHr, (req, res) => {
  const id = Number(req.params.id);
  const password = String(req.body.password || '');
  if (password.length < 6) return res.status(400).json({ error: 'bad_password', message: 'كلمة السر لازم ٦ حروف على الأقل' });
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!emp) return res.status(404).json({ error: 'not_found' });
  const secret = auth.makeSecret(password);
  db.prepare('UPDATE employees SET password_salt = ?, password_hash = ? WHERE id = ?').run(secret.salt, secret.hash, id);
  audit('hr:' + req.auth.hr.phone, 'employee.password', `id=${id} code=${emp.code}`);
  res.json({ ok: true });
});

/* ---------- الطلبات: وقت إضافي أو عمل ميداني ---------- */
const REQUEST_KINDS = ['overtime', 'field'];

function lateRequest(row) {
  if (!row || row.status !== 'pending') return false;
  const age = Date.now() - new Date(row.created_at).getTime();
  return age > 24 * 60 * 60 * 1000;
}

function publicRequest(row) {
  return {
    id: row.id,
    kind: row.kind,
    workDate: row.work_date,
    minutes: row.minutes,
    note: row.note,
    status: row.status,
    createdAt: row.created_at,
    createdAtAr: T.clockAr(row.created_at),
    decidedAt: row.decided_at,
    decidedAtAr: T.clockAr(row.decided_at),
    decidedBy: row.decided_by,
    decisionReason: row.decision_reason,
    late: lateRequest(row)
  };
}

app.post('/api/requests', apiEmployee, (req, res) => {
  const emp = req.auth.employee;
  const kind = String(req.body.kind || '').trim();
  if (!REQUEST_KINDS.includes(kind)) return res.status(400).json({ error: 'bad_kind', message: 'نوع الطلب غير معروف' });
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.workDate || '')) ? req.body.workDate : T.workDate();
  const note = String(req.body.note || '').trim().slice(0, 500);
  let minutes = null;
  if (kind === 'overtime') {
    minutes = Number(req.body.minutes);
    if (!Number.isFinite(minutes) || minutes < 15 || minutes > 600) {
      return res.status(400).json({ error: 'bad_minutes', message: 'مدة الوقت الإضافي لازم تكون بين ١٥ و٦٠٠ دقيقة' });
    }
    minutes = Math.round(minutes);
  } else if (!note) {
    return res.status(400).json({ error: 'missing_note', message: 'اكتب وصف العمل الميداني' });
  }

  const info = db.prepare(`INSERT INTO requests (employee_id, kind, work_date, minutes, note, status, created_at)
                           VALUES (?,?,?,?,?,?,?)`)
    .run(emp.id, kind, workDate, minutes, note || null, 'pending', new Date().toISOString());
  audit('employee:' + emp.code, 'request.create', `id=${info.lastInsertRowid} kind=${kind} date=${workDate} minutes=${minutes}`);
  const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(info.lastInsertRowid);
  res.json({ ok: true, request: publicRequest(row) });
});

app.get('/api/employee/requests', apiEmployee, (req, res) => {
  const emp = req.auth.employee;
  const rows = db.prepare('SELECT * FROM requests WHERE employee_id = ? ORDER BY id DESC LIMIT 60').all(emp.id);
  const counts = { pending: 0, approved: 0, rejected: 0, late: 0 };
  for (const r of rows) {
    counts[r.status] = (counts[r.status] || 0) + 1;
    if (lateRequest(r)) counts.late++;
  }
  res.json({ requests: rows.map(publicRequest), counts });
});

app.get('/api/admin/requests', apiHr, (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(String(req.query.status)) ? req.query.status : null;
  const sql = `SELECT r.*, e.code, e.name, e.dept, e.title, b.name AS branch_name
               FROM requests r
               JOIN employees e ON e.id = r.employee_id
               JOIN branches b ON b.id = e.branch_id
               ${status ? 'WHERE r.status = ?' : ''}
               ORDER BY r.status = 'pending' DESC, r.id DESC LIMIT 200`;
  const rows = status ? db.prepare(sql).all(status) : db.prepare(sql).all();
  const all = db.prepare('SELECT status, created_at FROM requests').all();
  const counts = { all: all.length, pending: 0, approved: 0, rejected: 0, late: 0 };
  for (const r of all) {
    counts[r.status] = (counts[r.status] || 0) + 1;
    if (lateRequest(r)) counts.late++;
  }
  res.json({
    counts,
    requests: rows.map(r => Object.assign(publicRequest(r), {
      employee: { code: r.code, name: r.name, dept: r.dept, title: r.title },
      branch: r.branch_name
    }))
  });
});

app.post('/api/admin/requests/:id/decide', apiHr, (req, res) => {
  const id = Number(req.params.id);
  const action = String(req.body.action || '').trim();
  const reason = String(req.body.reason || '').trim().slice(0, 500);
  if (!['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'bad_action' });
  if (reason.length < 3) return res.status(400).json({ error: 'reason_required', message: 'السبب مطلوب مع القرار' });
  const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  if (row.status !== 'pending') return res.status(409).json({ error: 'already_decided' });
  const status = action === 'approve' ? 'approved' : 'rejected';
  db.prepare(`UPDATE requests SET status = ?, decided_by = ?, decided_at = ?, decision_reason = ?
              WHERE id = ?`).run(status, 'hr:' + req.auth.hr.phone, new Date().toISOString(), reason, id);
  audit('hr:' + req.auth.hr.phone, 'request.' + status, `id=${id} reason=${reason.slice(0, 60)}`);
  const after = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
  res.json({ ok: true, request: publicRequest(after) });
});

/* ---------- الصور: متاحة للموظف صاحبها أو للموارد البشرية فقط ---------- */
app.get('/media/attendance/:id', (req, res) => {
  const s = auth.readSession(req);
  if (!s) return res.status(401).send('unauthorized');
  const rec = db.prepare('SELECT * FROM attendance WHERE id = ?').get(Number(req.params.id));
  if (!rec) return res.status(404).send('not found');
  if (s.kind === 'employee' && s.employee.id !== rec.employee_id) return res.status(403).send('forbidden');
  if (!rec.photo_path) return res.status(404).send('no photo');
  const shot = readPhoto(rec.id);
  if (!shot || !shot.data) return res.status(404).send('missing photo');
  res.setHeader('Cache-Control', 'private, max-age=0, no-store');
  res.type(shot.mime || 'image/jpeg').send(shot.data);
});

/* ================= واجهة الموارد البشرية ================= */

app.get('/admin/login', (req, res) => {
  const s = auth.readSession(req);
  if (s && s.kind === 'hr') return res.redirect('/admin');
  res.type('html').send(adminLoginPage({ company: company(), assetVersion: ASSET_VER }));
});

app.post('/api/admin/login', (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const password = String(req.body.password || '');
  if (!phone || !password) return res.status(400).json({ error: 'missing' });
  const key = 'hr:' + (req.ip || '') + ':' + phone;
  if (auth.tooManyAttempts(key)) return res.status(429).json({ error: 'too_many' });

  const user = db.prepare('SELECT * FROM hr_users WHERE phone = ?').get(phone);
  if (!user || !auth.checkSecret(password, user.password_salt, user.password_hash)) {
    audit('hr:' + phone, 'login.failed', req.ip);
    return res.status(401).json({ error: 'bad_credentials' });
  }
  auth.clearAttempts(key);
  const session = auth.createSession('hr', user.id, req);
  auth.setSessionCookie(res, session);
  audit('hr:' + phone, 'login.ok', req.ip);
  res.json({ ok: true, redirect: '/admin' });
});

app.get('/admin', requireHr, (req, res) => {
  res.type('html').send(adminPage({
    assetVersion: ASSET_VER,
    company: company(),
    hr: req.auth.hr,
    serverNow: { iso: new Date().toISOString(), time: T.timeStr(T.minutesOfDay()), dateAr: T.dateTimeAr() }
  }));
});

/* ---------- بيانات لوحة التحكم ---------- */
app.get('/api/admin/dashboard', apiHr, (req, res) => {
  const rule = payroll.activeRule();
  const today = T.workDate();
  const employees = db.prepare(`SELECT e.*, b.name AS branch_name, b.radius_m
                                FROM employees e JOIN branches b ON b.id = e.branch_id
                                WHERE e.status IN ('active','trial') ORDER BY e.code`).all();
  const ins = db.prepare(`SELECT * FROM attendance WHERE kind='in' AND work_date = ?`).all(today);
  const byEmp = new Map(ins.map(r => [r.employee_id, r]));

  const counts = { present: 0, late: 0, absent: 0, outside: 0, total: employees.length };
  for (const e of employees) {
    const r = byEmp.get(e.id);
    if (!r) { counts.absent++; continue; }
    if (r.inside_geofence === 0) counts.outside++;
    else if (r.late_min > rule.rules.graceMinutes) counts.late++;
    else counts.present++;
  }

  const recent = ins
    .sort((a, b) => new Date(b.server_ts) - new Date(a.server_ts))
    .slice(0, 6)
    .map(r => {
      const e = employees.find(x => x.id === r.employee_id);
      const p = T.parts(new Date(r.server_ts));
      return {
        id: r.id,
        code: e.code,
        name: e.name,
        time: T.timeStr(p.H * 60 + p.M),
        branch: e.branch_name,
        distance: r.distance_m,
        state: r.inside_geofence === 0 ? 'outside' : (r.late_min > rule.rules.graceMinutes ? 'late' : 'present'),
        hasPhoto: !!r.photo_path
      };
    });

  /* آخر ٧ أيام عمل */
  const week = [];
  let cursor = new Date(Date.now());
  while (week.length < 7) {
    const wd = T.workDate(cursor);
    const p = T.parts(cursor);
    const dow = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
    if (dow !== 5) {
      const dayIns = db.prepare(`SELECT * FROM attendance WHERE kind='in' AND work_date = ?`).all(wd);
      week.unshift({
        date: wd,
        dayName: T.AR_DAYS[dow],
        present: dayIns.filter(r => r.inside_geofence === 1 && r.late_min <= rule.rules.graceMinutes).length,
        late: dayIns.filter(r => r.late_min > rule.rules.graceMinutes).length
      });
    }
    cursor = new Date(cursor.getTime() - 86400000);
  }

  const latest = payroll.latestRun();
  let pay = null;
  if (latest) {
    const totals = JSON.parse(latest.run.totals_json);
    pay = {
      runId: latest.run.id,
      period: latest.run.period,
      label: T.periodLabel(latest.run.period),
      stamp: `${latest.run.rule_version} · ${latest.run.rule_fingerprint}`,
      computedAt: latest.run.computed_at,
      totals,
      review: latest.lines.filter(l => l.status === 'review').slice(0, 4)
        .map(l => ({ name: l.name, net: l.net, flags: JSON.parse(l.flags_json) }))
    };
  }

  res.json({
    today: { date: today, dateAr: T.dateAr(today) },
    employeesTotal: employees.length,
    branches: branches().length,
    depts: new Set(employees.map(e => e.dept)).size,
    counts,
    week,
    recent,
    payroll: pay,
    rule: { version: rule.row.version, rev: rule.row.rev, fingerprint: rule.row.fingerprint, graceMinutes: rule.rules.graceMinutes }
  });
});

/* ---------- سجل الحضور ---------- */
app.get('/api/admin/attendance', apiHr, (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? req.query.date : T.workDate();
  const rule = payroll.activeRule().rules;
  const employees = db.prepare(`SELECT e.*, b.name AS branch_name, b.radius_m
                                FROM employees e JOIN branches b ON b.id = e.branch_id
                                WHERE e.status IN ('active','trial') ORDER BY e.code`).all();
  const recs = db.prepare(`SELECT * FROM attendance WHERE work_date = ?`).all(date);
  const byEmp = new Map();
  for (const r of recs) {
    if (!byEmp.has(r.employee_id)) byEmp.set(r.employee_id, {});
    byEmp.get(r.employee_id)[r.kind] = r;
  }
  const rows = employees.map(e => {
    const pair = byEmp.get(e.id) || {};
    const inRec = pair.in, outRec = pair.out;
    const p = inRec ? T.parts(new Date(inRec.server_ts)) : null;
    const q = outRec ? T.parts(new Date(outRec.server_ts)) : null;
    const state = !inRec ? 'absent'
      : inRec.inside_geofence === 0 ? 'outside'
        : inRec.late_min > rule.graceMinutes ? 'late' : 'present';
    return {
      id: inRec ? inRec.id : null,
      code: e.code,
      name: e.name,
      dept: e.dept,
      branch: e.branch_name,
      radius: e.radius_m,
      inTime: p ? T.timeStr(p.H * 60 + p.M) : null,
      outTime: q ? T.timeStr(q.H * 60 + q.M) : null,
      lateMin: inRec ? inRec.late_min : 0,
      distance: inRec ? inRec.distance_m : null,
      inside: inRec ? !!inRec.inside_geofence : null,
      accuracy: inRec ? inRec.accuracy_m : null,
      hasPhoto: !!(inRec && inRec.photo_path),
      source: inRec ? inRec.source : null,
      state
    };
  });
  const counts = { all: rows.length, present: 0, late: 0, absent: 0, outside: 0 };
  for (const r of rows) counts[r.state] = (counts[r.state] || 0) + 1;
  res.json({
    date,
    dateAr: T.dateAr(date),
    isToday: date === T.workDate(),
    counts,
    rows
  });
});

app.get('/api/admin/attendance/:id', apiHr, (req, res) => {
  const rec = db.prepare(`SELECT a.*, e.code, e.name, e.dept, e.title, e.shift, e.photo_path AS profile_photo,
                                 b.name AS branch_name, b.radius_m
                          FROM attendance a
                          JOIN employees e ON e.id = a.employee_id
                          JOIN branches b ON b.id = e.branch_id
                          WHERE a.id = ?`).get(Number(req.params.id));
  if (!rec) return res.status(404).json({ error: 'not_found' });

  let integrity = null;
  if (rec.photo_path) {
    const stored = readPhoto(rec.id);
    if (stored && stored.data) {
      const bytes = stored.data;
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      integrity = {
        storedSha256: rec.photo_sha256,
        fileSha256: sha,
        matches: sha === rec.photo_sha256,
        bytes: bytes.length
      };
    } else {
      integrity = { storedSha256: rec.photo_sha256, missing: true };
    }
  }

  const p = T.parts(new Date(rec.server_ts));
  res.json({
    record: {
      id: rec.id,
      kind: rec.kind,
      workDate: rec.work_date,
      dateAr: T.dateAr(rec.work_date),
      serverTs: rec.server_ts,
      serverTime: T.timeStr(p.H * 60 + p.M),
      serverDate: T.dateTimeAr(new Date(rec.server_ts)),
      lat: rec.lat,
      lng: rec.lng,
      accuracy: rec.accuracy_m,
      distance: rec.distance_m,
      inside: !!rec.inside_geofence,
      lateMin: rec.late_min,
      source: rec.source,
      note: rec.note,
      device: rec.device_ua,
      ip: rec.ip,
      photoUrl: rec.photo_path ? '/media/attendance/' + rec.id : null
    },
    employee: { code: rec.code, name: rec.name, dept: rec.dept, title: rec.title, shift: rec.shift },
    branch: { name: rec.branch_name, radius: rec.radius_m },
    integrity
  });
});

/* ---------- المسير ---------- */
app.get('/api/admin/payroll', apiHr, (req, res) => {
  const periods = payroll.periods();
  const period = /^\d{4}-\d{2}$/.test(String(req.query.period)) ? req.query.period : (periods[0] || T.periodOf());
  const stored = payroll.latestRun(period);
  const rule = payroll.activeRule();
  const payload = {
    period,
    label: T.periodLabel(period),
    periods,
    rule: { version: rule.row.version, rev: rule.row.rev, fingerprint: rule.row.fingerprint, effectiveFrom: rule.row.effective_from, rules: rule.rules },
    run: null
  };
  if (stored) {
    payload.run = {
      id: stored.run.id,
      computedAt: stored.run.computed_at,
      computedAtAr: T.dateTimeAr(new Date(stored.run.computed_at)),
      computedBy: stored.run.computed_by,
      ruleVersion: stored.run.rule_version,
      ruleFingerprint: stored.run.rule_fingerprint,
      workdays: stored.run.workdays,
      employees: stored.run.employees_count,
      totals: JSON.parse(stored.run.totals_json),
      lines: stored.lines.map(l => ({
        employeeId: l.employee_id,
        code: l.code,
        name: l.name,
        dept: l.dept,
        basic: l.basic,
        allowances: l.allowances,
        gross: l.gross,
        presentDays: l.present_days,
        absenceDays: l.absence_days,
        lateMinutes: l.late_minutes,
        overtimeMinutes: l.overtime_minutes,
        overtimeAmount: l.overtime_amount,
        lateDeduction: l.late_deduction,
        absenceDeduction: l.absence_deduction,
        net: l.net,
        status: l.status,
        flags: JSON.parse(l.flags_json)
      }))
    };
  }
  res.json(payload);
});

app.post('/api/admin/payroll/run', apiHr, (req, res) => {
  const period = String(req.body.period || '');
  if (!/^\d{4}-\d{2}$/.test(period)) return res.status(400).json({ error: 'bad_period' });
  const rule = payroll.activeRule();
  const computed = payroll.computePeriod(period, rule);
  const runId = payroll.storeRun(computed, 'hr:' + req.auth.hr.phone);
  res.json({ ok: true, runId, period });
});

/* ---------- خطأ عام ---------- */
app.use((err, req, res, next) => {
  console.error('[kader]', err && err.message);
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'server_error' });
  res.status(500).send('خطأ في السيرفر');
});

/* ---------- التشغيل ---------- */
const seedResult = seedLib.seed();
ensureDepartments();
payroll.ensureDefaultRule('startup');

app.listen(PORT, HOST, () => {
  const c = company();
  console.log('');
  console.log('كادر — السيرفر شغال');
  console.log('  التطبيق:      http://localhost:' + PORT + '/');
  console.log('  الموارد البشرية: http://localhost:' + PORT + '/admin');
  console.log('  قاعدة البيانات: ' + DB_PATH);
  if (seedResult.seeded) {
    console.log('');
    console.log('  تم تجهيز بيانات الشركة التجريبية:');
    console.log('    موظف تجريبي: ' + seedLib.EMPLOYEES[0].c + ' / ' + seedLib.EMPLOYEES[0].ph + ' / ' + seedLib.DEMO_PASSWORD);
    console.log('    موارد بشرية: ' + seedLib.DEMO_HR.phone + ' / ' + seedLib.DEMO_HR.password);
    console.log('    مدير الفرع: ' + seedLib.DEMO_MANAGER.phone + ' / ' + seedLib.DEMO_MANAGER.password);
    console.log('    سجلات حضور تجريبية: ' + seedResult.attendance + ' سجل — ومسير ' + seedResult.payrollPeriod);
  }
  console.log('');
});
