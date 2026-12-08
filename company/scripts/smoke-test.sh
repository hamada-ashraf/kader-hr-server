#!/usr/bin/env bash
# اختبار نظام الشركة (السيرفر + واجهة الموارد البشرية):
#   يشغّل السيرفر → دخول موظف بالـ API → حضور بصورة → إعادة تشغيل → انصراف بصورة
#   → إعادة تشغيل تانية → الموارد البشرية تقرأ اليوم كامل وتتحقق من بصمة الصورة → مسير مرتبات.
# المتطلبات: node و curl و bash.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-4111}"
BASE="http://127.0.0.1:$PORT"
WORK=$(mktemp -d)
EMP_JAR="$WORK/emp.cookies"
EMP2_JAR="$WORK/emp2.cookies"
HR_JAR="$WORK/hr.cookies"
LOG="$WORK/server.log"
SERVER_PID=""

say() { printf '\n=== %s\n' "$*"; }

start_server() {
  PORT="$PORT" node server.js >>"$LOG" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 80); do
    if curl -sf -o /dev/null "$BASE/api/health"; then return 0; fi
    sleep 0.4
  done
  echo "السيرفر ما اشتغلش:"; tail -30 "$LOG"; exit 1
}
stop_server() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
  fi
}
trap 'stop_server' EXIT

json() { node -e "const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log(eval('d'+process.argv[2]))" "$1" "$2"; }

say "١) تشغيل السيرفر"
start_server
echo "السيرفر شغال على $BASE"
curl -s "$BASE/api/health" -H 'x-kdr-request: 1'; echo

say "٢) دخول الموظف M-1030 بالـ API"
curl -s -c "$EMP_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d '{"code":"M-1030","pin":"1234"}' "$BASE/api/login" -o "$WORK/login.json"
cat "$WORK/login.json"; echo

say "٣) تسجيل حضور حقيقي بصورة"
node -e "
const fs=require('fs');
const b64=fs.readFileSync('scripts/test-photo.jpg').toString('base64');
fs.writeFileSync('$WORK/checkin-body.json', JSON.stringify({
  lat: 30.04472, lng: 31.23598, accuracy: 11,
  photo: 'data:image/jpeg;base64,' + b64
}));"
curl -s -b "$EMP_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/checkin-body.json" "$BASE/api/checkin" -o "$WORK/checkin.json"
cat "$WORK/checkin.json"; echo

REC_ID=$(json "$WORK/checkin.json" ".record.id")
REC_SHA=$(json "$WORK/checkin.json" ".record.sha256")
echo "رقم سجل الحضور: $REC_ID"
echo "بصمة صورة الحضور: $REC_SHA"

say "٤) إعادة تشغيل السيرفر (سجل الحضور لازم يفضل موجود)"
stop_server
echo "السيرفر اتقفل."
start_server
echo "السيرفر اشتغل تاني."

say "٥) جلسة الموظف لسه شغالة بعد إعادة التشغيل"
curl -s -b "$EMP_JAR" "$BASE/api/employee/session" -o "$WORK/session.json" -w 'GET /api/employee/session → %{http_code}\n'
node -e "
const d=JSON.parse(require('fs').readFileSync('$WORK/session.json','utf8'));
console.log('الموظف: '+d.employee.code+' — '+d.employee.name+' — الوردية '+d.shift.label);
console.log('حضور النهاردة: '+(d.today?d.today.time:'لا')+' — انصراف النهاردة: '+(d.out?d.out.time:'لسه'));"

say "٦) تسجيل انصراف بصورة (بعد إعادة التشغيل)"
curl -s -b "$EMP_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/checkin-body.json" "$BASE/api/checkout" -o "$WORK/checkout.json"
cat "$WORK/checkout.json"; echo

OUT_ID=$(json "$WORK/checkout.json" ".record.id")
OUT_SHA=$(json "$WORK/checkout.json" ".record.sha256")
OUT_TIME=$(json "$WORK/checkout.json" ".record.time")
echo "رقم سجل الانصراف: $OUT_ID"
echo "وقت الانصراف (ساعة السيرفر): $OUT_TIME"

say "٧) إعادة تشغيل تانية (الحضور والانصراف لازم يفضلوا موجودين)"
stop_server
echo "السيرفر اتقفل."
start_server
echo "السيرفر اشتغل تاني."
curl -s -b "$EMP_JAR" "$BASE/api/employee/records" -o "$WORK/rec.json"
node -e "
const d=JSON.parse(require('fs').readFileSync('$WORK/rec.json','utf8'));
const today=d.records[0];
console.log('أحدث يوم في السجل: '+today.dateAr+' — حضور '+today.inTime+' — انصراف '+(today.outTime||'لسه'));"

say "٨) دخول الموارد البشرية وقراءة اليوم كامل (حضور + انصراف)"
curl -s -c "$HR_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d '{"email":"mona@delta.com.eg","password":"Kader#2026"}' "$BASE/api/admin/login" -o "$WORK/hr-login.json"
cat "$WORK/hr-login.json"; echo

curl -s -b "$HR_JAR" "$BASE/admin" -o "$WORK/admin.html" -w 'GET /admin → %{http_code}\n'
grep -q "لوحة التحكم" "$WORK/admin.html" && echo "شاشة الموارد البشرية اتفتحت."

curl -s -b "$HR_JAR" "$BASE/api/admin/dashboard" -o "$WORK/dash.json"
TODAY=$(json "$WORK/dash.json" ".today.date")
curl -s -b "$HR_JAR" "$BASE/api/admin/attendance?date=$TODAY" -o "$WORK/att.json"
node -e "
const d=JSON.parse(require('fs').readFileSync('$WORK/att.json','utf8'));
const r=d.rows.find(x=>x.code==='M-1030');
console.log('تاريخ السجل: '+d.date);
console.log('الموظف: '+r.name+' — الحضور '+r.inTime+' — الانصراف '+(r.outTime||'لسه')+' — المسافة '+r.distance+' م — الحالة '+r.state+' — المصدر '+r.source+' — صورة: '+(r.hasPhoto?'موجودة':'لا'));"

say "٩) دليل الانصراف: الصورة المخزنة والتحقق من بصمتها"
curl -s -b "$HR_JAR" "$BASE/api/admin/attendance/$OUT_ID" -o "$WORK/detail-out.json"
node -e "
const d=JSON.parse(require('fs').readFileSync('$WORK/detail-out.json','utf8'));
console.log('نوع السجل: '+d.record.kind+' — وقت السيرفر: '+d.record.serverTs);
console.log('ملاحظة السجل: '+(d.record.note||'—'));
console.log('بصمة مخزنة في قاعدة البيانات: '+d.integrity.storedSha256);
console.log('بصمة الملف على القرص:       '+d.integrity.fileSha256);
console.log('البصمتان متطابقتان: '+(d.integrity.matches?'نعم':'لا'));"

curl -s -b "$HR_JAR" "$BASE/media/attendance/$OUT_ID" -o "$WORK/downloaded-out.jpg"
echo "SHA-256 للملف المسحوب من السيرفر: $(sha256sum "$WORK/downloaded-out.jpg" | cut -d' ' -f1)"
echo "SHA-256 اللي رجع من تسجيل الانصراف: $OUT_SHA"

say "١٠) مسير مرتبات محسوب على السيرفر"
PERIOD="${TODAY:0:7}"
curl -s -b "$HR_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d "{\"period\":\"$PERIOD\"}" "$BASE/api/admin/payroll/run" -o "$WORK/run.json"
cat "$WORK/run.json"; echo
curl -s -b "$HR_JAR" "$BASE/api/admin/payroll?period=$PERIOD" -o "$WORK/pay.json"
node -e "
const d=JSON.parse(require('fs').readFileSync('$WORK/pay.json','utf8'));
const r=d.run, t=r.totals;
console.log('الشهر: '+d.label+' — نسخة القواعد: '+r.ruleVersion+' #'+r.ruleFingerprint);
console.log('عدد الموظفين: '+r.employees+' — أيام العمل: '+r.workdays);
console.log('إجمالي الإضافي: '+t.overtimeAmount.toLocaleString('en-US')+' ج.م — الصافي: '+t.net.toLocaleString('en-US')+' ج.م');
const me=r.lines.find(l=>l.code==='M-1030');
console.log('سطر M-1030: حضور '+me.presentDays+' يوم، غياب '+me.absenceDays+'، إضافي '+me.overtimeMinutes+' دقيقة، صافي '+me.net.toLocaleString('en-US')+' ج.م');"

say "١١) منع التسجيل مرتين في نفس اليوم"
curl -s -b "$EMP_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/checkin-body.json" "$BASE/api/checkin" -o "$WORK/dup-in.json" -w 'حضور تاني → HTTP %{http_code}\n'
cat "$WORK/dup-in.json"; echo
curl -s -b "$EMP_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/checkin-body.json" "$BASE/api/checkout" -o "$WORK/dup-out.json" -w 'انصراف تاني → HTTP %{http_code}\n'
cat "$WORK/dup-out.json"; echo

say "١٢) انصراف من غير حضور (موظف تاني) لازم يترفض"
curl -s -c "$EMP2_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d '{"code":"M-1031","pin":"1234"}' "$BASE/api/login" -o "$WORK/login2.json"
curl -s -b "$EMP2_JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/checkin-body.json" "$BASE/api/checkout" -o "$WORK/no-in.json" -w 'انصراف بدون حضور → HTTP %{http_code}\n'
cat "$WORK/no-in.json"; echo

say "تم الاختبار"
echo "سجل السيرفر: $LOG"
