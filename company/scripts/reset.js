'use strict';
/* تفريغ قاعدة البيانات (Postgres) وإعادة التهيئة من جديد */
const { db } = require('../lib/db');
const tables = ['payroll_lines', 'payroll_runs', 'payroll_rules', 'attendance_photos', 'attendance', 'sessions', 'audit_log', 'hr_users', 'employees', 'branches', 'company', 'app_secrets'];
for (const t of tables) {
  db.exec('DELETE FROM ' + t);
}
console.log('تم تفريغ الجداول: ' + tables.join(', '));
