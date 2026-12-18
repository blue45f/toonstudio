'use strict';
const fs = require('node:fs');
const net = require('node:net');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const DAEMON_SOCK = '/tmp/skill-router.sock';
const DAEMON_PID = '/tmp/skill-router.pid';
function safeWrite(p, d) { try { fs.writeFileSync(p, d); return true; } catch { return false; } }
function runStreamServer({ loadBinaryIndex, compileVirtualCatalog, routeInternal }) {
  const idx = loadBinaryIndex();
  compileVirtualCatalog(idx);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const t0 = process.hrtime.bigint();
    try {
      const msg = JSON.parse(trimmed);
      if (msg.cmd === 'ping') {
        process.stdout.write(JSON.stringify({ id: msg.id ?? null, ok: true, skills: idx.N, terms: idx.T }) + '\n');
        return;
      }
      if (msg.cmd === 'stop' || msg.cmd === 'quit') {
        process.stdout.write(JSON.stringify({ id: msg.id ?? null, ok: true, stopped: true }) + '\n', () => process.exit(0));
        return;
      }
      const out = routeInternal(msg.query || '', msg.opts || {});
      const us = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));
      process.stdout.write(JSON.stringify({ id: msg.id ?? null, ok: true, routeUs: us, ...out }) + '\n');
    } catch (err) {
      process.stdout.write(JSON.stringify({ ok: false, error: String(err.message || err) }) + '\n');
    }
  });
}
function runDaemonWorker({ loadBinaryIndex, compileVirtualCatalog, routeInternal }) {
  try { if (fs.existsSync(DAEMON_SOCK)) fs.unlinkSync(DAEMON_SOCK); } catch {}
  const idx = loadBinaryIndex();
  compileVirtualCatalog(idx);
  let idleTimer = null;
  const cleanup = (srv) => {
    try { if (srv) srv.close(); } catch {}
    try { fs.unlinkSync(DAEMON_SOCK); } catch {}
    try { fs.unlinkSync(DAEMON_PID); } catch {}
  };
  const resetIdle = (srv) => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { cleanup(srv); process.exit(0); }, 30 * 60 * 1000);
    idleTimer.unref();
  };
  const server = net.createServer((conn) => {
    resetIdle(server);
    let buf = '';
    conn.setEncoding('utf8');
    conn.on('data', (chunk) => {
      buf += chunk;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      const line = buf.slice(0, nl);
      buf = '';
      try {
        const msg = JSON.parse(line);
        if (msg.cmd === 'ping') conn.end(JSON.stringify({ ok: true, pid: process.pid, skills: idx.N, terms: idx.T }) + '\n');
        else if (msg.cmd === 'stop') conn.end(JSON.stringify({ ok: true, stopped: true }) + '\n', () => { cleanup(server); process.exit(0); });
        else if (msg.cmd === 'route') conn.end(JSON.stringify({ ok: true, ...routeInternal(msg.query || '', msg.opts || {}) }) + '\n');
        else conn.end(JSON.stringify({ ok: false, error: 'unknown_cmd' }) + '\n');
      } catch (err) {
        conn.end(JSON.stringify({ ok: false, error: String(err.message || err) }) + '\n');
      }
    });
  });
  server.on('error', () => { cleanup(server); process.exit(1); });
  server.listen(DAEMON_SOCK, () => {
    try { fs.chmodSync(DAEMON_SOCK, 0o600); } catch {}
    safeWrite(DAEMON_PID, String(process.pid));
    resetIdle(server);
  });
}
function probeUnixSocketBindAllowed() {
  return new Promise((resolve) => {
    const probePath = `/tmp/skill-router-probe-${process.pid}.sock`;
    const srv = net.createServer();
    srv.once('error', (err) => resolve({ allowed: false, code: err.code || 'ERROR' }));
    srv.listen(probePath, () => {
      srv.close(() => {
        try { fs.unlinkSync(probePath); } catch {}
        resolve({ allowed: true, code: null });
      });
    });
  });
}
function queryDaemon(payload, timeoutMs = 400) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(DAEMON_SOCK)) { reject(new Error('no_sock')); return; }
    const t0 = process.hrtime.bigint();
    const client = net.createConnection(DAEMON_SOCK);
    let data = '';
    const timer = setTimeout(() => { client.destroy(); reject(new Error('timeout')); }, timeoutMs);
    client.setEncoding('utf8');
    client.on('connect', () => { client.write(JSON.stringify(payload) + '\n'); });
    client.on('data', (chunk) => { data += chunk; });
    client.on('end', () => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(data.trim());
        parsed.ipcLatencyMs = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(3));
        resolve(parsed);
      } catch (e) { reject(e); }
    });
    client.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}
async function handleDaemonCmd(entryScript, sub, restArgs, routeInternal) {
  if (sub === 'start') {
    try {
      const pong = await queryDaemon({ cmd: 'ping' }, 250);
      console.log(JSON.stringify({ status: 'already_running', ...pong }));
      return;
    } catch {}
    const probe = await probeUnixSocketBindAllowed();
    if (!probe.allowed) {
      console.log(JSON.stringify({
        status: 'sandbox_restricted',
        code: probe.code,
        fallback: 'skill-router stream (JSONL stdio IPC, 0 network syscalls) or standalone SKR4 binary CSR',
      }));
      return;
    }
    const child = spawn(process.execPath, [entryScript, '__daemon__'], { detached: true, stdio: 'ignore' });
    child.unref();
    for (let attempt = 0; attempt < 25; attempt += 1) {
      await new Promise((r) => setTimeout(r, 40));
      try {
        const pong = await queryDaemon({ cmd: 'ping' }, 250);
        console.log(JSON.stringify({ status: 'started', ...pong }));
        return;
      } catch {}
    }
    console.error('Daemon failed to start within timeout.');
    process.exit(1);
  }
  if (sub === 'stop') {
    try { console.log(JSON.stringify(await queryDaemon({ cmd: 'stop' }, 300))); }
    catch {
      try { if (fs.existsSync(DAEMON_SOCK)) fs.unlinkSync(DAEMON_SOCK); } catch {}
      console.log(JSON.stringify({ ok: true, stopped: false, note: 'not_running' }));
    }
    return;
  }
  if (sub === 'query') {
    const q = restArgs.join(' ').trim();
    try {
      const res = await queryDaemon({ cmd: 'route', query: q, opts: { topK: 3, gemini: true } }, 400);
      console.log(JSON.stringify({ transport: 'unix_socket', ...res }, null, 2));
    } catch {
      const t0 = process.hrtime.bigint();
      const out = routeInternal(q, { topK: 3, gemini: true });
      const ms = Number((Number(process.hrtime.bigint() - t0) / 1e6).toFixed(3));
      console.log(JSON.stringify({ ok: true, transport: 'direct_skr4_fallback', latencyMs: ms, ...out }, null, 2));
    }
    return;
  }
  try {
    console.log(JSON.stringify({ status: 'running', ...(await queryDaemon({ cmd: 'ping' }, 250)) }));
  } catch {
    console.log(JSON.stringify({ status: 'stopped', socket: DAEMON_SOCK }));
  }
}
module.exports = { DAEMON_SOCK, runStreamServer, runDaemonWorker, queryDaemon, handleDaemonCmd };
