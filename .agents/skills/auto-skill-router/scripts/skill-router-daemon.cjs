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
const MCP_TOOLS = [
  {
    name: 'skill_router_route',
    description: 'Route a task query, 29-format envelope (JSON/YAML/XML/Checklist/Transcript/SARIF/HTTP/JUnit-TAP/NDJSON/GitHub-Actions/OTel-Trace/Playwright-JSON/GitLab-CI/Vitest-Jest-JSON/Cargo-Rustc-JSON/ESLint-Biome-JSON/TSC-Compiler-Log/Pytest-Console-Log/Ruff-Mypy-Pyright/Go-Test-GolangCI/Apple-Crash-IPS/Gradle-Maven-Build/Dependency-Vuln-Audit/Xcodebuild-Swift-Log/Lighthouse-WebVitals-JSON/Docker-BuildKit-Compose/Sentry-Crashlytics-JSON/Kubernetes-Kubectl-Events/Terraform-IaC-Plan), CLI command, code-fence/manifest snippet, or unified git diff across 1,700+ local skills and 24 Gemini user:* skills using SKR4+ v6.3 80-AST / 54-Diag / 60-CLI + Realized-Save Idle-Slot LPT CPM WorkPackets.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Task description, 29-format envelope, multi-turn follow-up, code/manifest snippet, unified git diff, or stacktrace' },
        topK: { type: 'number', description: 'Max orthogonal skills to return (default 3)' },
        maxContextTokens: { type: 'number', description: 'Optional context-token budget cap (keeps Top-1 and prunes excess skills into prunedByBudgetSkills)' },
        maxParallelAgents: { type: 'number', description: 'Optional worker-slot concurrency cap (1..8) for CPM wave scheduling' },
        cwd: { type: 'string', description: 'Active workspace or subdirectory path' },
        files: { type: 'string', description: 'Comma-separated active file paths (e.g. src/brush.wgsl,crates/lib.rs)' },
        priorQuery: { type: 'string', description: 'Optional prior-turn query for resolving elliptical/anaphoric follow-ups' },
        alreadyLoadedSkills: {
          oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
          description: 'Skills already loaded in the session to deduplicate so all topK slots return net-new incremental skills',
        },
        gitChanged: { type: 'boolean', description: 'Auto-detect dirty workspace files via pure-JS .git/index DIRC sensor' },
        gemini: { type: 'boolean', description: 'Include Gemini cloud-DB virtual user:* skills' },
        capsule: { type: 'boolean', description: 'Include section-aware workflow/gate capsules' },
        plan: { type: 'boolean', description: 'Include 4-phase Execution DAG, subagent workPackets & collective coverage' },
      },
      required: ['query'],
    },
  },
  {
    name: 'skill_router_plan',
    description: 'Synthesize a deterministic 4-phase Execution DAG (01 Architecture/Schema -> 02 Core Engine -> 03 UX/Prose Polish -> 04 Verification/Audit) with subagent workPackets, CPM timeline offsets, wall-clock savings (realizedSaveSec), idle worker-slot capacity (idleWorkerSlotSec), slack float, concurrency caps, escalation policies, handoff artifact contracts, token budget utilization, and collective coverage.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Multi-step task, follow-up request, or unified git diff' },
        topK: { type: 'number', description: 'Max orthogonal skills to sequence (default 4)' },
        maxContextTokens: { type: 'number', description: 'Optional context-token budget cap' },
        maxParallelAgents: { type: 'number', description: 'Optional worker-slot concurrency cap (1..8)' },
        cwd: { type: 'string' },
        files: { type: 'string' },
        priorQuery: { type: 'string' },
        alreadyLoadedSkills: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        gitChanged: { type: 'boolean' },
        gemini: { type: 'boolean' },
      },
      required: ['query'],
    },
  },
  {
    name: 'skill_router_route_batch',
    description: 'Route a batch of 1..16 task tickets or sub-tasks in one sub-millisecond call, with optional sequential session chaining (accumulating alreadyLoadedSkills + priorQuery across steps).',
    inputSchema: {
      type: 'object',
      properties: {
        queries: { type: 'array', items: { type: 'string' }, description: 'List of 1..16 task queries to route' },
        chainSession: { type: 'boolean', description: 'Accumulate loaded skills & prior query across batch items (default false)' },
        topK: { type: 'number' },
        maxContextTokens: { type: 'number' },
        maxParallelAgents: { type: 'number' },
        cwd: { type: 'string' },
        files: { type: 'string' },
        alreadyLoadedSkills: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        gemini: { type: 'boolean' },
        plan: { type: 'boolean' },
      },
      required: ['queries'],
    },
  },
  {
    name: 'skill_router_explain',
    description: 'Explain per-facet BM25F+ scores, synergy multipliers, and query-negation penalties for a task query.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        topK: { type: 'number' },
        cwd: { type: 'string' },
        files: { type: 'string' },
        priorQuery: { type: 'string' },
        alreadyLoadedSkills: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        gemini: { type: 'boolean' },
      },
      required: ['query'],
    },
  },
];
function handleMcpRequest(req, { idx, routeInternal, routeBatch }) {
  const id = req?.id ?? null;
  const method = req?.method;
  if (method === 'notifications/initialized') return id === null ? null : { jsonrpc: '2.0', id, result: {} };
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'auto-skill-router', version: '6.3.0' },
        capabilities: { tools: {} },
      },
    };
  }
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  if (method === 'tools/call') {
    const name = req?.params?.name;
    const args = req?.params?.arguments ?? {};
    if (name === 'skill_router_route_batch' && typeof routeBatch === 'function') {
      const queries = Array.isArray(args.queries) ? args.queries.slice(0, 16).map(String) : [];
      const t0 = process.hrtime.bigint();
      const items = routeBatch(queries, {
        topK: Math.max(1, Math.min(10, Number(args.topK) || 3)),
        maxContextTokens: args.maxContextTokens !== undefined ? Number(args.maxContextTokens) : undefined,
        maxParallelAgents: args.maxParallelAgents !== undefined ? Number(args.maxParallelAgents) : undefined,
        cwd: args.cwd ? String(args.cwd) : null,
        files: args.files ? String(args.files) : null,
        alreadyLoadedSkills: args.alreadyLoadedSkills ?? null,
        chainSession: Boolean(args.chainSession),
        gemini: Boolean(args.gemini),
        plan: Boolean(args.plan),
      });
      const routeUs = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));
      const payload = { ok: true, indexedSkills: idx.N, routeUs, count: items.length, items };
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload },
      };
    }
    if (name !== 'skill_router_route' && name !== 'skill_router_plan' && name !== 'skill_router_explain') {
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown tool: ' + String(name) } };
    }
    const defaultTopK = name === 'skill_router_plan' ? 4 : 3;
    const t0 = process.hrtime.bigint();
    const out = routeInternal(String(args.query || ''), {
      topK: Math.max(1, Math.min(10, Number(args.topK) || defaultTopK)),
      maxContextTokens: args.maxContextTokens !== undefined ? Number(args.maxContextTokens) : undefined,
      maxParallelAgents: args.maxParallelAgents !== undefined ? Number(args.maxParallelAgents) : undefined,
      cwd: args.cwd ? String(args.cwd) : null,
      files: args.files ? String(args.files) : null,
      priorQuery: args.priorQuery ? String(args.priorQuery) : null,
      alreadyLoadedSkills: args.alreadyLoadedSkills ?? null,
      gitChanged: Boolean(args.gitChanged),
      gemini: Boolean(args.gemini),
      capsule: Boolean(args.capsule),
      plan: name === 'skill_router_plan' || Boolean(args.plan),
      explain: name === 'skill_router_explain',
    });
    const routeUs = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));
    const payload = { ok: true, indexedSkills: idx.N, routeUs, ...out };
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: payload,
      },
    };
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + String(method) } };
}
function runMcpServer({ loadBinaryIndex, compileVirtualCatalog, routeInternal, routeBatch }) {
  const idx = loadBinaryIndex();
  compileVirtualCatalog(idx);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try { parsed = JSON.parse(trimmed); }
    catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
      return;
    }
    const resp = handleMcpRequest(parsed, { idx, routeInternal, routeBatch });
    if (resp !== null) process.stdout.write(JSON.stringify(resp) + '\n');
  });
}
module.exports = { DAEMON_SOCK, MCP_TOOLS, handleMcpRequest, runMcpServer, runStreamServer, runDaemonWorker, queryDaemon, handleDaemonCmd };
