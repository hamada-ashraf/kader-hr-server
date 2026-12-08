'use strict';
/* قوالب شاشة الموارد البشرية — نفس التصميم المعتمد، بدون تغيير في الشكل */

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const initials = name => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('');

/* ---------------- دخول الموارد البشرية ---------------- */
function adminLoginPage({ company , assetVersion}) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>كادر — دخول الموارد البشرية</title>
<link rel="stylesheet" href="/static/css/admin.css?v=${assetVersion || '1'}">
</head>
<body>
<div style="min-height:100vh;display:grid;place-items:center;background:#f3f6f4;padding:20px">
  <div style="width:100%;max-width:380px">
    <div style="text-align:center;margin-bottom:18px">
      <div style="width:54px;height:54px;border-radius:16px;background:#0e5c4a;color:#fff;display:grid;place-items:center;font-size:22px;font-weight:800;margin:0 auto 12px">ك</div>
      <div style="font-size:19px;font-weight:800;color:#10221d">كادر — الموارد البشرية</div>
      <div class="hint" style="margin-top:4px">${esc(company.name)}</div>
    </div>
    <form class="card" id="f">
      <div class="card-b">
        <div class="fld"><label>رقم الموبايل</label><input class="inp" id="phone" type="tel" inputmode="tel" autocomplete="username" placeholder="01xxxxxxxxx" required></div>
        <div class="fld"><label>كلمة السر</label><input class="inp" id="password" type="password" autocomplete="current-password" required></div>
        <button class="btn btn-primary" style="width:100%;justify-content:center;margin-top:6px" type="submit" id="go">دخول</button>
        <div class="note" id="err" style="display:none;margin-top:12px;background:#FBEAE7;border-color:#F3D3CC;color:#8E2F20"></div>
      </div>
    </form>
  </div>
</div>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('err'), btn = document.getElementById('go');
  err.style.display = 'none'; btn.disabled = true; btn.textContent = 'جاري الدخول…';
  try {
    const r = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
      body: JSON.stringify({ phone: document.getElementById('phone').value.trim(), password: document.getElementById('password').value })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error === 'too_many' ? 'محاولات كتير — استنى ١٠ دقايق.' : 'رقم الموبايل أو كلمة السر غلط.');
    location.href = data.redirect || '/admin';
  } catch (ex) {
    err.textContent = ex.message; err.style.display = 'block';
    btn.disabled = false; btn.textContent = 'دخول';
  }
});
</script>
</body></html>`;
}

/* ---------------- هيكل شاشة الموارد البشرية ---------------- */
function adminPage({ company, hr, serverNow, assetVersion }) {
  const navItem = (key, label, ic, badge) => `<div class="nav-item" data-view="${key}" onclick="go('${key}')">
      <svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ic}</svg>
      <span class="lbl">${label}</span>${badge ? `<span class="badge" id="badge-${key}">${badge}</span>` : ''}
    </div>`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>كادر — الموارد البشرية</title>
<link rel="stylesheet" href="/static/css/admin.css?v=${assetVersion || '1'}">
</head>
<body>
<div class="app">
  <aside class="sidebar" id="sidebar">
    <div class="brand">
      <div class="brand-logo">ك</div>
      <div class="brand-txt"><b>كادر</b><span>نظام إدارة الموارد البشرية</span></div>
    </div>
    <div class="company-switch">
      <div class="ic">🏢</div>
      <div class="t"><b>${esc(company.name)}</b><span>${esc(company.hq)}</span></div>
    </div>
    <nav class="nav" id="nav">
      <div class="nav-group">التحكم</div>
      ${navItem('dashboard', 'لوحة التحكم', '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>')}
      <div class="nav-group">الوقت</div>
      ${navItem('attendance', 'الحضور والانصراف', '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/>', '0')}
      ${navItem('requests', 'الطلبات', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" stroke-linejoin="round"/><path d="M9 8h6M9 12h6"/>', '0')}
      <div class="nav-group">الناس</div>
      ${navItem('employees', 'الموظفون', '<path d="M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2"/><circle cx="9.5" cy="8" r="3.4"/><path d="M17 11.5a3 3 0 100-6"/><path d="M21 20v-1.6a3.4 3.4 0 00-2.6-3.3"/>', '')}
      <div class="nav-group">المال</div>
      ${navItem('payroll', 'المرتبات', '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="17" cy="14.5" r="1.2"/>')}
      <div class="nav-group">النظام</div>
      ${navItem('settings', 'الإعدادات', '<circle cx="12" cy="12" r="3.2"/><path d="M19.6 14.6a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 110-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V3a2 2 0 114 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 110 4h-.1a1.6 1.6 0 00-1.3 1z"/>', '')}
    </nav>
    <div class="side-foot">
      <div class="side-user">
        <div class="av">${initials(hr.name)}</div>
        <div class="t"><b>${esc(hr.name)}</b><span>${esc(hr.title || 'الموارد البشرية')}</span></div>
      </div>
      <div class="side-meta"><span>نسخة الشركة</span><span>على سيرفر الشركة</span></div>
    </div>
  </aside>
  <div class="main">
    <header class="topbar">
      <button class="icon-btn hamburger" onclick="toggleSidebar()" aria-label="القائمة">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
      </button>
      <div class="page-head">
        <h1 id="pgTitle">لوحة التحكم</h1>
        <p id="pgSub">الرئيسية — نظرة عامة على اليوم</p>
      </div>
      <div class="top-tools">
        <div class="chip-company">🏢 ${esc(company.name.split(' ').slice(0, 2).join(' '))}</div>
        <div class="avatar-sm">${initials(hr.name)}</div>
        <button class="icon-btn" onclick="logout()" title="خروج" aria-label="خروج">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M15 4h4v16h-4"/><path d="M11 8l-4 4 4 4"/><path d="M7 12h9"/></svg>
        </button>
      </div>
    </header>
    <main class="content">
      <section class="view active" id="view"><div class="hint" style="padding:40px;text-align:center">جاري التحميل…</div></section>
    </main>
  </div>
</div>
<div class="scrim" id="scrim" onclick="closeDrawer()"></div>
<aside class="drawer" id="drawer">
  <div class="drawer-h"><h3 id="drawerTitle">تفاصيل</h3><button class="icon-btn" onclick="closeDrawer()" aria-label="إغلاق">✕</button></div>
  <div class="drawer-b" id="drawerBody"></div>
</aside>
<div class="toast" id="toast"></div>
<script>window.KDR_ADMIN = ${JSON.stringify({ serverNow, hr: { name: hr.name, phone: hr.phone, title: hr.title } })};</script>
<script src="/static/js/admin.js?v=${assetVersion || '1'}"></script>
</body></html>`;
}


module.exports = { adminLoginPage, adminPage, esc, initials };
