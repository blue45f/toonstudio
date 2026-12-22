import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./replay-api-contract-diff.mjs', import.meta.url));
const streamPath = '/api/studio-ecosystem/events/stream';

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
