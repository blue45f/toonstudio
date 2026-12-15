/** 실제 채색 UI·Worker·PNG/PSD/ZIP·SQLite/OPFS. 기존 region-generate HTTP만 명시적 fixture다. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { storyColorFixtureModule, measureColorLayout } from './story-color-browser-fixture.mjs';

const flags = new Map(process.argv.slice(2).map(value => { const at = value.indexOf('='); return [value.slice(0, at < 0 ? undefined : at), at < 0 ? '1' : value.slice(at + 1)]; }));
const root = process.env.STORY_COLOR_REPO_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const phase = flags.get('--phase') ?? 'functional', screen = flags.get('--screen'), condition = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
function check(value, message, details) { if (!value) throw new Error(message + (details === undefined ? '' : ': ' + JSON.stringify(details))); }
check(['functional', 'screen'].includes(phase) && (phase === 'screen' ? condition : !screen), 'functional 또는 screen(375-light 등 한 조건)을 지정해 주세요.');
const directory = path.resolve(process.env.STORY_COLOR_ARTIFACTS ?? path.join(root, '../story-color-browser-evidence'), phase === 'screen' ? screen : 'functional');
const width = Number(condition?.[1] ?? 1440), theme = condition?.[2] ?? 'light';
const routePath = '/__story-color-browser', virtualId = '\0story-color-browser';
const require = createRequire(path.join(root, 'package.json')), dependency = name => import(pathToFileURL(require.resolve(name)).href);
const [{ chromium }, { createServer }, { default: AxeBuilder }, { Image, encodePng, decode }, { initializeCanvas, readPsd }, { unzipSync }, { measureStoryPixelContrast }] = await Promise.all([
  dependency('playwright'), dependency('vite'), dependency('@axe-core/playwright'), dependency('image-js'), dependency('ag-psd'), dependency('fflate'), import(pathToFileURL(path.join(root, 'scripts/story-image-export-contrast.mjs')).href),
]);
initializeCanvas(() => { throw new Error('PSD 검증은 실제 이미지 데이터로 수행합니다.'); }, (width, height) => ({ width, height, colorSpace: 'srgb', data: new Uint8ClampedArray(width * height * 4) }));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const names = ['StoryColorWorkbench.tsx', 'StoryColorInputs.tsx', 'StoryColorResults.tsx', 'StoryColorImportControls.tsx', 'StoryColorLineartControls.tsx', 'story-color-control-styles.ts', 'story-color-imports.ts', 'story-color-lineart.ts', 'story-color-source-origin.ts', 'story-color-archive-model.ts', 'story-color-archive.ts', 'use-story-color-workspace.ts', 'story-color-model.ts', 'story-color-source.ts', 'story-color-local.ts', 'story-color-ai.ts', 'story-color-manager.ts', 'story-color-storage.ts', 'story-color-recovery.ts', 'story-color.worker.ts', 'story-color-worker-client.ts', 'story-color-worker-protocol.ts', 'story-color-worker-runtime.ts', 'story-color-psd.ts', 'story-color-export.ts'];
const sources = names.map(name => 'apps/web/src/domains/creator/planning/story-beats/' + name).concat(['apps/web/src/domains/creator/fill/studio-underpainting-three-layer-engine.ts', 'apps/web/src/domains/creator/generative/layered-stage-api.ts', 'apps/web/src/domains/creator/studio-media-provenance.ts', 'apps/web/src/app/styles/globals.css', 'apps/web/src/app/styles/design-themes.css', 'apps/web/src/app/styles/unified-theme-contract.css', 'scripts/story-image-export-contrast.mjs']);
const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await fs.readFile(path.join(root, name)))])));
const report = { phase, screen: screen ?? null, scope: '실제 StoryColorWorkbench·Worker·원본 해상도 채색·PNG/PSD/ZIP·SQLite/OPFS. 전체 Studio 라우트와 유료 AI의 실제 채색 품질은 별도다.', adapter: '제품 함수·Worker·저장을 대체하지 않는다. 동일 출처 region-generate/status/jobs API만 명시적 HTTP fixture다.', paidProviderCalls: 0, stages: [], layouts: [], requests: [], downloads: [], expectedCancelledRequests: [], errors: [], pageErrors: [], consoleErrors: [], httpFailures: [], failedRequests: [], unexpectedApi: [], externalRequests: [], targetCrashes: [] };
const stage = (name, data = {}) => { report.stages.push({ name, passed: true, ...data }); console.log('채색 시험 ' + name + ' PASS'); };
let server, browser, page, temporary, origin, holdNext = false;
const held = [], requestRecords = new Map(), jobs = new Map();
await fs.mkdir(directory, { recursive: true });
check(!await fs.access(path.join(directory, 'report.json')).then(() => true).catch(() => false), '기존 보고서를 덮지 않습니다. 새 증거 경로를 지정해 주세요.');
const disk = await fs.statfs(directory); check(Number(disk.bavail) * Number(disk.bsize) >= 128 * 1024 * 1024, '최소 128MiB 여유를 확보한 뒤 검증해 주세요.');
try {
  report.sourceSha256Before = await hashes(); report.head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  report.harness = { path: fileURLToPath(import.meta.url), sha256: hash(await fs.readFile(fileURLToPath(import.meta.url))), fixtureSha256: hash(await fs.readFile(new URL('./story-color-browser-fixture.mjs', import.meta.url))) };
  const make = (name, width, height, kind) => {
    const image = new Image(width, height, { colorModel: 'RGBA' });
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const border = x === 4 || x === width - 5 || x === Math.floor(width / 2) || y === 4 || y === height - 5;
      image.setPixel(x, y, kind === 'palette' ? [36, 112, 178, 255] : kind === 'ai' ? x < width / 2 ? [72, 149, 210, 255] : [226, 142, 91, 255] : border ? [12, 12, 12, 255] : ['story','shared','clipboard'].includes(kind) && x < 3 ? [{story:240,shared:230,clipboard:220}[kind],240,240,255] : [255, 255, 255, 255]);
    }
    const bytes = Buffer.from(encodePng(image)); return { name, width, height, bytes, sha256: hash(bytes), dataUrl: 'data:image/png;base64,' + bytes.toString('base64') };
  };
  const inputs = [make('원본-가로.png', 320, 160, 'line'), make('원본-세로.png', 320, 960, 'line')], palette = make('A-실제-참조.png', 64, 64, 'palette'), story = make('기존-AI-원본.png', 320, 160, 'story'), ai = make('AI-명시적-응답.png', 320, 160, 'ai'), shared = make('공용-AI-원본.png',320,160,'shared'), clipboard = make('클립보드-원본.png',320,160,'clipboard');
  const selectedInputs = phase === 'screen' ? inputs.slice(0, 1) : inputs;
  for (const image of [...selectedInputs, palette]) await fs.writeFile(path.join(directory, image.name), image.bytes);
  report.sourceImages = [...selectedInputs, palette, story, shared, clipboard].map(({ name, width, height, sha256, bytes }) => ({ name, width, height, sha256, bytes: bytes.length }));
  const rights = { status: 'unknown', planAtGeneration: 'free', commercialUseAllowed: null, retroactiveUpgradeAllowed: false, rightsNoticeKo: '명시적 시험 HTTP이며 실제 모델/권리 품질 검증은 아닙니다.' };
  const status = { configured: true, provider: 'explicit-http-fixture', model: 'local-png-fixture', width: 320, height: 160, userDailyLimit: 10, references: { configured: true, model: 'local-reference-fixture', maxReferences: 4, maxEdge: 512 }, account: { planId: 'free', credits: { available: 0, reserved: 0 } }, commercialRights: rights, billing: { mode: 'free-pool', creditsPerImage: 0, externalPaidFallback: false }, quality: { applied: 'provider-default', selectable: false } };
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'toonstudio-color-browser-'));
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = '1'; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = '1';
  const dependencies = await fs.realpath(path.join(root, 'node_modules/.pnpm'));
  server = await createServer({ root: path.join(root, 'apps/web'), configFile: path.join(root, 'apps/web/vite.config.ts'), cacheDir: path.join(temporary, 'vite-cache'), logLevel: 'warn', server: { host: '127.0.0.1', port: 0, watch: null, fs: { allow: [root, dependencies] } }, plugins: [{
    name: 'story-color-browser-fixture', config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'lucide-react', '@toonstudio/react-compiler-runtime-cjs'] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return storyColorFixtureModule({ dataUrl: story.dataUrl, width: story.width, height: story.height }); },
    configureServer(vite) { vite.middlewares.use(routePath, async (_req, res, next) => { try {
      const html = await vite.transformIndexHtml(routePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>원본 채색 실제 패널 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__story-color-browser"></script></body></html>'); res.setHeader('Content-Type', 'text/html'); res.end(html);
    } catch (cause) { next(cause); } }); },
  }] }); await server.listen();
  const address = server.httpServer.address(); check(address && typeof address === 'object', 'Vite 포트를 확인하지 못했습니다.'); origin = 'http://127.0.0.1:' + address.port;
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? '/tmp/chromium', headless: true, ignoreDefaultArgs: ['--disable-dev-shm-usage'], args: ['--no-sandbox', '--disable-gpu', '--enable-automation'] });
  const diagnostic = await browser.newBrowserCDPSession(); report.chromiumArguments = (await diagnostic.send('Browser.getBrowserCommandLine')).arguments; diagnostic.on('Target.targetCrashed', event => report.targetCrashes.push(event)); await diagnostic.send('Target.setDiscoverTargets', { discover: true });
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    try {
      if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort('blockedbyclient'); return; }
      if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
      let body;
      if (url.pathname === '/api/studio-ai/layered-stage/status') body = status;
      else if (url.pathname === '/api/studio-ai/layered-stage/region-generate') {
        const input = request.postDataJSON(), raw = request.postData(), fingerprint = hash(Buffer.from(raw));
        check(request.method() === 'POST' && request.headers()['idempotency-key'] === input.requestId && isDeepStrictEqual(input.targetStages, ['coloring']), '동일 멱등 키와 실제 채색 요청이 아닙니다.');
        check([3,4].includes(input.references?.length) && input.references.every(reference => reference.contentType === 'image/jpeg'), '실제 원본/마킹/여섯 칸 참조 사본이 없습니다.');
        const transmitted = input.references.map(reference => { const bytes = Buffer.from(reference.base64, 'base64'), image = decode(bytes); return { sha256: hash(bytes), width: image.width, height: image.height, bytes: bytes.length }; });
        check(transmitted[0].width === transmitted[1].width && transmitted[0].height === transmitted[1].height && new Set(transmitted.slice(0,3).map(value => value.sha256)).size === 3 && transmitted.every(value => Math.max(value.width, value.height) <= 512), '실제 전송 사본의 크기·마킹·참조가 다릅니다.');
        const record = { index: report.requests.length + 1, requestId: input.requestId, bodySha256: fingerprint, images: transmitted, expectedCancel: false }; report.requests.push(record); requestRecords.set(request, record);
        const stored = await page.evaluate(() => window.storyColorFixture.jobs()), saved = stored.find(job => job.id === input.requestId);
        check(saved?.request?.bodyHash === fingerprint && saved.phase === 'uncertain' && saved.source.actualHash === saved.source.hash, 'API 접수 전에 실제 원본·정확한 요청 원장을 보관하지 않았습니다.');
        if(input.references.length===4){
          const first=stored.find(job=>job.id===saved.firstAiJobId),reference=decode(Buffer.from(input.references[3].base64,'base64'));
          check(first?.phase==='complete'&&first.persisted&&first.artifact?.actualHash===ai.sha256&&saved.firstAiReference?.actualHash===ai.sha256&&saved.request.firstAiReferenceSha256===ai.sha256,'첫 AI 완료/저장과 후속 실제 원본 해시가 일치하지 않습니다.');
          const color=reference.getPixel(Math.floor(reference.width*.25),Math.floor(reference.height*.5));check([72,149,210].every((value,index)=>Math.abs(color[index]-value)<=8),'실제 네 번째 JPEG에 첫 AI 완료 픽셀이 없습니다.',color);
          record.firstReference={originalSha256:saved.firstAiReference.hash,jpegPixel:color};
        }
        const previous = jobs.get(input.requestId); if (previous) check(previous.fingerprint === fingerprint, '같은 요청 키의 실제 입력이 바뀌었습니다.');
        else jobs.set(input.requestId, { fingerprint, response: { requestId: input.requestId, jobId: 'ls_' + hash(Buffer.from(input.requestId)), status: 'complete', assets: [{ id: 'color-' + input.requestId, stage: 'coloring', base64: ai.bytes.toString('base64'), contentType: 'image/png', width: 320, height: 160, provider: 'explicit-http-fixture', model: 'local-png-fixture' }], failures: [], commercialRights: rights, settlement: { billingMode: 'free-pool', quotedCredits: 0, reservedCredits: 0, committedCredits: 0, releasedCredits: 0, deliveredSheets: 1 }, quality: { requested: 'standard', applied: 'provider-default', selectable: false } } });
        if (holdNext) { holdNext = false; await new Promise(resolve => held.push({ record, release: resolve })); }
        body = jobs.get(input.requestId).response;
      } else if (url.pathname.startsWith('/api/studio-ai/layered-stage/jobs/')) { body = [...jobs.values()].find(job => job.response.jobId === decodeURIComponent(url.pathname.split('/').at(-1)))?.response; check(body, '원장에 없는 서버 작업을 조회했습니다.'); }
      else if (url.pathname === '/api/auth/session') body = { authenticated: true, user: { id: 'color-browser-owner', name: '채색 시험 계정', email: null, image: null, role: 'user' } };
      else if (url.pathname === '/api/me' || url.pathname === '/api/me/merge') body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
      else { report.unexpectedApi.push({ method: request.method(), path: url.pathname }); await route.fulfill({ status: 501, contentType: 'application/json', body: JSON.stringify({ message: '정의되지 않은 시험 API' }) }); return; }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    } catch (cause) { if (!requestRecords.get(request)?.expectedCancel) report.errors.push(cause.message); await route.abort('failed').catch(() => undefined); }
  });
  page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', cause => report.pageErrors.push(cause.message)); page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on('requestfailed', request => { const item = { url: request.url(), error: request.failure()?.errorText, providerRequestIndex: requestRecords.get(request)?.index }; if (requestRecords.get(request)?.expectedCancel && item.error === 'net::ERR_ABORTED') report.expectedCancelledRequests.push(item); else report.failedRequests.push(item); });
  const wait = async (name, read, accepts, milliseconds = 60000) => { report.currentOperation = name; const end = Date.now() + milliseconds; let value; while (Date.now() < end) { value = await read(); if (accepts(value)) return value; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error(name + ' 준비 기한 초과: ' + JSON.stringify(value)); };
  const button = async locator => { await wait('버튼 활성화', () => locator.isEnabled(), Boolean); await locator.click(); };
  const saved = () => page.evaluate(() => window.storyColorFixture.jobs());
  const open = async () => { await page.goto(origin + routePath, { waitUntil: 'domcontentloaded', timeout: 90000 }); await page.getByTestId('story-color-workbench').waitFor(); await page.evaluate(value => window.storyColorFixture.useTheme.getState().setPreference(value), theme); await wait('원장 로드', () => page.getByText('기기에 저장된 채색 원본과 결과를 읽고 있어요…', { exact: true }).count(), count => count === 0); };
  const mark = async name => { const source = page.getByRole('region', { name: name + ' 마킹', exact: true }); await source.waitFor(); for (const [letter, x] of [['A', '25'], ['B', '75']]) { await source.getByLabel('A–F 마킹', { exact: true }).selectOption(letter); await source.getByLabel('X (%)', { exact: true }).fill(x); await source.getByLabel('Y (%)', { exact: true }).fill('20'); await button(source.getByRole('button', { name: '입력 좌표에 마킹 추가', exact: true })); } };
  const download = async (locator, filename) => { const pending = page.waitForEvent('download'); await button(locator); const file = await pending, destination = path.join(directory, filename); await file.saveAs(destination); const bytes = await fs.readFile(destination); report.downloads.push({ name: filename, suggestedName: file.suggestedFilename(), bytes: bytes.length, sha256: hash(bytes) }); return bytes; };
  await open(); const initial = await page.evaluate(() => window.storyColorFixture.story()); const runtime = await page.evaluate(() => window.storyColorFixture.runtime);
  await page.getByLabel('채색할 선화 원본 파일 · 여러 장', { exact: true }).setInputFiles(selectedInputs.map(image => path.join(directory, image.name)));
  for (const image of selectedInputs) await mark(image.name);
  await page.getByText('A–F 실제 참조와 팔레트', { exact: true }).click(); await page.getByLabel('A 참조 이미지', { exact: true }).setInputFiles(path.join(directory, palette.name));
  await wait('실제 참조 픽셀 추출', () => page.getByRole('img', { name: 'A 실제 참조', exact: true }).count(), count => count === 1);
  await button(page.getByRole('button', { name: `선택한 ${selectedInputs.length}장 실제 채색`, exact: true }));
  const local = await wait('실제 Worker 채색·기기 readback', saved, list => list.length === selectedInputs.length && list.every(job => job.phase === 'complete' && job.persisted));
  for (const job of local) { const source = selectedInputs.find(image => image.name === job.source.name); check(source && job.source.hash === source.sha256 && job.source.actualHash === source.sha256 && job.result.width === source.width && job.result.height === source.height && job.result.layers.length === 4 && job.result.provenance.origin === 'unknown', '로컬 원본·크기·실제 레이어가 다릅니다.'); }
  check(report.requests.length === 0, '로컬 채색에서 공급자를 호출했습니다.'); stage('실제 Worker 다중 이미지·원본 크기·네 레이어·SQLite 보관', { runtime, jobs: local });
  const firstCard = page.getByTestId('story-color-job').filter({ has: page.getByRole('heading', { name: selectedInputs[0].name, exact: true }) });
  const pngBytes = await download(firstCard.getByRole('button', { name: 'PNG', exact: true }), 'local-composite.png'); const decoded = decode(pngBytes); check(decoded.width === 320 && decoded.height === 160, '실제 PNG 크기가 달라졌습니다.');
  const psdBytes = await download(firstCard.getByRole('button', { name: 'PSD', exact: true }), 'local-layers.psd'), psd = readPsd(psdBytes, { useImageData: true });
  check(psd.children?.length === 4 && psd.width === 320 && psd.height === 160 && psd.children.at(-1).protected?.composite, '실제 PSD 레이어·원본 잠금이 없습니다.');
  const base = psd.children[0]?.imageData; check(base && isDeepStrictEqual(Array.from(base.data.slice((32 * 320 + 80) * 4, (32 * 320 + 80) * 4 + 3)), [36, 112, 178]), '실제 A 참조 픽셀이 로컬 밑색에 반영되지 않았습니다.');
  await button(page.getByRole('button', { name: '완료 결과 모두 선택', exact: true })); const zipBytes = await download(page.getByRole('button', { name: `선택 ${selectedInputs.length}개 PSD ZIP`, exact: true }), 'completed-originals.zip'); const files = unzipSync(zipBytes), manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
  check(manifest.records.length === selectedInputs.length && manifest.c2paSignaturesValidated === false && manifest.synthIdPersistenceGuaranteed === false, '출처 ZIP의 완료 개수나 보장 경계가 다릅니다.');
  for (const original of manifest.originals) check(hash(files[original.path]) === original.sha256, 'ZIP의 실제 원본 해시가 다릅니다.');
  check(Object.keys(files).filter(name => name.endsWith('.psd')).length === selectedInputs.length, 'ZIP에서 뒤 이미지가 누락됐습니다.'); stage('실제 PNG·PSD 픽셀 왕복·다중 PSD ZIP·원본 SHA 보존', { files: Object.keys(files), manifest });
  for (const image of selectedInputs) await page.getByRole('region', { name: image.name + ' 마킹', exact: true }).getByRole('checkbox').uncheck();
  await page.getByText('클립보드·기기 공용 에셋 가져오기',{exact:true}).click();
  await page.evaluate(input=>window.storyColorFixture.seedAsset(input),{name:shared.name,dataUrl:shared.dataUrl,width:shared.width,height:shared.height,sha256:shared.sha256});
  await button(page.getByRole('button',{name:'기기 공용 에셋 목록 읽기',exact:true}));await button(page.getByRole('button',{name:shared.name+' 실제 원본 가져오기',exact:true}));
  const clipboardProvided=await page.evaluate(dataUrl=>window.storyColorFixture.writeClipboard(dataUrl),clipboard.dataUrl);
  await button(page.getByRole('button',{name:'클립보드 이미지 읽기',exact:true}));
  await mark(shared.name);await mark('clipboard-1.png');await button(page.getByRole('button',{name:'선택한 2장 실제 채색',exact:true}));
  const imported=await wait('클립보드·공용 실제 원본 보관',saved,list=>list.length===selectedInputs.length+2&&list.every(job=>job.phase==='complete'&&job.persisted));
  check(imported.at(-2).source.hash===shared.sha256&&imported.at(-2).source.origin?.contentHash==='sha256:'+shared.sha256&&imported.at(-2).source.provenance.origin==='ai-generated'&&imported.at(-1).source.hash===clipboardProvided.hash&&imported.at(-1).source.origin?.kind==='clipboard','입력 원본 bytes 또는 알려진 출처를 잃었습니다.');
  const clipboardEditor=page.getByRole('region',{name:'clipboard-1.png 마킹',exact:true});await clipboardEditor.getByText('별도 로컬 선화 추출',{exact:true}).click();
  await clipboardEditor.getByLabel('로컬 추출 방식',{exact:true}).selectOption('luminance-threshold');
  const lineZip=unzipSync(await download(clipboardEditor.getByRole('button',{name:'실제 선화 PNG·원본 ZIP 만들기',exact:true}),'local-lineart-original.zip')),lineManifest=JSON.parse(new TextDecoder().decode(lineZip['manifest.json'])),lineImage=decode(lineZip['lineart.png']);
  check(lineManifest.method==='luminance-threshold'&&lineManifest.semanticAiExtraction===false&&lineManifest.source.sha256===clipboardProvided.hash&&hash(lineZip['original.png'])===clipboardProvided.hash&&hash(lineZip['lineart.png'])===lineManifest.output.sha256&&lineImage.width===320&&lineImage.height===160,'실제 단독 선화/원본/manifest가 다릅니다.');
  check(lineImage.getPixel(80,32)[3]===0&&lineImage.getPixel(4,32)[3]===255,'선화 PNG의 실제 투명/검정 픽셀이 다릅니다.');
  stage('클립보드 실제 제공 bytes·공용 CAS 권리·로컬 선화 PNG 원본 ZIP',{clipboardProvided,sharedSha256:shared.sha256,lineManifest});
  await clipboardEditor.getByRole('checkbox').uncheck();await page.getByRole('region',{name:shared.name+' 마킹',exact:true}).getByRole('checkbox').uncheck();
  await page.getByRole('region',{name:selectedInputs[0].name+' 마킹',exact:true}).getByRole('checkbox').check();
  await button(page.getByRole('button', { name: '현재 원고의 실제 이미지 1장 가져오기', exact: true })); await mark('기존 AI 이력 시험 원본.png');
  await page.getByLabel('채색 방식', { exact: true }).selectOption('ai'); await button(page.getByRole('button', { name: 'AI 채색 연결·조건 확인', exact: true }));
  await page.getByRole('checkbox',{name:'첫 AI 완성 이미지를 후속 원고의 네 번째 실제 참조로 사용',exact:true}).check();
  const consent = () => page.getByRole('checkbox', { name: /참조.*전송.*현재 서버.*조건/u }); await consent().check(); await button(page.getByRole('button', { name: '선택한 2장 실제 채색', exact: true }));
  const withAi = await wait('실제 세 참조·AI 원본 보관·분리 레이어', saved, list => list.length === selectedInputs.length + 4 && list.every(job => job.phase === 'complete' && job.persisted)); const aiJob = withAi.at(-1);
  check(report.requests.length === 2 && report.requests[1].images.length===4 && aiJob.firstAiReference?.hash===ai.sha256 && aiJob.artifact.actualHash === ai.sha256 && aiJob.result.layers.map(layer => layer.role).join(',') === 'disclosure,lineart,ai-color' && aiJob.result.provenance.origin === 'ai-generated', '실제 AI 원본·두 이미지 레이어·공통 표기가 다릅니다.');
  const aiCard = page.locator(`[data-job-id="${aiJob.id}"]`); const nativeBytes = await download(aiCard.getByRole('button', { name: 'AI 원본 내려받기', exact: true }), 'provider-original.png'); check(hash(nativeBytes) === ai.sha256, '제공자 원본 바이트를 바꿨습니다.');
  const aiPsd = readPsd(await download(aiCard.getByRole('button', { name: 'PSD', exact: true }), 'ai-color-with-source.psd'), { useImageData: true }); check(aiPsd.children.length === 3 && aiPsd.children.at(-1).imageData.data.some((value, index) => index % 4 === 3 && value > 0), 'AI 포함 표기 레이어에 실제 픽셀이 없습니다.');
  stage('실제 세 참조 HTTP·멱등 원장 선저장·AI 원본·정직한 두 이미지 레이어와 표기', { requests: report.requests.slice(0,2), job: aiJob });
  check(isDeepStrictEqual(await page.evaluate(() => window.storyColorFixture.story()), initial), '별도 채색 작업이 기존 원고를 덮어썼습니다.');
  if (phase === 'screen') report.layouts.push(await measureColorLayout(page, theme, directory, AxeBuilder, measureStoryPixelContrast));
  else {
    const beforeArchivePosts=report.requests.length;const completedArchive=await page.evaluate(()=>window.storyColorFixture.archiveRoundtrip());check(completedArchive.records===withAi.length&&completedArchive.referenceHashes.includes(ai.sha256)&&report.requests.length===beforeArchivePosts,'완료 archive가 첫 실제 참조를 잃거나 생성 요청을 복원했습니다.');stage('실제 완료 원본·레이어·첫 참조 archive와 새 작품 SQLite 복원',{completedArchive});
    await open(); const restored = await saved(); check(restored.length === withAi.length && restored.every((job, index) => job.result.hash === withAi[index].result.hash) && report.requests.length === 2, '재접속이 결과를 잃거나 AI를 자동 재요청했습니다.'); stage('재접속 실제 원본·결과 복원·자동 요청 없음');
    await page.evaluate(() => window.storyColorFixture.setActor('color-browser-other')); await wait('다른 계정 빈 목록', saved, list => list.length === 0); check(await page.getByTestId('story-color-job').count() === 0, '다른 계정에 채색 결과가 노출됐습니다.');
    await page.evaluate(() => window.storyColorFixture.setActor('color-browser-owner')); await wait('원래 계정 복원', saved, list => list.length === withAi.length); stage('계정별 완료 결과 분리');
    await button(page.getByRole('button', { name: '현재 원고의 실제 이미지 1장 가져오기', exact: true })); await mark('기존 AI 이력 시험 원본.png'); await page.getByLabel('채색 방식', { exact: true }).selectOption('ai'); await button(page.getByRole('button', { name: 'AI 채색 연결·조건 확인', exact: true }));
    holdNext = true; await consent().check(); await button(page.getByRole('button', { name: '선택한 1장 실제 채색', exact: true })); await wait('지연 접수', () => held.length, value => value === 1); const pending = held.shift(); pending.record.expectedCancel = true;
    await page.getByRole('button', { name: '채색·조회·출력 중단', exact: true }).click(); pending.release(); await wait('취소한 미확정 기록', saved, list => list.at(-1).phase === 'uncertain');
    const cancelled = (await saved()).at(-1), cancelledCard = page.locator(`[data-job-id="${cancelled.id}"]`); check(!cancelled.result, '취소 뒤 늦은 결과가 적용됐습니다.');
    await cancelledCard.getByRole('checkbox', { name: '보관된 동일 AI 요청 확인·재전송에 동의해요.', exact: true }).check(); await button(cancelledCard.getByRole('button', { name: '같은 AI 요청 확인·재시도', exact: true }));
    await wait('동일 키 복구', saved, list => list.at(-1).phase === 'complete'); const last = report.requests.slice(-2); check(last.length === 2 && last[0].requestId === last[1].requestId && last[0].bodySha256 === last[1].bodySha256, '취소 복구가 새 요청 키나 변경 입력을 사용했습니다.'); stage('브라우저 중단·늦은 결과 미적용·동일 요청 키와 입력 복구');
  }
  report.sourceSha256After = await hashes(); check(isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After), '검증 중 제품 소스가 바뀌었습니다.');
  check(!report.pageErrors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.unexpectedApi.length && !report.externalRequests.length && !report.targetCrashes.length && !report.errors.length, '콘솔·네트워크·브라우저 오류가 있습니다.'); check(report.layouts.every(item => item.passed), '화면 품질 기준을 통과하지 못했습니다.'); report.passed = true;
} catch (cause) { report.passed = false; report.errors.push(cause.stack ?? String(cause)); process.exitCode = 1; }
finally {
  for (const pending of held) pending.release();
  if (page && !page.isClosed() && !report.passed) await page.screenshot({ path: path.join(directory, 'failure.png'), animations: 'disabled' }).catch(() => undefined);
  await browser?.close().catch(cause => report.errors.push('브라우저 정리: ' + cause.message)); await server?.close().catch(cause => report.errors.push('Vite 정리: ' + cause.message)); if (temporary) await fs.rm(temporary, { recursive: true, force: true });
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ passed: report.passed, stages: report.stages.length, layouts: report.layouts.length, requests: report.requests.length, report: path.join(directory, 'report.json') }));
}
