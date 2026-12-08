#!/usr/bin/env bash
# تشغيل تطبيق الموظف وفتحه في المتصفح
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js مش متسطّب. نزّل Node 20 أو أحدث من https://nodejs.org."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "بنسطّب الحزم (مرة واحدة)…"
  npm install --no-audit --no-fund
fi
node scripts/launch.js
