/** 실제 화풍 패널·세 참조 JPEG 전송·SQLite 보관함. Gemini HTTP만 명시적 fixture, 유료 요청 0회. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { storyStyleFixtureModule, measureStyleLayout } from './story-style-browser-fixture.mjs';

const flags = new Map(process.argv.slice(2).map(value => { const at = value.indexOf('='); return [value.slice(0, at < 0 ? undefined : at), at < 0 ? '1' : value.slice(at + 1)]; }));
const root = process.env.STORY_STYLE_REPO_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const phase = flags.get('--phase') ?? 'functional'; const screen = flags.get('--screen');
const condition = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
function check(value, message, details) { if (!value) throw new Error(message + (details === undefined ? '' : ': ' + JSON.stringify(details))); }
check(['functional', 'screen'].includes(phase) && (phase === 'screen' ? condition : !screen), 'functional 또는 screen(375-light 등 한 조건)을 지정해 주세요.');
const directory = path.resolve(process.env.STORY_STYLE_ARTIFACTS ?? path.join(root, '../story-style-browser-evidence'), phase === 'screen' ? screen : 'functional');
const width = Number(condition?.[1] ?? 1440); const theme = condition?.[2] ?? 'light';
const routePath = '/__story-style-browser'; const virtualId = '\0story-style-browser';
const require = createRequire(path.join(root, 'package.json')); const dependency = name => import(pathToFileURL(require.resolve(name)).href);
const [{ chromium }, { createServer }, { default: AxeBuilder }, { Image, encodePng, decode }, { measureStoryPixelContrast }] = await Promise.all([
  dependency('playwright'), dependency('vite'), dependency('@axe-core/playwright'), dependency('image-js'),
  import(pathToFileURL(path.join(root, 'scripts/story-image-export-contrast.mjs')).href),
]);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const names = ['StoryStyleReferencePanel.tsx', 'StoryStyleRecipePanel.tsx', 'use-story-style-recipe.ts', 'use-story-style-auth.ts', 'story-style-analysis.ts', 'story-style-recipe.ts', 'plotr-device-store.ts', 'story-document-validation.ts', 'story-image-generation.ts', 'story-durable-image-plan.ts'];
const sources = names.map(name => 'apps/web/src/domains/creator/planning/story-beats/' + name).concat([
  'apps/web/src/domains/creator/ai/studio-drawing-style-library.ts', 'apps/web/src/domains/creator/ai/studio-drawing-style-model.ts',
  'apps/web/src/shared/ai/user-ai-transport.ts', 'apps/web/src/shared/ai/user-ai-store.ts',
  'apps/web/src/app/styles/globals.css', 'apps/web/src/app/styles/design-themes.css', 'apps/web/src/app/styles/unified-theme-contract.css', 'scripts/story-image-export-contrast.mjs',
]);
const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await fs.readFile(path.join(root, name)))])));
const recipe = { name: '검증한 세 참조 화풍', line: '가늘고 또렷한 회색 윤곽', figure: '길쭉한 웹툰 인물 비례', color: '낮은 채도와 두 단계 셀 명암', texture: '옅은 종이 입자', background: '간결한 중경과 부드러운 공간색', visualProfile: { lineWeight: 2, proportionStyle: 'webtoon', coloringTone: 'cel', textureGrain: 12, backgroundAtmosphere: '차분한 실내' } };
const reply = { model: 'gemini-2.5-flash-fixture', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ recipe, limitations: ['명시적 고정 시험 응답이며 실제 모델의 분석 품질을 입증하지 않습니다.'] }) } }], usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 } };
const report = { phase, screen: screen ?? null, scope: '실제 StoryStyleReferencePanel·multimodal 전송 경계·입력 검증·SQLite/OPFS·계정별 공용 보관함. 전체 Studio 라우트와 실제 모델 분석 품질은 범위 밖이다.', adapter: '문서 호스트는 실제 savePlotrDocumentIfUnchanged/readback과 readCurrent를 연결한다. 공급자만 Playwright HTTP fixture이며 제품 analyzer·userAiJson·이미지 해독·저장 함수는 대체하지 않는다.', paidProviderCalls: 0, stages: [], layouts: [], requests: [], expectedCancelledRequests: [], errors: [], pageErrors: [], consoleErrors: [], httpFailures: [], failedRequests: [], unexpectedApi: [], externalRequests: [], targetCrashes: [] };
const stage = (name, data = {}) => { report.stages.push({ name, passed: true, ...data }); console.log('화풍 시험 ' + name + ' PASS'); };
let server; let browser; let page; let temporary; let origin; let holdNext = false;
const held = []; const requestRecords = new Map();
await fs.mkdir(directory, { recursive: true });
check(!await fs.access(path.join(directory, 'report.json')).then(() => true).catch(() => false), '기존 보고서를 덮지 않습니다. 새 증거 경로를 지정해 주세요.');
const disk = await fs.statfs(directory); check(Number(disk.bavail) * Number(disk.bsize) >= 128 * 1024 * 1024, '최소 128MiB 여유를 확보한 뒤 검증해 주세요.');
try {
  report.sourceSha256Before = await hashes(); report.head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  report.harness = { path: fileURLToPath(import.meta.url), sha256: hash(await fs.readFile(fileURLToPath(import.meta.url))), fixtureSha256: hash(await fs.readFile(new URL('./story-style-browser-fixture.mjs', import.meta.url))) };
  const pngs = [[36, 85, 142], [181, 99, 35], [71, 128, 76]].map((color, index) => {
    const image = new Image(160, 96, { colorModel: 'RGBA' });
    for (let y = 0; y < 96; y++) for (let x = 0; x < 160; x++) image.setPixel(x, y, x % 37 < 3 || y % 29 < 3 ? [18, 22, 30, 255] : [...color, 255]);
    const bytes = Buffer.from(encodePng(image)); return { index, dataUrl: 'data:image/png;base64,' + bytes.toString('base64'), bytes, sha256: hash(bytes) };
  });
  const files = [];
  for (const png of pngs) { const file = path.join(directory, 'reference-' + (png.index + 1) + '.png'); await fs.writeFile(file, png.bytes); files.push(file); }
  report.sourceImages = pngs.map(({ index, sha256, bytes }) => ({ index, sha256, bytes: bytes.length }));
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'toonstudio-style-browser-'));
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = '1'; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = '1';
  const dependencies = await fs.realpath(path.join(root, 'node_modules/.pnpm'));
  server = await createServer({ root: path.join(root, 'apps/web'), configFile: path.join(root, 'apps/web/vite.config.ts'), cacheDir: path.join(temporary, 'vite-cache'), logLevel: 'warn', server: { host: '127.0.0.1', port: 0, watch: null, fs: { allow: [root, dependencies] } }, plugins: [{
    name: 'story-style-browser-fixture',
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'lucide-react', '@toonstudio/react-compiler-runtime-cjs'] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return storyStyleFixtureModule(pngs.map(({ dataUrl, sha256 }) => ({ dataUrl, sha256 }))); },
    configureServer(vite) { vite.middlewares.use(routePath, async (_req, res, next) => { try {
      const html = await vite.transformIndexHtml(routePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>화풍 분석 실제 패널 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__story-style-browser"></script></body></html>'); res.setHeader('Content-Type', 'text/html'); res.end(html);
    } catch (cause) { next(cause); } }); },
  }] }); await server.listen();
  const address = server.httpServer.address(); check(address && typeof address === 'object', 'Vite 포트를 확인하지 못했습니다.'); origin = 'http://127.0.0.1:' + address.port;
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? '/tmp/chromium', headless: true, ignoreDefaultArgs: ['--disable-dev-shm-usage'], args: ['--no-sandbox', '--disable-gpu', '--enable-automation'] });
  const diagnostic = await browser.newBrowserCDPSession(); report.chromiumArguments = (await diagnostic.send('Browser.getBrowserCommandLine')).arguments;
  diagnostic.on('Target.targetCrashed', event => report.targetCrashes.push(event)); await diagnostic.send('Target.setDiscoverTargets', { discover: true });
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization,content-type' };
  await context.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    try {
      if (url.origin === 'https://generativelanguage.googleapis.com' && url.pathname === '/v1beta/openai/chat/completions') {
        if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
        check(request.method() === 'POST' && request.headers().authorization === 'Bearer explicit-style-http-fixture-not-real', '명시적 공급자 fixture 이외의 요청을 거부했습니다.');
        const raw = request.postData(); const body = request.postDataJSON();
        const images = body.messages.flatMap(message => Array.isArray(message.content) ? message.content.filter(part => part.type === 'image_url').map(part => part.image_url.url) : []);
        check(images.length === 3 && images.every(src => src.startsWith('data:image/jpeg;base64,')) && Buffer.byteLength(raw) <= 256 * 1024, '실제 참조 3장·JPEG 사본·요청 한도가 다릅니다.');
        const transmitted = images.map(src => { const bytes = Buffer.from(src.split(',')[1], 'base64'); const image = decode(bytes); return { sha256: hash(bytes), bytes: bytes.length, width: image.width, height: image.height }; });
        check(new Set(transmitted.map(item => item.sha256)).size === 3 && transmitted.every(item => item.bytes <= 60 * 1024 && Math.max(item.width, item.height) <= 384), '참조 사본이 누락·중복·크기 초과했습니다.');
        const record = { index: report.requests.length + 1, model: body.model, requestBytes: Buffer.byteLength(raw), images: transmitted, expectedCancel: false };
        report.requests.push(record); requestRecords.set(request, record);
        if (holdNext) { holdNext = false; await new Promise(resolve => held.push({ record, release: resolve })); }
        await route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(reply) }); return;
      }
      if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort('blockedbyclient'); return; }
      if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
      let body;
      if (url.pathname === '/api/auth/session') body = { authenticated: true, user: { id: 'style-browser-owner', name: '화풍 시험 계정', email: null, image: null, role: 'user' } };
      else if (url.pathname === '/api/me' || url.pathname === '/api/me/merge') body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
      else { report.unexpectedApi.push({ method: request.method(), path: url.pathname }); await route.fulfill({ status: 501, contentType: 'application/json', body: JSON.stringify({ message: '정의되지 않은 시험 API' }) }); return; }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    } catch (cause) { if (!requestRecords.get(request)?.expectedCancel) report.errors.push(cause.message); await route.abort('failed').catch(() => undefined); }
  });
  page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', cause => report.pageErrors.push(cause.message)); page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on('requestfailed', request => { const item = { url: request.url(), error: request.failure()?.errorText, providerRequestIndex: requestRecords.get(request)?.index }; if (requestRecords.get(request)?.expectedCancel && item.error === 'net::ERR_ABORTED') report.expectedCancelledRequests.push(item); else report.failedRequests.push(item); });
  const wait = async (name, read, accepts, milliseconds = 45000) => { report.currentOperation = name; const end = Date.now() + milliseconds; let value; while (Date.now() < end) { value = await read(); if (accepts(value)) return value; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error(name + ' 준비 기한 초과: ' + JSON.stringify(value)); };
  const panel = page.getByTestId('story-style-fixture'); const analysis = page.getByTestId('story-style-analysis-panel'); const preview = page.getByTestId('story-style-recipe-preview');
  const button = async locator => { await wait('버튼 활성화', () => locator.isEnabled(), Boolean); await locator.click(); };
  const openFields = async () => { const summary = page.getByText('AI 화풍 분석 · 공용 보관함', { exact: true }); await summary.waitFor(); if (await summary.locator('..').getAttribute('open') === null) await summary.click(); await analysis.waitFor(); };
  const read = index => page.evaluate(index => window.storyStyleFixture.sqlDocument(index), index);
  const open = async () => { await page.goto(origin + routePath, { waitUntil: 'domcontentloaded', timeout: 90000 }); await panel.waitFor(); await page.evaluate(value => window.storyStyleFixture.useTheme.getState().setPreference(value), theme); await openFields(); };
  const generate = analysis.getByRole('button', { name: '참조 화풍 AI 분석', exact: true });
  const consent = analysis.getByRole('checkbox');
  await open();
  const initial = await read(0); const runtime = await page.evaluate(() => window.storyStyleFixture.runtime);
  check(runtime.wasm && runtime.opfs && await generate.isDisabled(), '실제 기기 저장 또는 동의 없는 요청 차단을 확인하지 못했습니다.');
  await page.getByLabel('화풍 참조 첨부 (0/3)', { exact: true }).setInputFiles(files);
  await wait('참조 세 장 실제 저장', () => read(0), value => value.artStyle.referenceImages?.length === 3);
  const uploaded = await read(0);
  check(isDeepStrictEqual(uploaded.artStyle.referenceImages, pngs.map(png => png.dataUrl)) && isDeepStrictEqual(uploaded.cuts, initial.cuts) && await generate.isDisabled(), '참조 원본 바이트·기존 컷 또는 동의 가드가 다릅니다.');
  stage('실제 PNG 세 장 업로드·원본 바이트·기존 컷 보존', { runtime, sourceHashes: report.sourceImages });
  await consent.check(); await button(generate); await preview.waitFor();
  check(report.requests.length === 1 && isDeepStrictEqual(await read(0), uploaded), 'AI 분석이 자동으로 원고를 변경했거나 여러 번 접수했습니다.');
  stage('실제 JPEG 사본 세 장·단일 multimodal 요청·검증 미리보기');
  await button(preview.getByRole('button', { name: '확인한 특징을 작품에 적용', exact: true }));
  const applied = await wait('특징 명시 적용·기기 저장', () => read(0), value => value.artStyle.traitRecipe?.name === recipe.name);
  check(isDeepStrictEqual(applied.cuts, initial.cuts) && isDeepStrictEqual(applied.artStyle.referenceImages, uploaded.artStyle.referenceImages), '화풍 적용이 기존 컷이나 원본 참조를 변경했습니다.');
  await button(preview.getByRole('button', { name: '공용 화풍 보관함에 사본 저장', exact: true }));
  const entries = await wait('공용 SQLite 화풍 저장', () => page.evaluate(() => window.storyStyleFixture.library()), value => value.length === 1);
  const libraryRaw = await page.evaluate(() => window.storyStyleFixture.libraryRaw());
  check(entries[0].recipe.name === recipe.name && libraryRaw && !libraryRaw.includes('data:image/') && !libraryRaw.includes('explicit-style-http-fixture-not-real'), '공용 보관함이 특징 설명 외 원본·키를 저장했습니다.');
  stage('명시 적용·실제 SQLite readback·참조 없는 trait recipe 보관', { entry: entries[0], libraryBytes: Buffer.byteLength(libraryRaw) });
  if (phase === 'screen') {
    report.layouts.push(await measureStyleLayout(page, panel, theme, directory, AxeBuilder, measureStoryPixelContrast));
  } else {
    await open(); check(report.requests.length === 1, '새로고침이 공급자 요청을 자동 반복했습니다.');
    check(isDeepStrictEqual((await read(0)).artStyle.traitRecipe, recipe), '화풍 recipe가 실제 기기 재열기에서 달라졌습니다.');
    const otherBefore = await read(1); await page.evaluate(() => window.storyStyleFixture.setProject(1));
    await wait('다른 프로젝트 패널 로드', () => page.evaluate(() => window.storyStyleFixture.index === 1 && window.storyStyleFixture.read()?.projectId === window.storyStyleFixture.projects[1].project.id), Boolean); await openFields();
    await button(analysis.getByRole('button', { name: recipe.name + ' 특징 설명 가져오기', exact: true })); await preview.waitFor();
    check(isDeepStrictEqual(await read(1), otherBefore), '보관함 가져오기가 명시 적용 전에 다른 원고를 변경했습니다.');
    await button(preview.getByRole('button', { name: '확인한 특징을 작품에 적용', exact: true }));
    const otherApplied = await wait('다른 프로젝트 명시 적용', () => read(1), value => value.artStyle.traitRecipe?.name === recipe.name);
    check(isDeepStrictEqual(otherApplied.cuts, otherBefore.cuts) && isDeepStrictEqual(otherApplied.artStyle.referenceImages, otherBefore.artStyle.referenceImages) && report.requests.length === 1, '프로젝트 간 trait recipe 재사용이 기존 입력을 바꿨습니다.');
    stage('새로고침 복원·다른 프로젝트 특징 재사용·현재 참조 유지');
    await page.evaluate(() => window.storyStyleFixture.setActor('style-browser-other'));
    await wait('다른 계정 라이브러리 분리', () => analysis.getByText('저장한 화풍 특징이 없어요.', { exact: true }).count(), count => count === 1);
    check((await page.evaluate(() => window.storyStyleFixture.library('style-browser-other'))).length === 0, '다른 계정에 보관함이 노출됐습니다.');
    await page.evaluate(() => { window.storyStyleFixture.setActor('style-browser-owner'); window.storyStyleFixture.setProject(0); });
    await wait('원래 프로젝트 패널 로드', () => page.evaluate(() => window.storyStyleFixture.index === 0 && window.storyStyleFixture.read()?.projectId === window.storyStyleFixture.projects[0].project.id), Boolean); await openFields();
    const beforeLate = await read(0);
    for (const action of ['cancel', 'account-roundtrip']) {
      holdNext = true; const count = report.requests.length; await consent.check(); await button(generate);
      await wait('지연 공급자 응답 접수', () => held.length, length => length === 1);
      const pending = held.shift(); pending.record.expectedCancel = true;
      if (action === 'cancel') await analysis.getByRole('button', { name: '화풍 작업 중단', exact: true }).click();
      else report.authRoundtrip = await page.evaluate(() => window.storyStyleFixture.authRoundtrip());
      pending.release();
      await wait('중단 뒤 컨트롤 해제', () => analysis.getByRole('button', { name: '화풍 작업 중단', exact: true }).count(), value => value === 0);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      check(report.requests.length === count + 1 && await preview.count() === 0 && isDeepStrictEqual(await read(0), beforeLate), '취소 또는 A→B→A 뒤 늦은 분석 결과가 적용됐습니다.', { action });
      stage(action === 'cancel' ? '요청 중단·늦은 결과 미적용·자동 재요청 없음' : '동일 계정 왕복 세션 세대 변경·늦은 결과 미적용');
    }
  }
  report.sourceSha256After = await hashes(); check(isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After), '검증 중 제품 소스가 바뀌었습니다.');
  check(!report.pageErrors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.unexpectedApi.length && !report.externalRequests.length && !report.targetCrashes.length && !report.errors.length, '콘솔·네트워크·브라우저 오류가 있습니다.');
  check(report.layouts.every(item => item.passed), '화면 품질 기준을 통과하지 못했습니다.');
  report.passed = true;
} catch (cause) { report.passed = false; report.errors.push(cause.stack ?? String(cause)); process.exitCode = 1; }
finally {
  for (const pending of held) pending.release();
  if (page && !page.isClosed() && !report.passed) await page.screenshot({ path: path.join(directory, 'failure.png'), animations: 'disabled' }).catch(() => undefined);
  await browser?.close().catch(cause => report.errors.push('브라우저 정리: ' + cause.message));
  await server?.close().catch(cause => report.errors.push('Vite 정리: ' + cause.message));
  if (temporary) await fs.rm(temporary, { recursive: true, force: true });
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, stages: report.stages.length, layouts: report.layouts.length, requests: report.requests.length, report: path.join(directory, 'report.json') }));
}
