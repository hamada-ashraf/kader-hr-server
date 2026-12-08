'use strict';
/* مسح كل البيانات وإعادة التجهيز من الأول */
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.KADER_DATA_DIR || path.join(__dirname, '..', 'data');
const targets = ['kader.db', 'kader.db-wal', 'kader.db-shm'];

for (const f of targets) {
  const p = path.join(DATA_DIR, f);
  if (fs.existsSync(p)) { fs.unlinkSync(p); console.log('حُذف: ' + p); }
}
const photos = path.join(DATA_DIR, 'photos');
if (fs.existsSync(photos)) {
  fs.rmSync(photos, { recursive: true, force: true });
  console.log('حُذفت الصور: ' + photos);
}
console.log('');
console.log('تم المسح. شغّل "npm start" وهيجهّز بيانات الشركة التجريبية من جديد.');
