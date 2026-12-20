/**
 * 모션 웹툰 Flow Music (Lyria 4) 씬 스코어 프롬프트 빌더 & 세션 메모리 로컬 오디오 임포터.
 *
 * - 네트워크 호출이나 localStorage 바이너리 저장을 절대 수행하지 않는다.
 * - MP3/WAV/OGG/M4A 시그니처·MIME·용량(<=20MB)·길이(<=300s)를 검증하고
 *   SHA-256 지문과 Rights BOM 출처 영수증을 생성한 뒤 세션 메모리 PCM으로 디코딩한다.
 */

import { createContext, useContext } from "react";

import { clampDuckingDb, resolveCutDuckHoldMs } from "./motion-webtoon-ducking-envelope";
import {
  clampCutDuration,
  episodeDurationSeconds,
  type MotionEpisode,
  type MotionSceneMood,
} from "./motion-webtoon-model";

export const FLOW_MUSIC_STUDIO_URL = "https://www.flowmusic.app/";
export const FLOW_MUSIC_MAX_BYTES = 20 * 1024 * 1024;
export const FLOW_MUSIC_MAX_DURATION_SEC = 300;
export const FLOW_MUSIC_DEFAULT_GAIN = 0.44;

export type FlowMusicAudioFormat = "mp3" | "wav" | "ogg" | "m4a";

export interface MotionFlowMusicDuckWindow {
  readonly cutIndex: number; readonly startSec: number; readonly endSec: number; readonly duckingDb: number; readonly dialogueCount: number;
}
export interface MotionFlowMusicArcSegment {
  readonly stage: "opening" | "development" | "climax" | "outro"; readonly startSec: number; readonly endSec: number;
  readonly mood: MotionSceneMood; readonly labelKo: string; readonly labelEn: string;
}
export interface MotionFlowMusicScenePrompt {
  readonly episodeId: string; readonly episodeTitle: string; readonly dominantMood: MotionSceneMood;
  readonly moodSequence: readonly MotionSceneMood[]; readonly totalDurationSec: number;
  readonly bpmRange: { readonly min: number; readonly max: number; readonly label: string };
  readonly duckingWindows: readonly MotionFlowMusicDuckWindow[]; readonly arcSegments: readonly MotionFlowMusicArcSegment[];
  readonly promptEn: string; readonly ffmpegMasteringCommand: string; readonly clipboardText: string;
  readonly musicUrl: typeof FLOW_MUSIC_STUDIO_URL; readonly executionMode: "plan-only";
  readonly accountVerified: false; readonly creditPool: "flow-music-lyria-4";
}
export interface MotionFlowMusicProvenanceReceipt {
  readonly provider: "google-flow-music"; readonly model: "lyria-4"; readonly requiresCommercialRightsCheck: true;
  readonly storageScope: "session-memory-only"; readonly fileName: string; readonly detectedFormat: FlowMusicAudioFormat;
  readonly mimeType: string; readonly byteLength: number; readonly durationSec: number;
  readonly sampleRate: number; readonly channels: number; readonly sha256Hex: string; readonly importedAtIso: string;
}
export interface MotionCustomBgmPcm {
  readonly samples: Float32Array; readonly rightSamples?: Float32Array; readonly sampleRate: number;
  readonly durationSec: number; readonly gain: number; readonly fadeInSec: number; readonly fadeOutSec: number;
  readonly receipt: MotionFlowMusicProvenanceReceipt;
}
export type FlowMusicValidationResult =
  | { readonly ok: true; readonly fileName: string; readonly mimeType: string; readonly byteLength: number; readonly detectedFormat: FlowMusicAudioFormat }
  | { readonly ok: false; readonly reasonKo: string; readonly reasonEn: string };
export interface AudioBufferLike {
  readonly sampleRate: number; readonly duration: number; readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

const MOOD_PROFILES: Readonly<Record<MotionSceneMood, {
  readonly bpmMin: number; readonly bpmMax: number; readonly labelKo: string; readonly labelEn: string;
  readonly moodEn: string; readonly instrumentsEn: string;
}>> = {
  battle: { bpmMin: 132, bpmMax: 148, labelKo: "전투·액션", labelEn: "Battle", moodEn: "kinetic high-stakes webtoon action with crisp rhythmic hits", instrumentsEn: "hybrid war drums, staccato strings, electric guitar, clean sub bass" },
  tension: { bpmMin: 86, bpmMax: 102, labelKo: "긴장·서스펜스", labelEn: "Tension", moodEn: "taut dramatic suspense building steadily toward a reveal", instrumentsEn: "muted cello ostinato, ticking percussion, low brass pulse, felt piano" },
  romance: { bpmMin: 74, bpmMax: 90, labelKo: "로맨스", labelEn: "Romance", moodEn: "tender luminous romance with warm acoustic intimacy", instrumentsEn: "nylon acoustic guitar, upright felt piano, airy string quartet" },
  daily: { bpmMin: 94, bpmMax: 108, labelKo: "일상", labelEn: "Daily", moodEn: "relaxed sunlit slice-of-life groove with light acoustic warmth", instrumentsEn: "warm Rhodes piano, acoustic guitar, soft brushed snare, upright bass" },
  sad: { bpmMin: 64, bpmMax: 76, labelKo: "슬픔·여운", labelEn: "Sad", moodEn: "reflective melancholic score with gentle emotional space", instrumentsEn: "solo felt piano, expressive solo cello, subtle warm string pad" },
  mystery: { bpmMin: 72, bpmMax: 86, labelKo: "미스터리", labelEn: "Mystery", moodEn: "restrained noir investigation atmosphere with curious harmonic color", instrumentsEn: "contrabass pizzicato, muted piano harmonics, subtle marimba pulse" },
  comedy: { bpmMin: 112, bpmMax: 126, labelKo: "코미디", labelEn: "Comedy", moodEn: "playful witty webtoon gag timing with bouncy syncopation", instrumentsEn: "pizzicato strings, bright marimba, playful woodwinds, light snaps" },
  horror: { bpmMin: 58, bpmMax: 72, labelKo: "공포", labelEn: "Horror", moodEn: "chilling restrained dread with wide negative space and subtle drones", instrumentsEn: "low cello drone, sparse dissonant piano harmonics, distant metallic shimmer" },
};

const ALLOWED_MIMES: Readonly<Record<string, FlowMusicAudioFormat>> = {
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  "audio/wave": "wav", "audio/vnd.wave": "wav", "audio/ogg": "ogg", "application/ogg": "ogg",
  "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/m4a": "m4a", "audio/aac": "m4a",
};

const ALLOWED_EXTS: Readonly<Record<string, FlowMusicAudioFormat>> = {
  ".mp3": "mp3", ".wav": "wav", ".ogg": "ogg", ".m4a": "m4a",
};

function roundTenth(value: number): number { return Math.round(value * 10) / 10; }
function sanitizeFileName(raw: string): string {
  const leaf = raw.replace(/\\/gu, "/").split("/").pop() ?? "flow-music.mp3";
  return [...leaf].filter((ch) => ch.charCodeAt(0) >= 0x20).join("").trim().slice(0, 120) || "flow-music.mp3";
}
export function detectAudioSignature(bytes: Uint8Array): FlowMusicAudioFormat | null {
  if (bytes.byteLength < 12) return null;
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) return "wav";
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return "ogg";
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return "m4a";
  if ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)) return "mp3";
  return null;
}
export function validateFlowMusicAudioFile(file: Pick<File, "name" | "type" | "size">, headerBytes: Uint8Array): FlowMusicValidationResult {
  const fileName = sanitizeFileName(file.name);
  if (file.size <= 0) return { ok: false, reasonKo: "빈 오디오 파일은 불러올 수 없어요.", reasonEn: "Empty audio files cannot be imported." };
  if (file.size > FLOW_MUSIC_MAX_BYTES) return { ok: false, reasonKo: "Flow Music 오디오는 20MB 이하만 불러올 수 있어요.", reasonEn: "Flow Music audio must be 20 MB or smaller." };
  const lowerMime = file.type.trim().toLowerCase().split(";")[0] ?? "";
  const extMatch = /\.[a-z0-9]+$/iu.exec(fileName)?.[0]?.toLowerCase() ?? "";
  const declaredFormat = ALLOWED_MIMES[lowerMime] ?? ALLOWED_EXTS[extMatch] ?? null;
  if (!declaredFormat) return { ok: false, reasonKo: "MP3, WAV, OGG, M4A 오디오 파일만 지원해요.", reasonEn: "Only MP3, WAV, OGG, and M4A audio files are supported." };
  const detected = detectAudioSignature(headerBytes);
  if (!detected) return { ok: false, reasonKo: "파일 헤더가 유효한 MP3·WAV·OGG·M4A 오디오 시그니처와 일치하지 않아요.", reasonEn: "File header does not match a valid MP3, WAV, OGG, or M4A audio signature." };
  const normalizedMime = lowerMime || (detected === "mp3" ? "audio/mpeg" : detected === "wav" ? "audio/wav" : detected === "ogg" ? "audio/ogg" : "audio/mp4");
  return { ok: true, fileName, mimeType: normalizedMime, byteLength: file.size, detectedFormat: detected };
}

/** 회차 컷 구성·무드·대사 덕킹 구간에서 Flow Music(Lyria 4) 씬 스코어 프롬프트를 생성한다. */
export function buildMotionEpisodeFlowMusicPrompt(episode: MotionEpisode): MotionFlowMusicScenePrompt {
  const title = (episode.titleKo || episode.titleEn || "나의 모션 웹툰").trim().slice(0, 80);
  const totalDurationSec = Math.max(6, roundTenth(episodeDurationSeconds(episode) || 24));
  const moodWeights = new Map<MotionSceneMood, number>();
  const moodSequence: MotionSceneMood[] = [];
  const duckingWindows: MotionFlowMusicDuckWindow[] = [];
  let cursor = 0;

  episode.cuts.forEach((cut, cutIndex) => {
    const dur = clampCutDuration(cut.direction.durationSeconds);
    const mood = cut.bgm.sceneMood;
    moodWeights.set(mood, (moodWeights.get(mood) ?? 0) + dur);
    if (moodSequence.at(-1) !== mood) moodSequence.push(mood);
    const duckDb = clampDuckingDb(cut.bgm.duckingDb ?? (cut.dialogues.length > 0 ? -6 : 0));
    if (cut.dialogues.length > 0 || duckDb < 0) {
      const holdSec = Math.min(dur, resolveCutDuckHoldMs(cut) / 1000);
      duckingWindows.push({
        cutIndex,
        startSec: roundTenth(cursor),
        endSec: roundTenth(cursor + holdSec),
        duckingDb: duckDb < 0 ? duckDb : -6,
        dialogueCount: cut.dialogues.length,
      });
    }
    cursor += dur;
  });

  let dominantMood: MotionSceneMood = "daily";
  let bestWeight = -1;
  for (const [mood, weight] of moodWeights.entries()) {
    if (weight > bestWeight) { bestWeight = weight; dominantMood = mood; }
  }
  if (moodSequence.length === 0) moodSequence.push(dominantMood);

  const profile = MOOD_PROFILES[dominantMood];
  const avgCutSec = episode.cuts.length > 0 ? totalDurationSec / episode.cuts.length : 6;
  const paceOffset = avgCutSec <= 3.5 ? 6 : avgCutSec >= 10 ? -6 : 0;
  const bpmMin = Math.max(54, profile.bpmMin + paceOffset);
  const bpmMax = Math.max(bpmMin + 8, profile.bpmMax + paceOffset);

  const s1 = roundTenth(totalDurationSec * 0.22);
  const s2 = roundTenth(totalDurationSec * 0.62);
  const s3 = roundTenth(totalDurationSec * 0.86);
  const climaxMood = moodSequence.find((m) => m === "battle" || m === "tension" || m === "horror") ?? moodSequence[Math.min(1, moodSequence.length - 1)] ?? dominantMood;
  const outroMood = moodSequence.at(-1) ?? dominantMood;

  const arcSegments: readonly MotionFlowMusicArcSegment[] = [
    { stage: "opening", startSec: 0, endSec: s1, mood: moodSequence[0]!, labelKo: "도입", labelEn: "Opening" },
    { stage: "development", startSec: s1, endSec: s2, mood: dominantMood, labelKo: "전개", labelEn: "Development" },
    { stage: "climax", startSec: s2, endSec: s3, mood: climaxMood, labelKo: "절정", labelEn: "Climax" },
    { stage: "outro", startSec: s3, endSec: totalDurationSec, mood: outroMood, labelKo: "여운", labelEn: "Outro" },
  ];

  const duckSummary = duckingWindows.length > 0
    ? `Keep clean 300Hz-2.5kHz headroom for ${duckingWindows.length} Korean dialogue ducking windows (${duckingWindows.slice(0, 4).map((w) => `${w.startSec.toFixed(1)}-${w.endSec.toFixed(1)}s`).join(", ")}).`
    : "Keep clean balanced instrumental dynamics without vocals or lyrics.";

  const promptEn = [
    `Instrumental webtoon episode soundtrack for Flow Music (Lyria 4) titled "${title}": ${profile.moodEn}.`,
    `Duration: ${totalDurationSec.toFixed(1)}s across ${Math.max(1, episode.cuts.length)} cuts, ${bpmMin}-${bpmMax} BPM.`,
    `Instrumentation: ${profile.instrumentsEn}.`,
    `Scene arc: ${arcSegments.map((seg) => `${seg.startSec.toFixed(1)}-${seg.endSec.toFixed(1)}s ${seg.labelEn} (${MOOD_PROFILES[seg.mood].labelEn})`).join("; ")}.`,
    `${duckSummary} Strictly instrumental, loop-friendly tail, no vocals or lyrics.`,
  ].join(" ");

  const ffmpegMasteringCommand = [
    `ffmpeg -i "flow-score.wav" -af "loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json" -f null -`,
    `ffmpeg -i "flow-score.wav" -af "loudnorm=I=-14:TP=-1.0:LRA=11:measured_I=-16.0:measured_LRA=7.0:measured_TP=-1.5:measured_thresh=-26.0:offset=0.0:linear=true" -ar 48000 -c:a libmp3lame -b:a 192k "motion-bgm-14lufs.mp3"`,
  ].join("\n");

  const clipboardText = [
    "=== TOONSTUDIO MOTION WEBTOON -> FLOW MUSIC (LYRIA 4) ===",
    `Episode: ${title} | Dominant Mood: ${profile.labelKo} (${dominantMood}) | ${totalDurationSec.toFixed(1)}s | ${bpmMin}-${bpmMax} BPM`,
    `Ducking Windows: ${duckingWindows.length} | Separate Flow Music wallet (${FLOW_MUSIC_STUDIO_URL})`,
    "", promptEn, "", "--- -14 LUFS 2-Pass FFmpeg ---", ffmpegMasteringCommand,
  ].join("\n");

  return {
    episodeId: episode.id, episodeTitle: title, dominantMood, moodSequence, totalDurationSec,
    bpmRange: { min: bpmMin, max: bpmMax, label: `${bpmMin}–${bpmMax} BPM` },
    duckingWindows, arcSegments, promptEn, ffmpegMasteringCommand, clipboardText,
    musicUrl: FLOW_MUSIC_STUDIO_URL, executionMode: "plan-only", accountVerified: false, creditPool: "flow-music-lyria-4",
  };
}

/** Pure-JS SHA-256 fallback when crypto.subtle is unavailable (non-secure context). */
function sha256FallbackHex(data: Uint8Array): string {
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const paddedLen = (((data.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLen = data.length * 8;
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  const w = new Uint32Array(64);
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = r(w[i - 15]!, 7) ^ r(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = r(w[i - 2]!, 17) ^ r(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + k[i]! + w[i]!) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  return Array.from(h, (v) => v.toString(16).padStart(8, "0")).join("");
}

export async function computeSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256FallbackHex(bytes);
}

export async function importFlowMusicAudioFile(
  file: File,
  options: { readonly decodeAudioData?: (data: ArrayBuffer) => Promise<AudioBufferLike>; readonly nowIso?: string } = {},
): Promise<MotionCustomBgmPcm> {
  if (!Number.isFinite(file.size) || file.size <= 0) throw new Error("비어 있는 오디오 파일은 불러올 수 없어요.");
  if (file.size > FLOW_MUSIC_MAX_BYTES) throw new Error("오디오 파일은 최대 20MB 이하만 불러올 수 있어요.");
  const rawBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(rawBuffer);
  const validation = validateFlowMusicAudioFile(file, bytes.subarray(0, 16));
  if (!validation.ok) throw new Error(validation.reasonKo);

  const sha256Hex = await computeSha256Hex(bytes);
  let decoded: AudioBufferLike;
  if (options.decodeAudioData) {
    decoded = await options.decodeAudioData(rawBuffer.slice(0));
  } else {
    if (typeof AudioContext === "undefined") throw new Error("이 브라우저에서는 오디오 디코딩(AudioContext)을 지원하지 않아요.");
    const ctx = new AudioContext();
    try { decoded = await ctx.decodeAudioData(rawBuffer.slice(0)); } finally { await ctx.close(); }
  }
  if (!Number.isFinite(decoded.duration) || decoded.duration < 1 || decoded.duration > FLOW_MUSIC_MAX_DURATION_SEC) {
    throw new Error("Flow Music 오디오 길이는 1초 이상 300초(5분) 이하만 불러올 수 있어요.");
  }
  if (!Number.isFinite(decoded.sampleRate) || decoded.sampleRate < 8000 || decoded.sampleRate > 192000) {
    throw new Error("지원하지 않는 오디오 샘플레이트예요.");
  }
  const leftSrc = decoded.getChannelData(0);
  if (!leftSrc || leftSrc.length === 0) throw new Error("오디오 채널 데이터를 읽지 못했어요.");
  const samples = new Float32Array(leftSrc.length);
  samples.set(leftSrc);
  let rightSamples: Float32Array | undefined;
  if (decoded.numberOfChannels >= 2) {
    const rightSrc = decoded.getChannelData(1);
    if (rightSrc && rightSrc.length === leftSrc.length) { rightSamples = new Float32Array(rightSrc.length); rightSamples.set(rightSrc); }
  }

  return {
    samples, rightSamples, sampleRate: decoded.sampleRate,
    durationSec: Math.round(decoded.duration * 1000) / 1000, gain: FLOW_MUSIC_DEFAULT_GAIN, fadeInSec: 0.6, fadeOutSec: 1.2,
    receipt: {
      provider: "google-flow-music", model: "lyria-4", requiresCommercialRightsCheck: true,
      storageScope: "session-memory-only", fileName: validation.fileName, detectedFormat: validation.detectedFormat,
      mimeType: validation.mimeType, byteLength: validation.byteLength,
      durationSec: Math.round(decoded.duration * 1000) / 1000, sampleRate: decoded.sampleRate,
      channels: rightSamples ? 2 : 1, sha256Hex, importedAtIso: options.nowIso ?? new Date().toISOString(),
    },
  };
}

/** 커스텀 Flow Music PCM을 에피소드 재생 시각(초)에서 심리스 루프·페이드 보간으로 샘플링한다. */
export function sampleMotionCustomBgmAudio(
  bgm: MotionCustomBgmPcm,
  absSec: number,
  totalDurationSec: number,
  channel: 0 | 1 = 0,
): number {
  const source = channel === 1 && bgm.rightSamples ? bgm.rightSamples : bgm.samples;
  if (source.length === 0 || !(bgm.sampleRate > 0)) return 0;
  const srcDurationSec = source.length / bgm.sampleRate;
  if (!(srcDurationSec > 0)) return 0;

  const loopSec = ((absSec % srcDurationSec) + srcDurationSec) % srcDurationSec;
  const readAt = (sec: number): number => {
    const pos = sec * bgm.sampleRate;
    const lo = Math.floor(pos) % source.length;
    const hi = (lo + 1) % source.length;
    const frac = pos - Math.floor(pos);
    const s0 = source[lo] ?? 0;
    const s1 = source[hi] ?? s0;
    return s0 + (s1 - s0) * frac;
  };

  let sample = readAt(loopSec);
  const xfade = Math.min(0.12, srcDurationSec * 0.08);
  if (xfade > 0.005 && srcDurationSec > xfade * 3 && loopSec > srcDurationSec - xfade) {
    const blend = (loopSec - (srcDurationSec - xfade)) / xfade;
    const headSample = readAt(loopSec - (srcDurationSec - xfade));
    sample = sample * (1 - blend) + headSample * blend;
  }

  let env = 1;
  const fadeIn = Math.max(0, Math.min(bgm.fadeInSec, totalDurationSec * 0.3));
  const fadeOut = Math.max(0, Math.min(bgm.fadeOutSec, totalDurationSec * 0.35));
  if (fadeIn > 0 && absSec < fadeIn) env *= Math.max(0, absSec / fadeIn);
  if (fadeOut > 0 && totalDurationSec - absSec < fadeOut) env *= Math.max(0, (totalDurationSec - absSec) / fadeOut);
  return Number.isFinite(sample) ? sample * env : 0;
}

/** MotionWebtoonPage -> MotionWebtoonExportPanel 세션 메모리 커스텀 BGM 브리지. */
export const MotionCustomBgmContext = createContext<MotionCustomBgmPcm | null>(null);
export function useMotionCustomBgm(): MotionCustomBgmPcm | null { return useContext(MotionCustomBgmContext); }
