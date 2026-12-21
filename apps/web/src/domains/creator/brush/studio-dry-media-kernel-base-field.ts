/**
 * Separable basis-field cache for 128×128 dry-media kernel tip synthesis.
 *
 * `studioDryMediaKernelTipCoverage` and the radial rim envelope depend only on
 * `(materialId, variant, hardnessStep, aspectBand)` — never on `widthStep` (`0..8`).
 * Factoring the 2D noise + rim evaluation into a reusable IEEE-754 `Float64Array(16384)`
 * basis field and applying the 1D minor-axis band envelope per row eliminates 8/9 (88.9%)
 * of multi-octave noise evaluations across pressure ramps while preserving IEEE-754
 * left-associative `((gainTerm * rimEnvelope) * bandEnvelope)` float32 output bit-for-bit.
 */

export interface KernelTipShapingSpec {
  readonly cut: number;
  readonly gamma: number;
  readonly gain: number;
  readonly rimShoulder: number;
  readonly band?: Readonly<{ zeroAt: number; shoulder: number; floor?: number }>;
  readonly depositionLinearize: number;
}

const BASE_FIELD_MAP_SIZE = 128;
const BASE_FIELD_TEXEL_COUNT = BASE_FIELD_MAP_SIZE * BASE_FIELD_MAP_SIZE;
const BASE_FIELD_SLOT_COUNT = 5 * 4 * 21 * 3;
const BASE_FIELD_CACHE_LIMIT = 48;

const NORM_COORD_128 = (() => {
  const coords = new Float64Array(BASE_FIELD_MAP_SIZE);
  const centre = (BASE_FIELD_MAP_SIZE - 1) / 2;
  for (let index = 0; index < BASE_FIELD_MAP_SIZE; index += 1) {
    coords[index] = (index - centre) / centre;
  }
  return coords;
})();

const baseFieldSlots = new Array<Float64Array | undefined>(BASE_FIELD_SLOT_COUNT);
const baseFieldLruPrev = new Int16Array(BASE_FIELD_SLOT_COUNT).fill(-1);
const baseFieldLruNext = new Int16Array(BASE_FIELD_SLOT_COUNT).fill(-1);
let baseFieldLruHead = -1;
let baseFieldLruTail = -1;
let baseFieldLruSize = 0;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function baseFieldSlotIndex(
  materialOrdinal: number,
  variant: number,
  hardnessStep: number,
  aspectBand: number,
): number {
  return ((materialOrdinal * 4 + variant) * 21 + hardnessStep) * 3 + aspectBand;
}

function touchBaseFieldSlot(slot: number): void {
  if (slot === baseFieldLruTail) return;
  const prev = baseFieldLruPrev[slot]!;
  const next = baseFieldLruNext[slot]!;
  if (prev >= 0) baseFieldLruNext[prev] = next;
  else baseFieldLruHead = next;
  if (next >= 0) baseFieldLruPrev[next] = prev;
  baseFieldLruPrev[slot] = baseFieldLruTail;
  baseFieldLruNext[slot] = -1;
  if (baseFieldLruTail >= 0) baseFieldLruNext[baseFieldLruTail] = slot;
  else baseFieldLruHead = slot;
  baseFieldLruTail = slot;
}

function acquireKernelTipBaseField<M extends string>(
  materialId: M,
  materialOrdinal: number,
  variant: number,
  hardnessStep: number,
  aspectBand: number,
  seed: number,
  hardness: number,
  grainStretch: number,
  shaping: KernelTipShapingSpec,
  sampleCoverage: (
    material: M,
    nx: number,
    ny: number,
    sampleSeed: number,
    sampleHardness: number,
    stretch: number,
  ) => number,
): Float64Array {
  const slot = baseFieldSlotIndex(materialOrdinal, variant, hardnessStep, aspectBand);
  const cached = baseFieldSlots[slot];
  if (cached !== undefined) {
    touchBaseFieldSlot(slot);
    return cached;
  }

  let field: Float64Array;
  if (baseFieldLruSize >= BASE_FIELD_CACHE_LIMIT && baseFieldLruHead >= 0) {
    const oldest = baseFieldLruHead;
    const nextHead = baseFieldLruNext[oldest]!;
    field = baseFieldSlots[oldest]!;
    field.fill(0);
    baseFieldSlots[oldest] = undefined;
    baseFieldLruPrev[oldest] = -1;
    baseFieldLruNext[oldest] = -1;
    baseFieldLruHead = nextHead;
    if (nextHead >= 0) baseFieldLruPrev[nextHead] = -1;
    else baseFieldLruTail = -1;
    baseFieldLruSize -= 1;
  } else {
    field = new Float64Array(BASE_FIELD_TEXEL_COUNT);
  }

  const hardZeroOuterRows = shaping.band !== undefined && !shaping.band.floor
    ? shaping.band.zeroAt
    : 2;
  const cut = shaping.cut;
  const gamma = shaping.gamma;
  const gain = shaping.gain;
  const rimShoulder = shaping.rimShoulder;

  for (let y = 0; y < BASE_FIELD_MAP_SIZE; y += 1) {
    const ny = NORM_COORD_128[y]!;
    if (Math.abs(ny) >= hardZeroOuterRows) continue;
    const row = y * BASE_FIELD_MAP_SIZE;
    const xSpan = Math.sqrt(Math.max(0, 1 - ny * ny));
    const centre = (BASE_FIELD_MAP_SIZE - 1) / 2;
    const xStart = Math.max(0, Math.floor(centre * (1 - xSpan)));
    const xEnd = Math.min(BASE_FIELD_MAP_SIZE - 1, Math.ceil(centre * (1 + xSpan)));
    for (let x = xStart; x <= xEnd; x += 1) {
      const nx = NORM_COORD_128[x]!;
      const radial = Math.hypot(nx, ny);
      if (radial >= 1) continue;
      const rawCoverage = sampleCoverage(materialId, nx, ny, seed, hardness, grainStretch);
      if (!(rawCoverage > cut)) continue;
      const rim = clamp01((1 - radial) / rimShoulder);
      const rimEnvelope = rim * rim * (3 - 2 * rim);
      const shaped = gamma === 1
        ? clamp01(rawCoverage * gain)
        : clamp01(rawCoverage ** gamma * gain);
      field[row + x] = shaped * rimEnvelope;
    }
  }

  baseFieldSlots[slot] = field;
  baseFieldLruPrev[slot] = baseFieldLruTail;
  baseFieldLruNext[slot] = -1;
  if (baseFieldLruTail >= 0) baseFieldLruNext[baseFieldLruTail] = slot;
  else baseFieldLruHead = slot;
  baseFieldLruTail = slot;
  baseFieldLruSize += 1;
  return field;
}

export function bakeSeparableKernelTipAlphas<M extends string>(
  materialId: M,
  materialOrdinal: number,
  variant: number,
  hardnessStep: number,
  widthStep: number,
  widthStepCount: number,
  aspectBand: number,
  seed: number,
  hardness: number,
  grainStretch: number,
  shaping: KernelTipShapingSpec,
  sampleCoverage: (
    material: M,
    nx: number,
    ny: number,
    sampleSeed: number,
    sampleHardness: number,
    stretch: number,
  ) => number,
): Float32Array {
  const baseField = acquireKernelTipBaseField(
    materialId,
    materialOrdinal,
    variant,
    hardnessStep,
    aspectBand,
    seed,
    hardness,
    grainStretch,
    shaping,
    sampleCoverage,
  );
  const alphas = new Float32Array(BASE_FIELD_TEXEL_COUNT);
  const bandSpec = shaping.band;
  if (!bandSpec) {
    alphas.set(baseField);
    return alphas;
  }

  const widthRatio = 0.52 + 0.48 * clamp01(widthStep / widthStepCount);
  const bandZeroAt = bandSpec.zeroAt * widthRatio;
  const bandShoulder = bandSpec.shoulder;
  const bandFloor = bandSpec.floor;
  for (let y = 0; y < BASE_FIELD_MAP_SIZE; y += 1) {
    const ny = NORM_COORD_128[y]!;
    const band = clamp01((bandZeroAt - Math.abs(ny)) / bandShoulder);
    const envelope = band * band * (3 - 2 * band);
    const bandEnvelope = bandFloor
      ? bandFloor + (1 - bandFloor) * envelope
      : envelope;
    if (bandEnvelope <= 0) continue;
    const row = y * BASE_FIELD_MAP_SIZE;
    for (let x = 0; x < BASE_FIELD_MAP_SIZE; x += 1) {
      const base = baseField[row + x]!;
      if (base !== 0) {
        alphas[row + x] = base * bandEnvelope;
      }
    }
  }
  return alphas;
}

export function resetKernelTipBaseFieldCache(): void {
  let cursor = baseFieldLruHead;
  while (cursor >= 0) {
    const next = baseFieldLruNext[cursor]!;
    baseFieldSlots[cursor] = undefined;
    baseFieldLruPrev[cursor] = -1;
    baseFieldLruNext[cursor] = -1;
    cursor = next;
  }
  baseFieldLruHead = -1;
  baseFieldLruTail = -1;
  baseFieldLruSize = 0;
}
