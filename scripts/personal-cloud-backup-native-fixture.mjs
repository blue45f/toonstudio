/** 공급자 URL/CSP는 유지하고 원본은 CDP 대신 loopback TLS로 보낸다. 외부 연결은 없다. */
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const HOSTS = new Map([
  ['www.googleapis.com', 'google-drive'], ['openidconnect.googleapis.com', 'google-drive'],
  ['api.dropboxapi.com', 'dropbox'], ['content.dropboxapi.com', 'dropbox'],
  ['graph.microsoft.com', 'onedrive'], ['sn3302.up.1drv.com', 'onedrive'], ['fixture.storage.live.com', 'onedrive'],
]);
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const WRITE_CHUNK_BYTES = 64 * 1024;

export async function createNativeCloudFixture({ directory, origin, providers, report, beforeReply, onExpectedMissing, isIntentionalAbort }) {
  const certificateDirectory = path.join(directory, 'local-fixture-tls');
  await fs.mkdir(certificateDirectory, { recursive: true });
  const keyPath = path.join(certificateDirectory, 'fixture-only-key.pem');
  const certPath = path.join(certificateDirectory, 'fixture-only-cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '1', '-nodes', '-keyout', keyPath,
    '-out', certPath, '-subj', '/CN=ToonStudio local provider fixture', '-addext', 'subjectAltName=' + [...HOSTS.keys()].map(host => 'DNS:' + host).join(',')], { stdio: 'ignore', timeout: 15000 });
  const key = await fs.readFile(keyPath); const cert = await fs.readFile(certPath);
  const spkiSha256 = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ format: 'der', type: 'spki' })).digest('base64');
  const sockets = new Set(); let closing = false;
  const tlsErrors = [];
  const cors = {
    'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'authorization,content-type,content-range,x-upload-content-type,x-upload-content-length,x-guploader-no-308,dropbox-api-arg',
    'access-control-expose-headers': 'location,range,x-http-status-code-override,content-length', 'cross-origin-resource-policy': 'cross-origin',
  };
  report.nativeFixture = { transport: 'loopback HTTP CONNECT and TLS', allowedHosts: [...HOSTS.keys()], spkiSha256,
    requestByteLimit: MAX_REQUEST_BYTES, writeChunkBytes: WRITE_CHUNK_BYTES, preflights: [], completedReplies: [], tlsErrors,
    externalConnections: 0, scope: '실제 URL·CSP·fetch·CORS·TLS 스트림을 사용하며, 공급자 응답과 이 공개 SPKI의 인증서만 테스트 대역이다.' };
  async function readRequest(request) {
    const pieces = []; let size = 0;
    for await (const piece of request) {
      size += piece.length; if (size > MAX_REQUEST_BYTES) throw new Error('Native HTTP fixture 요청 한도를 넘었습니다.');
      pieces.push(piece);
    }
    return pieces.length ? Buffer.concat(pieces, size) : Buffer.alloc(0);
  }
  async function writeResponse(response, bytes) {
    for (let start = 0; start < bytes.length; start += WRITE_CHUNK_BYTES) {
      if (!response.write(bytes.subarray(start, start + WRITE_CHUNK_BYTES))) await new Promise((resolve, reject) => {
        const cleanup = () => { response.off('drain', ready); response.off('close', closed); response.off('error', failed); };
        const ready = () => { cleanup(); resolve(); };
        const failed = cause => { cleanup(); reject(cause); };
        const closed = () => failed(new Error('Native fixture 응답 중 연결이 닫혔습니다.'));
        response.once('drain', ready); response.once('close', closed); response.once('error', failed);
      });
    }
    response.end();
  }
  const tlsServer = https.createServer({ key, cert, minVersion: 'TLSv1.2' }, async (incoming, response) => {
    const host = incoming.headers.host;
    const url = new URL(incoming.url ?? '/', 'https://' + host);
    const provider = HOSTS.get(url.hostname);
    const method = incoming.method ?? 'GET';
    try {
      if (!provider || url.protocol !== 'https:' || url.port || url.username || url.password || url.origin !== 'https://' + host) throw new Error('허용되지 않은 native 공급자 주소입니다.');
      if (method === 'OPTIONS') {
        report.nativeFixture.preflights.push({ provider, path: url.pathname, requestedMethod: incoming.headers['access-control-request-method'], requestedHeaders: incoming.headers['access-control-request-headers'] });
        response.writeHead(204, cors); response.end(); return;
      }
      const body = await readRequest(incoming);
      const headers = Object.fromEntries(Object.entries(incoming.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : value ?? '']));
      const request = { url: () => url.href, method: () => method, headers: () => headers, postDataBuffer: () => body };
      const { expectedMissing, ...reply } = await providers.get(provider).handle(request);
      if (expectedMissing) onExpectedMissing(url.href, provider, reply.status);
      await beforeReply(url, request);
      if (response.destroyed) {
        if (isIntentionalAbort(url.href)) { report.intentionalRequestAborts.push({ url: url.href, reason: '사용자 중단 이후 native 응답 연결 종료' }); return; }
        throw new Error('예상하지 않은 native 응답 연결 종료입니다.');
      }
      const bytes = Buffer.isBuffer(reply.body) ? reply.body : Buffer.from(reply.body ?? '');
      const responseHeaders = { ...cors, 'content-type': reply.contentType ?? 'application/octet-stream', 'content-length': String(bytes.length) };
      for (const [name, value] of Object.entries(reply.headers ?? {})) responseHeaders[name.toLowerCase()] = String(value);
      if (responseHeaders['content-length'] !== String(bytes.length)) throw new Error('Native fixture 응답 길이와 실제 bytes가 다릅니다.');
      response.writeHead(reply.status ?? 200, responseHeaders);
      await writeResponse(response, bytes);
      report.nativeFixture.completedReplies.push({ provider, path: url.pathname, method, status: reply.status ?? 200, bytes: bytes.length });
    } catch (cause) {
      if (closing || isIntentionalAbort(url.href)) return;
      report.errors.push(cause.message);
      if (!response.headersSent && !response.destroyed) response.writeHead(500, { ...cors, 'Content-Type': 'application/json' });
      if (!response.destroyed) response.end(JSON.stringify({ fixtureError: cause.message }));
    }
  });
  tlsServer.on('tlsClientError', cause => { if (!closing && cause.code !== 'ECONNRESET') tlsErrors.push({ code: cause.code, message: cause.message }); });
  const proxy = http.createServer((request, response) => {
    report.blockedExternal.push({ method: request.method, host: request.headers.host, path: request.url, reason: 'HTTP forwarding is disabled' });
    response.writeHead(502); response.end();
  });
  proxy.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  proxy.on('connect', (request, socket, head) => {
    let target;
    try { target = new URL('https://' + request.url); } catch { socket.destroy(); return; }
    if (!HOSTS.has(target.hostname) || target.port || target.username || target.password || !request.url.endsWith(':443')) {
      report.blockedExternal.push({ method: 'CONNECT', host: request.url, reason: 'Only bounded fixture provider hosts are accepted' }); socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n'); return;
    }
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) socket.unshift(head);
    tlsServer.emit('connection', socket); socket.resume();
  });
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', resolve); });
  const address = proxy.address(); if (!address || typeof address === 'string') throw new Error('Native loopback proxy 주소가 없습니다.');
  report.nativeFixture.proxy = 'http://127.0.0.1:' + address.port;
  return {
    proxy: { server: report.nativeFixture.proxy, bypass: '127.0.0.1,localhost' }, spkiSha256,
    async close() {
      closing = true; for (const socket of sockets) socket.destroy();
      await new Promise(resolve => proxy.close(resolve)); tlsServer.closeAllConnections();
      report.nativeFixture.closed = !proxy.listening;
    },
  };
}
