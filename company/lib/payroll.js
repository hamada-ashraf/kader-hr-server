'use strict';
const crypto = require('crypto');
const { db, audit } = require('./db');
const T = require('./time');

/* نسخة القواعد الافتراضية — تُخزَّن في قاعدة البيانات وتُثبَّت على كل مسير */
const DEFAULT_RULES = {
  daysInMonth: 30,
  workingHours: 8,
  graceMinutes: 10,
  lateFactor: 1,
  absenceFactor: 2,
  overtimeFactor: 1.5,
  maxDeductionPct: 50,
  geofenceRadius: 150,
  restDays: [5],
  shiftStart: { 'صباحي': '09:00', 'مسائي': '14:00' },
  shiftEnd: { 'صباحي': '17:00', 'مسائي': '22:00' },
  approvedOvertime: true,
  version: 'PR-2026.12',
  rev: 'v3.3',
  effectiveFrom: '2026-12-01'
};

const FINGERPRINT_KEYS = [
  'daysInMonth', 'workingHours', 'graceMinutes', 'lateFactor', 'absenceFactor',
  'overtimeFactor', 'maxDeductionPct', 'geofenceRadius', 'shiftStart', 'shiftEnd',
  'approvedOvertime'
];

function fingerprint(rules) {
  const payload = FINGERPRINT_KEYS.map(k => k + '=' + JSON.stringify(rules[k])).join('|');
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 8);
}

function ensureDefaultRule(actor = 'system') {
  const existing = db.prepare('SELECT * FROM payroll_rules ORDER BY id DESC LIMIT 1').get();
  /* لو فيه قواعد محفوظة بالفعل ومن نفس الشكل، منكتبش فوقها — الموارد البشرية هي اللي بتعدّلها.
     بنضيف نسخة جديدة بس لو المفتاح ده ناقص (تطوير في شكل القواعد). */
  if (existing) {
    let saved = {};
    try { saved = JSON.parse(existing.rules_json); } catch (e) { saved = {}; }
    const missing = Object.keys(DEFAULT_RULES).filter(k => !(k in saved));
    if (missing.length === 0) return existing;
  }
  const rules = DEFAULT_RULES;
  const info = db.prepare(`INSERT INTO payroll_rules
      (version, rev, effective_from, rules_json, fingerprint, created_at, created_by)
      VALUES (?,?,?,?,?,?,?)`)
    .run(rules.version, rules.rev, rules.effectiveFrom, JSON.stringify(rules),
      fingerprint(rules), new Date().toISOString(), actor);
  return db.prepare('SELECT * FROM payroll_rules WHERE id = ?').get(info.lastInsertRowid);
}

function activeRule() {
  const row = db.prepare('SELECT * FROM payroll_rules ORDER BY id DESC LIMIT 1').get();
  if (!row) return { row: ensureDefaultRule(), rules: DEFAULT_RULES };
  return { row, rules: JSON.parse(row.rules_json) };
}

function bumpRev(rev) {
  const m = /^v(\d+)\.(\d+)$/.exec(String(rev || ''));
  if (!m) return 'v1.0';
  return 'v' + m[1] + '.' + (Number(m[2]) + 1);
}

/* حفظ قواعد جديدة: نسخة جديدة متسجلة، فالمرتبات القديمة تفضل مربوطة بنسختها */
function saveRules(nextRules, actor) {
  const cur = activeRule();
  const rules = Object.assign({}, cur.rules, nextRules, {
    version: cur.row.version,
    rev: bumpRev(cur.row.rev),
    effectiveFrom: T.workDate()
  });
  const info = db.prepare(`INSERT INTO payroll_rules
      (version, rev, effective_from, rules_json, fingerprint, created_at, created_by)
      VALUES (?,?,?,?,?,?,?)`)
    .run(rules.version, rules.rev, rules.effectiveFrom, JSON.stringify(rules),
      fingerprint(rules), new Date().toISOString(), actor);
  return db.prepare('SELECT * FROM payroll_rules WHERE id = ?').get(info.lastInsertRowid);
}

function ruleStamp(rule) {
  return `${rule.row.version} · ${rule.row.rev} · #${rule.row.fingerprint}`;
}

function shiftBounds(rules, shift) {
  const s = rules.shiftStart[shift] || rules.shiftStart['صباحي'];
  const e = rules.shiftEnd[shift] || rules.shiftEnd['صباحي'];
  return { start: T.hhmm(s), end: T.hhmm(e) };
}

/* حساب المسير من سجلات الحضور المخزَّنة — لا رقم واحد يأتي من الواجهة */
function computePeriod(period, rule) {
  const [y, m] = period.split('-').map(Number);
  const todayPeriod = T.periodOf();
  const isCurrent = period === todayPeriod;
  /* الشهر الجاري يُحسب على الأيام المكتملة فقط — النهاردة لسه ما خلصش */
  const untilDay = isCurrent ? T.parts().d - 1 : null;
  const workdays = T.workdaysInMonth(y, m, untilDay);
  const rules = rule.rules;

  const employees = db.prepare(`SELECT * FROM employees WHERE status IN ('active','trial') ORDER BY code`).all();
  const inStmt = db.prepare(`SELECT * FROM attendance WHERE employee_id = ? AND kind = 'in' AND work_date LIKE ?`);
  const outStmt = db.prepare(`SELECT * FROM attendance WHERE employee_id = ? AND kind = 'out' AND work_date LIKE ?`);

  const rows = employees.map(e => {
    const bounds = shiftBounds(rules, e.shift);
    const ins = inStmt.all(e.id, period + '%');
    const outs = outStmt.all(e.id, period + '%');
    const outByDate = new Map(outs.map(o => [o.work_date, o]));

    let lateMinutes = 0;
    let overtimeMinutes = 0;
    let outsideDays = 0;
    let noPhoto = 0;

    for (const rec of ins) {
      const local = T.parts(new Date(rec.server_ts));
      const inMin = local.H * 60 + local.M;
      const late = Math.max(0, inMin - bounds.start);
      if (late > rules.graceMinutes) lateMinutes += late - rules.graceMinutes;
      if (rec.inside_geofence === 0) outsideDays++;
      if (!rec.photo_path && rec.source === 'app') noPhoto++;
      const out = outByDate.get(rec.work_date);
      if (out) {
        const op = T.parts(new Date(out.server_ts));
        const outMin = op.H * 60 + op.M;
        if (outMin > bounds.end) overtimeMinutes += outMin - bounds.end;
      }
    }

    /* الوقت الإضافي المعتمد من الطلبات يدخل الحساب — لو القاعدة تفعّله */
    let approvedOvertimeMinutes = 0;
    if (rules.approvedOvertime) {
      const approved = db.prepare(`SELECT minutes FROM requests
        WHERE employee_id = ? AND kind = 'overtime' AND status = 'approved' AND work_date LIKE ?`).all(e.id, period + '%');
      for (const a of approved) approvedOvertimeMinutes += Number(a.minutes || 0);
      overtimeMinutes += approvedOvertimeMinutes;
    }

    const presentDays = ins.length;
    const absenceDays = Math.max(0, workdays - presentDays);
    const allowances = e.allow_transport + e.allow_phone + e.allow_incentive;
    const gross = e.basic_salary + allowances;
    const daily = gross / rules.daysInMonth;
    const hourly = daily / rules.workingHours;

    let lateDeduction = Math.round(lateMinutes / 60 * hourly * rules.lateFactor);
    let absenceDeduction = Math.round(absenceDays * daily * rules.absenceFactor);
    const cap = gross * rules.maxDeductionPct / 100;
    if (lateDeduction + absenceDeduction > cap && (lateDeduction + absenceDeduction) > 0) {
      const f = cap / (lateDeduction + absenceDeduction);
      lateDeduction = Math.round(lateDeduction * f);
      absenceDeduction = Math.round(absenceDeduction * f);
    }
    const overtimeAmount = Math.round(overtimeMinutes / 60 * hourly * rules.overtimeFactor);
    const net = Math.round(gross + overtimeAmount - lateDeduction - absenceDeduction);

    const flags = [];
    if (outsideDays > 0) flags.push(`${outsideDays} تسجيل خارج نطاق الفرع`);
    if (noPhoto > 0) flags.push(`${noPhoto} تسجيل بدون صورة`);
    if (absenceDays >= 2) flags.push(`${absenceDays} يوم غياب`);

    return {
      employee: e,
      basic: e.basic_salary,
      allowances,
      gross,
      daily: Math.round(daily),
      hourly: Math.round(hourly),
      presentDays,
      absenceDays,
      lateMinutes,
      overtimeMinutes,
      approvedOvertimeMinutes,
      overtimeAmount,
      lateDeduction,
      absenceDeduction,
      net,
      status: flags.length ? 'review' : 'approved',
      flags
    };
  });

  const totals = rows.reduce((a, r) => ({
    basic: a.basic + r.basic,
    allowances: a.allowances + r.allowances,
    gross: a.gross + r.gross,
    overtimeAmount: a.overtimeAmount + r.overtimeAmount,
    lateDeduction: a.lateDeduction + r.lateDeduction,
    absenceDeduction: a.absenceDeduction + r.absenceDeduction,
    net: a.net + r.net,
    review: a.review + (r.status === 'review' ? 1 : 0)
  }), { basic: 0, allowances: 0, gross: 0, overtimeAmount: 0, lateDeduction: 0, absenceDeduction: 0, net: 0, review: 0 });

  return { period, year: y, month: m, workdays, isCurrent, rule, rows, totals };
}

function storeRun(computed, actor) {
  const rule = computed.rule;
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const info = db.prepare(`INSERT INTO payroll_runs
        (period, rule_id, rule_version, rule_fingerprint, rules_json, workdays,
         employees_count, totals_json, computed_at, computed_by)
        VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(computed.period, rule.row.id, rule.row.version, rule.row.fingerprint,
        rule.row.rules_json, computed.workdays, computed.rows.length,
        JSON.stringify(computed.totals), now, actor);
    const runId = info.lastInsertRowid;
    const stmt = db.prepare(`INSERT INTO payroll_lines
        (run_id, employee_id, basic, allowances, gross, present_days, absence_days,
         late_minutes, overtime_minutes, overtime_amount, late_deduction, absence_deduction,
         net, status, flags_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const r of computed.rows) {
      stmt.run(runId, r.employee.id, r.basic, r.allowances, r.gross, r.presentDays,
        r.absenceDays, r.lateMinutes, r.overtimeMinutes, r.overtimeAmount,
        r.lateDeduction, r.absenceDeduction, r.net, r.status, JSON.stringify(r.flags));
    }
    return runId;
  });
  const runId = tx();
  audit(actor, 'payroll.run', `period=${computed.period} run=${runId} rules=${rule.row.version}/${rule.row.rev}`);
  return runId;
}

function latestRun(period) {
  const run = period
    ? db.prepare('SELECT * FROM payroll_runs WHERE period = ? ORDER BY id DESC LIMIT 1').get(period)
    : db.prepare('SELECT * FROM payroll_runs ORDER BY id DESC LIMIT 1').get();
  if (!run) return null;
  const lines = db.prepare(`SELECT l.*, e.code, e.name, e.dept, e.title, e.shift
      FROM payroll_lines l JOIN employees e ON e.id = l.employee_id
      WHERE l.run_id = ? ORDER BY e.code`).all(run.id);
  return { run, lines };
}

function runById(id) {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(id);
  if (!run) return null;
  const lines = db.prepare(`SELECT l.*, e.code, e.name, e.dept, e.title, e.shift
      FROM payroll_lines l JOIN employees e ON e.id = l.employee_id
      WHERE l.run_id = ? ORDER BY e.code`).all(id);
  return { run, lines };
}

function periods() {
  const rows = db.prepare(`SELECT DISTINCT substr(work_date,1,7) AS p FROM attendance
                           UNION SELECT DISTINCT period FROM payroll_runs ORDER BY p DESC`).all();
  const list = rows.map(r => r.p).filter(Boolean);
  const current = T.periodOf();
  if (!list.includes(current)) list.unshift(current);
  return list;
}

module.exports = {
  saveRules, bumpRev,
  DEFAULT_RULES, ensureDefaultRule, activeRule, ruleStamp, computePeriod,
  storeRun, latestRun, runById, periods, fingerprint
};
