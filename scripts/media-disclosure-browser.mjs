/** 실제 4K 인코딩·원본/출력 해시·공유 영상 AI 표시·신규 출력 UI의 격리 검증. 유료 호출은 없다. */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mediaDisclosureFixtureModule, measureDisclosureLayout } from './media-disclosure-browser-fixture.mjs';

const flags = new Map(process.argv.slice(2).map(value => { const at = value.indexOf('='); return [value.slice(0, at < 0 ? undefined : at), at < 0 ? '1' : value.slice(at + 1)]; }));
const proposal = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.MEDIA_DISCLOSURE_REPO_ROOT ?? path.resolve(proposal, '..');
const overlay = process.env.MEDIA_DISCLOSURE_OVERLAY === '0' || !existsSync(path.join(proposal, 'next')) ? null : path.join(proposal, 'next');
const phase = flags.get('--phase') ?? 'media'; const screen = flags.get('--screen');
const condition = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
function check(value, message, details) { if (!value) throw new Error(message + (details === undefined ? '' : ': ' + JSON.stringify(details))); }
check(['media', 'screen'].includes(phase) && (phase === 'screen' ? condition : !screen), 'media 또는 screen의 한 조건을 지정해 주세요.');
const directory = path.resolve(process.env.MEDIA_DISCLOSURE_ARTIFACTS ?? path.join(proposal, 'browser-evidence'), phase === 'screen' ? screen : 'media');
const port = Number(process.env.MEDIA_DISCLOSURE_PORT ?? 4203); const origin = `http://127.0.0.1:${port}`;
const width = Number(condition?.[1] ?? 1440); const theme = condition?.[2] ?? 'light';
const routePath = '/__media-disclosure'; const virtualId = '\0media-disclosure-fixture';
const require = createRequire(path.join(root, 'package.json')); const dependency = name => import(pathToFileURL(require.resolve(name)).href);
const [playwright, { createServer }, { default: AxeBuilder }, { Image, encodePng, decode }, { unzipSync }, { measureStoryPixelContrast }, { installMediaObservation }] = await Promise.all([
  dependency('playwright'), dependency('vite'), dependency('@axe-core/playwright'), dependency('image-js'), dependency('fflate'),
  import(pathToFileURL(path.join(root, 'scripts/story-image-export-contrast.mjs')).href),
  import(pathToFileURL(path.join(root, 'scripts/generated-video-production-browser-fixtures.mjs')).href),
]);
const chromium = playwright.chromium ?? playwright.default?.chromium;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const disclosureFiles = ["apps/web/src/domains/creator/generative/GeneratedClipEditor.test.tsx", "apps/web/src/domains/creator/generative/GeneratedClipEditor.tsx", "apps/web/src/domains/creator/generative/GeneratedVideoOutputPreview.tsx", "apps/web/src/domains/creator/generative/GeneratedVideoProviderPanel.tsx", "apps/web/src/domains/creator/generative/GeneratedVideoTimelinePreview.tsx", "apps/web/src/domains/creator/generative/StudioGenerativePage.tsx", "apps/web/src/domains/creator/generative/generated-video-audio.ts", "apps/web/src/domains/creator/generative/generated-video-composition.ts", "apps/web/src/domains/creator/generative/generated-video-disclosure-composition.test.ts", "apps/web/src/domains/creator/generative/generated-video-disclosure.test.ts", "apps/web/src/domains/creator/generative/generated-video-disclosure.ts", "apps/web/src/domains/creator/generative/generated-video-edit.ts", "apps/web/src/domains/creator/generative/generated-video-export.ts", "apps/web/src/domains/creator/generative/generated-video-project.ts", "apps/web/src/domains/creator/generative/generated-video-provenance-storage.test.ts", "apps/web/src/domains/creator/generative/generated-video-provider-manager.ts", "apps/web/src/domains/creator/planning/story-beats/StoryImageExportControls.test.tsx", "apps/web/src/domains/creator/planning/story-beats/StoryImageExportControls.tsx", "apps/web/src/domains/creator/planning/story-beats/story-export-raster.ts", "apps/web/src/domains/creator/planning/story-beats/story-image-disclosure.test.ts", "apps/web/src/domains/creator/planning/story-beats/story-image-disclosure.ts", "apps/web/src/domains/creator/planning/story-beats/story-image-export-renderer.ts", "apps/web/src/domains/creator/planning/story-beats/story-image-export.ts", "apps/web/src/domains/creator/planning/story-beats/story-image-rendering.test.ts", "apps/web/src/domains/creator/studio-media-provenance.test.ts", "apps/web/src/domains/creator/studio-media-provenance.ts"];
const sources = [...disclosureFiles, 'apps/web/src/domains/creator/generative/generated-video-project-storage.ts', 'apps/web/src/domains/creator/generative/generated-video-media.ts', 'apps/web/src/domains/creator/storage/opfs-asset-store.ts', 'apps/web/src/app/styles/globals.css', 'apps/web/src/app/styles/design-themes.css', 'apps/web/src/app/styles/unified-theme-contract.css', 'scripts/story-image-export-contrast.mjs'];
const sourcePath = name => overlay && existsSync(path.join(overlay, name)) ? path.join(overlay, name) : path.join(root, name);
const sourceHashes = async () => Object.fromEntries(await Promise.all(sources.map(async name => [name, digest(await fs.readFile(sourcePath(name)))])));
const report = { phase, screen: screen ?? null, overlay, scope: '실제 StoryImageExportControls·GeneratedVideoTimelinePreview·GeneratedVideoOutputPreview와 제품 CSS. PNG/JPEG·WebCodecs 합성·출처 JSON·SQLite/OPFS 저장은 실제 경로. 전체 Editor 라우트와 실제 유료 생성·공급자 메타데이터 인증은 범위 밖.', fixture: '320×180 명시적 PNG와 FFmpeg가 만든 1초 VP9 원본, 0.75초 PCM 사인파. AI 출처는 명시적 테스트 기록이며 공급자 응답·TTS 호출을 검증했다고 주장하지 않음.', paidProviderCalls: 0, stages: [], layouts: [], downloads: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], expectedLocalMediaAborts: [], unexpectedApi: [], blockedExternal: [], targetCrashes: [] };
const stage = (name, details = {}) => { report.stages.push({ name, passed: true, ...details }); console.log(`4K/출처 시험: ${name} PASS`); };
let server; let browser; let page; let closing = false; const observations = [];
await fs.mkdir(directory, { recursive: true });
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = '1'; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = '1';
try {
  const disk = await fs.statfs(directory); check(Number(disk.bavail) * Number(disk.bsize) >= 256 * 1024 * 1024, '시험 전에 256MiB 이상 여유가 필요합니다.');
  report.sourceSha256Before = await sourceHashes(); report.head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  report.executedHarness = { path: fileURLToPath(import.meta.url), sha256: digest(await fs.readFile(fileURLToPath(import.meta.url))), fixtureSha256: digest(await fs.readFile(new URL('./media-disclosure-browser-fixture.mjs', import.meta.url))) };
  const image = new Image(320, 180, { colorModel: 'RGBA' });
  for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) image.setPixel(x, y, x < 160 ? [56, 112, 175, 255] : [213, 153, 72, 255]);
  const originalPng = Buffer.from(encodePng(image)); const dataUrl = 'data:image/png;base64,' + originalPng.toString('base64');
  const originalVideoPath = path.join(directory, 'original-fixture.webm');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'color=c=0x24558e:s=160x96:r=12:d=1', '-an', '-c:v', 'libvpx-vp9', '-threads', '1', '-pix_fmt', 'yuv420p', originalVideoPath], { timeout: 30000 });
  const originalVideo = await fs.readFile(originalVideoPath);
  const samples = 36000; const wave = Buffer.alloc(44 + samples * 2); wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8); wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22); wave.writeUInt32LE(48000, 24); wave.writeUInt32LE(96000, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) wave.writeInt16LE(Math.round(Math.sin(index * 2 * Math.PI * 440 / 48000) * 12000), 44 + index * 2);
  report.originals = { png: digest(originalPng), video: digest(originalVideo), wave: digest(wave) };
  const dependencies = await fs.realpath(path.join(root, 'node_modules/.pnpm'));
  const candidate = name => ['', '.ts', '.tsx', '.js', '.json'].map(suffix => name + suffix).find(existsSync);
  server = await createServer({ root: path.join(root, 'apps/web'), configFile: path.join(root, 'apps/web/vite.config.ts'), cacheDir: path.join(directory, 'vite-cache'), logLevel: 'warn', server: { host: '127.0.0.1', port, strictPort: true, watch: null, fs: { allow: [root, dependencies, ...(overlay ? [overlay] : [])] } }, plugins: [{
    name: 'media-disclosure-proposal-overlay', enforce: 'pre',
    async resolveId(id, importer, options) {
      if (!overlay || id.startsWith('\0')) return null;
      if (!id.startsWith('/') && !id.startsWith('.') && importer?.startsWith(overlay + '/')) return this.resolve(id, path.join(root, 'apps/web/src/main.tsx'), { ...options, skipSelf: true });
      const clean = id.split('?')[0];
      const original = clean.startsWith('/src/') ? path.join(root, 'apps/web', clean) : clean.startsWith(root + '/') ? clean
        : clean.startsWith('.') && importer ? path.resolve(path.dirname(importer.split('?')[0]), clean) : null;
      if (!original) return null;
      const relative = original.startsWith(overlay + '/') ? path.relative(overlay, original) : original.startsWith(root + '/') ? path.relative(root, original) : null;
      if (relative === null) return null;
      const replacement = candidate(path.join(overlay, relative)); if (replacement) return replacement;
      if (original.startsWith(overlay + '/')) return this.resolve(path.join(root, relative), importer, { ...options, skipSelf: true });
      return null;
    },
  }, {
    name: 'media-disclosure-browser-fixture',
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-router-dom', 'lucide-react', '@toonstudio/react-compiler-runtime-cjs', 'image-js', 'fflate', 'pdf-lib', 'ag-psd'] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return mediaDisclosureFixtureModule({ dataUrl, videoBase64: originalVideo.toString('base64'), waveBase64: wave.toString('base64') }); },
    configureServer(vite) { vite.middlewares.use(routePath, async (_req, res, next) => { try { const html = await vite.transformIndexHtml(routePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>4K·출처 실제 컴포넌트 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__media-disclosure-fixture"></script></body></html>'); res.setHeader('Content-Type', 'text/html'); res.end(html); } catch (cause) { next(cause); } }); },
  }] }); await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? '/tmp/chromium', headless: true, ignoreDefaultArgs: ['--disable-dev-shm-usage'], args: ['--no-sandbox', '--disable-gpu', '--enable-automation'] });
  const diagnostic = await browser.newBrowserCDPSession(); report.chromiumArguments = (await diagnostic.send('Browser.getBrowserCommandLine')).arguments; report.tempDirectory = process.env.TMPDIR ?? null;
  check(!report.chromiumArguments.includes('--disable-dev-shm-usage'), '공유 메모리를 사용하는 Chromium 인자가 필요합니다.');
  diagnostic.on('Target.targetCrashed', event => report.targetCrashes.push(event)); await diagnostic.send('Target.setDiscoverTargets', { discover: true });
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ko-KR', timezoneId: 'Asia/Seoul', acceptDownloads: true });
  await context.addInitScript(installMediaObservation, origin);
  await context.addInitScript(origin => { if (location.origin === origin) localStorage.setItem('toonstudio-lang', 'ko'); }, origin);
  await context.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.origin !== origin) { report.blockedExternal.push(url.origin + url.pathname); await route.abort('blockedbyclient'); return; }
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
    let body;
    if (url.pathname === '/api/auth/session') body = { authenticated: false, user: null };
    else if (url.pathname === '/api/me' || url.pathname === '/api/me/merge') body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
    else { report.unexpectedApi.push(url.pathname); await route.fulfill({ status: 501, contentType: 'application/json', body: JSON.stringify({ message: '정의하지 않은 시험 API' }) }); return; }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('crash', () => { report.rendererCrash = { observedAt: new Date().toISOString(), operation: report.currentOperation }; });
  page.on('pageerror', cause => report.errors.push(cause.message)); page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on('download', download => report.downloads.push({ suggestedFilename: download.suggestedFilename() }));
  page.on('requestfailed', request => { const failed = { url: request.url(), error: request.failure()?.errorText }; observations.push((async () => {
    if (failed.url.startsWith('blob:') && failed.error === 'net::ERR_ABORTED') {
      if (closing) { report.expectedLocalMediaAborts.push({ ...failed, reason: '정리 중 관찰된 로컬 미디어 중단' }); return; }
      const observed = await page.evaluate(async url => { const state = window.videoProductionMedia; const deadline = performance.now() + 2000; let snapshot; do { snapshot = { lifecycle: state.urls[url], events: state.events[url] ?? [] }; if (snapshot.lifecycle?.revoked || snapshot.events.some(event => event.error || event.event === 'loadeddata')) break; await new Promise(resolve => setTimeout(resolve, 25)); } while (performance.now() < deadline); return snapshot; }, failed.url);
      if (!observed.events.some(event => event.error) && (observed.lifecycle?.revoked || observed.events.some(event => event.event === 'loadeddata' && event.duration > 0))) { report.expectedLocalMediaAborts.push({ ...failed, observed, reason: '실제 해독 또는 URL 해제 뒤 중단. 출력 픽셀/PCM/원본 해시는 별도로 검증.' }); return; }
      failed.observed = observed;
    }
    report.failedRequests.push(failed);
  })().catch(cause => report.failedRequests.push({ ...failed, observationError: cause.message }))); });
  const wait = async (name, read, accepted, milliseconds = 45000) => { report.currentOperation = { name, startedAt: new Date().toISOString(), timeoutMs: milliseconds }; const until = Date.now() + milliseconds; let value; while (Date.now() < until) { value = await read(); if (accepted(value)) return value; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error(name + ' 준비 기한 초과: ' + JSON.stringify(value)); };
  await page.goto(origin + routePath, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const imagePanel = page.getByTestId('story-image-export-controls'); await imagePanel.waitFor();
  await page.evaluate(theme => window.mediaDisclosureFixture.useTheme.getState().setPreference(theme), theme); await page.evaluate(() => document.fonts.ready);
  await wait('실제 원본 영상 해독', () => page.getByTestId('media-disclosure-state').textContent(), value => value === '준비 완료');
  const beforeStory = await page.evaluate(() => JSON.stringify(window.mediaDisclosureFixture.story));
  const saveDownload = async (locator, filename) => {
    const awaited = page.waitForEvent('download', { timeout: 60000 }); await locator.click(); const download = await awaited;
    const output = path.join(directory, filename); await download.saveAs(output); const failure = await download.failure(); check(!failure, '다운로드 실패', failure);
    await wait('이미지 출력 완료', () => imagePanel.getByRole('button', { name: '이미지 파일 다운로드', exact: true }).isEnabled(), Boolean);
    return await fs.readFile(output);
  };
  const imageDownload = imagePanel.getByRole('button', { name: '이미지 파일 다운로드', exact: true });
  if (phase === 'media') {
    await imagePanel.getByRole('button', { name: '4K 너비 선택 · 3840px', exact: true }).click();
    for (const format of ['long-png', 'long-jpg']) {
      await imagePanel.getByLabel('파일 형식', { exact: true }).selectOption(format);
      const bytes = await saveDownload(imageDownload, format === 'long-png' ? 'image-3840.png' : 'image-3840.jpg');
      const decoded = decode(bytes); check(decoded.width === 3840 && decoded.height === 2706, '실제 4K 출력 크기 불일치', { width: decoded.width, height: decoded.height });
      const left = decoded.getPixel(900, 1500); const right = decoded.getPixel(3000, 1500);
      check(Math.abs(left[0] - 56) < 10 && Math.abs(right[0] - 213) < 10, '4K 원본 색 배치가 달라졌습니다.', { left, right });
      const disclosureBytes = await saveDownload(imagePanel.getByRole('button', { name: '생성·원본 출처 JSON 다운로드', exact: true }), format + '-disclosure.json'); const record = JSON.parse(disclosureBytes.toString());
      check(record.output.sha256 === digest(bytes) && record.output.requestedWidthPx === 3840 && !('widthPx' in record.output) && record.cuts[0].provenance.sourceSha256 === report.originals.png && record.visibleLabel === 'AI GENERATED' && record.verification.authenticatedSignature === false, '정지 출처 JSON의 원본·실제 출력 연결 불일치', record);
      stage(format + ' 실제 3840px 인코딩·재해독·출처 JSON', { width: decoded.width, height: decoded.height, bytes: bytes.length, sha256: digest(bytes), left, right });
    }
    for (const format of ['square-zip', 'psd']) {
      await imagePanel.getByLabel('파일 형식', { exact: true }).selectOption(format); const downloads = report.downloads.length; await imageDownload.click();
      await imagePanel.getByRole('alert').waitFor(); const detail = await imagePanel.getByRole('status').innerText();
      check(/메모리|128 MiB/u.test(detail) && await imagePanel.getByLabel('컷 너비 (px)').inputValue() === '3840' && report.downloads.length === downloads, '한도 오류를 조용한 축소·다운로드로 바꿨습니다.', detail);
      stage(format + ' 3840px 한도 명시·원본 보존', { detail });
    }
    const archiveBytes = await saveDownload(imagePanel.getByRole('button', { name: '원본 출처 ZIP 다운로드', exact: true }), 'original-source.zip'); const files = unzipSync(archiveBytes); const originalManifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    check(originalManifest.sources.length === 1 && digest(files[originalManifest.sources[0].path]) === report.originals.png, '원본 ZIP 바이트가 바뀌었습니다.');
    stage('원본 PNG·생성 이력 ZIP 그대로 보존', { originalSha256: report.originals.png });
  } else {
    await imagePanel.getByLabel('컷 너비 (px)').fill('640'); await saveDownload(imageDownload, 'small-image.png'); await imagePanel.getByRole('button', { name: '4K 너비 선택 · 3840px', exact: true }).click();
  }
  const preview = page.getByTestId('generated-video-timeline-preview');
  const readPreviewBadge = () => preview.locator('canvas').evaluate(canvas => { const context = canvas.getContext('2d'); const pixels = context.getImageData(12, 12, 180, 55).data; let dark = 0, white = 0; for (let i = 0; i < pixels.length; i += 4) { if (pixels[i] < 40 && pixels[i+1] < 40 && pixels[i+2] < 50) dark++; if (pixels[i] > 220 && pixels[i+1] > 220 && pixels[i+2] > 220) white++; } const center = [...context.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data]; return { dark, white, center, width: canvas.width, height: canvas.height }; });
  for (const mode of phase === 'media' ? ['video', 'unknown', 'audio'] : ['video']) {
    const name = mode === 'video' ? 'AI 영상 fixture' : mode === 'audio' ? 'AI 음성 fixture' : '출처 미확인 fixture'; await page.getByRole('button', { name, exact: true }).click();
    await wait('fixture 입력 준비', () => page.getByTestId('media-disclosure-state').evaluate(element => ({ mode: element.dataset.inputMode, state: element.textContent })), value => value.mode === mode && value.state === '준비 완료');
    await wait('실제 미리보기 프레임', () => preview.getByRole('button', { name: '재생', exact: true }).isEnabled(), Boolean);
    const previewBadge = await wait('실제 캔버스 크기·원본 프레임', readPreviewBadge, value => value.width === 832 && value.height === 480 && value.center[3] === 255 && value.center.slice(0, 3).every((channel, index) => Math.abs(channel - [36, 85, 142][index]) <= 5)); const expectedAi = mode !== 'unknown';
    check(expectedAi ? previewBadge.dark > 1500 && previewBadge.white > 50 : previewBadge.white === 0, '미리보기 AI 표시가 실제 포함 출처와 다릅니다.', { mode, previewBadge });
    await page.getByRole('button', { name: '실제 WebM 합성 실행', exact: true }).click();
    await wait('실제 WebCodecs 출력 완료', () => page.evaluate(() => Boolean(window.mediaDisclosureFixture.output)), Boolean, 60000);
    const productOutput = page.getByRole('region', { name: '실제 출력 영상 미리보기', exact: true });
    await wait('출력 HTMLVideo 해독', () => productOutput.locator('video').evaluate(video => ({ ready: video.readyState, width: video.videoWidth, error: video.error?.code })), value => value.ready >= 2 && value.width > 0 && !value.error);
    const playback = await productOutput.locator('video').evaluate(async video => { video.muted = true; video.currentTime = 0; await video.play(); const before = video.currentTime; await new Promise(resolve => setTimeout(resolve, 150)); video.pause(); return { before, after: video.currentTime, width: video.videoWidth, height: video.videoHeight }; }); check(playback.after > playback.before, '출력 영상이 실제 재생되지 않았습니다.', playback);
    const actual = await page.evaluate(async mode => { const value = window.mediaDisclosureFixture.output; const data = new Uint8Array(await value.blob.arrayBuffer()); const base64 = btoa(Array.from(data, byte => String.fromCharCode(byte)).join('')); const video = document.querySelector('video[aria-label="다운로드한 편집 영상 재생"]'); const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight; const context = canvas.getContext('2d'); context.drawImage(video, 0, 0); const pixels = context.getImageData(12, 12, 180, 55).data; let dark=0,white=0; for(let i=0;i<pixels.length;i+=4){if(pixels[i]<40&&pixels[i+1]<40&&pixels[i+2]<50)dark++;if(pixels[i]>220&&pixels[i+1]>220&&pixels[i+2]>220)white++;}canvas.width=0;canvas.height=0;let audio=null;if(mode==='audio'){const ac=new AudioContext({sampleRate:48000});try{const decoded=await ac.decodeAudioData(await value.blob.arrayBuffer());const channel=decoded.getChannelData(0);let power=0;for(let i=0;i<Math.min(channel.length,24000);i++)power+=channel[i]*channel[i];audio={sampleRate:decoded.sampleRate,channels:decoded.numberOfChannels,duration:decoded.duration,rms:Math.sqrt(power/Math.min(channel.length,24000))};}finally{await ac.close();}}return{base64,record:value.disclosure,badge:{dark,white},audio}; }, mode);
    const outputBytes = Buffer.from(actual.base64, 'base64'); await fs.writeFile(path.join(directory, `video-${mode}.webm`), outputBytes);
    const json = JSON.parse((await saveDownload(productOutput.getByRole('button', { name: '원본·편집 출처 JSON 다운로드', exact: true }), `video-${mode}-disclosure.json`)).toString());
    check(json.output.sha256 === digest(outputBytes) && json.aiGeneratedContentIncluded === expectedAi && json.clips[0].provenance.sourceSha256 === report.originals.video && json.verification.authenticatedSignature === false && JSON.stringify(json) === JSON.stringify(actual.record), '영상 JSON 실제 파일·원본·AI 기록 불일치', json);
    check(expectedAi ? actual.badge.dark > 1500 && actual.badge.white > 50 : actual.badge.white === 0, '출력 영상 AI 표시가 미리보기와 다릅니다.', actual.badge);
    if (mode === 'audio') check(actual.audio?.sampleRate === 48000 && actual.audio.channels === 2 && actual.audio.rms > 0.1 && json.audio[0].provenance.sourceSha256 === report.originals.wave, 'AI 음성이 출력 PCM에 실제 포함되지 않았습니다.', actual.audio);
    stage(mode + ' 실제 미리보기·영상 출력·JSON 일치', { sha256: digest(outputBytes), bytes: outputBytes.length, previewBadge, outputBadge: actual.badge, playback, audio: actual.audio });
    if (mode === 'audio') { const stored = await page.evaluate(() => window.mediaDisclosureFixture.roundTrip()); check(stored.clips[0].sha256 === report.originals.video && stored.clips[0].provenance.origin === 'unknown' && stored.audio[0].sha256 === report.originals.wave && stored.audio[0].provenance.origin === 'ai-generated', '실제 기기 저장 출처/원본 왕복 불일치', stored); stage('실제 SQLite·OPFS 출처와 원본 왕복', stored); }
  }
  check(await page.evaluate(() => JSON.stringify(window.mediaDisclosureFixture.story)) === beforeStory, '내보내기가 원고 원본을 바꿨습니다.');
  if (phase === 'screen') {
    for (const [name, selector] of [['story', '[data-testid="story-image-export-controls"]'], ['timeline', '[data-testid="generated-video-timeline-preview"]'], ['output', 'section[aria-label="실제 출력 영상 미리보기"]']]) {
      const panel = page.locator(selector); await panel.scrollIntoViewIfNeeded(); const layout = await measureDisclosureLayout(panel);
      const axe = await new AxeBuilder({ page }).include(selector).withRules(['color-contrast', 'label', 'button-name']).analyze(); const unresolved = axe.incomplete.flatMap(entry => entry.nodes.map(node => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
      const pixelChecks = await measureStoryPixelContrast(page, unresolved.flatMap(entry => entry.target).filter(selector => typeof selector === 'string'));
      const row = { name, width, theme, ...layout, axeViolations: axe.violations, unresolved, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.brokenVideo.length && !layout.wordBreakFailures.length && !axe.violations.length && pixelChecks.every(entry => entry.passed) };
      row.screenshot = path.join(directory, name + '.png'); await page.screenshot({ path: row.screenshot, fullPage: false }); report.layouts.push(row); check(row.passed, '신규 출력 UI 검사 실패', row);
    }
  }
  report.sourceSha256After = await sourceHashes(); report.sourcesUnchanged = JSON.stringify(report.sourceSha256Before) === JSON.stringify(report.sourceSha256After);
  await Promise.all(observations); check(report.sourcesUnchanged && !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.unexpectedApi.length && !report.blockedExternal.length && !report.targetCrashes.length, '런타임·요청·소스 동결 검사 실패', { errors: report.errors, consoleErrors: report.consoleErrors, httpFailures: report.httpFailures, failedRequests: report.failedRequests, unexpectedApi: report.unexpectedApi, blockedExternal: report.blockedExternal, targetCrashes: report.targetCrashes, sourcesUnchanged: report.sourcesUnchanged });
  report.passed = phase === 'media' ? report.stages.length === 9 : report.layouts.length === 3 && report.layouts.every(row => row.passed);
} catch (cause) { report.failure = cause instanceof Error ? cause.stack : String(cause); report.passed = false; }
finally {
  closing = true;
  if (page && !page.isClosed()) await page.evaluate(() => window.mediaDisclosureFixture?.unmount?.()).catch(() => undefined);
  await browser?.close(); await server?.close(); await Promise.allSettled(observations);
  report.cleanup = { browserDisconnected: !browser?.isConnected(), serverStopped: !server?.httpServer?.listening };
  if (!report.cleanup.browserDisconnected || !report.cleanup.serverStopped || report.errors.length || report.consoleErrors.length || report.httpFailures.length || report.failedRequests.length || report.unexpectedApi.length || report.blockedExternal.length || report.targetCrashes.length) { report.passed = false; report.failure ??= '정리 뒤에도 세션 또는 런타임 오류가 남았습니다.'; }
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ passed: report.passed, report: path.join(directory, 'report.json'), failure: report.failure ?? null, cleanup: report.cleanup }));
if (!report.passed) process.exitCode = 1;
