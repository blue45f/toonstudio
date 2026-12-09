/** 실제 제품 영상 편집기·Opus/PCM·자막 검증. 전체 /studio/generate 라우트·유료 공급자 실행과 구분한다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const screen = process.env.GENERATED_VIDEO_SCREEN;
const screenMatch = screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
if (screen && !screenMatch) throw new Error("GENERATED_VIDEO_SCREEN은 375 또는 1440과 light/dark/contrast 조합이어야 합니다.");
const artifacts = path.resolve(process.env.GENERATED_VIDEO_AUDIO_ARTIFACTS ?? path.join(root, "../generated-video-audio-evidence"), screen ?? "media");
const port = Number(process.env.GENERATED_VIDEO_AUDIO_PORT ?? 4190);
const origin = `http://127.0.0.1:${port}`;
const virtualId = "\0generated-video-audio-browser-fixture";
const report = { scope: "실제 GeneratedClipEditor, 제품 CSS, 로컬 파일 해독·Opus 인코딩·공유 muxer. 전체 Studio route 검증 아님.", fixture: "외부 API 없이 직접 만든 RGB 영상, 서로 다른 시작/중간/끝 주파수의 실제 stereo WAV와 MP3.", paidProviderCalls: 0, media: [], layouts: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], releasedBlobRequests: [], completedMediaRangeRequests: [], externalRequests: [], apiRequests: [] };
await fs.mkdir(artifacts, { recursive: true });
const videoFile = path.join(artifacts, "source.webm");
const waveFile = path.join(artifacts, "dialogue.wav");
const effectWave = path.join(artifacts, "effect.wav");
const effectMp3 = path.join(artifacts, "effect.mp3");
execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=160x96:r=24:d=1", "-f", "lavfi", "-i", "color=c=green:s=160x96:r=24:d=1", "-f", "lavfi", "-i", "color=c=blue:s=160x96:r=24:d=1", "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-c:v", "libvpx-vp9", "-threads", "1", videoFile]);
function wave(seconds, sample) {
  const frames = Math.round(seconds * 48000); const data = Buffer.alloc(44 + frames * 4);
  data.write("RIFF"); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(48000, 24); data.writeUInt32LE(192000, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) for (let channel = 0; channel < 2; channel++) data.writeInt16LE(Math.round(sample(i / 48000, channel) * 32767), 44 + i * 4 + channel * 2);
  return data;
}
await fs.writeFile(waveFile, wave(3, (sec, channel) => {
  const hz = sec < 0.6 ? [440, 660][channel] : sec >= 1 && sec < 1.6 ? [880, 990][channel] : sec >= 2.75 ? [1320, 1760][channel] : 0;
  return hz ? Math.sin(2 * Math.PI * hz * sec) * 0.22 : 0;
}));
await fs.writeFile(effectWave, wave(1, (sec) => Math.sin(2 * Math.PI * 2220 * sec) * 0.2));
execFileSync("ffmpeg", ["-y", "-v", "error", "-i", effectWave, "-codec:a", "libmp3lame", "-b:a", "192k", effectMp3]);

const moduleCode = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {GeneratedClipEditor} from '/src/domains/creator/generative/GeneratedClipEditor.tsx';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
window.generatedAudioFixture={useTheme};
useTheme.getState().setPreference('light');
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'mx-auto min-w-0 max-w-4xl p-4'},React.createElement(GeneratedClipEditor)));
`;

function pcmStats(values, sampleRate = 48000) {
  const frames = values.length / 2;
  const signal = (channel, reverse = false) => {
    for (let step = 0; step < frames; step++) { const index = reverse ? frames - step - 1 : step; if (Math.abs(values[index * 2 + channel]) > 0.02) return index / sampleRate; }
    return null;
  };
  const bands = [{ start: 0.05, end: 0.3, frequencies: [440, 660] }, { start: 1.3, end: 1.5, frequencies: [880, 990] }, { start: 2.85, end: 2.99, frequencies: [1320, 1760] }].map(({ start, end, frequencies }) => ({ start, end, channels: frequencies.map((hz, channel) => {
    let sum = 0; let real = 0; let imaginary = 0; const begin = Math.ceil(start * sampleRate); const stop = Math.min(frames, Math.floor(end * sampleRate));
    for (let i = begin; i < stop; i++) { const value = values[i * 2 + channel]; sum += value * value; real += value * Math.cos(2 * Math.PI * hz * i / sampleRate); imaginary += value * Math.sin(2 * Math.PI * hz * i / sampleRate); }
    const count = stop - begin; const rms = Math.sqrt(sum / count); const toneAmplitude = Math.hypot(real, imaginary) * 2 / count;
    return { hz, rms, toneAmplitude, passed: rms > 0.1 && toneAmplitude > 0.15 && toneAmplitude < 0.3 };
  }) }));
  const firstSignal = [signal(0), signal(1)]; const lastSignal = [signal(0, true), signal(1, true)];
  return { sampleFrames: frames, durationSec: frames / sampleRate, firstSignal, lastSignal, bands, passed: Math.abs(frames / sampleRate - 3) <= 1 / sampleRate && firstSignal.every((sec) => sec !== null && sec < 0.004) && lastSignal.every((sec) => sec !== null && sec > 2.996) && bands.every((band) => band.channels.every((channel) => channel.passed)) };
}
function inspectMedia(filename, audioExpected) {
  const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type,sample_rate,channels,width,height,start_time", "-of", "json", filename], { encoding: "utf8" }));
  const packets = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,duration_time", "-of", "json", filename], { encoding: "utf8" })).packets;
  const audio = metadata.streams.find((stream) => stream.codec_type === "audio"); const video = metadata.streams.find((stream) => stream.codec_type === "video");
  const pcm = audio ? execFileSync("ffmpeg", ["-v", "error", "-i", filename, "-map", "0:a:0", "-f", "f32le", "-acodec", "pcm_f32le", "-ar", "48000", "-ac", "2", "-"], { maxBuffer: 4 * 1024 * 1024 }) : null;
  const samples = pcm ? Float32Array.from({ length: pcm.length / 4 }, (_, i) => pcm.readFloatLE(i * 4)) : null;
  const colors = [0.25, 1.5, 2.8].map((sec, index) => {
    const rgb = [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(sec), "-i", filename, "-frames:v", "1", "-vf", "crop=2:2:400:200", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1024 }).subarray(0, 3)];
    return { sec, rgb, passed: rgb[index] > 60 && rgb[index] > Math.max(...rgb.filter((_, at) => at !== index)) * 2 };
  });
  const captionFrames = [0.25, 1.5, 2.8].map((sec, index) => {
    const rgb = [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(sec), "-i", filename, "-frames:v", "1", "-vf", "crop=2:2:30:26", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1024 }).subarray(0, 3)];
    return { sec, rgb, passed: index === 1 ? Math.max(...rgb) < 10 : Math.max(...rgb) > 60 };
  });
  const pcmResult = samples ? pcmStats(samples) : null;
  const timing = packets.length === 72 && packets.every((packet, index) => Math.abs(Number(packet.pts_time) - index / 24) <= 0.0011);
  return { name: path.basename(filename), metadata, timing, colors, captionFrames, pcm: pcmResult, passed: timing && video?.width === 832 && video?.height === 480 && Math.abs(Number(metadata.format.duration) - 3) < 0.002 && Boolean(audio) === audioExpected && (!audioExpected || audio?.codec_name === (filename.endsWith(".mp4") ? "pcm_s16le" : "opus") && pcmResult?.passed) && colors.every((entry) => entry.passed) && captionFrames.every((entry) => entry.passed) };
}

process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
let server; let browser; let activePage; let closing = false;
const requestChecks = [];
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(root, "node_modules/.vite-generated-video-audio"), logLevel: "warn", server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } }, plugins: [{
    name: "generated-video-audio-browser-fixture",
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return moduleCode; },
    configureServer(vite) {
      vite.middlewares.use("/__video-audio-artifact/", async (req, res, next) => {
        const name = decodeURIComponent(req.url?.slice(1) ?? "");
        if (!/^[a-z0-9.-]+$/u.test(name)) { res.statusCode = 400; res.end(); return; }
        try { res.setHeader("Content-Type", name.endsWith(".mp4") ? "video/mp4" : name.endsWith(".wav") ? "audio/wav" : "video/webm"); res.end(await fs.readFile(path.join(artifacts, name))); } catch (error) { next(error); }
      });
      vite.middlewares.use("/__video-audio-fixture", async (_req, res, next) => {
        try { const html = await vite.transformIndexHtml("/__video-audio-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>영상 오디오 출력 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__generated-video-audio-browser-fixture"></script></body></html>'); res.setHeader("Content-Type", "text/html"); res.end(html); } catch (error) { next(error); }
      });
    },
  }] });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const width = Number(screenMatch?.[1] ?? 1440); const theme = screenMatch?.[2] ?? "light";
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: "reduce", locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
  await context.addInitScript((expected) => {
    if (location.origin !== expected) return;
    localStorage.setItem("toonstudio-lang", "ko");
    // 원래 함수를 그대로 호출하고 수명주기만 기록한다. 미디어 바이트·응답은 대체하지 않는다.
    window.generatedAudioObjectUrls = {};
    const create = URL.createObjectURL.bind(URL); const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => { const url = create(blob); window.generatedAudioObjectUrls[url] = { type: blob.type, size: blob.size, revoked: false }; return url; };
    URL.revokeObjectURL = (url) => { const entry = window.generatedAudioObjectUrls[url]; if (entry) entry.revoked = true; revoke(url); };
  }, origin);
  await context.route("**/*", async (route) => { const url = new URL(route.request().url()); if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; } if (url.pathname.startsWith("/api/")) { report.apiRequests.push(url.pathname); await route.abort("blockedbyclient"); return; } await route.continue(); });
  const page = await context.newPage(); activePage = page;
  page.on("pageerror", (error) => report.errors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("response", (response) => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on("requestfailed", (request) => {
    const entry = { url: request.url(), error: request.failure()?.errorText };
    const check = async () => {
      if (entry.url.startsWith("blob:") && entry.error === "net::ERR_ABORTED") {
        if (closing) { report.releasedBlobRequests.push({ ...entry, reason: "검증 종료 후 브라우저가 로컬 미디어 읽기를 해제함" }); return; }
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const observation = await page.evaluate((url) => ({ lifecycle: window.generatedAudioObjectUrls[url], references: [...document.querySelectorAll("audio,video,source,track,a[href]")].filter((element) => element.getAttribute("src") === url || element.getAttribute("href") === url || (element instanceof HTMLMediaElement && element.currentSrc === url)).map((element) => ({ tag: element.tagName, readyState: element instanceof HTMLMediaElement ? element.readyState : null, error: element instanceof HTMLMediaElement ? element.error?.code ?? null : null, duration: element instanceof HTMLMediaElement && Number.isFinite(element.duration) ? element.duration : null, currentSourceMatches: element instanceof HTMLMediaElement && element.currentSrc === url })) }), entry.url);
        if (!observation.references.length && observation.lifecycle?.revoked) { report.releasedBlobRequests.push({ ...entry, observation, reason: "제품의 revokeObjectURL을 관찰했고 현재 미디어·링크 DOM에도 남아 있지 않은 로컬 프리뷰 해제" }); return; }
        if (observation.lifecycle?.type === "audio/wav" && !observation.lifecycle.revoked && observation.references.some((reference) => reference.tag === "AUDIO" && reference.currentSourceMatches && reference.readyState === 4 && reference.error === null && reference.duration !== null && Math.abs(reference.duration - 3) <= 1 / 48000)) {
          report.completedMediaRangeRequests.push({ ...entry, observation, range: request.headers().range, expectedDurationSec: 3, reason: "같은 로컬 WAV가 예상 길이로 HAVE_ENOUGH_DATA에 도달했고 media.error가 없는 상태에서 브라우저가 프리로드 읽기를 종료함" }); return;
        }
        entry.observation = observation;
        entry.range = request.headers().range;
      }
      report.failedRequests.push(entry);
    };
    requestChecks.push(check().catch((error) => { report.failedRequests.push({ ...entry, classificationError: error.message }); }));
  });
  let downloadCount = 0; page.on("download", () => { downloadCount++; });
  await page.goto(`${origin}/__video-audio-fixture`, { waitUntil: "networkidle", timeout: 90000 });
  await page.getByTestId("generated-clip-editor").waitFor();
  report.capabilities = await page.evaluate(async () => {
    const video = document.createElement("video");
    const audioProbe = async (codec) => { try { return typeof AudioEncoder === "undefined" ? { supported: false, reason: "AudioEncoder unavailable" } : await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 }); } catch (error) { return { supported: false, reason: error.message }; } };
    const avc = [];
    for (const codec of ["avc1.640033", "avc1.640028", "avc1.4d0028", "avc1.42001f"]) { try { const config = { codec, width: 832, height: 480, framerate: 24, bitrate: 6000000, avc: { format: "avc" } }; avc.push(typeof VideoEncoder === "undefined" ? { codec, supported: false } : await VideoEncoder.isConfigSupported(config)); } catch (error) { avc.push({ codec, supported: false, reason: error.message }); } }
    return { canPlayPcmMp4: video.canPlayType('video/mp4; codecs="avc1.42001f,sowt"'), canPlayAacMp4: video.canPlayType('video/mp4; codecs="avc1.42001f,mp4a.40.2"'), opus: await audioProbe("opus"), aac: await audioProbe("mp4a.40.2"), avc };
  });
  await page.evaluate((value) => window.generatedAudioFixture.useTheme.getState().setPreference(value), theme);
  const panel = page.getByTestId("generated-clip-editor");
  await panel.getByLabel("편집할 영상 파일", { exact: true }).setInputFiles(videoFile);
  await panel.getByRole("status").filter({ hasText: "원본 영상을 가져왔어요" }).waitFor();
  await panel.getByLabel("대사·효과음 파일", { exact: true }).setInputFiles([waveFile, effectMp3]);
  await panel.getByRole("status").filter({ hasText: "오디오 원본을 가져왔어요" }).waitFor();
  const audioRows = page.getByTestId("generated-audio-track"); await audioRows.nth(1).waitFor();
  await audioRows.nth(1).getByLabel("영상 시작 위치 (초)", { exact: true }).fill("0.8");
  await audioRows.nth(1).getByLabel("오디오 원본 시작 (초)", { exact: true }).fill("0.2");
  await audioRows.nth(1).getByLabel("오디오 원본 끝 (초)", { exact: true }).fill("0.6");
  await audioRows.nth(1).getByLabel("음량 (배)", { exact: true }).fill("0.3");
  await audioRows.nth(1).getByRole("button", { name: "배치·음량 적용", exact: true }).click();
  await panel.getByRole("button", { name: "전체 자막 추가", exact: true }).click();
  await panel.getByLabel("자막 시작 (초)", { exact: true }).fill("0.5"); await panel.getByLabel("자막 끝 (초)", { exact: true }).fill("2.5");
  await panel.getByLabel("전체 자막 내용", { exact: true }).fill("구간을 가로지르는 대사와 효과음");
  await panel.getByRole("button", { name: "전체 자막 적용", exact: true }).click();
  await panel.getByRole("button", { name: "혼합 오디오 미리듣기", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "혼합 오디오를 준비했어요" }).waitFor();
  await panel.getByRole("button", { name: "첨부 오디오 포함: 끔", exact: true }).click();
  const saveDownload = async (control, filename, failOnAlert = false) => {
    const pending = page.waitForEvent("download", { timeout: 90000 }).then((value) => ({ value }));
    await control.click();
    const alert = failOnAlert ? panel.getByRole("alert").waitFor({ timeout: 90000 }).then(async () => ({ error: await panel.getByRole("alert").textContent() })).catch(() => ({ error: "다운로드 없이 출력이 종료됐습니다." })) : null;
    const result = alert ? await Promise.race([pending, alert]) : await pending;
    if ("error" in result) throw new Error(`제품 출력 오류: ${result.error}`);
    const filenamePath = path.join(artifacts, filename); await result.value.saveAs(filenamePath); if (await result.value.failure()) throw new Error("실제 다운로드가 실패했습니다."); return filenamePath;
  };
  if (screen) {
    await page.evaluate(() => document.fonts.ready);
    const layout = await panel.evaluate((node) => {
      const visible = (element) => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); return element.getClientRects().length > 0 && rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"; };
      const controls = [...node.querySelectorAll("button,input,textarea,select,a[href]")].filter(visible);
      const touchFailures = controls.flatMap((element) => { const rect = element.getBoundingClientRect(); return rect.width < 44 || rect.height < 44 ? [{ text: element.textContent || element.getAttribute("aria-label") || element.tagName, width: rect.width, height: rect.height }] : []; });
      const clipped = controls.flatMap((element) => { const rect = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return rect.left < parent.left - 0.5 || rect.right > parent.right + 0.5 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
      const overlaps = []; for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) { const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect(); if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]); }
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, brokenImages: [...document.images].filter((image) => image.naturalWidth === 0).map((image) => image.src), brokenVideos: [...node.querySelectorAll("video")].filter((video) => !video.videoWidth || video.error).map((video) => ({ error: video.error?.code })), wordBreakFailures: [...node.querySelectorAll("p,label,h2,h3,h4,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName), controls: controls.length };
    });
    const axe = await new AxeBuilder({ page }).include('[data-testid="generated-clip-editor"]').withRules(["color-contrast", "label", "button-name"]).analyze();
    const unresolved = axe.incomplete.flatMap((entry) => entry.nodes.map((node) => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
    const pixelChecks = await measureStoryPixelContrast(page, unresolved.flatMap((entry) => entry.target).filter((selector) => typeof selector === "string"));
    const row = { width, theme, ...layout, axeViolations: axe.violations, unresolved, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.brokenVideos.length && !layout.wordBreakFailures.length && !axe.violations.length && pixelChecks.every((entry) => entry.passed) };
    await panel.scrollIntoViewIfNeeded(); row.screenshot = path.join(artifacts, "editor.png"); await page.screenshot({ path: row.screenshot }); report.layouts.push(row);
    console.log(`오디오 편집 UI ${screen}: ${row.passed ? "PASS" : "FAIL"}`);
  } else {
    const hash = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
    report.originalVideoPreserved = await hash(await saveDownload(panel.getByRole("link", { name: "원본 다운로드", exact: true }), "original.webm")) === await hash(videoFile);
    report.originalWavePreserved = await hash(await saveDownload(audioRows.first().getByRole("link", { name: "오디오 원본 다운로드", exact: true }), "original.wav")) === await hash(waveFile);
    report.originalMp3Preserved = await hash(await saveDownload(audioRows.nth(1).getByRole("link", { name: "오디오 원본 다운로드", exact: true }), "original.mp3")) === await hash(effectMp3);
    const mixPath = await saveDownload(panel.getByRole("link", { name: "혼합 WAV 다운로드", exact: true }), "mix.wav");
    const mixPcm = execFileSync("ffmpeg", ["-v", "error", "-i", mixPath, "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", "48000", "-"], { maxBuffer: 4 * 1024 * 1024 }); report.mixPcm = pcmStats(Float32Array.from({ length: mixPcm.length / 4 }, (_, i) => mixPcm.readFloatLE(i * 4)));
    const webmButton = panel.getByRole("button", { name: "편집 영상 WebM 내보내기", exact: true });
    const webm = await saveDownload(webmButton, "audio-captions.webm", true); report.media.push(inspectMedia(webm, true));
    console.log(`Opus 출력 파일 검사: ${report.media.at(-1).passed ? "PASS" : "FAIL"}`);
    report.browserDecodedAudio = await page.evaluate(async () => {
      const context = new AudioContext({ sampleRate: 48000 });
      try { const data = await (await fetch('/__video-audio-artifact/audio-captions.webm')).arrayBuffer(); const audio = await context.decodeAudioData(data); const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
        const samples = []; for (const [index, channel] of channels.entries()) { let first = null; let last = null; for (let i = 0; i < channel.length; i++) if (Math.abs(channel[i]) > .02) { if (first === null) first = i / audio.sampleRate; last = i / audio.sampleRate; } let tail = 0; const begin = Math.round(2.95 * audio.sampleRate); for (let i = begin; i < channel.length; i++) tail += channel[i] * channel[i]; samples.push({ channel: index, first, last, tailRms: Math.sqrt(tail / (channel.length - begin)) }); }
        return { channels: audio.numberOfChannels, sampleRate: audio.sampleRate, frames: audio.length, duration: audio.duration, samples, passed: audio.numberOfChannels === 2 && audio.sampleRate === 48000 && Math.abs(audio.duration - 3) <= 1 / 48000 && samples.every((sample) => sample.first !== null && sample.first < .004 && sample.last !== null && sample.last > 2.996 && sample.tailRms > .1) };
      } finally { await context.close(); }
    });
    const preview = panel.getByLabel("다운로드한 편집 영상 재생", { exact: true }); await preview.waitFor();
    await preview.evaluate(async (video) => { await video.play(); }); await page.waitForTimeout(300);
    report.actualOutputPlayback = await preview.evaluate((video) => { video.pause(); return { currentTime: video.currentTime, error: video.error?.message ?? null, passed: video.currentTime > 0.1 && !video.error }; });
    // 20ms와 24fps 모두에 맞지 않는 편집 길이: 마지막 패킷을 표본 단위로 확인한다.
    const sourceRange = page.getByTestId("generated-video-segment");
    await audioRows.first().getByLabel("오디오 원본 끝 (초)", { exact: true }).fill("2.916667"); await audioRows.first().getByRole("button", { name: "배치·음량 적용", exact: true }).click();
    await sourceRange.getByLabel("끝 (초)", { exact: true }).fill("2.9"); await sourceRange.getByRole("button", { name: "구간·속도 적용", exact: true }).click();
    const fractionalPath = await saveDownload(webmButton, "fractional-audio.webm", true);
    const fractionalPcm = execFileSync("ffmpeg", ["-v", "error", "-i", fractionalPath, "-map", "0:a:0", "-f", "f32le", "-acodec", "pcm_f32le", "-ar", "48000", "-ac", "2", "-"], { maxBuffer: 4 * 1024 * 1024 });
    const fractionalFrames = fractionalPcm.length / 8; const expectedFrames = Math.ceil(2.916667 * 48000 - .000001);
    const tailRms = [0, 1].map((channel) => { let sum = 0; const start = Math.max(0, fractionalFrames - 2400); for (let i = start; i < fractionalFrames; i++) sum += fractionalPcm.readFloatLE(i * 8 + channel * 4) ** 2; return Math.sqrt(sum / (fractionalFrames - start)); });
    const fractionalBrowser = await page.evaluate(async () => {
      const context = new AudioContext({ sampleRate: 48000 });
      try { const audio = await context.decodeAudioData(await (await fetch('/__video-audio-artifact/fractional-audio.webm')).arrayBuffer());
        return { sampleFrames: audio.length, durationSec: audio.duration, channels: audio.numberOfChannels, sampleRate: audio.sampleRate };
      } finally { await context.close(); }
    });
    report.fractionalAudio = { requestedEditSec: 2.9, frameRoundedSec: 2.916667, expectedFrames, actualFrames: fractionalFrames, tailRms, browser: fractionalBrowser, passed: fractionalFrames === expectedFrames && fractionalBrowser.sampleFrames === expectedFrames && fractionalBrowser.channels === 2 && tailRms.every((rms) => rms > .1) };
    await sourceRange.getByLabel("끝 (초)", { exact: true }).fill("3"); await sourceRange.getByRole("button", { name: "구간·속도 적용", exact: true }).click();
    await audioRows.first().getByLabel("오디오 원본 끝 (초)", { exact: true }).fill("3"); await audioRows.first().getByRole("button", { name: "배치·음량 적용", exact: true }).click();
    const beforeUnsupported = downloadCount;
    await page.evaluate(() => { window.generatedAudioFixture.audioEncoder = window.AudioEncoder; window.AudioEncoder = undefined; });
    await webmButton.click(); await panel.getByRole("alert").filter({ hasText: "Opus 오디오 출력을 지원하지" }).waitFor();
    report.audioUnsupportedExplicit = downloadCount === beforeUnsupported && await panel.getByRole("button", { name: "첨부 오디오 포함: 켬", exact: true }).getAttribute("aria-pressed") === "true" && await audioRows.count() === 2;
    await page.evaluate(() => { window.AudioEncoder = window.generatedAudioFixture.audioEncoder; });
    const mp4Button = panel.getByRole("button", { name: "편집 영상 MP4 내보내기", exact: true });
    const tryMp4 = async (hasAudio) => {
      const download = page.waitForEvent("download", { timeout: 60000 }).then((value) => ({ kind: "download", value })).catch(() => null);
      await mp4Button.click();
      const error = panel.getByRole("alert").filter({ hasText: /MP4|PCM\(sowt\)/u }).waitFor({ timeout: 60000 }).then(async () => ({ kind: "unsupported", text: await panel.getByRole("alert").textContent() })).catch(() => null);
      const result = await Promise.race([download, error]); if (!result) throw new Error("MP4 출력이나 명시적 미지원 응답을 받지 못했습니다.");
      if (result.kind === "download") { const filename = path.join(artifacts, hasAudio ? "audio.mp4" : "silent.mp4"); await result.value.saveAs(filename); return { ...inspectMedia(filename, hasAudio), supported: true }; }
      return { supported: false, explicit: true, reason: result.text, originalsPreserved: await audioRows.count() === 2 && await panel.getByRole("link", { name: "원본 다운로드", exact: true }).count() === 1, passed: true };
    };
    report.mp4WithAudio = await tryMp4(true);
    await panel.getByRole("button", { name: "첨부 오디오 포함: 켬", exact: true }).click(); report.mp4Silent = await tryMp4(false);
    await panel.getByRole("button", { name: "첨부 오디오 포함: 끔", exact: true }).click();
    const segment = page.getByTestId("generated-video-segment"); await segment.getByLabel("속도 (배)", { exact: true }).fill("0.25"); await segment.getByRole("button", { name: "구간·속도 적용", exact: true }).click();
    const beforeCancel = downloadCount; await webmButton.click(); await panel.getByRole("button", { name: "영상 작업 취소", exact: true }).click(); await page.waitForTimeout(1200);
    report.cancelWithoutLateDownload = downloadCount === beforeCancel && await audioRows.count() === 2 && await panel.getByRole("status").filter({ hasText: "작업을 취소했어요" }).isVisible();
    console.log(`실제 Opus/오디오/자막: ${report.media.every((entry) => entry.passed) && report.browserDecodedAudio.passed ? "PASS" : "FAIL"}`);
  }
} catch (error) {
  report.errors.push(error.stack ?? String(error));
  if (activePage && !activePage.isClosed()) {
    try { await fs.writeFile(path.join(artifacts, "failure-body.txt"), await activePage.locator("body").innerText({ timeout: 3000 })); await activePage.screenshot({ path: path.join(artifacts, "failure.png"), timeout: 3000 }); } catch (snapshotError) { report.snapshotError = snapshotError.message; }
  }
}
finally {
  await Promise.all(requestChecks); closing = true;
  if (browser) await browser.close(); if (server) await server.close();
  report.passed = !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length && !report.apiRequests.length && (screen ? report.layouts.length === 1 && report.layouts.every((row) => row.passed) : report.media.length > 0 && report.media.every((entry) => entry.passed) && report.mixPcm?.passed && report.browserDecodedAudio?.passed && report.actualOutputPlayback?.passed && report.fractionalAudio?.passed && report.originalVideoPreserved && report.originalWavePreserved && report.originalMp3Preserved && report.audioUnsupportedExplicit && report.mp4WithAudio?.passed && report.mp4Silent?.passed && report.cancelWithoutLateDownload);
  await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, artifacts, errors: report.errors, consoleErrors: report.consoleErrors })); if (!report.passed) process.exitCode = 1;
}
