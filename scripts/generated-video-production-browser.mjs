/** 실제 Editor·제품 CSS·SQLite/OPFS·원본 디코딩 시험. phase별로 독립 실행한다. 전체 Studio 라우트/운영 공급자 검증은 아니다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";
import {
  assertCheck, createVideoProductionFixtures, hashFile, hashBytes, readPcm, signalStats, compareRain,
  expectedRgb, colorMatches, inspectCompositionExport, editorFixtureModule, installMediaObservation,
  CC0_PATH, CC0_SHA256, EXPECTED_SOURCE_VOLUME, EXPECTED_AUDIO_VOLUME,
} from "./generated-video-production-browser-fixtures.mjs";

const flags = new Map(process.argv.slice(2).map((entry) => { const at = entry.indexOf("="); return [entry.slice(0, at < 0 ? undefined : at), at < 0 ? "1" : entry.slice(at + 1)]; }));
const root = process.env.GENERATED_VIDEO_REPO_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const phase = flags.get("--phase") ?? process.env.GENERATED_VIDEO_PHASE ?? "media";
const screen = flags.get("--screen") ?? process.env.GENERATED_VIDEO_SCREEN;
const screenMatch = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
assertCheck(["media", "screen"].includes(phase), "--phase=media 또는 --phase=screen을 지정하세요");
assertCheck(phase === "screen" ? !!screenMatch : !screen, "화면 phase는 --screen=375-light 등 한 조건이 필요하고 media phase에는 screen을 쓰지 않습니다");
const directory = path.resolve(process.env.GENERATED_VIDEO_PRODUCTION_ARTIFACTS ?? path.join(root, "../generated-video-production-evidence"), phase === "screen" ? screen : "media");
const port = Number(process.env.GENERATED_VIDEO_PRODUCTION_PORT ?? 4194); const origin = `http://127.0.0.1:${port}`;
const width = Number(screenMatch?.[1] ?? 1440); const theme = screenMatch?.[2] ?? "light";
const fixturePath = "/__generated-video-production"; const virtualId = "\0generated-video-production-fixture";
const scope = { ownerId: "video-browser-owner", projectId: "video-browser-project" };
const timeoutBudget = { navigationMs: 90000, uiLookupMs: 30000, enabledMs: 45000, downloadMs: 90000 };
const report = { timeoutBudget, phase, screen: screen ?? null, scope: "실제 GeneratedClipEditor·제품 CSS·owner/project 기기 저장·Canvas compositor·PCM·WebM. 전체 Studio route·실제 Gemini 공급자·AAC/ToonBridge 운영 검증은 포함하지 않음.",
  fixture: "4초 원본 RGB/Opus WebM·실제 WAV/MP3. 기존 배포 CC0 OGG를 그대로 fetch/해독한다. Gemini HTTP 응답만 명시적 0.4초 24kHz 모노 5230Hz WAV이며 제품 해독·저장·합성은 모의 처리하지 않음.",
  paidProviderCalls: 0, stages: [], layouts: [], audioEdits: [], voiceRequests: [], cc0Responses: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], expectedLocalMediaAborts: [], apiRequests: [], externalRequests: [] };
const sourceNames = ["GeneratedClipEditor.tsx", "GeneratedVideoProviderPanel.tsx", "generated-video-provider.ts", "generated-video-provider-manager.ts", "generated-video-provider-store.ts", "GeneratedClipAudioEditor.tsx", "GeneratedClipCaptionEditor.tsx", "GeneratedVideoOutputPreview.tsx", "GeneratedVideoProjectControls.tsx", "GeneratedVideoTimeline.tsx", "GeneratedVideoTimelinePreview.tsx", "generated-video-composition.ts", "generated-video-edit.ts", "generated-video-export.ts", "generated-video-source-audio.ts", "use-generated-video-preview-audio.ts", "generated-video-project.ts", "generated-video-project-storage.ts", "use-generated-video-project.ts", "generated-video-audio-library.ts", "GeneratedVideoAudioLibrary.tsx", "GeneratedVideoSourceAudioControls.tsx"];
const sourcePaths = [...sourceNames.map((name) => `apps/web/src/domains/creator/generative/${name}`), "scripts/generated-video-production-browser.mjs", "scripts/generated-video-production-browser-fixtures.mjs", "scripts/story-image-export-contrast.mjs", "apps/web/src/app/styles/globals.css", "apps/web/src/app/styles/design-themes.css", "apps/web/src/app/styles/unified-theme-contract.css"];
sourcePaths.push(...["GeneratedVideoOutputControls.tsx", "generated-video-output.ts", "GeneratedVideoBatchControls.tsx", "GeneratedVideoStorySources.tsx", "generated-video-batch.ts", "generated-video-submission-receipts.ts"].map((name) => `apps/web/src/domains/creator/generative/${name}`));
sourcePaths.push(...["GeneratedVideoSavedMusicPicker.tsx", "generated-video-saved-music.ts", "use-generated-video-work-authority.ts", "generated-video-disclosure.ts"].map((name) => `apps/web/src/domains/creator/generative/${name}`), "apps/web/src/domains/creator/music/studio-music-library.ts", "apps/web/src/domains/creator/media-provenance/studio-media-provenance.ts");
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (name) => [name, await hashFile(path.join(root, name))])));
const stage = (name, details = {}) => { report.stages.push({ name, passed: true, ...details }); console.log(`영상 제작 시험: ${name} PASS`); };
await fs.mkdir(directory, { recursive: true });
const disk = await fs.statfs(directory); assertCheck(Number(disk.bavail) * Number(disk.bsize) >= 256 * 1024 * 1024, "작은 미디어 시험에도 최소 256MiB 여유가 필요합니다");
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
let server; let browser; let page; let fixtures; let closing = false; const networkChecks = [];

try {
  report.sourceSha256Before = await hashes(); report.head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fixtures = await createVideoProductionFixtures(root, path.join(directory, "fixtures")); report.fixtureHashes = fixtures.hashes;
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(root, "node_modules/.cache/generated-video-production-browser-vite"), logLevel: "warn", server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } }, plugins: [{
    name: "generated-video-production-fixture",
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return editorFixtureModule; },
    configureServer(vite) {
      vite.middlewares.use(fixturePath, async (_req, res, next) => {
        try { const html = await vite.transformIndexHtml(fixturePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>영상 제작 실제 편집기 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__generated-video-production-fixture"></script></body></html>'); res.setHeader("Content-Type", "text/html"); res.end(html); }
        catch (error) { next(error); }
      });
    },
  }] });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, ignoreDefaultArgs: ["--disable-dev-shm-usage"], args: ["--no-sandbox", "--disable-gpu", "--enable-automation"] });
  // Playwright 기본 인자도 제거해야 Chromium이 /dev/shm을 사용한다. 실제 명령줄과 종료 원인을 보존한다.
  const browserDiagnostics = await browser.newBrowserCDPSession();
  report.chromiumArguments = (await browserDiagnostics.send("Browser.getBrowserCommandLine")).arguments;
  report.targetCrashes = []; report.tempDirectory = process.env.TMPDIR ?? null;
  browserDiagnostics.on("Target.targetCrashed", (event) => report.targetCrashes.push(event));
  await browserDiagnostics.send("Target.setDiscoverTargets", { discover: true });
  assertCheck(!report.chromiumArguments.includes("--disable-dev-shm-usage"), "Chromium 공유 메모리 설정이 적용되지 않았습니다");
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: "reduce", locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
  await context.addInitScript(installMediaObservation, origin);
  await context.route("**/*", async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; }
    if (!url.pathname.startsWith("/api/")) { await route.continue(); return; }
    let body;
    if (url.pathname === "/api/creator-intelligence/voice/synthesize" && request.method() === "POST") {
      const input = request.postDataJSON(); const idempotency = Boolean(request.headers()["idempotency-key"]);
      report.voiceRequests.push({ input, idempotency });
      assertCheck(input.provider === "gemini" && input.voice === "Kore" && input.text === "실제 공급자 대신 검증용 파형입니다." && idempotency, "음성 HTTP 계약이 예상과 다릅니다", { input, idempotency });
      body = { status: "ready", provider: "gemini", model: "explicit-browser-wave-fixture", voice: input.voice, mimeType: "audio/wav", audioBase64: fixtures.voiceWave.toString("base64"), generatedAt: "2026-12-09T00:00:00.000Z" };
    } else if (url.pathname === "/api/auth/session") body = { authenticated: true, user: { id: scope.ownerId, name: "영상 검증 계정", email: null, image: null, role: "user" } };
    else if (url.pathname === "/api/me/merge" || url.pathname === "/api/me") body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
    else { report.apiRequests.push({ path: url.pathname, method: request.method() }); await route.fulfill({ status: 501, contentType: "application/json", body: JSON.stringify({ message: "정의되지 않은 시험 API" }) }); return; }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  page = await context.newPage(); page.setDefaultTimeout(timeoutBudget.uiLookupMs);
  page.on("crash", () => { report.rendererCrash = { observedAt: new Date().toISOString(), operation: report.currentOperation ?? null }; });
  page.on("pageerror", (error) => report.errors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("response", (response) => {
    if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() });
    if (new URL(response.url()).pathname === `/${CC0_PATH}`) networkChecks.push(response.body().then((bytes) => report.cc0Responses.push({ status: response.status(), bytes: bytes.length, sha256: hashBytes(bytes) })).catch((error) => report.errors.push(error.message)));
  });
  page.on("requestfailed", (request) => {
    const failure = { url: request.url(), error: request.failure()?.errorText, range: request.headers().range };
    networkChecks.push((async () => {
      if (failure.url.startsWith("blob:") && failure.error === "net::ERR_ABORTED") {
        if (closing) { report.expectedLocalMediaAborts.push({ ...failure, reason: "브라우저 종료 후 로컬 읽기 정리" }); return; }
        const observed = await page.evaluate(async (url) => {
          const state = window.videoProductionMedia; const deadline = performance.now() + 2000;
          const snapshot = () => ({ lifecycle: state.urls[url], events: state.events[url] ?? [], matching: state.elements.filter((element) => element.currentSrc === url || element.getAttribute("src") === url).map((element) => ({ tag: element.tagName, readyState: element.readyState, error: element.error?.code ?? null, duration: Number.isFinite(element.duration) ? element.duration : null, seeking: element.seeking })) });
          let current = snapshot();
          while (!current.lifecycle?.revoked && !current.events.some((event) => event.error || (event.event === "loadedmetadata" && event.duration > 0)) && !current.matching.some((element) => element.error || element.readyState >= 1 && element.duration > 0) && performance.now() < deadline) { await new Promise((resolve) => setTimeout(resolve, 25)); current = snapshot(); }
          return current;
        }, failure.url);
        const decoded = observed.matching.some((media) => media.readyState >= 1 && media.error === null && media.duration > 0) || observed.events.some((event) => event.event === "loadedmetadata" && event.duration > 0 && event.error === null);
        if (!observed.events.some((event) => event.error) && (observed.lifecycle?.revoked || observed.lifecycle && decoded)) {
          report.expectedLocalMediaAborts.push({ ...failure, observed, reason: "관찰된 제품 URL 해제 또는 실제 디코딩된 원본의 seek/프리로드 중단. 프레임·PCM 성공은 별도 필수 검증." }); return;
        }
        failure.observed = observed;
      }
      report.failedRequests.push(failure);
    })().catch((error) => report.failedRequests.push({ ...failure, observationError: error.message })));
  });
  report.currentOperation = { name: "실제 편집기 열기", startedAt: new Date().toISOString(), timeoutMs: timeoutBudget.navigationMs };
  await page.goto(origin + fixturePath, { waitUntil: "domcontentloaded", timeout: timeoutBudget.navigationMs });
  const panel = page.getByTestId("generated-clip-editor"); const timeline = page.getByTestId("generated-video-timeline");
  const preview = page.getByTestId("generated-video-timeline-preview"); const segments = page.getByTestId("generated-video-segment");
  const audioRows = page.getByTestId("generated-audio-track"); const sourceAudio = page.getByRole("region", { name: "원본 영상 소리", exact: true });
  const project = page.getByTestId("generated-video-project-controls");
  await panel.waitFor(); await page.evaluate((value) => window.videoProductionFixture.useTheme.getState().setPreference(value), theme);
  const waitEnabled = async (locator) => {
    report.currentOperation = { name: "컨트롤 준비", locator: String(locator), startedAt: new Date().toISOString(), timeoutMs: timeoutBudget.enabledMs };
    await locator.waitFor(); await locator.evaluate(async (element, timeoutMs) => { const start = performance.now(); while (element.disabled && performance.now() - start < timeoutMs) await new Promise((resolve) => setTimeout(resolve, 25)); if (element.disabled) throw new Error("제품 컨트롤이 준비되지 않았습니다"); }, timeoutBudget.enabledMs);
  };
  const waitPreview = async () => { await waitEnabled(preview.getByRole("button", { name: "재생", exact: true })); };
  const save = async () => { const button = project.getByRole("button", { name: "현재 편집 지금 저장", exact: true }); await waitEnabled(button); await button.click(); await project.getByRole("status").filter({ hasText: "현재 편집을 이 기기에 저장했어요" }).waitFor({ timeout: 60000 }); };
  const rangeValue = async (locator, value) => {
    await waitEnabled(locator); const min = Number(await locator.getAttribute("min")); const max = Number(await locator.getAttribute("max")); const step = Number(await locator.getAttribute("step"));
    const settled = async (expected) => locator.evaluate(async (element, target) => { const deadline = performance.now() + 15000; while (Math.abs(Number(element.value) - target) > 0.00001 && performance.now() < deadline) await new Promise((resolve) => requestAnimationFrame(resolve)); if (Math.abs(Number(element.value) - target) > 0.00001) throw new Error("키보드 탐색 값이 실제 프레임에 적용되지 않았습니다"); }, expected);
    if (Math.abs(value - max) < 1e-8) { await locator.focus(); await locator.press("End"); await settled(value); }
    else { assertCheck(Number.isFinite(step) && step > 0, "키보드 시험에는 명시적 range step이 필요합니다"); await locator.focus(); await locator.press("Home"); await settled(min); for (let i = 0; i < Math.round((value - min) / step); i++) { await locator.press("ArrowRight"); await settled(min + (i + 1) * step); } }
    assertCheck(Math.abs(Number(await locator.inputValue()) - value) < 0.00001, "키보드 range가 요청한 값에 도달하지 않았습니다", { actual: await locator.inputValue(), expected: value });
  };
  const setSourceVolume = async (index, value) => rangeValue(sourceAudio.getByRole("slider").nth(index), value);
  const audioLabels = ["영상 시작 위치 (초)", "오디오 원본 시작 (초)", "오디오 원본 끝 (초)", "음량 (배)"];
  const readAudioInputs = async (index) => Object.fromEntries(await Promise.all(audioLabels.map(async (label) => [label, Number(await audioRows.nth(index).getByLabel(label, { exact: true }).inputValue())])));
  const assertAudioApplied = async (index, expected) => {
    const summary = `적용된 배치: ${expected["영상 시작 위치 (초)"].toFixed(2)}s · ${expected["오디오 원본 시작 (초)"].toFixed(2)}–${expected["오디오 원본 끝 (초)"].toFixed(2)}s · ${expected["음량 (배)"]}×`;
    try { await audioRows.nth(index).getByText(summary, { exact: true }).waitFor({ timeout: 10000 }); }
    catch (cause) { throw new Error(`오디오 ${index + 1}의 적용 결과가 요청과 다릅니다: ${JSON.stringify({ expected, inputs: await readAudioInputs(index), alerts: await panel.getByRole("alert").allTextContents(), row: await audioRows.nth(index).innerText() })}`, { cause }); }
    const alerts = await panel.getByRole("alert").allTextContents(); assertCheck(!alerts.length, "오디오 적용 중 제품 오류가 표시됐습니다", alerts);
    const actual = await readAudioInputs(index); assertCheck(isDeepStrictEqual(actual, expected), "오디오 적용 후 편집값이 유지되지 않았습니다", { index, expected, actual });
  };
  const applyAudio = async (index, values) => {
    const row = audioRows.nth(index); const expected = { ...await readAudioInputs(index), ...values };
    for (const [label, value] of Object.entries(values)) await row.getByLabel(label, { exact: true }).fill(String(value));
    await row.getByRole("button", { name: "배치·음량 적용", exact: true }).click();
    await assertAudioApplied(index, expected); report.audioEdits.push({ index, expected, passed: true });
  };
  const setAudioVolume = async (index, value) => applyAudio(index, { "음량 (배)": value });
  const readSaved = async (selectedScope = scope) => page.evaluate(async (requestedScope) => {
    const { generatedVideoProjectRepository } = await import("/src/domains/creator/generative/generated-video-project-storage.ts");
    const saved = await generatedVideoProjectRepository.load(requestedScope); if (!saved) return null;
    const hash = async (blob) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const value = saved.value;
    return { clips: await Promise.all(value.clips.map(async ({ id, name, caption, edit, source, blob }) => ({ id, name, caption, edit, source, bytes: blob.size, sha256: await hash(blob) }))),
      audioTracks: await Promise.all(value.audioTracks.map(async ({ id, name, durationSec, timelineStartSec, sourceStartSec, sourceEndSec, volume, sampleRate, channels, blob }) => ({ id, name, durationSec, timelineStartSec, sourceStartSec, sourceEndSec, volume, sampleRate, channelCount: channels.length, bytes: blob.size, sha256: await hash(blob) }))),
      captions: value.captions, outputSettings: value.outputSettings, includeAudio: value.includeAudio, includeSourceAudio: value.includeSourceAudio, sourceAudioVolumes: value.sourceAudioVolumes ?? {} };
  }, selectedScope);
  const download = async (control, name, watchAlert = false) => {
    report.currentOperation = { name: "제품 다운로드", filename: name, startedAt: new Date().toISOString(), timeoutMs: timeoutBudget.downloadMs };
    const pending = page.waitForEvent("download", { timeout: timeoutBudget.downloadMs }).then((value) => ({ value })).catch((error) => ({ error: error.message }));
    await control.click();
    const failed = watchAlert ? panel.getByRole("alert").first().waitFor({ timeout: timeoutBudget.downloadMs }).then(async () => ({ error: await panel.getByRole("alert").first().innerText() })).catch((error) => ({ error: error.message })) : null;
    const outcome = failed ? await Promise.race([pending, failed]) : await pending;
    assertCheck(!outcome.error && outcome.value, "제품 다운로드 실패", outcome.error);
    const file = path.join(directory, name); await outcome.value.saveAs(file); assertCheck(!await outcome.value.failure(), "다운로드가 끝나지 않았습니다"); return file;
  };
  const readLiveMix = async (name) => {
    await waitPreview();
    await page.waitForFunction(() => {
      const state = window.videoProductionMedia;
      return [...state.elements].reverse().some((element) => element instanceof HTMLAudioElement && !element.isConnected && element.currentSrc.startsWith("blob:") && !state.urls[element.currentSrc]?.revoked && element.readyState >= 1 && !element.error);
    }, undefined, { timeout: timeoutBudget.enabledMs });
    const bytes = await page.evaluate(async () => {
      const state = window.videoProductionMedia;
      const audio = [...state.elements].reverse().find((element) => element instanceof HTMLAudioElement && !element.isConnected && element.currentSrc.startsWith("blob:") && !state.urls[element.currentSrc]?.revoked && element.readyState >= 1 && !element.error);
      if (!audio) throw new Error("실제 미리보기 오디오 요소가 없습니다");
      const response = await fetch(audio.currentSrc); if (!response.ok) throw new Error("실제 혼합 WAV를 읽지 못했습니다");
      return Array.from(new Uint8Array(await response.arrayBuffer()));
    });
    const file = path.join(directory, name); await fs.writeFile(file, Buffer.from(bytes)); return readPcm(file);
  };
  // 실제 보관함 API로 만든 가져온 MP3를 제품의 선택 UI로 다시 읽는다. 편집 상태에는 주입하지 않는다.
  const addSavedMusic = async () => {
    const musicId = "00000000-0000-4000-8000-000000000019";
    const prepared = await page.evaluate(async ({ ownerId, bytes, sha256, id }) => {
      const { saveMusicTrack, readMusicTrack, listMusicTrackMetadata } = await import("/src/domains/creator/music/studio-music-library.ts");
      await saveMusicTrack({ ownerId, audio: new Blob([Uint8Array.from(bytes)], { type: "audio/mpeg" }), metadata: {
        id, createdAt: "2026-12-09T00:00:00.000Z", provider: "external", model: "external", format: "mp3_external", source: "imported",
        sourceFilename: "검증용_보관함_원본.mp3", sha256, termsUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
        brief: { title: "검증용 보관함 원본", scene: "검증용으로 직접 만든 2750Hz 파형", mood: "romance", purpose: "bgm", seconds: 15, bpm: 78, instruments: ["piano"], vocals: false, lyrics: "", lyricsLanguage: "ko", vocalStyle: "bright-heroine", songStructure: "anime-op", lyricTheme: "", loop: false, intensity: "balanced", arc: "steady", workId: "", episodeId: "", rightsConfirmed: true },
      } });
      const original = await readMusicTrack(ownerId, id);
      if (!original) throw new Error("실제 SQLite 음악 저장을 다시 읽지 못했습니다");
      const actual = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await original.audio.arrayBuffer()))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      return { sha256: actual, bytes: original.audio.size, otherOwnerTracks: (await listMusicTrackMetadata("video-browser-other-owner")).length };
    }, { ownerId: scope.ownerId, bytes: [...await fs.readFile(fixtures.mp3File)], sha256: fixtures.hashes.mp3, id: musicId });
    assertCheck(prepared.sha256 === fixtures.hashes.mp3 && prepared.otherOwnerTracks === 0, "보관함 원본 해시 또는 계정 분리가 다릅니다", prepared);
    await audioRows.nth(1).getByRole("button", { name: "오디오 제거", exact: true }).click();
    await library.getByLabel("추가할 영상 위치 (초)", { exact: true }).fill("0.25");
    await library.locator("summary").filter({ hasText: "저장한 생성 음악·음원 가져오기" }).click();
    const picker = library.getByRole("region", { name: "저장한 음악을 영상에", exact: true });
    await picker.getByRole("option", { name: /검증용 보관함 원본/u }).waitFor({ state: "attached" });
    await picker.getByLabel("저장한 음악 선택", { exact: true }).selectOption(musicId);
    await waitEnabled(picker.getByRole("button", { name: "선택한 음악 추가", exact: true }));
    await picker.getByRole("button", { name: "선택한 음악 추가", exact: true }).click(); await audioRows.nth(3).waitFor(); await waitPreview(); await save();
    const saved = await readSaved(); const track = saved?.audioTracks[3];
    assertCheck(track?.sha256 === fixtures.hashes.mp3 && track.name === "검증용 보관함 원본.mp3" && track.timelineStartSec === 0.25 && track.sourceStartSec === 0 && track.sourceEndSec === track.durationSec && track.durationSec > 0.45 && track.durationSec < 0.6, "보관함 추가가 선택한 실제 원본 전체를 유지하지 않았습니다", track);
    assertCheck(report.voiceRequests.length === 1, "저장 음악 선택이 유료 음성 요청을 실행했습니다");
    return { prepared, track };
  };

  await waitEnabled(panel.getByRole("button", { name: "영상 파일 가져오기", exact: true }));
  assertCheck(report.voiceRequests.length === 0, "사용자 클릭 전에 음성 공급자 호출이 발생했습니다");
  await panel.getByLabel("편집할 영상 파일", { exact: true }).setInputFiles({ name: "실제_원본_색상과_소리를_검증하는_긴_영상_파일_이름.webm", mimeType: "video/webm", buffer: await fs.readFile(fixtures.source) }); await segments.first().waitFor();
  await segments.first().getByLabel("끝 (초)", { exact: true }).fill("4"); await segments.first().getByRole("button", { name: "구간·속도 적용", exact: true }).click();
  await segments.first().getByLabel("분할 지점 (출력 초)", { exact: true }).fill("2"); await segments.first().getByRole("button", { name: "구간 나누기", exact: true }).click(); await segments.nth(1).waitFor();
  await segments.nth(1).getByRole("button", { name: "역재생", exact: true }).click();
  await segments.first().getByLabel("자막 (최대 100자)", { exact: true }).fill("첫 구간"); await segments.nth(1).getByLabel("자막 (최대 100자)", { exact: true }).fill("역재생 구간");
  await timeline.getByRole("button", { name: /시작 트림 손잡이$/u }).first().press("ArrowRight");
  assertCheck(Math.abs(Number(await segments.first().getByLabel("시작 (초)", { exact: true }).inputValue()) - 1 / 24) < 1e-6, "새 타임라인 키보드 트림이 원본 경계를 변경하지 않았습니다");
  await segments.first().getByLabel("시작 (초)", { exact: true }).fill("0"); await segments.first().getByRole("button", { name: "구간·속도 적용", exact: true }).click();
  const trimHandle = timeline.getByRole("button", { name: /시작 트림 손잡이$/u }).first(); await trimHandle.scrollIntoViewIfNeeded();
  const trimRect = await trimHandle.boundingBox(); assertCheck(trimRect, "실제 트림 손잡이 위치가 없습니다");
  await page.mouse.move(trimRect.x + trimRect.width / 2, trimRect.y + trimRect.height / 2); await page.mouse.down(); await page.mouse.move(trimRect.x + trimRect.width / 2 + 30, trimRect.y + trimRect.height / 2, { steps: 4 }); await page.keyboard.press("Escape"); await page.mouse.up();
  assertCheck(Number(await segments.first().getByLabel("시작 (초)", { exact: true }).inputValue()) === 0, "취소한 포인터 트림이 편집을 변경했습니다");
  const reorder = timeline.getByRole("button", { name: /순서 이동 손잡이$/u }).first(); await reorder.scrollIntoViewIfNeeded();
  const grab = await reorder.boundingBox(); assertCheck(grab, "실제 재배치 손잡이 위치가 없습니다");
  await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2); await page.mouse.down();
  let target = await timeline.locator("[data-timeline-row]").nth(1).boundingBox(); assertCheck(target, "이동할 다음 구간 위치가 없습니다");
  const viewportHeight = width === 375 ? 812 : 900;
  if (target.y + target.height / 2 > viewportHeight - 20) { await page.mouse.wheel(0, target.y + target.height / 2 - viewportHeight + 80); await page.waitForTimeout(100); target = await timeline.locator("[data-timeline-row]").nth(1).boundingBox(); }
  assertCheck(target && target.y + target.height / 2 < viewportHeight, "재배치 목적지가 뷰포트 밖입니다");
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 6 }); await page.mouse.up();
  assertCheck(await segments.first().getByLabel("자막 (최대 100자)", { exact: true }).inputValue() === "역재생 구간", "실제 포인터 재배치가 적용되지 않았습니다");
  await timeline.getByRole("button", { name: /순서 이동 손잡이$/u }).nth(1).press("ArrowUp");
  assertCheck(await segments.first().getByLabel("자막 (최대 100자)", { exact: true }).inputValue() === "첫 구간", "키보드 재배치 복원이 적용되지 않았습니다");
  await timeline.getByRole("combobox").selectOption("crossfade"); await rangeValue(timeline.getByRole("slider"), 1);
  await sourceAudio.getByRole("button", { name: "원본 소리 포함: 끔", exact: true }).click();
  for (const [index, value] of EXPECTED_SOURCE_VOLUME.entries()) await setSourceVolume(index, value);
  await waitPreview();
  const blobIdentity = await segments.locator("video").evaluateAll((videos) => videos.map((video) => window.videoProductionMedia.urls[video.currentSrc || video.src]?.blobId));
  assertCheck(blobIdentity.length === 2 && blobIdentity[0] && blobIdentity[0] === blobIdentity[1], "UI 분할이 동일한 원본 Blob을 유지하지 않았습니다", blobIdentity);
  stage("실제 키보드/포인터 트림·취소·재배치와 동일 Blob 역방향 교차 전환", { blobIdentity });
  await panel.getByLabel("대사·효과음 파일", { exact: true }).setInputFiles([fixtures.waveFile, fixtures.mp3File]); await audioRows.nth(1).waitFor();
  report.importedAudioInputs = [await readAudioInputs(0), await readAudioInputs(1)];
  await applyAudio(0, { "영상 시작 위치 (초)": 0.2, "오디오 원본 시작 (초)": 0.2, "오디오 원본 끝 (초)": 0.6, "음량 (배)": 0.5 });
  // MP3의 디코딩 끝값은 브라우저 재표본화 뒤 원래 0.5초와 한 표본 미만 차이가 날 수 있다. 원본 전체 구간을 보존한다.
  await applyAudio(1, { "영상 시작 위치 (초)": 1.8, "음량 (배)": 0.25 });
  await panel.getByRole("button", { name: "첨부 오디오 포함: 끔", exact: true }).click();
  const library = page.getByTestId("generated-video-audio-library");
  await library.getByLabel("추가할 영상 위치 (초)", { exact: true }).fill("2.5"); await library.getByLabel("원본 시작 (초)", { exact: true }).fill("1"); await library.getByLabel("추가 길이 (초)", { exact: true }).fill("0.5");
  await library.getByRole("button", { name: "효과음 추가", exact: true }).click(); await audioRows.nth(2).waitFor();
  await assertAudioApplied(2, { "영상 시작 위치 (초)": 2.5, "오디오 원본 시작 (초)": 1, "오디오 원본 끝 (초)": 1.5, "음량 (배)": 1 });
  assertCheck(report.voiceRequests.length === 0, "효과음 추가가 유료 음성 요청을 실행했습니다");
  // 중첩 label의 text에는 option 본문도 들어가므로 combobox의 접근 가능한 이름으로 찾는다.
  await library.getByLabel("추가할 영상 위치 (초)", { exact: true }).fill("1"); await library.getByRole("combobox", { name: /^음성 선택(?:\s|$)/u }).selectOption("Kore");
  await library.getByLabel("읽을 대사 (최대 1,500자)", { exact: true }).fill("실제 공급자 대신 검증용 파형입니다.");
  await library.getByRole("button", { name: "음성 생성 후 추가", exact: true }).click(); await audioRows.nth(3).waitFor();
  assertCheck(report.voiceRequests.length === 1, "명시적 음성 클릭에 HTTP 요청이 정확히 한 번 발생하지 않았습니다");
  await panel.getByRole("button", { name: "전체 자막 추가", exact: true }).click();
  await panel.getByLabel("자막 시작 (초)", { exact: true }).fill("0.75"); await panel.getByLabel("자막 끝 (초)", { exact: true }).fill("2.25");
  await panel.getByLabel("전체 자막 내용", { exact: true }).fill("겹침을 반영한 전체 시각 자막"); await panel.getByRole("button", { name: "전체 자막 적용", exact: true }).click();
  await waitPreview(); await save();
  const baseline = await readSaved(); assertCheck(baseline?.clips.length === 2 && baseline.audioTracks.length === 4 && baseline.clips.every((clip) => clip.sha256 === fixtures.hashes.source), "실제 저장본에 원본 영상·오디오가 없습니다", baseline);
  assertCheck(isDeepStrictEqual(baseline.audioTracks.map((track) => track.sha256), [fixtures.hashes.attached, fixtures.hashes.mp3, fixtures.hashes.cc0, fixtures.hashes.voice]), "저장된 오디오 원본 해시가 다릅니다");
  assertCheck(isDeepStrictEqual(baseline.audioTracks.map((track) => track.timelineStartSec), [0.2, 1.8, 2.5, 1]) && isDeepStrictEqual(baseline.audioTracks.map((track) => track.volume), EXPECTED_AUDIO_VOLUME), "기기 저장본에 실제 적용한 배치·음량이 유지되지 않았습니다", baseline.audioTracks);
  stage("WAV·MP3·배포 CC0·HTTP 음성 fixture의 실제 해독과 기기 저장", { originalHashes: fixtures.hashes });

  if (phase === "screen") {
    report.savedMusic = { ...await addSavedMusic(), passed: true };
    const outputControls = page.getByTestId("generated-video-output-controls");
    const outputSelections = [];
    for (const ratio of ["16:9", "9:16", "1:1"]) for (const resolution of ["720p", "1080p"]) {
      await outputControls.getByLabel("출력 화면 비율", { exact: true }).selectOption(ratio);
      await outputControls.getByLabel("출력 해상도", { exact: true }).selectOption(resolution); await waitPreview();
      const short = resolution === "720p" ? 720 : 1080; const expected = { width: ratio === "16:9" ? short * 16 / 9 : short, height: ratio === "9:16" ? short * 16 / 9 : short };
      const actual = await preview.locator("canvas").evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
      assertCheck(isDeepStrictEqual(actual, expected), "출력 선택이 실제 미리보기 크기에 적용되지 않았습니다", { ratio, resolution, actual, expected }); outputSelections.push({ ratio, resolution, actual, passed: true });
    }
    await outputControls.getByLabel("출력 화면 비율", { exact: true }).selectOption(theme === "contrast" ? "1:1" : width === 375 ? "9:16" : "16:9");
    await outputControls.getByLabel("출력 해상도", { exact: true }).selectOption(theme === "dark" ? "1080p" : "720p"); await waitPreview();
    report.outputSelections = outputSelections;
    const provider = page.getByTestId("generated-video-provider-panel");
    const engines = provider.getByRole("combobox", { name: "영상 엔진", exact: true });
    await engines.selectOption("kling"); assertCheck(await provider.getByRole("combobox", { name: "화면 비율", exact: true }).isDisabled(), "Kling은 원본 비율을 사용해야 합니다");
    await engines.selectOption("seedance"); assertCheck(!await provider.getByRole("combobox", { name: "화면 비율", exact: true }).isDisabled(), "Seedance 화면 비율 입력이 열리지 않았습니다");
    await engines.selectOption("veo"); assertCheck(await provider.getByRole("button", { name: "선택한 엔진으로 생성", exact: true }).isDisabled(), "키·원본·비용 확인 전에 유료 생성이 열렸습니다");
    const surface = page.getByTestId("generated-video-production-surface");
    await page.evaluate(async () => { await document.fonts.ready; await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
    const layout = await surface.evaluate((node) => {
      const visible = (element) => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); if (!rect.width || !rect.height || style.display === "none" || style.visibility === "hidden") return false; const closed = element.closest("details:not([open])"); return !closed || element.closest("summary")?.parentElement === closed; };
      const controls = [...new Set([...node.querySelectorAll("button,input,textarea,select,a[href]")].filter(visible).map((element) => element.matches('input[type="checkbox"]') ? element.closest("label") ?? element : element))]; const frame = node.getBoundingClientRect();
      const touchFailures = controls.flatMap((element) => { const rect = element.getBoundingClientRect(); return rect.width < 44 || rect.height < 44 ? [{ text: element.textContent || element.getAttribute("aria-label") || element.tagName, width: rect.width, height: rect.height }] : []; });
      // 숫자/문자 입력의 내부 스크롤은 긴 정밀값을 편집하는 기본 동작이다. 요소 경계와 일반 레이블의 잘림은 계속 검사한다.
      const nativeScrollableFields = controls.filter((element) => element.matches("input,textarea") && element.scrollWidth > element.clientWidth + 1).map((element) => ({ id: element.id, type: element.getAttribute("type"), scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
      const clipping = controls.filter((element) => { const rect = element.getBoundingClientRect(); return rect.left < frame.left - 0.5 || rect.right > frame.right + 0.5 || !element.matches("input,textarea") && element.scrollWidth > element.clientWidth + 1; }).map((element) => ({ tag: element.tagName, id: element.id, text: element.textContent }));
      const overlaps = []; for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) { const x = controls[a].getBoundingClientRect(); const y = controls[b].getBoundingClientRect(); if (!controls[a].contains(controls[b]) && !controls[b].contains(controls[a]) && Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]); }
      return { width: innerWidth, theme: document.documentElement.dataset.designTheme, controls: controls.length, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipping, overlaps, nativeScrollableFields,
        brokenImages: [...node.querySelectorAll("img")].filter((image) => !image.naturalWidth).map((image) => image.src), brokenVideos: [...node.querySelectorAll("video")].filter((video) => !video.videoWidth || video.error).map((video) => ({ src: video.currentSrc, error: video.error?.code })),
        wordBreakFailures: [...node.querySelectorAll("p,label,h2,h3,h4,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName) };
    });
    const axe = await new AxeBuilder({ page }).include('[data-testid="generated-video-production-surface"]').withRules(["color-contrast", "label", "button-name"]).analyze();
    const unresolved = axe.incomplete.flatMap((entry) => entry.nodes.map((node) => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
    const pixelChecks = await measureStoryPixelContrast(page, unresolved.filter((entry) => entry.rule === "color-contrast").flatMap((entry) => entry.target).filter((value) => typeof value === "string"));
    const screenshots = [];
    for (const [name, anchor] of [["editor", project], ["timeline", timeline], ["library", library], ["provider", provider]]) { await anchor.scrollIntoViewIfNeeded(); const file = path.join(directory, `${name}.png`); await page.screenshot({ path: file }); screenshots.push(file); }
    const passed = layout.width === width && layout.theme === theme && !layout.overflow && !layout.touchFailures.length && !layout.clipping.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.brokenVideos.length && !layout.wordBreakFailures.length && !axe.violations.length && !unresolved.some((entry) => entry.rule !== "color-contrast") && pixelChecks.every((entry) => entry.passed);
    report.layouts.push({ ...layout, axeViolations: axe.violations, unresolved, pixelChecks, screenshots, passed }); assertCheck(passed, "실제 편집기의 화면 기준을 충족하지 못했습니다");
  } else {
    for (let index = 0; index < 2; index++) assertCheck(await hashFile(await download(segments.nth(index).getByRole("link", { name: "원본 다운로드", exact: true }), `original-${index}.webm`)) === fixtures.hashes.source, "편집이 원본 영상을 변경했습니다");
    const liveFrames = [];
    for (const at of [0.25, 1.25, 1.5, 2.5]) {
      await rangeValue(preview.getByTestId("generated-video-preview-scrubber"), at); await waitPreview();
      const frame = await preview.locator("canvas").evaluate((canvas) => ({ rgb: [...canvas.getContext("2d").getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data].slice(0, 3) }));
      assertCheck(colorMatches(frame.rgb, expectedRgb(at)), "실제 미리보기 합성 색이 원본 구간/전환과 다릅니다", { timeSec: at, ...frame, expected: expectedRgb(at) }); liveFrames.push({ timeSec: at, ...frame });
    }
    const liveMix = await readLiveMix("live-all-audio.wav"); assertCheck(Math.abs(liveMix.durationSec - 3) < 1 / 48000, "실시간 오디오 길이가 겹침을 반영하지 않았습니다");
    const sourceBands = signalStats(liveMix, 0.05, 0.15, [440, 660]); const crossfadeBands = signalStats(liveMix, 1.5, 1.6, [880, 990, 220, 330]);
    assertCheck(sourceBands[0].tones[0].amplitude > 0.11 && sourceBands[1].tones[1].amplitude > 0.11, "원본 시작 소리가 없거나 음량이 다릅니다", sourceBands);
    assertCheck(crossfadeBands[0].tones[0].amplitude > 0.045 && crossfadeBands[0].tones[2].amplitude > 0.04 && crossfadeBands[1].tones[1].amplitude > 0.045 && crossfadeBands[1].tones[3].amplitude > 0.04, "역방향 두 원본의 실제 PCM 교차 전환이 없습니다", crossfadeBands);
    report.liveAudio = { durationSec: liveMix.durationSec, sourceBands, crossfadeBands };
    await preview.getByRole("button", { name: "처음으로", exact: true }).click(); await waitPreview(); await preview.getByRole("button", { name: "재생", exact: true }).click();
    await page.waitForTimeout(350); await preview.getByRole("button", { name: "일시정지", exact: true }).click(); await waitPreview();
    report.liveSync = await preview.evaluate((node) => {
      const at = Number(node.querySelector("output").textContent.split("/")[0].trim()); const audio = [...window.videoProductionMedia.elements].reverse().find((element) => element instanceof HTMLAudioElement && !element.isConnected && element.currentSrc && !window.videoProductionMedia.urls[element.currentSrc]?.revoked);
      return { canvasTimeSec: at, audioTimeSec: audio?.currentTime, audioPaused: audio?.paused, error: audio?.error?.code ?? null, passed: at > 0.1 && audio?.paused && !audio.error && Math.abs(audio.currentTime - at) < 0.06 };
    }); assertCheck(report.liveSync.passed, "재생·일시정지의 실제 오디오와 캔버스 시각이 맞지 않습니다", report.liveSync);
    const webm = await download(panel.getByRole("button", { name: "편집 영상 WebM 내보내기", exact: true }), "crossfade-with-audio.webm", true);
    report.export = inspectCompositionExport(webm, liveFrames, { width: 1280, height: 720 }); assertCheck(report.export.passed, "실제 출력 프레임과 미리보기가 다릅니다", report.export);
    const outputPcm = readPcm(webm); const exportedBands = signalStats(outputPcm, 1.5, 1.6, [880, 990, 220, 330]);
    assertCheck(Math.abs(outputPcm.durationSec - 3) < 1 / 48000 && exportedBands[0].tones[0].amplitude > 0.04 && exportedBands[0].tones[2].amplitude > 0.035, "출력 오디오가 실제 합성 신호를 보존하지 않았습니다", exportedBands);
    const outputVideo = panel.getByLabel("다운로드한 편집 영상 재생", { exact: true }); await outputVideo.evaluate(async (video) => { await video.play(); }); await page.waitForTimeout(300);
    report.browserPlayback = await outputVideo.evaluate((video) => { const stream = video.captureStream?.(); const result = { currentTime: video.currentTime, error: video.error?.code ?? null, audioTracks: stream?.getAudioTracks().length ?? 0 }; video.pause(); stream?.getTracks().forEach((track) => track.stop()); return { ...result, passed: result.currentTime > 0.1 && !result.error && result.audioTracks === 1 }; });
    assertCheck(report.browserPlayback.passed, "Chromium이 실제 출력 오디오 트랙을 재생하지 못했습니다", report.browserPlayback);
    stage("동일 원본 역방향 교차 전환의 Canvas·WebM 색/시간·PCM·Chromium 재생 일치", { liveFrames });

    await panel.getByRole("button", { name: "첨부 오디오 포함: 켬", exact: true }).click();
    await segments.nth(1).getByLabel("속도 (배)", { exact: true }).fill("0.5"); await segments.nth(1).getByRole("button", { name: "구간·속도 적용", exact: true }).click();
    const slow = await readLiveMix("source-slow-reverse.wav"); const slowBands = signalStats(slow, 2.2, 2.4, [110, 165]);
    assertCheck(Math.abs(slow.durationSec - 5) < 1 / 48000 && slowBands[0].tones[0].amplitude > 0.08 && slowBands[1].tones[1].amplitude > 0.08, "0.5배 역방향 원본 소리 시간/음높이가 다릅니다", slowBands);
    await segments.nth(1).getByLabel("시작 (초)", { exact: true }).fill("2.5"); await segments.nth(1).getByLabel("끝 (초)", { exact: true }).fill("3.5"); await segments.nth(1).getByRole("button", { name: "구간·속도 적용", exact: true }).click();
    const trimmed = await readLiveMix("source-trimmed-reverse.wav"); const trimmedBands = signalStats(trimmed, 2.2, 2.4, [660, 880]);
    assertCheck(Math.abs(trimmed.durationSec - 3) < 1 / 48000 && trimmedBands[0].tones[0].amplitude > 0.08 && trimmedBands[1].tones[1].amplitude > 0.08, "원본 트림/역방향 PCM이 다른 구간을 읽었습니다", trimmedBands);
    await segments.nth(1).getByRole("button", { name: "역재생", exact: true }).click(); const forward = await readLiveMix("source-trimmed-forward.wav");
    const forwardBands = signalStats(forward, 2.2, 2.4, [110, 165]); assertCheck(forwardBands[0].tones[0].amplitude > 0.08 && forwardBands[1].tones[1].amplitude > 0.08, "정방향 전환을 실제 PCM이 따르지 않았습니다", forwardBands);
    await segments.nth(1).getByRole("button", { name: "역재생", exact: true }).click(); await segments.nth(1).getByLabel("시작 (초)", { exact: true }).fill("2"); await segments.nth(1).getByLabel("끝 (초)", { exact: true }).fill("4"); await segments.nth(1).getByLabel("속도 (배)", { exact: true }).fill("1"); await segments.nth(1).getByRole("button", { name: "구간·속도 적용", exact: true }).click();
    await setSourceVolume(0, 0); await setSourceVolume(1, 0); const muted = await readLiveMix("source-muted.wav");
    assertCheck(signalStats(muted, 0, 3).every((value) => value.maximum < 1 / 32768), "명시적 원본 음량0이 무음이 아닙니다");
    stage("원본 오디오의 실제 트림·배속·역방향·음소거", { slowBands, trimmedBands, forwardBands });

    await panel.getByRole("button", { name: "첨부 오디오 포함: 끔", exact: true }).click();
    for (let index = 0; index < 4; index++) await setAudioVolume(index, index === 0 ? 0.5 : 0);
    const attached = await readLiveMix("attached-only.wav"); const attachedTone = signalStats(attached, 0.3, 0.5, [3330]);
    assertCheck(attachedTone.every((value) => value.tones[0].amplitude > 0.07 && value.tones[0].amplitude < 0.11) && signalStats(attached, 0.05, 0.15).every((value) => value.maximum < 1 / 32768) && signalStats(attached, 0.7, 0.8).every((value) => value.maximum < 1 / 32768), "추가 오디오의 시작/in/out/volume이 다릅니다", attachedTone);
    await setAudioVolume(0, 0); await setAudioVolume(2, 1); const rain = await readLiveMix("cc0-only.wav"); const rainComparison = compareRain(rain, readPcm(fixtures.cc0File, { start: 1, duration: 0.5 }));
    assertCheck(rainComparison.every((value) => value?.passed), "실제 CC0 OGG 표본이 선택 구간에 배치되지 않았습니다", rainComparison);
    await setAudioVolume(2, 0); await setAudioVolume(3, 1); const voice = await readLiveMix("http-voice-only.wav"); const voiceTone = signalStats(voice, 1.1, 1.3, [5230]);
    assertCheck(voiceTone.every((value) => value.tones[0].amplitude > 0.13 && value.tones[0].amplitude < 0.18) && signalStats(voice, 0.8, 0.9).every((value) => value.maximum < 1 / 32768) && signalStats(voice, 1.5, 1.6).every((value) => value.maximum < 1 / 32768), "HTTP 음성 응답이 실제 PCM으로 해독/배치되지 않았습니다", voiceTone);
    stage("추가 오디오 trim/volume·배포 CC0 OGG·HTTP 음성 응답의 실제 PCM", { attachedTone, rainComparison, voiceTone });
    for (const [index, value] of EXPECTED_AUDIO_VOLUME.entries()) await setAudioVolume(index, value);
    for (const [index, value] of EXPECTED_SOURCE_VOLUME.entries()) await setSourceVolume(index, value);
    await waitPreview(); await save(); assertCheck(isDeepStrictEqual(await readSaved(), baseline), "UI로 원래 편집을 복구한 결과가 다릅니다");
    await page.getByTestId("fixture-mount-toggle").click(); await panel.waitFor({ state: "detached" }); await page.getByTestId("fixture-mount-toggle").click(); await segments.nth(1).waitFor(); await audioRows.nth(3).waitFor(); await waitPreview();
    assertCheck(isDeepStrictEqual(await readSaved(), baseline), "unmount 후 저장 원본/편집 복원이 다릅니다");
    await page.reload({ waitUntil: "domcontentloaded" }); await segments.nth(1).waitFor(); await audioRows.nth(3).waitFor(); await waitPreview();
    assertCheck(isDeepStrictEqual(await readSaved(), baseline), "새로고침 후 저장 원본/편집 복원이 다릅니다");
    for (const other of ["owner", "project"]) {
      await page.getByTestId(`fixture-scope-${other}`).click(); await panel.getByText("생성 서버에 연결하지 않아도 기기의 영상 파일을 가져와 편집할 수 있어요.", { exact: true }).waitFor();
      const otherScope = { ownerId: other === "owner" ? "video-browser-other-owner" : scope.ownerId, projectId: other === "project" ? "video-browser-other-project" : scope.projectId };
      assertCheck(await segments.count() === 0 && await audioRows.count() === 0 && await readSaved(otherScope) === null, "다른 계정/프로젝트에 원본이 노출됐습니다", otherScope);
      await page.getByTestId("fixture-scope-original").click(); await segments.nth(1).waitFor(); await audioRows.nth(3).waitFor(); await waitPreview();
      assertCheck(isDeepStrictEqual(await readSaved(), baseline), "범위 전환이 원래 저장본을 변경했습니다");
    }
    assertCheck(report.voiceRequests.length === 1, "복원/범위 전환이 자동 음성 재요청을 실행했습니다"); report.persistence = baseline;
    stage("SQLite/OPFS 저장·unmount·reload·owner/project 분리·원본 SHA/편집 동일·음성 재요청 없음");
    const savedMusic = await addSavedMusic();
    for (let index = 0; index < 4; index++) await setAudioVolume(index, index === 3 ? 1 : 0);
    for (let index = 0; index < 2; index++) await setSourceVolume(index, 0);
    const musicMix = await readLiveMix("saved-music-only.wav"); const musicTone = signalStats(musicMix, 0.35, 0.6, [2750]);
    assertCheck(musicTone.every((value) => value.tones[0].amplitude > 0.09 && value.tones[0].amplitude < 0.14) && signalStats(musicMix, 0.05, 0.15).every((value) => value.maximum < 1 / 32768) && signalStats(musicMix, 1.0, 1.2).every((value) => value.maximum < 1 / 32768), "보관함 음악의 실제 해독·영상 배치가 다릅니다", musicTone);
    report.savedMusic = { ...savedMusic, musicTone, passed: true };
    stage("실제 음악 보관함 SQLite 원본 선택·계정 분리·전체 MP3 해시·PCM 배치", report.savedMusic);
  }
} catch (error) {
  report.errors.push(error.stack ?? String(error));
  if (page && !page.isClosed()) try { await fs.writeFile(path.join(directory, "failure-body.txt"), await page.locator("body").innerText({ timeout: 3000 })); await page.screenshot({ path: path.join(directory, "failure.png"), timeout: 3000 }); } catch (captureError) { report.captureError = captureError.message; }
} finally {
  await Promise.all(networkChecks); closing = true;
  if (browser) await browser.close(); if (server) await server.close();
  try { report.sourceSha256After = await hashes(); report.sourcesUnchanged = isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After); }
  catch (error) { report.errors.push(error.message); report.sourcesUnchanged = false; }
  const noErrors = !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.apiRequests.length && !report.externalRequests.length;
  const cc0Verified = report.cc0Responses.length === 1 && report.cc0Responses[0].status === 200 && report.cc0Responses[0].sha256 === CC0_SHA256;
  report.passed = noErrors && report.sourcesUnchanged && cc0Verified && report.voiceRequests.length === 1 && report.savedMusic?.passed && (phase === "screen" ? report.layouts.length === 1 && report.layouts[0].passed : report.stages.length === 7 && report.export?.passed && report.liveSync?.passed && report.browserPlayback?.passed);
  await fs.writeFile(path.join(directory, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, phase, screen, directory, stages: report.stages.length, errors: report.errors, consoleErrors: report.consoleErrors }));
  if (!report.passed) process.exitCode = 1;
}
