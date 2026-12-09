/** 실제 7개 출력 설정의 Canvas·WebCodecs·해독 PCM·원본 해시를 확인한다. 유료 공급자 호출은 없다. */
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { chromium } from "playwright";
import { createServer } from "vite";
import { assertCheck, createVideoProductionFixtures, hashFile, readPcm, signalStats, colorMatches, installMediaObservation } from "./generated-video-production-browser-fixtures.mjs";

const root = path.resolve(process.env.GENERATED_VIDEO_REPO_ROOT ?? fileURLToPath(new URL("..", import.meta.url)));
const directory = path.resolve(process.env.GENERATED_VIDEO_OUTPUT_ARTIFACTS ?? path.join(root, "../generated-video-output-evidence"));
const report = { scope: "실제 제품 Canvas compositor·WebCodecs WebM/Opus·Chromium/FFmpeg 해독. 운영 공급자·전체 Studio 화면 검증 제외.", paidProviderCalls: 0, outputs: [], errors: [], pageErrors: [], consoleErrors: [], httpFailures: [], failedRequests: [], localMediaCleanup: [], externalRequests: [], passed: false };
const presets = [undefined, ...["720p", "1080p"].flatMap((resolution) => ["16:9", "9:16", "1:1"].map((aspectRatio) => ({ mode: "preset", aspectRatio, resolution })))];
const frameFor = (value) => !value ? { width: 832, height: 480 } : { width: value.aspectRatio === "16:9" ? value.resolution === "720p" ? 1280 : 1920 : value.resolution === "720p" ? 720 : 1080, height: value.aspectRatio === "9:16" ? value.resolution === "720p" ? 1280 : 1920 : value.resolution === "720p" ? 720 : 1080 };
const sourcePaths = ["generated-video-export.ts", "generated-video-output.ts", "generated-video-composition.ts", "generated-video-edit.ts", "generated-video-media.ts", "generated-video-source-audio.ts", "generated-video-opus.ts", "generated-video-audio.ts", "generated-video-captions.ts"].map((name) => "apps/web/src/domains/creator/generative/" + name);
sourcePaths.push("scripts/generated-video-output-browser.mjs", "scripts/generated-video-production-browser-fixtures.mjs", "apps/web/src/domains/creator/studio-webcodecs-webm.ts");
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (name) => [name, await hashFile(path.join(root, name))])));
const fixturePath = "/__generated-video-output"; const sourcePath = "/__generated-video-output-source.webm"; const virtualId = "\0generated-video-output-fixture";
const moduleCode = `
import { exportGeneratedClips } from '/src/domains/creator/generative/generated-video-export.ts';
import { probeGeneratedVideo, openGeneratedVideo, seekGeneratedVideoFrame } from '/src/domains/creator/generative/generated-video-media.ts';
import { defaultGeneratedVideoEdit } from '/src/domains/creator/generative/generated-video-edit.ts';
import { createGeneratedVideoComposition, createGeneratedVideoCompositionRenderer } from '/src/domains/creator/generative/generated-video-composition.ts';
import { generatedVideoOutputFrame } from '/src/domains/creator/generative/generated-video-output.ts';
import { readGeneratedVideoSourceAudio } from '/src/domains/creator/generative/generated-video-source-audio.ts';
const digest=async blob=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
const write=async(name,blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());const parts=[];for(let at=0;at<bytes.length;at+=16384)parts.push(String.fromCharCode(...bytes.subarray(at,at+16384)));await window.writeOutputEvidence(name,btoa(parts.join('')));};
const sample=(canvas)=>{const context=canvas.getContext('2d');if(!context)throw new Error('Canvas2D 없음');return {center:[...context.getImageData(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1).data].slice(0,3),corner:[...context.getImageData(1,1,1,1).data].slice(0,3)};};
window.outputFixture={async run(settings,name){
 const response=await fetch('${sourcePath}');if(!response.ok)throw new Error('원본 HTTP 오류');const blob=await response.blob();const before=await digest(blob);const signal=new AbortController().signal;
 const source=await probeGeneratedVideo(blob,signal);const audio=await readGeneratedVideoSourceAudio(blob,signal);
 const clip={id:'output-original',name:'실제 RGB 원본',blob,caption:'',source,edit:{...defaultGeneratedVideoEdit(source.durationSec),endSec:1}};
 const outputFrame=generatedVideoOutputFrame(settings);const composition=createGeneratedVideoComposition([clip],settings);const canvas=document.getElementById('preview');
 const renderer=createGeneratedVideoCompositionRenderer(canvas,composition,{signal});let preview;
 try{await renderer.render(.5,signal);preview={width:canvas.width,height:canvas.height,...sample(canvas)};await new Promise((resolve,reject)=>canvas.toBlob(value=>value?write(name+'-preview.png',value).then(resolve,reject):reject(new Error('PNG 없음'))));}finally{renderer.dispose();}
 const progress=[];const result=await exportGeneratedClips([clip],signal,value=>progress.push(value),{format:'webm',outputSettings:settings,includeSourceAudio:true,sourceAudio:new Map([[blob,audio]])});
 await write(name+'.webm',result);const opened=await openGeneratedVideo(result,signal);let decoded;
 try{await seekGeneratedVideoFrame(opened.video,.5,signal);canvas.width=outputFrame.width;canvas.height=outputFrame.height;const context=canvas.getContext('2d');if(!context)throw new Error('Canvas2D 없음');context.drawImage(opened.video,0,0);decoded={...opened.source,...sample(canvas)};}finally{opened.dispose();}
 const context=new AudioContext({sampleRate:48000});let pcm;
 try{const buffer=await context.decodeAudioData(await result.arrayBuffer());const values=new Float32Array(buffer.length*buffer.numberOfChannels);for(let channel=0;channel<buffer.numberOfChannels;channel++){const data=buffer.getChannelData(channel);for(let frame=0;frame<buffer.length;frame++)values[frame*buffer.numberOfChannels+channel]=data[frame];}await write(name+'-chromium.f32le',new Blob([values.buffer]));pcm={frames:buffer.length,sampleRate:buffer.sampleRate,channels:buffer.numberOfChannels,durationSec:buffer.duration};}finally{await context.close();}
 canvas.width=0;canvas.height=0;return {settings:settings??{mode:'compatibility'},outputFrame,preview,decoded,pcm,sourceBefore:before,sourceAfter:await digest(blob),outputSha:await digest(result),bytes:result.size,progress};
}};
document.getElementById('status').textContent='제품 모듈 준비 완료';
`;
let server; let browser; let page; let temporary; let fixtures; let origin; const rawFailed = [];
await fs.mkdir(directory, { recursive: true });
assertCheck(!await fs.access(path.join(directory, "report.json")).then(() => true).catch(() => false), "이미 있는 보고서를 덮지 않습니다. 새 증거 폴더를 지정하세요.");
try {
  report.sourceSha256Before = await hashes(); report.head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fixtures = await createVideoProductionFixtures(root, path.join(directory, "fixtures")); report.fixtureHashes = fixtures.hashes;
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), "toonstudio-output-browser-"));
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(temporary, "vite-cache"), logLevel: "warn", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null, fs: { allow: [root, dependencies, temporary] } }, plugins: [{
    name: "generated-video-output-fixture",
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "@toonstudio/react-compiler-runtime-cjs"] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return moduleCode; },
    configureServer(vite) {
      vite.middlewares.use(sourcePath, async (_request, response, next) => { try { const bytes = await fs.readFile(fixtures.source); response.setHeader("content-type", "video/webm"); response.end(bytes); } catch (error) { next(error); } });
      vite.middlewares.use(fixturePath, async (_request, response, next) => { try { const html = await vite.transformIndexHtml(fixturePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>실제 영상 출력 크기 검증</title></head><body><p id="status">준비 중</p><canvas id="preview" style="max-width:100%;height:auto"></canvas><script type="module" src="/@id/__x00__generated-video-output-fixture"></script></body></html>'); response.setHeader("content-type", "text/html"); response.end(html); } catch (error) { next(error); } });
    },
  }] });
  await server.listen(); const address = server.httpServer?.address(); assertCheck(address && typeof address !== "string", "검증 서버 주소가 없습니다"); origin = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, ignoreDefaultArgs: ["--disable-dev-shm-usage"], args: ["--no-sandbox", "--disable-gpu", "--enable-automation"] });
  const context = await browser.newContext({ viewport: { width: 960, height: 720 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await context.addInitScript(installMediaObservation, origin);
  await context.route("**/*", async (route) => { const url = new URL(route.request().url()); if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; } await route.continue(); });
  page = await context.newPage();
  page.on("pageerror", (error) => report.pageErrors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("response", (response) => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on("requestfailed", (request) => rawFailed.push({ url: request.url(), error: request.failure()?.errorText }));
  await page.exposeFunction("writeOutputEvidence", async (name, base64) => { assertCheck(/^(compatibility|(?:720p|1080p)-(?:16-9|9-16|1-1))(?:-preview\.png|-chromium\.f32le|\.webm)$/u.test(name), "잘못된 산출물 이름입니다"); await fs.writeFile(path.join(directory, name), Buffer.from(base64, "base64")); });
  await page.goto(origin + fixturePath, { waitUntil: "domcontentloaded", timeout: 90_000 }); await page.waitForFunction(() => Boolean(window.outputFixture), undefined, { timeout: 90_000 });
  for (const settings of presets) {
    const name = settings ? settings.resolution + "-" + settings.aspectRatio.replace(":", "-") : "compatibility";
    const actual = await page.evaluate(({ settings, name }) => window.outputFixture.run(settings, name), { settings, name });
    const expected = frameFor(settings); const file = path.join(directory, name + ".webm");
    const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "format=duration:stream=codec_name,codec_type,width,height,r_frame_rate,nb_read_frames,sample_rate,channels", "-of", "json", file], { encoding: "utf8" }));
    const video = metadata.streams.find((entry) => entry.codec_type === "video"); const audio = metadata.streams.find((entry) => entry.codec_type === "audio");
    const ffmpegPcm = readPcm(file); const chromiumBytes = await fs.readFile(path.join(directory, name + "-chromium.f32le"));
    const chromiumPcm = { values: new Float32Array(chromiumBytes.buffer.slice(chromiumBytes.byteOffset, chromiumBytes.byteOffset + chromiumBytes.byteLength)), frames: chromiumBytes.length / 8, durationSec: chromiumBytes.length / 8 / 48000 };
    const bands = { ffmpeg: [signalStats(ffmpegPcm, .02, .2, [440, 660]), signalStats(ffmpegPcm, .8, .98, [440, 660])], chromium: [signalStats(chromiumPcm, .02, .2, [440, 660]), signalStats(chromiumPcm, .8, .98, [440, 660])] };
    const timing = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "json", file], { encoding: "utf8" })).packets;
    const output = { name, ...actual, expected, metadata, bands, packetTimes: timing.map((packet) => Number(packet.pts_time)), passed: false }; report.outputs.push(output);
    assertCheck(video?.width === expected.width && video?.height === expected.height && Number(video.nb_read_frames) === 24 && video.r_frame_rate === "24/1", "실제 출력 크기·프레임이 다릅니다", output);
    assertCheck(timing.length === 24 && timing.every((packet, index) => Math.abs(Number(packet.pts_time) - index / 24) < .0011), "24fps 출력 시간표가 다릅니다");
    assertCheck(actual.preview.width === expected.width && actual.preview.height === expected.height && actual.decoded.width === expected.width && actual.decoded.height === expected.height, "Canvas·실제 디코딩 크기가 다릅니다");
    for (const pixels of [actual.preview, actual.decoded]) assertCheck(colorMatches(pixels.center, [255, 0, 0]) && colorMatches(pixels.corner, [16, 21, 31], 12), "원본 중앙과 실제 여백이 다릅니다", pixels);
    assertCheck(audio?.codec_name === "opus" && Number(audio.sample_rate) === 48000 && audio.channels === 2 && actual.pcm.frames === 48000 && actual.pcm.channels === 2 && ffmpegPcm.frames === 48000, "실제 오디오 길이·채널이 다릅니다", { audio, pcm: actual.pcm, ffmpegFrames: ffmpegPcm.frames });
    for (const group of Object.values(bands)) for (const band of group) assertCheck(band[0].tones[0].amplitude > .15 && band[1].tones[1].amplitude > .15, "처음·끝 PCM에서 원본 좌우 소리가 유지되지 않았습니다", band);
    assertCheck(actual.sourceBefore === fixtures.hashes.source && actual.sourceAfter === actual.sourceBefore && actual.outputSha === await hashFile(file), "원본·다운로드 해시가 다릅니다");
    output.passed = true; console.log("실제 출력 " + name + " " + expected.width + "×" + expected.height + " PASS");
  }
  const media = await page.evaluate(() => ({ urls: window.videoProductionMedia.urls, events: window.videoProductionMedia.events }));
  for (const failure of rawFailed) {
    const lifecycle = media.urls[failure.url]; const events = media.events[failure.url] ?? [];
    if (failure.url.startsWith("blob:") && failure.error === "net::ERR_ABORTED" && lifecycle?.revoked && !events.some((event) => event.error)) report.localMediaCleanup.push({ ...failure, reason: "시험 완료 원본/출력의 소유 URL 해제", lifecycle });
    else report.failedRequests.push(failure);
  }
  assertCheck(!report.pageErrors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length, "브라우저·네트워크 오류가 있습니다", report);
  report.sourceSha256After = await hashes(); assertCheck(isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After), "검사 도중 제품 소스가 바뀌었습니다");
  report.sourcesUnchanged = true; report.passed = report.outputs.length === 7 && report.outputs.every((entry) => entry.passed);
} catch (error) { report.errors.push(error instanceof Error ? error.stack ?? error.message : String(error)); process.exitCode = 1; }
finally {
  if (browser) await browser.close(); if (server) await server.close(); if (temporary) await fs.rm(temporary, { recursive: true, force: true });
  report.completedAt = new Date().toISOString(); await fs.writeFile(path.join(directory, "report.json"), JSON.stringify(report, null, 2) + "\n"); console.log(JSON.stringify({ passed: report.passed, outputs: report.outputs.map(({ name, passed }) => ({ name, passed })), errors: report.errors }));
}
