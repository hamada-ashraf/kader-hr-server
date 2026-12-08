'use strict';
/* كادر — تطبيق الموظف
   تطبيق مستقل عن نظام الشركة: الشاشات دي بتتقدّم من هنا، والبيانات بتيجي من
   سيرفر الشركة على العنوان اللي بيتحدد في الإعدادات. مفيش أي بيانات شركة متخزنة هنا. */

const path = require('path');
const fs = require('fs');
const express = require('express');

const { employeePage, loginPage, settingsPage } = require('./views/render');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const CONFIG_PATH = process.env.KADER_EMPLOYEE_CONFIG || path.join(ROOT, 'config.json');
const COOKIE = 'kdr_emp';
/* العنوان الافتراضي = سيرفر الشركة على نفس اللابتوب. يتغير من شاشة «سيرفر الشركة»
   أو بمتغير البيئة KADER_COMPANY_URL. */
const DEFAULT_COMPANY_URL = process.env.KADER_COMPANY_URL || 'http://127.0.0.1:4000';

/* ---------- إعداد سيرفر الشركة ---------- */
function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch (e) { return {}; }
}
function companyUrl() {
  const saved = String(readConfig().companyUrl || '').trim();
  return (saved || DEFAULT_COMPANY_URL).replace(/\/+$/, '');
}
function saveCompanyUrl(url) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ companyUrl: url }, null, 2), { mode: 0o600 });
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

/* قراءة الكوكيز بدون مكتبة إضافية */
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

/* صفحات HTML من غير كاش، والملفات ببصمة إصدار */
app.use((req, res, next) => {
  if (!req.path.startsWith('/static') && !req.path.startsWith('/vendor')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});
app.use('/static', express.static(path.join(ROOT, 'public'), { maxAge: '1h' }));
app.use('/vendor', express.static(path.join(ROOT, 'public/vendor'), { maxAge: '7d' }));

/* ---------- الاتصال بسيرفر الشركة ---------- */
function sessionId(req) { return req.cookies[COOKIE] || null; }

function setSessionCookie(res, value) {
  const maxAge = 60 * 60 * 12;
  res.setHeader('Set-Cookie',
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

async function callCompany(req, method, apiPath, body, timeoutMs = 8000) {
  const base = companyUrl();
  if (!base) { const e = new Error('no_server'); e.code = 'no_server'; throw e; }
  const headers = { 'x-kdr-request': '1' };
  const sid = sessionId(req);
  if (sid) headers.cookie = 'kdr_sid=' + sid;
  if (body) headers['content-type'] = 'application/json';

  let r;
  try {
    r = await fetch(base + apiPath, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (err) {
    const e = new Error('unreachable');
    e.code = 'unreachable';
    throw e;
  }
  let data = null;
  try { data = await r.json(); } catch (e) { /* ممكن يرجّع مش JSON */ }
  return { status: r.status, data, setCookie: r.headers.getSetCookie ? r.headers.getSetCookie() : [] };
}

function sidFromSetCookie(list) {
  for (const c of list) {
    const m = /^kdr_sid=([^;]+)/.exec(c);
    if (m) return decodeURIComponent(m[1]);
  }
  return null;
}

function offlinePage(res, err) {
  const base = companyUrl();
  const message = err.code === 'no_server'
    ? 'مفيش عنوان سيرفر محفوظ لسه — اكتب عنوان سيرفر الشركة الأول.'
    : `مش قادر أوصل لسيرفر الشركة على ${base || '—'}. اتأكد إن السيرفر شغال وإن الموبايل على نفس الشبكة.`;
  return res.status(503).type('html').send(settingsPage({ companyUrl: base, error: message }));
}

/* ---------- شاشات التطبيق ---------- */

/* صور الحضور: تمرير من سيرفر الشركة للموظف صاحبها */
app.get('/media/attendance/:id', async (req, res) => {
  const base = companyUrl();
  const sid = sessionId(req);
  if (!base || !sid) return res.status(401).send('unauthorized');
  try {
    const r = await fetch(base + '/media/attendance/' + encodeURIComponent(req.params.id), {
      headers: { cookie: 'kdr_sid=' + sid },
      signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return res.status(r.status).send('no photo');
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('content-type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('cache-control', 'private, max-age=0, no-store');
    res.send(buf);
  } catch (e) {
    res.status(502).send('unreachable');
  }
});

app.get('/settings', (req, res) => {
  res.type('html').send(settingsPage({ companyUrl: companyUrl() }));
});

app.post('/settings', async (req, res) => {
  let url = String(req.body.companyUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(url)) {
    return res.status(400).json({ ok: false, message: 'العنوان لازم يبدأ بـ http:// أو https://' });
  }
  try {
    const probe = await fetch(url + '/api/health', { headers: { 'x-kdr-request': '1' }, signal: AbortSignal.timeout(4000) });
    const data = await probe.json().catch(() => null);
    if (!probe.ok || !data || !data.ok || data.product !== 'kader-company') {
      return res.status(400).json({ ok: false, message: 'العنوان ده مش سيرفر كادر. اتأكد من العنوان مع الموارد البشرية.' });
    }
  } catch (e) {
    return res.status(400).json({ ok: false, message: 'مش قادر أوصل للعنوان ده. اتأكد إن سيرفر الشركة شغال وإنك على نفس الشبكة.' });
  }
  saveCompanyUrl(url);
  res.json({ ok: true, companyUrl: url });
});

app.get('/login', (req, res) => {
  const base = companyUrl();
  if (!base) return res.redirect('/settings');
  if (sessionId(req)) return res.redirect('/');
  res.type('html').send(loginPage({ company: { name: readConfig().companyName || 'كادر' } }));
});

app.post('/api/login', async (req, res) => {
  const body = { phone: String(req.body.phone || '').trim(), password: String(req.body.password || '') };
  let r;
  try {
    r = await callCompany(req, 'POST', '/api/login', body);
  } catch (err) {
    return res.status(503).json({ error: err.code, message: 'مش قادر أوصل لسيرفر الشركة' });
  }
  if (r.status !== 200) return res.status(r.status).json(r.data || { error: 'bad_credentials' });
  const sid = sidFromSetCookie(r.setCookie);
  if (sid) setSessionCookie(res, sid);
  const info = await callCompany({ cookies: { [COOKIE]: sid } }, 'GET', '/api/employee/session').catch(() => null);
  if (info && info.status === 200 && info.data && info.data.company) {
    const cfg = readConfig();
    cfg.companyName = info.data.company.name;
    try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 }); } catch (e) { /* مش مشكلة */ }
  }
  res.json({ ok: true, redirect: '/' });
});

app.post('/api/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/', async (req, res) => {
  if (!companyUrl()) return res.redirect('/settings');
  if (!sessionId(req)) return res.redirect('/login');
  let boot;
  try {
    boot = await callCompany(req, 'GET', '/api/employee/session');
  } catch (err) {
    return offlinePage(res, err);
  }
  if (boot.status === 401) return res.redirect('/login');
  if (boot.status !== 200 || !boot.data) return offlinePage(res, new Error('unreachable'));
  const d = boot.data;
  res.type('html').send(employeePage({
    view: 'checkin',
    company: d.company,
    employee: d.employee,
    branch: d.branch,
    now: d.now,
    shift: d.shift,
    late: d.late,
    today: d.today,
    out: d.out,
    serverIso: d.serverIso
  }));
});

app.get('/records', async (req, res) => {
  if (!companyUrl()) return res.redirect('/settings');
  if (!sessionId(req)) return res.redirect('/login');
  try {
    const [boot, list] = await Promise.all([
      callCompany(req, 'GET', '/api/employee/session'),
      callCompany(req, 'GET', '/api/employee/records')
    ]);
    if (boot.status === 401 || list.status === 401) return res.redirect('/login');
    res.type('html').send(employeePage({
      view: 'records',
      company: boot.data.company,
      employee: boot.data.employee,
      branch: boot.data.branch,
      now: { time: boot.data.now.time, date: boot.data.now.date },
      records: list.data.records
    }));
  } catch (err) {
    return offlinePage(res, err);
  }
});

app.get('/requests', async (req, res) => {
  if (!companyUrl()) return res.redirect('/settings');
  if (!sessionId(req)) return res.redirect('/login');
  try {
    const [boot, list] = await Promise.all([
      callCompany(req, 'GET', '/api/employee/session'),
      callCompany(req, 'GET', '/api/employee/requests')
    ]);
    if (boot.status === 401 || list.status === 401) return res.redirect('/login');
    res.type('html').send(employeePage({
      view: 'requests',
      company: boot.data.company,
      employee: boot.data.employee,
      branch: boot.data.branch,
      now: boot.data.now,
      requests: (list.data && list.data.requests) || [],
      counts: (list.data && list.data.counts) || {}
    }));
  } catch (err) {
    return offlinePage(res, err);
  }
});

app.post('/api/requests', async (req, res) => {
  const body = {
    kind: String(req.body.kind || '').trim(),
    workDate: String(req.body.workDate || '').trim(),
    note: String(req.body.note || '').trim(),
    minutes: req.body.minutes == null || req.body.minutes === '' ? null : Number(req.body.minutes)
  };
  try {
    const r = await callCompany(req, 'POST', '/api/requests', body);
    return res.status(r.status).json(r.data || { error: 'server_error' });
  } catch (err) {
    return res.status(503).json({ error: err.code, message: 'مش قادر أوصل لسيرفر الشركة' });
  }
});

app.get('/payslip', async (req, res) => {
  if (!companyUrl()) return res.redirect('/settings');
  if (!sessionId(req)) return res.redirect('/login');
  try {
    const [boot, pay] = await Promise.all([
      callCompany(req, 'GET', '/api/employee/session'),
      callCompany(req, 'GET', '/api/employee/payslip')
    ]);
    if (boot.status === 401 || pay.status === 401) return res.redirect('/login');
    res.type('html').send(employeePage({
      view: 'payslip',
      company: boot.data.company,
      employee: boot.data.employee,
      branch: boot.data.branch,
      now: { time: boot.data.now.time, date: boot.data.now.date },
      line: pay.data.line,
      runInfo: pay.data.runInfo
    }));
  } catch (err) {
    return offlinePage(res, err);
  }
});

app.get('/me', async (req, res) => {
  if (!companyUrl()) return res.redirect('/settings');
  if (!sessionId(req)) return res.redirect('/login');
  try {
    const me = await callCompany(req, 'GET', '/api/employee/me');
    if (me.status === 401) return res.redirect('/login');
    res.type('html').send(employeePage({
      view: 'me',
      company: me.data.company,
      employee: me.data.employee,
      branch: me.data.branch,
      now: me.data.now,
      shift: me.data.shift
    }));
  } catch (err) {
    return offlinePage(res, err);
  }
});

/* ---------- تسجيل الحضور والانصراف: بنمررها لسيرفر الشركة ---------- */
for (const [local, remote] of [['/api/checkin', '/api/checkin'], ['/api/checkout', '/api/checkout']]) {
  app.post(local, async (req, res) => {
    let r;
    try {
      r = await callCompany(req, 'POST', remote, req.body, 15000);
    } catch (err) {
      return res.status(503).json({ error: err.code, message: 'مش قادر أوصل لسيرفر الشركة — جرّب تاني' });
    }
    res.status(r.status).json(r.data || { error: 'server_error' });
  });
}

app.listen(PORT, HOST, () => {
  const base = companyUrl();
  console.log('');
  console.log('كادر — تطبيق الموظف شغال');
  console.log('  التطبيق:            http://localhost:' + PORT + '/');
  console.log('  سيرفر الشركة:       ' + (base || 'لسه مش متحدد — اكتبه في أول شاشة'));
  if (!base) console.log('  (افتح الرابط فوق واكتب عنوان سيرفر الشركة)');
  console.log('');
});
