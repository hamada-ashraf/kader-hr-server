'use strict';
/* عامل خلفي يحمل اتصال Postgres ويعطي الواجهة الأمامية إجابات متزامنة.
   السبب: كل كود التطبيق مكتوب بأسلوب better-sqlite3 المتزامن، فنحافظ عليه كما هو. */
const { workerData } = require('worker_threads');
const { Client } = require('pg');

const flag = new Int32Array(workerData.sab);
const out = workerData.port;
const client = new Client({ connectionString: workerData.url, keepAlive: true });

function done() {
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
}

client.on('error', (e) => {
  out.postMessage({ event: 'fatal', error: String(e && e.message) });
});

client
  .connect()
  .then(() => {
    out.postMessage({ ready: true });
    done();
  })
  .catch((e) => {
    out.postMessage({ ready: false, error: String(e && e.message) });
    done();
  });

out.on('message', async (msg) => {
  try {
    const res = await client.query(msg.sql, msg.params && msg.params.length ? msg.params : undefined);
    const rows = res.rows || [];
    out.postMessage({
      id: msg.id,
      ok: true,
      rows,
      rowCount: res.rowCount == null ? 0 : res.rowCount,
      command: res.command
    });
  } catch (e) {
    out.postMessage({ id: msg.id, ok: false, error: String(e && e.message), code: e && e.code });
  }
  done();
});
