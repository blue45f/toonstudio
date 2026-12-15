/** 실제 PCM·PNG 입력과 제품 편집기로 WebM을 만들고 영상 프레임·오디오·여섯 화면을 확인한다. */
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { Image, encodePng } from "image-js";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.LIP_SYNC_ARTIFACTS ?? path.resolve(root, "../audio-lip-sync-evidence");
const selectedCase = process.env.LIP_SYNC_LAYOUT_CASE;
if (selectedCase && !/^(1440|375):(light|dark|contrast)$/u.test(selectedCase)) throw new Error("LIP_SYNC_LAYOUT_CASE must be width:theme");
const mediaOnly = process.env.LIP_SYNC_MEDIA_ONLY === "1";
const caseLabel = mediaOnly ? "media" : selectedCase?.replace(":", "-") ?? "all";
const reportPath = path.join(artifacts, `report-${caseLabel}.json`);
const port = Number(process.env.LIP_SYNC_PORT ?? 4182); const origin = `http://127.0.0.1:${port}`; const virtualId = "\0audio-lip-sync-fixture";
function png(width, height, color) {
  const raster = new Image(width, height, { colorModel: "RGBA" });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raster.setPixel(x, y, color);
  return Buffer.from(encodePng(raster));
}
const base = png(320, 240, [245, 245, 245, 255]);
const mouths = { closed: png(64, 32, [220, 30, 30, 255]), open: png(64, 32, [30, 60, 220, 255]), wide: png(64, 32, [30, 200, 50, 255]), round: png(64, 32, [220, 190, 30, 255]) };
const sampleRate = 24000; const sampleCount = sampleRate * 2; const wav = Buffer.alloc(44 + sampleCount * 2);
wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(sampleCount * 2, 40);
for (let i = 0; i < sampleCount; i++) { const tail = i >= sampleRate * 1.95; const value = i < sampleRate / 2 || (i >= sampleRate * 1.5 && !tail) ? 0 : 0.6 * Math.sin(2 * Math.PI * (tail ? 440 : i < sampleRate ? 220 : 820) * i / sampleRate); wav.writeInt16LE(Math.round(value * 32767), 44 + i * 2); }
const moduleCode = `
import React,{useState} from 'react'; import {createRoot} from 'react-dom/client';
import {useTheme} from '/src/shared/lib/theme.ts';
import {StoryLipSyncControls} from '/src/domains/creator/planning/story-beats/StoryLipSyncControls.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import '/src/app/styles/globals.css'; import '/src/app/styles/design-themes.css'; import '/src/app/styles/unified-theme-contract.css';
const initial=createPlotrDocumentFromTemplate('lip-sync-browser','rofan');
const image={dataUrl:${JSON.stringify(`data:image/png;base64,${base.toString("base64")}`)},width:320,height:240,model:'actual-fixture-raster',prompt:'test',inputFingerprint:'test',createdAtIso:'2026-12-09T00:00:00.000Z'};
const fixture={useTheme};window.lipSyncFixture=fixture;
function App(){const [projectId,setProjectId]=useState('lip-sync-browser');fixture.setProjectId=setProjectId;
return React.createElement('main',{id:'test-root',className:'mx-auto grid min-w-0 max-w-3xl gap-4 p-4 text-fg [word-break:keep-all]'},React.createElement('h1',{className:'text-xl font-bold'},'실제 오디오 립싱크 검증'),React.createElement(StoryLipSyncControls,{document:{...initial,projectId,cuts:[{...initial.cuts[0],generatedImage:image}]}}));}
useTheme.getState().setPreference('dark');createRoot(document.getElementById('root')).render(React.createElement(App));
`;
const report = { scope: "실제 제품 콘티→립싱크 연결, 원본 PNG/WAV 해독, DSP 구간 편집, 브라우저 실제 WebM 인코딩. 외부 공급자·GPU 추론 호출 없음.", layouts: [], behavior: [], sourceAudio: null, media: null, errors: [], consoleErrors: [], externalRequests: [], failedRequests: [] };
await fs.mkdir(artifacts, { recursive: true }); await fs.writeFile(path.join(artifacts, "source.wav"), wav);
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
let server, browser;
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(root, "node_modules/.cache/lip-sync-browser-vite"), logLevel: "warn", server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } },
    plugins: [{ name: "audio-lip-sync-fixture", config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] }; }, resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return moduleCode; }, configureServer(vite) {
      vite.middlewares.use("/__lip-sync-fixture", async (_req, res, next) => {
        try { const html = await vite.transformIndexHtml("/__lip-sync-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>오디오 립싱크 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__audio-lip-sync-fixture"></script></body></html>'); res.setHeader("Content-Type", "text/html"); res.end(html); } catch (error) { next(error); }
      });
    } }],
  });
  await server.listen(); browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
  await context.addInitScript(() => localStorage.setItem("toonstudio-lang", "ko"));
  await context.route("**/*", async (route) => { const url = new URL(route.request().url()); if (url.origin !== origin || url.pathname.startsWith("/api/")) { report.externalRequests.push(url.origin + url.pathname); await route.abort(); } else await route.continue(); });
  const page = await context.newPage(); page.on("pageerror", (error) => report.errors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); }); page.on("requestfailed", (request) => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  await page.goto(`${origin}/__lip-sync-fixture`, { waitUntil: "networkidle", timeout: 90_000 });
  await page.getByRole("button", { name: "2D 립싱크 편집 열기", exact: true }).click(); await page.getByTestId("audio-lip-sync-panel").waitFor({ timeout: 90_000 }); console.log("립싱크 편집기 로드");
  await page.getByLabel("립싱크 기준 컷", { exact: true }).selectOption("");
  report.behavior.push({ action: "실제 컷 선택에서 직접 이미지 첨부로 전환", passed: await page.getByAltText("립싱크 기준 원본 이미지", { exact: true }).count() === 0 });
  const upload = async (label, name, mimeType, buffer) => { const input = page.getByLabel(label, { exact: true }); await input.setInputFiles({ name, mimeType, buffer }); await page.waitForFunction(() => !document.querySelector('[data-testid="audio-lip-sync-panel"] input[type=file]')?.disabled); };
  await upload("기준 이미지 교체", "base.png", "image/png", base);
  await upload("음성 파일 (최대 180초·24MiB)", "실제 파형.wav", "audio/wav", wav);
  for (const [shape, label] of [["closed", "닫힌 입 PNG (필수)"], ["open", "열린 입 PNG (필수)"], ["wide", "넓게 벌린 입 PNG (선택)"], ["round", "둥근 입 PNG (선택)"]]) await upload(label, `${shape}.png`, "image/png", mouths[shape]);
  report.sourceAudio = await page.evaluate(async () => {
    const element = document.querySelector("audio"); if (!element) throw new Error("원본 음성 플레이어가 없습니다.");
    const context = new AudioContext();
    try { const audio = await context.decodeAudioData(await (await fetch(element.src)).arrayBuffer()); const samples = audio.getChannelData(0); let energy = 0; const count = Math.round(audio.sampleRate * 0.05); for (const value of samples.subarray(samples.length - count)) energy += value ** 2; return { duration: audio.duration, channels: audio.numberOfChannels, tailRms: Math.sqrt(energy / count) }; }
    finally { await context.close(); }
  });
  console.log("실제 원본 파일 입력 완료");
  await page.getByLabel("미리보기 대사 자막 (선택)", { exact: true }).fill("직접 입력한 검증용 대사입니다.");
  await page.getByLabel("수정할 입모양", { exact: true }).selectOption("E"); await page.getByRole("button", { name: "선택 구간에 입모양 적용", exact: true }).click();
  await page.getByRole("button", { name: "오디오 포함 WebM 만들기", exact: true }).click();
  await page.getByRole("button", { name: "립싱크 WebM 다운로드", exact: true }).waitFor({ timeout: 30_000 });
  const downloadPromise = page.waitForEvent("download"); await page.getByRole("button", { name: "립싱크 WebM 다운로드", exact: true }).click();
  const download = await downloadPromise; const output = path.join(artifacts, `lip-sync-${caseLabel}.webm`); await download.saveAs(output);
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", output], { encoding: "utf8" }));
  const frames = [[0.25, [30, 200, 50]], [0.75, [220, 190, 30]], [1.25, [30, 60, 220]], [1.75, [220, 30, 30]]].map(([seconds, expected]) => {
    const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(seconds), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
    const offset = (156 * 320 + 160) * 3; const pixel = [...raw.subarray(offset, offset + 3)]; return { seconds, expected, pixel, passed: pixel.length === 3 && pixel.every((value, i) => Math.abs(value - expected[i]) <= 25) };
  });
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", output, "-vn", "-ar", "24000", "-ac", "1", "-f", "f32le", "pipe:1"]);
  const rms = [0.25, 0.75, 1.25, 1.75].map((time) => { let total = 0; const start = Math.floor((time - 0.05) * sampleRate); const count = 2400; for (let i = start; i < start + count; i++) total += pcm.readFloatLE(i * 4) ** 2; return Math.sqrt(total / count); });
  const decodedDuration = pcm.length / 4 / sampleRate; let tailEnergy = 0; let tailSamples = 0;
  for (let i = Math.round(2.005 * sampleRate); i < Math.round(2.025 * sampleRate) && i * 4 + 4 <= pcm.length; i++) { tailEnergy += pcm.readFloatLE(i * 4) ** 2; tailSamples++; }
  const tailRms = tailSamples ? Math.sqrt(tailEnergy / tailSamples) : 0;
  const duration = Number(probe.format.duration); const mediaPassed = probe.streams.some((stream) => stream.codec_type === "video" && stream.width === 320 && stream.height === 240) && probe.streams.some((stream) => stream.codec_type === "audio" && stream.channels === 1) && duration >= 2.12 && duration <= 2.2 && decodedDuration > 2.03 && tailRms > 0.2 && frames.every((frame) => frame.passed) && rms[0] < 0.01 && Math.abs(rms[1] - 0.6 / Math.sqrt(2)) < 0.04 && Math.abs(rms[2] - 0.6 / Math.sqrt(2)) < 0.04 && rms[3] < 0.01;
  report.media = { output, duration, decodedDuration, tailRms, codecs: probe.streams.map((stream) => ({ type: stream.codec_type, codec: stream.codec_name, sampleRate: stream.sample_rate, channels: stream.channels })), frames, rms, passed: mediaPassed }; console.log(`실제 WebM 영상·오디오 ${mediaPassed ? "PASS" : "FAIL"}`);
  const panel = page.locator("#test-root");
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) {
    if (mediaOnly || (selectedCase && selectedCase !== `${width}:${theme}`)) continue;
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 }); await page.evaluate((theme) => window.lipSyncFixture.useTheme.getState().setPreference(theme), theme); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
    const layout = await panel.evaluate((node) => {
      const visible = (element) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.display !== "none" && style.visibility !== "hidden"; };
      const controls = [...node.querySelectorAll("button,input,select,textarea,a[href]")].filter(visible);
      const touchFailures = controls.flatMap((element) => { const box = element.getBoundingClientRect(); return box.width < 44 || box.height < 44 ? [{ text: element.textContent || element.getAttribute("aria-label") || element.tagName, width: box.width, height: box.height }] : []; });
      const clipped = controls.flatMap((element) => { const box = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return box.left < parent.left - 0.5 || box.right > parent.right + 0.5 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
      const overlaps = []; for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) { const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect(); if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]); }
      const wordBreakFailures = [...node.querySelectorAll("p,label,h1,h3,legend,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName);
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, wordBreakFailures, brokenImages: [...document.images].filter((image) => image.naturalWidth === 0).length, controls: controls.length };
    });
    const axe = await new AxeBuilder({ page }).include("#test-root").withRules(["color-contrast", "label", "button-name"]).analyze();
    const incomplete = axe.incomplete.flatMap((entry) => entry.nodes.flatMap((node) => node.target)).filter((selector) => typeof selector === "string"); const pixelChecks = await measureStoryPixelContrast(page, incomplete);
    const passed = !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.wordBreakFailures.length && !layout.brokenImages && !axe.violations.length && pixelChecks.every((item) => item.passed);
    await page.evaluate(() => window.scrollTo(0, 0));
    const screenshot = path.join(artifacts, `lip-sync-${width}-${theme}.png`); await page.screenshot({ path: screenshot, fullPage: false }); report.layouts.push({ width, theme, ...layout, axeViolations: axe.violations, pixelChecks, screenshot, passed }); console.log(`립싱크 UI ${width}px ${theme}: ${passed ? "PASS" : "FAIL"}`);
  }
  await page.getByRole("button", { name: "오디오 포함 WebM 만들기", exact: true }).click(); await page.getByRole("button", { name: "중지 (Esc)", exact: true }).waitFor(); await page.keyboard.press("Escape"); await page.waitForTimeout(2300);
  report.behavior.push({ action: "실제 인코더 Esc 취소 뒤 다운로드 결과 없음", passed: await page.getByRole("button", { name: "립싱크 WebM 다운로드", exact: true }).count() === 0 });
  await page.getByRole("button", { name: "오디오 포함 WebM 만들기", exact: true }).click(); await page.getByRole("button", { name: "중지 (Esc)", exact: true }).waitFor(); await page.evaluate(() => window.lipSyncFixture.setProjectId("other-project")); await page.waitForTimeout(2300);
  report.behavior.push({ action: "프로젝트 전환 시 실제 인코더 중지와 오디오·결과 분리", passed: await page.getByRole("button", { name: "립싱크 WebM 다운로드", exact: true }).count() === 0 && await page.getByLabel("원본 음성 재생", { exact: true }).count() === 0 });
  report.passed = report.layouts.length === (mediaOnly ? 0 : selectedCase ? 1 : 6) && report.media.passed && report.layouts.every((row) => row.passed) && report.behavior.every((row) => row.passed) && !report.errors.length && !report.consoleErrors.length && !report.externalRequests.length && !report.failedRequests.length;
} catch (error) { report.errors.push(error instanceof Error ? error.stack : String(error)); report.passed = false; }
finally { await browser?.close(); await server?.close(); await fs.writeFile(reportPath, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify({ passed: report.passed, layouts: report.layouts.length, media: report.media, behavior: report.behavior, errors: report.errors, report: reportPath })); if (!report.passed) process.exitCode = 1;
