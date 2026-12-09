/** 공급자 HTTP 경계만 대체한다. 제품 업로드·해시·복원·SQLite·OPFS 코드는 그대로 실행한다. */
import { createHash } from 'node:crypto';

export const CLOUD_FIXTURE_TOKEN = 'explicit-personal-cloud-http-fixture-not-real';
export const CLOUD_FIXTURE_DATE = '2026-12-09T00:00:00.000Z';
const digest = value => createHash('sha256').update(value).digest('hex');
const json = (body, status = 200, headers = {}) => ({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
function check(value, message) { if (!value) throw new Error(message); }

function readDriveQueryLiteral(query, openQuoteIndex) {
  let value = '';
  for (let i = openQuoteIndex + 1; i < query.length; i += 1) {
    const ch = query[i];
    if (ch === '\\') {
      if (i + 1 >= query.length) return null;
      const next = query[i + 1];
      value += next === "'" || next === '\\' ? next : '\\' + next;
      i += 1;
      continue;
    }
    if (ch === "'") return { value, closeIndex: i };
    value += ch;
  }
  return null;
}

export function extractDriveQueryName(query) {
  const prefix = "name='";
  const start = query.indexOf(prefix);
  if (start < 0) return undefined;
  return readDriveQueryLiteral(query, start + prefix.length - 1)?.value;
}

export function extractDriveQueryParent(query) {
  for (let i = 0; i < query.length; i += 1) {
    if (query[i] !== "'") continue;
    const literal = readDriveQueryLiteral(query, i);
    if (!literal) return undefined;
    if (query.startsWith(' in parents', literal.closeIndex + 1)) return literal.value;
    i = literal.closeIndex;
  }
  return undefined;
}

export function createCloudProviderFixture(provider, report) {
  const files = new Map(); const folders = new Map(); const sessions = new Map();
  folders.set('root', { id: 'root', name: 'app', parent: null });
  let sequence = 0; let corruptOnce = null;
  const google = file => ({ id: file.id, name: file.name, version: file.version, size: String(file.bytes.length), modifiedTime: CLOUD_FIXTURE_DATE, trashed: false });
  const dropbox = file => ({ '.tag': 'file', id: file.id, name: file.name, rev: file.version, size: file.bytes.length, server_modified: CLOUD_FIXTURE_DATE, path_display: file.path, content_hash: digest(file.bytes) });
  const graph = file => ({ id: file.id, name: file.name, eTag: file.version, size: file.bytes.length, lastModifiedDateTime: CLOUD_FIXTURE_DATE, file: {}, '@microsoft.graph.downloadUrl': 'https://fixture.storage.live.com/download/' + file.id });
  const metadata = file => provider === 'google-drive' ? google(file) : provider === 'dropbox' ? dropbox(file) : graph(file);
  const folder = item => ({ id: item.id, name: item.name, folder: {}, mimeType: 'application/vnd.google-apps.folder' });
  const pathFrom = (id, parts) => {
    let current = id;
    for (const name of parts) {
      const found = [...folders.values(), ...files.values()].find(item => item.parent === current && item.name === name);
      if (!found) return null; current = found.id;
    }
    return folders.get(current) ?? files.get(current) ?? null;
  };
  function addFile(name, bytes, { parent = null, path = name } = {}) {
    check(![...files.values()].some(file => file.parent === parent && file.path === path), 'Fixture가 기존 원격 파일을 덮어쓰려 했습니다.');
    check(bytes.length > 0 && bytes.length < 16 * 1024 * 1024, 'Fixture 원본 바이트 한도를 넘었습니다.');
    const id = provider + '-file-' + ++sequence;
    const file = { id, name, path, parent, version: '1', bytes: Buffer.from(bytes) }; files.set(id, file);
    report.transfers.push({ provider, operation: 'upload-completed', id, name, bytes: bytes.length, sha256: digest(bytes) });
    if (name.endsWith('.toonstudio-backup')) {
      const manifest = JSON.parse(bytes.toString('utf8'));
      check(manifest.provider === provider && manifest.providerAccountId === provider + '-actual-account', '백업이 실제 fixture 계정과 다릅니다.');
      for (const ref of manifest.assets) {
        const source = files.get(ref.remote.id);
        check(source && ref.hash === 'sha256:' + digest(source.bytes) && ref.bytes === source.bytes.length, 'manifest 게시 전에 원본이 없거나 해시가 다릅니다.');
        check(report.transfers.some(entry => entry.provider === provider && entry.operation === 'download' && entry.id === source.id && entry.sha256 === digest(source.bytes)), 'manifest 게시 전에 실제 원본 readback이 없습니다.');
      }
      check(!bytes.includes(Buffer.from(CLOUD_FIXTURE_TOKEN)), '인증 토큰이 manifest에 포함됐습니다.');
      report.published.push({ provider, id, manifest, sha256: digest(bytes) });
    }
    return file;
  }
  function download(file) {
    check(file, 'Fixture 다운로드 파일이 없습니다.');
    let bytes = file.bytes;
    if (corruptOnce === file.id) { corruptOnce = null; bytes = Buffer.from(bytes); bytes[bytes.length - 1] ^= 1; }
    report.transfers.push({ provider, operation: 'download', id: file.id, name: file.name, bytes: bytes.length, sha256: digest(bytes) });
    return { status: 200, body: bytes, contentType: 'application/octet-stream', headers: { 'content-length': String(bytes.length) } };
  }
  function beginSession(name, parent) {
    const id = 'session-' + ++sequence; sessions.set(id, { name, parent, parts: [], offset: 0 });
    return provider === 'google-drive' ? 'https://www.googleapis.com/upload/drive/v3/files?upload_id=' + id : 'https://sn3302.up.1drv.com/up/' + id;
  }
  function putSession(id, headers, body) {
    const session = sessions.get(id); check(session, '알 수 없는 업로드 세션입니다.');
    check(!headers.authorization, '사전 인증 업로드 세션에 OAuth 토큰이 전달됐습니다.');
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(headers['content-range'] ?? '');
    check(range && Number(range[1]) === session.offset && body.length === Number(range[2]) - Number(range[1]) + 1, '업로드 바이트 범위가 다릅니다.');
    session.parts.push(body); session.offset += body.length;
    const partial=session.offset<Number(range[3]);const no308=headers['x-guploader-no-308']==='yes';
    report.chunks.push({provider,range:headers['content-range'],bytes:body.length,sha256:digest(body),receivedEnd:session.offset-1,no308,responseStatus:partial?(provider==='google-drive'?(no308?200:308):202):201});
    if (partial) return provider === 'google-drive'
      ? { status: no308?200:308, body: '', headers: { Range: 'bytes=0-' + (session.offset - 1), ...(no308?{'X-HTTP-Status-Code-Override':'308'}:{}) } }
      : json({ nextExpectedRanges: [session.offset + '-'] }, 202);
    check(session.offset === Number(range[3]), '업로드 최종 길이가 다릅니다.');
    const file = addFile(session.name, Buffer.concat(session.parts), { parent: session.parent }); sessions.delete(id);
    return json(metadata(file), 201);
  }
  async function handle(request) {
    const url = new URL(request.url()); const method = request.method(); const headers = request.headers();
    const body = request.postDataBuffer() ?? Buffer.alloc(0);
    const data = body.length && headers['content-type']?.includes('application/json') ? JSON.parse(body.toString('utf8')) : null;
    const unauthenticated = method === 'PUT' || url.hostname === 'fixture.storage.live.com';
    check(unauthenticated ? !headers.authorization : headers.authorization === 'Bearer ' + CLOUD_FIXTURE_TOKEN, 'Fixture 외 인증 또는 사전 인증 주소의 토큰 전달입니다.');
    report.requests.push({ provider, host: url.host, path: url.pathname, method, authorization: headers.authorization ? 'explicit-fixture' : 'none' });
    if (provider === 'google-drive') {
      if (url.hostname === 'openidconnect.googleapis.com') return json({ sub: provider + '-actual-account' });
      if (url.pathname === '/upload/drive/v3/files') {
        if (method === 'PUT') return putSession(url.searchParams.get('upload_id'), headers, body);
        check(method === 'POST' && Array.isArray(data?.parents), 'Drive 새 파일 resumable 계약이 다릅니다.');
        return { status: 200, body: '', headers: { Location: beginSession(data.name, data.parents[0]) } };
      }
      if (url.pathname === '/drive/v3/files') {
        if (method === 'POST') {
          check(data.mimeType === 'application/vnd.google-apps.folder', 'Drive 폴더 이외의 POST입니다.');
          const item = { id: 'folder-' + ++sequence, name: data.name, parent: data.parents[0] }; folders.set(item.id, item); return json({ id: item.id });
        }
        const q = url.searchParams.get('q') ?? ''; const name = extractDriveQueryName(q);
        if (q.includes("mimeType='application/vnd.google-apps.folder'")) {
          const parent = extractDriveQueryParent(q);
          return json({ files: [...folders.values()].filter(item => item.name === name && item.parent === parent).map(folder) });
        }
        return json({ files: [...files.values()].filter(file => name ? file.name === name : file.name.endsWith('.toonstudio-backup')).map(google), incompleteSearch: false });
      }
      const match = /^\/drive\/v3\/files\/([^/]+)$/u.exec(url.pathname);
      if (match) { const file = files.get(decodeURIComponent(match[1])); check(file, 'Drive file ID가 없습니다.'); return url.searchParams.get('alt') === 'media' ? download(file) : json(google(file)); }
    }
    if (provider === 'dropbox') {
      if (url.pathname.endsWith('/users/get_current_account')) return json({ account_id: provider + '-actual-account' });
      if (url.pathname.endsWith('/files/create_folder_v2')) {
        folders.set(data.path, { id: data.path, name: data.path.split('/').at(-1), parent: null }); return json({ metadata: { '.tag': 'folder' } });
      }
      if (url.pathname.endsWith('/files/list_folder')) return json({ entries: [...files.values()].map(dropbox), cursor: 'done', has_more: false });
      if (url.pathname.endsWith('/files/get_metadata')) {
        const file = files.get(data.path) ?? [...files.values()].find(item => item.path === data.path);
        if (file) return json(dropbox(file));
        if (folders.has(data.path)) return json({ '.tag': 'folder', id: data.path });
        return { ...json({ error_summary: 'path/not_found/' }, 409), expectedMissing: true };
      }
      const argument = JSON.parse(headers['dropbox-api-arg'] ?? 'null');
      if (url.pathname.endsWith('/files/upload_session/start')) {
        check(argument.close === false && body.length === 8 * 1024 * 1024, 'Dropbox 시작 조각 계약이 다릅니다.');
        const id = 'dropbox-session-' + ++sequence; sessions.set(id, { parts: [body], offset: body.length });
        report.chunks.push({ provider, operation: 'start', bytes: body.length, sha256: digest(body), receivedEnd: body.length - 1, responseStatus: 200 });
        return json({ session_id: id });
      }
      if (url.pathname.endsWith('/files/upload_session/append_v2') || url.pathname.endsWith('/files/upload_session/finish')) {
        const session = sessions.get(argument.cursor?.session_id); check(session && session.offset === argument.cursor.offset && body.length > 0, 'Dropbox 조각 순서 또는 원본 길이가 다릅니다.');
        session.parts.push(body); session.offset += body.length; check(session.offset < 16 * 1024 * 1024, 'Dropbox fixture 누적 용량 한도를 넘었습니다.');
        const finish = url.pathname.endsWith('/finish');
        report.chunks.push({ provider, operation: finish ? 'finish' : 'append', bytes: body.length, sha256: digest(body), receivedEnd: session.offset - 1, responseStatus: 200 });
        if (!finish) { check(argument.close === false, 'Dropbox 중간 조각을 닫았습니다.'); return json(null); }
        const commit = argument.commit; check(commit.mode['.tag'] === 'add' && commit.strict_conflict && !commit.autorename, 'Dropbox 완료가 덮어쓰기 모드를 사용했습니다.');
        const file = addFile(commit.path.split('/').at(-1), Buffer.concat(session.parts), { path: commit.path }); sessions.delete(argument.cursor.session_id);
        return json(dropbox(file));
      }
      if (url.pathname.endsWith('/files/upload')) {
        check(argument.mode['.tag'] === 'add' && argument.strict_conflict && !argument.autorename, 'Dropbox가 덮어쓰기 모드를 사용했습니다.');
        return json(dropbox(addFile(argument.path.split('/').at(-1), body, { path: argument.path })));
      }
      if (url.pathname.endsWith('/files/download')) {
        const file = files.get(argument.path); check(file && file.version === argument.rev, 'Dropbox rev가 다릅니다.'); return download(file);
      }
    }
    if (provider === 'onedrive') {
      if (url.hostname === 'sn3302.up.1drv.com') return putSession(url.pathname.split('/').at(-1), headers, body);
      if (url.hostname === 'fixture.storage.live.com') return download(files.get(url.pathname.split('/').at(-1)));
      if (url.pathname === '/v1.0/me') return json({ id: provider + '-actual-account' });
      if (url.pathname === '/v1.0/me/drive/special/approot') return json(folder(folders.get('root')));
      const match = /^\/v1\.0\/me\/drive\/items\/([^/:]+)(.*)$/u.exec(url.pathname); check(match, 'Graph 경로가 다릅니다.');
      const parent = decodeURIComponent(match[1]); const rest = match[2];
      if (rest === '/children') {
        if (method === 'GET') return json({ value: [...folders.values(), ...files.values()].filter(item => item.parent === parent).map(item => files.has(item.id) ? graph(item) : folder(item)) });
        check(data['@microsoft.graph.conflictBehavior'] === 'fail', 'Graph 폴더 conflict 정책이 다릅니다.');
        const existing = [...folders.values()].find(item => item.parent === parent && item.name === data.name);
        if (existing) return { ...json({ error: { code: 'nameAlreadyExists' } }, 409), expectedMissing: true };
        const created = { id: 'folder-' + ++sequence, name: data.name, parent }; folders.set(created.id, created); return json(folder(created), 201);
      }
      if (rest.endsWith(':/createUploadSession')) {
        check(method === 'POST' && data.item['@microsoft.graph.conflictBehavior'] === 'fail', 'Graph 세션이 replace를 사용했습니다.');
        return json({ uploadUrl: beginSession(data.item.name, parent), expirationDateTime: '2099-01-01T00:00:00.000Z' });
      }
      const item = rest.startsWith(':/') ? pathFrom(parent, rest.slice(2).split('/').map(decodeURIComponent)) : files.get(parent) ?? folders.get(parent);
      return item ? json(files.has(item.id) ? graph(item) : folder(item)) : { ...json({ error: { code: 'itemNotFound' } }, 404), expectedMissing: true };
    }
    throw new Error('허용되지 않은 공급자 fixture 요청: ' + method + ' ' + url.href);
  }
  return { provider, files, handle, corruptNextDownload: id => { corruptOnce = id; }, metadata,
    summaries: () => [...files.values()].map(file => ({ id: file.id, name: file.name, version: file.version, bytes: file.bytes.length, sha256: digest(file.bytes) })) };
}
