/** 모션 음성 경로를 명시적인 WAV fixture로 검증한다. 격리 모드는 전체 route 검증과 구분한다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { createServer } from "vite";
import { Image, encodePng } from "image-js";
import AxeBuilder from "@axe-core/playwright";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.MOTION_DIALOGUE_ARTIFACTS ?? path.resolve(root, "../motion-dialogue-browser-evidence");
const port = Number(process.env.MOTION_DIALOGUE_PORT ?? 4177);
const origin = `http://127.0.0.1:${port}`;
const panelOnly = process.env.MOTION_DIALOGUE_PANEL_ONLY === "1";
const isolatedPage = !panelOnly && process.env.MOTION_DIALOGUE_ISOLATED_PAGE === "1";
const isolatedFixture = panelOnly || isolatedPage;
const pagePath = panelOnly ? "/__motion-dialogue-panel" : isolatedPage ? "/__motion-dialogue-page" : "/studio/motion-webtoon";
const allLayoutCases = [375, 1440].flatMap((width) => ["light", "dark", "contrast"].map((theme) => ({ width, theme, id: `${width}-${theme}` })));
const requestedLayoutCase = process.env.MOTION_DIALOGUE_LAYOUT_CASE;
if (requestedLayoutCase && (!panelOnly || !allLayoutCases.some((item) => item.id === requestedLayoutCase))) {
  throw new Error("개별 화면 검증은 MOTION_DIALOGUE_PANEL_ONLY=1과 375-light 등 유효한 MOTION_DIALOGUE_LAYOUT_CASE를 지정해 다시 실행하세요.");
}
const layoutCases = requestedLayoutCase ? allLayoutCases.filter((item) => item.id === requestedLayoutCase) : allLayoutCases;
const virtualId = "\0motion-dialogue-page-fixture";
async function waitForStableBounds(locator) {
  await locator.evaluate(async (element) => {
    let previous = ""; let stable = 0; const deadline = performance.now() + 5000;
    while (stable < 4 && performance.now() < deadline) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const rect = element.getBoundingClientRect();
      const current = JSON.stringify([rect.x, rect.y, rect.width, rect.height, scrollX, scrollY]);
      stable = current === previous ? stable + 1 : 0; previous = current;
    }
    if (stable < 4) throw new Error("화면 이동이 끝나지 않아 대비를 측정할 수 없습니다.");
  });
}
const moduleCode = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
${panelOnly ? `import {MotionCloudDialogueControls} from '/src/domains/creator/motion-webtoon/MotionCloudDialogueControls.tsx';
import {useMotionCloudDialogue} from '/src/domains/creator/motion-webtoon/use-motion-cloud-dialogue.ts';
import {MotionDeviceEpisodeLoader} from '/src/domains/creator/motion-webtoon/MotionDeviceEpisodeLoader.tsx';
import '/src/domains/creator/motion-webtoon/motion-webtoon.css';
function VoiceControlsFixture({episode}) {
  const controller=useMotionCloudDialogue(episode);
  return React.createElement('main',{className:'mw-page'},React.createElement('div',{className:'mw-editor'},React.createElement('div',{className:'mw-editor-grid'},
    React.createElement('div',{className:'mw-editor-left'}),React.createElement('div',{className:'mw-editor-middle'}),
    React.createElement('div',{className:'mw-editor-right'},React.createElement('section',{className:'mw-panel'},React.createElement(MotionCloudDialogueControls,{episode,controller,disabled:false}))))));
}
function MotionVoiceFixture() {
  const episodeId=new URLSearchParams(location.search).get('deviceEpisode');
  return episodeId ? React.createElement(MotionDeviceEpisodeLoader,{episodeId,onOpenLocal:()=>{}},episode=>React.createElement(VoiceControlsFixture,{episode}))
    : React.createElement(VoiceControlsFixture,{episode:__MOTION_EPISODE_FIXTURE__});
}` : "import {MotionWebtoonPage} from '/src/domains/creator/motion-webtoon/MotionWebtoonPage.tsx';"}
import {SessionContext,persistSession} from '/src/domains/auth/public/session/auth-session-store.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const data={user:{id:'motion-voice-browser-owner',name:'음성 검증 계정',email:null,image:null,role:'user'},token:null};
persistSession(data);
useTheme.getState().setPreference('dark');
createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter,null,React.createElement(SessionContext.Provider,{value:{data,ready:true,status:'authenticated',update:async()=>data}},React.createElement(${panelOnly ? "MotionVoiceFixture" : "MotionWebtoonPage"}))));
`;
const episodeId = "motion-dialogue-browser-fixture";
const customVoiceId = "bf5800ad-d15b-4dc1-b17a-cccd74931321";
let customVoice = null;
const sample = Buffer.alloc(44 + 8000 * 5 * 2);
sample.write("RIFF", 0); sample.writeUInt32LE(sample.length - 8, 4); sample.write("WAVEfmt ", 8); sample.writeUInt32LE(16, 16);
sample.writeUInt16LE(1, 20); sample.writeUInt16LE(1, 22); sample.writeUInt32LE(8000, 24); sample.writeUInt32LE(16000, 28);
sample.writeUInt16LE(2, 32); sample.writeUInt16LE(16, 34); sample.write("data", 36); sample.writeUInt32LE(sample.length - 44, 40);
const wav = Buffer.alloc(44 + 12000 * 2);
wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
for (let index = 0; index < 12000; index += 1) wav.writeInt16LE(Math.round(Math.sin(index / 24000 * Math.PI * 880) * 9000), 44 + index * 2);
const pixels = new Uint8ClampedArray(320 * 240 * 4);
for (let index = 0; index < pixels.length; index += 4) pixels.set([40, 100, 180, 255], index);
const image = Buffer.from(encodePng(new Image(320, 240, { colorModel: "RGBA", bitDepth: 8, data: pixels }))).toString("base64");
const episode = { id: episodeId, titleKo: "음성 브라우저 검증", titleEn: "Voice browser verification", characters: [{ id: "speaker", nameKo: "검증 화자", nameEn: "Fixture speaker", presetId: "narrator" }],
  cuts: [{ id: "cut", imageUrl: `data:image/png;base64,${image}`, altKo: "검증 그림", altEn: "Fixture image", direction: { cameraMove: "zoom-in", durationSeconds: 2, intensity: 0.2 },
    transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: 0.2, duckingDb: -9 }, dialogues: [{ id: "line", text: "실제 음성 대신 검증용 파형입니다.", characterId: "speaker", startOffsetSeconds: 0 }] }] };
const report = { scope: panelOnly ? "제품 MotionCloudDialogueControls·MotionCustomVoiceLibrary·실제 hook/CSS의 격리 UI 검증. 기존 mw-editor/grid/right/panel 폭을 재현한다. 전체 MotionWebtoonPage·route·영상 출력 검증은 아님." : isolatedPage ? "제품 MotionWebtoonPage·CSS를 격리 마운트한 신규 음성 패널. 전체 /studio/motion-webtoon route 검증은 아님." : "실제 /studio/motion-webtoon route의 신규 음성 패널", panelOnly, isolatedPage, expectedLayoutCases: layoutCases.map((item) => item.id), fixtures: {
  voice: "0.5초 440Hz PCM WAV fixture. 실제 TTS 모델 품질·운영 연결·비용은 검증하지 않음.",
  auth: "격리된 테스트 계정 응답. 실제 사용자·자격 증명 없음.",
  customVoice: "사용자 클릭의 등록·소유 음성 목록·삭제 응답 fixture. 실제 ElevenLabs API 호출 없음. 서버 권한·철회 race는 별도 단위 테스트에서 검증.",
  layout: "이번 복구에서 새로 작성한 panel layout 검사 + 실제 글자 마스크 대비 helper. 이전 유실된 측정 결과를 재사용하지 않음.",
  accountMerge: "HydratePayload의 빈 컬렉션·평가·구독 응답. 사용자 라이브러리 동기화는 모의 처리.",
  scenarioProjects: "scenarioNodeProjectListResponseSchema에 맞춘 빈 projects 배열. 서버 원고 저장은 검증하지 않음.",
  persistence: "제품 SQLite + OPFS CAS 실제 저장·해시검증·새로고침 복원.",
  failedSave: "두 번째 클릭 생성에서 최종 WAV repository.save만 명시적으로 실패시킨 뒤 실제 저장 함수를 복원한다. 미저장 복구·새 유료 생성 차단·종료 경고를 확인한다.",
  media: panelOnly ? "이 UI 전용 실행에서는 영상 출력을 수행하지 않는다. 별도 전체 제품 Page 실행의 실제 오디오 증거를 사용한다." : "실제 bounce 및 브라우저 WebCodecs mux. ffprobe/ffmpeg로 오디오 스트림 검사.",
}, paidProviderCalls: 0, voiceRequests: [], customVoiceRequests: [], unknownApiRequests: [], externalRequests: [], pageErrors: [], consoleErrors: [], failedRequests: [], httpFailures: [], stages: [], layouts: [], downloads: [] };
await fs.mkdir(artifacts, { recursive: true });
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
let server, browser;
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(root, "node_modules/.cache/motion-dialogue-browser-vite"), server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } }, logLevel: "warn", plugins: [{
    name: "motion-dialogue-browser-dependencies",
    config(config) {
      // 다른 브라우저 하네스의 캐시·대규모 의존성 탐색과 분리하고 실제 Compiler CJS 런타임을 변환한다.
      config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] };
    },
  }, ...(isolatedFixture ? [{
    name: "motion-dialogue-page-fixture",
    resolveId(id) { if (id === virtualId) return virtualId; },
    load(id) { if (id === virtualId) return moduleCode.replace("__MOTION_EPISODE_FIXTURE__", JSON.stringify(episode)); },
    configureServer(vite) {
      vite.middlewares.use(pagePath, async (_req, res, next) => {
        try {
          const html = await vite.transformIndexHtml(pagePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>모션 음성 격리 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__motion-dialogue-page-fixture"></script></body></html>');
          res.setHeader("Content-Type", "text/html"); res.end(html);
        } catch (error) { next(error); }
      });
    },
  }] : [])] });
  await server.listen(); console.log("모션 브라우저: Vite 준비 완료");
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  console.log("모션 브라우저: Chromium 준비 완료");
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
  await context.addInitScript((fixtureOrigin) => {
    if (location.origin !== fixtureOrigin) return;
    localStorage.setItem("toonstudio-lang", "ko");
    if (!localStorage.getItem("toonstudio-theme")) localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { theme: "dark", preference: "dark", studioPreference: "inherit" }, version: 0 }));
  }, origin);
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; }
    if (!url.pathname.startsWith("/api/")) { await route.continue(); return; }
    let body;
    if (url.pathname === "/api/auth/session") body = { authenticated: true, user: { id: "motion-voice-browser-owner", name: "음성 검증 계정", email: null, image: null, role: "user" } };
    else if (url.pathname === "/api/me/merge" || url.pathname === "/api/me") body = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
    else if (url.pathname === "/api/creator-intelligence/custom-voices" && route.request().method() === "GET") body = { configured: true, voices: customVoice ? [customVoice] : [], paidProvider: true, walletBilling: false };
    else if (url.pathname === "/api/creator-intelligence/custom-voices" && route.request().method() === "POST") {
      const request = route.request().postDataJSON();
      report.customVoiceRequests.push({ operation: "create", owner: request.expectedOwnerId, consent: request.consent, sampleBytes: Buffer.from(request.sampleBase64, "base64").length, idempotency: Boolean(route.request().headers()["idempotency-key"]) });
      customVoice = { id: customVoiceId, name: request.name, provider: "elevenlabs", state: "ready", consentPolicy: "own-voice-synthesis-consent", consentAtIso: "2026-12-09T00:00:00.000Z", revokedAtIso: null, createdAtIso: "2026-12-09T00:00:00.000Z", updatedAtIso: "2026-12-09T00:00:00.000Z" };
      body = customVoice;
    } else if (url.pathname === `/api/creator-intelligence/custom-voices/${customVoiceId}/synthesize`) {
      report.customVoiceRequests.push({ operation: "synthesize", idempotency: Boolean(route.request().headers()["idempotency-key"]) });
      body = { status: "ready", provider: "elevenlabs", model: "browser-wave-fixture", voice: customVoiceId, mimeType: "audio/wav", audioBase64: wav.toString("base64"), generatedAt: "2026-12-09T00:00:00.000Z" };
    } else if (url.pathname === `/api/creator-intelligence/custom-voices/${customVoiceId}` && route.request().method() === "DELETE") {
      report.customVoiceRequests.push({ operation: "delete" });
      customVoice = { ...customVoice, state: "deleted", revokedAtIso: "2026-12-09T00:00:01.000Z", updatedAtIso: "2026-12-09T00:00:01.000Z" }; body = customVoice;
    } else if (url.pathname === "/api/studio-ai/scenario-node/projects") body = { projects: [] };
    else if (url.pathname === "/api/health/capabilities") body = { status: "available", incidentId: null, retryAfterSeconds: null, checkedAt: "2026-12-09T00:00:00.000Z", capabilities: Object.fromEntries(["publicCatalog", "authSession", "communityRead", "communityWrite", "marketplaceRead", "studioLocalEditing", "studioProjectRead", "studioCloudSave", "realtimeCollaboration", "publishing", "serverAi"].map((name) => [name, "available"])) };
    else if (url.pathname === "/api/creator-intelligence/voice/synthesize") {
      const request = route.request().postDataJSON();
      report.voiceRequests.push({ body: request, idempotency: Boolean(route.request().headers()["idempotency-key"]) });
      body = { status: "ready", provider: "gemini", model: "browser-wave-fixture", voice: request.voice, mimeType: "audio/wav", audioBase64: wav.toString("base64"), generatedAt: "2026-12-09T00:00:00.000Z" };
    } else if (url.pathname === "/api/studio-ai/openai-assist/status") body = { configured: false, provider: "openai", model: "browser-disabled", modes: [], setupNoticeKo: "검증 fixture: 외부 호출 없음" };
    else { report.unknownApiRequests.push({ path: url.pathname, method: route.request().method() }); await route.fulfill({ status: 501, contentType: "application/json", body: JSON.stringify({ message: "정의되지 않은 fixture API" }) }); return; }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  const page = await context.newPage();
  const successfulResponsePaths = new Set();
  page.on("pageerror", (error) => report.pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => report.failedRequests.push({ url: request.url(), reason: request.failure()?.errorText }));
  page.on("response", (response) => {
    if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() });
    if (response.status() === 200) successfulResponsePaths.add(new URL(response.url()).pathname);
  });
  await page.goto(`${origin}${pagePath}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("mw-cloud-dialogue").waitFor({ timeout: 45000 }); console.log(panelOnly ? "모션 브라우저: 격리 제품 음성 패널 준비 완료" : isolatedPage ? "모션 브라우저: 격리 제품 페이지 준비 완료" : "모션 브라우저: 실제 route 준비 완료");
  await page.evaluate(async (fixture) => { const { motionEpisodeDeviceRepository } = await import("/src/domains/creator/motion-webtoon/motion-webtoon-device-storage.ts"); await motionEpisodeDeviceRepository.save(fixture); }, episode);
  await page.goto(`${origin}${pagePath}?deviceEpisode=${episodeId}`, { waitUntil: "domcontentloaded" });
  const panel = page.getByTestId("mw-cloud-dialogue");
  const generate = page.getByTestId("mw-cloud-dialogue-generate");
  await page.waitForFunction(() => document.querySelector('[data-testid="mw-cloud-dialogue-generate"]')?.disabled === false, null, { timeout: 45000 });
  report.stages.push({ stage: "no-automatic-paid-generation", passed: report.voiceRequests.length === 0 });
  await panel.getByRole("combobox").selectOption("Puck");
  await page.waitForFunction(() => document.querySelector('[data-testid="mw-cloud-dialogue-generate"]')?.disabled === false);
  await generate.click();
  await panel.getByText("대사 WAV를 이 기기에 저장했어요.", { exact: false }).waitFor({ timeout: 45000 });
  report.stages.push({ stage: "explicit-click-provider-contract", passed: report.voiceRequests.length === 1 && report.voiceRequests[0].body.voice === "Puck" && report.voiceRequests[0].idempotency });
  const download = async (locator, name) => {
    const pending = page.waitForEvent("download"); await locator.click(); const file = await pending;
    const target = path.join(artifacts, name ?? file.suggestedFilename()); await file.saveAs(target);
    const bytes = await fs.readFile(target); report.downloads.push({ file: target, bytes: bytes.length }); return { bytes, target };
  };
  const original = await download(panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }), "dialogue-original.wav");
  report.stages.push({ stage: "actual-wave-download", passed: original.bytes.toString("ascii", 0, 4) === "RIFF" && original.bytes.length === 44 + 2 * 24000 * 2 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await panel.getByText("대사 WAV를 이 기기에 저장했어요.", { exact: false }).waitFor({ timeout: 45000 });
  const restored = await download(panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }), "dialogue-restored.wav");
  report.stages.push({ stage: "sqlite-opfs-refresh-without-recharge", passed: original.bytes.equals(restored.bytes) && report.voiceRequests.length === 1 && await panel.getByRole("combobox").inputValue() === "Puck" });
  // 저장 실패는 외부 유료 API와 별개의 명시적 테스트 fixture다. 실제 기기 저장은 위와 재시도 단계에서 검증한다.
  await page.evaluate(async () => {
    const { motionDialogueDeviceRepository } = await import("/src/domains/creator/motion-webtoon/motion-dialogue-device-store.ts");
    window.__motionDialogueSaveFixture = motionDialogueDeviceRepository.save;
    motionDialogueDeviceRepository.save = async () => { throw new Error("브라우저 fixture: 최종 WAV 저장 실패"); };
  });
  await panel.getByRole("combobox").selectOption("Kore");
  await page.waitForFunction(() => document.querySelector('[data-testid="mw-cloud-dialogue-generate"]')?.disabled === false);
  await generate.click();
  await panel.getByText("음성은 생성됐지만 기기에 저장하지 못했어요.", { exact: false }).waitFor({ timeout: 45000 });
  const unsaved = await download(panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }), "dialogue-unsaved-original.wav");
  await panel.getByRole("combobox").selectOption("Aoede");
  const recovery = panel.getByTestId("mw-dialogue-recovery");
  await recovery.waitFor();
  const recovered = await download(recovery.getByRole("link", { name: "이전 음성 WAV 다운로드" }), "dialogue-unsaved-recovery.wav");
  const warnsOnUnload = await page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
  report.stages.push({ stage: "failed-save-survives-setting-change", passed: unsaved.bytes.equals(recovered.bytes) && await generate.isDisabled() && await panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }).count() === 0 && report.voiceRequests.length === 2 && warnsOnUnload });
  const customPanel = panel.getByTestId("mw-custom-voices");
  await customPanel.locator("summary").click();
  await customPanel.getByLabel("음성 이름", { exact: true }).fill("검증 등록 음성");
  await customPanel.getByLabel("내 목소리 WAV 녹음", { exact: true }).setInputFiles({ name: "sample.wav", mimeType: "audio/wav", buffer: sample });
  const register = customPanel.getByRole("button", { name: "동의하고 내 목소리 등록 · 유료 요청" });
  const disabledWithoutConsent = await register.isDisabled();
  await customPanel.getByRole("checkbox").check(); await register.click();
  await customPanel.getByText("대사 생성에 사용 가능", { exact: true }).waitFor();
  report.stages.push({ stage: "custom-voice-explicit-consent-registration", passed: disabledWithoutConsent && report.customVoiceRequests.length === 1 && report.customVoiceRequests[0].owner === "motion-voice-browser-owner" && report.customVoiceRequests[0].idempotency && report.customVoiceRequests[0].sampleBytes === sample.length });
  const measurePanel = (node) => {
    const visible = (element) => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); if (!rect.width || !rect.height || style.visibility === "hidden" || style.display === "none") return false; const closed = element.closest("details:not([open])"); return !closed || element.matches("summary") && element.parentElement === closed; };
    const controls = [...node.querySelectorAll("button,input,select,a[href],summary")].filter(visible);
    const targetRect = (element) => element.matches('input[type="checkbox"],input[type="radio"]') && element.closest("label") ? element.closest("label").getBoundingClientRect() : element.getBoundingClientRect();
    const touchFailures = controls.flatMap((element) => { const rect = targetRect(element); return rect.width < 44 || rect.height < 44 ? [{ text: element.textContent || element.getAttribute("aria-label") || element.tagName, width: rect.width, height: rect.height }] : []; });
    const clippedControls = controls.flatMap((element) => { const rect = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return rect.left < parent.left - .5 || rect.right > parent.right + .5 || (!element.matches('input[type="file"],input[type="checkbox"]') && element.scrollWidth > element.clientWidth + 1) ? [element.textContent || element.tagName] : []; });
    const overlaps = [];
    for (let a = 0; a < controls.length; a += 1) for (let b = a + 1; b < controls.length; b += 1) {
      if (controls[a].contains(controls[b]) || controls[b].contains(controls[a])) continue;
      const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect();
      if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]);
    }
    const brokenImages = [...document.images].filter((image) => image.naturalWidth === 0).map((image) => image.currentSrc || image.src);
    const koreanWordBreakFailures = [...node.querySelectorAll("p,label,legend,button,summary")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName);
    return { width: innerWidth, theme: document.documentElement.dataset.designTheme, baseTheme: document.documentElement.dataset.theme, contrast: document.documentElement.dataset.contrast, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clippedControls, overlaps, brokenImages, koreanWordBreakFailures, controls: controls.length };
  };
  for (const { width, theme } of layoutCases) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.evaluate(async (theme) => { const { useTheme } = await import("/src/shared/lib/theme.ts"); useTheme.getState().setPreference(theme); }, theme);
    await panel.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // 테마 전환 중간 프레임을 실제 글자 대비로 오인하지 않도록 유한 애니메이션이 끝난 뒤 측정한다.
      await Promise.allSettled(document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished));
    });
    await waitForStableBounds(panel);
    const layout = await panel.evaluate(measurePanel);
    layout.panelState = "unsaved-earlier-input-recovery-and-custom-voice-registration";
    const axe = await new AxeBuilder({ page }).include('[data-testid="mw-cloud-dialogue"]').withRules(["color-contrast"]).analyze();
    layout.axeViolations = axe.violations;
    layout.pixelChecks = [];
    for (const selector of new Set(axe.incomplete.flatMap((entry) => entry.nodes.flatMap((node) => node.target.filter((value) => typeof value === "string"))))) {
      const target = page.locator(selector).first();
      await target.scrollIntoViewIfNeeded(); await waitForStableBounds(target);
      layout.pixelChecks.push(...await measureStoryPixelContrast(page, [selector]));
    }
    layout.passed = layout.theme === theme && !layout.overflow && !layout.touchFailures.length && !layout.clippedControls.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.koreanWordBreakFailures.length && !axe.violations.length && layout.pixelChecks.every((entry) => entry.passed);
    layout.screenshot = path.join(artifacts, `motion-dialogue-${width}-${theme}.png`);
    await panel.evaluate((node) => node.scrollIntoView({ block: "center" })); await page.screenshot({ path: layout.screenshot });
    report.layouts.push(layout);
    console.log(`음성 패널 ${width}px ${theme}: ${layout.passed ? "PASS" : "FAIL"}, 실제 글자 대비 ${layout.pixelChecks.map((entry) => entry.minimumContrast).join(", ")}`);
  }
  await page.evaluate(async () => {
    const { motionDialogueDeviceRepository } = await import("/src/domains/creator/motion-webtoon/motion-dialogue-device-store.ts");
    motionDialogueDeviceRepository.save = window.__motionDialogueSaveFixture;
    delete window.__motionDialogueSaveFixture;
  });
  await recovery.getByRole("button", { name: "이전 음성 저장 재시도" }).click();
  await recovery.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.querySelector('[data-testid="mw-cloud-dialogue-generate"]')?.disabled === false);
  const unloadAfterSave = await page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
  report.stages.push({ stage: "previous-wave-saved-without-overwriting-current-input", passed: await panel.getByRole("combobox").inputValue() === "Aoede" && await panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }).count() === 0 && !unloadAfterSave && report.voiceRequests.length === 2 });
  await panel.getByRole("combobox").selectOption("Kore");
  await panel.getByText("대사 WAV를 이 기기에 저장했어요.", { exact: false }).waitFor();
  const savedRecovery = await download(panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }), "dialogue-recovery-saved.wav");
  report.stages.push({ stage: "recovery-retry-persisted-original-wave", passed: unsaved.bytes.equals(savedRecovery.bytes) && report.voiceRequests.length === 2 });
  if (!panelOnly) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId("mw-export-format-select").selectOption("webm");
  await page.getByTestId("mw-export-fps-select").selectOption("12");
  await page.getByTestId("mw-export-start-btn").click();
  await page.getByTestId("mw-export-download-video").waitFor({ timeout: 60000 });
  const video = await download(page.getByTestId("mw-export-download-video"), "motion-dialogue-export.webm");
  const master = await download(page.getByTestId("mw-export-download-wav"), "motion-audio-master.wav");
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", video.target], { encoding: "utf8" }));
  const stream = probe.streams.find((entry) => entry.codec_type === "audio");
  report.audioProbe = probe;
  const extracted = execFileSync("ffmpeg", ["-v", "error", "-i", video.target, "-map", "0:a:0", "-f", "s16le", "-acodec", "pcm_s16le", "pipe:1"]);
  const baseline = await page.evaluate(async (fixture) => { const { synthesizeMotionEpisodeAudio } = await import("/src/domains/creator/motion-webtoon/motion-webtoon-audio-bounce.ts"); return Array.from(synthesizeMotionEpisodeAudio(fixture).pcmS16Le); }, episode);
  report.stages.push({ stage: "real-webm-dialogue-audio-stream", passed: Boolean(stream) && extracted.equals(master.bytes.subarray(44)) && !Buffer.from(baseline).equals(extracted), codec: stream?.codec_name, sampleRate: stream?.sample_rate });
  report.stages.push({ stage: "export-did-not-trigger-paid-generation", passed: report.voiceRequests.length === 2 });
  report.chromiumAudio = await page.evaluate(async () => {
    const link = document.querySelector('[data-testid="mw-export-download-video"]'); if (!(link instanceof HTMLAnchorElement)) throw new Error("영상 링크가 없습니다.");
    const video = document.createElement("video"); video.src = link.href; video.playsInline = true; video.style.cssText = "position:fixed;width:4px;height:4px;left:0;bottom:0;opacity:.01"; document.body.append(video);
    const audioContext = new AudioContext(); const source = audioContext.createMediaElementSource(video); const analyser = audioContext.createAnalyser(); analyser.fftSize = 2048; source.connect(analyser); analyser.connect(audioContext.destination);
    try {
      await audioContext.resume(); await video.play();
      const stream = video.captureStream(); let rms = 0; const samples = new Float32Array(analyser.fftSize);
      const end = performance.now() + 1800;
      while (!video.ended && performance.now() < end) { analyser.getFloatTimeDomainData(samples); rms = Math.max(rms, Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)); await new Promise((resolve) => setTimeout(resolve, 50)); }
      return { audioTracks: stream.getAudioTracks().length, videoTracks: stream.getVideoTracks().length, rms, mediaError: video.error?.code ?? null, decodedAudioBytes: video.webkitAudioDecodedByteCount ?? null };
    } finally { video.pause(); video.remove(); source.disconnect(); analyser.disconnect(); await audioContext.close(); }
  });
  report.stages.push({ stage: "chromium-html-media-decodes-webm-audio", passed: report.chromiumAudio.audioTracks === 1 && report.chromiumAudio.rms > .005 && report.chromiumAudio.mediaError === null, ...report.chromiumAudio });
  await panel.getByRole("combobox").selectOption(`custom:${customVoiceId}`);
  await page.waitForFunction(() => document.querySelector('[data-testid="mw-cloud-dialogue-generate"]')?.disabled === false);
  await generate.click(); await panel.getByText("대사 WAV를 이 기기에 저장했어요.", { exact: false }).waitFor();
  const cloned = await download(panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }), "custom-voice-dialogue.wav");
  report.stages.push({ stage: "custom-voice-selected-and-mixed", passed: cloned.bytes.toString("ascii", 0, 4) === "RIFF" && report.customVoiceRequests.filter((entry) => entry.operation === "synthesize").length === 1 && report.voiceRequests.length === 2 });
  await customPanel.getByRole("button", { name: "동의 철회하고 음성 삭제", exact: true }).click();
  await customPanel.getByText("공급자 삭제 완료", { exact: true }).waitFor();
  report.stages.push({ stage: "custom-voice-withdrawal-blocks-new-synthesis-keeps-existing-wave", passed: await generate.isDisabled() && await panel.getByRole("link", { name: "대사 원본 WAV 다운로드" }).count() === 1 && report.customVoiceRequests.filter((entry) => entry.operation === "delete").length === 1 });
  }
  const cleanupPaths = new Set(["/audio/playlist.json", "/api/me/merge", "/api/me", "/api/studio-ai/scenario-node/projects"]);
  report.expectedCleanupCancellations = report.failedRequests.filter((entry) => entry.reason === "net::ERR_ABORTED" && cleanupPaths.has(new URL(entry.url).pathname) && successfulResponsePaths.has(new URL(entry.url).pathname)
    && !report.httpFailures.some((failure) => new URL(failure.url).pathname === new URL(entry.url).pathname));
  report.networkErrors = report.failedRequests.filter((entry) => !report.expectedCleanupCancellations.includes(entry));
  report.passed = report.stages.every((entry) => entry.passed) && report.layouts.length === layoutCases.length && report.layouts.every((entry) => entry.passed) && !report.pageErrors.length && !report.consoleErrors.length && !report.unknownApiRequests.length && !report.externalRequests.length && !report.httpFailures.length && !report.networkErrors.length;
} catch (error) { report.fatal = error.stack ?? String(error); report.passed = false; console.error("음성 브라우저 검증 실패. 보고서를 확인하고 node scripts/motion-dialogue-browser.mjs로 재실행하세요.", error.message); }
finally {
  await fs.writeFile(path.join(artifacts, "motion-dialogue-browser-report.json"), JSON.stringify(report, null, 2));
  await browser?.close(); await server?.close();
  console.log(JSON.stringify({ passed: report.passed, stages: report.stages, unknownApiRequests: report.unknownApiRequests, pageErrors: report.pageErrors, consoleErrors: report.consoleErrors, artifacts }, null, 2));
  if (!report.passed) process.exitCode = 1;
}
