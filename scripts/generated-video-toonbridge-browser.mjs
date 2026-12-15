/** 실제 제품 모듈 → PCM MP4 → 기존 ToonBridge HTTP/FFmpeg → AAC MP4 검증. 전체 Studio UI/유료 공급자 검증은 아니다. */
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createServer as createPortReservation } from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

if (!process.argv.includes("--run")) throw new Error("실제 로컬 실행기를 시작하는 검사입니다. --run으로 실행하세요.");
const root = path.resolve(process.env.GENERATED_VIDEO_REPO_ROOT ?? fileURLToPath(new URL("..", import.meta.url)));
const runLabel = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
const directory = path.resolve(process.env.GENERATED_VIDEO_TOONBRIDGE_ARTIFACTS ?? path.join(root, "../generated-video-toonbridge-evidence", runLabel));
const require = createRequire(path.join(root, "package.json"));
const { chromium } = require("playwright");
const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
const { wave, hashFile, assertCheck, signalStats, colorMatches, installMediaObservation } = await import(pathToFileURL(path.join(root, "scripts/generated-video-production-browser-fixtures.mjs")).href);
const { buildCommandPlan } = await import(pathToFileURL(path.join(root, "tools/toonbridge/command-plans.mjs")).href);
const fixturePath = "/__generated-video-toonbridge"; const sourcePath = "/__generated-video-toonbridge-source.webm";
const virtualId = "\0generated-video-toonbridge-fixture"; const projectId = "toonbridge-browser-project";
const report = {
  scope: "실제 exportGeneratedClips·원본 오디오 해독·PCM MP4·sessionStorage 연결 설정·기존 ToonBridge 인증/업로드/영수증/다운로드·실제 FFmpeg AAC·Chromium 해독 검증. 전체 Studio 라우트와 편집기 UI 게이트는 포함하지 않음.",
  fixture: "실제 3초 RGB/48kHz stereo Opus WebM. 좌우 주파수가 다른 처음/중간/끝 신호. client·decoder·FFmpeg·HTTP 응답 대역은 사용하지 않음.",
  paidProviderCalls: 0, stages: [], errors: [], pageErrors: [], consoleErrors: [], httpFailures: [], failedRequests: [], completedLocalMediaRequests: [], externalRequests: [], unexpectedApiRequests: [], bridgeRequests: [], bridgeResponses: [], cleanup: {}, passed: false,
};
const sourcePaths = [
  "apps/web/src/domains/creator/generative/generated-video-export.ts", "apps/web/src/domains/creator/generative/generated-video-source-audio.ts",
  "apps/web/src/domains/creator/generative/generated-video-audio.ts", "apps/web/src/domains/creator/generative/generated-video-composition.ts",
  "apps/web/src/domains/creator/generative/generated-video-edit.ts", "apps/web/src/domains/creator/generative/generated-video-media.ts",
  "apps/web/src/domains/creator/generative/generated-video-toonbridge.ts", "apps/web/src/domains/creator/toolchain/studio-toonbridge-client.ts",
  "apps/web/src/domains/creator/toolchain/studio-production-jobs.ts", "apps/web/src/domains/creator/export/studio-webcodecs-mp4-export.ts",
  "apps/web/src/domains/creator/timeline/webcodecs-mp4.ts", "tools/toonbridge/server.mjs", "tools/toonbridge/catalog.mjs",
  "tools/toonbridge/command-plans.mjs", "tools/toonbridge/file-integrity.mjs", "tools/toonbridge/job-receipts.mjs", "config/studio-production-toolchain.json",
];
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (name) => [name, await hashFile(path.join(root, name))])));
const stage = (name, details = {}) => { report.stages.push({ name, passed: true, ...details }); console.log(`ToonBridge 실제 검증: ${name} PASS`); };
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const sha = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
async function resolveBinary(name) {
  const explicit = name === "ffmpeg" ? process.env.GENERATED_VIDEO_FFMPEG : process.env.GENERATED_VIDEO_FFPROBE;
  for (const candidate of explicit ? [explicit] : (process.env.PATH ?? "").split(path.delimiter).map((entry) => path.join(entry, name))) {
    try { await fs.access(candidate, fsConstants.X_OK); return await fs.realpath(candidate); } catch { /* 다음 실제 실행 파일 경로를 확인한다. */ }
  }
  throw new Error(`${name} 실행 파일이 없습니다.`);
}
async function freePort() {
  const reservation = createPortReservation(); await new Promise((resolve, reject) => { reservation.once("error", reject); reservation.listen(0, "127.0.0.1", resolve); });
  const address = reservation.address(); assertCheck(address && typeof address !== "string", "loopback 포트를 얻지 못했습니다");
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve())); return address.port;
}
const moduleCode = `
import {exportGeneratedClips} from '/src/domains/creator/generative/generated-video-export.ts';
import {defaultGeneratedVideoEdit} from '/src/domains/creator/generative/generated-video-edit.ts';
import {readGeneratedVideoSourceAudio,inspectGeneratedVideoSourceAudio} from '/src/domains/creator/generative/generated-video-source-audio.ts';
import {transcodeGeneratedVideoToonBridge} from '/src/domains/creator/generative/generated-video-toonbridge.ts';
import {saveStudioToonBridgeSettings,loadStudioToonBridgeSettings,clearStudioToonBridgeSettings} from '/src/domains/creator/toolchain/studio-toonbridge-client.ts';
let source; let intermediate;
const digest=async blob=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
async function writeBlob(name,blob){const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';for(let at=0;at<bytes.length;at+=16384)binary+=String.fromCharCode(...bytes.subarray(at,at+16384));await window.writeToonBridgeEvidence(name,btoa(binary));}
async function inspectPcm(blob){
 const context=new AudioContext({sampleRate:48000});
 try{
  const buffer=await context.decodeAudioData(await blob.arrayBuffer());const channels=Array.from({length:buffer.numberOfChannels},(_,index)=>buffer.getChannelData(index));
  const values=new Float32Array(buffer.length*channels.length);for(let i=0;i<buffer.length;i++)for(let channel=0;channel<channels.length;channel++)values[i*channels.length+channel]=channels[channel][i];
  await writeBlob('chromium-aac.f32le',new Blob([values.buffer]));
  return {sampleFrames:buffer.length,sampleRate:buffer.sampleRate,channels:buffer.numberOfChannels,durationSec:buffer.duration,firstSamples:channels.map(channel=>Array.from(channel.subarray(0,12))),lastSourceSamples:channels.map(channel=>Array.from(channel.subarray(143988,144000)))};
 }finally{if(context.state!=='closed')await context.close();}
}
async function videoPixels(blob){
 const url=URL.createObjectURL(blob);const video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';document.body.append(video);
 const wait=(event,trigger)=>new Promise((resolve,reject)=>{let done=false;const finish=error=>{if(done)return;done=true;clearTimeout(timer);video.removeEventListener(event,ready);video.removeEventListener('error',failed);error?reject(error):resolve();};const ready=()=>finish();const failed=()=>finish(new Error(video.error?.message||'영상 해독 오류'));const timer=setTimeout(()=>finish(new Error('영상 이벤트 시간 초과: '+event)),20000);video.addEventListener(event,ready,{once:true});video.addEventListener('error',failed,{once:true});trigger();});
 try{
  await wait('loadeddata',()=>{video.src=url;});const canvas=document.createElement('canvas');canvas.width=832;canvas.height=480;const context=canvas.getContext('2d');if(!context)throw new Error('Canvas2D 없음');const frames=[];
  for(const timeSec of [.25,1.5,2.9]){await wait('seeked',()=>{video.currentTime=timeSec;});context.drawImage(video,0,0,832,480);frames.push({timeSec,rgb:[...context.getImageData(416,240,1,1).data].slice(0,3)});}
  await wait('seeked',()=>{video.currentTime=0;});await video.play();await new Promise((resolve,reject)=>{const until=performance.now()+5000;const poll=()=>video.error?reject(new Error(video.error.message)):video.currentTime>.1?resolve():performance.now()>until?reject(new Error('HTMLVideo 재생 지연')):setTimeout(poll,20);poll();});
  return {durationSec:video.duration,width:video.videoWidth,height:video.videoHeight,currentTime:video.currentTime,frames,error:video.error?.code??null};
 }finally{video.pause();video.removeAttribute('src');video.load();video.remove();URL.revokeObjectURL(url);}
}
window.toonBridgeFixture={
 async run({baseUrl,token,projectId,sourcePath}){
  saveStudioToonBridgeSettings({baseUrl,token});const loaded=loadStudioToonBridgeSettings();if(loaded?.baseUrl!==baseUrl||loaded?.token!==token)throw new Error('실제 연결 설정 roundtrip 실패');
  const response=await fetch(sourcePath);if(!response.ok)throw new Error('실제 source fixture HTTP 오류');source=await response.blob();const sourceBefore=await digest(source);
  const sourceAudio=await readGeneratedVideoSourceAudio(source,new AbortController().signal);
  const sourceInfo={sampleRate:sourceAudio.sampleRate,channels:sourceAudio.channels.length,durationSec:sourceAudio.durationSec,timelineStartSec:sourceAudio.timelineStartSec};
  const progress=[];const bridgeProgress=[];let clipped=-1;
  intermediate=await exportGeneratedClips([{id:'source-fixture',name:'RGB stereo source',blob:source,caption:'',edit:defaultGeneratedVideoEdit(3)}],new AbortController().signal,value=>progress.push(value),{format:'mp4',includeSourceAudio:true,mp4AudioEncoding:'pcm',sourceAudio:new Map([[source,sourceAudio]]),onAudioMixed:value=>{clipped=value;}});
  await writeBlob('browser-input-pcm.mp4',intermediate);
  const inputSha=await digest(intermediate);const originalTiming=inspectGeneratedVideoSourceAudio(new Uint8Array(await intermediate.arrayBuffer()),'video/mp4',{maxBytes:256*1024*1024,maxDurationSec:240});
  const output=await transcodeGeneratedVideoToonBridge(intermediate,projectId,new AbortController().signal,value=>bridgeProgress.push(value));
  await writeBlob('browser-output-aac.mp4',output);
  const outputSha=await digest(output);const outputTiming=inspectGeneratedVideoSourceAudio(new Uint8Array(await output.arrayBuffer()),'video/mp4',{maxBytes:256*1024*1024,maxDurationSec:240});
  const decoded=await inspectPcm(output);const video=await videoPixels(output);
  return {settings:{baseUrl:loaded.baseUrl,tokenRoundtrip:true},sourceBefore,sourceAfter:await digest(source),intermediateBefore:inputSha,intermediateAfter:await digest(intermediate),outputSha,sourceInfo,originalTiming,outputTiming,clipped,progress,bridgeProgress,decoded,video};
 },
 async cancelAfterStart(projectId){
  if(!intermediate)throw new Error('실제 중간 원본이 없습니다');const controller=new AbortController();const before=await digest(intermediate);const progress=[];
  try{const output=await transcodeGeneratedVideoToonBridge(intermediate,projectId,controller.signal,value=>{progress.push(value);if(value>0&&value<1)controller.abort();});return {returned:true,bytes:output.size,progress,aborted:controller.signal.aborted,before,after:await digest(intermediate)};}
  catch(error){return {returned:false,name:error?.name,message:error?.message,progress,aborted:controller.signal.aborted,before,after:await digest(intermediate)};}
 },
 clearSettings(){clearStudioToonBridgeSettings();return loadStudioToonBridgeSettings()===null;}
};
document.getElementById('status').textContent='실제 제품 모듈 준비 완료';
`;

let server; let browser; let page; let runner; let runnerExited; let runnerFailure; let ownedTemp; let origin; let runnerOrigin; let runnerEnvironment;
let cleanupPromise; let runnerLog = ""; const pendingNetwork = []; const rawFailures = [];
function rememberRunnerLog(chunk) { runnerLog = (runnerLog + chunk.toString()).slice(-256 * 1024); }
async function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    try {
      if (page && !page.isClosed()) {
        report.mediaObservation = await page.evaluate(() => ({ urls: window.videoProductionMedia?.urls ?? {}, events: window.toonBridgeMediaEvents ?? {} }));
        report.cleanup.settingsCleared = await page.evaluate(() => window.toonBridgeFixture?.clearSettings() ?? true);
      }
    } catch (error) { report.cleanup.settingsClearError = String(error); }
    try { if (browser) await browser.close(); report.cleanup.browserClosed = true; } catch (error) { report.cleanup.browserCloseError = String(error); }
    try { if (server) await server.close(); report.cleanup.viteClosed = true; } catch (error) { report.cleanup.viteCloseError = String(error); }
    if (runner?.pid && runner.exitCode === null && runner.signalCode === null) {
      const kill = (signal) => { try { if (process.platform !== "win32") process.kill(-runner.pid, signal); else runner.kill(signal); } catch (error) { if (error.code !== "ESRCH") throw error; } };
      kill("SIGTERM"); if (!await Promise.race([runnerExited.then(() => true), sleep(5000).then(() => false)])) kill("SIGKILL");
      await Promise.race([runnerExited, sleep(2000)]);
    }
    report.cleanup.runnerClosed = !runner?.pid || runner.exitCode !== null || runner.signalCode !== null;
    if (ownedTemp && report.cleanup.runnerClosed && report.cleanup.viteClosed) { await fs.rm(ownedTemp, { recursive: true, force: true }); report.cleanup.temporaryDataRemoved = true; }
    await fs.writeFile(path.join(directory, "runner.log"), runnerLog, { mode: 0o600 });
  })();
  return cleanupPromise;
}
async function runnerFetch(route, options = {}) {
  return fetch(runnerOrigin + route, { ...options, headers: { Origin: origin, authorization: `Bearer ${runnerEnvironment.TOONBRIDGE_TOKEN}`, "x-toonbridge-version": "2", ...options.headers }, signal: AbortSignal.timeout(10000) });
}
async function startRunner(port, token, ffmpeg) {
  runnerOrigin = `http://127.0.0.1:${port}`;
  runnerEnvironment = { PATH: process.env.PATH ?? "", LANG: process.env.LANG ?? "C.UTF-8", LC_ALL: process.env.LC_ALL ?? "C.UTF-8", TOONBRIDGE_HOST: "127.0.0.1", TOONBRIDGE_PORT: String(port), TOONBRIDGE_TOKEN: token, TOONBRIDGE_ALLOWED_ORIGINS: origin, TOONBRIDGE_DATA_DIR: path.join(ownedTemp, "runner-data"), TOONBRIDGE_MAX_ACTIVE_JOBS: "1", TOONBRIDGE_TOOL_FFMPEG_BIN: ffmpeg };
  runner = spawn(process.execPath, [path.join(root, "tools/toonbridge/server.mjs")], { cwd: root, env: runnerEnvironment, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
  runnerExited = new Promise((resolve) => { runner.once("exit", (code, signal) => resolve({ code, signal })); runner.once("error", (error) => { runnerFailure = error; resolve({ error: error.message }); }); });
  runner.stdout.on("data", rememberRunnerLog); runner.stderr.on("data", rememberRunnerLog);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (runnerFailure || runner.exitCode !== null || runner.signalCode !== null) throw new Error(`실행기가 준비 전에 종료됐습니다: ${runnerFailure?.message ?? runnerLog}`);
    try { const response = await runnerFetch("/v2/status"); if (response.ok) { report.runnerInitial = await response.json(); return; } } catch { /* socket 준비를 잠깐 기다린다. */ }
    await sleep(100);
  }
  throw new Error("실제 ToonBridge 실행기가 준비되지 않았습니다");
}
function sourceFrequencies(time, channel) { return [[440, 660], [880, 990], [1320, 1760]][Math.min(2, Math.floor(time))][channel]; }
async function prepareFixture(ffmpeg) {
  const sourceWave = path.join(directory, "source.wav"); const sourceVideo = path.join(directory, "source.webm");
  await fs.writeFile(sourceWave, wave(3, (time, channel) => Math.sin(2 * Math.PI * sourceFrequencies(time, channel) * time) * .22));
  const args = ["-y", "-v", "error"];
  for (const color of ["0xFF0000", "0x00FF00", "0x0000FF"]) args.push("-f", "lavfi", "-i", `color=c=${color}:s=160x96:r=24:d=1`);
  args.push("-i", sourceWave, "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-map", "3:a:0", "-c:v", "libvpx-vp9", "-g", "1", "-pix_fmt", "yuv420p", "-threads", "1", "-c:a", "libopus", "-b:a", "192k", "-frame_duration", "20", "-cluster_time_limit", "100", "-t", "3", sourceVideo);
  execFileSync(ffmpeg, args, { timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
  return { sourceWave, sourceVideo, sourceHash: await hashFile(sourceVideo), waveHash: await hashFile(sourceWave) };
}
function pcmFromBytes(bytes) { const values = Float32Array.from({ length: bytes.length / 4 }, (_, index) => bytes.readFloatLE(index * 4)); return { values, frames: values.length / 2, durationSec: values.length / 2 / 48000 }; }
function readPcm(filename, ffmpeg) { return pcmFromBytes(execFileSync(ffmpeg, ["-v", "error", "-i", filename, "-map", "0:a:0", "-f", "f32le", "-acodec", "pcm_f32le", "-ar", "48000", "-ac", "2", "-"], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 })); }
function tailAndTones(pcm) {
  const used = Math.min(144000, pcm.frames); const endpoints = [0, 1].map((channel) => {
    let first = null; let last = null;
    for (let frame = 0; frame < used; frame++) { const value = pcm.values[frame * 2 + channel]; assertCheck(Number.isFinite(value), "해독 PCM에 NaN/Infinity가 있습니다"); if (Math.abs(value) > .02) { first ??= frame; last = frame; } }
    return { channel, firstFrame: first, lastSourceFrame: last, firstSec: first === null ? null : first / 48000, lastSourceSec: last === null ? null : last / 48000 };
  });
  const bands = [[.05, .25, [440, 660]], [1.2, 1.4, [880, 990]], [2.85, 2.99, [1320, 1760]]].map(([start, end, frequencies]) => ({ start, end, frequencies, channels: signalStats(pcm, start, end, frequencies) }));
  const tail = signalStats(pcm, 2.995, 3, [1320, 1760]);
  const passed = pcm.frames >= 144000 && pcm.frames <= 145120 && endpoints.every((point) => point.firstFrame !== null && point.firstFrame <= 192 && point.lastSourceFrame >= 143904)
    && bands.every((band) => band.channels.every((channel, index) => channel.rms > .1 && channel.tones[index].amplitude > .15 && channel.tones[index].amplitude < .3))
    && tail.every((channel) => channel.rms > .09);
  return { sampleFrames: pcm.frames, durationSec: pcm.durationSec, endpoints, bands, last5ms: tail, passed };
}
function compareAudio(actual, reference) {
  const windows = [[2400, 7200], [57600, 62400], [136800, 143904]]; let best = null;
  for (let lag = -96; lag <= 96; lag++) {
    let cross = 0; let aa = 0; let bb = 0;
    for (const [start, end] of windows) for (let frame = start; frame < end; frame++) for (let channel = 0; channel < 2; channel++) {
      const a = actual.values[(frame + lag) * 2 + channel]; const b = reference.values[frame * 2 + channel]; cross += a * b; aa += a * a; bb += b * b;
    }
    const correlation = cross / Math.sqrt(aa * bb); if (!best || correlation > best.correlation) best = { lagFrames: lag, lagSec: lag / 48000, correlation, rmsRatio: Math.sqrt(aa / bb) };
  }
  return { ...best, passed: Boolean(best) && Math.abs(best.lagFrames) <= 48 && best.correlation > .98 && best.rmsRatio > .8 && best.rmsRatio < 1.2 };
}
function inspectFile(filename, ffmpeg, ffprobe, codec) {
  const metadata = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-count_frames", "-show_entries", "format=duration:stream=index,codec_name,codec_type,profile,sample_rate,channels,width,height,start_time,duration,duration_ts,time_base,avg_frame_rate,nb_read_frames", "-of", "json", filename], { encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1024 * 1024 }));
  const frames = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_frames", "-show_entries", "frame=best_effort_timestamp_time", "-of", "json", filename], { encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1024 * 1024 })).frames;
  const video = metadata.streams.find((entry) => entry.codec_type === "video"); const audio = metadata.streams.find((entry) => entry.codec_type === "audio");
  const pixels = [.25, 1.5, 2.9].map((timeSec, index) => {
    const rgb = [...execFileSync(ffmpeg, ["-v", "error", "-ss", String(timeSec), "-i", filename, "-frames:v", "1", "-vf", "crop=2:2:416:240", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { timeout: 30000, maxBuffer: 4096 }).subarray(0, 3)];
    return { timeSec, rgb, passed: colorMatches(rgb, index === 0 ? [255, 0, 0] : index === 1 ? [0, 255, 0] : [0, 0, 255], 20) };
  });
  const timeline = frames.length === 72 && frames.every((frame, index) => Math.abs(Number(frame.best_effort_timestamp_time) - index / 24) < .0011);
  const passed = timeline && pixels.every((entry) => entry.passed) && metadata.streams.length === 2 && video?.codec_name === "h264" && video.width === 832 && video.height === 480 && Number(video.nb_read_frames) === 72
    && audio?.codec_name === codec && Number(audio.sample_rate) === 48000 && audio.channels === 2 && Math.abs(Number(audio.start_time)) < .002 && Math.abs(Number(audio.duration) - 3) <= .002 && Math.abs(Number(metadata.format.duration) - 3) <= .002;
  return { metadata, presentationFrames: frames, pixels, timeline, passed };
}
function classifyMediaAborts() {
  for (const item of rawFailures) {
    const lifecycle = report.mediaObservation?.urls?.[item.url]; const events = report.mediaObservation?.events?.[item.url] ?? [];
    const decoded = events.find((entry) => entry.readyState >= 2 && entry.error === null && entry.durationSec >= 2.99 && entry.durationSec <= 3.05 && entry.videoWidth > 0);
    const errors = events.filter((entry) => entry.error !== null);
    if (item.url.startsWith("blob:") && item.error === "net::ERR_ABORTED" && lifecycle && decoded && !errors.length && report.output?.passed && report.pcm?.chromium?.passed) {
      report.completedLocalMediaRequests.push({ ...item, lifecycle, decoded, reason: "동일 blob URL의 실제 영상 해독 이력 및 출력 프레임/PCM 성공을 확인한 preload·seek 또는 소유 URL 정리" });
    } else report.failedRequests.push({ ...item, lifecycle, decoded: decoded ?? null, observedErrors: errors });
  }
}

await fs.mkdir(directory, { recursive: true });
assertCheck(!await fs.access(path.join(directory, "report.json")).then(() => true).catch(() => false), "기존 report.json을 덮어쓰지 않습니다. 새 증거 폴더를 선택하세요");
const disk = await fs.statfs(directory); assertCheck(Number(disk.bavail) * Number(disk.bsize) >= 128 * 1024 * 1024, "최소 128MiB 여유 공간이 필요합니다");
const token = randomBytes(32).toString("hex");
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
  if (interrupted) return; interrupted = true;
  report.errors.push(`검증 프로세스가 ${signal}로 중단됐습니다`); report.passed = false;
  void (async () => {
    try { await cleanup(); await fs.writeFile(path.join(directory, "report.json"), JSON.stringify(report, null, 2), { mode: 0o600 }); }
    catch (error) { console.error(`소유 프로세스 정리 오류: ${String(error)}`); }
    finally { process.exit(signal === "SIGINT" ? 130 : 143); }
  })();
});
try {
  report.sourceSha256Before = await hashes(); report.harnessSha256 = await hashFile(fileURLToPath(import.meta.url)); report.head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const ffmpeg = await resolveBinary("ffmpeg"); const ffprobe = await resolveBinary("ffprobe");
  report.ffmpegVersion = execFileSync(ffmpeg, ["-version"], { encoding: "utf8", timeout: 10000, maxBuffer: 1024 * 1024 }).split("\n")[0];
  await fs.mkdir(os.tmpdir(), { recursive: true });
  const temporaryDisk = await fs.statfs(os.tmpdir()); assertCheck(Number(temporaryDisk.bavail) * Number(temporaryDisk.bsize) >= 256 * 1024 * 1024, "TMPDIR의 실행기·Vite 임시 공간에 최소 256MiB 여유가 필요합니다");
  ownedTemp = await fs.mkdtemp(path.join(os.tmpdir(), "toonstudio-bridge-browser-"));
  const fixtures = await prepareFixture(ffmpeg); report.fixture = { ...fixtures, description: report.fixture };
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(ownedTemp, "vite-cache"), logLevel: "warn", server: { host: "127.0.0.1", port: 0, strictPort: true, hmr: false, watch: null, fs: { allow: [root, dependencies, ownedTemp] } }, plugins: [{
    name: "generated-video-toonbridge-fixture",
    config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "@toonstudio/react-compiler-runtime-cjs"] }; },
    resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return moduleCode; },
    configureServer(vite) {
      vite.middlewares.use(sourcePath, async (_request, response, next) => { try { const bytes = await fs.readFile(fixtures.sourceVideo); response.setHeader("content-type", "video/webm"); response.setHeader("content-length", String(bytes.length)); response.end(bytes); } catch (error) { next(error); } });
      vite.middlewares.use(fixturePath, async (_request, response, next) => { try { const html = await vite.transformIndexHtml(fixturePath, '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>실제 ToonBridge AAC 검증</title><link rel="icon" href="data:,"></head><body><h1>실제 제품 모듈·ToonBridge AAC 검증</h1><p id="status">준비 중</p><script type="module" src="/@id/__x00__generated-video-toonbridge-fixture"></script></body></html>'); response.setHeader("content-type", "text/html"); response.end(html); } catch (error) { next(error); } });
    },
  }] });
  await server.listen(); const address = server.httpServer?.address(); assertCheck(address && typeof address !== "string", "Vite loopback 주소가 없습니다"); origin = `http://127.0.0.1:${address.port}`;
  await startRunner(await freePort(), token, ffmpeg); report.origins = { vite: origin, runner: runnerOrigin };
  report.authChecks = [];
  for (const [name, headers, expected] of [["wrong-token", { authorization: `Bearer ${randomBytes(32).toString("hex")}` }, 401], ["wrong-origin", { Origin: "http://127.0.0.1:1" }, 403], ["wrong-protocol", { "x-toonbridge-version": "1" }, 409]]) {
    const response = await runnerFetch("/v2/status", { headers }); const payload = await response.json(); report.authChecks.push({ name, status: response.status, code: payload.code, passed: response.status === expected });
  }
  assertCheck(report.authChecks.every((entry) => entry.passed), "실제 실행기 인증/Origin/프로토콜 거절이 다릅니다", report.authChecks); stage("기존 서버의 실제 인증·origin·protocol 경계");
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, ignoreDefaultArgs: ["--disable-dev-shm-usage"], args: ["--no-sandbox", "--disable-gpu", "--enable-automation"] });
  const diagnostics = await browser.newBrowserCDPSession();
  report.chromiumArguments = (await diagnostics.send("Browser.getBrowserCommandLine")).arguments;
  report.targetCrashes = []; diagnostics.on("Target.targetCrashed", (event) => report.targetCrashes.push(event));
  await diagnostics.send("Target.setDiscoverTargets", { discover: true });
  const context = await browser.newContext({ viewport: { width: 960, height: 720 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await context.addInitScript(installMediaObservation, origin);
  await context.addInitScript((expectedOrigin) => {
    if (location.origin !== expectedOrigin) return;
    const events = {}; window.toonBridgeMediaEvents = events;
    const create = document.createElement.bind(document);
    document.createElement = (...args) => {
      const element = create(...args);
      if (element instanceof HTMLMediaElement) for (const name of ["loadeddata", "seeked", "error"]) element.addEventListener(name, () => {
        const url = element.currentSrc || element.getAttribute("src"); if (!url) return;
        const list = events[url] ??= []; if (list.length < 300) list.push({ event: name, readyState: element.readyState, error: element.error?.code ?? null, durationSec: Number.isFinite(element.duration) ? element.duration : null, videoWidth: element instanceof HTMLVideoElement ? element.videoWidth : 0 });
      });
      return element;
    };
  }, origin);
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "blob:" || url.protocol === "data:") { await route.continue(); return; }
    if (url.origin !== origin && url.origin !== runnerOrigin) { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; }
    if (url.origin === origin && url.pathname.startsWith("/api/")) { report.unexpectedApiRequests.push(url.pathname); await route.abort("blockedbyclient"); return; }
    await route.continue();
  });
  page = await context.newPage(); page.setDefaultTimeout(30000);
  await page.exposeFunction("writeToonBridgeEvidence", async (name, base64) => { assertCheck(/^[a-z0-9][a-z0-9.-]{0,80}$/u.test(name), "허용되지 않은 증거 파일명"); const bytes = Buffer.from(base64, "base64"); assertCheck(bytes.length <= 32 * 1024 * 1024, "작은 시험 증거 파일이 32MiB를 넘었습니다"); await fs.writeFile(path.join(directory, name), bytes, { mode: 0o600 }); });
  page.on("pageerror", (error) => report.pageErrors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("request", (request) => {
    const url = new URL(request.url()); if (url.origin !== runnerOrigin) return;
    pendingNetwork.push((async () => {
      const headers = await request.allHeaders(); const item = { method: request.method(), path: url.pathname, authenticated: headers.authorization === `Bearer ${token}`, protocol: headers["x-toonbridge-version"], hasCookie: Boolean(headers.cookie) };
      if (request.method() === "POST" && url.pathname === "/v2/jobs") item.payload = request.postDataJSON();
      if (request.method() === "PUT") { const bytes = request.postDataBuffer(); item.uploadBodyAvailable = Boolean(bytes); if (bytes) { item.bytes = bytes.length; item.sha256 = sha(bytes); } }
      report.bridgeRequests.push(item);
    })().catch((error) => report.errors.push(`요청 관찰 실패: ${error.message}`)));
  });
  page.on("response", (response) => {
    const url = new URL(response.url()); if (response.status() >= 400) report.httpFailures.push({ path: url.pathname, status: response.status() });
    if (url.origin !== runnerOrigin || response.request().method() === "OPTIONS") return;
    pendingNetwork.push((async () => {
      const item = { method: response.request().method(), path: url.pathname, status: response.status() };
      if (/\/outputs\//u.test(url.pathname)) { const bytes = await response.body(); item.bytes = bytes.length; item.sha256 = sha(bytes); }
      else if (url.pathname === "/v2/tools") item.ffmpeg = (await response.json()).find((tool) => tool.toolId === "ffmpeg");
      else item.payload = await response.json(); report.bridgeResponses.push(item);
    })().catch((error) => report.errors.push(`응답 관찰 실패: ${error.message}`)));
  });
  page.on("requestfailed", (request) => rawFailures.push({ url: request.url(), method: request.method(), error: request.failure()?.errorText }));
  await page.goto(origin + fixturePath, { waitUntil: "domcontentloaded", timeout: 90000 }); await page.waitForFunction(() => Boolean(window.toonBridgeFixture), null, { timeout: 90000 });
  report.capabilities = await page.evaluate(async () => ({
    videoEncoder: typeof VideoEncoder !== "undefined", audioDecoder: typeof AudioDecoder !== "undefined",
    aacEncode: typeof AudioEncoder !== "undefined" && (await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192000, aac: { format: "aac" } })).supported,
    aacDecode: typeof AudioDecoder !== "undefined" && (await AudioDecoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, description: new Uint8Array([0x11, 0x90]) })).supported,
  }));
  report.browser = await page.evaluate(async (settings) => window.toonBridgeFixture.run(settings), { baseUrl: runnerOrigin, token, projectId, sourcePath });
  await Promise.all(pendingNetwork);
  assertCheck(report.browser.settings.tokenRoundtrip && report.browser.sourceBefore === fixtures.sourceHash && report.browser.sourceAfter === fixtures.sourceHash && report.browser.intermediateBefore === report.browser.intermediateAfter, "원본 또는 실제 설정 roundtrip이 유지되지 않았습니다");
  assertCheck(report.browser.clipped === 0 && report.browser.progress.at(-1) === 1 && report.browser.bridgeProgress.at(-1) === 1, "실제 PCM/영상 출력이 끝나지 않았습니다"); stage("실제 source decode·PCM MP4·연결 설정·AAC 반환과 원본 SHA 보존");
  const successfulJobs = (await (await runnerFetch("/v2/jobs")).json()).filter((job) => job.status === "completed"); assertCheck(successfulJobs.length === 1, "실제 성공 작업이 정확히 하나가 아닙니다", successfulJobs.map((job) => job.id));
  const job = successfulJobs[0]; const created = report.bridgeResponses.find((entry) => entry.method === "POST" && entry.path === "/v2/jobs" && entry.payload?.id === job.id); const request = report.bridgeRequests.find((entry) => entry.method === "POST" && entry.path === "/v2/jobs");
  assertCheck(request?.payload && created?.payload && job.id === job.remoteId && job.id !== request.payload.id, "실제 서버 새 ID 계약을 관찰하지 못했습니다");
  assertCheck(job.inputs.length === 1 && job.inputs[0].id === request.payload.inputs[0].id && /^edited-[a-f0-9-]+$/u.test(job.inputs[0].id) && job.inputs[0].uploaded && job.inputs[0].sha256 === `sha256:${report.browser.intermediateBefore}`, "고유 입력 ID·원본 hash echo가 다릅니다");
  const output = job.outputs[0]; assertCheck(job.outputs.length === 1 && output.sha256 === `sha256:${report.browser.outputSha}` && job.receipt?.inputDigests.includes(job.inputs[0].sha256) && job.receipt?.outputDigests.includes(output.sha256), "실제 영수증의 hash가 다릅니다");
  const jobDir = path.join(runnerEnvironment.TOONBRIDGE_DATA_DIR, job.id); const inputFile = path.join(jobDir, "inputs", `${job.inputs[0].id}-${job.inputs[0].name}`); const outputFile = path.join(jobDir, "outputs", output.name);
  const diskHashes = { uploadedInput: await hashFile(inputFile), runnerOutput: await hashFile(outputFile), browserOutput: await hashFile(path.join(directory, "browser-output-aac.mp4")) };
  assertCheck(diskHashes.uploadedInput === report.browser.intermediateBefore && diskHashes.runnerOutput === report.browser.outputSha && diskHashes.browserOutput === report.browser.outputSha, "runner 실제 파일 바이트가 브라우저/영수증과 다릅니다", diskHashes);
  const plan = buildCommandPlan({ ...job, inputs: [{ ...job.inputs[0], localPath: inputFile }] }, jobDir, runnerEnvironment);
  const sanitized = { toolId: job.toolId, operationId: job.operationId, binary: path.basename(plan.binary), args: plan.args.map((value) => value.replaceAll(jobDir, "$JOB")) };
  assertCheck(sha(JSON.stringify(sanitized)) === job.receipt.commandDigest, "실제 FFmpeg command receipt가 현재 어댑터 계획과 다릅니다");
  await fs.copyFile(path.join(jobDir, "manifest.json"), path.join(directory, "completed-job-manifest.json")); await fs.copyFile(path.join(jobDir, "logs/stderr.log"), path.join(directory, "ffmpeg-job.stderr.log"));
  report.actualJob = { localRequestId: request.payload.id, serverId: job.id, inputId: job.inputs[0].id, diskHashes, command: sanitized, receipt: job.receipt }; stage("실제 HTTP 요청·새 server ID·업로드 파일·FFmpeg 영수증·출력 SHA 대조");
  const inputFileSaved = path.join(directory, "browser-input-pcm.mp4"); const outputFileSaved = path.join(directory, "browser-output-aac.mp4");
  report.intermediate = inspectFile(inputFileSaved, ffmpeg, ffprobe, "pcm_s16le"); report.output = inspectFile(outputFileSaved, ffmpeg, ffprobe, "aac");
  const reference = readPcm(inputFileSaved, ffmpeg); const ffmpegPcm = readPcm(outputFileSaved, ffmpeg); const browserPcm = pcmFromBytes(await fs.readFile(path.join(directory, "chromium-aac.f32le")));
  report.pcm = { intermediate: tailAndTones(reference), ffmpeg: tailAndTones(ffmpegPcm), chromium: tailAndTones(browserPcm), ffmpegVsIntermediate: compareAudio(ffmpegPcm, reference), chromiumVsIntermediate: compareAudio(browserPcm, reference) };
  assertCheck(report.intermediate.passed && report.output.passed, "실제 H264/PCM→H264/AAC 또는 72프레임·3초 기준이 다릅니다", { intermediate: report.intermediate, output: report.output });
  assertCheck(Object.values(report.pcm).every((entry) => entry.passed), "실제 첫·중간·끝 좌우 PCM 또는 지연/음량 기준을 충족하지 못했습니다", report.pcm);
  assertCheck(report.browser.decoded.sampleRate === 48000 && report.browser.decoded.channels === 2 && report.browser.decoded.sampleFrames === browserPcm.frames && report.browser.video.currentTime > .1 && !report.browser.video.error && report.browser.video.frames.every((frame, index) => colorMatches(frame.rgb, index === 0 ? [255, 0, 0] : index === 1 ? [0, 255, 0] : [0, 0, 255], 20)), "Chromium 실제 영상 재생/프레임/PCM이 다릅니다");
  stage("FFprobe 72프레임·3초·H264/AAC48k stereo와 FFmpeg/Chromium 첫·중간·끝 PCM");
  report.cancelled = await page.evaluate(async (value) => window.toonBridgeFixture.cancelAfterStart(value), projectId);
  await Promise.all(pendingNetwork); const allJobs = await (await runnerFetch("/v2/jobs")).json(); const cancelledJob = allJobs.find((entry) => entry.id !== job.id);
  assertCheck(allJobs.length === 2 && cancelledJob && report.cancelled.name === "AbortError" && report.cancelled.aborted && !report.cancelled.returned && report.cancelled.before === report.cancelled.after, "실제 취소에서 늦은 파일이 반환되거나 원본이 바뀌었습니다", report.cancelled);
  const cancelRequests = report.bridgeRequests.filter((entry) => entry.method === "POST" && entry.path === `/v2/jobs/${cancelledJob.id}/cancel`); const cancelledDownloads = report.bridgeRequests.filter((entry) => entry.path.startsWith(`/v2/jobs/${cancelledJob.id}/outputs/`));
  assertCheck(cancelRequests.length === 1 && cancelledDownloads.length === 0 && ["cancelled", "completed"].includes(cancelledJob.status), "실제 cancel 요청 또는 늦은 결과 차단이 다릅니다", { cancelRequests, cancelledDownloads, status: cancelledJob.status });
  let stopped = await (await runnerFetch("/v2/status")).json(); const stopDeadline = Date.now() + 10000;
  while (stopped.activeJobs !== 0 && Date.now() < stopDeadline) { await sleep(100); stopped = await (await runnerFetch("/v2/status")).json(); }
  assertCheck(stopped.activeJobs === 0, "취소 응답 이후 실제 FFmpeg child가 남았습니다", stopped);
  report.cancelled.serverStatus = cancelledJob.status; report.cancelled.serverId = cancelledJob.id; report.cancelled.activeJobsAfter = stopped.activeJobs; report.cancelled.confirmedProcessCancellation = cancelledJob.status === "cancelled";
  await fs.copyFile(path.join(runnerEnvironment.TOONBRIDGE_DATA_DIR, cancelledJob.id, "manifest.json"), path.join(directory, "cancelled-job-manifest.json")); stage("실제 실행 후 취소·서버 취소 요청·늦은 다운로드 차단", { serverStatus: cancelledJob.status });
  assertCheck(await hashFile(fixtures.sourceVideo) === fixtures.sourceHash, "원본 fixture 파일이 바뀌었습니다");
  report.sourceSha256After = await hashes(); assertCheck(isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After), "검증 중 제품 소스가 바뀌었습니다");
  const authenticated = report.bridgeRequests.filter((entry) => entry.method !== "OPTIONS"); assertCheck(authenticated.every((entry) => entry.authenticated && entry.protocol === "2" && !entry.hasCookie), "실제 client의 인증·프로토콜·cookie 경계가 다릅니다");
  report.passed = true;
} catch (error) {
  report.errors.push(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)); report.passed = false; process.exitCode = 1;
} finally {
  try { await cleanup(); } catch (error) { report.cleanup.error = String(error); report.passed = false; process.exitCode = 1; }
  await Promise.all(pendingNetwork); classifyMediaAborts();
  if (!report.cleanup.browserClosed || !report.cleanup.viteClosed || !report.cleanup.runnerClosed || !report.cleanup.temporaryDataRemoved || report.cleanup.settingsCleared === false || report.cleanup.settingsClearError || report.errors.length || report.pageErrors.length || report.consoleErrors.length || report.httpFailures.length || report.failedRequests.length || report.externalRequests.length || report.unexpectedApiRequests.length) { report.passed = false; process.exitCode = 1; }
  await fs.writeFile(path.join(directory, "report.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ passed: report.passed, report: path.join(directory, "report.json"), stages: report.stages.length, errors: report.errors.length, cleanup: report.cleanup }));
}
