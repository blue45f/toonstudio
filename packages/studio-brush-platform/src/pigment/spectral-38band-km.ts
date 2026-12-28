/** 38-band (380..750nm, 10nm) CIE 1931 2deg D65 Kubelka-Munk spectral pigment mixer & OKLab gamut mapper. */
export const SPECTRAL_38BAND_COUNT = 38 as const;
export const SPECTRAL_38BAND_MIN_NM = 380 as const;
export const SPECTRAL_38BAND_STEP_NM = 10 as const;
const EPS = 1e-4;

export const CIE_1931_D65_WEIGHTS_X: readonly number[] = Object.freeze([
  .000065,.000219,.001121,.003768,.011884,.023294,.03457,.037235,.032428,.02124,.010494,.003297,.000507,.000949,.006276,.01687,.028698,.042688,.056272,.069492,.083079,.086153,.090494,.08503,.070928,.050644,.035485,.021475,.01252,.006807,.003466,.001498,.00077,.000407,.000169,.000095,.000049,.00002,
]);
export const CIE_1931_D65_WEIGHTS_Y: readonly number[] = Object.freeze([
  .000002,.000006,.000031,.000105,.000354,.000951,.002282,.004207,.006689,.009888,.015249,.021418,.033423,.05131,.070402,.087839,.094249,.097957,.094152,.086781,.078857,.063527,.053741,.042646,.031617,.020885,.01386,.008103,.00463,.002491,.001259,.000542,.000278,.000147,.000061,.000034,.000018,.000007,
]);
export const CIE_1931_D65_WEIGHTS_Z: readonly number[] = Object.freeze([
  .000305,.001038,.005318,.01797,.057126,.113748,.173506,.196373,.18624,.140069,.08925,.047937,.02817,.016151,.007766,.0043,.002007,.000862,.000369,.000192,.00015,.000092,.000068,.000029,.000016,.000004,.000002,0,0,0,0,0,0,0,0,0,0,0,
]);

const BC: readonly number[] = Object.freeze([
  .975855,.975858,.975872,.975935,.976157,.976847,.978275,.980348,.982546,.984425,.985815,.986714,.987202,.98728,.986889,.985892,.983976,.980433,.973184,.954867,.889433,.605982,.208067,.063489,.026327,.015325,.011419,.009753,.008979,.008615,.008449,.008378,.008345,.008332,.008328,.008328,.008329,.008329,
]);
const BM: readonly number[] = Object.freeze([
  .972425,.97242,.972389,.972203,.971471,.968824,.962923,.958114,.94718,.918662,.828057,.571968,.287997,.135094,.068667,.040233,.028519,.025781,.032324,.060995,.170299,.477461,.791248,.919825,.960595,.974388,.980025,.982538,.983729,.984294,.984552,.984663,.984712,.984732,.984736,.984736,.984734,.984733,
]);
const BY: readonly number[] = Object.freeze([
  .020908,.020913,.020931,.021021,.021357,.022522,.025657,.03329,.051652,.100436,.239053,.535743,.798797,.911964,.954037,.971345,.97933,.983354,.985388,.986313,.986562,.98638,.985976,.985498,.985061,.984725,.984493,.984352,.984272,.98423,.98421,.9842,.984195,.984193,.984192,.984191,.984191,.984191,
]);
const comp = (a: readonly number[]): readonly number[] => Object.freeze(a.map((v) => Math.round((1 - v) * 1e6) / 1e6));
export const SPECTRAL_38BAND_BASIS = Object.freeze({ C: BC, M: BM, Y: BY, R: comp(BC), G: comp(BM), B: comp(BY) });

export interface SpectralRgb01 { readonly r: number; readonly g: number; readonly b: number }
export interface OklabColor { readonly L: number; readonly a: number; readonly b: number }
export interface Spectral38KmMixInput {
  readonly colorASrgb01: SpectralRgb01;
  readonly colorBSrgb01: SpectralRgb01;
  readonly factorA: number;
  readonly factorB: number;
  readonly tintingStrengthA?: number;
  readonly tintingStrengthB?: number;
}
export interface Spectral38KmMixOutput {
  readonly mixedSrgb01: SpectralRgb01;
  readonly mixedLinearRgb01: SpectralRgb01;
  readonly oklabLCh: { readonly L: number; readonly C: number; readonly hDeg: number };
  readonly spectralReflectance38: readonly number[];
  readonly chromaPreservationDeltaC: number;
  readonly chromaPreservationGain01: number;
}

/** D05/D06: 2-Flux 유한 도막(Finite-Layer) Kubelka-Munk 글레이징 입력. */
export interface FiniteLayerKmGlazeInput {
  /** 도포 물감 선형 sRGB (`[0..1]`). */
  readonly pigmentLinearRgb01: SpectralRgb01;
  /** 바탕(종이/하부 건조층) 선형 sRGB (`[0..1]`). */
  readonly substrateLinearRgb01: SpectralRgb01;
  /** 스트로크-격리 워시 커버리지 (`0..1`, 자기 교차 중복 누적 제거). */
  readonly washCoverage01: number;
  /** 스트로크 전체 불투명도 (`0..1`). */
  readonly strokeOpacity01: number;
  /** 단위 도막 광학 두께 (`S * d >= 0`, 수채화 워시 `~0.6..1.8`, 과슈/마카 `~2.5..8.0`). */
  readonly filmThickness: number;
}

/** T19: 투명 검정(`rgba(0,0,0,0)`) 무오염 젖은 안료 픽업 입력. */
export interface WetPigmentPickupSafeInput {
  /** 브러시에 장전된 현재 물감 선형 sRGB (`[0..1]`). */
  readonly brushLinearRgb01: SpectralRgb01;
  /** 캔버스 픽셀의 프리멀티플라이드(또는 직선) 선형 RGB. */
  readonly canvasRgb: SpectralRgb01;
  /** 캔버스 픽셀 알파 (`0..1`). */
  readonly canvasAlpha01: number;
  /** `canvasRgb`가 프리멀티플라이드 상태인지 여부(기본 `true`). */
  readonly canvasPremultiplied?: boolean;
  /** 캔버스 픽셀의 광학 도막 질량 (`tau >= 0`). */
  readonly canvasOpticalThickness: number;
  /** 브러시 픽업 강도 (`0..1`). */
  readonly pickupStrength01: number;
}

const clamp01 = (v: number): number => (!Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v);
export const spectralSrgbToLinear01 = (x: number): number => { const c = clamp01(x); return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
export const spectralLinearToSrgb01 = (x: number): number => { const c = clamp01(x); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };

const SRGB8_TO_LINEAR01 = Float64Array.from({ length: 256 }, (_, i) => spectralSrgbToLinear01(i / 255));
const CIE_WX = Float64Array.from(CIE_1931_D65_WEIGHTS_X);
const CIE_WY = Float64Array.from(CIE_1931_D65_WEIGHTS_Y);
const CIE_WZ = Float64Array.from(CIE_1931_D65_WEIGHTS_Z);

function srgb8ToLinear01(v: number): number {
  const idx = v | 0;
  return idx === v && idx >= 0 && idx <= 255 ? SRGB8_TO_LINEAR01[idx]! : spectralSrgbToLinear01(v / 255);
}

function fastHypot2(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const s = dx * dx + dy * dy;
  return s > 1e-300 && s < 1e300 ? Math.sqrt(s) : Math.hypot(dx, dy);
}

export function linearSrgbToOklab(rgb: SpectralRgb01): OklabColor {
  const l = Math.cbrt(0.4122214708 * rgb.r + 0.5363325363 * rgb.g + 0.0514459929 * rgb.b);
  const m = Math.cbrt(0.2119034982 * rgb.r + 0.6806995451 * rgb.g + 0.1073969566 * rgb.b);
  const s = Math.cbrt(0.0883024619 * rgb.r + 0.2817188376 * rgb.g + 0.6299787005 * rgb.b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabToLinearSrgbUnclamped(lab: OklabColor): SpectralRgb01 {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

export function oklabDeltaE(left: OklabColor, right: OklabColor): number {
  const dL = left.L - right.L, da = left.a - right.a, db = left.b - right.b;
  if (dL === 0 && da === 0 && db === 0) return 0;
  const s = dL * dL + da * da + db * db;
  return s > 1e-300 && s < 1e300 ? Math.sqrt(s) : Math.hypot(dL, da, db);
}

export function oklabHueAngleDeg(lab: OklabColor): number {
  return ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
}

export function oklabHueDifferenceDeg(a: OklabColor, b: OklabColor): number {
  const diff = Math.abs(oklabHueAngleDeg(a) - oklabHueAngleDeg(b)) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/** Display-P3 (D65 선형) -> 선형 sRGB (비클램프 3x3 색역 변환). */
export function displayP3LinearToLinearSrgbUnclamped(p3: SpectralRgb01): SpectralRgb01 {
  return {
    r: 1.22494017628056 * p3.r - 0.22494017628056 * p3.g,
    g: -0.04205695470969 * p3.r + 1.04205695470969 * p3.g,
    b: -0.01963755459033 * p3.r - 0.07863604555063 * p3.g + 1.09827360014096 * p3.b,
  };
}

function isInUnitLinearRgb(rgb: SpectralRgb01): boolean {
  return rgb.r >= 0 && rgb.r <= 1 && rgb.g >= 0 && rgb.g <= 1 && rgb.b >= 0 && rgb.b <= 1;
}

function findMaxSrgbOklabChroma(L: number, ua: number, ub: number): number {
  let lo = 0;
  let hi = 0.45;
  for (let step = 0; step < 28; step += 1) {
    const mid = 0.5 * (lo + hi);
    const rgb = oklabToLinearSrgbUnclamped({ L, a: mid * ua, b: mid * ub });
    if (isInUnitLinearRgb(rgb)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Display-P3 선형 색상을 OKLab 등색상(Constant-Hue) 광선 상의 `C^1` 연속 쌍곡선 소프트 니(`0.88 * C_max`)로
 * 선형 sRGB `[0, 1]^3` 색역 내부로 압축한다 (`|Delta h| < 0.01 deg`, 선형 코어 `DeltaE_OK === 0`).
 */
export function compressDisplayP3ToLinearSrgbOklabSoftKnee(
  p3Linear: SpectralRgb01,
  kneeRatio = 0.88,
): SpectralRgb01 {
  const safeP3: SpectralRgb01 = {
    r: clamp01(p3Linear.r),
    g: clamp01(p3Linear.g),
    b: clamp01(p3Linear.b),
  };
  const unclampedSrgb = displayP3LinearToLinearSrgbUnclamped(safeP3);
  const lab = linearSrgbToOklab(unclampedSrgb);
  const L = clamp01(lab.L);
  if (L <= 1e-6) return { r: 0, g: 0, b: 0 };
  if (L >= 1 - 1e-6) return { r: 1, g: 1, b: 1 };

  const chroma = fastHypot2(lab.a, lab.b);
  if (chroma <= 1e-7) {
    const neutral = oklabToLinearSrgbUnclamped({ L, a: 0, b: 0 });
    return { r: clamp01(neutral.r), g: clamp01(neutral.g), b: clamp01(neutral.b) };
  }

  const ua = lab.a / chroma;
  const ub = lab.b / chroma;
  const effKnee = Math.min(0.99, Math.max(0.5, Number.isFinite(kneeRatio) ? kneeRatio : 0.88));
  const cMax = findMaxSrgbOklabChroma(L, ua, ub);
  if (cMax <= 1e-7) {
    const neutral = oklabToLinearSrgbUnclamped({ L, a: 0, b: 0 });
    return { r: clamp01(neutral.r), g: clamp01(neutral.g), b: clamp01(neutral.b) };
  }

  const cKnee = effKnee * cMax;
  if (chroma <= cKnee && isInUnitLinearRgb(unclampedSrgb)) {
    return unclampedSrgb;
  }

  const span = Math.max(1e-9, cMax - cKnee);
  const excess = Math.max(0, chroma - cKnee);
  const cOut = chroma <= cKnee ? chroma : cKnee + (span * excess) / (excess + span);
  const mapped = oklabToLinearSrgbUnclamped({ L, a: cOut * ua, b: cOut * ub });
  return { r: clamp01(mapped.r), g: clamp01(mapped.g), b: clamp01(mapped.b) };
}

export function linearRgbToSpectralReflectance38(rgb: SpectralRgb01, out = new Float32Array(38)): Float32Array {
  let r = clamp01(rgb.r), g = clamp01(rgb.g), b = clamp01(rgb.b);
  const w = Math.min(r, g, b); r -= w; g -= w; b -= w;
  const c = Math.min(g, b), m = Math.min(r, b), y = Math.min(r, g);
  const pr = Math.min(Math.max(0, r - b), Math.max(0, r - g));
  const pg = Math.min(Math.max(0, g - b), Math.max(0, g - r));
  const pb = Math.min(Math.max(0, b - g), Math.max(0, b - r));
  const { C, M, Y, R, G, B } = SPECTRAL_38BAND_BASIS;
  for (let i = 0; i < 38; i += 1) {
    const v = w + c * C[i]! + m * M[i]! + y * Y[i]! + pr * R[i]! + pg * G[i]! + pb * B[i]!;
    out[i] = v < EPS ? EPS : v > 1 ? 1 : v;
  }
  return out;
}

export function spectralReflectance38ToLinearRgb(refl: ArrayLike<number>): SpectralRgb01 {
  let X = 0, Y = 0, Z = 0;
  for (let i = 0; i < 38; i += 1) {
    const r = refl[i] ?? EPS;
    X += r * CIE_WX[i]!; Y += r * CIE_WY[i]!; Z += r * CIE_WZ[i]!;
  }
  return {
    r: clamp01(3.2409699419045213 * X - 1.5373831775700935 * Y - 0.4986107602930033 * Z),
    g: clamp01(-0.9692436362808798 * X + 1.8759675015077206 * Y + 0.04155505740717561 * Z),
    b: clamp01(0.05563007969699361 * X - 0.20397695888897657 * Y + 1.0569715142428786 * Z),
  };
}

/**
 * D06: 단일 파장 밴드의 2-Flux 유한 도막 Kubelka-Munk 반사율 평가기.
 *
 * `R(sd) = R_inf * (1 - e^{-2 b sd}) / (1 - R_inf^2 e^{-2 b sd})`,
 * `T(sd) = (1 - R_inf^2) e^{-b sd} / (1 - R_inf^2 e^{-2 b sd})`,
 * `F(B)  = R + (T^2 * B) / (1 - R * B)`.
 *
 * `R_inf == B`일 때 모든 `sd >= 0`에서 정확히 `F(B) === B`를 보존해 중간 회색 `0.025` 암화 오차를 제거한다.
 */
export function evaluateFiniteLayerKmReflectance(
  rInfBand: number,
  substrateBand: number,
  opticalThicknessSd: number,
): number {
  const rInf = Math.min(1 - 1e-6, Math.max(EPS, rInfBand));
  const sub = Math.min(1, Math.max(EPS, substrateBand));
  const sd = Math.max(0, Number.isFinite(opticalThicknessSd) ? opticalThicknessSd : 0);
  if (sd <= 1e-8) return sub;
  const r2 = rInf * rInf;
  const b = (1 - r2) / (2 * rInf);
  const em = Math.exp(-b * sd);
  const e2 = em * em;
  const denom = Math.max(1e-9, 1 - r2 * e2);
  const R = (rInf * (1 - e2)) / denom;
  const T = ((1 - r2) * em) / denom;
  const glaze = R + (T * T * sub) / Math.max(1e-9, 1 - R * sub);
  return glaze < EPS ? EPS : glaze > 1 ? 1 : glaze;
}

const RA = new Float32Array(38);
const RB = new Float32Array(38);
const RM = new Float32Array(38);
const R_PIGMENT = new Float32Array(38);
const R_SUBSTRATE = new Float32Array(38);
const R_GLAZE = new Float32Array(38);

/**
 * D05/D06: 스트로크-격리 워시 버퍼 커버리지와 유한 도막 두께를 분리해 바탕 위에 38밴드 K-M 글레이징을 수행한다.
 */
export function compositeFiniteLayerKm38OverSubstrate(
  input: FiniteLayerKmGlazeInput,
): SpectralRgb01 {
  const cov = clamp01(input.washCoverage01);
  const op = clamp01(input.strokeOpacity01);
  const effGate = cov * op;
  if (effGate <= 1e-7) {
    return {
      r: clamp01(input.substrateLinearRgb01.r),
      g: clamp01(input.substrateLinearRgb01.g),
      b: clamp01(input.substrateLinearRgb01.b),
    };
  }
  const sd = Math.max(0, Number.isFinite(input.filmThickness) ? input.filmThickness : 0) * cov;
  if (sd <= 1e-8) {
    return {
      r: clamp01(input.substrateLinearRgb01.r),
      g: clamp01(input.substrateLinearRgb01.g),
      b: clamp01(input.substrateLinearRgb01.b),
    };
  }
  linearRgbToSpectralReflectance38(input.pigmentLinearRgb01, R_PIGMENT);
  linearRgbToSpectralReflectance38(input.substrateLinearRgb01, R_SUBSTRATE);
  for (let i = 0; i < 38; i += 1) {
    const glazed = evaluateFiniteLayerKmReflectance(R_PIGMENT[i]!, R_SUBSTRATE[i]!, sd);
    R_GLAZE[i] = R_SUBSTRATE[i]! + (glazed - R_SUBSTRATE[i]!) * op;
  }
  return spectralReflectance38ToLinearRgb(R_GLAZE);
}

/**
 * T19: 빈 캔버스(`rgba(0,0,0,0)`)의 검은 RGB 채널이 젖은 브러시를 오염시키는 그을음(Black Soot) 버그를
 * 알파 및 광학 도막 두께 게이팅으로 완전히 차단하는 안전한 안료 픽업 샘플러.
 */
export function sampleWetPigmentPickupSafe(
  input: WetPigmentPickupSafeInput,
): { readonly loadedLinearRgb01: SpectralRgb01; readonly effectivePickupWeight01: number } {
  const brush: SpectralRgb01 = {
    r: clamp01(input.brushLinearRgb01.r),
    g: clamp01(input.brushLinearRgb01.g),
    b: clamp01(input.brushLinearRgb01.b),
  };
  const alpha = clamp01(input.canvasAlpha01);
  const tau = Math.max(0, Number.isFinite(input.canvasOpticalThickness) ? input.canvasOpticalThickness : 0);
  const strength = clamp01(input.pickupStrength01);
  if (alpha <= 1e-5 || tau <= 1e-6 || strength <= 1e-6) {
    return { loadedLinearRgb01: brush, effectivePickupWeight01: 0 };
  }
  const opticalGate = 1 - Math.exp(-3.0 * tau);
  const weight = clamp01(strength * alpha * opticalGate);
  if (weight <= 1e-6) {
    return { loadedLinearRgb01: brush, effectivePickupWeight01: 0 };
  }
  const invA = input.canvasPremultiplied === false ? 1 : 1 / alpha;
  const unpremulCanvas: SpectralRgb01 = {
    r: clamp01(input.canvasRgb.r * invA),
    g: clamp01(input.canvasRgb.g * invA),
    b: clamp01(input.canvasRgb.b * invA),
  };
  const mixed = kmBlendInto(brush, unpremulCanvas, 1 - weight, weight, 1, 1);
  return { loadedLinearRgb01: mixed, effectivePickupWeight01: weight };
}

function oklabLCh(rgb: SpectralRgb01) {
  const ok = linearSrgbToOklab(rgb);
  return { L: ok.L, C: fastHypot2(ok.a, ok.b), hDeg: oklabHueAngleDeg(ok) };
}

function kmBlendInto(linA: SpectralRgb01, linB: SpectralRgb01, fA: number, fB: number, tsA: number, tsB: number) {
  linearRgbToSpectralReflectance38(linA, RA); linearRgbToSpectralReflectance38(linB, RB);
  let lumA = 0, lumB = 0;
  for (let i = 0; i < 38; i += 1) { lumA += RA[i]! * CIE_WY[i]!; lumB += RB[i]! * CIE_WY[i]!; }
  const cA = fA * fA * tsA * tsA * Math.max(EPS, lumA), cB = fB * fB * tsB * tsB * Math.max(EPS, lumB);
  const inv = 1 / Math.max(EPS, cA + cB);
  for (let i = 0; i < 38; i += 1) {
    const rA = RA[i]!, rB = RB[i]!, dA = 1 - rA, dB = 1 - rB;
    const ks = (((dA * dA) / (2 * rA)) * cA + ((dB * dB) / (2 * rB)) * cB) * inv;
    RM[i] = Math.max(EPS, 1 / (1 + ks + Math.sqrt(ks * ks + 2 * ks)));
  }
  return spectralReflectance38ToLinearRgb(RM);
}

export function mixSpectral38BandKubelkaMunk(input: Spectral38KmMixInput): Spectral38KmMixOutput {
  const fA = Math.max(0, Number.isFinite(input.factorA) ? input.factorA : 0);
  const fB = Math.max(0, Number.isFinite(input.factorB) ? input.factorB : 0);
  const tsA = Math.max(0.1, Number.isFinite(input.tintingStrengthA) ? (input.tintingStrengthA ?? 1) : 1);
  const tsB = Math.max(0.1, Number.isFinite(input.tintingStrengthB) ? (input.tintingStrengthB ?? 1) : 1);
  const linA = { r: spectralSrgbToLinear01(input.colorASrgb01.r), g: spectralSrgbToLinear01(input.colorASrgb01.g), b: spectralSrgbToLinear01(input.colorASrgb01.b) };
  const linB = { r: spectralSrgbToLinear01(input.colorBSrgb01.r), g: spectralSrgbToLinear01(input.colorBSrgb01.g), b: spectralSrgbToLinear01(input.colorBSrgb01.b) };
  const mixedLinear = kmBlendInto(linA, linB, fA, fB, tsA, tsB);
  const ok = oklabLCh(mixedLinear);
  const t = fB / Math.max(EPS, fA + fB);
  const naiveOk = oklabLCh({
    r: spectralSrgbToLinear01((1 - t) * clamp01(input.colorASrgb01.r) + t * clamp01(input.colorBSrgb01.r)),
    g: spectralSrgbToLinear01((1 - t) * clamp01(input.colorASrgb01.g) + t * clamp01(input.colorBSrgb01.g)),
    b: spectralSrgbToLinear01((1 - t) * clamp01(input.colorASrgb01.b) + t * clamp01(input.colorBSrgb01.b)),
  });
  const dC = Math.max(0, ok.C - naiveOk.C);
  return {
    mixedSrgb01: { r: +spectralLinearToSrgb01(mixedLinear.r).toFixed(4), g: +spectralLinearToSrgb01(mixedLinear.g).toFixed(4), b: +spectralLinearToSrgb01(mixedLinear.b).toFixed(4) },
    mixedLinearRgb01: { r: +mixedLinear.r.toFixed(4), g: +mixedLinear.g.toFixed(4), b: +mixedLinear.b.toFixed(4) },
    oklabLCh: { L: +ok.L.toFixed(4), C: +ok.C.toFixed(4), hDeg: +ok.hDeg.toFixed(2) },
    spectralReflectance38: Array.from(RM, (v) => +v.toFixed(4)),
    chromaPreservationDeltaC: +dC.toFixed(4),
    chromaPreservationGain01: +(ok.C > EPS ? clamp01(dC / ok.C) : 0).toFixed(4),
  };
}

const LIN_A_SCRATCH = { r: 0, g: 0, b: 0 };
const LIN_B_SCRATCH = { r: 0, g: 0, b: 0 };

/** Zero-allocation 38-band Kubelka-Munk sRGB8 blend matching `mixSpectral38BandSrgb8` bit-for-bit. */
export function mixSpectral38BandSrgb8Into(
  aR: number,
  aG: number,
  aB: number,
  bR: number,
  bG: number,
  bB: number,
  t: number,
  out: Float64Array,
  tsA = 1,
  tsB = 1,
): Float64Array {
  const mt = clamp01(t);
  if (mt <= 0) {
    out[0] = aR; out[1] = aG; out[2] = aB;
    return out;
  }
  if (mt >= 1) {
    out[0] = bR; out[1] = bG; out[2] = bB;
    return out;
  }
  LIN_A_SCRATCH.r = srgb8ToLinear01(aR);
  LIN_A_SCRATCH.g = srgb8ToLinear01(aG);
  LIN_A_SCRATCH.b = srgb8ToLinear01(aB);
  LIN_B_SCRATCH.r = srgb8ToLinear01(bR);
  LIN_B_SCRATCH.g = srgb8ToLinear01(bG);
  LIN_B_SCRATCH.b = srgb8ToLinear01(bB);
  linearRgbToSpectralReflectance38(LIN_A_SCRATCH, RA);
  linearRgbToSpectralReflectance38(LIN_B_SCRATCH, RB);
  let lumA = 0, lumB = 0;
  for (let i = 0; i < 38; i += 1) { lumA += RA[i]! * CIE_WY[i]!; lumB += RB[i]! * CIE_WY[i]!; }
  const fA = 1 - mt, fB = mt;
  const cA = fA * fA * tsA * tsA * Math.max(EPS, lumA), cB = fB * fB * tsB * tsB * Math.max(EPS, lumB);
  const inv = 1 / Math.max(EPS, cA + cB);
  let X = 0, Y = 0, Z = 0;
  for (let i = 0; i < 38; i += 1) {
    const rA = RA[i]!, rB = RB[i]!, dA = 1 - rA, dB = 1 - rB;
    const ks = (((dA * dA) / (2 * rA)) * cA + ((dB * dB) / (2 * rB)) * cB) * inv;
    const r = Math.fround(Math.max(EPS, 1 / (1 + ks + Math.sqrt(ks * ks + 2 * ks))));
    RM[i] = r;
    X += r * CIE_WX[i]!; Y += r * CIE_WY[i]!; Z += r * CIE_WZ[i]!;
  }
  out[0] = spectralLinearToSrgb01(clamp01(3.2409699419045213 * X - 1.5373831775700935 * Y - 0.4986107602930033 * Z)) * 255;
  out[1] = spectralLinearToSrgb01(clamp01(-0.9692436362808798 * X + 1.8759675015077206 * Y + 0.04155505740717561 * Z)) * 255;
  out[2] = spectralLinearToSrgb01(clamp01(0.05563007969699361 * X - 0.20397695888897657 * Y + 1.0569715142428786 * Z)) * 255;
  return out;
}

export function mixSpectral38BandSrgb8(
  a: { readonly r: number; readonly g: number; readonly b: number },
  b: { readonly r: number; readonly g: number; readonly b: number },
  t: number, tsA = 1, tsB = 1,
): { r: number; g: number; b: number } {
  const mt = clamp01(t);
  if (mt <= 0) return { r: a.r, g: a.g, b: a.b };
  if (mt >= 1) return { r: b.r, g: b.g, b: b.b };
  const out = kmBlendInto(
    { r: srgb8ToLinear01(a.r), g: srgb8ToLinear01(a.g), b: srgb8ToLinear01(a.b) },
    { r: srgb8ToLinear01(b.r), g: srgb8ToLinear01(b.g), b: srgb8ToLinear01(b.b) },
    1 - mt, mt, tsA, tsB,
  );
  return { r: spectralLinearToSrgb01(out.r) * 255, g: spectralLinearToSrgb01(out.g) * 255, b: spectralLinearToSrgb01(out.b) * 255 };
}
