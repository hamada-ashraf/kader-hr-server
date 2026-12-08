#!/usr/bin/env bash
# اختبار تطبيق الموظف (حزمة مستقلة):
#   بيفترض إن سيرفر الشركة شغال على COMPANY_URL (افتراضيًا http://127.0.0.1:4000).
#   بيشغّل التطبيق على بورت لوحده → يحدد عنوان السيرفر → دخول موظف → حضور → انصراف
#   → يتأكد إن كل الشاشات بتتقدّم من التطبيق نفسه والبيانات جاية من سيرفر الشركة.
# المتطلبات: node و curl و bash، وسيرفر شركة شغال.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPANY_URL="${COMPANY_URL:-http://127.0.0.1:4000}"
PORT="${PORT:-3111}"
BASE="http://127.0.0.1:$PORT"
WORK=$(mktemp -d)
JAR="$WORK/app.cookies"
LOG="$WORK/app.log"
PID=""

say() { printf '\n=== %s\n' "$*"; }

if ! curl -sf -o /dev/null -H 'x-kdr-request: 1' "$COMPANY_URL/api/health"; then
  echo "سيرفر الشركة مش شغال على $COMPANY_URL"
  echo "شغّل حزمة الشركة الأول: cd company && npm install && npm start"
  exit 1
fi

printf '{"companyUrl":"%s"}\n' "$COMPANY_URL" > "$WORK/config.json"
PORT="$PORT" KADER_EMPLOYEE_CONFIG="$WORK/config.json" node server.js >>"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  if curl -sf -o /dev/null "$BASE/login"; then break; fi
  sleep 0.4
done

say "١) التطبيق شغال لوحده على $BASE (سيرفر الشركة: $COMPANY_URL)"
curl -s -o /dev/null -w 'GET / بدون جلسة → %{http_code} (المفروض تحويل لشاشة الدخول)\n' "$BASE/"
curl -s -o /dev/null -w 'GET /admin → %{http_code} (التطبيق مش فيه شاشة موارد بشرية)\n' "$BASE/admin"

say "٢) شاشة الدخول"
curl -s "$BASE/login" -o "$WORK/login.html" -w 'GET /login → %{http_code}\n'
grep -q "رقم الموظف" "$WORK/login.html" && echo "شاشة دخول الموظف ظاهرة."

say "٣) دخول موظف M-1031 من داخل التطبيق"
curl -s -c "$JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d '{"code":"M-1031","pin":"1234"}' "$BASE/api/login" -o "$WORK/login.json"
cat "$WORK/login.json"; echo

say "٤) شاشة الحضور ببيانات جاية من سيرفر الشركة"
curl -s -b "$JAR" "$BASE/" -o "$WORK/home.html" -w 'GET / → %{http_code}\n'
grep -q "تسجيل الحضور" "$WORK/home.html" && echo "شاشة تسجيل الحضور ظاهرة."
grep -q "تأكيد الحضور" "$WORK/home.html" && echo "زر تأكيد الحضور ظاهر."
grep -qo "المقر الرئيسي" "$WORK/home.html" >/dev/null && echo "بيانات الفرع جاية من سيرفر الشركة."

say "٥) تسجيل حضور من التطبيق (الصورة والموقع بيعدّوا على سيرفر الشركة)"
node -e "
const fs=require('fs');
const b64=fs.readFileSync('scripts/test-photo.jpg').toString('base64');
fs.writeFileSync('$WORK/body.json', JSON.stringify({lat:30.04472,lng:31.23598,accuracy:11,photo:'data:image/jpeg;base64,'+b64}));"
curl -s -b "$JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/body.json" "$BASE/api/checkin" -o "$WORK/checkin.json" -w 'POST /api/checkin → HTTP %{http_code}\n'
cat "$WORK/checkin.json"; echo

say "٦) شاشة الحضور بقت في حالة (مسجّل حضور، مستني انصراف)"
curl -s -b "$JAR" "$BASE/" -o "$WORK/home2.html"
grep -q "تأكيد الانصراف" "$WORK/home2.html" && echo "زر تأكيد الانصراف ظاهر بعد الحضور."

say "٧) تسجيل انصراف من التطبيق"
curl -s -b "$JAR" -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  --data-binary @"$WORK/body.json" "$BASE/api/checkout" -o "$WORK/checkout.json" -w 'POST /api/checkout → HTTP %{http_code}\n'
cat "$WORK/checkout.json"; echo

say "٨) الشاشة بعد الانصراف"
curl -s -b "$JAR" "$BASE/" -o "$WORK/home3.html"
grep -q "يومك اتقفل" "$WORK/home3.html" && echo "شاشة إغلاق اليوم ظاهرة."
grep -q "مدة الشغل" "$WORK/home3.html" && echo "مدة الشغل محسوبة من سيرفر الشركة."

say "٩) بقية الشاشات"
curl -s -b "$JAR" "$BASE/records" -o "$WORK/records.html" -w 'GET /records → %{http_code}\n'
grep -q "الانصراف" "$WORK/records.html" && echo "سجل الموظف فيه عمود الانصراف."
curl -s -b "$JAR" "$BASE/payslip" -o "$WORK/pay.html" -w 'GET /payslip → %{http_code}\n'
curl -s -b "$JAR" "$BASE/me" -o "$WORK/me.html" -w 'GET /me → %{http_code}\n'
grep -q "رقم الموظف" "$WORK/me.html" && echo "شاشة حسابي ظاهرة."

say "١٠) إعداد سيرفر الشركة: عنوان غلط بيترفض"
curl -s -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d '{"companyUrl":"http://127.0.0.1:9"}' "$BASE/settings" -w '\nHTTP %{http_code}\n'
say "١١) إعداد سيرفر الشركة: العنوان الصح بيتقبل"
curl -s -H 'content-type: application/json' -H 'x-kdr-request: 1' \
  -d "{\"companyUrl\":\"$COMPANY_URL\"}" "$BASE/settings" -w '\nHTTP %{http_code}\n'

say "١٢) خروج"
curl -s -b "$JAR" -H 'x-kdr-request: 1' -X POST "$BASE/api/logout" -o /dev/null -w 'POST /api/logout → %{http_code}\n'
curl -s -o /dev/null -w 'GET / بعد الخروج → %{http_code} (تحويل لشاشة الدخول)\n' "$BASE/"

say "تم الاختبار"
echo "سجل التطبيق: $LOG"
