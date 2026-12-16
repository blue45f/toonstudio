/**
 * UI 효과음(SFX) 레시피 · 성형 노이즈 · 라운드-로빈 미세 변주.
 */

export const SFX_NAMES = [
  "tick", "pop", "success", "error", "sparkle", "woosh", "open", "close", "tab", "heart",
  "toggle-on", "toggle-off", "confirm", "soft-warn",
] as const;

/** 재생 가능한 전역 UI 효과음 종류(기존 10종 + 상황맞춤 확장 4종). */
export type SfxName = (typeof SFX_NAMES)[number];

const SFX_NAME_SET: ReadonlySet<string> = new Set(SFX_NAMES);

/** 문자열이 유효한 SfxName인지 판별한다. */
export const isSfxName = (value: unknown): value is SfxName =>
  typeof value === "string" && SFX_NAME_SET.has(value);

/** 라운드-로빈 미세 변주 스냅샷(피치 ±2.5%, 팬 ±0.06). */
export interface UiSfxVariation {
  readonly index: number;
  readonly pitchScale: number;
  readonly panOffset: number;
  readonly brightnessScale: number;
  readonly noiseOffsetSec: number;
}

const SFX_PITCH_OFFSETS = [-0.024, 0.017, -0.011, 0.024, -0.019, 0.008, -0.006, 0.021] as const;
const SFX_PAN_OFFSETS = [-0.056, 0.048, -0.032, 0.058, -0.044, 0.026, -0.018, 0.052] as const;
const SFX_BRIGHT_OFFSETS = [-0.03, 0.032, -0.018, 0.028, -0.024, 0.014, -0.01, 0.025] as const;
const SFX_NOISE_OFFSETS = [0.02, 0.14, 0.07, 0.21, 0.11, 0.26, 0.04, 0.18] as const;
const sfxRoundRobin = new Map<SfxName, number>();

/** 동일 효과음을 연속 호출할 때 자연스러운 미세 피치·패닝 변주를 순환 생성한다. */
export const nextUiSfxVariation = (name: SfxName): UiSfxVariation => {
  const cursor = sfxRoundRobin.get(name) ?? 0;
  const index = cursor % SFX_PITCH_OFFSETS.length;
  sfxRoundRobin.set(name, cursor + 1);
  return {
    index,
    pitchScale: 1 + (SFX_PITCH_OFFSETS[index] ?? 0),
    panOffset: SFX_PAN_OFFSETS[index] ?? 0,
    brightnessScale: 1 + (SFX_BRIGHT_OFFSETS[index] ?? 0),
    noiseOffsetSec: SFX_NOISE_OFFSETS[index] ?? 0,
  };
};

/** 테스트 격리용 라운드-로빈 커서 초기화. */
export const resetUiSfxVariationState = (): void => { sfxRoundRobin.clear(); };

type UiNoiseKind = "velvet" | "paper" | "wood";
interface ShapedUiNoiseBank { readonly sampleRate: number; readonly velvet: AudioBuffer; readonly paper: AudioBuffer; readonly wood: AudioBuffer; }
const uiNoiseCache = new WeakMap<AudioContext, ShapedUiNoiseBank>();
const nextSfxSeed = (state: number): number => {
  let x = state >>> 0;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return x >>> 0;
};

const createShapedUiNoise = (ctx: AudioContext, kind: UiNoiseKind, seedInit: number): AudioBuffer => {
  const sampleRate = Math.max(8, ctx.sampleRate || 44100);
  const frames = Math.max(16, Math.floor(sampleRate * 0.45));
  const buffer = ctx.createBuffer(1, frames, sampleRate);
  const data = buffer.getChannelData(0);
  let seed = seedInit >>> 0;
  let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
  let brown = 0; let prev = 0; let peak = 0;
  for (let i = 0; i < data.length; i += 1) {
    seed = nextSfxSeed(seed);
    const w = seed / 2147483648 - 1;
    // Paul Kellet 핑크 근사(-3 dB/oct): 거친 화이트 치찰음을 걷어낸다.
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    let out: number;
    if (kind === "velvet") {
      seed = nextSfxSeed(seed);
      out = prev * 0.32 + (pink * 0.82 + ((seed & 7) === 0 ? w * 0.35 : 0) * 0.18) * 0.68;
      prev = out;
    } else if (kind === "paper") {
      out = pink * 0.58 + (pink - prev * 0.55) * 0.42;
      prev = pink;
    } else {
      brown = (brown + 0.045 * w) / 1.045;
      out = brown * 0.65 + pink * 0.35;
    }
    data[i] = out;
    const abs = Math.abs(out);
    if (abs > peak) peak = abs;
  }
  if (peak > 1e-6) {
    const scale = 0.88 / peak;
    for (let i = 0; i < data.length; i += 1) data[i] = (data[i] ?? 0) * scale;
  }
  return buffer;
};

const getShapedUiNoise = (ctx: AudioContext, kind: UiNoiseKind): AudioBuffer => {
  const sampleRate = Math.max(8, ctx.sampleRate || 44100);
  const cached = uiNoiseCache.get(ctx);
  if (cached && cached.sampleRate === sampleRate) return cached[kind];
  const bank: ShapedUiNoiseBank = {
    sampleRate,
    velvet: createShapedUiNoise(ctx, "velvet", 0x9e3779b9),
    paper: createShapedUiNoise(ctx, "paper", 0x85ebca6b),
    wood: createShapedUiNoise(ctx, "wood", 0xc2b2ae35),
  };
  uiNoiseCache.set(ctx, bank);
  return bank[kind];
};

const clampSfxHz = (ctx: AudioContext, hz: number): number =>
  Math.max(40, Math.min(Math.max(200, (ctx.sampleRate || 44100) * 0.45), hz));

const setSfxParam = (param: AudioParam | undefined, value: number, time: number): void => {
  if (!param) return;
  if (typeof param.setValueAtTime === "function") param.setValueAtTime(value, time);
  else param.value = value;
};

const rampSfxParam = (param: AudioParam | undefined, value: number, time: number): void => {
  if (!param) return;
  const safe = Math.max(0.0001, value);
  if (typeof param.exponentialRampToValueAtTime === "function") param.exponentialRampToValueAtTime(safe, time);
  else param.value = safe;
};

const connectSfxPan = (ctx: AudioContext, node: AudioNode, out: AudioNode, pan: number, t: number): void => {
  const clamped = Math.max(-0.85, Math.min(0.85, pan));
  if (typeof ctx.createStereoPanner === "function" && Math.abs(clamped) > 0.001) {
    const panner = ctx.createStereoPanner();
    setSfxParam(panner.pan, clamped, t);
    node.connect(panner);
    panner.connect(out);
    return;
  }
  node.connect(out);
};

interface UiNoiseLayer {
  readonly kind: UiNoiseKind; readonly delayMs?: number; readonly durationMs: number;
  readonly peak: number; readonly fromHz: number; readonly midHz?: number; readonly toHz?: number;
  readonly filterType?: BiquadFilterType; readonly q?: number; readonly attackRatio?: number;
  readonly pan?: number; readonly offsetShift?: number;
}
interface UiToneLayer {
  readonly type?: OscillatorType; readonly hz: number; readonly settleToHz?: number;
  readonly settleMs?: number; readonly delayMs?: number; readonly durationMs: number;
  readonly peak: number; readonly attackMs?: number; readonly lowpassHz: number;
  readonly pan?: number; readonly detune?: number;
}
interface UiSfxSpec {
  readonly noises?: readonly UiNoiseLayer[];
  readonly tones?: readonly UiToneLayer[];
}

const UI_SFX_SPECS: Record<SfxName, UiSfxSpec> = {
  // tick — 월넛 나무·종이 촉각 미세 탭(고역 귀찌름 제거, 라운드-로빈 미세 변주).
  tick: {
    noises: [{ kind: "wood", durationMs: 18, peak: 0.036, fromHz: 1480, toHz: 860, q: 1.05, pan: -0.04 }],
    tones: [
      { hz: 470, settleToHz: 345, settleMs: 14, durationMs: 44, peak: 0.072, attackMs: 2.5, lowpassHz: 1950 },
      { hz: 940, settleToHz: 850, delayMs: 2, durationMs: 28, peak: 0.016, attackMs: 3, lowpassHz: 2500, pan: 0.04 },
    ],
  },
  // tab — 고급 카드/종이 탭 플릭 + 은은한 공명.
  tab: {
    noises: [{ kind: "paper", durationMs: 28, peak: 0.04, fromHz: 1620, toHz: 2380, q: 1.15, attackRatio: 0.16, pan: -0.07 }],
    tones: [
      { hz: 535, settleToHz: 585, settleMs: 22, delayMs: 3, durationMs: 60, peak: 0.056, attackMs: 3, lowpassHz: 2400 },
      { hz: 1170, delayMs: 8, durationMs: 64, peak: 0.017, attackMs: 4, lowpassHz: 3100, detune: -3, pan: 0.09 },
    ],
  },
  // woosh — raw triangle 완전 제거, 벨벳·종이 노이즈 밴드패스 부드러운 공기 스윕.
  woosh: {
    noises: [
      { kind: "velvet", durationMs: 175, peak: 0.095, fromHz: 280, midHz: 1120, toHz: 480, q: 1.05, attackRatio: 0.36, pan: -0.12 },
      { kind: "paper", delayMs: 18, durationMs: 135, peak: 0.036, fromHz: 880, midHz: 1980, toHz: 940, q: 0.85, attackRatio: 0.34, pan: 0.12, offsetShift: 0.09 },
    ],
  },
  // open — 나무 서랍·케이스가 열리며 울리는 따뜻한 2중 공명 + 부드러운 촉감 트랜지언트.
  open: {
    noises: [{ kind: "velvet", durationMs: 56, peak: 0.038, fromHz: 500, toHz: 1220, q: 0.9, attackRatio: 0.28, pan: -0.09 }],
    tones: [
      { hz: 329.63, settleToHz: 392, settleMs: 55, durationMs: 115, peak: 0.086, attackMs: 6, lowpassHz: 1750, pan: -0.04 },
      { type: "triangle", hz: 587.33, delayMs: 24, durationMs: 135, peak: 0.052, attackMs: 8, lowpassHz: 1650, pan: 0.08 },
      { hz: 880, delayMs: 34, durationMs: 105, peak: 0.018, attackMs: 8, lowpassHz: 2500, pan: 0.12 },
    ],
  },
  // close — 나무 서랍·케이스가 부드럽게 안착하는 2중 댐핑 공명.
  close: {
    noises: [{ kind: "wood", durationMs: 46, peak: 0.044, fromHz: 1120, toHz: 380, filterType: "lowpass", q: 0.72, attackRatio: 0.16, pan: 0.07 }],
    tones: [
      { hz: 440, settleToHz: 329.63, settleMs: 42, durationMs: 74, peak: 0.066, attackMs: 4, lowpassHz: 1600, pan: 0.04 },
      { hz: 246.94, settleToHz: 196, settleMs: 52, delayMs: 24, durationMs: 98, peak: 0.084, attackMs: 5, lowpassHz: 1150, pan: -0.07 },
    ],
  },
  // pop — 맑은 펠트 마림바/칼림바 배음(찌르는 고역 컷).
  pop: {
    noises: [{ kind: "wood", durationMs: 15, peak: 0.028, fromHz: 1120, toHz: 680, q: 0.9, attackRatio: 0.15 }],
    tones: [
      { hz: 512, settleToHz: 493.88, settleMs: 14, durationMs: 110, peak: 0.092, attackMs: 3, lowpassHz: 2150 },
      { hz: 246.94, durationMs: 80, peak: 0.036, attackMs: 4, lowpassHz: 980, pan: -0.05 },
      { hz: 987.77, delayMs: 4, durationMs: 52, peak: 0.026, attackMs: 3, lowpassHz: 2700, pan: 0.08 },
    ],
  },
  // heart — 따뜻한 펠트 칼림바 2음 울림.
  heart: {
    noises: [
      { kind: "wood", durationMs: 14, peak: 0.02, fromHz: 1320, toHz: 840, filterType: "lowpass", pan: -0.06 },
      { kind: "paper", delayMs: 58, durationMs: 14, peak: 0.018, fromHz: 1750, toHz: 1150, q: 0.9, pan: 0.08, offsetShift: 0.06 },
    ],
    tones: [
      { hz: 587.33, durationMs: 115, peak: 0.082, attackMs: 4, lowpassHz: 2350, pan: -0.07 },
      { hz: 1174.66, delayMs: 4, durationMs: 50, peak: 0.02, attackMs: 4, lowpassHz: 2900, pan: -0.03 },
      { hz: 880, delayMs: 58, durationMs: 165, peak: 0.076, attackMs: 4, lowpassHz: 2750, pan: 0.09 },
      { hz: 440, delayMs: 58, durationMs: 135, peak: 0.032, attackMs: 6, lowpassHz: 1550, pan: 0.03 },
    ],
  },
  // success — 따뜻한 어쿠스틱 칼림바/펠트 피아노 화음 + 벨벳 공기감.
  success: {
    noises: [
      { kind: "velvet", durationMs: 165, peak: 0.024, fromHz: 880, toHz: 1840, q: 0.8, attackRatio: 0.35 },
      { kind: "wood", delayMs: 0, durationMs: 11, peak: 0.013, fromHz: 1350, toHz: 820, q: 0.9, pan: -0.15 },
      { kind: "wood", delayMs: 52, durationMs: 11, peak: 0.013, fromHz: 1490, toHz: 860, q: 0.9, pan: -0.04, offsetShift: 0.04 },
      { kind: "wood", delayMs: 104, durationMs: 11, peak: 0.013, fromHz: 1630, toHz: 900, q: 0.9, pan: 0.07, offsetShift: 0.08 },
      { kind: "wood", delayMs: 156, durationMs: 11, peak: 0.013, fromHz: 1770, toHz: 940, q: 0.9, pan: 0.16, offsetShift: 0.12 },
    ],
    tones: [
      { hz: 293.66, durationMs: 240, peak: 0.042, attackMs: 8, lowpassHz: 1150, pan: -0.06 },
      { hz: 587.33, delayMs: 0, durationMs: 270, peak: 0.088, attackMs: 4, lowpassHz: 2600, pan: -0.15 },
      { hz: 739.99, delayMs: 52, durationMs: 250, peak: 0.078, attackMs: 4, lowpassHz: 2840, pan: -0.04 },
      { hz: 880, delayMs: 104, durationMs: 230, peak: 0.068, attackMs: 4, lowpassHz: 3080, pan: 0.07 },
      { hz: 1318.51, delayMs: 156, durationMs: 210, peak: 0.058, attackMs: 4, lowpassHz: 3320, pan: 0.16 },
    ],
  },
  // sparkle — 부드러운 어쿠스틱 칼림바·펠트 셀레스타 상행 화음 + 공기감.
  sparkle: {
    noises: [{ kind: "paper", durationMs: 155, peak: 0.024, fromHz: 1650, toHz: 2950, q: 0.9, attackRatio: 0.35 }],
    tones: [
      { hz: 659.25, delayMs: 0, durationMs: 210, peak: 0.068, attackMs: 4, lowpassHz: 3200, detune: 3, pan: -0.17 },
      { hz: 880, delayMs: 34, durationMs: 210, peak: 0.059, attackMs: 4, lowpassHz: 3340, detune: -3, pan: -0.06 },
      { hz: 1174.66, delayMs: 68, durationMs: 210, peak: 0.05, attackMs: 4, lowpassHz: 3480, detune: 3, pan: 0.06 },
      { hz: 1479.98, delayMs: 102, durationMs: 210, peak: 0.041, attackMs: 4, lowpassHz: 3620, detune: -3, pan: 0.17 },
    ],
  },
  // error — 거슬리지 않는 낮은 댐핑 우드 더블-탭.
  error: {
    noises: [
      { kind: "wood", durationMs: 22, peak: 0.038, fromHz: 680, toHz: 410, q: 0.85, pan: -0.05 },
      { kind: "wood", delayMs: 82, durationMs: 24, peak: 0.032, fromHz: 540, toHz: 330, q: 0.85, pan: 0.05, offsetShift: 0.08 },
    ],
    tones: [
      { hz: 238, settleToHz: 196, settleMs: 36, durationMs: 74, peak: 0.088, attackMs: 4, lowpassHz: 940, pan: -0.05 },
      { hz: 196, settleToHz: 158, settleMs: 42, delayMs: 82, durationMs: 90, peak: 0.076, attackMs: 4, lowpassHz: 820, pan: 0.05 },
    ],
  },
  // toggle-on / toggle-off — 나무·황동 정밀 스위치 ON(상승 래치) / OFF(하강 안착).
  "toggle-on": {
    noises: [{ kind: "paper", durationMs: 17, peak: 0.032, fromHz: 1850, toHz: 2420, q: 1.1, pan: 0.04 }],
    tones: [
      { hz: 480, settleToHz: 620, settleMs: 26, durationMs: 56, peak: 0.068, attackMs: 3, lowpassHz: 2250, pan: 0.05 },
      { hz: 1240, delayMs: 8, durationMs: 52, peak: 0.022, attackMs: 3, lowpassHz: 2950, pan: 0.09 },
    ],
  },
  "toggle-off": {
    noises: [{ kind: "wood", durationMs: 18, peak: 0.03, fromHz: 1450, toHz: 880, q: 0.95, pan: -0.04 }],
    tones: [
      { hz: 555, settleToHz: 385, settleMs: 28, durationMs: 58, peak: 0.064, attackMs: 3, lowpassHz: 1850, pan: -0.05 },
      { hz: 290, delayMs: 6, durationMs: 60, peak: 0.028, attackMs: 4, lowpassHz: 1200, pan: -0.08 },
    ],
  },
  // confirm / soft-warn — 저장·완료 확신 2음 안착 / 삭제·주의 저역 우드 경고 탭.
  confirm: {
    noises: [{ kind: "wood", durationMs: 16, peak: 0.026, fromHz: 1380, toHz: 940, q: 0.95, pan: -0.04 }],
    tones: [
      { hz: 440, durationMs: 95, peak: 0.072, attackMs: 3.5, lowpassHz: 2050, pan: -0.05 },
      { hz: 659.25, delayMs: 42, durationMs: 145, peak: 0.078, attackMs: 4, lowpassHz: 2600, pan: 0.07 },
      { hz: 329.63, delayMs: 42, durationMs: 125, peak: 0.028, attackMs: 6, lowpassHz: 1300, pan: 0.02 },
    ],
  },
  "soft-warn": {
    noises: [{ kind: "wood", durationMs: 26, peak: 0.038, fromHz: 760, toHz: 420, filterType: "lowpass", q: 0.78, pan: -0.04 }],
    tones: [
      { hz: 262, settleToHz: 214, settleMs: 38, durationMs: 84, peak: 0.08, attackMs: 4, lowpassHz: 1050, pan: -0.05 },
      { hz: 174.61, delayMs: 28, durationMs: 76, peak: 0.036, attackMs: 5, lowpassHz: 850, pan: 0.05 },
    ],
  },
};

/** 지정된 UI 효과음 레시피를 라운드-로빈 미세 변주와 함께 합성한다. */
export const renderUiSfxRecipe = (
  name: SfxName,
  ctx: AudioContext,
  output: AudioNode,
  now: number,
): UiSfxVariation => {
  const safeName: SfxName = isSfxName(name) ? name : "tick";
  const v = nextUiSfxVariation(safeName);
  const spec = UI_SFX_SPECS[safeName];
  for (const n of spec.noises ?? []) {
    const startAt = now + (n.delayMs ?? 0) / 1000;
    const duration = Math.max(0.008, n.durationMs / 1000);
    const src = ctx.createBufferSource();
    const flt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = getShapedUiNoise(ctx, n.kind);
    src.loop = true;
    flt.type = n.filterType ?? "bandpass";
    setSfxParam(flt.frequency, clampSfxHz(ctx, n.fromHz * v.brightnessScale), startAt);
    if (n.midHz) rampSfxParam(flt.frequency, clampSfxHz(ctx, n.midHz * v.brightnessScale), startAt + duration * 0.48);
    if (n.toHz) rampSfxParam(flt.frequency, clampSfxHz(ctx, n.toHz * v.brightnessScale), startAt + duration);
    setSfxParam(flt.Q, n.q ?? 0.9, startAt);
    const atk = Math.min(duration * 0.6, Math.max(0.0025, duration * (n.attackRatio ?? 0.14)));
    setSfxParam(gain.gain, 0.0001, startAt);
    rampSfxParam(gain.gain, Math.max(0.0002, n.peak), startAt + atk);
    rampSfxParam(gain.gain, 0.0001, startAt + duration);
    src.connect(flt);
    flt.connect(gain);
    connectSfxPan(ctx, gain, output, (n.pan ?? 0) + v.panOffset, startAt);
    src.start(startAt, (v.noiseOffsetSec + (n.offsetShift ?? 0)) % 0.35);
    src.stop(startAt + duration + 0.015);
  }
  for (const t of spec.tones ?? []) {
    const startAt = now + (t.delayMs ?? 0) / 1000;
    const duration = Math.max(0.012, t.durationMs / 1000);
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = t.type ?? "sine";
    setSfxParam(osc.frequency, clampSfxHz(ctx, t.hz * v.pitchScale), startAt);
    if (t.detune) setSfxParam(osc.detune, t.detune, startAt);
    if (t.settleToHz) {
      const settleSec = t.settleMs ? Math.min(duration, t.settleMs / 1000) : duration;
      rampSfxParam(osc.frequency, clampSfxHz(ctx, t.settleToHz * v.pitchScale), startAt + Math.max(0.005, settleSec));
    }
    flt.type = "lowpass";
    setSfxParam(flt.frequency, clampSfxHz(ctx, t.lowpassHz * v.brightnessScale), startAt);
    setSfxParam(flt.Q, 0.65, startAt);
    const atk = Math.min(duration * 0.45, Math.max(0.0025, (t.attackMs ?? 3.5) / 1000));
    setSfxParam(gain.gain, 0.0001, startAt);
    rampSfxParam(gain.gain, Math.max(0.0002, t.peak), startAt + atk);
    rampSfxParam(gain.gain, 0.0001, startAt + duration);
    osc.connect(flt);
    flt.connect(gain);
    connectSfxPan(ctx, gain, output, (t.pan ?? 0) + v.panOffset, startAt);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.018);
  }
  return v;
};
