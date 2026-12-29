import type { StudioPaperTextureId } from "./studio-paper-and-pigment-physics";
import type { StudioFoleyNoiseTexture, StudioFoleySynthesisProfile } from "./studio-procedural-foley-audio";

/** 실물 화판·종이·필름 5종 필기 표면 기판 식별자. */
export type StudioWritingSubstrateId = "arches-300g" | "hanji-mulberry" | "manga-kent" | "cintiq-matte" | "wood-drawing-board";
export const STUDIO_WRITING_SUBSTRATE_IDS: readonly StudioWritingSubstrateId[] = Object.freeze([
  "arches-300g", "hanji-mulberry", "manga-kent", "cintiq-matte", "wood-drawing-board",
]);
/** 캔버스 수평 바이노럴 스테레오 팬 안전 상한(`-0.65 ~ +0.65`). */
export const STUDIO_LIVE_MAX_STEREO_PAN = 0.65 as const;

export interface StudioWritingSubstrateAcoustic {
  readonly id: StudioWritingSubstrateId; readonly labelKo: string; readonly paperTextureFallback: StudioPaperTextureId;
  readonly deskThumpHz: number; readonly deskThumpMs: number; readonly resonanceShiftRatio: number;
  readonly tineResonanceBoostDb: number; readonly liftClickHz: number; readonly tiltDarkening01: number; readonly hapticRoughness01: number;
}

export const WRITING_SUBSTRATE_ACOUSTICS: Readonly<Record<StudioWritingSubstrateId, StudioWritingSubstrateAcoustic>> = Object.freeze({
  "arches-300g": Object.freeze({ id: "arches-300g", labelKo: "황목 300g 아르쉬", paperTextureFallback: "rough-cotton", deskThumpHz: 158, deskThumpMs: 4.8, resonanceShiftRatio: 0.86, tineResonanceBoostDb: 2.6, liftClickHz: 1740, tiltDarkening01: 0.42, hapticRoughness01: 0.88 }),
  "hanji-mulberry": Object.freeze({ id: "hanji-mulberry", labelKo: "전통 닥나무 한지", paperTextureFallback: "cold-press-watercolor", deskThumpHz: 148, deskThumpMs: 5.2, resonanceShiftRatio: 0.82, tineResonanceBoostDb: 1.8, liftClickHz: 1640, tiltDarkening01: 0.36, hapticRoughness01: 0.68 }),
  "manga-kent": Object.freeze({ id: "manga-kent", labelKo: "만화 켄트지", paperTextureFallback: "manga-kent", deskThumpHz: 184, deskThumpMs: 3.4, resonanceShiftRatio: 1.06, tineResonanceBoostDb: 3.5, liftClickHz: 2120, tiltDarkening01: 0.28, hapticRoughness01: 0.38 }),
  "cintiq-matte": Object.freeze({ id: "cintiq-matte", labelKo: "신티크 매트 필름", paperTextureFallback: "smooth-bristol", deskThumpHz: 214, deskThumpMs: 2.4, resonanceShiftRatio: 1.18, tineResonanceBoostDb: 2.2, liftClickHz: 2360, tiltDarkening01: 0.22, hapticRoughness01: 0.24 }),
  "wood-drawing-board": Object.freeze({ id: "wood-drawing-board", labelKo: "원목 화판", paperTextureFallback: "linen-canvas", deskThumpHz: 142, deskThumpMs: 5.8, resonanceShiftRatio: 0.94, tineResonanceBoostDb: 2.9, liftClickHz: 1920, tiltDarkening01: 0.34, hapticRoughness01: 0.62 }),
});

export interface StudioTiltTimbreShift {
  readonly combinedTilt01: number; readonly frequencyScale: number; readonly qScale: number;
  readonly bodyGainScale: number; readonly tineResonanceHz: number; readonly tineResonanceGainDb: number;
}
type MutableTiltTimbreShift = { -readonly [K in keyof StudioTiltTimbreShift]: StudioTiltTimbreShift[K] };
export interface StudioLiveFrictionMoveOptions {
  readonly substrate?: StudioWritingSubstrateId | null; readonly tilt01?: number; readonly gyroTiltDeg?: number; readonly pressure01?: number;
  /** 직전 샘플 대비 이동 거리(px) — 공간 영역 종이 섬유 미세 요철 위상을 전진시킨다. */
  readonly stepDistancePx?: number;
  /** 왕복 방향 반전 강도(0..1) — 지우개 문지르기·연필 해칭의 리듬 마찰 변조에 반영된다. */
  readonly reversal01?: number;
}
export interface StudioTransientAudioOptions {
  readonly pressure01?: number; readonly substrate?: StudioWritingSubstrateId | null; readonly panNorm?: number;
  readonly tilt01?: number; readonly gyroTiltDeg?: number; readonly registerCleanup?: (cleanup: () => void) => () => void;
}
export interface StudioTransientAudioResult {
  readonly triggered: boolean; readonly frequencyHz: number; readonly durationMs: number; readonly panNorm: number; readonly substrateId: StudioWritingSubstrateId;
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;

export function getWritingSubstrateAcousticProfile(substrate?: StudioWritingSubstrateId | null): StudioWritingSubstrateAcoustic {
  return substrate && Object.hasOwn(WRITING_SUBSTRATE_ACOUSTICS, substrate)
    ? WRITING_SUBSTRATE_ACOUSTICS[substrate]
    : WRITING_SUBSTRATE_ACOUSTICS["manga-kent"];
}

/** 캔버스 X 좌표와 폭으로 바이노럴 스테레오 팬(`-0.65 ~ +0.65`)을 계산한다. */
export function normalizeCanvasStereoPan(xPx: number, canvasWidthPx?: number): number {
  if (!Number.isFinite(xPx) || typeof canvasWidthPx !== "number" || !Number.isFinite(canvasWidthPx) || canvasWidthPx <= 0) return 0;
  const norm = clamp(xPx / canvasWidthPx, 0, 1) * 2 - 1;
  return Math.round(clamp(norm * STUDIO_LIVE_MAX_STEREO_PAN, -STUDIO_LIVE_MAX_STEREO_PAN, STUDIO_LIVE_MAX_STEREO_PAN) * 1000) / 1000;
}

function fillTiltTimbreShift(
  tilt01: number,
  gyroTiltDeg: number,
  substrate: StudioWritingSubstrateId | null | undefined,
  out: MutableTiltTimbreShift,
): StudioTiltTimbreShift {
  const sub = getWritingSubstrateAcousticProfile(substrate);
  const penTilt = clamp(tilt01, 0, 1);
  const gyroNorm = clamp(Math.abs(Number.isFinite(gyroTiltDeg) ? gyroTiltDeg : 0) / 75, 0, 1);
  const combinedTilt01 = clamp(penTilt * 0.72 + gyroNorm * 0.28, 0, 1);
  const cosineBlend = 0.5 * (1 - Math.cos(Math.PI * combinedTilt01));
  out.combinedTilt01 = combinedTilt01;
  out.frequencyScale = sub.resonanceShiftRatio * (1 - cosineBlend * sub.tiltDarkening01);
  out.qScale = clamp(1.06 - cosineBlend * 0.34, 0.62, 1.15);
  out.bodyGainScale = 1 + cosineBlend * 0.28;
  out.tineResonanceHz = Math.round(clamp((3950 - cosineBlend * 1150) * sub.resonanceShiftRatio, 2400, 5800));
  out.tineResonanceGainDb = clamp(sub.tineResonanceBoostDb * (1 - cosineBlend * 0.45), 0.4, 5.5);
  return out;
}

/** 펜 기울기와 기기 자이로 기울기(deg)를 연속 음색 전이 파라미터로 변환한다. */
export function computeTiltTimbreShift(tilt01 = 0.2, gyroTiltDeg = 0, substrate?: StudioWritingSubstrateId | null): StudioTiltTimbreShift {
  return fillTiltTimbreShift(tilt01, gyroTiltDeg, substrate, {
    combinedTilt01: 0, frequencyScale: 1, qScale: 1, bodyGainScale: 1, tineResonanceHz: 3950, tineResonanceGainDb: 2,
  });
}

/** 시작·끝이 정확히 0인 무클릭 Hann 윈도우 트랜지언트 엔벨로프를 생성한다. */
export function buildHannTransientCurve(peakGain: number, sampleCount = 16, stickSlipDip01 = 0): Float32Array {
  const count = Math.max(8, Math.trunc(sampleCount));
  const curve = new Float32Array(count);
  const safePeak = clamp(peakGain, 0, 1);
  const dip = clamp(stickSlipDip01, 0, 0.45);
  for (let i = 1; i < count - 1; i += 1) {
    const u = i / (count - 1);
    const hann = 0.5 * (1 - Math.cos(2 * Math.PI * u));
    const delta = (u - 0.58) / 0.14;
    const breakaway = dip > 0 ? 1 - dip * Math.exp(-(delta * delta)) : 1;
    curve[i] = safePeak * hann * breakaway;
  }
  return curve;
}

export function fillTextureNoiseBuffer(
  data: Float32Array,
  texture: StudioFoleyNoiseTexture,
  seedInit = 0x51a7c3d1,
  sampleRate = 44100,
): void {
  const len = data.length;
  if (len === 0) return;
  const safeSampleRate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 44100;
  let seed = (seedInit >>> 0) || 1;
  // Paul Kellet 6극 정밀 핑크 노이즈 + 따뜻한 브라운 저역(목재·펠트·고무) + 대역 제한 종이 섬유 마이크로 임펄스
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let brown = 0, smooth = 0, gritEnv = 0, gritLp = 0;
  const modulationDepth = texture === "gritty" ? 0.36 : texture === "pink" ? 0.24 : 0.06;
  let toothGain = 1, toothStep = 0, toothRemaining = 0;
  let sum = 0;

  for (let i = 0; i < len; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 4294967296) * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.115;
    b6 = white * 0.115926;
    brown = Math.max(-1, Math.min(1, brown * 0.962 + white * 0.058));

    let sample: number;
    if (texture === "velvet") {
      smooth = smooth * 0.68 + (pink * 0.78 + brown * 0.34) * 0.32;
      sample = Math.tanh(smooth * 1.28) * 0.84;
    } else if (texture === "pink") {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const fiberTrig = seed / 4294967296;
      const fiberImpulse = fiberTrig > 0.986 ? (fiberTrig > 0.993 ? 1 : -1) * 0.24 : 0;
      gritLp = gritLp * 0.58 + fiberImpulse * 0.42;
      smooth = smooth * 0.34 + (pink * 0.84 + brown * 0.26) * 0.66;
      sample = Math.max(-0.95, Math.min(0.95, smooth * 0.92 + gritLp * 0.55));
    } else {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const trig = seed / 4294967296;
      gritEnv = trig > 0.978 ? (trig > 0.989 ? 1 : -1) * (0.38 + (trig - 0.978) * 14) : gritEnv * 0.52;
      // 단일 샘플 나이퀴스트 틱(디지털 치찰음)을 방지하기 위해 1극 평활로 자연스러운 종이 섬유 걸림으로 성형
      gritLp = gritLp * 0.48 + gritEnv * 0.52;
      sample = Math.max(-0.95, Math.min(0.95, pink * 0.7 + brown * 0.18 + gritLp * 0.44));
    }

    if (toothRemaining === 0) {
      const scatter = (seed >>> 16) / 65536;
      toothRemaining = Math.max(1, Math.round(safeSampleRate * (0.007 + scatter * 0.026)));
      const target = 1 - modulationDepth * ((seed & 0xffff) / 65535);
      toothStep = (target - toothGain) / toothRemaining;
    }
    toothGain += toothStep;
    toothRemaining -= 1;
    const shaped = sample * toothGain;
    data[i] = shaped;
    sum += shaped;
  }

  // DC 오프셋 제거로 저역 팝·스피커 편향 차단
  const mean = sum / len;
  if (Math.abs(mean) > 1e-6) {
    for (let i = 0; i < len; i += 1) data[i] = Math.max(-0.95, Math.min(0.95, (data[i] ?? 0) - mean));
  }

  const fade = Math.min(256, Math.floor(len / 8));
  for (let i = 0; i < fade; i += 1) {
    const t = 0.5 * (1 - Math.cos((Math.PI * i) / fade));
    data[len - fade + i] = (data[len - fade + i] ?? 0) * (1 - t) + (data[i] ?? 0) * t;
  }
}

function hold(param: AudioParam, time: number): void {
  try {
    if (typeof param.cancelAndHoldAtTime === "function") {
      param.cancelAndHoldAtTime(time);
    } else {
      const value = param.value;
      param.cancelScheduledValues?.(time);
      param.setValueAtTime(Number.isFinite(value) ? value : 0, time);
    }
  } catch { /* 부분 mock AudioParam 무시 */ }
}

function glide(param: AudioParam | undefined, value: number, now: number, tauSec = 0.012): void {
  if (!param || !Number.isFinite(value)) return;
  try {
    if (typeof param.setTargetAtTime === "function") param.setTargetAtTime(value, now, clamp(tauSec, 0.004, 0.08));
    else if (typeof param.setValueAtTime === "function") param.setValueAtTime(value, now);
  } catch { /* 부분 mock AudioParam 무시 */ }
}

function clampPan(panNorm: number | undefined): number {
  const finite = typeof panNorm === "number" && Number.isFinite(panNorm) ? panNorm : 0;
  return clamp(finite, -STUDIO_LIVE_MAX_STEREO_PAN, STUDIO_LIVE_MAX_STEREO_PAN);
}

function createOptionalStereoPanner(ctx: AudioContext, panNorm: number, now: number): StereoPannerNode | null {
  if (typeof ctx.createStereoPanner !== "function") return null;
  try {
    const panner = ctx.createStereoPanner();
    const safePan = clampPan(panNorm);
    if (panner.pan && typeof panner.pan.setValueAtTime === "function") panner.pan.setValueAtTime(safePan, now);
    else if (panner.pan) panner.pan.value = safePan;
    return panner;
  } catch { return null; }
}

function triggerHannTransientTone(
  ctx: AudioContext, destination: GainNode, startHz: number, endHz: number,
  durationMs: number, peakGain: number, stickSlipDip01: number, options: StudioTransientAudioOptions,
): StudioTransientAudioResult {
  const sub = getWritingSubstrateAcousticProfile(options.substrate);
  const safePan = clampPan(options.panNorm);
  const now = ctx.currentTime;
  const durSec = durationMs / 1000;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  const panner = createOptionalStereoPanner(ctx, safePan, now);
  osc.type = "sine";
  osc.frequency.setValueAtTime(startHz, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), now + durSec);
  const curve = buildHannTransientCurve(peakGain, 16, stickSlipDip01);
  const rampFallback = (): void => {
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peakGain, now + durSec * 0.45);
    env.gain.linearRampToValueAtTime(0, now + durSec);
  };
  if (typeof env.gain.setValueCurveAtTime === "function") {
    try { env.gain.setValueCurveAtTime(curve, now, durSec); } catch { rampFallback(); }
  } else rampFallback();
  osc.connect(env);
  if (panner) { env.connect(panner); panner.connect(destination); } else env.connect(destination);
  let cleaned = false;
  let unregister: (() => void) | null = null;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    unregister?.();
    unregister = null;
    osc.onended = null;
    for (const node of [osc, env, panner]) { if (node) { try { node.disconnect(); } catch { /* 이미 해제됨 */ } } }
  };
  unregister = options.registerCleanup?.(cleanup) ?? null;
  osc.onended = cleanup;
  osc.start(now);
  osc.stop(now + durSec + 0.002);
  return { triggered: true, frequencyHz: Math.round(startHz), durationMs: Number(durationMs.toFixed(2)), panNorm: safePan, substrateId: sub.id };
}

/** 획 시작(contact) 시 140~220Hz 저역 목재 화판 공명 2~6ms 텀프 + 스틱-슬립 브레이크어웨이를 합성한다. */
export function triggerDeskContactThump(ctx: AudioContext, destination: GainNode, options: StudioTransientAudioOptions = {}): StudioTransientAudioResult {
  const sub = getWritingSubstrateAcousticProfile(options.substrate);
  const p = clamp(options.pressure01 ?? 0.52, 0, 1);
  const startHz = clamp(sub.deskThumpHz * (1.02 + p * 0.06), 140, 220);
  return triggerHannTransientTone(ctx, destination, startHz, clamp(startHz * 0.78, 108, 178), clamp(sub.deskThumpMs * (0.86 + (1 - p) * 0.22), 2, 6), clamp(0.08 + p * 0.14, 0.05, 0.24), 0.24, options);
}

/** 획 종료(release) 시 1.6~2.4kHz, 4ms 무클릭 Hann 윈도우 펜 떼기 미세 릴리즈 클릭을 합성한다. */
export function triggerNibLiftClick(ctx: AudioContext, destination: GainNode, options: StudioTransientAudioOptions = {}): StudioTransientAudioResult {
  const sub = getWritingSubstrateAcousticProfile(options.substrate);
  const p = clamp(options.pressure01 ?? 0.48, 0, 1);
  const shift = computeTiltTimbreShift(options.tilt01, options.gyroTiltDeg, sub.id);
  const startHz = clamp(sub.liftClickHz * (0.94 + (1 - shift.combinedTilt01) * 0.1), 1600, 2400);
  return triggerHannTransientTone(ctx, destination, startHz, clamp(startHz * 0.88, 1450, 2200), 4, clamp(0.032 + p * 0.042, 0.024, 0.082), 0, options);
}

interface SecondaryGrainBandPlan {
  readonly frequencyHz: number;
  readonly q: number;
  readonly gainRatio: number;
  readonly glideTauSec: number;
}
type MutableSecondaryGrainBandPlan = { -readonly [K in keyof SecondaryGrainBandPlan]: SecondaryGrainBandPlan[K] };

function assignSecondaryBand(
  out: MutableSecondaryGrainBandPlan,
  frequencyHz: number,
  q: number,
  gainRatio: number,
  glideTauSec: number,
): SecondaryGrainBandPlan {
  out.frequencyHz = frequencyHz;
  out.q = q;
  out.gainRatio = gainRatio;
  out.glideTauSec = glideTauSec;
  return out;
}

function fillSecondaryGrainBand(
  soundId: StudioFoleySynthesisProfile["soundId"],
  speed01: number,
  pressure01: number,
  tilt01: number,
  reversal01: number,
  out: MutableSecondaryGrainBandPlan,
): SecondaryGrainBandPlan {
  const v = clamp(speed01, 0, 1);
  const p = clamp(pressure01, 0, 1);
  const t = clamp(tilt01, 0, 1);
  const rev = clamp(reversal01, 0, 1);
  switch (soundId) {
    case "graphite-pencil":
      // 4B 흑연 2차 종이결 대역(1.55~2.35kHz) + 연필 해칭 반전 강조
      return assignSecondaryBand(out, clamp((1620 + v * 580 + p * 180) * (1 - t * 0.22), 1150, 2400), clamp(2.8 - t * 0.85, 1.4, 3.8), clamp(0.42 + p * 0.22 + rev * 0.14, 0.2, 0.78), 0.011);
    case "gpen-ink":
      // 브리스톨·켄트지 위 매끄러운 젖은 잉크 글라이드 대역(1.25~2.15kHz)
      return assignSecondaryBand(out, clamp(1320 + v * 680 + p * 160, 1200, 2200), clamp(1.9 + (1 - t) * 0.6, 1.4, 3.0), clamp(0.46 + v * 0.24, 0.28, 0.76), 0.009);
    case "alcohol-marker":
    case "watercolor-sable":
    case "sumi-ink-brush":
      // 부드러운 펠트·붓모 저중역 확산(420~1060Hz), 완만한 엔벨로프
      return assignSecondaryBand(out, clamp(460 + v * 460 + p * 120, 380, 1100), 0.85, clamp(0.38 + p * 0.16, 0.22, 0.62), 0.022);
    case "airbrush":
      // 에어브러시 미세 공기 확산(900~1750Hz)
      return assignSecondaryBand(out, clamp(920 + p * 540 + v * 280, 760, 1850), 0.72, clamp(0.28 + p * 0.2, 0.15, 0.52), 0.024);
    case "eraser-scrub":
      // 부드러운 고무-종이 감쇠 마찰(460~940Hz) + 방향 반전(왕복 문지르기) 시 마찰 깊이 상승
      return assignSecondaryBand(out, clamp(520 + v * 340 - rev * 110 + p * 80, 420, 950), clamp(1.7 + rev * 0.75, 1.2, 2.9), clamp(0.48 + p * 0.2 + rev * 0.34, 0.3, 0.96), 0.013);
    case "charcoal-pastel":
      return assignSecondaryBand(out, clamp((1360 + v * 720) * (1 - t * 0.2), 950, 2250), 1.55, clamp(0.46 + p * 0.22 + rev * 0.12, 0.25, 0.82), 0.012);
    case "oil-impasto":
      return assignSecondaryBand(out, clamp(680 + v * 420 + p * 210, 520, 1400), 1.45, clamp(0.44 + p * 0.24, 0.25, 0.76), 0.016);
    default:
      return assignSecondaryBand(out, 1100, 1.4, 0.3, 0.014);
  }
}

/** 매체별 2차 공명 대역(연필 이중 종이결·G펜 브리스톨 글라이드·마커/수채 확산·지우개 왕복 마찰)을 계산한다. */
export function resolveSecondaryGrainBand(
  soundId: StudioFoleySynthesisProfile["soundId"],
  speed01: number,
  pressure01: number,
  tilt01: number,
  reversal01: number,
): SecondaryGrainBandPlan {
  return fillSecondaryGrainBand(soundId, speed01, pressure01, tilt01, reversal01, {
    frequencyHz: 1100, q: 1.4, gainRatio: 0.3, glideTauSec: 0.014,
  });
}

/** 영속 풀링 루핑 마찰음 그래프. `move()`·`release()`는 `level.gain`만 변조하고 `dispose()`에서만 정지한다. */
export class StudioLiveFrictionVoice {
  readonly texture: StudioFoleyNoiseTexture;
  private currentSoundId: StudioFoleySynthesisProfile["soundId"];
  private currentFilterType: BiquadFilterType;
  private readonly ctx: AudioContext;
  private readonly source: AudioBufferSourceNode;
  private readonly scratch: BiquadFilterNode;
  private readonly nibResonance: BiquadFilterNode;
  private readonly grainDetail: BiquadFilterNode;
  private readonly grainDetailGain: GainNode;
  private readonly body: BiquadFilterNode;
  private readonly bodyGain: GainNode;
  private readonly level: GainNode;
  private readonly panner: StereoPannerNode | null;
  private readonly scratchShift: MutableTiltTimbreShift = {
    combinedTilt01: 0, frequencyScale: 1, qScale: 1, bodyGainScale: 1, tineResonanceHz: 3950, tineResonanceGainDb: 2,
  };
  private readonly scratchSecondary: MutableSecondaryGrainBandPlan = {
    frequencyHz: 1100, q: 1.4, gainRatio: 0.3, glideTauSec: 0.014,
  };
  private fiberPhasePx = 0;
  private active = false;
  private disposed = false;

  constructor(
    ctx: AudioContext, destination: GainNode, buffer: AudioBuffer, profile: StudioFoleySynthesisProfile,
    offsetSec: number, onEnded: () => void, initialPanNorm = 0,
  ) {
    this.ctx = ctx;
    this.texture = profile.noiseTexture;
    this.currentSoundId = profile.soundId;
    this.currentFilterType = profile.filterType;
    this.source = ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    this.source.loopStart = 256 / Math.max(8000, ctx.sampleRate || 44100);
    this.scratch = ctx.createBiquadFilter();
    this.scratch.type = profile.filterType;
    this.nibResonance = ctx.createBiquadFilter();
    this.nibResonance.type = "peaking";
    this.grainDetail = ctx.createBiquadFilter();
    this.grainDetail.type = "bandpass";
    this.grainDetailGain = ctx.createGain();
    this.body = ctx.createBiquadFilter();
    this.body.type = "bandpass";
    this.bodyGain = ctx.createGain();
    this.level = ctx.createGain();
    const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    this.panner = createOptionalStereoPanner(ctx, initialPanNorm, now);
    this.level.gain.setValueAtTime(0, now);
    this.scratch.frequency.setValueAtTime(clamp(profile.baseFrequencyHz, 80, 12000), now);
    this.nibResonance.frequency.setValueAtTime(3850, now);
    this.nibResonance.Q.setValueAtTime(4.2, now);
    if (this.nibResonance.gain) this.nibResonance.gain.setValueAtTime(0, now);
    const initialGrain = fillSecondaryGrainBand(profile.soundId, 0.45, 0.5, 0.2, 0, this.scratchSecondary);
    this.grainDetail.frequency.setValueAtTime(initialGrain.frequencyHz, now);
    this.grainDetail.Q.setValueAtTime(initialGrain.q, now);
    this.grainDetailGain.gain.setValueAtTime(initialGrain.gainRatio, now);
    this.body.frequency.setValueAtTime(clamp(profile.bodyFrequencyHz ?? profile.endFrequencyHz, 80, 6000), now);
    this.source.connect(this.scratch);
    this.scratch.connect(this.nibResonance);
    this.nibResonance.connect(this.level);
    this.source.connect(this.grainDetail);
    this.grainDetail.connect(this.grainDetailGain);
    this.grainDetailGain.connect(this.level);
    this.source.connect(this.body);
    this.body.connect(this.bodyGain);
    this.bodyGain.connect(this.level);
    if (this.panner) { this.level.connect(this.panner); this.panner.connect(destination); } else this.level.connect(destination);
    this.source.onended = () => { this.dispose(); onEnded(); };
    const safeOffset = Number.isFinite(offsetSec) && offsetSec >= 0 ? offsetSec : 0;
    this.source.start(now, safeOffset);
  }

  get soundId(): StudioFoleySynthesisProfile["soundId"] { return this.currentSoundId; }
  isLive(): boolean { return !this.disposed; }
  isActive(): boolean { return this.active && !this.disposed; }
  hasStereoPanner(): boolean { return this.panner !== null; }

  move(profile: StudioFoleySynthesisProfile, speed: number, panNorm = 0, feel: StudioLiveFrictionMoveOptions = {}): void {
    if (this.disposed) return;
    if (this.currentSoundId !== profile.soundId) {
      this.currentSoundId = profile.soundId;
      this.fiberPhasePx = 0;
    }
    if (this.currentFilterType !== profile.filterType) {
      this.scratch.type = profile.filterType;
      this.currentFilterType = profile.filterType;
    }
    this.active = true;
    const now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    const safeSpeed = clamp(speed, 0, 1);
    const shift = fillTiltTimbreShift(feel.tilt01 ?? 0.2, feel.gyroTiltDeg ?? 0, feel.substrate, this.scratchShift);
    const pressure01 = clamp(feel.pressure01 ?? 0.56, 0, 1);
    const reversal01 = clamp(feel.reversal01 ?? 0, 0, 1);
    const stepPx = clamp(feel.stepDistancePx ?? (2 + safeSpeed * 24), 0.2, 160);
    this.fiberPhasePx = (this.fiberPhasePx + stepPx) % 4096;

    // 공간 이동 거리 기반 비주기(황금비) 종이 섬유 미세 요철: 규칙적 LFO 버즈 없이 자연스러운 질감 생성
    const fiberWave =
      0.62 * Math.sin(this.fiberPhasePx * 0.21) + 0.38 * Math.sin(this.fiberPhasePx * 0.21 * 1.6180339 + 1.13);
    const dryMedia =
      profile.soundId === "graphite-pencil" || profile.soundId === "charcoal-pastel" || profile.soundId === "gpen-ink";
    const freqJitter = 1 + fiberWave * (dryMedia ? 0.042 : 0.018);
    const gainJitter = 1 + fiberWave * (dryMedia ? 0.1 : profile.soundId === "eraser-scrub" ? 0.08 : 0.04);

    const secondary = fillSecondaryGrainBand(profile.soundId, safeSpeed, pressure01, shift.combinedTilt01, reversal01, this.scratchSecondary);
    const tau = secondary.glideTauSec;
    const resonanceGainDb = profile.soundId === "gpen-ink"
      ? shift.tineResonanceGainDb * (0.68 + pressure01 * 0.52)
      : (profile.soundId === "graphite-pencil" || profile.soundId === "charcoal-pastel") ? shift.tineResonanceGainDb * 0.38 : 0;

    if (this.source.playbackRate) {
      const rateFloor = profile.soundId === "watercolor-sable" || profile.soundId === "alcohol-marker" ? 0.68 : 0.58;
      const rateSpan = profile.soundId === "watercolor-sable" || profile.soundId === "alcohol-marker" ? 0.62 : 1.08;
      glide(this.source.playbackRate, clamp(rateFloor + safeSpeed * rateSpan, 0.45, 2.0), now, tau);
    }
    const reversalPitchShift = profile.soundId === "eraser-scrub" ? 1 - reversal01 * 0.14 : 1;
    glide(this.scratch.frequency, clamp(profile.baseFrequencyHz * shift.frequencyScale * freqJitter * reversalPitchShift, 80, 12000), now, tau);
    glide(this.scratch.Q, clamp(profile.filterQ * shift.qScale, 0.5, 9), now, tau);
    glide(this.nibResonance.frequency, clamp((shift.tineResonanceHz + safeSpeed * 420) * freqJitter, 2400, 5800), now, tau);
    glide(this.nibResonance.Q, clamp(3.4 + (1 - shift.combinedTilt01) * 2.2, 2.2, 6.4), now, tau);
    glide(this.nibResonance.gain, clamp(resonanceGainDb, 0, 6.5), now, tau);
    glide(this.grainDetail.frequency, clamp(secondary.frequencyHz * shift.frequencyScale * freqJitter, 180, 8000), now, tau);
    glide(this.grainDetail.Q, secondary.q, now, tau);
    glide(this.grainDetailGain.gain, secondary.gainRatio, now, tau);
    glide(this.body.frequency, clamp((profile.bodyFrequencyHz ?? profile.endFrequencyHz) * reversalPitchShift, 80, 6000), now, tau);
    glide(this.body.Q, clamp(profile.bodyFilterQ ?? 1.4, 0.5, 8), now, tau);
    const bodyBoost = profile.soundId === "eraser-scrub" ? 1 + reversal01 * 0.28 : 1;
    glide(this.bodyGain.gain, clamp(profile.bodyGainRatio * shift.bodyGainScale * bodyBoost, 0, 1.35), now, tau);
    if (this.panner) glide(this.panner.pan, clampPan(panNorm), now, 0.015);

    const reversalGainBoost = profile.soundId === "eraser-scrub" ? 1 + reversal01 * 0.24 : 1 + reversal01 * 0.08;
    const safePeak = clamp(profile.peakGain * gainJitter * reversalGainBoost, 0, 1);
    const safeDur = clamp(profile.durationSec, 0.01, 1);
    const safeRel = clamp(profile.releaseRatio, 0.05, 1);
    const softMedia =
      profile.soundId === "watercolor-sable" || profile.soundId === "alcohol-marker" || profile.soundId === "airbrush" || profile.soundId === "sumi-ink-brush";
    const attackTau = softMedia ? 0.012 : 0.007;
    const releaseTau = Math.max(0.018, (safeDur * safeRel) / 3);
    const attackSec = softMedia ? 0.024 : 0.015;
    const holdSec = softMedia ? 0.095 : 0.082;
    const gain = this.level.gain;
    hold(gain, now);
    try {
      if (typeof gain.setTargetAtTime === "function") {
        gain.setTargetAtTime(safePeak, now, attackTau);
        gain.setTargetAtTime(0, now + holdSec, releaseTau);
      } else {
        gain.linearRampToValueAtTime(safePeak, now + attackSec);
        gain.setValueAtTime(safePeak, now + holdSec);
        gain.linearRampToValueAtTime(0, now + holdSec + safeDur * safeRel);
      }
    } catch { /* 부분 mock 무시 */ }
  }

  release(): void {
    if (this.disposed) return;
    this.active = false;
    this.fiberPhasePx = 0;
    const now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    const gain = this.level.gain;
    hold(gain, now);
    try {
      if (typeof gain.setTargetAtTime === "function") gain.setTargetAtTime(0, now, 0.006);
      else gain.linearRampToValueAtTime(0, now + 0.018);
    } catch { /* 무시 */ }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    this.source.onended = null;
    try { this.source.stop(); } catch { /* 이미 정지됨 */ }
    for (const node of [
      this.source, this.scratch, this.nibResonance, this.grainDetail, this.grainDetailGain,
      this.body, this.bodyGain, this.level, this.panner,
    ]) {
      if (!node) continue;
      try { node.disconnect(); } catch { /* 이미 해제됨 */ }
    }
  }
}
