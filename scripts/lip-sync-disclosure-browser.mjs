/** 실제 2D 합성의 출처 표시·원본/결과 해시·신규 JSON UI 검증. 유료 생성 호출은 없다. */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lipSyncDisclosureFixtureModule, measureLipSyncDisclosureLayout } from './lip-sync-disclosure-browser-fixture.mjs';

const flags = new Map(process.argv.slice(2).map(value => { const index = value.indexOf('='); return [value.slice(0, index < 0 ? undefined : index), index < 0 ? '1' : value.slice(index + 1)]; }));
const proposal = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.LIP_SYNC_DISCLOSURE_REPO_ROOT ?? path.resolve(proposal, '..');
const overlay = process.env.LIP_SYNC_DISCLOSURE_OVERLAY === '0' || !existsSync(path.join(proposal, 'next')) ? null : path.join(proposal, 'next');
const phase = flags.get('--phase') ?? 'media'; const screen = flags.get('--screen'); const condition = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
function check(value, message, details) { if (!value) throw new Error(message + (details === undefined ? '' : ': ' + JSON.stringify(details))); }
check(['media', 'screen'].includes(phase) && (phase === 'screen' ? condition : !screen), 'media 또는 screen의 한 조건을 지정해 주세요.');
const directory = path.resolve(process.env.LIP_SYNC_DISCLOSURE_ARTIFACTS ?? path.join(proposal, 'browser-evidence'), phase === 'screen' ? screen : 'media');
const port = Number(process.env.LIP_SYNC_DISCLOSURE_PORT ?? 4204); const origin = `http://127.0.0.1:${port}`;
const width = Number(condition?.[1] ?? 1440); const theme = condition?.[2] ?? 'light';
const routePath = '/__lip-sync-disclosure'; const virtualId = '\0lip-sync-disclosure-fixture';
const require = createRequire(path.join(root, 'package.json')); const dependency = name => import(pathToFileURL(require.resolve(name)).href);
const [playwright, { createServer }, { default: AxeBuilder }, { Image, encodePng }, { measureStoryPixelContrast }, { installMediaObservation }] = await Promise.all([
  dependency('playwright'), dependency('vite'), dependency('@axe-core/playwright'), dependency('image-js'),
  import(pathToFileURL(path.join(root, 'scripts/story-image-export-contrast.mjs')).href),
  import(pathToFileURL(path.join(root, 'scripts/generated-video-production-browser-fixtures.mjs')).href),
]);
const chromium = playwright.chromium ?? playwright.default?.chromium; const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const animationFiles = ['lip-sync-model.ts', 'lip-sync-renderer.ts', 'lip-sync-disclosure.ts', 'use-lip-sync-editor.ts', 'LipSyncPreview.tsx', 'StudioAudioLipSyncPanel.tsx', 'lip-sync-audio.ts', 'lip-sync-export.ts', 'LipSyncInputControls.tsx', 'lip-sync-captions.ts', 'studio-audio-scrub-lipsync-cycle.ts', 'lip-sync-disclosure.test.ts', 'lip-sync-renderer.test.ts', 'use-lip-sync-editor.test.tsx'];
const sources = [...animationFiles.map(name => 'apps/web/src/domains/creator/animation/' + name), ...['StoryLipSyncControls.tsx', 'StoryLipSyncControls.test.tsx', 'story-lip-sync-source.ts', 'story-source-archive.ts', 'story-image-model.ts', 'plotr-story-atelier.css'].map(name => 'apps/web/src/domains/creator/planning/story-beats/' + name), 'apps/web/src/domains/creator/studio-media-provenance.ts', 'apps/web/src/app/styles/globals.css', 'apps/web/src/app/styles/design-themes.css', 'apps/web/src/app/styles/unified-theme-contract.css', 'scripts/story-image-export-contrast.mjs'];
const sourcePath = name => overlay && existsSync(path.join(overlay, name)) ? path.join(overlay, name) : path.join(root, name);
const sourceHashes = async () => Object.fromEntries(await Promise.all(sources.map(async name => [name, digest(await fs.readFile(sourcePath(name)))])));
const report = { phase, screen: screen ?? null, overlay, scope: '실제 StoryLipSyncControls→StudioAudioLipSyncPanel·공유 2D renderer·제품 CSS. 알려진 AI 기준 그림과 같은 바이트의 직접 업로드를 구분한다. 실제 PNG/WAV 해독, DSP, MediaRecorder WebM, unsigned JSON 해시를 검증한다. GPU 립싱크·유료 공급자·메타데이터 인증은 범위 밖.', fixture: '320×240 명시적 PNG와 네 가지 입모양, 24kHz 모노 2초 PCM. AI 이력은 명시적 시험 기록이며 실제 생성 응답을 검증한 것은 아니다.', paidProviderCalls: 0, stages: [], layouts: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], expectedLocalMediaAborts: [], unexpectedApi: [], blockedExternal: [], targetCrashes: [] };
const stage = (name, details = {}) => { report.stages.push({ name, passed: true, ...details }); console.log(`2D 출처 시험: ${name} PASS`); };
let server; let browser; let page; let closing = false; const observations = [];
await fs.mkdir(directory, { recursive: true });
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = '1'; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = '1';
try {
  const disk = await fs.statfs(directory); check(Number(disk.bavail) * Number(disk.bsize) >= 128 * 1024 * 1024, '시험 전에 128MiB 이상 여유가 필요합니다.');
  report.sourceSha256Before = await sourceHashes(); report.head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  report.executedHarness = { path: fileURLToPath(import.meta.url), sha256: digest(await fs.readFile(fileURLToPath(import.meta.url))), fixtureSha256: digest(await fs.readFile(new URL('./lip-sync-disclosure-browser-fixture.mjs', import.meta.url))) };
  const png = (width, height, color) => { const image = new Image(width, height, { colorModel: 'RGBA' }); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.setPixel(x, y, color); return Buffer.from(encodePng(image)); };
  const base = png(320, 240, [245, 245, 245, 255]); const dataUrl = 'data:image/png;base64,' + base.toString('base64');
  const mouths = { closed: png(64, 32, [220, 30, 30, 255]), open: png(64, 32, [30, 60, 220, 255]), wide: png(64, 32, [30, 200, 50, 255]), round: png(64, 32, [220, 190, 30, 255]) };
  const sampleRate = 24000; const sampleCount = sampleRate * 2; const wav = Buffer.alloc(44 + sampleCount * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(sampleCount * 2, 40);
  for (let index = 0; index < sampleCount; index++) { const tail = index >= sampleRate * 1.95; const value = index < sampleRate / 2 || (index >= sampleRate * 1.5 && !tail) ? 0 : 0.6 * Math.sin(2 * Math.PI * (tail ? 440 : index < sampleRate ? 220 : 820) * index / sampleRate); wav.writeInt16LE(Math.round(value * 32767), 44 + index * 2); }
  report.originals = { base: digest(base), audio: digest(wav), mouths: Object.fromEntries(Object.entries(mouths).map(([shape, bytes]) => [shape, digest(bytes)])) };
  await fs.writeFile(path.join(directory, 'source.wav'), wav); await fs.writeFile(path.join(directory, 'source.png'), base);
  const dependencies = await fs.realpath(path.join(root, 'node_modules/.pnpm')); const candidate = name => ['', '.ts', '.tsx', '.js', '.json'].map(suffix => name + suffix).find(existsSync);
  server = await createServer({ root: path.join(root, 'apps/web'), configFile: path.join(root, 'apps/web/vite.config.ts'), cacheDir: path.join(directory, 'vite-cache'), logLevel: 'warn', server: { host: '127.0.0.1', port, strictPort: true, watch: null, fs: { allow: [root, dependencies, ...(overlay ? [overlay] : [])] } }, plugins: [{
    name: 'lip-sync-disclosure-overlay', enforce: 'pre', async resolveId(id, importer, options) {
      if (!overlay || id.startsWith('\0')) return null;
      if (!id.startsWith('/') && !id.startsWith('.') && importer?.startsWith(overlay + '/')) return this.resolve(id, path.join(root, 'apps/web/src/main.tsx'), { ...options, skipSelf: true });
      const clean = id.split('?')[0]; const original = clean.startsWith('/src/') ? path.join(root, 'apps/web', clean) : clean.startsWith(root + '/') ? clean : clean.startsWith('.') && importer ? path.resolve(path.dirname(importer.split('?')[0]), clean) : null;
      if (!original) return null; const relative = original.startsWith(overlay + '/') ? path.relative(overlay, original) : original.startsWith(root + '/') ? path.relative(root, original) : null;
      if (relative === null) return null; const replacement = candidate(path.join(overlay, relative)); if (replacement) return replacement;
      return original.startsWith(overlay + '/') ? this.resolve(path.join(root, relative), importer, { ...options, skipSelf: true }) : null;
    },
  }, {
    name: 'lip-sync-disclosure-fixture', config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-router-dom', 'lucide-react', '@toonstudio/react-compiler-runtime-cjs', 'image-js', 'fflate'] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return lipSyncDisclosureFixtureModule({ dataUrl }); },
    configureServer(vite) { vite.middlewares.use(routePath, async (_req, res, next) => { try { const html = await vite.transformIndexHtml(routePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>2D 립싱크 출처 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__lip-sync-disclosure-fixture"></script></body></html>'); res.setHeader('Content-Type', 'text/html'); res.end(html); } catch (cause) { next(cause); } }); },
  }] }); await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? '/tmp/chromium', headless: true, ignoreDefaultArgs: ['--disable-dev-shm-usage'], args: ['--no-sandbox', '--disable-gpu', '--enable-automation'] });
  const diagnostic = await browser.newBrowserCDPSession(); report.chromiumArguments = (await diagnostic.send('Browser.getBrowserCommandLine')).arguments; report.tempDirectory = process.env.TMPDIR ?? null;
  check(!report.chromiumArguments.includes('--disable-dev-shm-usage'), '공유 메모리를 사용하는 Chromium 인자가 필요합니다.'); diagnostic.on('Target.targetCrashed', event => report.targetCrashes.push(event)); await diagnostic.send('Target.setDiscoverTargets', { discover: true });
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ko-KR', timezoneId: 'Asia/Seoul', acceptDownloads: true });
  await context.addInitScript(installMediaObservation, origin); await context.addInitScript(origin => { if (location.origin === origin) localStorage.setItem('toonstudio-lang', 'ko'); }, origin);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url()); if (url.origin !== origin) { report.blockedExternal.push(url.origin + url.pathname); await route.abort('blockedbyclient'); return; }
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
    let body; if (url.pathname === '/api/auth/session') body = { authenticated: false, user: null };
    else if (url.pathname === '/api/me' || url.pathname === '/api/me/merge') body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
    else { report.unexpectedApi.push(url.pathname); await route.fulfill({ status: 501, contentType: 'application/json', body: JSON.stringify({ message: '정의하지 않은 시험 API' }) }); return; }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  page = await context.newPage(); page.setDefaultTimeout(30000); page.on('crash', () => { report.rendererCrash = { observedAt: new Date().toISOString(), operation: report.currentOperation }; });
  page.on('pageerror', cause => report.errors.push(cause.message)); page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); }); page.on('response', response => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on('requestfailed', request => { const failed = { url: request.url(), error: request.failure()?.errorText }; observations.push((async () => {
    if (failed.url.startsWith('blob:') && failed.error === 'net::ERR_ABORTED') {
      if (closing) { report.expectedLocalMediaAborts.push({ ...failed, reason: '정리 중 관찰된 로컬 미디어 중단' }); return; }
      const observed = await page.evaluate(async url => { const state = window.videoProductionMedia; const deadline = performance.now() + 2000; let snapshot; do { snapshot = { lifecycle: state.urls[url], events: state.events[url] ?? [] }; if (snapshot.lifecycle?.revoked || snapshot.events.some(event => event.error || event.event === 'loadeddata')) break; await new Promise(resolve => setTimeout(resolve, 25)); } while (performance.now() < deadline); return snapshot; }, failed.url);
      if (!observed.events.some(event => event.error) && (observed.lifecycle?.revoked || observed.events.some(event => event.event === 'loadeddata' && event.duration > 0))) { report.expectedLocalMediaAborts.push({ ...failed, observed, reason: '실제 해독 또는 URL 해제 뒤 중단. 출력 픽셀/PCM/해시를 별도 검증.' }); return; } failed.observed = observed;
    } report.failedRequests.push(failed);
  })().catch(cause => report.failedRequests.push({ ...failed, observationError: cause.message }))); });
  const wait = async (name, read, accepted, milliseconds = 45000) => { report.currentOperation = { name, startedAt: new Date().toISOString(), timeoutMs: milliseconds }; const until = Date.now() + milliseconds; let value; while (Date.now() < until) { value = await read(); if (accepted(value)) return value; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error(name + ' 준비 기한 초과: ' + JSON.stringify(value)); };
  await page.goto(origin + routePath, { waitUntil: 'domcontentloaded', timeout: 90000 }); await page.getByRole('button', { name: '2D 립싱크 편집 열기', exact: true }).click();
  const panel = page.getByTestId('audio-lip-sync-panel'); await panel.waitFor(); await page.evaluate(theme => window.lipSyncDisclosureFixture.useTheme.getState().setPreference(theme), theme); await page.evaluate(() => document.fonts.ready);
  const before = await page.evaluate(() => JSON.stringify(window.lipSyncDisclosureFixture.document));
  const upload = async (label, name, mimeType, buffer, ready) => { await page.getByLabel(label, { exact: true }).setInputFiles({ name, mimeType, buffer }); await wait(label, ready, Boolean); await wait('원본 읽기 완료', () => panel.getByLabel('기준 이미지 교체', { exact: true }).isEnabled(), Boolean); };
  await upload('음성 파일 (최대 180초·24MiB)', 'actual-voice.wav', 'audio/wav', wav, () => panel.getByLabel('원본 음성 재생', { exact: true }).count());
  for (const [shape, label] of [['closed', '닫힌 입 PNG (필수)'], ['open', '열린 입 PNG (필수)'], ['wide', '넓게 벌린 입 PNG (선택)'], ['round', '둥근 입 PNG (선택)']]) await upload(label, shape + '.png', 'image/png', mouths[shape], () => panel.getByAltText(label, { exact: true }).count());
  const preview = panel.locator('canvas[aria-label="원본 이미지 위에 실제 입모양을 합성한 립싱크 미리보기"]'); await preview.waitFor();
  await page.getByLabel('수정할 입모양', { exact: true }).selectOption('E'); await page.getByRole('button', { name: '선택 구간에 입모양 적용', exact: true }).click();
  await page.getByLabel('미리보기 대사 자막 (선택)', { exact: true }).fill('직접 입력한 출처 검증 대사입니다.');
  const badge = canvas => { const data = canvas.getContext('2d').getImageData(0, 0, 180, 55).data; let dark = 0; for (let index = 0; index < data.length; index += 4) if (data[index] < 40 && data[index + 1] < 40 && data[index + 2] < 50) dark++; return { dark, width: canvas.width, height: canvas.height }; };
  const initialBadge = await wait('확인된 AI 원본의 실제 미리보기 표시', () => preview.evaluate(badge), result => result.dark > 2000); check(initialBadge.width === 320 && initialBadge.height === 240, '실제 미리보기 크기 불일치', initialBadge);
  const saveDownload = async (label, filename) => { const pending = page.waitForEvent('download', { timeout: 45000 }); await panel.getByRole('button', { name: label, exact: true }).click(); const download = await pending; const output = path.join(directory, filename); await download.saveAs(output); check(!await download.failure(), '다운로드 실패'); return { path: output, bytes: await fs.readFile(output) }; };
  const runExport = async known => {
    await panel.getByRole('button', { name: '오디오 포함 WebM 만들기', exact: true }).click(); await panel.getByRole('button', { name: '립싱크 원본·결과 출처 JSON 다운로드', exact: true }).waitFor({ timeout: 45000 });
    const tag = known ? 'known-ai' : 'uploaded-unknown'; const output = await saveDownload('립싱크 WebM 다운로드', tag + '.webm'); const json = JSON.parse((await saveDownload('립싱크 원본·결과 출처 JSON 다운로드', tag + '.json')).bytes.toString());
    check(json.base.provenance.sourceSha256 === report.originals.base && json.audio.sha256 === report.originals.audio && json.output.sha256 === digest(output.bytes) && json.aiGeneratedContentIncluded === known && json.base.provenance.origin === (known ? 'ai-generated' : 'unknown') && json.verification.authenticatedSignature === false && json.method === 'on-device-2d-audio-compositing' && !('origin' in json.plan) && json.plan.corrections.length === 1, 'JSON의 원본·출력·2D 구분 불일치', json);
    for (const source of json.mouths) check(source.provenance.sourceSha256 === report.originals.mouths[source.shape] && source.provenance.origin === 'unknown', '입모양 원본 해시가 다릅니다.', source);
    const video = panel.getByLabel('완성된 립싱크 영상', { exact: true }); await wait('실제 완성 영상 해독', () => video.evaluate(element => ({ ready: element.readyState, width: element.videoWidth, error: element.error?.code })), value => value.ready >= 2 && value.width === 320 && !value.error);
    const decoded = await video.evaluate(async (element, known) => { element.muted = true; element.currentTime = 0; await element.play(); const before = element.currentTime; await new Promise(resolve => setTimeout(resolve, 180)); element.pause(); const canvas = document.createElement('canvas'); canvas.width = element.videoWidth; canvas.height = element.videoHeight; const context = canvas.getContext('2d'); context.drawImage(element, 0, 0); const pixels = context.getImageData(0, 0, 180, 55).data; let dark = 0; for (let index = 0; index < pixels.length; index += 4) if (pixels[index] < 40 && pixels[index + 1] < 40 && pixels[index + 2] < 50) dark++; const audio = new AudioContext({ sampleRate: 24000 }); try { const pcm = await audio.decodeAudioData(await (await fetch(element.currentSrc)).arrayBuffer()); const data = pcm.getChannelData(0); let sum = 0; const start = Math.round(0.7 * pcm.sampleRate), count = Math.round(0.1 * pcm.sampleRate); for (let index = start; index < start + count; index++) sum += data[index] ** 2; return { before, after: element.currentTime, dark, known, duration: pcm.duration, channels: pcm.numberOfChannels, sampleRate: pcm.sampleRate, rms: Math.sqrt(sum / count) }; } finally { canvas.width = 0; canvas.height = 0; await audio.close(); } }, known);
    check(decoded.after > decoded.before && (known ? decoded.dark > 2000 : decoded.dark === 0) && decoded.sampleRate === 24000 && decoded.channels === 1 && decoded.rms > 0.35, 'Chromium 실제 영상·음성·표시 불일치', decoded);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', output.path], { encoding: 'utf8', timeout: 15000 }));
    const frames = [[0.25, [30, 200, 50]], [0.75, [220, 190, 30]], [1.25, [30, 60, 220]], [1.75, [220, 30, 30]]].map(([seconds, expected]) => { const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', output.path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { timeout: 15000 }); const offset = (156 * 320 + 160) * 3; const pixel = [...raw.subarray(offset, offset + 3)]; return { seconds, expected, pixel, passed: pixel.length === 3 && pixel.every((value, index) => Math.abs(value - expected[index]) <= 25) }; });
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', output.path, '-vn', '-ar', '24000', '-ac', '1', '-f', 'f32le', 'pipe:1'], { timeout: 15000 });
    let energy = 0; let count = 0; for (let index = Math.round(2.005 * sampleRate); index < Math.round(2.025 * sampleRate) && index * 4 + 4 <= pcm.length; index++) { energy += pcm.readFloatLE(index * 4) ** 2; count++; } const tailRms = count ? Math.sqrt(energy / count) : 0;
    check(frames.every(frame => frame.passed) && tailRms > 0.2 && probe.streams.some(stream => stream.codec_type === 'video' && stream.width === 320 && stream.height === 240) && probe.streams.some(stream => stream.codec_type === 'audio' && stream.channels === 1), '실제 입모양·끝 음성 보존 실패', { frames, tailRms, streams: probe.streams });
    stage(tag + ' 실제 WebM·PCM·출처 JSON', { output: output.path, sha256: digest(output.bytes), bytes: output.bytes.length, decoded, frames, tailRms }); return json;
  };
  await runExport(true);
  if (phase === 'media') {
    await upload('기준 이미지 교체', 'same-original-upload.png', 'image/png', base, () => preview.evaluate(badge).then(value => value.dark === 0));
    check(await panel.getByRole('button', { name: '립싱크 원본·결과 출처 JSON 다운로드', exact: true }).count() === 0, '원본 교체가 이전 기록을 무효화하지 않았습니다.');
    await runExport(false);
    await panel.getByRole('button', { name: '오디오 포함 WebM 만들기', exact: true }).click(); await panel.getByRole('button', { name: '중지 (Esc)', exact: true }).waitFor(); await page.keyboard.press('Escape'); await wait('취소 완료', () => panel.getByRole('button', { name: '오디오 포함 WebM 만들기', exact: true }).isEnabled(), Boolean);
    await new Promise(resolve => setTimeout(resolve, 2300)); check(await panel.getByRole('button', { name: '립싱크 WebM 다운로드', exact: true }).count() === 0 && await panel.getByRole('button', { name: '립싱크 원본·결과 출처 JSON 다운로드', exact: true }).count() === 0, '취소한 영상 또는 기록이 늦게 표시됐습니다.'); stage('실제 인코더 취소 뒤 영상·출처 미노출');
  } else {
    const selector = '#lip-sync-disclosure-root'; const layout = await measureLipSyncDisclosureLayout(page.locator(selector)); const axe = await new AxeBuilder({ page }).include(selector).withRules(['color-contrast', 'label', 'button-name']).analyze();
    const unresolved = axe.incomplete.flatMap(entry => entry.nodes.map(node => ({ rule: entry.id, target: node.target, summary: node.failureSummary }))); const pixelChecks = await measureStoryPixelContrast(page, unresolved.flatMap(entry => entry.target).filter(selector => typeof selector === 'string'));
    const row = { width, theme, ...layout, axeViolations: axe.violations, unresolved, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.brokenVideo.length && !layout.wordBreakFailures.length && !axe.violations.length && pixelChecks.every(entry => entry.passed), screenshots: [] };
    for (const [name, anchor] of [['inputs', panel.getByLabel('기준 이미지 교체', { exact: true })], ['preview', preview], ['disclosure', panel.getByRole('button', { name: '립싱크 원본·결과 출처 JSON 다운로드', exact: true })]]) { await anchor.scrollIntoViewIfNeeded(); const screenshot = path.join(directory, name + '.png'); await page.screenshot({ path: screenshot, fullPage: false }); row.screenshots.push(screenshot); }
    report.layouts.push(row); check(row.passed, '신규 2D 출처 UI 검사 실패', row);
  }
  check(await page.evaluate(() => JSON.stringify(window.lipSyncDisclosureFixture.document)) === before, '2D 출력이 원고 원본을 바꿨습니다.');
  report.sourceSha256After = await sourceHashes(); report.sourcesUnchanged = JSON.stringify(report.sourceSha256Before) === JSON.stringify(report.sourceSha256After); await Promise.all(observations);
  check(report.sourcesUnchanged && !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.unexpectedApi.length && !report.blockedExternal.length && !report.targetCrashes.length, '런타임·요청·소스 동결 검사 실패', { sourcesUnchanged: report.sourcesUnchanged, errors: report.errors, consoleErrors: report.consoleErrors, httpFailures: report.httpFailures, failedRequests: report.failedRequests, unexpectedApi: report.unexpectedApi, blockedExternal: report.blockedExternal, targetCrashes: report.targetCrashes });
  report.passed = phase === 'media' ? report.stages.length === 3 : report.stages.length === 1 && report.layouts.length === 1 && report.layouts.every(row => row.passed);
} catch (cause) { report.failure = cause instanceof Error ? cause.stack : String(cause); report.passed = false; }
finally {
  closing = true; if (page && !page.isClosed()) await page.evaluate(() => window.lipSyncDisclosureFixture?.unmount?.()).catch(() => undefined);
  await browser?.close(); await server?.close(); await Promise.allSettled(observations); report.cleanup = { browserDisconnected: !browser?.isConnected(), serverStopped: !server?.httpServer?.listening };
  if (!report.cleanup.browserDisconnected || !report.cleanup.serverStopped || report.errors.length || report.consoleErrors.length || report.httpFailures.length || report.failedRequests.length || report.unexpectedApi.length || report.blockedExternal.length || report.targetCrashes.length) { report.passed = false; report.failure ??= '정리 뒤에도 세션 또는 런타임 오류가 남았습니다.'; }
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ passed: report.passed, report: path.join(directory, 'report.json'), failure: report.failure ?? null, cleanup: report.cleanup })); if (!report.passed) process.exitCode = 1;
