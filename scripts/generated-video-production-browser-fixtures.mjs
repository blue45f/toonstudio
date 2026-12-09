/** 제품 함수를 호출하지 않고 실제 미디어를 만들고 독립적으로 읽는 브라우저 시험 보조 함수다. */
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export const EXPECTED_SOURCE_VOLUME = [0.8, 0.6];
export const EXPECTED_AUDIO_VOLUME = [0.5, 0.25, 1, 1];
export const SOURCE_FREQUENCIES = [[440, 660], [880, 990], [1320, 1760], [220, 330]];
export const CC0_PATH = "assets/virtual-studio/ambient-audio/window-rain.ogg";
export const CC0_SHA256 = "4f659f68cf5219007d0bb0969a1862491ceee4057fda4c491c6001e8608fa2cb";
export const hashBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const hashFile = async (filename) => hashBytes(await fs.readFile(filename));
export function assertCheck(condition, message, details) { if (!condition) throw new Error(`${message}${details ? `: ${JSON.stringify(details)}` : ""}`); }
export function wave(seconds, sample, sampleRate = 48000, channels = 2) {
  const frames = Math.round(seconds * sampleRate); const bytes = Buffer.alloc(44 + frames * channels * 2);
  bytes.write("RIFF"); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(channels, 22); bytes.writeUInt32LE(sampleRate, 24); bytes.writeUInt32LE(sampleRate * channels * 2, 28);
  bytes.writeUInt16LE(channels * 2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let i = 0; i < frames; i++) for (let channel = 0; channel < channels; channel++) bytes.writeInt16LE(Math.round(sample(i / sampleRate, channel) * 32767), 44 + (i * channels + channel) * 2);
  return bytes;
}
export async function createVideoProductionFixtures(root, directory) {
  await fs.mkdir(directory, { recursive: true });
  const sourceAudio = path.join(directory, "source-audio.wav"); const source = path.join(directory, "source.webm");
  const waveFile = path.join(directory, "attached.wav"); const effectWave = path.join(directory, "effect.wav"); const mp3File = path.join(directory, "effect.mp3");
  const cc0File = path.join(root, "apps/web/public", CC0_PATH);
  assertCheck(await hashFile(cc0File) === CC0_SHA256, "기존 CC0 원본이 manifest 해시와 다릅니다");
  await fs.writeFile(sourceAudio, wave(4, (time, channel) => Math.sin(2 * Math.PI * SOURCE_FREQUENCIES[Math.min(3, Math.floor(time))][channel] * time) * 0.18));
  const colors = ["0xFF0000", "0x00FF00", "0x0000FF", "0xFFFF00"];
  const args = ["-y", "-v", "error"];
  for (const color of colors) args.push("-f", "lavfi", "-i", `color=c=${color}:s=160x96:r=24:d=1`);
  args.push("-i", sourceAudio, "-filter_complex", "[0:v][1:v][2:v][3:v]concat=n=4:v=1:a=0[v]", "-map", "[v]", "-map", "4:a:0", "-c:v", "libvpx-vp9", "-g", "1", "-pix_fmt", "yuv420p", "-threads", "1", "-c:a", "libopus", "-b:a", "192k", "-frame_duration", "20", "-cluster_time_limit", "100", "-t", "4", source);
  execFileSync("ffmpeg", args);
  await fs.writeFile(waveFile, wave(1, (time) => time >= 0.2 && time < 0.6 ? Math.sin(2 * Math.PI * 3330 * time) * 0.18 : 0));
  await fs.writeFile(effectWave, wave(0.5, (time) => Math.sin(2 * Math.PI * 2750 * time) * 0.12));
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", effectWave, "-c:a", "libmp3lame", "-b:a", "192k", mp3File]);
  const voiceWave = wave(0.4, (time) => Math.sin(2 * Math.PI * 5230 * time) * 0.16, 24000, 1);
  const voiceFile = path.join(directory, "http-voice-response.wav"); await fs.writeFile(voiceFile, voiceWave);
  return { source, waveFile, mp3File, cc0File, voiceFile, voiceWave, hashes: { source: await hashFile(source), attached: await hashFile(waveFile), mp3: await hashFile(mp3File), cc0: CC0_SHA256, voice: hashBytes(voiceWave) } };
}
export function readPcm(filename, range) {
  const args = ["-v", "error", "-i", filename];
  if (range) args.push("-ss", String(range.start), "-t", String(range.duration));
  args.push("-map", "0:a:0", "-f", "f32le", "-acodec", "pcm_f32le", "-ar", "48000", "-ac", "2", "-");
  const bytes = execFileSync("ffmpeg", args, { maxBuffer: 12 * 1024 * 1024 });
  const values = Float32Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
  return { values, frames: values.length / 2, durationSec: values.length / 2 / 48000 };
}
export function signalStats(pcm, start, end, frequencies = []) {
  const first = Math.ceil(start * 48000); const last = Math.min(pcm.frames, Math.floor(end * 48000));
  assertCheck(last > first, "측정할 PCM 구간이 없습니다", { start, end, frames: pcm.frames });
  return [0, 1].map((channel) => {
    let sum = 0; let maximum = 0;
    const real = frequencies.map(() => 0); const imaginary = frequencies.map(() => 0);
    for (let i = first; i < last; i++) {
      const value = pcm.values[i * 2 + channel]; assertCheck(Number.isFinite(value), "손상된 PCM 표본입니다"); sum += value * value; maximum = Math.max(maximum, Math.abs(value));
      for (const [index, frequency] of frequencies.entries()) { real[index] += value * Math.cos(2 * Math.PI * frequency * i / 48000); imaginary[index] += value * Math.sin(2 * Math.PI * frequency * i / 48000); }
    }
    return { channel, rms: Math.sqrt(sum / (last - first)), maximum, tones: frequencies.map((frequency, index) => ({ frequency, amplitude: Math.hypot(real[index], imaginary[index]) * 2 / (last - first) })) };
  });
}
export function compareRain(actual, reference, timelineStart = 2.5) {
  return [0, 1].map((channel) => {
    let best = null;
    for (let lag = -16; lag <= 16; lag++) {
      let cross = 0; let aa = 0; let bb = 0; const start = 4800; const end = Math.min(reference.frames - 16, 19200);
      for (let i = start; i < end; i++) {
        const a = actual.values[(Math.round(timelineStart * 48000) + i + lag) * 2 + channel]; const b = reference.values[i * 2 + channel];
        cross += a * b; aa += a * a; bb += b * b;
      }
      const correlation = cross / Math.sqrt(aa * bb); const ratio = Math.sqrt(aa / bb);
      if (!best || correlation > best.correlation) best = { channel, lag, correlation, rmsRatio: ratio, passed: correlation > 0.97 && ratio > 0.9 && ratio < 1.1 };
    }
    return best;
  });
}
export function expectedRgb(timeSec) {
  if (timeSec < 1) return [255, 0, 0];
  if (timeSec < 2) return [Math.round((timeSec - 1) * 255), 255, 0];
  return [0, 0, 255];
}
export function colorMatches(actual, expected, tolerance = 18) { return actual.length === 3 && expected.every((value, index) => Math.abs(actual[index] - value) <= tolerance); }
export function inspectCompositionExport(filename, previewFrames, expectedSize = { width: 832, height: 480 }) {
  const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type,sample_rate,channels,width,height", "-of", "json", filename], { encoding: "utf8" }));
  const packets = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "json", filename], { encoding: "utf8" })).packets;
  const frames = previewFrames.map((preview) => {
    const rgb = [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(preview.timeSec), "-i", filename, "-frames:v", "1", "-vf", `crop=2:2:${Math.floor(expectedSize.width / 2)}:${Math.floor(expectedSize.height / 2)}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1024 }).subarray(0, 3)];
    return { ...preview, exportRgb: rgb, passed: colorMatches(rgb, expectedRgb(preview.timeSec)) && colorMatches(rgb, preview.rgb) };
  });
  const video = metadata.streams.find((stream) => stream.codec_type === "video"); const audio = metadata.streams.find((stream) => stream.codec_type === "audio");
  const timeline = packets.length === 72 && packets.every((packet, index) => Math.abs(Number(packet.pts_time) - index / 24) < 0.0011);
  return { metadata, frames, timeline, expectedSize, passed: timeline && frames.every((frame) => frame.passed) && video?.width === expectedSize.width && video?.height === expectedSize.height && audio?.codec_name === "opus" && Number(audio.sample_rate) === 48000 && audio.channels === 2 && Math.abs(Number(metadata.format.duration) - 3) < 0.003 };
}

/** 순수 시험 래퍼는 소유 범위·마운트만 바꾼다. 편집 데이터 주입이나 제품 저장소 대체는 하지 않는다. */
export const editorFixtureModule = `
import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {GeneratedClipEditor} from '/src/domains/creator/generative/GeneratedClipEditor.tsx';
import {GeneratedVideoProviderPanel} from '/src/domains/creator/generative/GeneratedVideoProviderPanel.tsx';
import {SessionContext,persistSession} from '/src/domains/auth/public/session/auth-session-store.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
window.videoProductionFixture={useTheme};
function Fixture(){
 const [mounted,setMounted]=useState(true); const [scopeId,setScopeId]=useState('original');
 const scope=useMemo(()=>({ownerId:scopeId==='owner'?'video-browser-other-owner':'video-browser-owner',projectId:scopeId==='project'?'video-browser-other-project':'video-browser-project'}),[scopeId]);
 const data=useMemo(()=>({user:{id:scope.ownerId,name:'영상 검증 계정',email:null,image:null,role:'user'},token:null}),[scope]);
 React.useLayoutEffect(()=>{persistSession(data)},[data]);
 return React.createElement(SessionContext.Provider,{value:{data,ready:true,status:'authenticated',update:async()=>data}},
  React.createElement('aside',{'data-testid':'fixture-navigation',className:'flex flex-wrap gap-2 p-3'},
   React.createElement('button',{type:'button',onClick:()=>setMounted(value=>!value),'data-testid':'fixture-mount-toggle'},mounted?'검증용 편집기 닫기':'검증용 편집기 열기'),
   ...['original','owner','project'].map(value=>React.createElement('button',{key:value,type:'button','data-testid':'fixture-scope-'+value,onClick:()=>setScopeId(value)},'검증 범위 '+value))),
  mounted?React.createElement('main',{'data-testid':'generated-video-production-surface',className:'mx-auto min-w-0 max-w-5xl space-y-6 p-4'},React.createElement(GeneratedClipEditor,{key:scope.ownerId+':'+scope.projectId,scope}),React.createElement(GeneratedVideoProviderPanel,{ownerId:scope.ownerId,projectId:scope.projectId,image:null,onGenerated:()=>{throw new Error('이 화면 시험은 유료 생성 결과를 요청하지 않습니다')}})):null);
}
createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter,null,React.createElement(Fixture)));
`;

/** 원래 DOM/URL API를 그대로 호출하면서 실제 디코더와 URL 수명만 관찰한다. */
export function installMediaObservation(expectedOrigin) {
  if (location.origin !== expectedOrigin) return;
  localStorage.setItem("toonstudio-lang", "ko");
  const state = { urls: {}, elements: [], events: {}, nextBlobId: 0 }; const blobIds = new WeakMap(); window.videoProductionMedia = state;
  const createUrl = URL.createObjectURL.bind(URL); const revokeUrl = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => { const url = createUrl(blob); if (!blobIds.has(blob)) blobIds.set(blob, ++state.nextBlobId); state.urls[url] = { type: blob.type, size: blob.size, blobId: blobIds.get(blob), revoked: false }; return url; };
  URL.revokeObjectURL = (url) => { if (state.urls[url]) state.urls[url].revoked = true; revokeUrl(url); };
  const createElement = document.createElement.bind(document);
  document.createElement = (...args) => {
    const element = createElement(...args);
    if (element instanceof HTMLMediaElement) {
      state.elements.push(element);
      for (const event of ['loadedmetadata', 'loadeddata', 'error', 'emptied', 'abort']) element.addEventListener(event, () => {
        const url = element.currentSrc || element.getAttribute('src'); if (!url) return;
        const entries = state.events[url] ??= []; if (entries.length < 100) entries.push({ event, readyState: element.readyState, duration: Number.isFinite(element.duration) ? element.duration : null, error: element.error?.code ?? null });
      });
    }
    return element;
  };
}
