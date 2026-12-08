'use strict';
/* نفق HTTPS سريع لتطبيق الموظف — cloudflared quick tunnel
   بيستخدم عشان الكاميرا والموقع يشتغلوا من الموبايل، لأن المتصفح بيسمح بيهم
   من https أو من localhost بس.

   الخطوات: لو cloudflared مش موجود بينزّله في مجلد bin، بعد كده بيفتح نفق
   على التطبيق المحلي (بورت 3000 افتراضيًا) وبيطبع العنوان https + كود QR. */

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.TUNNEL_TARGET_PORT || process.env.PORT || 3000);
const TARGET = process.env.TUNNEL_TARGET || `http://localhost:${PORT}`;
const BIN_DIR = path.join(__dirname, '..', 'bin');
const RELEASE = 'https://github.com/cloudflare/cloudflared/releases/latest/download/';

function assetName() {
  const p = process.platform, a = process.arch;
  if (p === 'win32') return a === 'arm64' ? 'cloudflared-windows-arm64.exe' : 'cloudflared-windows-amd64.exe';
  if (p === 'linux') return a === 'arm64' ? 'cloudflared-linux-arm64' : 'cloudflared-linux-amd64';
  if (p === 'darwin') return a === 'arm64' ? 'cloudflared-darwin-arm64.tgz' : 'cloudflared-darwin-amd64.tgz';
  return null;
}

function localBin() {
  const name = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  const p = path.join(BIN_DIR, name);
  return fs.existsSync(p) ? p : null;
}

function onPath() {
  const r = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' });
  return r.status === 0 ? 'cloudflared' : null;
}

async function download() {
  const asset = assetName();
  if (!asset) throw new Error(`مش مدعوم على النظام ده: ${process.platform}/${process.arch}`);
  fs.mkdirSync(BIN_DIR, { recursive: true });
  const url = RELEASE + asset;
  console.log('بننزّل cloudflared من GitHub… (' + asset + ')');
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('تنزيل cloudflared فشل: HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const name = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';

  if (asset.endsWith('.tgz')) {
    const tgz = path.join(BIN_DIR, 'cloudflared.tgz');
    fs.writeFileSync(tgz, buf);
    const r = spawnSync('tar', ['-xzf', tgz, '-C', BIN_DIR], { stdio: 'inherit' });
    fs.unlinkSync(tgz);
    if (r.status !== 0) throw new Error('فك ضغط cloudflared فشل');
  } else {
    fs.writeFileSync(path.join(BIN_DIR, name), buf, { mode: 0o755 });
  }
  const out = path.join(BIN_DIR, name);
  if (!fs.existsSync(out)) throw new Error('ملف cloudflared مش موجود بعد التنزيل');
  fs.chmodSync(out, 0o755);
  return out;
}

function printQr(url) {
  let qr;
  try { qr = require('qrcode-terminal'); } catch (e) {
    console.log('(لو عايز كود QR في الكونسول: npm install qrcode-terminal)');
    return;
  }
  qr.generate(url, { small: true }, code => {
    console.log(code);
  });
}

(async () => {
  let bin = onPath() || localBin();
  if (!bin) {
    try {
      bin = await download();
    } catch (err) {
      console.error('');
      console.error('مش قادر أنزّل cloudflared: ' + err.message);
      console.error('نزّله بنفسك من: https://github.com/cloudflare/cloudflared/releases');
      console.error('وحطّه في مجلد bin جوه تطبيق الموظف باسم cloudflared.exe (ويندوز) أو cloudflared.');
      process.exit(1);
    }
  }
  console.log('cloudflared: ' + bin);
  console.log('بنفتح نفق على: ' + TARGET);

  const cf = spawn(bin, ['tunnel', '--url', TARGET, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'] });

  let printed = false;
  const onData = chunk => {
    const text = chunk.toString();
    process.stdout.write(text.split('\n').map(l => l && !l.includes('trycloudflare.com') ? '  · ' + l : l).join('\n'));
    if (printed) return;
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text);
    if (!m) return;
    printed = true;
    const url = m[0];
    setTimeout(() => {
      console.log('');
      console.log('==============================================================');
      console.log('  تطبيق الموظف شغال على:');
      console.log('  ' + url);
      console.log('');
      console.log('  افتح العنوان ده على الموبايل — أو امسح الكود تحت:');
      printQr(url);
      console.log('');
      console.log('  ملاحظات:');
      console.log('  · العنوان ده مؤقت وبيتغير كل مرة تشغّل فيها الأمر.');
      console.log('  · لازم تطبيق الموظف يبقى شغال (start.bat) وسيرفر الشركة كمان.');
      console.log('  · لو العنوان اللي في إعدادات التطبيق هو http://localhost:4000');
      console.log('    فالتطبيق بيكلم سيرفر الشركة من نفس اللابتوب، فالموبايل مش محتاجه.');
      console.log('==============================================================');
      console.log('');
    }, 300);
  };
  cf.stdout.on('data', onData);
  cf.stderr.on('data', onData);
  cf.on('exit', code => {
    console.log('النفق اتقفل (كود ' + code + ').');
    process.exit(code || 0);
  });

  process.on('SIGINT', () => { cf.kill('SIGINT'); setTimeout(() => process.exit(0), 300); });
})().catch(err => {
  console.error('خطأ: ' + err.message);
  process.exit(1);
});
