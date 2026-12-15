/** 실제 입력·제품 UI·SQLite/OPFS·영상 해독을 검증한다. fal HTTP만 고정 응답이며 유료 추론을 호출하지 않는다. */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { Image, encodePng } from "image-js";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";
import { assertCheck, createVideoProductionFixtures, hashBytes, hashFile, readPcm, signalStats, installMediaObservation } from "./generated-video-production-browser-fixtures.mjs";
import { neuralLipSyncFixtureModule, measureNeuralLayout } from "./neural-lip-sync-browser-fixture.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const flags = new Map(process.argv.slice(2).map((entry) => { const at = entry.indexOf("="); return [entry.slice(0, at < 0 ? undefined : at), at < 0 ? "1" : entry.slice(at + 1)]; }));
const phase = flags.get("--phase") ?? "media"; const screen = flags.get("--screen"); const match = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
assertCheck(["media", "screen"].includes(phase) && (phase === "screen" ? Boolean(match) : !screen), "media 또는 한 가지 화면 조건을 지정하세요.");
const directory = path.resolve(process.env.NEURAL_LIP_SYNC_ARTIFACTS ?? path.join(root, "../neural-lip-sync-evidence"), phase === "screen" ? screen : "media");
const fixturePath = "/__neural-lip-sync-browser"; const virtualId = "\0neural-lip-sync-browser";
const width = Number(match?.[1] ?? 1440); const theme = match?.[2] ?? "light";
const raster = new Image(160, 96, { colorModel: "RGBA" });
for (let y = 0; y < 96; y++) for (let x = 0; x < 160; x++) raster.setPixel(x, y, [36,85,142,255]);
const imageBytes = Buffer.from(encodePng(raster));
const model = "fal-ai/kling-video/ai-avatar/v2/standard"; const queueBase = "https://queue.fal.run/fal-ai/kling-video";
const sourcePaths = [
  ...["NeuralLipSyncPanel.tsx", "StudioAudioLipSyncPanel.tsx", "neural-lip-sync-input.ts", "neural-lip-sync-manager.ts", "neural-lip-sync-provider.ts", "neural-lip-sync-repository.ts", "neural-lip-sync-receipts.ts", "lip-sync-audio.ts", "use-lip-sync-editor.ts"].map((name) => "apps/web/src/domains/creator/animation/" + name),
  ...["GeneratedClipEditor.tsx", "generated-video-project.ts", "generated-video-project-storage.ts", "generated-video-media.ts", "generated-video-source-audio.ts", "generated-video-audio.ts", "use-generated-video-work-authority.ts"].map((name) => "apps/web/src/domains/creator/generative/" + name),
  "apps/web/src/domains/creator/media-provenance/studio-media-provenance.ts", "apps/web/src/domains/creator/planning/story-beats/StoryLipSyncControls.tsx", "apps/web/src/domains/creator/storage/opfs-asset-store.ts", "apps/web/src/domains/creator/workspace/local-database-runtime.ts",
  "apps/web/src/app/styles/globals.css", "apps/web/src/app/styles/design-themes.css", "apps/web/src/app/styles/unified-theme-contract.css",
  "scripts/neural-lip-sync-browser.mjs", "scripts/neural-lip-sync-browser-fixture.mjs", "scripts/generated-video-production-browser-fixtures.mjs", "scripts/story-image-export-contrast.mjs",
  "config/http-response-headers.json",
];
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (name) => [name, await hashFile(path.join(root, name))])));
const report = { phase, screen: screen ?? null, scope: "실제 콘티→오디오 입력→AI 립싱크 UI→SQLite/OPFS 원본→프로젝트 영상 편집. fal 제출·상태·산출물 HTTP만 고정 시험 응답이며 실제 AI 생성 품질·운영 키는 검증하지 않는다.", paidProviderCalls: 0, stages: [], layouts: [], requests: [], pageErrors: [], consoleErrors: [], httpFailures: [], failedRequests: [], expectedLocalMediaCleanup: [], externalRequests: [], errors: [] };
const stage = (name, value = {}) => { report.stages.push({ name, passed: true, ...value }); console.log("AI 립싱크 " + name + " PASS"); };
let server; let browser; let page; let temporary; let origin; let fixtures; let providerState = "IN_QUEUE"; let cancelRequested = false; let postCount = 0;
const rawFailed = [];
await fs.mkdir(directory, { recursive: true });
assertCheck(!await fs.access(path.join(directory, "report.json")).then(() => true).catch(() => false), "기존 보고서를 덮지 않습니다. 새 증거 폴더를 지정하세요.");
try {
  report.sourceSha256Before = await hashes(); report.head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const policy = JSON.parse(await fs.readFile(path.join(root, "config/http-response-headers.json"), "utf8"));
  const csp = policy.headers.find((entry) => entry.source === "/(.*)")?.headers.find((entry) => entry.key === "Content-Security-Policy")?.value;
  const connectPolicy = csp?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith("connect-src "));
  assertCheck(connectPolicy, "제품의 실제 연결 CSP가 없습니다.");
  report.csp = { applied: connectPolicy, scope: "배포 정본의 connect-src를 그대로 적용한다. Vite fixture의 다른 CSP 지시문은 검증하지 않는다." };
  fixtures = await createVideoProductionFixtures(root, path.join(directory, "fixtures"));
  await fs.writeFile(path.join(directory, "fixtures", "original.png"), imageBytes);
  const audioFile = path.join(directory, "fixtures", "source-audio.wav"); const audioHash = await hashFile(audioFile); const videoBytes = await fs.readFile(fixtures.source);
  report.fixtureHashes = { image: hashBytes(imageBytes), audio: audioHash, video: hashBytes(videoBytes) };
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), "toonstudio-neural-browser-"));
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(temporary, "vite-cache"), logLevel: "warn", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null, fs: { allow: [root, dependencies, temporary] } }, plugins: [{
    name: "neural-lip-sync-fixture", config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return neuralLipSyncFixtureModule("data:image/png;base64," + imageBytes.toString("base64")); },
    configureServer(vite) { vite.middlewares.use(fixturePath, async (_request, response, next) => { try { const html = await vite.transformIndexHtml(fixturePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>실제 AI 립싱크 연결 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__neural-lip-sync-browser"></script></body></html>'); response.setHeader("content-type", "text/html"); response.setHeader("Content-Security-Policy", connectPolicy); response.end(html); } catch (error) { next(error); } }); },
  }] });
  await server.listen(); const address = server.httpServer?.address(); assertCheck(address && typeof address !== "string", "시험 서버 주소가 없습니다."); origin = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, ignoreDefaultArgs: ["--disable-dev-shm-usage"], args: ["--no-sandbox", "--disable-gpu", "--enable-automation"] });
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul", reducedMotion: "reduce", acceptDownloads: true });
  await context.addInitScript(installMediaObservation, origin);
  const cors = { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, PUT, OPTIONS", "access-control-allow-headers": "authorization,content-type" };
  await context.route("**/*", async (route) => {
    const request = route.request(); const url = new URL(request.url()); let body;
    if (url.origin === origin && !url.pathname.startsWith("/api/")) { await route.continue(); return; }
    if (url.origin === origin && url.pathname === "/api/auth/session") body = { authenticated: true, user: { id: "neural-browser-owner", name: "립싱크 검증 계정", email: null, image: null, role: "user" } };
    else if (url.origin === origin && ["/api/me", "/api/me/merge"].includes(url.pathname)) body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
    else if (url.origin === "https://queue.fal.run") {
      if (request.method() === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
      assertCheck(request.headers().authorization === "Key explicit-browser-fixture-key-not-real", "큐 요청에 시험 키가 없습니다.");
      if (url.pathname === "/" + model && request.method() === "POST") {
        const input = request.postDataJSON(); const image = Buffer.from(input.image_url?.split(",")[1] ?? "", "base64"); const audio = Buffer.from(input.audio_url?.split(",")[1] ?? "", "base64");
        assertCheck(input.image_url?.startsWith("data:image/png;base64,") && input.audio_url?.startsWith("data:audio/wav;base64,") && input.enable_safety_checker === true && hashBytes(image) === report.fixtureHashes.image, "공식 image/audio 입력 계약이 다릅니다.");
        assertCheck(audio.subarray(0,4).toString() === "RIFF" && audio.readUInt32LE(24) === 48000 && audio.readUInt16LE(22) === 2 && audio.length === 44 + 192000 * 4, "실제 제출 WAV 길이·채널이 다릅니다.");
        postCount++; const id = "neural-browser-request-" + postCount;
        report.requests.push({ method: "POST", model, id, prompt: input.prompt, imageSha256: hashBytes(image), submittedAudioSha256: hashBytes(audio), bytes: audio.length, safetyChecker: input.enable_safety_checker });
        await fs.writeFile(path.join(directory, "submitted-audio-" + postCount + ".wav"), audio);
        body = { request_id: id, status_url: queueBase + "/requests/" + id + "/status", response_url: queueBase + "/requests/" + id, cancel_url: queueBase + "/requests/" + id + "/cancel" };
      } else {
        const match = url.pathname.match(/^\/fal-ai\/kling-video\/requests\/(neural-browser-request-[12])(?:\/(status|cancel))?$/u); assertCheck(match, "예상하지 않은 큐 경로입니다.", url.pathname);
        report.requests.push({ method: request.method(), id: match[1], action: match[2] ?? "result" });
        if (match[2] === "status" && request.method() === "GET") body = { request_id: match[1], status: providerState, ...(cancelRequested && providerState === "COMPLETED" ? { error_type: "client_cancelled" } : {}) };
        else if (match[2] === "cancel" && request.method() === "PUT") { cancelRequested = true; body = { status: "CANCELLATION_REQUESTED" }; }
        else if (!match[2] && request.method() === "GET") body = { video: { url: "https://v3.fal.media/files/neural-browser-result.webm", content_type: "video/webm", file_size: videoBytes.length }, duration: 4 };
        else throw new Error("예상하지 않은 큐 메서드입니다.");
      }
    } else if (url.href === "https://v3.fal.media/files/neural-browser-result.webm") {
      assertCheck(!request.headers().authorization && !request.headers().cookie, "산출물 다운로드에 인증 정보가 포함됐습니다.");
      report.requests.push({ method: "GET", action: "artifact", bytes: videoBytes.length }); await route.fulfill({ headers: cors, contentType: "video/webm", body: videoBytes }); return;
    } else { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; }
    await route.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify(body) });
  });
  page = await context.newPage(); page.setDefaultTimeout(30_000);
  page.on("pageerror", (error) => report.pageErrors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("response", (response) => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on("requestfailed", (request) => rawFailed.push({ url: request.url(), error: request.failure()?.errorText }));
  const wait = async (name, condition, timeout = 60000) => { const deadline = Date.now() + timeout; while (Date.now() < deadline) { if (await condition()) return; await new Promise((resolve) => setTimeout(resolve,50)); } throw new Error(name + " 시간 초과"); };
  const open = async () => {
    await page.goto(origin + fixturePath, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.getByRole("button", { name: "2D 립싱크 편집 열기", exact: true }).click();
    await page.getByText("음성으로 AI 립싱크 영상 생성", { exact: true }).click(); await page.getByTestId("neural-lip-sync-panel").waitFor({ timeout: 90_000 });
    await page.evaluate((theme) => window.neuralFixture.useTheme.getState().setPreference(theme), theme);
  };
  const panel = page.getByTestId("neural-lip-sync-panel"); const generate = panel.getByRole("button", { name: "AI 립싱크 생성 요청", exact: true });
  const revealNeural = async () => { const summary = page.getByText("음성으로 AI 립싱크 영상 생성", { exact: true }); await summary.waitFor(); if (await summary.locator("..").getAttribute("open") === null) await summary.click(); await panel.waitFor({ timeout: 90000 }); };
  const uploadAudio = async () => { await page.getByLabel("음성 파일 (최대 180초·24MiB)", { exact: true }).setInputFiles(audioFile); await wait("실제 음성 읽기", () => panel.getByText(/source-audio\.wav · 4\.00s/u).count()); };
  await open(); assertCheck(await generate.isDisabled(), "음성·동의 없이 생성이 활성화됐습니다."); await uploadAudio();
  assertCheck(await generate.isDisabled(), "동의 없이 생성이 활성화됐습니다."); await panel.getByRole("checkbox").check(); await wait("접수 컨트롤 준비", async () => await generate.isEnabled()); await generate.click();
  await panel.getByText("요청 ID: neural-browser-request-1", { exact: true }).waitFor({ timeout: 90000 });
  const prepared = await page.evaluate(() => window.neuralFixture.inspect()); const first = prepared.records[0];
  assertCheck(postCount === 1 && first?.job.state === "queued" && first.media.length === 3 && first.media.every((ref) => ref.hash === ref.actualHash && ref.bytes === ref.actualBytes && first.pins.includes(ref.hash)), "실제 세 입력의 보관·접수 기록이 다릅니다.", prepared);
  assertCheck(first.job.inputs.image.hash === "sha256:" + report.fixtureHashes.image && first.job.inputs.originalAudio.hash === "sha256:" + audioHash && first.job.inputs.submittedAudio.hash === "sha256:" + report.requests[0].submittedAudioSha256, "원본/제출 음성 해시가 다릅니다.");
  const pcm = readPcm(path.join(directory, "submitted-audio-1.wav")); const energy = [signalStats(pcm,.02,.2,[440,660]),signalStats(pcm,3.8,3.98,[220,330])];
  assertCheck(pcm.frames === 192000 && energy.every((band) => band[0].tones[0].amplitude > .15 && band[1].tones[1].amplitude > .15), "실제 제출 음성의 처음·끝이 유지되지 않았습니다.");
  stage("실제 입력 해독·세 원본 검증 저장·한 번 접수", { prepared, submittedAudio: { frames: pcm.frames, energy } });
  if (phase === "media") { await open(); await panel.getByText("요청 ID: neural-browser-request-1", { exact: true }).waitFor({ timeout: 90000 }); assertCheck(postCount === 1, "다시 열며 유료 POST를 반복했습니다."); stage("새로고침 후 기존 접수 복구·자동 재접수 없음"); }
  providerState = "COMPLETED"; const refresh = panel.getByRole("button", { name: "작업 상태 조회", exact: true }); await wait("조회 컨트롤 준비", () => refresh.isEnabled()); await refresh.click();
  await panel.getByRole("button", { name: "저장한 영상 열기", exact: true }).waitFor({ timeout: 90000 });
  const completed = await page.evaluate(() => window.neuralFixture.inspect()); assertCheck(completed.records[0]?.job.state === "completed" && completed.records[0].job.artifact.hash === "sha256:" + report.fixtureHashes.video, "완료 원본의 실제 CAS 해시가 다릅니다.");
  await panel.getByRole("button", { name: "저장한 영상 열기", exact: true }).click(); const downloadLink = panel.getByRole("link", { name: "AI 립싱크 원본 다운로드", exact: true }); await downloadLink.waitFor();
  const downloadPromise = page.waitForEvent("download"); await downloadLink.click(); const download = await downloadPromise; const outputFile = path.join(directory, "downloaded-original.webm"); await download.saveAs(outputFile);
  const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,nb_read_frames,sample_rate,channels", "-of", "json", outputFile], { encoding: "utf8" }));
  assertCheck(await hashFile(outputFile) === report.fixtureHashes.video && metadata.streams.some((value) => value.codec_type === "video" && value.width === 160 && value.height === 96 && Number(value.nb_read_frames) === 96) && metadata.streams.some((value) => value.codec_type === "audio" && value.channels === 2), "완료 다운로드의 실제 영상·오디오가 다릅니다.");
  stage("실제 완료 영상 해독·원본 저장·다운로드 바이트 일치", { completed, metadata });
  if (phase === "screen") {
    await page.evaluate(() => document.fonts.ready); const surface = page.getByTestId("neural-browser-surface"); const layout = await surface.evaluate(measureNeuralLayout);
    const axe = await new AxeBuilder({ page }).include('[data-testid="neural-browser-surface"]').withRules(["color-contrast", "label", "button-name"]).analyze();
    const incomplete = axe.incomplete.flatMap((entry) => entry.nodes.flatMap((node) => node.target)).filter((selector) => typeof selector === "string"); const pixelChecks = await measureStoryPixelContrast(page, incomplete);
    const result = { width, theme, ...layout, axeViolations: axe.violations, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.wordBreakFailures.length && !layout.brokenImages && !axe.violations.length && pixelChecks.every((value) => value.passed) };
    await surface.screenshot({ path: path.join(directory, "neural-" + screen + ".png") }); report.layouts.push(result); assertCheck(result.passed, "실제 립싱크 화면에서 접근성·크기·넘침 오류가 있습니다.", result); stage("실제 립싱크 UI " + screen);
  } else {
    await panel.getByRole("button", { name: "프로젝트 영상 편집에 추가", exact: true }).click(); const editor = page.getByTestId("generated-clip-editor"); await editor.waitFor({ timeout: 90000 });
    await page.getByTestId("generated-video-segment").waitFor({ timeout: 90000 }); const save = editor.getByRole("button", { name: "현재 편집 지금 저장", exact: true }); await wait("영상 프로젝트 저장 준비", () => save.isEnabled()); await save.click();
    await page.getByTestId("generated-video-project-controls").getByRole("status").filter({ hasText: "현재 편집을 이 기기에 저장했어요" }).waitFor({ timeout: 90000 });
    const saved = await page.evaluate(() => window.neuralFixture.inspectVideo()); assertCheck(saved?.clips.length === 1 && saved.clips[0].sha256 === report.fixtureHashes.video && saved.scope.projectId === "neural-browser-project" && saved.scope.ownerId === "neural-browser-owner", "완료 원본이 같은 프로젝트의 실제 영상 편집기에 저장되지 않았습니다.", saved); stage("같은 프로젝트 편집기 인계·실제 영상 저장", { saved });
    for (const scope of ["project", "owner"]) {
      await page.evaluate((scope) => window.neuralFixture.setScope(scope), scope); await wait("프로젝트·계정 전환", () => page.evaluate((scope) => scope === "project" ? window.neuralFixture.scope.projectId === "neural-browser-other-project" : window.neuralFixture.scope.ownerId === "neural-browser-other-owner", scope)); await revealNeural(); await panel.getByText("저장한 AI 립싱크 작업이 없어요.", { exact: true }).waitFor({ timeout: 90000 });
      assertCheck(await page.getByTestId("generated-clip-editor").count() === 0 && (await page.evaluate(() => window.neuralFixture.inspect())).records.length === 0, "다른 범위에 완료 작업이 노출됐습니다.", scope);
    }
    await page.evaluate(() => window.neuralFixture.setScope("original")); await wait("원래 범위 복귀", () => page.evaluate(() => window.neuralFixture.scope.ownerId === "neural-browser-owner" && window.neuralFixture.scope.projectId === "neural-browser-project")); await revealNeural(); await panel.getByRole("button", { name: "저장한 영상 열기", exact: true }).waitFor({ timeout: 90000 });
    assertCheck(postCount === 1 && await page.getByTestId("generated-clip-editor").count() === 0, "계정 복귀에 원본이 자동 재접수·재인계됐습니다."); stage("계정·프로젝트 전환의 원본·영상 편집 분리");
    await uploadAudio(); await panel.getByRole("textbox", { name: "표정·동작 설명 (선택)", exact: true }).fill("취소 요청 확인용 동작"); await panel.getByRole("checkbox").check(); await wait("두 번째 접수 준비", () => generate.isEnabled()); providerState = "IN_QUEUE"; await generate.click();
    await panel.getByText("요청 ID: neural-browser-request-2", { exact: true }).waitFor({ timeout: 90000 });
    const cancel = panel.getByRole("button", { name: "공급자 취소 요청", exact: true }); await wait("취소 준비", () => cancel.isEnabled()); await cancel.click(); await panel.getByText(/취소 요청됨/u).waitFor();
    const interim = await page.evaluate(() => window.neuralFixture.inspect()); assertCheck(interim.records[1]?.job.state === "cancel-requested" && interim.records[1].job.cancelIntent, "취소 ACK를 완료로 잘못 기록했습니다.");
    providerState = "COMPLETED"; const activeRefresh = panel.getByRole("button", { name: "작업 상태 조회", exact: true }); await wait("취소 확인 조회", () => activeRefresh.isEnabled()); await activeRefresh.click(); await panel.getByText(/취소 확인됨/u).waitFor();
    const cancelled = await page.evaluate(() => window.neuralFixture.inspect()); assertCheck(cancelled.records[1]?.job.state === "cancelled" && !cancelled.records[1].job.artifact && postCount === 2, "확정 취소 상태가 다릅니다."); stage("실제 취소 HTTP·ACK와 확정 취소 구별", { cancelled });
  }
  const media = await page.evaluate(() => ({ urls: window.videoProductionMedia.urls, events: window.videoProductionMedia.events }));
  for (const failed of rawFailed) {
    const lifecycle = media.urls[failed.url]; const events = media.events[failed.url] ?? [];
    if (failed.url.startsWith("blob:") && failed.error === "net::ERR_ABORTED" && lifecycle?.revoked && !events.some((event) => event.error)) report.expectedLocalMediaCleanup.push({ ...failed, lifecycle });
    else report.failedRequests.push(failed);
  }
  assertCheck(!report.pageErrors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length, "브라우저·네트워크 오류가 있습니다.", report);
  report.sourceSha256After = await hashes(); assertCheck(isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After), "시험 중 제품 소스가 바뀌었습니다."); report.sourcesUnchanged = true; report.passed = true;
} catch (error) { report.errors.push(error instanceof Error ? error.stack ?? error.message : String(error)); process.exitCode = 1; }
finally { if (browser) await browser.close(); if (server) await server.close(); if (temporary) await fs.rm(temporary, { recursive: true, force: true }); report.cleanedUp = true; report.completedAt = new Date().toISOString(); await fs.writeFile(path.join(directory, "report.json"), JSON.stringify(report,null,2) + "\n"); console.log(JSON.stringify({ passed: report.passed, stages: report.stages.map((value) => value.name), errors: report.errors })); }
