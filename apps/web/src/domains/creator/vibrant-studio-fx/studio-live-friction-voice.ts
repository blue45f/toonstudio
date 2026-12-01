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
export interface StudioLiveFrictionMoveOptions {
  readonly substrate?: StudioWritingSubstrateId | null; readonly tilt01?: number; readonly gyroTiltDeg?: number; readonly pressure01?: number;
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
  return Number(clamp(norm * STUDIO_LIVE_MAX_STEREO_PAN, -STUDIO_LIVE_MAX_STEREO_PAN, STUDIO_LIVE_MAX_STEREO_PAN).toFixed(3));
}

/** 펜 기울기와 기기 자이로 기울기(deg)를 연속 음색 전이 파라미터로 변환한다. */
export function computeTiltTimbreShift(tilt01 = 0.2, gyroTiltDeg = 0, substrate?: StudioWritingSubstrateId | null): StudioTiltTimbreShift {
  const sub = getWritingSubstrateAcousticProfile(substrate);
  const penTilt = clamp(tilt01, 0, 1);
  const gyroNorm = clamp(Math.abs(Number.isFinite(gyroTiltDeg) ? gyroTiltDeg : 0) / 75, 0, 1);
  const combinedTilt01 = clamp(penTilt * 0.72 + gyroNorm * 0.28, 0, 1);
  const cosineBlend = 0.5 * (1 - Math.cos(Math.PI * combinedTilt01));
  return {
    combinedTilt01,
    frequencyScale: Number((sub.resonanceShiftRatio * (1 - cosineBlend * sub.tiltDarkening01)).toFixed(4)),
    qScale: Number(clamp(1.06 - cosineBlend * 0.34, 0.62, 1.15).toFixed(4)),
    bodyGainScale: Number((1 + cosineBlend * 0.28).toFixed(4)),
    tineResonanceHz: Math.round(clamp((3950 - cosineBlend * 1150) * sub.resonanceShiftRatio, 2400, 5800)),
    tineResonanceGainDb: Number(clamp(sub.tineResonanceBoostDb * (1 - cosineBlend * 0.45), 0.4, 5.5).toFixed(2)),
  };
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

export function fillTextureNoiseBuffer(data: Float32Array, texture: StudioFoleyNoiseTexture, seedInit: number, sampleRate: number): void {
  const len = data.length;
  let seed = seedInit >>> 0;
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, smooth = 0, gritEnv = 0;
  // 섬유 다발이 펜촉에 걸렸다 풀리는 불규칙한 간격을 재료마다 다르게 굽는다.
  const modulationDepth = texture === "gritty" ? 0.42 : texture === "pink" ? 0.28 : 0.08;
  let toothGain = 1, toothStep = 0, toothRemaining = 0;
  for (let i = 0; i < len; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 4294967296) * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const pink = (b0 + b1 + b2 + b3 + white * 0.1848) * 0.19;
    b3 = white * 0.115926;
    if (texture === "velvet") {
      smooth = smooth * 0.64 + pink * 0.36;
      data[i] = Math.tanh(smooth * 1.35) * 0.85;
    } else if (texture === "pink") {
      smooth = smooth * 0.28 + pink * 0.72;
      data[i] = Math.max(-0.95, Math.min(0.95, smooth * 0.95 + white * 0.1));
    } else {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const trig = seed / 4294967296;
      gritEnv = trig > 0.976 ? (trig > 0.988 ? 1 : -1) * (0.45 + (trig - 0.976) * 18) : gritEnv * 0.42;
      data[i] = Math.max(-0.95, Math.min(0.95, pink * 0.66 + white * 0.18 + gritEnv * 0.48));
    }
    if (toothRemaining === 0) {
      const scatter = (seed >>> 16) / 65536;
      toothRemaining = Math.max(1, Math.round(sampleRate * (0.006 + scatter * 0.024)));
      const target = 1 - modulationDepth * ((seed & 0xffff) / 65535);
      toothStep = (target - toothGain) / toothRemaining;
    }
    toothGain += toothStep;
    toothRemaining -= 1;
    data[i] = (data[i] ?? 0) * toothGain;
  }
  const fade = Math.min(256, Math.floor(len / 8));
  for (let i = 0; i < fade; i += 1) {
    const t = 0.5 * (1 - Math.cos((Math.PI * i) / fade));
    data[len - fade + i] = (data[len - fade + i] ?? 0) * (1 - t) + (data[i] ?? 0) * t;
  }
}

function hold(param: AudioParam, time: number): void {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(time);
  } else {
    const value = param.value;
    param.cancelScheduledValues?.(time);
    param.setValueAtTime(Number.isFinite(value) ? value : 0, time);
  }
}

function glide(param: AudioParam | undefined, value: number, now: number): void {
  if (!param || !Number.isFinite(value)) return;
  if (typeof param.setTargetAtTime === "function") param.setTargetAtTime(value, now, 0.012);
  else if (typeof param.setValueAtTime === "function") param.setValueAtTime(value, now);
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

/** 한 획의 연속 마찰음. 닙 갈라짐 피크 필터·스테레오 바이노럴 팬·오디오 시계 감쇠를 통합한다. */
export class StudioLiveFrictionVoice {
  readonly soundId: StudioFoleySynthesisProfile["soundId"];
  private readonly ctx: AudioContext;
  private readonly source: AudioBufferSourceNode;
  private readonly scratch: BiquadFilterNode;
  private readonly nibResonance: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly bodyGain: GainNode;
  private readonly level: GainNode;
  private readonly panner: StereoPannerNode | null;
  private stopAt = 0;
  private ended = false;

  constructor(
    ctx: AudioContext, destination: GainNode, buffer: AudioBuffer, profile: StudioFoleySynthesisProfile,
    offsetSec: number, onEnded: () => void, initialPanNorm = 0,
  ) {
    this.ctx = ctx;
    this.soundId = profile.soundId;
    this.source = ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    this.source.loopStart = 256 / ctx.sampleRate;
    this.scratch = ctx.createBiquadFilter();
    this.scratch.type = profile.filterType;
    this.nibResonance = ctx.createBiquadFilter();
    this.nibResonance.type = "peaking";
    this.body = ctx.createBiquadFilter();
    this.body.type = "bandpass";
    this.bodyGain = ctx.createGain();
    this.level = ctx.createGain();
    const now = ctx.currentTime;
    this.panner = createOptionalStereoPanner(ctx, initialPanNorm, now);
    this.level.gain.setValueAtTime(0, now);
    this.scratch.frequency.setValueAtTime(profile.baseFrequencyHz, now);
    this.nibResonance.frequency.setValueAtTime(3850, now);
    this.nibResonance.Q.setValueAtTime(4.4, now);
    if (this.nibResonance.gain) this.nibResonance.gain.setValueAtTime(0, now);
    this.body.frequency.setValueAtTime(profile.bodyFrequencyHz ?? profile.endFrequencyHz, now);
    this.source.connect(this.scratch);
    this.scratch.connect(this.nibResonance);
    this.nibResonance.connect(this.level);
    this.source.connect(this.body);
    this.body.connect(this.bodyGain);
    this.bodyGain.connect(this.level);
    if (this.panner) { this.level.connect(this.panner); this.panner.connect(destination); } else this.level.connect(destination);
    this.source.onended = () => { this.dispose(); onEnded(); };
    this.source.start(now, offsetSec);
  }

  isLive(): boolean { return !this.ended && (this.stopAt === 0 || this.ctx.currentTime < this.stopAt); }
  hasStereoPanner(): boolean { return this.panner !== null; }

  move(profile: StudioFoleySynthesisProfile, speed: number, panNorm = 0, feel: StudioLiveFrictionMoveOptions = {}): void {
    if (this.ended) return;
    const now = this.ctx.currentTime;
    const safeSpeed = clamp(speed, 0, 1);
    const shift = computeTiltTimbreShift(feel.tilt01, feel.gyroTiltDeg, feel.substrate);
    const pressure01 = clamp(feel.pressure01 ?? 0.56, 0, 1);
    const resonanceGainDb = profile.soundId === "gpen-ink"
      ? shift.tineResonanceGainDb * (0.65 + pressure01 * 0.55)
      : (profile.soundId === "graphite-pencil" || profile.soundId === "charcoal-pastel") ? shift.tineResonanceGainDb * 0.42 : 0;
    if (this.source.playbackRate) glide(this.source.playbackRate, 0.54 + safeSpeed * 1.24, now);
    glide(this.scratch.frequency, clamp(profile.baseFrequencyHz * shift.frequencyScale, 80, 12000), now);
    glide(this.scratch.Q, clamp(profile.filterQ * shift.qScale, 0.5, 9), now);
    glide(this.nibResonance.frequency, clamp(shift.tineResonanceHz + safeSpeed * 420, 2200, 6200), now);
    glide(this.nibResonance.Q, clamp(3.6 + (1 - shift.combinedTilt01) * 2.4, 2.4, 6.8), now);
    glide(this.nibResonance.gain, resonanceGainDb, now);
    glide(this.body.frequency, profile.bodyFrequencyHz ?? profile.endFrequencyHz, now);
    glide(this.body.Q, profile.bodyFilterQ ?? 1, now);
    glide(this.bodyGain.gain, clamp(profile.bodyGainRatio * shift.bodyGainScale, 0, 1.35), now);
    if (this.panner) glide(this.panner.pan, clampPan(panNorm), now);
    const safePeak = clamp(profile.peakGain, 0, 1);
    const safeDur = clamp(profile.durationSec, 0.01, 1);
    const safeRel = clamp(profile.releaseRatio, 0.05, 1);
    const gain = this.level.gain;
    hold(gain, now);
    gain.linearRampToValueAtTime(safePeak, now + 0.016);
    gain.setValueAtTime(safePeak, now + 0.065);
    const fadeEnd = now + 0.065 + safeDur * safeRel;
    gain.linearRampToValueAtTime(0, fadeEnd);
    this.stopAt = fadeEnd + 0.004;
    this.source.stop(this.stopAt);
  }

  release(): void {
    if (this.ended) return;
    this.ended = true;
    const now = this.ctx.currentTime;
    hold(this.level.gain, now);
    this.level.gain.linearRampToValueAtTime(0, now + 0.018);
    this.stopAt = now + 0.022;
    try { this.source.stop(this.stopAt); } catch { /* 이미 정지됨 */ }
  }

  dispose(): void {
    try { this.source.stop(); } catch { /* 이미 정지됨 */ }
    this.ended = true;
    this.source.onended = null;
    this.source.disconnect();
    this.scratch.disconnect();
    this.nibResonance.disconnect();
    this.body.disconnect();
    this.bodyGain.disconnect();
    this.level.disconnect();
    this.panner?.disconnect();
  }
}
