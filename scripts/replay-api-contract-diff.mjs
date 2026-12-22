#!/usr/bin/env node
// Inventory: node scripts/replay-api-contract-diff.mjs --inventory
// Replay: node scripts/replay-api-contract-diff.mjs --nest URL --rust URL --cases FILE [--smoke]
// FILE (or - for stdin) is an ordered array. Copy inventory entries, substitute path
// parameters in `path` (leave `route` unchanged), add headers, body or bodyBase64,
// expectedStatus, SSE eventTypes, or Socket.IO auth, payload, setup events and optional replyEvent.
// Only use isolated disposable databases: both sides receive the same mutations.
// CI seed jobs supply NEST_PG17_SEED_SHA256 and RUST_PG17_SEED_SHA256 separately.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const { values: opts } = parseArgs({ options: {
  nest: { type: 'string' }, rust: { type: 'string' }, cases: { type: 'string' },
  inventory: { type: 'boolean' }, smoke: { type: 'boolean' },
} });
const modulesDir = fileURLToPath(new URL('../apps/api/src/modules/', import.meta.url));
const requireWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
const timeout = 10000;
const check = (condition, message) => { if (!condition) throw new Error(message); };
const key = ({ module, method, route, event }) => JSON.stringify([module, method, route, event]);

async function inventory() {
  const { default: ts } = await import('typescript');
  const files = readdirSync(modulesDir, { recursive: true }).sort()
    .filter(f => f.endsWith('.ts') && !/\.(test|spec|d)\.ts$/.test(f));
  const events = new Map();
  const sources = [];
  for (const file of files) {
    const source = readFileSync(join(modulesDir, file), 'utf8');
    for (const [, name, event] of source.matchAll(/const (STUDIO_LIVE_\w+_EVENT)\s*=\s*"([^"]+)"/g)) {
      events.set(name, event);
    }
    if (/@(Controller|SubscribeMessage)\b/.test(source)) sources.push([file, source]);
  }
  const entries = [];
  const decorators = node => (ts.getDecorators(node) ?? []).map(d => d.expression)
    .filter(ts.isCallExpression).map(call => [call.expression.getText(), call.arguments[0]]);
  const literal = arg => {
    if (!arg) return '';
    check(ts.isStringLiteralLike(arg), `Non-literal route: ${arg.getText()}`);
    return arg.text;
  };
  for (const [file, source] of sources) {
    const module = file.split(/[\\/]/)[0];
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    for (const cls of tree.statements.filter(ts.isClassDeclaration)) {
      const root = decorators(cls).find(([name]) => name === 'Controller');
      for (const member of cls.members.filter(ts.isMethodDeclaration)) {
        for (const [name, arg] of decorators(member)) {
          if (name === 'SubscribeMessage') {
            const event = events.get(arg.getText()) ?? literal(arg);
            entries.push({ module, method: 'WS', event });
          } else if (root && /^(Get|Head|Post|Put|Delete|Patch|Options|All|Sse)$/.test(name)) {
            const route = `/api/${literal(root[1])}/${literal(arg)}`.replace(/\/+/g, '/').replace(/\/$/, '');
            entries.push({ module, method: name.toUpperCase(), route, path: route });
          }
        }
      }
    }
  }
  const modules = new Set(entries.map(e => e.module));
  const ws = entries.filter(e => e.method === 'WS').length;
  const sse = entries.filter(e => e.method === 'SSE').length;
  console.error(`inventory: ${modules.size} modules, ${entries.length - ws - sse} HTTP, ${ws} WS, ${sse} SSE`);
  check(modules.size >= 61 && ws >= 25 && sse >= 1 && entries.length - ws - sse >= 1043, 'Incomplete controller inventory');
  check(new Set(entries.map(key)).size === entries.length, 'Ambiguous controller entries');
  return entries;
}

function shape(value, name = '') {
  if (value === null) return null;
  if (Buffer.isBuffer(value) || value instanceof ArrayBuffer) return { binary: value.byteLength };
  if (Array.isArray(value)) return value.map(item => shape(item));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .map(([k, v]) => [k, shape(v, k)]));
  // Compare discriminants, not volatile IDs, dates or token values.
  return /^(code|status|statusCode|ok|success|type|event)$/.test(name) ? [typeof value, value] : typeof value;
}

function validatePath(c) {
  check(typeof c.path === 'string' && /^\/api\//.test(c.path) && !/[\\#]/.test(c.path), 'Invalid path');
  const path = new URL(c.path, 'http://localhost').pathname;
  const parts = path.split('/');
  const route = c.route.split('/');
  check(parts.length === route.length && route.every((part, i) => part.startsWith(':')
    ? parts[i] && !parts[i].startsWith(':') : part === parts[i]), 'Unresolved or mismatched path');
}

async function http(base, c) {
  const headers = new Headers(c.headers);
  let body;
  if ('bodyBase64' in c) body = Buffer.from(c.bodyBase64, 'base64');
  else if ('body' in c) {
    body = JSON.stringify(c.body);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }
  const res = await fetch(base + c.path, { method: c.method, headers, body,
    redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  const mime = res.headers.get('content-type')?.split(';')[0].toLowerCase() ?? '';
  const data = Buffer.from(await res.arrayBuffer());
  const payload = !data.length ? null : /[/+]json$/.test(mime)
    ? shape(JSON.parse(data.toString('utf8'))) : createHash('sha256').update(data).digest('hex');
  return responseContract(res, mime, payload);
}

function responseContract(res, mime, payload) {
  const cookies = res.headers.getSetCookie().map(v => v.split(';').map((part, i) => {
    const [name, arg] = part.trim().split('=');
    return !i || /^(expires|max-age)$/i.test(name) ? name : [name.toLowerCase(), arg];
  }));
  const contractHeaders = ['location', 'cache-control', 'allow', 'www-authenticate', 'content-disposition']
    .map(name => res.headers.get(name));
  return { status: res.status, mime, contractHeaders, cookies, payload };
}

// EOF까지 기다리면 긴 스트림이 시간을 초과한다. 지정한 첫 프레임을 순서대로
// 비교하고 즉시 취소한다. 주석·빈 줄은 프레임 수에 넣지 않고, 데이터 크기도 제한한다.
async function eventStream(base, c) {
  const headers = new Headers(c.headers);
  headers.set('accept', 'text/event-stream');
  const res = await fetch(base + c.path, { method: 'GET', headers, redirect: 'manual',
    signal: AbortSignal.timeout(timeout) });
  const mime = res.headers.get('content-type')?.split(';')[0].toLowerCase() ?? '';
  if (!res.ok) {
    const body = await res.text();
    const payload = !body ? null : /[/+]json$/.test(mime) ? shape(JSON.parse(body)) : body;
    return responseContract(res, mime, payload);
  }
  check(mime === 'text/event-stream' && res.body, 'Invalid event stream response');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let bytes = 0;
  let type = '';
  let hasId = false;
  let data = [];
  const events = [];
  const maxSseBytes = 256 * 1024;
  const nextLine = (line) => {
    if (!line) {
      if (data.length) {
        const eventType = type || 'message';
        check(eventType === c.eventTypes[events.length], 'Unexpected event stream sequence');
        const raw = data.join('\n');
        let payload;
        try { payload = shape(JSON.parse(raw)); } catch { payload = raw; }
        events.push({ eventType, hasId, payload });
      }
      type = '';
      hasId = false;
      data = [];
      return;
    }
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') type = value;
    if (field === 'id') hasId = !value.includes('\0') && value.length > 0;
    if (field === 'data') data.push(value);
  };
  try {
    while (events.length < c.eventTypes.length) {
      const { value, done } = await reader.read();
      check(!done, 'Event stream ended before the expected frames');
      bytes += value.byteLength;
      check(bytes <= maxSseBytes, 'Event stream sample is too large');
      pending += decoder.decode(value, { stream: true });
      // CRLF가 두 청크로 갈리면 마지막 CR은 다음 읽기까지 둔다.
      for (let end = pending.search(/[\r\n]/); end >= 0 && events.length < c.eventTypes.length;
        end = pending.search(/[\r\n]/)) {
        if (end === pending.length - 1 && pending[end] === '\r') break;
        const width = pending.startsWith('\r\n', end) ? 2 : 1;
        nextLine(pending.slice(0, end));
        pending = pending.slice(end + width);
      }
    }
    return responseContract(res, mime, events);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function socket(base, c) {
  const { io } = requireWeb('socket.io-client');
  const client = io(`${base}/studio-live`, { transports: ['websocket'], reconnection: false,
    timeout, extraHeaders: c.headers, auth: c.auth, forceNew: true, autoConnect: false });
  const receive = event => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket event timed out')), timeout);
    const finish = fn => value => { clearTimeout(timer); fn(value); };
    client.once(event, finish(resolve));
    client.once('connect_error', finish(reject));
    client.once('disconnect', finish(reject));
  });
  try {
    const connected = receive('connect');
    client.connect();
    await connected;
    for (const s of c.setup ?? []) await client.timeout(timeout).emitWithAck(s.event, s.payload);
    if (!c.replyEvent) return shape(await client.timeout(timeout).emitWithAck(c.event, c.payload));
    const reply = receive(c.replyEvent);
    client.emit(c.event, c.payload);
    return shape(await reply);
  } finally { client.disconnect(); }
}

async function main() {
  if (opts.inventory) { console.log(JSON.stringify(await inventory(), null, 2)); return; }
  check(opts.nest && opts.rust && opts.cases, 'Required: --nest URL --rust URL --cases FILE');
  const origins = [opts.nest, opts.rust].map(input => {
    const url = new URL(input);
    check(/^https?:$/.test(url.protocol) && url.href === url.origin + '/', 'Expected an HTTP origin');
    return url.origin;
  });
  check(origins[0] !== origins[1], 'Refusing self-comparison');
  const cases = JSON.parse(readFileSync(opts.cases === '-' ? 0 : opts.cases, 'utf8'));
  check(Array.isArray(cases) && cases.length, 'Empty replay');
  const required = opts.smoke ? [] : await inventory();
  const known = new Set(required.map(key));
  const covered = new Set();
  for (const c of cases) {
    check(opts.smoke || known.has(key(c)), 'Unknown fixture route');
    if (c.method !== 'WS') validatePath(c);
    if (c.method === 'SSE' && (c.expectedStatus === undefined || c.expectedStatus < 400)) {
      check(Array.isArray(c.eventTypes) && c.eventTypes.length > 0 && c.eventTypes.length <= 32
        && c.eventTypes.every(type => typeof type === 'string' && type.length > 0),
      'Successful event streams require an expected eventTypes sequence (1–32 frames)');
    }
    if (c.expectedStatus === undefined || c.expectedStatus < 400) covered.add(key(c));
  }
  const missing = required.filter(e => !covered.has(key(e)));
  check(!missing.length, `Missing ${missing.length} contracts: ${missing.slice(0, 5).map(key).join(', ')}`);
  if (!opts.smoke) {
    const { NEST_PG17_SEED_SHA256: left, RUST_PG17_SEED_SHA256: right } = process.env;
    check(/^[a-f0-9]{64}$/.test(left ?? '') && left === right, 'Missing or unequal PG17 seed attestations');
    const ledger = await fetch(`${origins[1]}/api/health/migration-ledger`, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
    const state = await ledger.json();
    check(ledger.ok && state.runtime === 'toonstudio-core-api' && state.stranglerUpstreamConfigured === false &&
      state.rustDbAuthoritative === true, 'Rust must be standalone, not proxying Nest');
  }
  let diffs = 0;
  for (const [index, c] of cases.entries()) {
    const replay = c.method === 'WS' ? socket : c.method === 'SSE' ? eventStream : http;
    const results = await Promise.allSettled(origins.map(base => replay(base, c)));
    const [a, b] = results.map(r => r.value);
    const invalid = results.some(r => r.status !== 'fulfilled') || a === undefined ||
      (c.method !== 'WS' && (a.status >= 500 || (c.expectedStatus !== undefined ? a.status !== c.expectedStatus : a.status >= 400)));
    if (invalid || !isDeepStrictEqual(a, b)) {
      diffs++;
      console.error(`Case ${index + 1} ${key(c)}: ${invalid ? 'invalid response' : 'contract differs'}`);
    }
  }
  console.log(JSON.stringify({ scope: opts.smoke ? 'smoke' : 'full', cases: cases.length, diffs,
    cutoverReady: !opts.smoke && diffs === 0 }));
  if (diffs) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 2; });
