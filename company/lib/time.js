'use strict';
/* كل وقت في النظام يُحسب من ساعة السيرفر.
   لا يُقبل أي وقت من الموبايل أو المتصفح. */

const TZ = process.env.KADER_TZ || 'Africa/Cairo';

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
});

function parts(date = new Date()) {
  const o = {};
  for (const p of partsFmt.formatToParts(date)) if (p.type !== 'literal') o[p.type] = p.value;
  return {
    y: +o.year, m: +o.month, d: +o.day,
    H: +o.hour % 24, M: +o.minute, S: +o.second
  };
}

const pad = n => String(n).padStart(2, '0');

/* تاريخ العمل بالتقويم المحلي للشركة */
function workDate(date = new Date()) {
  const p = parts(date);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

function minutesOfDay(date = new Date()) {
  const p = parts(date);
  return p.H * 60 + p.M;
}

/* ISO بتوقيت UTC — هذا ما يُخزَّن في قاعدة البيانات */
function isoNow(date = new Date()) {
  return date.toISOString();
}

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function ar(value) {
  return String(value).replace(/[0-9]/g, d => AR_DIGITS[+d]);
}

function timeStr(minutes) {
  if (minutes == null) return '—';
  const h = Math.floor(minutes / 60) % 24, mi = Math.round(minutes % 60);
  const suffix = h < 12 ? 'ص' : 'م';
  let hh = h % 12; if (hh === 0) hh = 12;
  return `${hh}:${pad(mi)} ${suffix}`;
}

function timeAr(minutes) {
  return ar(timeStr(minutes));
}

/* من "HH:MM" إلى دقائق */
function hhmm(str) {
  const [h, m] = String(str).split(':').map(Number);
  return h * 60 + m;
}

/* ساعة بعينها من طابع ISO بتوقيت الشركة — مثال: 12:24 ص */
function clockAr(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const p = parts(d);
  return timeStr(p.H * 60 + p.M);
}

function dateAr(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${AR_DAYS[dt.getUTCDay()]} ${d} ${AR_MONTHS[m - 1]} ${y}`;
}

function dateTimeAr(date = new Date()) {
  const p = parts(date);
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
  return `${AR_DAYS[dt.getUTCDay()]}، ${p.d} ${AR_MONTHS[p.m - 1]}، ${ar(timeStr(p.H * 60 + p.M))}`;
}

function periodOf(date = new Date()) {
  const p = parts(date);
  return `${p.y}-${pad(p.m)}`;
}

function periodLabel(period) {
  const [y, m] = period.split('-').map(Number);
  return `${AR_MONTHS[m - 1]} ${y}`;
}

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/* أيام العمل = كل أيام الشهر ما عدا الجمعة */
function workdaysInMonth(y, m, untilDay) {
  const total = daysInMonth(y, m);
  const limit = untilDay ? Math.min(untilDay, total) : total;
  let n = 0;
  for (let d = 1; d <= total; d++) {
    if (untilDay && d > limit) break;
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 5) continue;
    n++;
  }
  return n;
}

module.exports = {
  TZ, parts, pad, workDate, minutesOfDay, isoNow,
  timeStr, timeAr, ar, hhmm, dateAr, dateTimeAr, clockAr,
  periodOf, periodLabel, daysInMonth, workdaysInMonth, AR_DAYS, AR_MONTHS
};
