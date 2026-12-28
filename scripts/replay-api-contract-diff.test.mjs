import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./replay-api-contract-diff.mjs', import.meta.url));
const streamPath = '/api/studio-ecosystem/events/stream';
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function attachWsDecoder(sock, onFrame) {
  let buffer = Buffer.alloc(0);
  sock.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskBytes = masked ? 4 : 0;
      if (buffer.length < offset + maskBytes + length) return;
      const payload = Buffer.from(buffer.subarray(offset + maskBytes, offset + maskBytes + length));
      if (masked) {
        const mask = buffer.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      buffer = buffer.subarray(offset + maskBytes + length);
      if (opcode === 0x09) sock.write(encodeWsFrame(0x0a, payload));
      else onFrame(opcode, payload);
    }
  });
}

async function startSocketServer(t, handler) {
  const server = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const activeSockets = new Set();
  const events = [];
  server.on('upgrade', (req, sock) => {
    activeSockets.add(sock);
    let closedResolve;
    const closed = new Promise(resolve => { closedResolve = resolve; });
    sock.on('close', () => {
      activeSockets.delete(sock);
      closedResolve();
    });
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(`${key}${WS_MAGIC}`).digest('base64');
    sock.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const sendText = text => { if (!sock.destroyed) sock.write(encodeWsFrame(0x01, text)); };
    const sendBinary = bytes => { if (!sock.destroyed) sock.write(encodeWsFrame(0x02, bytes)); };
    const closeWs = () => {
      if (!sock.destroyed && !sock.writableEnded) {
        sock.write(encodeWsFrame(0x08, Buffer.alloc(0)));
        sock.end();
      }
    };
    const record = { url: req.url, headers: req.headers, auth: undefined, received: [], pongs: [], closed };
    events.push(record);
    sendText('0{"sid":"test-sid","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":16777216}');
    attachWsDecoder(sock, (opcode, payload) => {
      if (opcode === 0x08) {
        record.clientSentClose = true;
        closeWs();
        return;
      }
      if (opcode !== 0x01) return;
      const text = payload.toString('utf8');
      if (text.startsWith('3')) {
        record.pongs.push(text.slice(1));
        return;
      }
      if (!text.startsWith('4')) return;
      record.received.push(text);
      handler({ text, sendText, sendBinary, closeWs, record });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.onTestFinished(() => {
    for (const sock of activeSockets) sock.destroy();
    server.closeAllConnections();
    server.close();
  });
  return { origin: `http://127.0.0.1:${server.address().port}`, events };
}

function parseSioText(sio) {
  const kind = Number(sio[0]);
  let rest = sio.slice(1);
  let nsp = '/';
  if (rest.startsWith('/')) {
    const comma = rest.indexOf(',');
    nsp = comma < 0 ? rest : rest.slice(0, comma);
    rest = comma < 0 ? '' : rest.slice(comma + 1);
  }
  const idMatch = /^\d+/u.exec(rest);
  const id = idMatch ? Number(idMatch[0]) : null;
  if (idMatch) rest = rest.slice(idMatch[0].length);
  const data = rest ? JSON.parse(rest) : undefined;
  return { kind, nsp, id, data };
}

function replay(args, fixture) {
  const child = spawn(process.execPath, [cli, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  const receipt = once(child, 'close');
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdin.end(fixture === undefined ? '' : JSON.stringify([fixture]));
  return receipt.then(([code]) => ({ code, stdout, stderr }));
}

test('the full route census includes the SSE contract separately from HTTP and Socket.IO', async () => {
  const { code, stdout } = await replay(['--inventory']);
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(stdout).find(row => row.method === 'SSE'), {
    module: 'studio-ecosystem', method: 'SSE', route: streamPath, path: streamPath,
  });
});

test('SSE replay checks an ordered sample without waiting for the connection to close', async t => {
  const open = async (second) => {
    const server = createServer((req, res) => {
      assert.equal(req.method, 'GET');
      assert.equal(req.headers.accept, 'text/event-stream');
      assert.equal(req.headers['last-event-id'], 'previous');
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
      res.write(': comment\r\n\r\nevent: first\r');
      setImmediate(() => {
        if (!res.destroyed) {
          res.write('\nid: opaque-1\r\ndata: {"type":"first"}\r\n\r\n');
          res.write(`event: ${second}\nid: opaque-2\ndata: {"type":"second"}\n\n`);
        }
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.onTestFinished(() => { server.closeAllConnections(); server.close(); });
    return `http://127.0.0.1:${server.address().port}`;
  };
  const [nest, rust, mismatch] = await Promise.all([open('second'), open('second'), open('unexpected')]);
  const fixture = { method: 'SSE', path: streamPath, route: streamPath, eventTypes: ['first', 'second'],
    headers: { 'last-event-id': 'previous' }, expectedStatus: 200 };
  const compare = (origin, input) => replay(['--nest', nest, '--rust', origin, '--cases', '-', '--smoke'], input);
  const passing = await compare(rust, fixture);
  assert.equal(passing.code, 0, passing.stderr);
  assert.deepEqual(JSON.parse(passing.stdout), { scope: 'smoke', cases: 1, diffs: 0, cutoverReady: false });
  const different = await compare(mismatch, fixture);
  assert.equal(different.code, 1);
  assert.equal(JSON.parse(different.stdout).diffs, 1);
  const missing = await compare(rust, { ...fixture, eventTypes: [] });
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /require an expected eventTypes sequence/);
});

test('WebSocket replay sends extraHeaders and auth, awaits setup acks, answers pings, and compares binary acks', async t => {
  const createHandler = (ackBinarySize) => ({ text, sendText, sendBinary, record }) => {
    const pkt = parseSioText(text.slice(1));
    assert.equal(pkt.nsp, '/studio-live');
    if (pkt.kind === 0) {
      record.auth = pkt.data;
      sendText('2probe');
      sendText('40/studio-live,{"sid":"ns-sid"}');
      return;
    }
    if (pkt.kind !== 2 || !Array.isArray(pkt.data)) return;
    const [eventName, payload] = pkt.data;
    if (eventName === 'studio:join') {
      sendText(`43/studio-live,${pkt.id}[${JSON.stringify({ ok: true, code: 'JOINED', room: payload.workId })}]`);
      return;
    }
    if (eventName === 'studio:crdt:binary:sync') {
      sendText(`461-/studio-live,${pkt.id}[${JSON.stringify({ ok: true, type: 'snapshot', state: { _placeholder: true, num: 0 } })}]`);
      sendBinary(Buffer.alloc(ackBinarySize, 0x2a));
    }
  };
  const [nest, rust, mismatch] = await Promise.all([
    startSocketServer(t, createHandler(6)),
    startSocketServer(t, createHandler(6)),
    startSocketServer(t, createHandler(9)),
  ]);
  const fixture = {
    module: 'creator',
    method: 'WS',
    event: 'studio:crdt:binary:sync',
    headers: {
      authorization: 'Bearer replay-header-secret',
      cookie: 'sid=replay-cookie-secret',
      'x-replay-check': 'enabled',
    },
    auth: { sessionToken: 'replay-auth-secret' },
    setup: [{ event: 'studio:join', payload: { workId: 'w-1' } }],
    payload: { workId: 'w-1' },
  };
  const compare = (origin) => replay(['--nest', nest.origin, '--rust', origin, '--cases', '-', '--smoke'], fixture);
  const passing = await compare(rust.origin);
  assert.equal(passing.code, 0, passing.stderr);
  assert.deepEqual(JSON.parse(passing.stdout), { scope: 'smoke', cases: 1, diffs: 0, cutoverReady: false });

  for (const server of [nest, rust]) {
    assert.equal(server.events.length, 1);
    const conn = server.events[0];
    assert.equal(conn.url, '/socket.io/?EIO=4&transport=websocket');
    assert.equal(conn.url.includes('replay-auth-secret'), false);
    assert.equal(conn.headers.authorization, 'Bearer replay-header-secret');
    assert.equal(conn.headers.cookie, 'sid=replay-cookie-secret');
    assert.equal(conn.headers['x-replay-check'], 'enabled');
    assert.deepEqual(conn.auth, { sessionToken: 'replay-auth-secret' });
    assert.deepEqual(conn.pongs, ['probe']);
    assert.equal(conn.clientSentClose, true);
    assert.ok(conn.received.includes('41/studio-live,'));
  }

  const different = await compare(mismatch.origin);
  assert.equal(different.code, 1);
  assert.equal(JSON.parse(different.stdout).diffs, 1);
});

test('WebSocket replay matches replyEvent including binary attachment frames', async t => {
  const createHandler = (byteSize) => ({ text, sendText, sendBinary }) => {
    const pkt = parseSioText(text.slice(1));
    if (pkt.kind === 0) {
      sendText('40/studio-live,{"sid":"ns-sid"}');
      return;
    }
    if (pkt.kind === 2 && pkt.data?.[0] === 'studio:crdt:binary:update') {
      sendText('42/studio-live,["studio:unrelated",{"ok":true}]');
      sendText('451-/studio-live,["studio:crdt:binary:broadcast",{"ok":true,"chunk":{"_placeholder":true,"num":0}}]');
      sendText('2');
      sendBinary(Buffer.alloc(byteSize, 0x7f));
    }
  };
  const [nest, rust, mismatch] = await Promise.all([
    startSocketServer(t, createHandler(4)),
    startSocketServer(t, createHandler(4)),
    startSocketServer(t, createHandler(12)),
  ]);
  const fixture = {
    module: 'creator',
    method: 'WS',
    event: 'studio:crdt:binary:update',
    replyEvent: 'studio:crdt:binary:broadcast',
    payload: { workId: 'w-2' },
  };
  const compare = (origin) => replay(['--nest', nest.origin, '--rust', origin, '--cases', '-', '--smoke'], fixture);
  const passing = await compare(rust.origin);
  assert.equal(passing.code, 0, passing.stderr);
  assert.deepEqual(JSON.parse(passing.stdout), { scope: 'smoke', cases: 1, diffs: 0, cutoverReady: false });
  assert.deepEqual(nest.events[0].pongs, ['']);
  assert.equal(nest.events[0].clientSentClose, true);

  const different = await compare(mismatch.origin);
  assert.equal(different.code, 1);
  assert.equal(JSON.parse(different.stdout).diffs, 1);
});

test('WebSocket replay rejects connect_error without leaking secrets', async t => {
  const secret = 'ultra-secret-session-value';
  const createHandler = (refuse) => ({ text, sendText, closeWs }) => {
    const pkt = parseSioText(text.slice(1));
    if (pkt.kind === 0) {
      if (refuse) {
        sendText(`44/studio-live,${JSON.stringify({ message: `unauthorized ${secret}` })}`);
        closeWs();
        return;
      }
      sendText('40/studio-live,{"sid":"ns-sid"}');
      return;
    }
    if (!refuse && pkt.kind === 2) sendText(`43/studio-live,${pkt.id}[${JSON.stringify({ ok: true })}]`);
  };
  const [nest, rust] = await Promise.all([
    startSocketServer(t, createHandler(false)),
    startSocketServer(t, createHandler(true)),
  ]);
  const fixture = {
    module: 'creator',
    method: 'WS',
    event: 'studio:join',
    auth: { sessionToken: secret },
    payload: { workId: 'w-3' },
  };
  const result = await replay(['--nest', nest.origin, '--rust', rust.origin, '--cases', '-', '--smoke'], fixture);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /invalid response/);
  assert.equal(result.stdout.includes(secret), false);
  assert.equal(result.stderr.includes(secret), false);
  assert.equal(JSON.parse(result.stdout).diffs, 1);
});

test('WebSocket replay times out cleanly and closes the socket', async t => {
  const handler = ({ text, sendText }) => {
    const pkt = parseSioText(text.slice(1));
    if (pkt.kind === 0) sendText('40/studio-live,{"sid":"ns-sid"}');
  };
  const [nest, rust] = await Promise.all([
    startSocketServer(t, handler),
    startSocketServer(t, handler),
  ]);
  const fixture = {
    module: 'creator',
    method: 'WS',
    event: 'studio:join',
    payload: { workId: 'w-timeout' },
  };
  const result = await replay(['--nest', nest.origin, '--rust', rust.origin, '--cases', '-', '--smoke'], fixture);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /invalid response/);
  assert.equal(JSON.parse(result.stdout).diffs, 1);
  await Promise.all([nest.events[0].closed, rust.events[0].closed]);
  assert.equal(nest.events[0].clientSentClose, true);
  assert.equal(rust.events[0].clientSentClose, true);
});

test('WebSocket replay accepts CRDT binary sync max fragments plus serverStateVector and rejects above the cap', async t => {
  const envelopePath = fileURLToPath(new URL('../packages/contracts/src/studio-crdt-binary-envelope.ts', import.meta.url));
  const envelopeSource = readFileSync(envelopePath, 'utf8');
  const readContractConst = name => {
    const match = new RegExp(`export const ${name} = ([\\s\\S]+?);`, 'u').exec(envelopeSource);
    assert.ok(match, `missing contract constant ${name}`);
    return match[1].replaceAll(/\s+/gu, ' ').trim();
  };
  assert.match(readContractConst('STUDIO_CRDT_BINARY_HEADER_BYTES'), /^24\b/u);
  assert.match(readContractConst('STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES'), /^40 \* 1_024$/u);
  assert.match(readContractConst('STUDIO_CRDT_BINARY_SYNC_MAX_BYTES'), /^16 \* 1_024 \* 1_024$/u);
  assert.equal(
    readContractConst('STUDIO_CRDT_BINARY_SYNC_MAX_FRAGMENTS'),
    'Math.ceil( (STUDIO_CRDT_BINARY_SYNC_MAX_BYTES + STUDIO_CRDT_BINARY_HEADER_BYTES) / STUDIO_CRDT_BINARY_SYNC_FRAGMENT_MAX_BYTES )',
  );
  const maxFragments = Math.ceil((16 * 1024 * 1024 + 24) / (40 * 1024));
  const maxAttachments = maxFragments + 1;
  assert.equal(maxAttachments, 411);

  const createSyncHandler = (fragmentCount, stateVectorBytes) => ({ text, sendText, sendBinary }) => {
    const pkt = parseSioText(text.slice(1));
    if (pkt.kind === 0) {
      sendText('40/studio-live,{"sid":"ns-sid"}');
      return;
    }
    if (pkt.kind !== 2 || pkt.data?.[0] !== 'studio:crdt:binary:sync') return;
    const totalAttachments = fragmentCount + 1;
    const fragments = Array.from({ length: fragmentCount }, (_item, num) => ({ _placeholder: true, num }));
    const ackPayload = {
      ok: true,
      data: {
        fragmentCount,
        fragments,
        serverStateVector: { _placeholder: true, num: fragmentCount },
      },
    };
    sendText(`46${totalAttachments}-/studio-live,${pkt.id}[${JSON.stringify(ackPayload)}]`);
    for (let i = 0; i < fragmentCount; i++) sendBinary(Buffer.from([i & 0xff]));
    sendBinary(Buffer.alloc(stateVectorBytes, 0x11));
  };

  const [nest, rust, mismatch, overLimit] = await Promise.all([
    startSocketServer(t, createSyncHandler(maxFragments, 1)),
    startSocketServer(t, createSyncHandler(maxFragments, 1)),
    startSocketServer(t, createSyncHandler(maxFragments, 2)),
    startSocketServer(t, createSyncHandler(maxFragments + 1, 1)),
  ]);
  const fixture = {
    module: 'creator',
    method: 'WS',
    event: 'studio:crdt:binary:sync',
    payload: { workId: 'w-large-sync' },
  };
  const compare = (left, right) => replay(['--nest', left.origin, '--rust', right.origin, '--cases', '-', '--smoke'], fixture);

  const passing = await compare(nest, rust);
  assert.equal(passing.code, 0, passing.stderr);
  assert.deepEqual(JSON.parse(passing.stdout), { scope: 'smoke', cases: 1, diffs: 0, cutoverReady: false });

  const different = await compare(nest, mismatch);
  assert.equal(different.code, 1);
  assert.equal(JSON.parse(different.stdout).diffs, 1);

  const rejected = await compare(nest, overLimit);
  assert.equal(rejected.code, 1);
  assert.match(rejected.stderr, /invalid response/);
  assert.equal(JSON.parse(rejected.stdout).diffs, 1);
}, 30_000);
