/**
 * 체형 둘레 변위장 — 슬라이더 하나가 한 부위의 정점을 어디로 미는지(`D(p)`)와 그 야코비안(`∂D/∂p`, 법선 보정용)을
 * 바인드 공간에서 계산한다. 부위 · 몸 좌표계는 `studio-vrm-body-shape-core` 의 레이아웃을 받는다.
 *
 * 모든 장은 몸 근처에서만 작동한다. 몸통 장은 부위 중심에서 잰 수평 거리, 팔다리 장은 구간 축에서 잰 반지름과
 * 구간 밖으로 벗어난 축 거리로 부드럽게 0 까지 줄어든다(기준은 관절에서 추정한 몸통 반경). 그래서 몸통 · 허벅지
 * 부위에 묶인 꼬리 · 날개 · 망토 · 등에 멘 장비가 지렛대 길이만큼 늘어나지 않는다. 감쇠의 기울기도 야코비안에 넣는다.
 */

import type {
  StudioVrmBodyShapeKey,
  StudioVrmBodyShapeLayout,
  StudioVrmBodyShapeRegion,
} from "./studio-vrm-body-shape-core";

type Vec3 = readonly [number, number, number];
type ChainBone = keyof StudioVrmBodyShapeLayout["chain"];
type SegmentRegion = keyof StudioVrmBodyShapeLayout["segments"];
type LimbRegion = Exclude<SegmentRegion, "neck">;
type Segment = NonNullable<StudioVrmBodyShapeLayout["segments"][SegmentRegion]>;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];

const smoothstep01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const smoothstep01Slope = (x: number) => (x <= 0 || x >= 1 ? 0 : 6 * x * (1 - x));

/** 몸통 장이 줄어들기 시작하는 · 0 이 되는 수평 거리(몸통 반경 배수). 몸통 옆면 · 볼륨 · 옷 주름은 시작 안쪽이다. */
const TORSO_FADE = [1.25, 2.5] as const;
/** 팔다리 장이 줄어들기 시작하는 · 0 이 되는 축 반지름(몸통 반경 배수). 허벅지 반지름의 약 두 배에서 시작한다. */
const LIMB_FADE = [0.9, 1.8] as const;
/** 팔다리 장이 구간 끝(관절) 밖으로 이만큼(몸통 반경 배수) 벗어나면 줄어들기 시작해 두 배에서 0 이 된다. */
const LIMB_AXIAL_MARGIN = 1;
/**
 * 힙 볼륨이 줄어들기 시작하는 · 0 이 되는 뒤쪽 깊이(고관절 반폭 배수). 번들 사람형 모델의 엉덩이는 고관절 중심에서
 * 반폭의 1.2~1.8배 뒤까지라 시작 안쪽이고, 엉덩이 뒤로 뻗은 꼬리 · 망토는 지렛대 길이만큼 밀리지 않는다.
 */
const HIP_DEPTH_FADE = [2, 4] as const;

/** `d ≤ d0` 에서 1, `d ≥ d1` 에서 0 인 부드러운 감쇠와 그 기울기 ∂keep/∂d. */
function fadeOut(d: number, d0: number, d1: number): readonly [number, number] {
  const x = (d - d0) / (d1 - d0);
  return [1 - smoothstep01(x), -smoothstep01Slope(x) / (d1 - d0)];
}

/** 감쇠: 값과 위치 기울기(없으면 null — 감쇠 밖이거나 평평한 곳). */
type Fade = { readonly keep: number; readonly gradient: Vec3 | null };

/** 부위 중심에서 잰 수평 거리(몸 위쪽 축에 수직)로 몸통 장을 줄인다. */
function torsoFade(layout: StudioVrmBodyShapeLayout, center: Vec3, p: Vec3): Fade {
  const offset = sub(p, center);
  const horizontal = sub(offset, scale(layout.up, dot(offset, layout.up)));
  const rho = Math.hypot(horizontal[0], horizontal[1], horizontal[2]);
  const [keep, slope] = fadeOut(rho, TORSO_FADE[0] * layout.bodyRadius, TORSO_FADE[1] * layout.bodyRadius);
  return { keep, gradient: slope !== 0 && rho > 1e-9 ? scale(horizontal, slope / rho) : null };
}

/** 두 감쇠의 곱 — 값은 곱, 기울기는 곱의 미분. */
function combineFades(a: Fade, b: Fade): Fade {
  if (!a.gradient && !b.gradient) return { keep: a.keep * b.keep, gradient: null };
  const gradient: Vec3 = [0, 0, 0].map((_zero, index) =>
    (a.gradient ? b.keep * a.gradient[index]! : 0) + (b.gradient ? a.keep * b.gradient[index]! : 0)) as unknown as Vec3;
  return { keep: a.keep * b.keep, gradient };
}

/** 팔다리 구간의 감쇠: 축 반지름이 커지거나 구간 양 끝 밖으로 벗어나면 줄어든다. 목은 목 둘레 기준을 따로 쓴다. */
function limbFade(layout: StudioVrmBodyShapeLayout, region: LimbRegion | "neck", seg: Segment, radial: Vec3, r: number, t: number): Fade {
  const radialFade = (r0: number, r1: number): Fade => {
    const [keep, slope] = fadeOut(r, r0, r1);
    return { keep, gradient: slope !== 0 && r > 1e-9 ? scale(radial, slope / r) : null };
  };
  // 목 굵기는 목 둘레 근처에서만 — 어깨 윗면(생성 리그는 가상 목에 속한다)까지 부풀리지 않는다.
  if (region === "neck") return radialFade(1.4 * layout.neckRadius, 2.2 * layout.neckRadius);
  const radius = radialFade(LIMB_FADE[0] * layout.bodyRadius, LIMB_FADE[1] * layout.bodyRadius);
  const margin = LIMB_AXIAL_MARGIN * layout.bodyRadius;
  const outside = t < 0 ? -t : t > seg.length ? t - seg.length : 0;
  const [keep, slope] = fadeOut(outside, margin, 2 * margin);
  const axial: Fade = { keep, gradient: slope !== 0 ? scale(seg.d, t < 0 ? -slope : slope) : null };
  return combineFades(radius, axial);
}

/** 계산해 둔 장(`out` 의 변위 · 야코비안)에 감쇠를 곱한다: `D' = k·D`, `J' = k·J + D ⊗ ∇k`. */
function applyFade(out: Float64Array, fade: Fade): boolean {
  if (fade.keep <= 0) return false;
  if (fade.keep >= 1 && !fade.gradient) return true;
  const move: Vec3 = [out[0]!, out[1]!, out[2]!];
  for (let index = 0; index < 12; index += 1) out[index] *= fade.keep;
  if (fade.gradient) addOuter(out, move, fade.gradient, 1);
  return true;
}

/** `x` 가 `cap` 근처에서 부드럽게 `cap` 에 붙는다(폭 `w`, C¹). 기울기도 돌려준다. */
function softCap(x: number, cap: number, w: number): readonly [number, number] {
  if (x <= cap - w) return [x, 1];
  if (x >= cap + w) return [cap, 0];
  const over = x - (cap - w);
  return [x - (over * over) / (4 * w), 1 - over / (2 * w)];
}

/** `out[3..11]` (행 우선 야코비안)에 `s · a bᵀ` 를 더한다. */
function addOuter(out: Float64Array, a: Vec3, b: Vec3, s: number): void {
  for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) out[3 + i * 3 + j] += s * a[i]! * b[j]!;
}

/** `out[0..2]` (변위)에 `s · v` 를 더한다. */
function addMove(out: Float64Array, v: Vec3, s: number): void {
  out[0] += v[0] * s;
  out[1] += v[1] * s;
  out[2] += v[2] * s;
}

/**
 * 한 부위에서 슬라이더 하나의 변위와 야코비안(`out[0..2]` 변위, `out[3..11]` 행 우선 ∂Dᵢ/∂pⱼ).
 * 영향이 없으면 false.
 */
export function evaluateStudioVrmBodyShapeField(
  layout: StudioVrmBodyShapeLayout,
  key: StudioVrmBodyShapeKey,
  region: StudioVrmBodyShapeRegion,
  p: Vec3,
  out: Float64Array,
): boolean {
  out.fill(0);
  const { left: l, forward: f, up: u } = layout;
  switch (key) {
    case "neckThickness":
    case "thighThickness":
    case "calfThickness":
    case "upperArmThickness":
    case "forearmThickness": {
      const seg = layout.segments[region as LimbRegion | "neck"];
      if (!seg) return false;
      const offset = sub(p, seg.a);
      const t = dot(offset, seg.d);
      const radial = sub(offset, scale(seg.d, t));
      const r = Math.hypot(radial[0], radial[1], radial[2]);
      addMove(out, radial, 1);
      for (let i = 0; i < 3; i += 1) out[3 + i * 4] += 1;
      addOuter(out, seg.d, seg.d, -1);
      return applyFade(out, limbFade(layout, region as LimbRegion | "neck", seg, radial, r, t));
    }
    case "chestWidth":
    case "hipWidth":
    case "waistWidth": {
      const center = layout.chain[region as ChainBone];
      if (!center) return false;
      const offset = sub(p, center);
      addMove(out, l, dot(offset, l));
      addOuter(out, l, l, 1);
      if (key === "waistWidth") {
        addMove(out, f, 0.5 * dot(offset, f));
        addOuter(out, f, f, 0.5);
      }
      return applyFade(out, torsoFade(layout, center, p));
    }
    case "chestDepth": {
      const center = layout.chain[region as ChainBone];
      const depth = center ? dot(sub(p, center), f) : 0;
      if (!center || depth <= 0) return false;
      addMove(out, f, depth);
      addOuter(out, f, f, 1);
      return applyFade(out, torsoFade(layout, center, p));
    }
    case "hipDepth": {
      const depth = dot(sub(p, layout.origin), f);
      if (depth >= 0) return false;
      let keep = 1;
      let gradient: Vec3 | null = null;
      if (region !== "hips") {
        // 허벅지는 고관절에서 허벅지 중간까지 줄어들며 따라간다.
        const seg = layout.segments[region as LimbRegion];
        if (!seg) return false;
        const half = 0.5 * seg.length;
        const t = dot(sub(p, seg.a), seg.d);
        keep = Math.min(1, Math.max(0, 1 - t / half));
        if (t > 0 && t < half) gradient = scale(seg.d, -1 / half);
      }
      if (keep <= 0) return false;
      addMove(out, f, keep * depth);
      addOuter(out, f, f, keep);
      if (gradient) addOuter(out, f, gradient, depth);
      // 뒤쪽 깊이(−depth)로도 줄인다: 몸통 반경 기준 수평 감쇠는 큰 리그에서 엉덩이보다 한참 뒤에서야 시작한다.
      const [deep, deepSlope] = fadeOut(-depth, HIP_DEPTH_FADE[0] * layout.hipHalfSpan, HIP_DEPTH_FADE[1] * layout.hipHalfSpan);
      const behind: Fade = { keep: deep, gradient: deepSlope !== 0 ? scale(f, -deepSlope) : null };
      return applyFade(out, combineFades(behind, torsoFade(layout, layout.origin, p)));
    }
    case "waistHeight": {
      const center = layout.chain[region as ChainBone] ?? layout.origin;
      addMove(out, u, layout.torsoLength);
      return applyFade(out, torsoFade(layout, center, p));
    }
    case "shoulderSlope": {
      const neck = layout.chain.neck ?? layout.origin;
      const side = dot(sub(p, neck), l);
      const beyond = Math.abs(side) - layout.neckRadius;
      if (beyond <= 0) return false;
      const shoulder = side >= 0 ? layout.shoulders.left : layout.shoulders.right;
      const band = 0.35 * shoulder.reach;
      const top = 0.5 + (dot(sub(p, layout.origin), u) - shoulder.height) / (2 * band);
      if (top <= 0) return false;
      const topness = Math.min(1, top);
      // 어깨 관절 너머로는 더 내리지 않는다(위팔은 이 장을 받지 않는다).
      const cap = 1.1 * Math.max(1e-4, shoulder.reach - layout.neckRadius);
      const [reach, reachSlope] = softCap(beyond, cap, 0.25 * cap);
      addMove(out, u, -reach * topness);
      if (reachSlope !== 0) addOuter(out, u, l, -topness * reachSlope * Math.sign(side));
      if (top < 1) addOuter(out, u, u, -reach / (2 * band));
      return applyFade(out, torsoFade(layout, neck, p));
    }
    default:
      return false;
  }
}
