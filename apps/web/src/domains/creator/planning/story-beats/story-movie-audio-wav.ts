/**
 * 무비 타임라인 온디바이스 절차적 폴리(Foley) 2채널 스테레오(Constant-Power Panning + 클립 이퀄파워 크로스페이드)
 * 16비트 PCM RIFF WAV 인코더 및 48바 RMS 파형 엔벨로프 추출기.
 *
 * - 외부 음원 파일 의존 없이 상업 이용이 100% 자유로운 자체 물리 모델 파형(빗소리·발걸음·효과음·시계·바람)을
 *   사전 할당된 Float32Array 스테레오 버퍼에서 합성해 표준 2채널 `.wav` 바이너리와 실시간 파형 막대를 생성한다.
 */
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type MovieSfxPresetId,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export const MOVIE_AUDIO_SAMPLE_RATE = 22_050;
export const MOVIE_AUDIO_CHANNELS = 2;
const MAX_SYNTH_SECONDS = 120;

function nextLcg(seed: number): number {
  return (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
}

function lcgSigned(seed: number): number {
  return seed / 2_147_483_648 - 1;
}

function renderClipSfxIntoStereoMix(options: {
  readonly mixL: Float32Array;
  readonly mixR: Float32Array;
  readonly startSample: number;
  readonly sampleCount: number;
  readonly preset: MovieSfxPresetId;
  readonly stereoPan: number;
  readonly cameraSweepPan: number;
  readonly fadeIn: boolean;
  readonly fadeOut: boolean;
  readonly reversed: boolean;
  readonly seedBase: number;
}): void {
  const { mixL, mixR, startSample, sampleCount, preset, fadeIn, fadeOut, reversed } = options;
  if (sampleCount <= 0) return;

  let rng = (options.seedBase ^ 0x9e3779b9) >>> 0;
  let lpState = 0;
  let bpState = 0;
  const fadeSamples = Math.min(Math.floor(sampleCount * 0.25), Math.floor(MOVIE_AUDIO_SAMPLE_RATE * 0.35));
  const xfadeEdge = Math.min(Math.floor(sampleCount * 0.12), Math.floor(MOVIE_AUDIO_SAMPLE_RATE * 0.16));

  for (let i = 0; i < sampleCount; i += 1) {
    const dstIdx = startSample + i;
    if (dstIdx < 0 || dstIdx >= mixL.length) break;

    const localIdx = reversed ? sampleCount - 1 - i : i;
    const tSec = localIdx / MOVIE_AUDIO_SAMPLE_RATE;
    const progress = i / Math.max(1, sampleCount - 1);
    rng = nextLcg(rng);
    const white = lcgSigned(rng);

    let sample: number;
    if (preset === "rain") {
      lpState = lpState * 0.86 + white * 0.14;
      const dropGate = (rng & 0x03ff) === 7 ? 0.28 : 0;
      sample = lpState * 0.32 + dropGate * Math.sin(2 * Math.PI * 1_420 * tSec);
    } else if (preset === "footstep") {
      const stepPeriod = 0.55;
      const phase = tSec % stepPeriod;
      const env = phase < 0.11 ? Math.exp(-phase * 38) : 0;
      lpState = lpState * 0.78 + white * 0.22;
      sample = env * (Math.sin(2 * Math.PI * 92 * phase) * 0.55 + lpState * 0.35);
    } else if (preset === "impact") {
      const env = tSec < 0.85 ? Math.exp(-tSec * 6.2) : 0;
      const sweepHz = 42 + 135 * Math.exp(-tSec * 14);
      const transient = tSec < 0.045 ? white * Math.exp(-tSec * 70) * 0.5 : 0;
      sample = env * Math.sin(2 * Math.PI * sweepHz * tSec) * 0.72 + transient;
    } else if (preset === "clock") {
      const beat = tSec % 0.5;
      const isTick = Math.floor(tSec * 2) % 2 === 0;
      const freq = isTick ? 2_150 : 1_680;
      const env = beat < 0.03 ? Math.exp(-beat * 145) : 0;
      sample = env * Math.sin(2 * Math.PI * freq * beat) * 0.52;
    } else if (preset === "wind") {
      const lfo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.42 * tSec);
      lpState = lpState * (0.93 - lfo * 0.06) + white * 0.09;
      bpState = bpState * 0.88 + (lpState - bpState) * 0.18;
      sample = bpState * (0.45 + 0.35 * lfo);
    } else {
      sample = tSec < 0.03 ? Math.sin(2 * Math.PI * 440 * tSec) * Math.exp(-tSec * 120) * 0.04 : 0;
    }

    let gain = 1;
    if (fadeIn && fadeSamples > 0 && i < fadeSamples) {
      gain *= Math.sin((0.5 * Math.PI * i) / fadeSamples);
    } else if (xfadeEdge > 0 && i < xfadeEdge) {
      gain *= Math.sin((0.5 * Math.PI * i) / xfadeEdge);
    }
    if (fadeOut && fadeSamples > 0 && i > sampleCount - fadeSamples) {
      const rem = sampleCount - i;
      gain *= Math.sin((0.5 * Math.PI * rem) / fadeSamples);
    } else if (xfadeEdge > 0 && i > sampleCount - xfadeEdge) {
      const rem = sampleCount - i;
      gain *= Math.sin((0.5 * Math.PI * rem) / xfadeEdge);
    }

    // 등전력(Constant-Power) 스테레오 패닝: pan in [-1..1] -> theta in [0..PI/2]
    const dynamicPan = Math.max(-1, Math.min(1, options.stereoPan + options.cameraSweepPan * (progress - 0.5)));
    const panAngle = (dynamicPan + 1) * 0.25 * Math.PI;
    const gainL = Math.cos(panAngle);
    const gainR = Math.sin(panAngle);

    mixL[dstIdx] = (mixL[dstIdx] ?? 0) + sample * gain * gainL;
    mixR[dstIdx] = (mixR[dstIdx] ?? 0) + sample * gain * gainR;
  }
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i);
  }
}

/**
 * 무비 타임라인의 전체 클립 효과음·스테레오 패닝·이퀄파워 크로스페이드·배속을 합성해
 * 표준 2채널 스테레오 16비트 PCM `.wav` 바이트를 생성한다.
 */
export function synthesizeMovieTimelineWavBytes(
  timeline: StoryMovieTimelineState,
  sampleRate = MOVIE_AUDIO_SAMPLE_RATE,
): Uint8Array {
  const safeRate = Math.max(8_000, Math.min(44_100, Math.round(sampleRate)));
  const totalSec = Math.max(0.5, Math.min(MAX_SYNTH_SECONDS, totalMovieTimelineDurationSec(timeline)));
  const totalFrames = Math.max(1, Math.round(totalSec * safeRate));
  const mixL = new Float32Array(totalFrames);
  const mixR = new Float32Array(totalFrames);
  const overlapFrames = Math.floor(safeRate * 0.14);

  let cursorFrame = 0;
  timeline.clips.forEach((clip, idx) => {
    const durSec = effectiveClipDurationSec(clip);
    const clipFrames = Math.max(1, Math.round(durSec * safeRate));
    const startSample = idx > 0 ? Math.max(0, cursorFrame - overlapFrames) : cursorFrame;
    const renderFrames = idx > 0 ? Math.min(totalFrames - startSample, clipFrames + overlapFrames) : clipFrames;
    const sweep = clip.cameraMotion === "shake" ? 0.35 : clip.cameraMotion === "zoom-in" ? 0.12 : 0;

    renderClipSfxIntoStereoMix({
      mixL,
      mixR,
      startSample,
      sampleCount: renderFrames,
      preset: clip.sfxPresetId,
      stereoPan: clip.stereoPan ?? 0,
      cameraSweepPan: sweep,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      reversed: clip.reversed,
      seedBase: (idx + 1) * 7919,
    });
    cursorFrame += clipFrames;
  });

  const blockAlign = MOVIE_AUDIO_CHANNELS * 2;
  const dataBytes = totalFrames * blockAlign;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);

  writeAscii(wav, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(wav, 8, "WAVE");
  writeAscii(wav, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, MOVIE_AUDIO_CHANNELS, true); // 2채널 스테레오
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(wav, 36, "data");
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < totalFrames; i += 1) {
    const pcmL = Math.max(-32_768, Math.min(32_767, Math.round(Math.tanh(mixL[i] ?? 0) * 30_000)));
    const pcmR = Math.max(-32_768, Math.min(32_767, Math.round(Math.tanh(mixR[i] ?? 0) * 30_000)));
    const off = 44 + i * 4;
    view.setInt16(off, pcmL, true);
    view.setInt16(off + 2, pcmR, true);
  }
  return wav;
}

/**
 * 합성된 RIFF WAV PCM 바이트에서 지정된 막대 개수(`barCount`)만큼 정규화된 RMS 음압 엔벨로프(0.08~1.0)를 추출한다.
 */
export function computeMovieWaveformBars(wavBytes: Uint8Array, barCount = 48): Float32Array {
  const safeBars = Math.max(8, Math.min(128, Math.round(barCount)));
  const bars = new Float32Array(safeBars);
  if (wavBytes.byteLength <= 44) {
    bars.fill(0.1);
    return bars;
  }
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const channels = Math.max(1, Math.min(2, view.getUint16(22, true)));
  const blockAlign = channels * 2;
  const totalFrames = Math.floor((wavBytes.byteLength - 44) / blockAlign);
  if (totalFrames <= 0) {
    bars.fill(0.1);
    return bars;
  }

  let peakRms = 1e-5;
  for (let b = 0; b < safeBars; b += 1) {
    const f0 = Math.floor((b * totalFrames) / safeBars);
    const f1 = Math.max(f0 + 1, Math.floor(((b + 1) * totalFrames) / safeBars));
    let sqAcc = 0;
    let count = 0;
    const step = Math.max(1, Math.floor((f1 - f0) / 64));
    for (let f = f0; f < f1 && f < totalFrames; f += step) {
      const off = 44 + f * blockAlign;
      const sL = view.getInt16(off, true) / 32_768;
      const sR = channels === 2 ? view.getInt16(off + 2, true) / 32_768 : sL;
      sqAcc += 0.5 * (sL * sL + sR * sR);
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(sqAcc / count) : 0;
    bars[b] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  for (let b = 0; b < safeBars; b += 1) {
    bars[b] = Number(Math.max(0.08, Math.min(1, (bars[b] ?? 0) / peakRms)).toFixed(3));
  }
  return bars;
}

export function encodeWavBytesToDataUrl(wavBytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x4000;
  for (let offset = 0; offset < wavBytes.length; offset += chunk) {
    const sub = wavBytes.subarray(offset, Math.min(wavBytes.length, offset + chunk));
    for (let i = 0; i < sub.length; i += 1) bin += String.fromCharCode(sub[i] ?? 0);
  }
  return `data:audio/wav;base64,${btoa(bin)}`;
}

export function triggerStoryWavDownload(filename: string, wavBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(wavBytes.byteLength);
    copy.set(wavBytes);
    const blob = new Blob([copy.buffer], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
