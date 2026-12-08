'use strict';
/* قوالب HTML — التصميم نفسه المعتمد من نسخة العرض، بدون تغيير في الشكل */

const T = require('../lib/time');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* بصمة ملفات الواجهة: كل نشر بيغيّرها فالمتصفح بيجيب النسخة الجديدة */
const ASSET_VER = (() => {
  const h = crypto.createHash('sha256');
  for (const f of ['public/js/checkin.js', 'public/css/employee.css']) {
    try { h.update(fs.readFileSync(path.join(__dirname, '..', f))); } catch (e) { /* مش موجود */ }
  }
  return h.digest('hex').slice(0, 10);
})();

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const initials = name => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('');

const ICONS = {
  home: '<path d="M4 10.6L12 4l8 6.6V20H4z" stroke-linejoin="round"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.4 2.1" stroke-linecap="round"/>',
  wallet: '<rect x="2.6" y="6" width="18.8" height="12" rx="2.4"/><path d="M2.6 10.4h18.8"/>',
  user: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" stroke-linecap="round"/>',
  cam: '<path d="M3 8.5h3.2l1.3-2h8.9l1.3 2H21v10.5H3z" stroke-linejoin="round"/><circle cx="12" cy="13.4" r="3.5"/>',
  shield: '<path d="M12 2.6l7.2 3v5.9c0 4.4-3 8.1-7.2 9.6-4.2-1.5-7.2-5.2-7.2-9.6V5.6z"/>'
};

function icon(name, size = 22, stroke = 1.6) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}">${ICONS[name] || ''}</svg>`;
}

const HEAD = (title) => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<link rel="stylesheet" href="/static/css/employee.css?v=${ASSET_VER}">
<style>
  .kd-login-card{background:#fff;border:1px solid #e4eae7;border-radius:16px;padding:16px;margin-top:18px}
  .kd-login-card .field-lbl:first-child{margin-top:0}
  .kd-err{margin-top:10px;font-size:11.5px;color:#b03a2e;background:#fbeae6;border:1px solid #f2d3cc;border-radius:10px;padding:8px 10px;display:none}
  .kd-err.on{display:block}
  .kd-panel{background:#fff;border:1px solid #e4eae7;border-radius:14px;padding:12px 14px;margin-top:12px}
  .kd-tbl{width:100%;border-collapse:collapse;font-size:11.5px}
  .kd-tbl th{font-size:10px;color:#8b9a94;font-weight:600;text-align:right;padding:6px 4px;border-bottom:1px solid #eef2f0}
  .kd-tbl td{padding:7px 4px;border-bottom:1px solid #f4f7f5;color:#22322d}
  .kd-tbl td.num{font-variant-numeric:tabular-nums}
  .kd-money{font-variant-numeric:tabular-nums;font-weight:800}
  .kd-tot{display:flex;justify-content:space-between;align-items:baseline;padding:10px 0 2px;border-top:1px dashed #dfe7e3;margin-top:6px}
  .kd-tot b{font-size:17px;color:#0e5c4a}
</style>
</head>`;

function employeeNav(view) {
  const tabs = [
    ['checkin', '/', 'الحضور', 'clock'],
    ['records', '/records', 'سجلي', 'home'],
    ['requests', '/requests', 'طلباتي', 'pin'],
    ['payslip', '/payslip', 'مرتبي', 'wallet'],
    ['me', '/me', 'حسابي', 'user']
  ];
  return `<nav class="ck-nav">${tabs.map(([key, href, label, ic]) =>
    `<a href="${href}" style="flex:1;border:0;background:none;display:flex;flex-direction:column;align-items:center;gap:4px;color:${view === key ? '#1c5b46' : '#9aa8a3'};font-family:inherit;font-size:10px;text-decoration:none;padding:0;font-weight:${view === key ? '800' : '400'}">${icon(ic, 22, view === key ? 1.7 : 1.6)}<span>${label}</span></a>`).join('')}</nav>`;
}

function employeeHead({ employee, company, branch, now, sub }) {
  return `<div class="ck">
  <header class="ck-head">
    <a class="ck-back" href="/" aria-label="رجوع" style="text-decoration:none"><svg width="9" height="16" viewBox="0 0 9 16" fill="none"><path d="M1 1l6.5 7L1 15" stroke="#10221d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
    <div class="ck-head-text">
      <h1>${esc(sub)}</h1>
      <div class="ck-sub">${esc(now.date)}</div>
    </div>
    <a class="ck-head-av" href="/me" aria-label="حسابي" style="text-decoration:none">${initials(employee.name)}</a>
  </header>`;
}

/* ---------------- دخول الموظف ---------------- */
function loginPage({ company }) {
  return `${HEAD('كادر — دخول الموظف')}
<body>
<div class="kd">
  <div class="kd-body" style="padding-top:34px">
    <div style="text-align:center;margin-bottom:6px">
      <div class="kd-avatar" style="margin:0 auto 10px;width:54px;height:54px;border-radius:16px;font-size:20px">ك</div>
      <div class="kd-name">كادر</div>
      <div class="kd-muted" style="margin-top:4px">${esc(company.name)}</div>
    </div>
    <form class="kd-login-card" id="loginForm">
      <div class="field-lbl">رقم الموبايل</div>
      <input class="field-input" id="phone" name="phone" type="tel" autocomplete="username" inputmode="tel" placeholder="01xxxxxxxxx" required>
      <div class="field-lbl">كلمة السر</div>
      <input class="field-input" id="password" name="password" type="password" autocomplete="current-password" placeholder="••••••" required>
      <button class="ck-confirm sm" type="submit" id="go">دخول</button>
      <div class="kd-err" id="err"></div>
      <div class="kd-note">الدخول برقم الموبايل وكلمة السر اللي سلّمته لك الموارد البشرية. لو نسيت كلمة السر، كلّم الموارد البشرية.</div>
    </form>
    <div style="text-align:center;margin-top:16px">
      <a href="/settings" style="font-size:11px;color:#8b9a94">سيرفر الشركة</a>
    </div>
  </div>
</div>
<script>
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  const btn = document.getElementById('go');
  err.classList.remove('on');
  btn.disabled = true; btn.textContent = 'جاري الدخول…';
  try {
    const r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
      body: JSON.stringify({
        phone: document.getElementById('phone').value.trim(),
        password: document.getElementById('password').value
      })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error === 'too_many' ? 'محاولات كتير — استنى ١٠ دقايق وجرب تاني.' : 'رقم الموبايل أو كلمة السر غلط.');
    location.href = data.redirect || '/';
  } catch (ex) {
    err.textContent = ex.message; err.classList.add('on');
    btn.disabled = false; btn.textContent = 'دخول';
  }
});
</script>
</body></html>`;
}

/* ---------------- شاشة الحضور ---------------- */
function checkinBody({ employee, branch, now, shift, late, today, out }) {
  const stateLabel = late ? 'متأخر' : 'في الموعد';
  const already = today ? `
    <section class="ck-photo" style="margin-top:12px">
      <div class="kd-success">
        <div class="kd-check">✓</div>
        <div class="kd-success-t">حضورك مسجّل النهاردة</div>
        <div class="kd-success-s">${esc(today.time)} — السجل محفوظ على سيرفر الشركة</div>
      </div>
      <div class="ck-sheet-rows" style="margin-top:6px">
        <div><span>المكان</span><b>${today.inside ? 'داخل نطاق الفرع' : 'خارج نطاق الفرع'} · ${today.distance} م</b></div>
        <div><span>التأخير</span><b>${today.lateMin > 0 ? today.lateMin + ' دقيقة' : 'لا يوجد'}</b></div>
        <div><span>الصورة</span><b>${today.photo ? 'محفوظة على السيرفر' : 'غير متاحة'}</b></div>
      </div>
      <a class="kd-ghost" href="/records" style="display:grid;place-items:center;text-decoration:none">شوف سجلك</a>
    </section>` : '';
  const capture = ({ title, sub, hint, button }) => `
    <section class="ck-photo">
      <div class="ck-photo-head"><b>${title}</b><span>${sub}</span></div>
      <div class="ck-photo-hint">${hint}</div>
      <div class="ck-shot-wrap">
        <div class="ck-shot-area" id="shot" role="button" tabindex="0">
          <video class="ck-live" id="video" autoplay playsinline muted></video>
          <div class="ck-shot-ph" id="ph">${icon('cam', 46, 1.4)}</div>
          <div class="ck-face-guide" id="guide" style="display:none"></div>
          <span class="ck-shot-l" id="shotL">جاري تشغيل الكاميرا…</span>
          <span class="ck-shot-r">كاميرا أمامية</span>
        </div>
      </div>
      <div class="ck-live-note">الصورة بتتاخد من الكاميرا لحظة التسجيل وبتتحفظ كملف على سيرفر الشركة مع بصمة (SHA-256) — مش ممكن تتغيّر بعد كده من غير ما تبان.</div>
    </section>
    <button class="ck-confirm" id="confirm" disabled>${button}</button>
    <div class="ck-foot">${icon('shield', 15, 1.6)}<div>الوقت والمكان والصورة بيتسجلوا من سيرفر الشركة — ساعة الموبايل مش بتتحسب.</div></div>`;

  const form = capture({
    title: 'صورة التسجيل',
    sub: 'مطلوبة للتحقق من الحضور',
    hint: 'قرّب الموبايل على طول دراعك — خلّي وشك جوه الدايرة والمكان يبان حواليك في نفس الصورة.',
    button: 'تأكيد الحضور'
  });

  const outForm = capture({
    title: 'صورة الانصراف',
    sub: 'مطلوبة للتحقق من الانصراف',
    hint: 'نفس الطريقة: وشك جوه الدايرة والمكان يبان حواليك. الصورة بتتحفظ مع وقت الانصراف من ساعة السيرفر.',
    button: 'تأكيد الانصراف'
  });

  const checkedOut = today && out ? `
    <section class="ck-photo" style="margin-top:12px">
      <div class="kd-success">
        <div class="kd-check">✓</div>
        <div class="kd-success-t">يومك اتقفل</div>
        <div class="kd-success-s">حضور ${esc(today.time)} — انصراف ${esc(out.time)} — كله محفوظ على سيرفر الشركة</div>
      </div>
      <div class="ck-sheet-rows" style="margin-top:6px">
        <div><span>مدة الشغل</span><b>${Math.floor(out.workedMin / 60)} س ${out.workedMin % 60} د</b></div>
        <div><span>الإضافي بعد الوردية</span><b>${out.overtimeMin ? out.overtimeMin + ' دقيقة' : 'لا يوجد'}</b></div>
        <div><span>انصراف قبل نهاية الوردية</span><b>${out.earlyMin ? out.earlyMin + ' دقيقة' : 'لا يوجد'}</b></div>
        <div><span>مكان الانصراف</span><b>${out.inside ? 'داخل نطاق الفرع' : 'خارج نطاق الفرع'} · ${out.distance} م</b></div>
        <div><span>الصورة</span><b>${out.photo ? 'محفوظة على السيرفر' : 'غير متاحة'}</b></div>
      </div>
      <a class="kd-ghost" href="/records" style="display:grid;place-items:center;text-decoration:none">شوف سجلك</a>
    </section>` : '';

  return `${employeeHead({ employee, branch, now, sub: 'تسجيل الحضور' })}
    <section class="ck-map">
      <div class="ck-map-canvas">
        <div class="ck-leaflet" id="map" style="position:absolute;inset:0;z-index:1"></div>
        <div class="ck-pill none" id="pill">جاري تحديد موقعك…</div>
        <div class="ck-acc none" id="acc">الدقة: —</div>
      </div>
      <div class="ck-status">
        <div><span class="ck-status-k">الوقت الآن</span><b class="ck-status-v" id="clock">${esc(now.time)}</b></div>
        <div><span class="ck-status-k">الوردية</span><b class="ck-status-v">${esc(shift.label)}</b></div>
        <div><span class="ck-status-k">الحالة</span><b class="ck-status-v ${late ? 'warn' : 'ok'}" id="stateV">${stateLabel}</b></div>
      </div>
    </section>
    <div class="perm-note in-map" id="permNote" style="display:none">
      <b>إذن الموقع مقفول للموقع ده</b>
      <span>المتصفح رافض تحديد موقعك. اضغط على علامة القفل جنب عنوان الصفحة، فعّل «الموقع»، وبعدين اعمل تحديث للصفحة.</span>
      <button type="button" onclick="location.reload()">جرّب تاني</button>
    </div>
    ${!today ? form : ''}
    ${today && !out ? already + outForm : ''}
    ${checkedOut}
    ${employeeNav('checkin')}
  </div>`;
}

function checkinScript({ employee, branch, today, out, serverIso }) {
  if (today && out) return '';
  return `<script src="/vendor/leaflet/leaflet.js"></script>
<script>
window.KDR = ${JSON.stringify({
    mode: today ? 'out' : 'in',
    employee: { code: employee.code, name: employee.name, shift: employee.shift },
    branch: { name: branch.name, lat: branch.lat, lng: branch.lng, radius: branch.radius_m },
    serverIso
  })};
</script>
<script src="/static/js/checkin.js?v=${ASSET_VER}"></script>`;
}

function employeePage(opts) {
  const { view } = opts;
  let body;
  if (view === 'checkin') body = checkinBody(opts);
  else if (view === 'records') body = recordsBody(opts);
  else if (view === 'requests') body = requestsBody(opts);
  else if (view === 'payslip') body = payslipBody(opts);
  else body = meBody(opts);
  const extra = view === 'checkin' ? checkinScript(opts) : (view === 'requests' ? requestsScript() : '');
  return `${HEAD('كادر — ' + ({ checkin: 'الحضور', records: 'سجلي', requests: 'طلباتي', payslip: 'مرتبي', me: 'حسابي' }[view]))}
<body>
<div class="kd">${body}</div>
${extra}
</body></html>`;
}

/* ---------------- سجلي ---------------- */
function recordsBody({ employee, branch, now, records }) {
  const stateTag = s => ({
    present: '<span class="kd-tag green">في الموعد</span>',
    late: '<span class="kd-tag" style="background:#fcf1dc;color:#a16b15">متأخر</span>',
    outside: '<span class="kd-tag red">خارج النطاق</span>',
    absent: '<span class="kd-tag" style="background:#f0f3f2;color:#6c7f79">بدون تسجيل</span>'
  }[s] || '');
  const rows = records.length ? records.map(r => `
    <div class="kd-rec">
      <div class="kd-rec-top">
        <div class="kd-rec-who"><b>${esc(r.dateAr)}</b></div>
        ${stateTag(r.state)}
      </div>
      <div class="kd-rec-facts">
        <div class="kd-row"><span>الحضور</span><b class="num">${r.inTime || '—'}</b></div>
        <div class="kd-row"><span>الانصراف</span><b class="num">${r.outTime || '—'}</b></div>
        <div class="kd-row"><span>المسافة من الفرع</span><b class="num">${r.distance != null ? r.distance + ' م' : '—'}</b></div>
        <div class="kd-row"><span>المصدر</span><b>${r.source === 'app' ? 'تسجيل من التطبيق' : 'سجل مستورد'}</b></div>
      </div>
    </div>`).join('') : '<div class="kd-empty">مفيش سجلات لسه. أول تسجيل حضور هيظهر هنا.</div>';

  return `${employeeHead({ employee, branch, now, sub: 'سجلي' })}
    <div class="kd-body" style="padding-top:4px">
      <div class="kd-muted" style="margin-bottom:4px">${esc(employee.code)} · ${esc(employee.dept)} · ${esc(branch.name)}</div>
      ${rows}
    </div>
    ${employeeNav('records')}
  </div>`;
}


/* ---------------- طلباتي: وقت إضافي / عمل ميداني ---------------- */
function requestsBody({ employee, branch, now, requests, counts }) {
  const KIND = { overtime: 'وقت إضافي', field: 'عمل ميداني' };
  const tag = r => {
    if (r.status === 'approved') return '<span class="kd-tag green">مقبول</span>';
    if (r.status === 'rejected') return '<span class="kd-tag red">مرفوض</span>';
    return '<span class="kd-tag" style="background:#fcf1dc;color:#a16b15">قيد المراجعة</span>';
  };
  const rows = requests.length ? requests.map(r => `
    <div class="kd-rec">
      <div class="kd-rec-top">
        <div class="kd-rec-who"><b>${esc(KIND[r.kind] || r.kind)}</b><span class="kd-muted"> · ${esc(r.workDate)}</span></div>
        ${tag(r)}${r.late ? '<span class="kd-tag red" style="margin-inline-start:6px">متأخر</span>' : ''}
      </div>
      <div class="kd-rec-facts">
        ${r.kind === 'overtime' ? `<div class="kd-row"><span>المدة</span><b class="num">${r.minutes} دقيقة</b></div>` : ''}
        <div class="kd-row"><span>اتبعت</span><b class="num">${esc(r.createdAtAr || '—')}</b></div>
        ${r.note ? `<div class="kd-row"><span>الوصف</span><b>${esc(r.note)}</b></div>` : ''}
        ${r.decisionReason ? `<div class="kd-row"><span>سبب القرار</span><b>${esc(r.decisionReason)}</b></div>` : ''}
        ${r.decidedAtAr ? `<div class="kd-row"><span>اتقرر</span><b class="num">${esc(r.decidedAtAr)}</b></div>` : ''}
      </div>
    </div>`).join('') : '<div class="kd-empty">مفيش طلبات لسه.</div>';

  return `${employeeHead({ employee, branch, now, sub: 'طلباتي' })}
    <div class="kd-body" style="padding-top:4px">
      <div class="kd-muted" style="margin-bottom:8px">قيد المراجعة: ${counts.pending || 0} · مقبول: ${counts.approved || 0} · مرفوض: ${counts.rejected || 0}${counts.late ? ' · متأخر: ' + counts.late : ''}</div>
      <div class="kd-panel">
        <div class="field-lbl">نوع الطلب</div>
        <select class="field-input" id="rkind">
          <option value="overtime">وقت إضافي</option>
          <option value="field">عمل ميداني</option>
        </select>
        <div id="rminWrap">
          <div class="field-lbl">عدد الدقائق</div>
          <input class="field-input" id="rmin" type="number" min="15" max="600" step="5" value="60" inputmode="numeric">
        </div>
        <div class="field-lbl">التاريخ</div>
        <input class="field-input" id="rdate" type="date" value="${esc(now.workDate || '')}">
        <div class="field-lbl">الوصف</div>
        <input class="field-input" id="rnote" placeholder="مثال: تغطية إقفال المخزون">
        <button class="ck-confirm sm" type="button" id="rsubmit">إرسال الطلب</button>
        <div class="kd-err" id="rerr"></div>
      </div>
      ${rows}
    </div>
    ${employeeNav('requests')}
  </div>`;
}

function requestsScript() {
  return `<script>
(function(){
  var kind = document.getElementById('rkind');
  var wrap = document.getElementById('rminWrap');
  function sync(){ wrap.style.display = kind.value === 'overtime' ? '' : 'none'; }
  kind.addEventListener('change', sync); sync();
  document.getElementById('rsubmit').addEventListener('click', async function(){
    var btn = this, err = document.getElementById('rerr');
    err.classList.remove('on'); btn.disabled = true; btn.textContent = 'جاري الإرسال…';
    try {
      var body = { kind: kind.value, workDate: document.getElementById('rdate').value, note: document.getElementById('rnote').value };
      if (kind.value === 'overtime') body.minutes = Number(document.getElementById('rmin').value);
      var r = await fetch('/api/requests', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kdr-request': '1' }, body: JSON.stringify(body) });
      var d = await r.json();
      if (!r.ok) throw new Error(d.message || 'مش قادر أرسل الطلب');
      location.reload();
    } catch (e) {
      err.textContent = e.message; err.classList.add('on');
      btn.disabled = false; btn.textContent = 'إرسال الطلب';
    }
  });
})();
</script>`;
}

/* ---------------- مرتبي ---------------- */
function payslipBody({ employee, branch, now, line, runInfo }) {
  const money = n => Number(n || 0).toLocaleString('en-US');
  const content = !line ? `
    <div class="kd-empty">مفيش مسير مرتبات متحسب لسه. أول ما الموارد البشرية تشغّل المسير، كشفك هيظهر هنا بالأرقام اللي عندهم بالظبط.</div>` : `
    <div class="kd-ot-pay" style="margin-top:12px">
      <div class="kd-ot-pay-row"><span>الصافي المستحق</span><b>${money(line.net)} ج.م</b></div>
      <div class="kd-ot-pay-note">مسير ${esc(runInfo.label)} — محسوب على سيرفر الشركة من سجلات الحضور.</div>
    </div>
    <div class="kd-panel">
      <div class="kd-sec-h sm">المستحقات</div>
      <div class="kd-row"><span>المرتب الأساسي</span><b class="num">${money(line.basic)}</b></div>
      <div class="kd-row"><span>البدلات</span><b class="num">${money(line.allowances)}</b></div>
      <div class="kd-row"><span>الإضافي (${Math.round(line.overtime_minutes / 60 * 10) / 10} ساعة)</span><b class="num kd-green" dir="ltr">${line.overtime_amount ? '+' + money(line.overtime_amount) : '—'}</b></div>
      <div class="kd-row"><span>إجمالي المستحق</span><b class="num">${money(line.gross)}</b></div>
      <div class="kd-sec-h sm" style="margin-top:12px">الخصومات</div>
      <div class="kd-row"><span>غياب (${line.absence_days} يوم)</span><b class="num kd-red" dir="ltr">${line.absence_deduction ? '−' + money(line.absence_deduction) : '—'}</b></div>
      <div class="kd-row"><span>تأخير (${line.late_minutes} دقيقة)</span><b class="num kd-red" dir="ltr">${line.late_deduction ? '−' + money(line.late_deduction) : '—'}</b></div>
      <div class="kd-tot"><span>الصافي</span><b>${money(line.net)} ج.م</b></div>
    </div>
    <div class="kd-panel">
      <div class="kd-sec-h sm">نسخة القواعد</div>
      <div class="kd-row"><span>القواعد</span><b class="sm">${esc(runInfo.stamp)}</b></div>
      <div class="kd-row"><span>أيام العمل في الشهر</span><b class="num">${runInfo.workdays}</b></div>
      <div class="kd-row"><span>حُسب في</span><b class="sm">${esc(runInfo.computedAt)}</b></div>
      <div class="kd-note">نفس الأرقام دي هي اللي ظاهرة للموارد البشرية — مصدر واحد، مفيش رقم بيتحسب في الصفحة.</div>
    </div>`;

  return `${employeeHead({ employee, branch, now, sub: 'مرتبي' })}
    <div class="kd-body" style="padding-top:4px">${content}</div>
    ${employeeNav('payslip')}
  </div>`;
}

/* ---------------- حسابي ---------------- */
function meBody({ employee, branch, now, shift }) {
  const digits = T.ar;
  return `${employeeHead({ employee, branch, now, sub: 'حسابي' })}
    <div class="kd-body" style="padding-top:4px">
      <div class="kd-panel">
        <div class="me-top">
          <div class="me-av">${initials(employee.name)}</div>
          <div><b>${esc(employee.name)}</b><span>${esc(employee.title)} · ${esc(employee.dept)}</span></div>
        </div>
      </div>
      <div class="kd-panel">
        <div class="kd-row"><span>رقم الموظف</span><b class="num">${esc(employee.code)}</b></div>
        <div class="kd-row"><span>الفرع</span><b>${esc(branch.name)}</b></div>
        <div class="kd-row"><span>الوردية</span><b>${esc(shift.label)}</b></div>
        <div class="kd-row"><span>تاريخ التعيين</span><b class="num">${esc(employee.hire_date)}</b></div>
        <div class="kd-row"><span>نوع التعاقد</span><b>${esc(employee.contract)}</b></div>
        <div class="kd-row"><span>نطاق الفرع</span><b class="num">${digits(branch.radius_m)} م</b></div>
      </div>
      <div class="kd-note" style="margin:12px 2px 0">تغيير الرقم السري أو بياناتك بيتم عن طريق الموارد البشرية.</div>
      <button class="kd-ghost" id="logout" style="margin-top:14px">خروج</button>
    </div>
    ${employeeNav('me')}
  </div>
  <script>
  document.getElementById('logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST', headers: { 'x-kdr-request': '1' } });
    location.href = '/login';
  });
  </script>`;
}

/* ---------------- إعداد سيرفر الشركة (تطبيق الموظف) ---------------- */
function settingsPage({ companyUrl, error, notice }) {
  return `${HEAD('كادر — سيرفر الشركة')}
<body>
<div class="kd">
  <div class="kd-body" style="padding-top:34px">
    <div style="text-align:center;margin-bottom:6px">
      <div class="kd-avatar" style="margin:0 auto 10px;width:54px;height:54px;border-radius:16px;font-size:20px">ك</div>
      <div class="kd-name">سيرفر الشركة</div>
      <div class="kd-muted" style="margin-top:4px">عنوان السيرفر اللي الموارد البشرية سلّمته لك</div>
    </div>
    <form class="kd-login-card" id="settingsForm">
      <div class="field-lbl">عنوان سيرفر الشركة</div>
      <input class="field-input" id="companyUrl" name="companyUrl" dir="ltr" inputmode="url" placeholder="http://192.168.1.10:4000" value="${esc(companyUrl || '')}" required>
      <button class="ck-confirm sm" type="submit" id="go">حفظ الاتصال</button>
      <div class="kd-err${error ? ' on' : ''}" id="err">${esc(error || '')}</div>
      <div class="kd-note">${notice ? esc(notice) : 'المثال ده عنوان سيرفر الشركة على شبكة المكتب. لو الموارد البشرية بعتت لك عنوان تاني، استخدمه هو.'}</div>
    </form>
    <div style="text-align:center;margin-top:16px">
      <a href="/" style="font-size:11px;color:#8b9a94">رجوع</a>
    </div>
  </div>
</div>
<script>
document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err');
  const btn = document.getElementById('go');
  err.classList.remove('on');
  btn.disabled = true; btn.textContent = 'بنجرّب الاتصال…';
  try {
    const r = await fetch('/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
      body: JSON.stringify({ companyUrl: document.getElementById('companyUrl').value.trim() })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.message || 'الاتصال بسيرفر الشركة فشل');
    location.href = '/';
  } catch (ex) {
    err.textContent = ex.message; err.classList.add('on');
    btn.disabled = false; btn.textContent = 'حفظ الاتصال';
  }
});
</script>
</body></html>`;
}

module.exports = { employeePage, loginPage, settingsPage };
