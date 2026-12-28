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
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const { values: opts } = parseArgs({ options: {
  nest: { type: 'string' }, rust: { type: 'string' }, cases: { type: 'string' },
  inventory: { type: 'boolean' }, smoke: { type: 'boolean' },
} });
const modulesDir = fileURLToPath(new URL('../apps/api/src/modules/', import.meta.url));
const timeout = 10000;
const WS_CONNECTING = 0;
const WS_OPEN = 1;
const SOCKET_NAMESPACE = '/studio-live';
// Match packages/contracts/src/studio-crdt-binary-envelope.ts and syncCrdtDocumentBinary():
// up to 410 sync-diff fragments (ceil((16 MiB + 24 B) / 40 KiB)) plus 1 serverStateVector envelope.
const STUDIO_CRDT_BINARY_HEADER_BYTES = 24;
const STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES = 40 * 1024;
const STUDIO_CRDT_BINARY_SYNC_MAX_BYTES = 16 * 1024 * 1024;
const STUDIO_CRDT_BINARY_SYNC_MAX_FRAGMENTS = Math.ceil(
  (STUDIO_CRDT_BINARY_SYNC_MAX_BYTES + STUDIO_CRDT_BINARY_HEADER_BYTES)
    / STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES,
);
const MAX_BINARY_ATTACHMENTS = STUDIO_CRDT_BINARY_SYNC_MAX_FRAGMENTS + 1;
const MAX_ERROR_MESSAGE_LENGTH = 500;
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

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
const setOwn = (target, name, value) => Object.defineProperty(target, name, {
  value, enumerable: true, writable: true, configurable: true,
});
const normalizeNamespace = raw => {
  const trimmed = raw.trim().replace(/\/+$/u, '');
  return !trimmed || trimmed === '/' ? '/' : trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};
const viewToArrayBuffer = view => {
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
};

function collectSecrets(source, secrets, sensitiveParent = false) {
  if (typeof source === 'string') {
    if (source && (sensitiveParent || source.length >= 4)) secrets.add(source);
    return;
  }
  if (Array.isArray(source)) {
    for (const item of source) collectSecrets(item, secrets, sensitiveParent);
    return;
  }
  if (!isPlainObject(source)) return;
  for (const [k, v] of Object.entries(source)) {
    const isSensitive = sensitiveParent || /token|secret|auth|cookie|key|password/i.test(k);
    collectSecrets(v, secrets, isSensitive);
  }
}

function sanitizeSocketMessage(message, auth, headers) {
  const secrets = new Set();
  collectSecrets(auth, secrets);
  collectSecrets(headers, secrets);
  let clean = String(message ?? '');
  for (const secret of secrets) clean = clean.split(secret).join('[redacted]');
  return clean.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function decodeSioPacket(raw) {
  if (!raw) return null;
  const kind = raw.charCodeAt(0) - 48;
  if (kind < 0 || kind > 6) return null;
  let rest = raw.slice(1), attachments = 0, nsp = '/', id = null;
  if (kind === 5 || kind === 6) {
    const dash = rest.indexOf('-');
    if (dash <= 0 || !/^\d+$/u.test(rest.slice(0, dash))) return null;
    attachments = Number(rest.slice(0, dash));
    if (!Number.isSafeInteger(attachments) || attachments > MAX_BINARY_ATTACHMENTS) return null;
    rest = rest.slice(dash + 1);
  }
  if (rest.startsWith('/')) {
    const comma = rest.indexOf(',');
    nsp = normalizeNamespace(comma === -1 ? rest : rest.slice(0, comma));
    rest = comma === -1 ? '' : rest.slice(comma + 1);
  }
  const idMatch = /^\d+/u.exec(rest);
  if (idMatch) {
    const parsedId = Number(idMatch[0]);
    if (!Number.isSafeInteger(parsedId)) return null;
    id = parsedId;
    rest = rest.slice(idMatch[0].length);
  }
  if (!rest) return { kind, attachments, nsp, id, data: undefined };
  try { return { kind, attachments, nsp, id, data: JSON.parse(rest) }; } catch { return null; }
}

function reconstructBinary(value, buffers) {
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
      const resolved = reconstructBinary(value[i], buffers);
      if (!resolved.ok) return resolved;
      out[i] = resolved.value;
    }
    return { ok: true, value: out };
  }
  if (!isPlainObject(value)) return { ok: true, value };
  if (value._placeholder === true && typeof value.num === 'number') {
    return Number.isInteger(value.num) && value.num >= 0 && value.num < buffers.length
      ? { ok: true, value: buffers[value.num] } : { ok: false };
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const resolved = reconstructBinary(v, buffers);
    if (!resolved.ok) return resolved;
    setOwn(out, k, resolved.value);
  }
  return { ok: true, value: out };
}

function encodeSioPacket(kind, nsp, id, data) {
  const normalizedNsp = normalizeNamespace(nsp);
  const prefix = `4${kind}${normalizedNsp !== '/' ? `${normalizedNsp},` : ''}${id !== null ? String(id) : ''}`;
  return data === undefined ? prefix : `${prefix}${JSON.stringify(data)}`;
}

async function socket(base, c) {
  const parsed = new URL(base);
  const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${parsed.host}/socket.io/?EIO=4&transport=websocket`;
  const headers = c.headers && typeof c.headers === 'object'
    ? Object.fromEntries(Object.entries(c.headers).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]))
    : undefined;
  const hasHeaders = Boolean(headers && Object.keys(headers).length > 0);
  const wsCtor = globalThis.WebSocket;
  check(typeof wsCtor === 'function', 'Node built-in WebSocket is unavailable');

  let ws;
  let initError = null;
  try {
    ws = hasHeaders ? new wsCtor(wsUrl, { headers }) : new wsCtor(wsUrl);
    ws.binaryType = 'arraybuffer';
  } catch (error) {
    initError = sanitizeSocketMessage(error instanceof Error ? error.message : 'Socket initialization failed', c.auth, headers);
  }
  if (initError !== null) throw new Error(initError);

  let connected = false;
  let protocolClosed = false;
  let nextAckId = 0;
  let pendingBinary = null;
  let connectWaiter = null;
  const pendingAcks = new Map();
  const eventWaiters = new Map();

  const trySend = data => {
    if (ws.readyState !== WS_OPEN) return false;
    try { ws.send(data); return true; } catch { return false; }
  };
  const failAll = error => {
    if (connectWaiter) {
      const waiter = connectWaiter;
      connectWaiter = null;
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    for (const waiter of pendingAcks.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    pendingAcks.clear();
    for (const list of eventWaiters.values()) {
      for (const waiter of list) {
        clearTimeout(waiter.timer);
        waiter.reject(error);
      }
    }
    eventWaiters.clear();
  };
  const dispatchPacket = (packet, buffers) => {
    const resolved = buffers.length > 0 ? reconstructBinary(packet.data, buffers) : { ok: true, value: packet.data };
    if (!resolved.ok) {
      protocolClosed = true;
      failAll(new Error('Invalid Socket.IO binary attachment'));
      return;
    }
    const payload = resolved.value;
    if (packet.kind === 0) {
      connected = true;
      if (connectWaiter) {
        const waiter = connectWaiter;
        connectWaiter = null;
        clearTimeout(waiter.timer);
        waiter.resolve();
      }
    } else if (packet.kind === 4) {
      protocolClosed = true;
      const rawMsg = typeof payload === 'string' && payload.trim() ? payload
        : isPlainObject(payload) && typeof payload.message === 'string' && payload.message.trim() ? payload.message
          : 'Socket connection rejected';
      failAll(new Error(sanitizeSocketMessage(rawMsg, c.auth, headers)));
    } else if (packet.kind === 1) {
      protocolClosed = true;
      failAll(new Error('Socket disconnected'));
    } else if (packet.kind === 2 || packet.kind === 5) {
      if (!Array.isArray(payload) || typeof payload[0] !== 'string') return;
      const [eventName, firstArg] = payload;
      const list = eventWaiters.get(eventName);
      if (!list || !list.length) return;
      const waiter = list.shift();
      if (!list.length) eventWaiters.delete(eventName);
      clearTimeout(waiter.timer);
      waiter.resolve(firstArg);
    } else if (packet.id !== null) {
      const waiter = pendingAcks.get(packet.id);
      if (!waiter) return;
      pendingAcks.delete(packet.id);
      clearTimeout(waiter.timer);
      waiter.resolve(Array.isArray(payload) ? payload[0] : undefined);
    }
  };
  const handleText = raw => {
    if (!raw) return;
    const tag = raw[0], rest = raw.slice(1);
    if (tag === '0') {
      trySend(encodeSioPacket(0, SOCKET_NAMESPACE, null, c.auth));
      return;
    }
    if (tag === '2') {
      trySend(`3${rest}`);
      return;
    }
    if (tag === '1') {
      protocolClosed = true;
      failAll(new Error('Socket disconnected'));
      return;
    }
    if (tag !== '4') return;
    pendingBinary = null;
    const packet = decodeSioPacket(rest);
    if (!packet || packet.nsp !== SOCKET_NAMESPACE) return;
    if ((packet.kind === 5 || packet.kind === 6) && packet.attachments > 0) {
      pendingBinary = { packet, expected: packet.attachments, buffers: [] };
      return;
    }
    dispatchPacket(packet, []);
  };
  const handleBinary = buffer => {
    if (!pendingBinary) return;
    pendingBinary.buffers.push(buffer);
    if (pendingBinary.buffers.length < pendingBinary.expected) return;
    const ready = pendingBinary;
    pendingBinary = null;
    dispatchPacket(ready.packet, ready.buffers);
  };

  ws.onmessage = event => {
    if (protocolClosed) return;
    if (typeof event.data === 'string') return handleText(event.data);
    if (event.data instanceof ArrayBuffer) return handleBinary(event.data);
    if (ArrayBuffer.isView(event.data)) return handleBinary(viewToArrayBuffer(event.data));
    protocolClosed = true;
    failAll(new Error('Unsupported WebSocket frame type'));
  };
  ws.onerror = () => { /* onclose always follows WebSocket errors and rejects pending waiters once. */ };
  ws.onclose = () => {
    if (protocolClosed) return;
    failAll(new Error(connected ? 'Socket disconnected' : 'Socket connection failed'));
  };

  const waitForConnect = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      connectWaiter = null;
      reject(new Error('Socket connect timed out'));
    }, timeout);
    connectWaiter = { resolve, reject, timer };
  });
  const waitForEvent = eventName => new Promise((resolve, reject) => {
    const list = eventWaiters.get(eventName) ?? [];
    const waiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        const current = eventWaiters.get(eventName);
        if (current) {
          const next = current.filter(item => item !== waiter);
          if (next.length) eventWaiters.set(eventName, next);
          else eventWaiters.delete(eventName);
        }
        reject(new Error('Socket event timed out'));
      }, timeout),
    };
    list.push(waiter);
    eventWaiters.set(eventName, list);
  });
  const emitWithAck = (eventName, payload) => new Promise((resolve, reject) => {
    const ackId = nextAckId++;
    const timer = setTimeout(() => {
      pendingAcks.delete(ackId);
      reject(new Error('Socket ack timed out'));
    }, timeout);
    pendingAcks.set(ackId, { resolve, reject, timer });
    if (!trySend(encodeSioPacket(2, SOCKET_NAMESPACE, ackId, [eventName, payload]))) {
      clearTimeout(timer);
      pendingAcks.delete(ackId);
      reject(new Error('Socket is not open'));
    }
  });

  try {
    await waitForConnect();
    for (const s of c.setup ?? []) await emitWithAck(s.event, s.payload);
    if (!c.replyEvent) return shape(await emitWithAck(c.event, c.payload));
    const reply = waitForEvent(c.replyEvent);
    if (!trySend(encodeSioPacket(2, SOCKET_NAMESPACE, null, [c.event, c.payload]))) {
      failAll(new Error('Socket is not open'));
    }
    return shape(await reply);
  } finally {
    const wasConnected = connected;
    connected = false;
    protocolClosed = true;
    failAll(new Error('Socket closed'));
    if (wasConnected && ws.readyState === WS_OPEN) trySend(encodeSioPacket(1, SOCKET_NAMESPACE, null));
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    if (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN) {
      try { ws.close(1000, 'client disconnect'); } catch { /* Socket is already closing. */ }
    }
  }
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
