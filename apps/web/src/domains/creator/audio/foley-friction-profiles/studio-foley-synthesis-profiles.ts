/**
 * 스튜디오 물리 모델링 Foley 사운드의 매체별 합성 프로필·엔벨로프·초기 반사음(IR) 순수 계산 모듈.
 * - 외부 오디오 파일·브라우저 영속 저장소 없이 결정론적 파라미터와 Float32Array 버퍼만 산출한다.
 */
import { getWritingSubstrateAcousticProfile, type StudioWritingSubstrateId } from "./studio-live-friction-voice";
import { getPaperToothProfile, type StudioPaperTextureId } from "./studio-paper-and-pigment-physics";

export type StudioFoleySoundId =
  | "gpen-ink" | "graphite-pencil" | "watercolor-sable" | "oil-impasto" | "airbrush" | "eraser-scrub"
  | "alcohol-marker" | "charcoal-pastel" | "sumi-ink-brush"
  | "magnetic-detent" | "bubble-pop" | "panel-snap" | "page-turn";

export const STUDIO_FOLEY_SOUND_IDS: readonly StudioFoleySoundId[] = Object.freeze([
  "gpen-ink", "graphite-pencil", "watercolor-sable", "oil-impasto", "airbrush", "eraser-scrub",
  "alcohol-marker", "charcoal-pastel", "sumi-ink-brush",
  "magnetic-detent", "bubble-pop", "panel-snap", "page-turn",
]);

export type StudioFoleyChannelId = "foley" | "ui" | "ambience";
export type StudioFoleyPresetId = "quiet-atelier" | "lively-asmr" | "silent-focus";
export type StudioFoleyNoiseTexture = "velvet" | "pink" | "gritty";

const ATELIER_ROOM_IR_SEC = 0.085;

export const STUDIO_FOLEY_SOUND_CHANNELS: Readonly<Record<StudioFoleySoundId, StudioFoleyChannelId>> = Object.freeze({
  "gpen-ink": "foley", "graphite-pencil": "foley", "watercolor-sable": "foley",
  "oil-impasto": "foley", airbrush: "foley", "eraser-scrub": "foley",
  "alcohol-marker": "foley", "charcoal-pastel": "foley", "sumi-ink-brush": "foley",
  "magnetic-detent": "ui", "bubble-pop": "ui", "panel-snap": "ui", "page-turn": "ui",
});

export interface StudioFoleyStrokeParams {
  readonly phase?: "contact" | "drag";
  readonly speed01?: number;
  readonly pressure01?: number;
  readonly tilt01?: number;
  readonly paperTexture?: StudioPaperTextureId;
  readonly panNorm?: number;
  readonly gyroTiltDeg?: number;
  readonly surfaceSubstrate?: StudioWritingSubstrateId | null;
  readonly stepDistancePx?: number;
  readonly reversal01?: number;
}

export interface StudioFoleySynthesisProfile {
  readonly soundId: StudioFoleySoundId;
  readonly channel: StudioFoleyChannelId;
  readonly mode: "noise-band" | "dual-noise-tone" | "dual-formant-friction" | "tone-sweep" | "latch-transient";
  readonly filterType: BiquadFilterType;
  readonly baseFrequencyHz: number;
  readonly endFrequencyHz: number;
  readonly filterQ: number;
  readonly durationSec: number;
  readonly peakGain: number;
  readonly harmonicHz: number | null;
  readonly paperTexture: StudioPaperTextureId;
  readonly noiseTexture: StudioFoleyNoiseTexture;
  readonly bodyFrequencyHz: number | null;
  readonly bodyFilterQ: number | null;
  readonly bodyGainRatio: number;
  readonly stickSlipRateHz: number;
  readonly stickSlipDepth01: number;
  readonly attackRatio: number;
  readonly releaseRatio: number;
}

export type MutableStudioFoleySynthesisProfile = {
  -readonly [K in keyof StudioFoleySynthesisProfile]: StudioFoleySynthesisProfile[K];
};

export function createMutableFoleySynthesisProfile(): MutableStudioFoleySynthesisProfile {
  return {
    soundId: "gpen-ink",
    channel: "foley",
    mode: "dual-formant-friction",
    filterType: "bandpass",
    baseFrequencyHz: 2440,
    endFrequencyHz: 2123,
    filterQ: 3,
    durationSec: 0.068,
    peakGain: 0,
    harmonicHz: null,
    paperTexture: "manga-kent",
    noiseTexture: "gritty",
    bodyFrequencyHz: 710,
    bodyFilterQ: 2.3,
    bodyGainRatio: 0.38,
    stickSlipRateHz: 18,
    stickSlipDepth01: 0.21,
    attackRatio: 0.18,
    releaseRatio: 0.42,
  };
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;
const clamp01 = (v: number): number => clamp(v, 0, 1);

/** 클릭 팝이 0인 raised-cosine(Hann) 어택·릴리즈에 속도·종이결 stick-slip 진폭 변조를 결합한다. */
export function buildRaisedCosineStickSlipEnvelope(
  peakGain: number,
  durationSec: number,
  attackRatio: number,
  releaseRatio: number,
  stickSlipRateHz: number,
  stickSlipDepth01: number,
  phaseRad = 0,
  sampleCount = 48,
): Float32Array {
  const count = Math.max(8, Math.trunc(sampleCount));
  const curve = new Float32Array(count);
  const safePeak = clamp(peakGain, 0, 1);
  const safeDur = Math.max(0.01, durationSec);
  const atk = clamp(attackRatio, 0.08, 0.45);
  const relStart = Math.max(atk, 1 - clamp(releaseRatio, 0.12, 0.55));
  const depth = clamp(stickSlipDepth01, 0, 0.82);
  const rate = clamp(stickSlipRateHz, 0, 160);

  for (let i = 1; i < count - 1; i += 1) {
    const u = i / (count - 1);
    const win =
      u < atk
        ? 0.5 * (1 - Math.cos(Math.PI * (u / atk)))
        : u > relStart
          ? 0.5 * (1 + Math.cos(Math.PI * ((u - relStart) / (1 - relStart))))
          : 1;
    let mod = 1;
    if (depth > 0.001 && rate > 0.5) {
      const t = u * safeDur;
      const tooth1 = 0.5 * (1 - Math.cos(2 * Math.PI * rate * t + phaseRad));
      const tooth2 = 0.5 * (1 - Math.cos(2 * Math.PI * rate * 1.6180339 * t + phaseRad * 1.7));
      mod = Math.max(0.22, 1 - depth * (0.68 * tooth1 + 0.32 * tooth2));
    }
    curve[i] = safePeak * win * mod;
  }
  return curve;
}

/** 짧은 나무 책상·공방 초기 반사음(85ms) 임펄스 응답 샘플을 결정론적으로 생성한다. */
export function synthesizeAtelierRoomImpulseResponse(sampleRate: number): Float32Array {
  const sr = Math.max(8000, Math.trunc(sampleRate || 44100));
  const length = Math.max(256, Math.round(sr * ATELIER_ROOM_IR_SEC));
  const ir = new Float32Array(length);
  const earlyTaps: readonly (readonly [number, number])[] = [
    [2.4, 0.46], [5.7, -0.31], [9.8, 0.24], [15.3, -0.18],
    [22.6, 0.135], [31.8, -0.095], [44.5, 0.06], [61.0, -0.032],
  ];
  for (const [delayMs, amp] of earlyTaps) {
    const idx = Math.round((delayMs / 1000) * sr);
    if (idx >= 0 && idx < length) {
      ir[idx] = (ir[idx] ?? 0) + amp;
      if (idx + 1 < length) ir[idx + 1] = (ir[idx + 1] ?? 0) + amp * 0.32;
      if (idx + 2 < length) ir[idx + 2] = (ir[idx + 2] ?? 0) + amp * 0.12;
    }
  }
  let seed = 0x243f6a88;
  let lp = 0;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    lp = lp * 0.74 + ((seed / 4294967296) * 2 - 1) * 0.26;
    const fadeOut = i > length - 64 ? (length - 1 - i) / 64 : 1;
    ir[i] = clamp(((ir[i] ?? 0) + lp * Math.exp(-(i / sr) / 0.022) * 0.042) * fadeOut, -0.95, 0.95);
  }
  return ir;
}

function assignProfile(
  out: MutableStudioFoleySynthesisProfile,
  soundId: StudioFoleySoundId,
  channel: StudioFoleyChannelId,
  paperId: StudioPaperTextureId,
  contact: boolean,
  motionGain: number,
  mode: StudioFoleySynthesisProfile["mode"],
  filterType: BiquadFilterType,
  baseHz: number, endHz: number, q: number, dur: number, gain: number, harmonicHz: number | null,
  noiseTexture: StudioFoleyNoiseTexture, bodyHz: number | null, bodyQ: number | null, bodyRatio: number,
  slipRate: number, slipDepth: number, atk = 0.25, rel = 0.44,
): StudioFoleySynthesisProfile {
  out.soundId = soundId;
  out.channel = channel;
  out.mode = mode;
  out.filterType = filterType;
  out.paperTexture = paperId;
  out.noiseTexture = noiseTexture;
  out.baseFrequencyHz = Math.round(clamp(baseHz, 80, 12000));
  out.endFrequencyHz = Math.round(clamp(endHz, 60, 12000));
  out.filterQ = clamp(q, 0.5, 9);
  out.durationSec = clamp(contact ? dur * 0.55 : dur, 0.018, 0.35);
  out.peakGain = clamp01(gain * motionGain);
  out.harmonicHz = harmonicHz === null ? null : Math.round(harmonicHz);
  out.bodyFrequencyHz = bodyHz === null ? null : Math.round(bodyHz);
  out.bodyFilterQ = bodyQ === null ? null : (Number.isFinite(bodyQ) ? bodyQ : null);
  out.bodyGainRatio = clamp(bodyRatio, 0, 1.2);
  out.stickSlipRateHz = clamp(slipRate, 0, 140);
  out.stickSlipDepth01 = clamp(slipDepth, 0, 0.85);
  out.attackRatio = clamp(contact ? 0.14 : atk, 0.08, 0.45);
  out.releaseRatio = clamp(rel, 0.12, 0.55);
  return out;
}

/** 힙 할당 없이 기존 가변 프로필 버퍼에 결정론적 물리 파라미터를 기록한다. */
export function fillFoleySynthesisProfile(
  soundId: StudioFoleySoundId,
  params: StudioFoleyStrokeParams,
  out: MutableStudioFoleySynthesisProfile,
): StudioFoleySynthesisProfile {
  const v = clamp01(params.speed01 ?? 0.52);
  const p = clamp01(params.pressure01 ?? 0.56);
  const tilt = clamp01(params.tilt01 ?? 0.22);
  const paper = getPaperToothProfile(
    params.paperTexture ?? (params.surfaceSubstrate ? getWritingSubstrateAcousticProfile(params.surfaceSubstrate).paperTextureFallback : "manga-kent"),
  );
  const channel = STUDIO_FOLEY_SOUND_CHANNELS[soundId];
  const grainFactor = 0.84 + paper.acousticBrightness01 * 0.26;
  const toothDrag = 0.72 + paper.toothDepth01 * 0.52;
  const contact = channel === "foley" && params.phase === "contact";
  const drag = channel === "foley" && params.phase === "drag";
  const motionGain = drag ? 0.26 + 0.84 * Math.sqrt(v) : contact ? 0.66 : 1;

  switch (soundId) {
    case "gpen-ink": { // 금속 촉 2.5~4.9kHz 어택 스크래치 + 브리스톨 글라이드 + 펜대 중역 공명
      const baseHz = (2440 + v * 1560 + p * 430) * grainFactor;
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", baseHz, baseHz * (0.87 - v * 0.04),
        3.0 + (1 - tilt) * 1.85 + paper.toothDepth01 * 1.05, 0.052 + (1 - v) * 0.034,
        0.16 + p * 0.31 + v * 0.18, null, "gritty", 710 + p * 240 + v * 135, 2.3, 0.38 + p * 0.14,
        18 + v * 60 * (0.55 + paper.toothDepth01 * 0.65), 0.21 + paper.toothDepth01 * 0.33, 0.18, 0.42,
      );
    }
    case "graphite-pencil": { // 4B 흑연 이중 대역 종이결(900~2400Hz) + 260~420Hz 삼나무 배럴 공명
      const baseHz = (980 + paper.grainFrequencyHz * 0.62 + v * 780) * (1 - tilt * 0.34);
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", baseHz, baseHz * 0.86,
        2.5 + paper.toothDepth01 * 2.2 - tilt * 1.2, 0.074 + tilt * 0.042,
        (0.18 + p * 0.33 + tilt * 0.16) * toothDrag, null, "pink", 345 + (1 - tilt) * 48 + p * 26, 3.4, 0.46 + tilt * 0.18,
        14 + v * 46 * (0.5 + paper.toothDepth01 * 0.8), 0.25 + paper.toothDepth01 * 0.36 + tilt * 0.12, 0.24, 0.44,
      );
    }
    case "watercolor-sable": // 모래 긁힘 0, 실키한 젖은 모필 저중역(380~860Hz) 부드러운 확산
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "lowpass", 385 + v * 420 + paper.absorbency01 * 150, 290 + v * 260,
        0.7 + paper.capillarySpread01 * 0.32, 0.12 + (1 - v) * 0.065,
        0.13 + p * 0.22 + v * 0.14, null, "velvet", 240 + v * 105 + paper.absorbency01 * 55, 1.05, 0.42,
        7 + v * 18, 0.04 + paper.toothDepth01 * 0.06, 0.38, 0.5,
      );
    case "alcohol-marker": { // 부드러운 펠트팁 1.1~1.9kHz 글라이드 + 따뜻한 저중역 펠트 본체 공명
      const baseHz = 1110 + v * 580 + p * 145 + paper.acousticBrightness01 * 110;
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", baseHz, baseHz * 0.91,
        1.55 + (1 - tilt) * 0.65, 0.088 + (1 - v) * 0.04, 0.15 + p * 0.23 + v * 0.15, null, "velvet",
        430 + p * 95 + (1 - tilt) * 35, 2.4, 0.42, 9 + v * 24, 0.06 + paper.toothDepth01 * 0.1, 0.3, 0.48,
      );
    }
    case "charcoal-pastel": { // 거친 목탄/초크 섬유질 드래그 + 바스락거리는 미세 입자 크래클
      const baseHz = (960 + paper.grainFrequencyHz * 0.56 + v * 960) * (1 - tilt * 0.22);
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", baseHz, baseHz * 0.84,
        1.15 + paper.toothDepth01 * 1.1 - tilt * 0.35, 0.088 + tilt * 0.045,
        (0.2 + p * 0.34 + tilt * 0.16) * toothDrag, null, "gritty", 260 + p * 130 + paper.toothDepth01 * 90, 1.6, 0.58 + tilt * 0.16,
        12 + v * 46 * (0.6 + paper.toothDepth01 * 0.9), 0.42 + paper.toothDepth01 * 0.34 + tilt * 0.1, 0.22, 0.42,
      );
    }
    case "sumi-ink-brush": // 촉촉한 동양화 붓모 저중역 쓸림 + 모세관 유체 스윕
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", 360 + v * 420 + (1 - p) * 140 + paper.absorbency01 * 120,
        280 + v * 280, 1.15 + p * 0.55, 0.108 + (1 - v) * 0.06, 0.16 + p * 0.24 + v * 0.18, null, "velvet",
        1140 + v * 420 + paper.toothDepth01 * 240, 1.8, 0.28 + (1 - p) * 0.14,
        10 + v * 34 * (0.5 + paper.toothDepth01 * 0.6), 0.12 + paper.toothDepth01 * 0.2, 0.3, 0.48,
      );
    case "oil-impasto": // 점성 높은 버터 스크래프 + 리넨 캔버스 직조 저역
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", 560 + p * 360 + v * 340 + paper.toothDepth01 * 180,
        400 + p * 220, 2.1 + p * 1.4, 0.095 + p * 0.05, (0.2 + p * 0.34 + tilt * 0.14) * toothDrag, null, "gritty",
        165 + p * 75 + paper.toothDepth01 * 55, 2.8, 0.64 + p * 0.14,
        10 + v * 38 * (0.6 + paper.toothDepth01 * 0.7), 0.34 + paper.toothDepth01 * 0.3 + p * 0.12, 0.26, 0.44,
      );
    case "airbrush":
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "highpass", 1740 + p * 1020 + v * 620, 1520 + p * 780,
        0.68 + v * 0.36, 0.128 + p * 0.056, 0.1 + p * 0.25, null, "velvet",
        860 + p * 310, 1.25, 0.24, 5 + v * 10, 0.03, 0.38, 0.5,
      );
    case "eraser-scrub": // 부드러운 고무-종이 감쇠 마찰(450~950Hz) + 왕복 리듬 변조
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "dual-formant-friction", "bandpass", 470 + v * 360 + paper.frictionCoeff * 140, 410 + v * 240,
        1.85 + paper.frictionCoeff * 0.95, 0.082 + (1 - v) * 0.034, (0.17 + p * 0.28 + v * 0.18) * toothDrag, null, "pink",
        305 + v * 125 + p * 85, 1.95, 0.62 + p * 0.16,
        12 + v * 36 * (0.6 + paper.frictionCoeff * 0.6), 0.28 + paper.frictionCoeff * 0.26, 0.26, 0.44,
      );
    case "magnetic-detent": // 초단기(22ms) 따뜻한 목재·자석 디텐트 클릭
      return assignProfile(out, soundId, channel, paper.id, contact, motionGain, "tone-sweep", "bandpass", 720 + v * 180, 260, 1.6, 0.022, 0.18 + p * 0.1, 860, "pink", null, null, 0, 0, 0, 0.14, 0.52);
    case "bubble-pop": // 부드러운 저역 공명 톡 소리
      return assignProfile(out, soundId, channel, paper.id, contact, motionGain, "tone-sweep", "bandpass", 240, 560 + p * 140, 1.9, 0.048, 0.2 + p * 0.12, 380, "velvet", null, null, 0, 0, 0, 0.16, 0.52);
    case "panel-snap": // 32ms 커터·눈금자 스냅
      return assignProfile(out, soundId, channel, paper.id, contact, motionGain, "latch-transient", "bandpass", 1780, 520, 2.6, 0.032, 0.24 + p * 0.12, 185, "pink", null, null, 0, 0, 0, 0.14, 0.5);
    case "page-turn":
      return assignProfile(
        out, soundId, channel, paper.id, contact, motionGain,
        "noise-band", "bandpass", 520 + paper.acousticBrightness01 * 220, 1680 + paper.acousticBrightness01 * 480,
        1.45, 0.175, 0.2 + v * 0.2, null, "pink", null, null, 0, 8 + v * 14, 0.1, 0.24, 0.46,
      );
  }
}

/** 사운드 종류·속도·필압·기울기·5종 종이 질감을 결정론적 Web Audio 물리 파라미터로 계산한다. */
export function computeFoleySynthesisProfile(
  soundId: StudioFoleySoundId,
  params: StudioFoleyStrokeParams = {},
): StudioFoleySynthesisProfile {
  return fillFoleySynthesisProfile(soundId, params, createMutableFoleySynthesisProfile());
}
