/**
 * 3D 블로킹 연동 Woodworth 구면 두부 바이노럴 공간음향(ITD 양이 시간차 + 두부 차폐 ILD 저역통과) 및
 * 장면 조명 무드별 절차적 환경 앰비언스 베드(빗소리·야간 도심·황혼 바람·룸톤) 스테레오 WAV 합성기.
 *
 * - 샘플 루프 내부 힙 할당 0건: 사전 할당된 `Float32Array` 지연 링(Delay Ring)과 1차 IIR 필터만으로
 *   양쪽 귀 도달 시간차(최대 ±0.66ms) 및 반대편 귀 고역 감쇠를 물리적으로 재현한다.
 */
import type { PlotrCutCard, PlotrDocumentState, PlotrLightingMoodId } from "./story-beat-types";
import {
  MAX_MOVIE_AUDIO_SECONDS,
  MOVIE_AUDIO_CHANNELS,
  MOVIE_AUDIO_SAMPLE_RATE,
} from "./story-movie-audio-wav";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type MovieSfxPresetId,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

const HEAD_RADIUS_M = 0.0875;
const SPEED_OF_SOUND_MPS = 343.0;

export interface BinauralClipCueMetrics {
  readonly azimuthDeg: number;
  readonly distanceMeters: number;
  readonly itdMicrosec: number;
}

function nextLcg(seed: number): number {
  return (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
}

function lcgSigned(seed: number): number {
  return seed / 2_147_483_648 - 1;
}

/**
 * 컷의 3D 블로킹(`blocking3d`) 또는 카메라 측(`cameraSide`)·스테레오 패닝으로부터
 * 청자(카메라) 기준 음원 방위각(`-90°..+90°`), 거리(`m`), Woodworth 양이 도달 시간차(`μs`)를 산출한다.
 */
export function resolveClipBinauralSpatialCue(
  cut: PlotrCutCard | undefined,
  fallbackStereoPan = 0,
): BinauralClipCueMetrics {
  let azimuthRad: number;
  let distanceMeters: number;

  if (cut?.blocking3d) {
    const b = cut.blocking3d;
    const [a, p] = b.actors;
    const midX = (a.x + p.x) * 0.5;
    const midZ = (a.z + p.z) * 0.5;
    const camAz = (b.cameraAzimuthDeg * Math.PI) / 180;
    const camX = midX + Math.sin(camAz) * 112;
    const camZ = midZ + Math.cos(camAz) * 112;

    // 카메라가 바라보는 정면 단위벡터(mid 방향)와 우측 단위벡터
    const lookX = midX - camX;
    const lookZ = midZ - camZ;
    const lookLen = Math.hypot(lookX, lookZ) || 1;
    const fwdX = lookX / lookLen;
    const fwdZ = lookZ / lookLen;
    // 탑다운 평면(X 우측, Z 하방)에서 전방(fwdX, fwdZ) 기준 우측 벡터 = (-fwdZ, fwdX)
    const rightX = -fwdZ;
    const rightZ = fwdX;

    // 주 발화자(actor-a) 벡터
    const relX = a.x - camX;
    const relZ = a.z - camZ;
    const fwdProj = Math.max(12, relX * fwdX + relZ * fwdZ);
    const rightProj = relX * rightX + relZ * rightZ;
    azimuthRad = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, Math.atan2(rightProj, fwdProj)));
    distanceMeters = Number(Math.max(0.65, Math.min(8.0, Math.hypot(relX, relZ) / 60)).toFixed(3));
  } else {
    const sidePan =
      cut?.cameraSide === "left" ? -0.62 : cut?.cameraSide === "right" ? 0.62 : fallbackStereoPan;
    const clampedPan = Math.max(-1, Math.min(1, sidePan));
    azimuthRad = clampedPan * (Math.PI * 0.44);
    distanceMeters = cut?.framingPreset === "closeup" ? 1.05 : cut?.framingPreset === "full" ? 3.4 : 1.9;
  }

  // Woodworth 구면 두부 회절 공식: ITD = (a / c) * (|θ| + sin|θ|) * sign(θ)
  const absTheta = Math.abs(azimuthRad);
  const itdSec = (HEAD_RADIUS_M / SPEED_OF_SOUND_MPS) * (absTheta + Math.sin(absTheta)) * Math.sign(azimuthRad);

  return {
    azimuthDeg: Number(((azimuthRad * 180) / Math.PI).toFixed(1)),
    distanceMeters,
    itdMicrosec: Math.round(itdSec * 1_000_000),
  };
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) target[offset + i] = text.charCodeAt(i);
}

function evalMonoFoleySample(preset: MovieSfxPresetId, tSec: number, white: number, rng: number, state2: Float32Array): number {
  let lp = state2[0] ?? 0;
  let bp = state2[1] ?? 0;
  let out: number;
  if (preset === "rain") {
    lp = lp * 0.85 + white * 0.15;
    const drop = (rng & 0x03ff) === 11 ? 0.3 : 0;
    out = lp * 0.34 + drop * Math.sin(2 * Math.PI * 1_480 * tSec);
  } else if (preset === "footstep") {
    const phase = tSec % 0.52;
    const env = phase < 0.11 ? Math.exp(-phase * 36) : 0;
    lp = lp * 0.76 + white * 0.24;
    out = env * (Math.sin(2 * Math.PI * 96 * phase) * 0.58 + lp * 0.36);
  } else if (preset === "impact") {
    const env = tSec < 0.9 ? Math.exp(-tSec * 5.8) : 0;
    const sweepHz = 44 + 140 * Math.exp(-tSec * 13);
    const transient = tSec < 0.04 ? white * Math.exp(-tSec * 72) * 0.52 : 0;
    out = env * Math.sin(2 * Math.PI * sweepHz * tSec) * 0.76 + transient;
  } else if (preset === "clock") {
    const beat = tSec % 0.5;
    const freq = Math.floor(tSec * 2) % 2 === 0 ? 2_160 : 1_690;
    const env = beat < 0.03 ? Math.exp(-beat * 145) : 0;
    out = env * Math.sin(2 * Math.PI * freq * beat) * 0.54;
  } else if (preset === "wind") {
    const lfo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.44 * tSec);
    lp = lp * (0.93 - lfo * 0.05) + white * 0.09;
    bp = bp * 0.88 + (lp - bp) * 0.19;
    out = bp * (0.48 + 0.34 * lfo);
  } else {
    // sfxPresetId === "none" 이어도 바이노럴 공간 확인용 미세 앰비언트 존재감 펄스 생성
    const env = tSec < 0.35 ? Math.exp(-tSec * 9.5) : 0;
    out = env * Math.sin(2 * Math.PI * 260 * tSec) * 0.22;
  }
  state2[0] = lp;
  state2[1] = bp;
  return out;
}

export interface BinauralSpatialMixResult {
  readonly wavBytes: Uint8Array;
  readonly sampleRate: number;
  readonly clipCues: readonly BinauralClipCueMetrics[];
}

/**
 * 무비 타임라인과 3D 블로킹 문서를 결합하여 Woodworth ITD + 두부 차폐 ILD + 환경 앰비언스 베드가 합성된
 * 2채널 바이노럴 공간음향 16비트 PCM `.wav` 바이트를 생성한다.
 */
export function synthesizeBinauralSpatialMovieWavBytes(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
  sampleRate = MOVIE_AUDIO_SAMPLE_RATE,
): BinauralSpatialMixResult {
  const safeRate = Number.isFinite(sampleRate)
    ? Math.max(8_000, Math.min(44_100, Math.round(sampleRate)))
    : MOVIE_AUDIO_SAMPLE_RATE;
  const durationSec = totalMovieTimelineDurationSec(timeline);
  if (!Number.isFinite(durationSec) || durationSec > MAX_MOVIE_AUDIO_SECONDS) {
    throw new RangeError("Binaural soundtrack exceeds supported duration");
  }
  const totalSec = Math.max(0.5, durationSec);
  const totalFrames = Math.max(1, Math.round(totalSec * safeRate));
  const mixL = new Float32Array(totalFrames);
  const mixR = new Float32Array(totalFrames);

  // 1) 장면 조명 무드 기반 연속 스테레오 디코릴레이션 환경 앰비언스 베드 합성
  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));
  const dominantMood: PlotrLightingMoodId =
    doc?.cuts[0]?.lightingMood ?? "sunset";
  let ambRngL = 0x13579bdf;
  let ambRngR = 0x2468ace1;
  let ambLpL = 0;
  let ambLpR = 0;
  const ambGain = dominantMood === "rain" ? 0.085 : dominantMood === "neon-night" ? 0.06 : 0.045;

  for (let i = 0; i < totalFrames; i += 1) {
    ambRngL = nextLcg(ambRngL);
    ambRngR = nextLcg(ambRngR);
    const wL = lcgSigned(ambRngL);
    const wR = lcgSigned(ambRngR);
    const pole = dominantMood === "rain" ? 0.82 : 0.94;
    ambLpL = ambLpL * pole + wL * (1 - pole);
    ambLpR = ambLpR * pole + wR * (1 - pole);
    const hum = dominantMood === "neon-night" ? Math.sin((2 * Math.PI * 120 * i) / safeRate) * 0.015 : 0;
    mixL[i] = ambLpL * ambGain + hum;
    mixR[i] = ambLpR * ambGain + hum;
  }

  // 2) 클립별 Woodworth ITD 분수 지연 링 + 반대편 귀 두부 차폐 ILD 합성 (루프 내 힙 할당 0건)
  const delayRing = new Float32Array(128);
  const foleyState = new Float32Array(2);
  const clipCues: BinauralClipCueMetrics[] = [];

  let cursorFrame = 0;
  timeline.clips.forEach((clip, idx) => {
    const cut = cutById.get(clip.sourceCutId);
    const cue = resolveClipBinauralSpatialCue(cut, clip.stereoPan ?? 0);
    clipCues.push(cue);

    const durSec = effectiveClipDurationSec(clip);
    const clipFrames = Math.max(1, Math.round(durSec * safeRate));
    const distAtten = 1 / Math.max(0.85, 0.55 + 0.45 * cue.distanceMeters);

    // azimuth > 0 이면 우측 음원 -> 우측 귀가 먼저 도달, 좌측 귀가 |itdSamples| 지연 + 저역 차폐
    const itdSamplesSigned = (cue.itdMicrosec / 1_000_000) * safeRate;
    const delayL = itdSamplesSigned > 0 ? itdSamplesSigned : 0;
    const delayR = itdSamplesSigned < 0 ? -itdSamplesSigned : 0;
    const azNorm = Math.min(1, Math.abs(cue.azimuthDeg) / 90);

    // 두부 차폐(Head Shadow): 반대편 귀 고주파 감쇠 계수 & 레벨 감쇠
    const shadowAlphaL = itdSamplesSigned > 0 ? 0.32 + 0.52 * (1 - azNorm) : 1.0;
    const shadowAlphaR = itdSamplesSigned < 0 ? 0.32 + 0.52 * (1 - azNorm) : 1.0;
    const gainL = distAtten * (itdSamplesSigned > 0 ? 1 - 0.34 * azNorm : 1 + 0.12 * azNorm);
    const gainR = distAtten * (itdSamplesSigned < 0 ? 1 - 0.34 * azNorm : 1 + 0.12 * azNorm);

    delayRing.fill(0);
    foleyState.fill(0);
    let ringWrite = 0;
    let shadowStateL = 0;
    let shadowStateR = 0;
    let rng = ((idx + 1) * 15_485_863) >>> 0;

    const readDelayed = (delaySamp: number): number => {
      const d0 = Math.floor(delaySamp);
      const frac = delaySamp - d0;
      const idx0 = (ringWrite - d0 + 128) & 127;
      const idx1 = (ringWrite - d0 - 1 + 128) & 127;
      return (delayRing[idx0] ?? 0) * (1 - frac) + (delayRing[idx1] ?? 0) * frac;
    };

    for (let i = 0; i < clipFrames; i += 1) {
      const dst = cursorFrame + i;
      if (dst >= totalFrames) break;
      rng = nextLcg(rng);
      const white = lcgSigned(rng);
      const localIdx = clip.reversed ? clipFrames - 1 - i : i;
      const mono = evalMonoFoleySample(clip.sfxPresetId, localIdx / safeRate, white, rng, foleyState);

      delayRing[ringWrite] = mono;
      const rawL = readDelayed(delayL);
      const rawR = readDelayed(delayR);
      ringWrite = (ringWrite + 1) & 127;

      shadowStateL += shadowAlphaL * (rawL - shadowStateL);
      shadowStateR += shadowAlphaR * (rawR - shadowStateR);

      mixL[dst] = (mixL[dst] ?? 0) + shadowStateL * gainL;
      mixR[dst] = (mixR[dst] ?? 0) + shadowStateR * gainR;
    }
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
  view.setUint16(20, 1, true);
  view.setUint16(22, MOVIE_AUDIO_CHANNELS, true);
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

  return { wavBytes: wav, sampleRate: safeRate, clipCues };
}
