/* شاشة الموارد البشرية — كل رقم هنا جاي من قاعدة البيانات على السيرفر */
(() => {
  const $ = id => document.getElementById(id);
  const money = n => Number(n || 0).toLocaleString('en-US');
  const state = {
    view: 'dashboard',
    reqFilter: 'all',
    attDate: null, attFilter: 'all', attBranch: 'all', attDept: 'all', attQuery: '',
    payPeriod: null, payFilter: 'all',
    data: {}
  };

  const ICONS = {
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/>',
    alert: '<path d="M12 3.2l9 16.3H3z" stroke-linejoin="round"/><path d="M12 9.5v4.2M12 17h.01"/>',
    pin: '<path d="M12 21s7-5.4 7-11a7 7 0 10-14 0c0 5.6 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="17" cy="14.5" r="1.2"/>',
    cam: '<path d="M3 8.5h3.2l1.3-2h8.9l1.3 2H21v10.5H3z" stroke-linejoin="round"/><circle cx="12" cy="13.4" r="3.5"/>',
    shield: '<path d="M12 2.6l7.2 3v5.9c0 4.4-3 8.1-7.2 9.6-4.2-1.5-7.2-5.2-7.2-9.6V5.6z"/>',
    doc: '<path d="M6 3h8l4 4v14H6z" stroke-linejoin="round"/><path d="M14 3v4h4"/>'
  };
  const icon = (n, s = 15) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;
  const initials = n => String(n || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('');
  const avClass = n => {
    let h = 0; for (const ch of String(n)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 'av-' + ['a', 'b', 'c', 'd', 'e', 'f'][h % 6];
  };
  const STATUS = {
    present: { l: 'في الموعد', c: 'c-ok' },
    late: { l: 'متأخر', c: 'c-amber' },
    absent: { l: 'غائب بدون إذن', c: 'c-red' },
    outside: { l: 'خارج النطاق', c: 'c-red' }
  };

  async function api(url, opts) {
    const r = await fetch(url, Object.assign({ headers: { 'x-kdr-request': '1' } }, opts || {}));
    if (r.status === 401) { location.href = '/admin/login'; throw new Error('unauthorized'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'request_failed');
    return data;
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(window.__tt); window.__tt = setTimeout(() => t.classList.remove('on'), 2800);
  }
  function openDrawer(title, html) {
    $('drawerTitle').textContent = title;
    $('drawerBody').innerHTML = html;
    $('drawer').classList.add('on');
    $('scrim').classList.add('on');
  }
  function closeDrawer() {
    $('drawer').classList.remove('on');
    $('scrim').classList.remove('on');
  }
  function toggleSidebar() {
    const s = $('sidebar');
    s.classList.toggle('on');
    $('scrim').classList.toggle('on', s.classList.contains('on'));
  }
  async function logout() {
    await fetch('/api/logout', { method: 'POST', headers: { 'x-kdr-request': '1' } });
    location.href = '/admin/login';
  }
  window.closeDrawer = closeDrawer;
  window.toggleSidebar = toggleSidebar;
  window.logout = logout;
  window.toast = toast;

  const TITLES = {
    dashboard: ['لوحة التحكم', 'الرئيسية — نظرة عامة على اليوم'],
    attendance: ['الحضور والانصراف', 'سجل الحضور المسجّل على السيرفر'],
    payroll: ['المرتبات', 'مسير محسوب من سجلات الحضور'],
    requests: ['الطلبات', 'وقت إضافي وعمل ميداني — بانتظار قرار'],
    employees: ['الموظفون', 'إضافة موظف بكلمة سر خاصة به'],
    settings: ['الإعدادات', 'الفروع ونطاق التسجيل وقواعد المرتبات']
  };

  async function go(view, patch) {
    if (patch) Object.assign(state, patch);
    state.view = view;
    try { history.replaceState(null, '', '#' + view); } catch (e) { }
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
    const [t, s] = TITLES[view];
    $('pgTitle').textContent = t; $('pgSub').textContent = s;
    $('view').innerHTML = '<div class="hint" style="padding:40px;text-align:center">جاري التحميل…</div>';
    try {
      if (view === 'dashboard') await renderDashboard();
      else if (view === 'attendance') await renderAttendance();
      else if (view === 'requests') await renderRequests();
      else if (view === 'employees') await renderEmployees();
      else if (view === 'settings') await renderSettings();
      else await renderPayroll();
    } catch (e) {
      $('view').innerHTML = `<div class="note" style="background:#FBEAE7;border-color:#F3D3CC;color:#8E2F20">تعذّر تحميل البيانات: ${e.message}</div>`;
    }
  }
  window.go = go;

  /* ================= لوحة التحكم ================= */
  async function renderDashboard() {
    const d = await api('/api/admin/dashboard');
    state.data.dashboard = d;
    const c = d.counts;
    const pct = n => c.total ? Math.round(n / c.total * 100) : 0;
    const maxWeek = Math.max(1, ...d.week.map(w => w.present));
    const p = d.payroll;

    $('badge-attendance').textContent = String(c.total - c.present);

    $('view').innerHTML = `
      <div class="row-flex wrap" style="margin-bottom:14px">
        <div style="flex:1;min-width:220px">
          <h2 style="margin:0;font-size:20px;font-weight:800">أهلاً، ${window.KDR_ADMIN.hr.name.split(' ').slice(0, 2).join(' ')} 👋</h2>
          <p style="margin:2px 0 0;font-size:12px;color:var(--muted)">${d.today.dateAr} — ${d.employeesTotal} موظف على النظام · ${d.branches} فروع · ${d.depts} أقسام</p>
        </div>
        <span class="chip c-ok"><span class="d"></span>مباشر — يتحدّث مع تسجيل الموظفين</span>
      </div>

      <div class="grid g4" style="margin-bottom:14px">
        <div class="kpi clickable" onclick="go('attendance',{attFilter:'present'})">
          <div class="top"><div class="ic" style="background:var(--ok-bg);color:var(--ok-tx)">${icon('check')}</div><div class="lbl">حاضرون في الموعد</div></div>
          <div class="val num">${c.present} <small>من ${c.total}</small></div>
          <div class="foot">${pct(c.present)}% من إجمالي الموظفين</div><span class="go">عرض السجل ←</span>
        </div>
        <div class="kpi clickable" onclick="go('attendance',{attFilter:'late'})">
          <div class="top"><div class="ic" style="background:var(--amber-bg);color:var(--amber-tx)">${icon('clock')}</div><div class="lbl">متأخرون</div></div>
          <div class="val num">${c.late} <small>موظف</small></div>
          <div class="foot">تجاوزوا سماحية ${d.rule.graceMinutes} دقيقة</div><span class="go">عرض السجل ←</span>
        </div>
        <div class="kpi clickable" onclick="go('attendance',{attFilter:'absent'})">
          <div class="top"><div class="ic" style="background:var(--red-bg);color:var(--red-tx)">${icon('alert')}</div><div class="lbl">لم يسجّلوا اليوم</div></div>
          <div class="val num">${c.absent} <small>موظف</small></div>
          <div class="foot">مفيش سجل حضور لليوم</div><span class="go">عرض السجل ←</span>
        </div>
        <div class="kpi clickable ${c.outside ? 'alert' : ''}" onclick="go('attendance',{attFilter:'outside'})">
          <div class="top"><div class="ic" style="background:#FBEAE7;color:var(--red-tx)">${icon('pin')}</div><div class="lbl">سجّلوا خارج النطاق</div></div>
          <div class="val num" style="color:var(--red-tx)">${c.outside} <small>سجل</small></div>
          <div class="foot">${c.outside ? 'يحتاج مراجعة' : 'لا يوجد'}</div><span class="go">مراجعة ←</span>
        </div>
      </div>

      <div class="grid g2" style="margin-bottom:14px">
        <div class="card">
          <div class="card-h"><h3>الحضور خلال آخر ٧ أيام عمل</h3><div class="spacer"></div>
            <div class="legend"><span><i style="background:var(--green-700)"></i>حاضر</span><span><i style="background:var(--gold)"></i>متأخر</span></div>
          </div>
          <div class="card-b">
            <div style="display:flex;align-items:flex-end;gap:10px;height:150px">
              ${d.week.map(w => `
                <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end">
                  <div style="font-size:10px;font-weight:700;color:var(--muted)" class="num">${w.present}</div>
                  <div style="width:100%;max-width:26px;background:var(--green-700);border-radius:6px 6px 3px 3px;height:${Math.round(w.present / maxWeek * 100)}%;min-height:8px;position:relative">
                    ${w.late ? '<span style="position:absolute;top:-6px;left:50%;transform:translateX(-50%);width:6px;height:6px;border-radius:50%;background:var(--gold)"></span>' : ''}
                  </div>
                  <div style="font-size:9.5px;color:var(--muted-2);white-space:nowrap">${w.dayName}</div>
                </div>`).join('')}
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-h"><h3>حالة اليوم</h3><div class="spacer"></div><span class="chip c-ok"><span class="d"></span>مباشر</span></div>
          <div class="card-b">
            <div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap">
              <div style="width:132px;height:132px;border-radius:50%;flex:0 0 132px;
                background:conic-gradient(var(--green-700) 0 ${pct(c.present)}%, var(--gold) ${pct(c.present)}% ${pct(c.present) + pct(c.late)}%, var(--red-tx) ${pct(c.present) + pct(c.late)}% ${pct(c.present) + pct(c.late) + pct(c.absent)}%, #B9C6C0 ${pct(c.present) + pct(c.late) + pct(c.absent)}% 100%);
                display:grid;place-items:center;position:relative">
                <div style="width:96px;height:96px;border-radius:50%;background:#fff;display:grid;place-items:center;text-align:center">
                  <div><div style="font-size:21px;font-weight:800" class="num">${c.total}</div><div style="font-size:9.5px;color:var(--muted)">موظف</div></div>
                </div>
              </div>
              <div style="flex:1;min-width:150px;display:flex;flex-direction:column;gap:7px">
                <div class="row-flex" style="justify-content:space-between;font-size:12px"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--green-700);margin-inline-end:6px"></i>حاضر</span><b class="num">${c.present}</b></div>
                <div class="row-flex" style="justify-content:space-between;font-size:12px"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--gold);margin-inline-end:6px"></i>متأخر</span><b class="num">${c.late}</b></div>
                <div class="row-flex" style="justify-content:space-between;font-size:12px"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--red-tx);margin-inline-end:6px"></i>لم يسجّل</span><b class="num">${c.absent}</b></div>
                <div class="row-flex" style="justify-content:space-between;font-size:12px"><span><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#B9C6C0;margin-inline-end:6px"></i>خارج النطاق</span><b class="num">${c.outside}</b></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="grid g2">
        <div class="card">
          <div class="card-h"><h3>أحدث تسجيلات الحضور</h3><div class="spacer"></div>
            <button class="btn btn-ghost btn-sm" onclick="go('attendance')">كل السجل</button></div>
          <div class="card-b" style="display:flex;flex-direction:column;gap:2px">
            ${d.recent.length ? d.recent.map(r => `
              <div class="row-flex" style="padding:7px 0;border-bottom:1px solid var(--line-soft);cursor:pointer" onclick="openRecord(${r.id})">
                <div class="av ${avClass(r.name)}">${initials(r.name)}</div>
                <div style="flex:1;min-width:0">
                  <div style="font-size:12.5px;font-weight:700">${r.name}</div>
                  <div style="font-size:10.5px;color:var(--muted)">${r.time} · ${r.branch} · ${r.distance} م</div>
                </div>
                <span class="chip ${STATUS[r.state].c}"><span class="d"></span>${STATUS[r.state].l}</span>
              </div>`).join('') : '<div class="hint" style="padding:18px;text-align:center">مفيش تسجيلات النهاردة لسه</div>'}
          </div>
        </div>
        <div class="card">
          <div class="card-h"><h3>آخر مسير مرتبات${p ? ' — ' + p.label : ''}</h3><div class="spacer"></div>
            ${p ? `<span class="chip c-gold">${p.stamp}</span>` : ''}</div>
          <div class="card-b">
            ${p ? `
              <div class="grid g2" style="gap:10px;margin-bottom:10px">
                <div><div class="hint">إجمالي المستحقات</div><div class="money num" style="font-size:17px">${money(p.totals.gross)} <span class="cur">ج.م</span></div></div>
                <div><div class="hint">الصافي المستحق</div><div class="money num" style="font-size:17px;color:var(--green-700)">${money(p.totals.net)} <span class="cur">ج.م</span></div></div>
                <div><div class="hint">إجمالي الخصومات</div><div class="money num">${money(p.totals.absenceDeduction + p.totals.lateDeduction)} <span class="cur">ج.م</span></div></div>
                <div><div class="hint">عناصر تحتاج مراجعة</div><div class="money num" style="color:var(--amber-tx)">${p.totals.review} <span class="cur">موظف</span></div></div>
              </div>
              <div class="divider"></div>
              <div style="display:flex;flex-direction:column;gap:6px">
                ${p.review.map(r => `<div class="row-flex" style="justify-content:space-between;font-size:11.5px">
                  <span>${r.name} — ${r.flags.join(' · ')}</span><b class="num">${money(r.net)} ج.م</b></div>`).join('') || '<div class="hint">مفيش عناصر تحتاج مراجعة</div>'}
              </div>
              <button class="btn btn-primary" style="width:100%;justify-content:center;margin-top:12px" onclick="go('payroll',{payPeriod:'${p.period}'})">فتح مسير المرتبات</button>`
              : `<div class="hint" style="padding:14px 0">لسه مفيش مسير متحسب. افتح شاشة المرتبات وشغّله.</div>
                 <button class="btn btn-primary" style="width:100%;justify-content:center" onclick="go('payroll')">فتح شاشة المرتبات</button>`}
          </div>
        </div>
      </div>`;
  }

  /* ================= الحضور ================= */
  async function renderAttendance() {
    const q = new URLSearchParams();
    if (state.attDate) q.set('date', state.attDate);
    const d = await api('/api/admin/attendance?' + q.toString());
    state.attDate = d.date;
    const depts = [...new Set(d.rows.map(r => r.dept))].sort();
    const brs = [...new Set(d.rows.map(r => r.branch))].sort();

    let rows = d.rows;
    if (state.attBranch !== 'all') rows = rows.filter(r => r.branch === state.attBranch);
    if (state.attDept !== 'all') rows = rows.filter(r => r.dept === state.attDept);
    if (state.attQuery) rows = rows.filter(r => r.name.includes(state.attQuery) || r.code.includes(state.attQuery));
    if (state.attFilter !== 'all') rows = rows.filter(r => r.state === state.attFilter);

    const c = d.counts;
    const pct = n => Math.round(n / (c.all || 1) * 100);

    $('view').innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-b" style="padding-top:14px">
          <div class="filters">
            <div class="select">${icon('clock')}<input type="date" value="${d.date}" max="${d.date}" style="border:0;outline:0;font-weight:700;font-size:12px" onchange="setAttDate(this.value)"></div>
            <div class="select"><select onchange="setBranch(this.value)">
              <option value="all">كل الفروع</option>
              ${brs.map(b => `<option value="${b}"${state.attBranch === b ? ' selected' : ''}>${b}</option>`).join('')}
            </select></div>
            <div class="select"><select onchange="setDept(this.value)">
              <option value="all">كل الأقسام</option>
              ${depts.map(x => `<option value="${x}"${state.attDept === x ? ' selected' : ''}>${x}</option>`).join('')}
            </select></div>
            <div class="search" style="width:200px">${icon('pin', 14)}<input placeholder="بحث بالاسم أو الكود" value="${state.attQuery}" oninput="setQuery(this.value)"></div>
            <div style="flex:1"></div>
            <span class="chip ${d.isToday ? 'c-ok' : 'c-gray'}"><span class="d"></span>${d.isToday ? 'النهاردة' : d.dateAr}</span>
          </div>
          <div class="seg" style="margin-top:12px;flex-wrap:wrap">
            ${[['all', 'الكل'], ['present', 'في الموعد'], ['late', 'متأخر'], ['absent', 'لم يسجّل'], ['outside', 'خارج النطاق']].map(([k, l]) =>
              `<button class="${state.attFilter === k ? 'on' : ''}" onclick="setFilter('${k}')">${l}<span class="n num">${k === 'all' ? c.all : (c[k] || 0)}</span></button>`).join('')}
          </div>
          <div class="grid g4" style="margin-top:14px;gap:10px">
            ${[['حاضر في الموعد', c.present, 'var(--green-700)'], ['متأخر', c.late, 'var(--gold)'], ['لم يسجّل', c.absent, 'var(--red-tx)'], ['خارج النطاق', c.outside, 'var(--red-tx)']].map(([l, v, color]) => `
              <div style="background:#FBFCFB;border:1px solid var(--line);border-radius:12px;padding:9px 11px">
                <div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:11px;color:var(--muted);font-weight:600">${l}</span><b class="num" style="font-size:15px">${v}</b></div>
                <div class="bar" style="margin-top:6px"><i style="width:${pct(v)}%;background:${color}"></i></div>
              </div>`).join('')}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>سجل ${d.dateAr}</h3><div class="sub">${rows.length} سجل</div><div class="spacer"></div>
          <span class="hint">الصفوف اللي ليها صورة: دليل حقيقي من كاميرا الموظف</span></div>
        <div class="card-b" style="padding-top:0">
          <div class="table-wrap"><table class="resp">
            <thead><tr><th>الموظف</th><th>الحضور</th><th>الانصراف</th><th>المصدر</th><th>الفرع</th><th>المسافة</th><th>الصورة</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
            ${rows.map(r => `
              <tr class="row" ${r.id ? `onclick="openRecord(${r.id})"` : ''}>
                <td data-label=""><div class="emp"><div class="av ${avClass(r.name)}">${initials(r.name)}</div>
                  <div class="t"><b>${r.name}</b><span>${r.code} · ${r.dept}</span></div></div></td>
                <td data-label="الحضور">${r.inTime ? `<span class="tnum">${r.inTime}</span>` : '<span class="hint">—</span>'}
                  ${r.lateMin > 0 ? `<span class="chip c-amber" style="margin-inline-start:5px" dir="ltr">+${r.lateMin} د</span>` : ''}</td>
                <td data-label="الانصراف">${r.outTime ? `<span class="tnum">${r.outTime}</span>` : '<span class="hint">—</span>'}</td>
                <td data-label="المصدر">${r.source === 'app' ? '<span class="chip c-ok">تطبيق الموظف</span>' : r.source === 'seed' ? '<span class="chip c-gray">سجل مستورد</span>' : '<span class="hint">—</span>'}</td>
                <td data-label="الفرع"><span style="font-size:11.5px">${r.branch.replace('المقر الرئيسي — ', '')}</span></td>
                <td data-label="المسافة">${r.distance != null ? `<span class="chip ${r.inside ? 'c-ok' : 'c-red'}"><span class="d"></span>${r.distance} م</span>` : '<span class="hint">—</span>'}</td>
                <td data-label="الصورة">${r.hasPhoto ? `<a href="/media/attendance/${r.id}" target="_blank"><img src="/media/attendance/${r.id}" alt="" style="width:38px;height:38px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"></a>` : '<span class="hint">—</span>'}</td>
                <td data-label="الحالة"><span class="chip ${STATUS[r.state].c}"><span class="d"></span>${r.state === 'absent' && d.isToday ? 'لم يسجّل بعد' : STATUS[r.state].l}</span></td>
                <td data-label="" style="text-align:left"><span class="hint" style="font-size:10px">${r.id ? 'عرض ←' : ''}</span></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
          ${rows.length === 0 ? '<div style="text-align:center;padding:28px;color:var(--muted)">لا توجد سجلات مطابقة للفلتر</div>' : ''}
        </div>
      </div>`;
  }

  window.setAttDate = v => go('attendance', { attDate: v, attFilter: 'all' });
  window.setFilter = v => { state.attFilter = v; renderAttendance(); };
  window.setBranch = v => { state.attBranch = v; renderAttendance(); };
  window.setDept = v => { state.attDept = v; renderAttendance(); };
  window.setQuery = v => { state.attQuery = v; renderAttendance(); };

  /* ---------- درج إثبات الحضور ---------- */
  window.openRecord = async (id) => {
    try {
      const d = await api('/api/admin/attendance/' + id);
      const r = d.record, e = d.employee, b = d.branch;
      const st = r.inside ? (r.lateMin > 0 ? 'late' : 'present') : 'outside';
      openDrawer('إثبات الحضور — ' + e.name, `
        <div class="card" style="margin-bottom:12px"><div class="card-b" style="padding-top:14px">
          <div class="row-flex">
            <div class="av ${avClass(e.name)}" style="width:42px;height:42px;font-size:14px">${initials(e.name)}</div>
            <div style="flex:1;min-width:0">
              <div style="font-weight:800;font-size:15px">${e.name}</div>
              <div class="hint">${e.code} · ${e.dept} · ${e.title}</div>
            </div>
            <span class="chip ${STATUS[st].c}"><span class="d"></span>${STATUS[st].l}</span>
          </div>
          <div class="divider"></div>
          <div class="grid g4" style="gap:8px">
            <div><div class="hint">الحضور</div><b class="num">${r.serverTime}</b></div>
            <div><div class="hint">التاريخ</div><b style="font-size:12px">${r.dateAr}</b></div>
            <div><div class="hint">التأخير</div><b class="num" style="color:${r.lateMin ? 'var(--amber-tx)' : 'inherit'}">${r.lateMin ? r.lateMin + ' د' : '—'}</b></div>
            <div><div class="hint">المسافة</div><b class="num">${r.distance} م</b></div>
          </div>
        </div></div>

        ${!r.inside ? `<div class="note" style="margin-bottom:12px;background:#FBEAE7;border-color:#F3D3CC;color:#8E2F20">
          ${icon('alert', 16)}<div><b>خارج نطاق الفرع.</b> المسافة ${r.distance} م والنطاق المسموح ${b.radius} م.</div></div>` : ''}

        <div class="card" style="margin-bottom:12px">
          <div class="card-h"><h3>صورة التسجيل</h3><div class="spacer"></div><span class="chip ${r.photoUrl ? 'c-ok' : 'c-gray'}">${r.photoUrl ? 'محفوظة على السيرفر' : 'مفيش صورة'}</span></div>
          <div class="card-b">
            ${r.photoUrl
          ? `<img src="${r.photoUrl}" alt="صورة التسجيل" style="width:100%;border-radius:12px;border:1px solid var(--line);display:block">`
          : `<div class="hint" style="padding:16px;text-align:center;border:1px dashed var(--line);border-radius:12px">السجل ده مستورد من ملف بيانات تجريبي — مفيش صورة مرتبطة بيه.</div>`}
            <div class="hint" style="margin-top:8px">الصورة متخزنة كملف على قرص السيرفر، وفي قاعدة البيانات بصمتها (SHA-256).</div>
          </div>
        </div>

        ${d.integrity ? `<div class="card" style="margin-bottom:12px">
          <div class="card-h"><h3>سلامة الملف</h3><div class="spacer"></div>
            <span class="chip ${d.integrity.matches ? 'c-ok' : 'c-red'}"><span class="d"></span>${d.integrity.matches ? 'البصمة مطابقة' : 'البصمة غير مطابقة'}</span></div>
          <div class="card-b" style="display:flex;flex-direction:column;gap:6px;font-size:11.5px">
            <div class="row-flex" style="justify-content:space-between"><span class="hint">بصمة مخزَّنة في قاعدة البيانات</span><b dir="ltr" style="font-size:10px">${(d.integrity.storedSha256 || '').slice(0, 24)}…</b></div>
            <div class="row-flex" style="justify-content:space-between"><span class="hint">بصمة الملف على القرص</span><b dir="ltr" style="font-size:10px">${(d.integrity.fileSha256 || '—').slice(0, 24)}…</b></div>
            <div class="row-flex" style="justify-content:space-between"><span class="hint">حجم الملف</span><b class="num">${money(Math.round((d.integrity.bytes || 0) / 1024))} ك.ب</b></div>
          </div>
        </div>` : ''}

        <div class="card" style="margin-bottom:12px">
          <div class="card-h"><h3>موقع التسجيل</h3><div class="spacer"></div>
            <span class="chip ${r.inside ? 'c-ok' : 'c-red'}"><span class="d"></span>${r.inside ? 'داخل النطاق' : 'خارج النطاق'}</span></div>
          <div class="card-b">
            <div class="map" style="height:170px">
              <div class="grid-l"></div>
              <div class="ring" style="width:${Math.min(150, 60 + b.radius * 0.55)}px;height:${Math.min(150, 60 + b.radius * 0.55)}px;top:50%;left:50%"></div>
              <div class="pin" style="top:50%;left:50%"></div>
              <div style="position:absolute;top:50%;left:50%;transform:translate(-50%,14px);font-size:10px;color:var(--ink-2);font-weight:700">${b.name}</div>
              <div style="position:absolute;bottom:8px;inset-inline:8px;display:flex;justify-content:space-between;font-size:10px;color:var(--muted)">
                <span>دائرة النطاق: ${b.radius} م</span><span>دقة الموقع ±${Math.round(r.accuracy || 0)} م</span></div>
            </div>
            <div class="grid g4" style="gap:8px;margin-top:10px">
              <div><div class="hint">المسافة من الفرع</div><b class="num">${r.distance} م</b></div>
              <div><div class="hint">الإحداثيات</div><b class="num" style="font-size:11px" dir="ltr">${Number(r.lat).toFixed(4)}, ${Number(r.lng).toFixed(4)}</b></div>
              <div><div class="hint">الدقة</div><b class="num">±${Math.round(r.accuracy || 0)} م</b></div>
              <div><div class="hint">المصدر</div><b style="font-size:11.5px">${r.source === 'app' ? 'تطبيق الموظف' : 'سجل مستورد'}</b></div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:12px">
          <div class="card-h"><h3>الوقت والسجل</h3></div>
          <div class="card-b" style="display:flex;flex-direction:column;gap:6px;font-size:12px">
            <div class="row-flex" style="justify-content:space-between"><span class="hint">وقت السيرفر</span><b class="num" dir="ltr">${new Date(r.serverTs).toISOString().replace('T', ' ').slice(0, 19)} UTC</b></div>
            <div class="row-flex" style="justify-content:space-between"><span class="hint">توقيت الشركة</span><b>${r.serverDate}</b></div>
            <div class="row-flex" style="justify-content:space-between"><span class="hint">رقم السجل</span><b class="num">#${r.id}</b></div>
            <div class="row-flex" style="justify-content:space-between"><span class="hint">الجهاز</span><b style="font-size:10.5px;max-width:60%;text-align:left">${r.device || '—'}</b></div>
            <div class="row-flex" style="justify-content:space-between"><span class="hint">IP</span><b dir="ltr">${r.ip || '—'}</b></div>
            ${r.note ? `<div class="row-flex" style="justify-content:space-between"><span class="hint">ملاحظة</span><b style="color:var(--amber-tx)">${r.note}</b></div>` : ''}
          </div>
        </div>`);
    } catch (e) {
      toast('تعذّر فتح السجل');
    }
  };


  /* ================= الطلبات ================= */
  const REQ_KIND = { overtime: 'وقت إضافي', field: 'عمل ميداني' };
  const REQ_ST = {
    pending: ['قيد المراجعة', 'c-amber'],
    approved: ['مقبول', 'c-ok'],
    rejected: ['مرفوض', 'c-red']
  };

  async function renderRequests() {
    const d = await api('/api/admin/requests');
    state.data.requests = d;
    const c = d.counts || {};
    if ($('badge-requests')) $('badge-requests').textContent = String(c.pending || 0);

    let rows = d.requests || [];
    if (state.reqFilter === 'late') rows = rows.filter(r => r.late);
    else if (state.reqFilter !== 'all') rows = rows.filter(r => r.status === state.reqFilter);

    const st = r => {
      const s = REQ_ST[r.status] || ['—', 'c-gray'];
      return `<span class="chip ${s[1]}"><span class="d"></span>${s[0]}</span>${r.late ? ' <span class="chip c-red">متأخر</span>' : ''}`;
    };

    $('view').innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-b" style="padding-top:14px">
          <div class="seg" style="flex-wrap:wrap">
            ${[['all', 'الكل', c.all], ['pending', 'قيد المراجعة', c.pending], ['late', 'متأخر', c.late], ['approved', 'مقبول', c.approved], ['rejected', 'مرفوض', c.rejected]].map(([k, l, n]) =>
              `<button class="${state.reqFilter === k ? 'on' : ''}" onclick="setReqFilter('${k}')">${l}<span class="n num">${n || 0}</span></button>`).join('')}
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>طلبات الموظفين</h3><div class="sub">${rows.length} طلب</div><div class="spacer"></div>
          <span class="hint">القرار لازم يكون مع سبب مكتوب</span></div>
        <div class="card-b" style="padding-top:0">
          <div class="table-wrap"><table class="resp">
            <thead><tr><th>الموظف</th><th>النوع</th><th>التاريخ</th><th>التفاصيل</th><th>الحالة</th><th>سبب القرار</th><th></th></tr></thead>
            <tbody>
            ${rows.map(r => `
              <tr class="row" onclick="openRequest(${r.id})">
                <td data-label="الموظف"><div class="emp"><div class="av ${avClass(r.employee.name)}">${initials(r.employee.name)}</div>
                  <div class="t"><b>${r.employee.name}</b><span>${r.employee.code} · ${r.employee.dept}</span></div></div></td>
                <td data-label="النوع"><span class="chip ${r.kind === 'overtime' ? 'c-amber' : 'c-gray'}">${REQ_KIND[r.kind] || r.kind}</span></td>
                <td data-label="التاريخ"><span class="tnum">${r.workDate}</span>${r.createdAtAr ? `<div class="hint" style="font-size:10.5px">اتبعت ${r.createdAtAr}</div>` : ''}</td>
                <td data-label="التفاصيل">${r.kind === 'overtime' ? `<b class="num">${r.minutes}</b> دقيقة` : ''}${r.note ? `<div class="hint" style="font-size:10.5px">${r.note}</div>` : ''}</td>
                <td data-label="الحالة">${st(r)}</td>
                <td data-label="سبب القرار"><span class="hint" style="font-size:10.5px">${r.decisionReason || '—'}</span>${r.decidedAtAr ? `<div class="hint" style="font-size:10.5px">اتقرر ${r.decidedAtAr}</div>` : ''}</td>
                <td data-label="" style="text-align:left"><span class="hint" style="font-size:10px">${r.status === 'pending' ? 'مراجعة ←' : 'عرض ←'}</span></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
          ${rows.length === 0 ? '<div style="text-align:center;padding:28px;color:var(--muted)">لا توجد طلبات في هذا الفلتر</div>' : ''}
        </div>
      </div>`;
  }

  window.setReqFilter = v => { state.reqFilter = v; renderRequests(); };

  window.openRequest = id => {
    const r = ((state.data.requests || {}).requests || []).find(x => x.id === id);
    if (!r) return;
    const canDecide = r.status === 'pending';
    openDrawer('طلب — ' + r.employee.name, `
      <div class="fld"><label>النوع</label><div>${REQ_KIND[r.kind] || r.kind}</div></div>
      <div class="fld"><label>التاريخ</label><div class="tnum">${r.workDate}</div></div>
      <div class="fld"><label>اتبعت</label><div class="tnum">${r.createdAtAr || '—'}</div></div>
      ${r.kind === 'overtime' ? `<div class="fld"><label>المدة</label><div class="tnum">${r.minutes} دقيقة</div></div>` : ''}
      ${r.note ? `<div class="fld"><label>الوصف</label><div>${r.note}</div></div>` : ''}
      <div class="fld"><label>الحالة</label><div>${(REQ_ST[r.status] || ['—'])[0]}${r.late ? ' — متأخر (أكثر من يوم بدون قرار)' : ''}</div></div>
      ${r.decisionReason ? `<div class="fld"><label>سبب القرار</label><div>${r.decisionReason}</div></div>` : ''}
      ${r.decidedAtAr ? `<div class="fld"><label>اتقرر</label><div class="tnum">${r.decidedAtAr}</div></div>` : ''}
      ${canDecide ? `
        <div class="fld"><label>سبب القرار (مطلوب)</label><textarea class="inp" id="decReason" rows="3" placeholder="اكتب سبب الموافقة أو الرفض"></textarea></div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn btn-primary" onclick="decideRequest(${r.id},'approve')">موافقة</button>
          <button class="btn" onclick="decideRequest(${r.id},'reject')">رفض</button>
        </div>` : ''}
    `);
  };

  window.decideRequest = async (id, action) => {
    const el = document.getElementById('decReason');
    const reason = el ? el.value.trim() : '';
    if (reason.length < 3) { toast('اكتب سبب القرار الأول'); return; }
    try {
      await api('/api/admin/requests/' + id + '/decide', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({ action, reason })
      });
      closeDrawer();
      toast(action === 'approve' ? 'تمت الموافقة على الطلب' : 'تم رفض الطلب');
      await renderRequests();
    } catch (e) {
      toast('تعذر تنفيذ القرار: ' + e.message);
    }
  };

  /* ================= الإعدادات ================= */
  async function renderSettings() {
    const [d, deps] = await Promise.all([api('/api/admin/settings'), api('/api/admin/departments')]);
    state.data.settings = d;
    state.data.departments = deps.departments || [];
    const rule = d.rule;
    const R = rule.rules;
    const shifts = Object.keys(R.shiftStart || {});
    const numField = (id, label, val, min, max, step) => `
      <div class="fld"><label>${label}</label>
        <input class="inp num" id="${id}" type="number" min="${min}" max="${max}" step="${step || 1}" value="${val}"></div>`;

    $('view').innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-h"><h3>الفروع ونطاق التسجيل</h3><div class="sub">موقع الفرع والنطاق اللي الموظف لازم يسجّل من جواه</div></div>
        <div class="card-b">
          ${d.branches.map(b => `
            <div style="border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px">
              <div class="grid g3" style="gap:10px">
                <div class="fld"><label>اسم الفرع</label><input class="inp" id="br-${b.id}-name" value="${b.name}"></div>
                <div class="fld"><label>المدينة</label><input class="inp" id="br-${b.id}-city" value="${b.city || ''}"></div>
                <div class="fld"><label>نطاق التسجيل (متر)</label><input class="inp num" id="br-${b.id}-radius" type="number" min="30" max="5000" value="${b.radius_m}"></div>
                <div class="fld"><label>خط العرض (lat)</label><input class="inp num" id="br-${b.id}-lat" value="${b.lat}"></div>
                <div class="fld"><label>خط الطول (lng)</label><input class="inp num" id="br-${b.id}-lng" value="${b.lng}"></div>
                <div class="fld" style="display:flex;align-items:flex-end"><button class="btn btn-primary" onclick="saveBranch('${b.id}')">حفظ الفرع</button></div>
              </div>
            </div>`).join('')}
        </div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <div class="card-h"><h3>الأقسام</h3><div class="sub">${(deps.departments || []).filter(x => x.active).length} قسم شغال</div>
          <div class="spacer"></div><span class="hint">القسم المتوقف مبيظهرش في اختيارات الموظف الجديد</span></div>
        <div class="card-b">
          <div style="display:flex;gap:8px;margin-bottom:12px">
            <input class="inp" id="dep-new" placeholder="اسم قسم جديد" style="flex:1">
            <button class="btn btn-primary" onclick="addDepartment()">إضافة قسم</button>
          </div>
          <div class="table-wrap"><table class="resp">
            <thead><tr><th>القسم</th><th>الموظفون</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
            ${(deps.departments || []).map(dp => `
              <tr class="row">
                <td data-label="القسم"><input class="inp" id="dep-${dp.id}-name" value="${dp.name}"></td>
                <td data-label="الموظفون"><span class="num">${dp.employees}</span></td>
                <td data-label="الحالة"><span class="chip ${dp.active ? 'c-ok' : 'c-gray'}"><span class="d"></span>${dp.active ? 'شغال' : 'متوقف'}</span></td>
                <td data-label="" style="text-align:left;white-space:nowrap">
                  <button class="btn" onclick="renameDepartment(${dp.id})">حفظ الاسم</button>
                  <button class="btn" onclick="toggleDepartment(${dp.id}, ${dp.active ? 'false' : 'true'})">${dp.active ? 'إيقاف' : 'تفعيل'}</button>
                </td>
              </tr>`).join('')}
            </tbody>
          </table></div>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>قواعد المرتبات</h3><div class="sub">نسخة ${rule.version} · ${rule.rev} · #${rule.fingerprint}</div>
          <div class="spacer"></div><span class="hint">كل تعديل بينشئ نسخة جديدة، والمسيرات القديمة تفضل بنسختها</span></div>
        <div class="card-b">
          <div class="grid g4" style="gap:10px">
            ${numField('rule-graceMinutes', 'سماح التأخير (دقيقة)', R.graceMinutes, 0, 120)}
            ${numField('rule-workingHours', 'ساعات العمل اليومية', R.workingHours, 1, 24, 0.5)}
            ${numField('rule-overtimeFactor', 'معامل الوقت الإضافي', R.overtimeFactor, 0.5, 5, 0.1)}
            ${numField('rule-lateFactor', 'معامل خصم التأخير', R.lateFactor, 0.5, 5, 0.1)}
            ${numField('rule-absenceFactor', 'معامل خصم الغياب', R.absenceFactor, 1, 5, 0.1)}
            ${numField('rule-daysInMonth', 'أيام الشهر المحاسبية', R.daysInMonth, 20, 31)}
            ${numField('rule-maxDeductionPct', 'أقصى نسبة خصم %', R.maxDeductionPct, 0, 100)}
          </div>
          <div class="grid g4" style="gap:10px;margin-top:12px">
            ${shifts.map((sh, i) => `
              <div class="fld"><label>بداية وردية ${sh}</label><input class="inp num" id="shift-${i}-start" value="${R.shiftStart[sh]}"></div>
              <div class="fld"><label>نهاية وردية ${sh}</label><input class="inp num" id="shift-${i}-end" value="${R.shiftEnd[sh]}"></div>`).join('')}
          </div>
          <button class="btn btn-primary" style="margin-top:12px" onclick="saveRules()">حفظ القواعد</button>
        </div>
      </div>`;
    window.__shifts = shifts;
  }

  window.addDepartment = async () => {
    const el = document.getElementById('dep-new');
    const name = (el ? el.value : '').trim();
    if (name.length < 2) { toast('اكتب اسم القسم'); return; }
    try {
      await api('/api/admin/departments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({ action: 'create', name })
      });
      toast('تمت إضافة القسم');
      await renderSettings();
    } catch (e) {
      toast('تعذر الإضافة: ' + e.message);
    }
  };

  window.renameDepartment = async id => {
    const el = document.getElementById('dep-' + id + '-name');
    const name = (el ? el.value : '').trim();
    if (name.length < 2) { toast('اكتب اسم القسم'); return; }
    try {
      await api('/api/admin/departments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({ action: 'rename', id, name })
      });
      toast('تم تعديل اسم القسم');
      await renderSettings();
    } catch (e) {
      toast('تعذر التعديل: ' + e.message);
    }
  };

  window.toggleDepartment = async (id, active) => {
    try {
      await api('/api/admin/departments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({ action: active ? 'activate' : 'deactivate', id })
      });
      toast(active ? 'تم تفعيل القسم' : 'تم إيقاف القسم');
      await renderSettings();
    } catch (e) {
      toast('تعذر التنفيذ: ' + e.message);
    }
  };

  window.saveBranch = async id => {
    const val = k => (document.getElementById('br-' + id + '-' + k) || {}).value;
    try {
      await api('/api/admin/settings/branch', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({
          id,
          name: val('name'),
          city: val('city'),
          lat: Number(val('lat')),
          lng: Number(val('lng')),
          radius: Number(val('radius'))
        })
      });
      toast('تم حفظ بيانات الفرع');
      await renderSettings();
    } catch (e) {
      toast('تعذر الحفظ: ' + e.message);
    }
  };

  window.saveRules = async () => {
    const val = id => Number((document.getElementById(id) || {}).value);
    const shifts = window.__shifts || [];
    const shiftStart = {}, shiftEnd = {};
    shifts.forEach((sh, i) => {
      shiftStart[sh] = (document.getElementById('shift-' + i + '-start') || {}).value;
      shiftEnd[sh] = (document.getElementById('shift-' + i + '-end') || {}).value;
    });
    try {
      const r = await api('/api/admin/settings/rules', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({
          graceMinutes: val('rule-graceMinutes'),
          workingHours: val('rule-workingHours'),
          overtimeFactor: val('rule-overtimeFactor'),
          lateFactor: val('rule-lateFactor'),
          absenceFactor: val('rule-absenceFactor'),
          daysInMonth: val('rule-daysInMonth'),
          maxDeductionPct: val('rule-maxDeductionPct'),
          shiftStart, shiftEnd
        })
      });
      toast('تم حفظ القواعد — نسخة ' + r.rule.rev);
      await renderSettings();
    } catch (e) {
      toast('تعذر الحفظ: ' + e.message);
    }
  };

  /* ================= الموظفون ================= */
  async function renderEmployees() {
    const d = await api('/api/admin/employees');
    state.data.employees = d;
    $('view').innerHTML = `
      <div class="card">
        <div class="card-h"><h3>الموظفون</h3><div class="sub">${d.employees.length} موظف</div><div class="spacer"></div>
          <button class="btn btn-primary" onclick="openAddEmployee()">إضافة موظف</button></div>
        <div class="card-b" style="padding-top:0">
          <div class="table-wrap"><table class="resp">
            <thead><tr><th>الموظف</th><th>الموبايل</th><th>الفرع</th><th>الوردية</th><th>الأساسي</th><th>البدلات</th><th>الحالة</th></tr></thead>
            <tbody>
            ${d.employees.map(e => `
              <tr class="row">
                <td data-label="الموظف"><div class="emp"><div class="av ${avClass(e.name)}">${initials(e.name)}</div>
                  <div class="t"><b>${e.name}</b><span>${e.code}${e.dept ? ' · ' + e.dept : ''}</span></div></div></td>
                <td data-label="الموبايل"><span class="tnum" dir="ltr">${e.phone || '—'}</span></td>
                <td data-label="الفرع"><span style="font-size:11.5px">${e.branch}</span></td>
                <td data-label="الوردية">${e.shift}</td>
                <td data-label="الأساسي"><span class="num">${money(e.basic)}</span></td>
                <td data-label="البدلات"><span class="num">${money(e.allowances)}</span></td>
                <td data-label="الحالة"><span class="chip ${e.status === 'active' ? 'c-ok' : 'c-gray'}"><span class="d"></span>${e.status === 'active' ? 'على النظام' : e.status}</span></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
        </div>
      </div>`;
  }

  window.openAddEmployee = () => {
    const d = state.data.employees || { branches: [], shifts: [] };
    openDrawer('إضافة موظف', `
      <div class="fld"><label>الاسم</label><input class="inp" id="ne-name" placeholder="الاسم الكامل"></div>
      <div class="fld"><label>رقم الموبايل (هو اللي بيدخل بيه)</label><input class="inp" id="ne-phone" type="tel" inputmode="tel" placeholder="01xxxxxxxxx"></div>
      <div class="fld"><label>القسم</label><select class="inp" id="ne-dept">
        <option value="">بدون قسم</option>
        ${(d.departments || []).map(x => `<option value="${x}">${x}</option>`).join('')}</select></div>
      <div class="fld"><label>المسمى الوظيفي</label><input class="inp" id="ne-title" placeholder="مندوب مبيعات"></div>
      <div class="fld"><label>الفرع</label><select class="inp" id="ne-branch">
        ${(d.branches || []).map(b => `<option value="${b.id}">${b.name}</option>`).join('')}</select></div>
      <div class="fld"><label>الوردية</label><select class="inp" id="ne-shift">
        ${(d.shifts || []).map(s => `<option value="${s}">${s}</option>`).join('')}</select></div>
      <div class="fld"><label>المرتب الأساسي</label><input class="inp num" id="ne-basic" type="number" min="1000" step="50" placeholder="12000"></div>
      <div class="fld"><label>بدل انتقال</label><input class="inp num" id="ne-transport" type="number" min="0" step="50" value="0"></div>
      <div class="fld"><label>بدل موبايل</label><input class="inp num" id="ne-phoneAllow" type="number" min="0" step="50" value="0"></div>
      <div class="fld"><label>حافز</label><input class="inp num" id="ne-incentive" type="number" min="0" step="50" value="0"></div>
      <div class="fld"><label>كلمة السر (٦ حروف على الأقل)</label><input class="inp" id="ne-password" type="password" autocomplete="new-password"></div>
      <button class="btn btn-primary" style="margin-top:10px" onclick="createEmployee()">إضافة الموظف</button>
    `);
  };

  window.createEmployee = async () => {
    const v = id => (document.getElementById(id) || {}).value;
    try {
      const r = await api('/api/admin/employees', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({
          name: v('ne-name'), phone: v('ne-phone'), dept: v('ne-dept'), title: v('ne-title'),
          branchId: v('ne-branch'), shift: v('ne-shift'),
          basic: Number(v('ne-basic')), transport: Number(v('ne-transport')),
          phoneAllow: Number(v('ne-phoneAllow')), incentive: Number(v('ne-incentive')),
          password: v('ne-password')
        })
      });
      closeDrawer();
      toast('تمت إضافة ' + r.employee.name + ' — كود ' + r.employee.code);
      await renderEmployees();
    } catch (e) {
      toast('تعذر الإضافة: ' + e.message);
    }
  };

  /* ================= المرتبات ================= */
  async function renderPayroll() {
    const q = new URLSearchParams();
    if (state.payPeriod) q.set('period', state.payPeriod);
    const d = await api('/api/admin/payroll?' + q.toString());
    state.payPeriod = d.period;
    const run = d.run;
    const t = run ? run.totals : null;
    const ded = t ? t.absenceDeduction + t.lateDeduction : 0;
    const rows = run ? run.lines.filter(l => state.payFilter === 'all' ? true : l.status === state.payFilter) : [];

    $('view').innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-b" style="padding-top:14px">
          <div class="filters">
            <div class="select">${icon('wallet')}<select onchange="setPeriod(this.value)">
              ${d.periods.map(p => `<option value="${p}"${p === d.period ? ' selected' : ''}>${periodLabel(p)}</option>`).join('')}
            </select></div>
            ${run ? `<span class="chip c-gray">أيام العمل في الشهر: ${run.workdays}</span>
            <span class="chip ${d.period === currentPeriod() ? 'c-amber' : 'c-ok'}"><span class="d"></span>${d.period === currentPeriod() ? 'شهر جاري — على الأيام المكتملة' : 'شهر مغلق'}</span>` : ''}
            <div style="flex:1"></div>
            <button class="btn btn-primary btn-sm" onclick="runPayroll()">${icon('check', 14)} ${run ? 'إعادة حساب المسير' : 'حساب المسير وحفظه'}</button>
          </div>
        </div>
      </div>

      ${!run ? `<div class="card"><div class="card-b" style="text-align:center;padding:36px 18px">
          <div class="hint" style="font-size:12.5px">لسه مفيش مسير مرتبات محسوب لشهر ${periodLabel(d.period)}.</div>
          <div class="hint" style="margin-top:6px">المسير بيتحسب من سجلات الحضور المخزنة على السيرفر، وبيتسجل معاه نسخة القواعد اللي اتحسب بيها.</div>
          <button class="btn btn-primary" style="margin-top:14px" onclick="runPayroll()">${icon('check', 15)} حساب المسير وحفظه</button>
        </div></div>` : `

      <div class="card" style="margin-bottom:14px;border-color:#EFE2C2;background:linear-gradient(180deg,#FFFDF7,#fff)">
        <div class="card-b" style="padding-top:13px">
          <div class="row-flex wrap" style="gap:10px">
            <div class="ic" style="width:30px;height:30px;border-radius:9px;background:var(--gold-soft);color:var(--gold-dark);display:grid;place-items:center">${icon('shield', 16)}</div>
            <div style="flex:1;min-width:200px">
              <div style="font-size:12.5px;font-weight:800">نسخة القواعد اللي حسبت المسير: <span class="num">${run.ruleVersion} · #${run.ruleFingerprint}</span></div>
              <div class="hint">حُسب ${run.computedAtAr} — كل رقم في الجدول محسوب من سجلات الحضور المخزنة، مفيش رقم محسوب في الصفحة.</div>
            </div>
          </div>
        </div>
      </div>

      <div class="grid g4" style="margin-bottom:14px">
        <div class="kpi"><div class="top"><div class="lbl">إجمالي المستحقات</div></div>
          <div class="val num" style="font-size:20px">${money(t.gross)} <small>ج.م</small></div>
          <div class="foot">أساسي + بدلات لـ ${run.employees} موظف</div></div>
        <div class="kpi"><div class="top"><div class="lbl">إجمالي الإضافي</div></div>
          <div class="val num" style="font-size:20px">${money(t.overtimeAmount)} <small>ج.م</small></div>
          <div class="foot">ساعات بعد نهاية الوردية × ${d.rule.rules.overtimeFactor}</div></div>
        <div class="kpi"><div class="top"><div class="lbl">إجمالي الخصومات</div></div>
          <div class="val num" style="font-size:20px">${money(ded)} <small>ج.م</small></div>
          <div class="foot">غياب ${money(t.absenceDeduction)} · تأخير ${money(t.lateDeduction)}</div></div>
        <div class="kpi"><div class="top"><div class="lbl">الصافي المستحق</div></div>
          <div class="val num" style="font-size:20px;color:var(--green-700)">${money(t.net)} <small>ج.م</small></div>
          <div class="foot">${t.review} عنصر يحتاج مراجعة قبل الصرف</div></div>
      </div>

      <div class="card">
        <div class="card-h"><h3>مسير مرتبات ${periodLabel(d.period)}</h3><div class="sub">${run.lines.length} موظف</div><div class="spacer"></div>
          <div class="seg">
            <button class="${state.payFilter === 'all' ? 'on' : ''}" onclick="setPayFilter('all')">الكل</button>
            <button class="${state.payFilter === 'approved' ? 'on' : ''}" onclick="setPayFilter('approved')">معتمد</button>
            <button class="${state.payFilter === 'review' ? 'on' : ''}" onclick="setPayFilter('review')">مراجعة<span class="n num">${t.review}</span></button>
          </div></div>
        <div class="card-b" style="padding-top:0">
          <div class="table-wrap"><table class="resp">
            <thead><tr><th>الموظف</th><th>الأساسي</th><th>البدلات</th><th>إضافي</th><th>خصم غياب</th><th>خصم تأخير</th><th>الصافي</th><th>الحالة</th></tr></thead>
            <tbody>
            ${rows.map(l => `<tr class="row" onclick="openPayslip('${l.code}')">
              <td data-label=""><div class="emp"><div class="av ${avClass(l.name)}">${initials(l.name)}</div>
                <div class="t"><b>${l.name}</b><span>${l.code} · ${l.dept}</span></div></div></td>
              <td data-label="الأساسي"><span class="money num">${money(l.basic)}</span></td>
              <td data-label="البدلات"><span class="money num">${money(l.allowances)}</span></td>
              <td data-label="إضافي">${l.overtimeAmount ? `<span class="money num" dir="ltr" style="color:var(--ok-tx)">+${money(l.overtimeAmount)}</span>` : '<span class="hint">0</span>'}</td>
              <td data-label="خصم غياب">${l.absenceDeduction ? `<span class="money num" dir="ltr" style="color:var(--red-tx)">−${money(l.absenceDeduction)}</span>` : '<span class="hint">0</span>'}</td>
              <td data-label="خصم تأخير">${l.lateDeduction ? `<span class="money num" dir="ltr" style="color:var(--red-tx)">−${money(l.lateDeduction)}</span>` : '<span class="hint">0</span>'}</td>
              <td data-label="الصافي"><span class="money num" style="font-weight:800">${money(l.net)}</span> <span class="cur">ج.م</span></td>
              <td data-label="الحالة">${l.status === 'approved' ? '<span class="chip c-ok"><span class="d"></span>معتمد</span>' : '<span class="chip c-amber"><span class="d"></span>مراجعة</span>'}</td>
            </tr>`).join('')}
            </tbody>
            <tfoot><tr>
              <td>الإجمالي (${rows.length} موظف)</td>
              <td class="num">${money(t.basic)}</td><td class="num">${money(t.allowances)}</td><td class="num">${money(t.overtimeAmount)}</td>
              <td class="num">${money(t.absenceDeduction)}</td><td class="num">${money(t.lateDeduction)}</td>
              <td class="num">${money(t.net)}</td><td></td>
            </tr></tfoot>
          </table></div>
          <div class="note info" style="margin-top:12px">${icon('shield', 15)}
            <div>الضريبة والتأمينات مش محسوبة في المسير ده — مرحلة منفصلة لسه. السجلات المستوردة (بدون صورة) داخلة في الحساب ومعلّمة في سجل الحضور.</div></div>
        </div>
      </div>`}`;
  }

  const periodLabel = p => {
    const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    const [y, m] = p.split('-').map(Number);
    return MONTHS[m - 1] + ' ' + y;
  };
  const currentPeriod = () => {
    const n = new Date();
    return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0');
  };
  window.setPeriod = v => { state.payPeriod = v; state.payFilter = 'all'; renderPayroll(); };
  window.setPayFilter = v => { state.payFilter = v; renderPayroll(); };

  window.runPayroll = async () => {
    try {
      toast('بنحسب المسير من سجلات الحضور…');
      await api('/api/admin/payroll/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({ period: state.payPeriod })
      });
      toast('تم حساب المسير وحفظه');
      await renderPayroll();
    } catch (e) {
      toast('تعذّر حساب المسير');
    }
  };

  window.openPayslip = async (code) => {
    const d = await api('/api/admin/payroll?period=' + state.payPeriod);
    if (!d.run) return;
    const l = d.run.lines.find(x => x.code === code);
    if (!l) return;
    openDrawer('كشف مرتب — ' + l.name, `
      <div class="card" style="margin-bottom:12px"><div class="card-b" style="padding-top:14px">
        <div class="row-flex">
          <div class="av ${avClass(l.name)}" style="width:42px;height:42px;font-size:14px">${initials(l.name)}</div>
          <div style="flex:1"><div style="font-weight:800;font-size:15px">${l.name}</div><div class="hint">${l.code} · ${l.dept}</div></div>
          <span class="chip ${l.status === 'approved' ? 'c-ok' : 'c-amber'}"><span class="d"></span>${l.status === 'approved' ? 'معتمد' : 'مراجعة'}</span>
        </div>
        <div class="divider"></div>
        <div class="grid g2" style="gap:8px">
          <div><div class="hint">أيام الحضور</div><b class="num">${l.presentDays}</b></div>
          <div><div class="hint">أيام الغياب</div><b class="num">${l.absenceDays}</b></div>
          <div><div class="hint">دقايق التأخير</div><b class="num">${l.lateMinutes}</b></div>
          <div><div class="hint">ساعات إضافي</div><b class="num">${(l.overtimeMinutes / 60).toFixed(1)}</b></div>
        </div>
      </div></div>
      <div class="card" style="margin-bottom:12px">
        <div class="card-h"><h3>الحساب</h3><div class="spacer"></div><span class="chip c-gold">${d.run.ruleVersion} · #${d.run.ruleFingerprint}</span></div>
        <div class="card-b" style="display:flex;flex-direction:column;gap:6px;font-size:12px">
          <div class="row-flex" style="justify-content:space-between"><span class="hint">الأساسي</span><b class="num">${money(l.basic)}</b></div>
          <div class="row-flex" style="justify-content:space-between"><span class="hint">البدلات</span><b class="num">${money(l.allowances)}</b></div>
          <div class="row-flex" style="justify-content:space-between"><span class="hint">إجمالي المستحق</span><b class="num">${money(l.gross)}</b></div>
          <div class="row-flex" style="justify-content:space-between"><span class="hint">إضافي</span><b class="num" style="color:var(--ok-tx)">+${money(l.overtimeAmount)}</b></div>
          <div class="row-flex" style="justify-content:space-between"><span class="hint">خصم غياب</span><b class="num" style="color:var(--red-tx)">−${money(l.absenceDeduction)}</b></div>
          <div class="row-flex" style="justify-content:space-between"><span class="hint">خصم تأخير</span><b class="num" style="color:var(--red-tx)">−${money(l.lateDeduction)}</b></div>
          <div class="divider"></div>
          <div class="row-flex" style="justify-content:space-between;font-size:15px"><b>الصافي</b><b class="num" style="color:var(--green-700)">${money(l.net)} ج.م</b></div>
        </div>
      </div>
      ${l.flags.length ? `<div class="note" style="background:#FFF8E8;border-color:#EFE2C2;color:#8A6414">${icon('alert', 15)}<div>${l.flags.join(' · ')}</div></div>` : ''}`);
  };

  /* ---------- بداية ---------- */
  const initial = (location.hash || '#dashboard').slice(1);
  go(['dashboard', 'attendance', 'payroll'].includes(initial) ? initial : 'dashboard');
})();
