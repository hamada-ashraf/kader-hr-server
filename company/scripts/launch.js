'use strict';
/* مشغّل نظام الشركة:
   لو السيرفر شغال بالفعل بيفتح شاشة الموارد البشرية بس،
   ولو مش شغال بيشغّله ويستنى البورت يرد قبل ما يفتح المتصفح. */

const { spawn } = require('child_process');
const path = require('path');

const PORT = Number(process.env.PORT || 4000);
const URL = `http://localhost:${PORT}/admin`;
const ROOT = path.join(__dirname, '..');
const WAIT_MS = 60000;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function up() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/health`, {
      headers: { 'x-kdr-request': '1' }, signal: AbortSignal.timeout(1200)
    });
    return r.ok;
  } catch (e) { return false; }
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]]
      : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
    console.log('اتفتح في المتصفح: ' + url);
  } catch (e) {
    console.log('افتح المتصفح على: ' + url);
  }
}

(async () => {
  if (await up()) {
    console.log('نظام الشركة شغال بالفعل على المنفذ ' + PORT + ' — بنفتح الشاشة.');
    openBrowser(URL);
    return;
  }
  console.log('بنشغّل نظام الشركة… (أول مرة ممكن ياخد ثواني)');
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: 'inherit' });

  const started = Date.now();
  while (Date.now() - started < WAIT_MS) {
    await sleep(400);
    if (await up()) {
      console.log('السيرفر جاهز على المنفذ ' + PORT + '.');
      openBrowser(URL);
      return;
    }
    if (child.exitCode !== null) {
      console.log('السيرفر وقف قبل ما يجهز — شوف الرسالة فوق.');
      process.exit(1);
    }
  }
  console.log('السيرفر اتأخر في التشغيل — افتح المتصفح بنفسك على ' + URL);
})();
