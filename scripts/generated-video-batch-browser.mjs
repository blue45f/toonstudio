/** 실제 ProviderPanel·제품 CSS·SQLite/OPFS CAS. fal HTTP만 명시적 fixture이며 유료 호출은 없다. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { videoBatchFixtureModule, measureBatchLayout } from './generated-video-batch-browser-fixture.mjs';

const flags = new Map(process.argv.slice(2).map(value => { const at = value.indexOf('='); return [value.slice(0, at < 0 ? undefined : at), at < 0 ? '1' : value.slice(at + 1)]; }));
const root = process.env.VIDEO_BATCH_REPO_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const phase = flags.get('--phase') ?? 'media'; const screen = flags.get('--screen');
const condition = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
function check(value, message, details) { if (!value) throw new Error(message + (details === undefined ? '' : ': ' + JSON.stringify(details))); }
check(['media', 'screen'].includes(phase) && (phase === 'screen' ? condition : !screen), 'media 또는 screen(375-light 등 한 조건) phase를 지정해 주세요.');
const directory = path.resolve(process.env.VIDEO_BATCH_ARTIFACTS ?? path.join(root, '../generated-video-batch-evidence'), phase === 'screen' ? screen : 'media');
const port = Number(process.env.VIDEO_BATCH_PORT ?? 4201); const origin = `http://127.0.0.1:${port}`;
const width = Number(condition?.[1] ?? 1440); const theme = condition?.[2] ?? 'light';
const routePath = '/__generated-video-batch'; const virtualId = '\0generated-video-batch-fixture';
const require = createRequire(path.join(root, 'package.json'));
const dependency = name => import(pathToFileURL(require.resolve(name)).href);
const [playwright, { createServer }, { default: AxeBuilder }, { Image, encodePng }, { measureStoryPixelContrast }, { installMediaObservation }] = await Promise.all([
  dependency('playwright'), dependency('vite'), dependency('@axe-core/playwright'), dependency('image-js'),
  import(pathToFileURL(path.join(root, 'scripts/story-image-export-contrast.mjs')).href),
  import(pathToFileURL(path.join(root, 'scripts/generated-video-production-browser-fixtures.mjs')).href),
]);
const chromium = playwright.chromium ?? playwright.default?.chromium;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = ['generated-video-provider.ts', 'generated-video-provider-store.ts', 'generated-video-provider-manager.ts', 'generated-video-batch.ts', 'generated-video-submission-receipts.ts', 'GeneratedVideoProviderPanel.tsx', 'GeneratedVideoStorySources.tsx', 'GeneratedVideoBatchControls.tsx', 'generated-video-media.ts', 'generated-video-provider-manager.test.ts', 'generated-video-provider-batch.test.ts'].map(name => 'apps/web/src/domains/creator/generative/' + name);
sources.push('apps/web/src/domains/creator/planning/story-beats/story-beat-device-store.ts', 'apps/web/src/domains/creator/planning/story-beats/story-document-validation.ts', 'apps/web/src/domains/creator/storage/opfs-asset-store.ts', 'apps/web/src/app/styles/globals.css', 'apps/web/src/app/styles/design-themes.css', 'apps/web/src/app/styles/unified-theme-contract.css', 'scripts/story-image-export-contrast.mjs');
const sourceHashes = async () => Object.fromEntries(await Promise.all(sources.map(async name => [name, digest(await fs.readFile(path.join(root, name)))])));
const report = { phase, screen: screen ?? null, scope: '실제 GeneratedVideoProviderPanel·작품 컷 선택·owner/project/key 범위·HTTP 경계·SQLite/OPFS CAS·완료 영상 해독. 전체 Studio 라우트, 생성 모델 품질, 실제 공급자 비용·운영 호출, 전체 Editor 인계는 이 시험의 범위가 아님.',
  fixture: '원고는 실제 PNG 원본 5컷. fal 접수/조회/취소/다운로드 HTTP만 명시적 로컬 fixture. 완료 결과는 실제 FFmpeg WebM이며 제품 decode·저장·readback은 대체하지 않음.',
  paidProviderCalls: 0, stages: [], layouts: [], requests: [], submissions: [], cancellations: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], expectedLocalMediaAborts: [], unexpectedApi: [], blockedExternal: [], targetCrashes: [] };
const stage = (name, details = {}) => { report.stages.push({ name, passed: true, ...details }); console.log(`영상 배치 시험: ${name} PASS`); };
let server; let browser; let page; let closing = false; const observations = []; const provider = new Map(); let unknownNext = false;
await fs.mkdir(directory, { recursive: true });
const disk = await fs.statfs(directory); check(Number(disk.bavail) * Number(disk.bsize) >= 256 * 1024 * 1024, '시험 전에 최소 256MiB 여유를 확보해야 합니다.');
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = '1'; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = '1';
try {
  report.sourceSha256Before = await sourceHashes(); report.head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  report.executedHarness = { path: fileURLToPath(import.meta.url), sha256: digest(await fs.readFile(fileURLToPath(import.meta.url))), fixtureSha256: digest(await fs.readFile(new URL('./generated-video-batch-browser-fixture.mjs', import.meta.url))) };
  const pngs = [[36, 85, 142, 255], [181, 99, 35, 255]].map(color => {
    const image = new Image(160, 96, { colorModel: 'RGBA' }); for (let y = 0; y < 96; y++) for (let x = 0; x < 160; x++) image.setPixel(x, y, color);
    const bytes = Buffer.from(encodePng(image)); const dataUrl = 'data:image/png;base64,' + bytes.toString('base64'); return { dataUrl, sha256: digest(bytes), dataUrlSha256: digest(dataUrl) };
  });
  const videoPath = path.join(directory, 'provider-fixture.webm');
  if (process.env.VIDEO_BATCH_VIDEO_FIXTURE) await fs.copyFile(process.env.VIDEO_BATCH_VIDEO_FIXTURE, videoPath);
  else execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'color=c=0x24558e:s=160x96:r=12:d=1', '-an', '-c:v', 'libvpx-vp9', '-threads', '1', '-pix_fmt', 'yuv420p', videoPath], { timeout: 30000 });
  const videoBytes = await fs.readFile(videoPath); const videoHash = digest(videoBytes);
  report.fixtureHashes = { pngs: pngs.map(({ sha256, dataUrlSha256 }) => ({ sha256, dataUrlSha256 })), video: videoHash, videoBytes: videoBytes.length };
  const dependencies = await fs.realpath(path.join(root, 'node_modules/.pnpm'));
  server = await createServer({ root: path.join(root, 'apps/web'), configFile: path.join(root, 'apps/web/vite.config.ts'), cacheDir: path.join(directory, 'vite-cache'), logLevel: 'warn', server: { host: '127.0.0.1', port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } }, plugins: [{
    name: 'generated-video-batch-browser-fixture',
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-router-dom', 'lucide-react', '@toonstudio/react-compiler-runtime-cjs'] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return videoBatchFixtureModule(pngs); },
    configureServer(vite) { vite.middlewares.use(routePath, async (_req, res, next) => { try {
      const html = await vite.transformIndexHtml(routePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>영상 배치 실제 패널 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__generated-video-batch-fixture"></script></body></html>'); res.setHeader('Content-Type', 'text/html'); res.end(html);
    } catch (cause) { next(cause); } }); },
  }] }); await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? '/tmp/chromium', headless: true, ignoreDefaultArgs: ['--disable-dev-shm-usage'], args: ['--no-sandbox', '--disable-gpu', '--enable-automation'] });
  const diagnostic = await browser.newBrowserCDPSession(); report.chromiumArguments = (await diagnostic.send('Browser.getBrowserCommandLine')).arguments; report.tempDirectory = process.env.TMPDIR ?? null;
  check(!report.chromiumArguments.includes('--disable-dev-shm-usage'), 'Chromium이 실제 공유 메모리를 사용하도록 기본 인자를 제거해야 합니다.');
  diagnostic.on('Target.targetCrashed', event => report.targetCrashes.push(event)); await diagnostic.send('Target.setDiscoverTargets', { discover: true });
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await context.addInitScript(installMediaObservation, origin);
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-allow-headers': 'authorization,content-type' };
  await context.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url()); const method = request.method();
    try {
      if (url.origin === 'https://queue.fal.run') {
        if (method === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
        check(request.headers().authorization === 'Key explicit-fal-http-fixture-not-real', '명시적 fixture 키 이외의 자격증명이 공급자 경계에 도달했습니다.');
        report.requests.push({ host: url.host, path: url.pathname, method, authorizedFixture: true });
        if (method === 'POST' && url.pathname === '/fal-ai/veo3.1/fast/image-to-video') {
          const body = request.postDataJSON(); const sourceHash = digest(Buffer.from(String(body.image_url).split(',')[1] ?? '', 'base64'));
          check(body.resolution === '1080p' && body.duration === '6s' && body.aspect_ratio === '16:9' && body.generate_audio === false && pngs.some(png => png.sha256 === sourceHash), 'Veo 실제 입력 계약/해상도/원본이 다릅니다.', body);
          const prepared = await page.evaluate(() => window.videoBatchFixture.readJobs());
          const currentBatch = prepared.jobs.filter(job => job.batch?.id === prepared.jobs.findLast(job => job.state === 'submission-unknown')?.batch?.id);
          check(currentBatch.length >= 3 && currentBatch.every(job => job.sourceImage && job.ownerRefs.includes(job.sourceImage.hash) && pngs.some(png => png.dataUrlSha256 === job.sourceDataUrlSha256)), '첫 POST 전에 모든 배치 원본이 CAS·원장에 보관돼 있지 않습니다.', currentBatch);
          const id = 'fixture-video-' + (report.submissions.length + 1); provider.set(id, { state: 'IN_PROGRESS', body });
          const active = [...provider.values()].filter(job => !['COMPLETED', 'CANCELLED'].includes(job.state)).length;
          check(active <= 3, '동시 접수 한도 3개를 넘었습니다.', active);
          report.submissions.push({ id, sourceHash, input: { ...body, image_url: '[원본 PNG · 해시 별도 기록]' }, active, preparedJobs: currentBatch.map(job => ({ id: job.id, state: job.state, sourceHash: job.sourceImage.hash, ownerRefs: job.ownerRefs })) });
          if (unknownNext) { unknownNext = false; await route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ explicitFixture: 'provider accepted, response lost request_id' }) }); return; }
          const base = 'https://queue.fal.run/fal-ai/veo3.1/requests/' + id;
          await route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ request_id: id, status_url: base + '/status', response_url: base, cancel_url: base + '/cancel' }) }); return;
        }
        const match = url.pathname.match(/^\/fal-ai\/veo3\.1\/requests\/([A-Za-z0-9_-]+)(?:\/(status|cancel))?$/u); check(match && provider.has(match[1]), '알 수 없는 fixture 작업 경로입니다.', url.pathname);
        const id = match[1]; const job = provider.get(id); let body;
        if (method === 'GET' && match[2] === 'status') body = { request_id: id, status: job.state === 'CANCELLED' ? 'COMPLETED' : job.state === 'CANCELLATION_REQUESTED' ? 'IN_PROGRESS' : job.state, ...(job.state === 'CANCELLED' ? { error_type: 'client_cancelled' } : {}) };
        else if (method === 'GET' && !match[2]) { check(job.state === 'COMPLETED', '미완료 영상 결과를 요청했습니다.'); body = { video: { url: 'https://fal.media/fixture/' + id + '.webm', content_type: 'video/webm', file_size: videoBytes.length } }; }
        else if (method === 'PUT' && match[2] === 'cancel') { job.state = 'CANCELLATION_REQUESTED'; report.cancellations.push(id); body = { status: 'CANCELLATION_REQUESTED' }; }
        else throw new Error('지원하지 않는 fixture 요청: ' + method + ' ' + url.pathname);
        await route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(body) }); return;
      }
      if (url.origin === 'https://fal.media' && /^\/fixture\/fixture-video-\d+\.webm$/u.test(url.pathname)) {
        check(!request.headers().authorization && !request.headers().cookie, '산출물 다운로드에 자격증명을 전달했습니다.');
        await route.fulfill({ headers: cors, contentType: 'video/webm', body: videoBytes }); return;
      }
      if (url.origin !== origin) { report.blockedExternal.push(url.origin + url.pathname); await route.abort('blockedbyclient'); return; }
      if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
      let body;
      if (url.pathname === '/api/auth/session') body = { authenticated: true, user: { id: 'batch-browser-owner', name: '명시적 배치 검증 계정', email: null, image: null, role: 'user' } };
      else if (url.pathname === '/api/me/merge' || url.pathname === '/api/me') body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
      else { report.unexpectedApi.push({ path: url.pathname, method }); await route.fulfill({ status: 501, contentType: 'application/json', body: JSON.stringify({ message: '정의되지 않은 시험 API' }) }); return; }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    } catch (cause) { report.errors.push(cause.message); await route.abort('failed').catch(() => undefined); }
  });
  page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('crash', () => { report.rendererCrash = { observedAt: new Date().toISOString(), operation: report.currentOperation }; });
  page.on('pageerror', cause => report.errors.push(cause.message)); page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on('requestfailed', request => {
    const failed = { url: request.url(), error: request.failure()?.errorText };
    observations.push((async () => {
      if (failed.url.startsWith('blob:') && failed.error === 'net::ERR_ABORTED') {
        if (closing) { report.expectedLocalMediaAborts.push({ ...failed, reason: '정리 중 관찰된 로컬 미디어 중단' }); return; }
        const observed = await page.evaluate(async url => {
          const state = window.videoProductionMedia; const deadline = performance.now() + 2000;
          const snapshot = () => ({ lifecycle: state.urls[url], events: state.events[url] ?? [] }); let current = snapshot();
          while (!current.lifecycle?.revoked && !current.events.some(event => event.error || event.event === 'loadeddata') && performance.now() < deadline) { await new Promise(resolve => setTimeout(resolve, 25)); current = snapshot(); } return current;
        }, failed.url);
        if (!observed.events.some(event => event.error) && (observed.lifecycle?.revoked || observed.events.some(event => event.event === 'loadeddata' && event.duration > 0))) { report.expectedLocalMediaAborts.push({ ...failed, observed, reason: '실제 해독 또는 URL 해제 뒤 중단. 완료 원본 decode·해시 확인은 별도 필수.' }); return; }
        failed.observed = observed;
      }
      report.failedRequests.push(failed);
    })().catch(cause => report.failedRequests.push({ ...failed, observationError: cause.message })));
  });
  const wait = async (name, read, accepted, milliseconds = 45000) => { report.currentOperation = { name, startedAt: new Date().toISOString(), timeoutMs: milliseconds }; const until = Date.now() + milliseconds; let value; while (Date.now() < until) { value = await read(); if (accepted(value)) return value; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error(name + ' 준비 기한 초과: ' + JSON.stringify(value)); };
  const read = () => page.evaluate(() => window.videoBatchFixture.readJobs());
  const jobs = async () => (await read()).jobs;
  const waitJobs = async (name, accepted) => {
    await wait(name, () => page.evaluate(() => window.videoBatchFixture.listJobs()), accepted);
    await wait(name + ' 제품 저장·접수 처리 완료', () => panel.getByRole('combobox').first().isEnabled(), Boolean);
    const verified = await jobs();
    check(accepted(verified), name + ' 최종 원장·CAS 검증 상태가 달라졌습니다.', verified);
    return verified;
  };
  const button = async locator => { await wait('버튼 활성화', () => locator.isEnabled(), Boolean); await locator.click(); };
  const panel = page.getByTestId('generated-video-provider-panel'); const sourcePanel = page.getByTestId('generated-video-story-sources');
  const open = async () => { await page.goto(origin + routePath, { waitUntil: 'domcontentloaded', timeout: 90000 }); await panel.waitFor(); await page.evaluate(value => window.videoBatchFixture.useTheme.getState().setPreference(value), theme); await wait('원고 5컷 로드', () => sourcePanel.getByRole('checkbox').count(), count => count === 5); await wait('기기 작업 기록 준비', () => panel.getByText('저장한 작업 기록을 읽고 있어요.', { exact: true }).count(), count => count === 0); };
  const select = async count => { const boxes = sourcePanel.getByRole('checkbox'); for (let index = 0; index < 5; index++) { if (index < count) await boxes.nth(index).check(); else await boxes.nth(index).uncheck(); } };
  const submit = async count => { await panel.getByRole('combobox', { name: /^공급자 생성 해상도(?:\s|$)/u }).selectOption('1080p'); await panel.getByRole('checkbox', { name: '선택한 영상 생성 비용이 내 fal 계정에 청구될 수 있음을 확인했어요.', exact: true }).check(); await button(panel.getByRole('button', { name: `선택한 ${count}컷 일괄 생성`, exact: true })); };
  const row = requestId => panel.locator('li').filter({ has: page.getByText('요청 ID: ' + requestId, { exact: true }) });
  const refresh = async requestId => button(row(requestId).getByRole('button', { name: '작업 상태 조회', exact: true }));
  await open();
  const initial = await page.evaluate(() => ({ projects: window.videoBatchFixture.projects, runtime: window.videoBatchFixture.runtime }));
  const beforeDocument = await page.evaluate(() => window.videoBatchFixture.readDocument()); check(beforeDocument.cuts.length === 5, '실제 원고 5컷이 없습니다.');
  const projectId = initial.projects[0].project.id; const otherProjectId = initial.projects[1].project.id;
  await select(5); await panel.getByLabel('움직임·카메라·대사 설명', { exact: true }).fill('기기 보관 뒤 순차 생성하는 명시적 HTTP 시험'); await submit(5);
  let current = await waitJobs('처음 3개 접수·나머지 2개 보관', value => value.length === 5 && value.filter(job => job.providerRequestId).length === 3 && value.filter(job => job.state === 'prepared').length === 2);
  check(report.submissions.length === 3 && current.every(job => job.sourceImage && job.ownerRefs.includes(job.sourceImage.hash)), '배치 접수/원본 소유 참조가 다릅니다.');
  const batchId = current[0].batch.id; const originalIds = current.map(job => job.id); report.runtime = initial.runtime;
  stage('실제 원고 5컷·모든 원본 CAS·접수 동시 한도 3개', { batchId, ids: originalIds });
  if (phase === 'screen') { const dir = path.join(directory, 'active'); await fs.mkdir(dir, { recursive: true }); report.layouts.push({ state: 'active-batch', ...await measureBatchLayout(page, panel, theme, dir, AxeBuilder, measureStoryPixelContrast) }); }
  await button(panel.getByRole('button', { name: '남은 컷 접수 중단', exact: true })); await open();
  current = await waitJobs('새로고침으로 기록 복원', value => value.length === 5 && value.filter(job => job.providerRequestId).length === 3);
  check(report.submissions.length === 3, '재진입이 유료 POST를 자동으로 보냈습니다.');
  const firstId = current.find(job => job.batch.index === 0).providerRequestId; provider.get(firstId).state = 'COMPLETED'; await refresh(firstId);
  current = await waitJobs('완료 WebM 실제 해독·CAS 저장', value => value.some(job => job.providerRequestId === firstId && job.state === 'completed'));
  check(current.find(job => job.providerRequestId === firstId).artifactSha256 === videoHash, '완료 원본 바이트가 달라졌습니다.');
  await button(row(firstId).getByRole('button', { name: '편집에 추가', exact: true }));
  const handoff = await wait('원본 콜백 실제 해독', () => page.evaluate(() => window.videoBatchFixture.added), value => value.length === 1);
  check(handoff[0].sha256 === videoHash && handoff[0].info.durationSec > 0 && handoff[0].info.width === 160, '편집기 인계 콜백에 실제 원본이 도달하지 않았습니다.', handoff);
  check(report.submissions.length === 3, '중단한 배치가 완료 조회 뒤 자동 재개됐습니다.');
  stage('재진입 자동 접수 없음·완료 원본 해독/저장·인계 콜백', { handoff, rawHasFixtureKey: (await read()).rawHasFixtureKey });
  await panel.getByRole('checkbox', { name: '보관한 미접수 2컷의 생성 비용을 확인했어요.', exact: true }).check(); await button(panel.getByRole('button', { name: '남은 컷 접수 재개', exact: true }));
  current = await waitJobs('명시적 재개 후 네 번째 접수', value => value.filter(job => job.providerRequestId).length === 4);
  const secondId = current.find(job => job.batch.index === 1).providerRequestId; provider.get(secondId).state = 'COMPLETED'; await refresh(secondId);
  current = await waitJobs('원본 저장 후 마지막 컷 접수', value => value.filter(job => job.providerRequestId).length === 5 && value.filter(job => job.state === 'completed').length === 2);
  check(report.submissions.length === 5 && Math.max(...report.submissions.map(item => item.active)) === 3, '재개/완료 후 진행 수가 다릅니다.');
  stage('명시적 비용 재확인·남은 컷 순차 재개·완료 원본 뒤 다음 접수');
  await button(panel.getByRole('button', { name: '이 배치 접수 중단·취소 요청', exact: true }));
  current = await waitJobs('순차 취소 요청 ACK', value => value.filter(job => job.state === 'cancel-requested').length === 3);
  check(current.filter(job => job.state === 'completed').every(job => job.artifactSha256 === videoHash) && report.cancellations.length === 3, '취소가 완료 원본을 지웠거나 접수된 취소 수가 다릅니다.');
  for (const job of current.filter(job => job.state === 'cancel-requested')) { provider.get(job.providerRequestId).state = 'CANCELLED'; await refresh(job.providerRequestId); }
  await waitJobs('공급자 확인 뒤 확정 취소', value => value.filter(job => job.state === 'cancelled').length === 3);
  stage('취소 ACK/확정 취소 분리·완료 원본 보존', { cancellationOrder: report.cancellations });
  await sourcePanel.getByRole('combobox', { name: /^기기에 저장된 작품(?:\s|$)/u }).selectOption(otherProjectId); await waitJobs('다른 작품의 범위', value => value.length === 0);
  await sourcePanel.getByRole('combobox', { name: /^기기에 저장된 작품(?:\s|$)/u }).selectOption(projectId); await waitJobs('원래 작품 복원', value => value.length === 5);
  await page.evaluate(() => window.videoBatchFixture.select({ ownerId: 'another-fixture-owner' })); await waitJobs('다른 계정의 범위', value => value.length === 0);
  await page.evaluate(() => window.videoBatchFixture.select({ ownerId: window.videoBatchFixture.owner })); await waitJobs('원래 계정 복원', value => value.length === 5);
  await page.evaluate(() => window.videoBatchFixture.changeKey('different-fixture-key-not-real')); await waitJobs('다른 API 키의 범위', value => value.length === 0);
  await page.evaluate(() => window.videoBatchFixture.changeKey(window.videoBatchFixture.fixtureKey)); await waitJobs('원래 API 키 복원', value => value.length === 5);
  check(report.submissions.length === 5 && !(await read()).rawHasFixtureKey, '범위 변경 중 재과금 또는 원장 키 노출이 있었습니다.');
  stage('계정·작품·키 범위 격리와 복원');
  await wait('원고 다시 읽기', () => sourcePanel.getByRole('checkbox').count(), count => count === 5); await select(3);
  await panel.getByLabel('움직임·카메라·대사 설명', { exact: true }).fill('요청 ID 응답이 유실된 후속 배치 fixture'); unknownNext = true; await submit(3);
  await wait('실제 여섯 번째 HTTP fixture 응답', () => report.submissions.length, count => count >= 6);
  await panel.getByRole('alert').getByText('접수 결과를 확인하지 못했어요. 중복 과금을 막기 위해 자동 재접수하지 않습니다. fal 작업 내역의 요청 ID로 복구해 주세요.', { exact: true }).waitFor({ timeout: 45000 });
  current = await waitJobs('불확실 응답 처리 후 후속 2컷 중단', value => value.length === 8 && value.filter(job => job.state === 'submission-unknown').length === 1 && value.filter(job => job.state === 'prepared').length === 2);
  check(report.submissions.length === 6, '불확실 응답 처리 후 접수 수가 정확히 여섯 개가 아닙니다.', report.submissions.length);
  await open(); current = await waitJobs('미확정 접수 새로고침 복원', value => value.length === 8 && value.some(job => job.state === 'submission-unknown'));
  check(report.submissions.length === 6 && await panel.getByRole('button', { name: '남은 컷 접수 재개', exact: true }).isDisabled(), '불확실 접수를 자동/명시 재제출할 수 있습니다.');
  stage('접수 응답 유실·후속 중단·재진입 자동 재접수 방지');
  if (phase === 'screen') { const dir = path.join(directory, 'recovery'); await fs.mkdir(dir, { recursive: true }); report.layouts.push({ state: 'uncertain-recovery-with-saved-originals', ...await measureBatchLayout(page, panel, theme, dir, AxeBuilder, measureStoryPixelContrast) }); }
  const recoveredRequestId = report.submissions.at(-1).id;
  await panel.getByLabel('복구할 공급자 요청 ID', { exact: true }).fill(recoveredRequestId); await button(panel.getByRole('button', { name: '요청 ID로 복구', exact: true }));
  current = await waitJobs('사용자 ID 조회 복구', value => value.some(job => job.providerRequestId === recoveredRequestId && job.state === 'running'));
  check(report.submissions.length === 6 && current.filter(job => job.state === 'prepared').length === 2, 'ID 복구가 남은 배치를 자동 접수했습니다.');
  const afterDocument = await page.evaluate(() => window.videoBatchFixture.readDocument()); check(isDeepStrictEqual(beforeDocument, afterDocument), '영상 생성이 원고 문서나 원본 이미지를 변경했습니다.');
  check(current.filter(job => job.state === 'completed').every(job => job.artifactSha256 === videoHash), '후속 작업 중 이전 완료 원본이 변했습니다.');
  stage('명시적 요청 ID 복구·원고/기존 완료 원본 불변');
  report.finalJobs = current; report.documentUnchanged = true; report.fixtureErrors = await page.evaluate(() => window.videoBatchFixture.errors);
  await Promise.all(observations); check(!report.errors.length && !report.fixtureErrors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.unexpectedApi.length && !report.blockedExternal.length && !report.targetCrashes.length, '실제 패널 검증 중 오류가 관찰됐습니다.', report);
  check(phase !== 'screen' || report.layouts.length === 2 && report.layouts.every(item => item.passed), '패널 화면 검증이 완료되지 않았습니다.', report.layouts);
  check(!(await read()).rawHasFixtureKey, '작업 원장에 API 키 원문이 노출됐습니다.'); report.passed = true;
} catch (cause) { report.passed = false; report.failure = { message: cause.message, stack: cause.stack }; console.error(cause); }
finally {
  closing = true; if (browser) await browser.close().catch(cause => report.errors.push('browser close: ' + cause.message)); if (server) await server.close().catch(cause => report.errors.push('server close: ' + cause.message));
  await Promise.all(observations); report.cleanup = { browserDisconnected: !browser?.isConnected(), serverStopped: !server?.httpServer?.listening };
  report.sourceSha256After = await sourceHashes(); report.sourcesUnchanged = isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After);
  if (!report.sourcesUnchanged || !report.cleanup.browserDisconnected || !report.cleanup.serverStopped || report.errors.length || report.consoleErrors.length || report.httpFailures.length || report.failedRequests.length || report.unexpectedApi.length || report.blockedExternal.length || report.targetCrashes.length) report.passed = false;
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ passed: report.passed, stages: report.stages.length, layouts: report.layouts.length, report: path.join(directory, 'report.json'), cleanup: report.cleanup })); if (!report.passed) process.exitCode = 1;
}
