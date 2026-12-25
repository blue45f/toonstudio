/**
 * 체형 둘레(바디 셰이프) 코어 — 웹툰 체형 슬라이더 가운데 관절 리그가 다루지 않는 12개(굵기 · 볼륨 · 어깨 기울기 ·
 * 허리선 높이)를 스킨 메시의 **모프 델타**로 계산하는 순수 모듈. three.js 를 모르고 타입 배열만 주고받는다.
 *
 * - 비율 코어는 관절을 옮기고 본을 늘리지 않는다. 둘레는 관절 이동으로 표현할 수 없고(비균등 스케일은 회전한
 *   자식에 전단을 넘긴다), 그래서 정점을 직접 옮긴다. 원본 위치 버퍼는 건드리지 않고 슬라이더마다 **상대 모프
 *   타깃** 하나를 만든다. 타깃에는 이득 1 의 기하(반지름 벡터 등)를 담고 영향도를 `값 × 이득`으로 주므로 결과가
 *   슬라이더에 정확히 선형이고, 영향도 0 이면 원본 정점이 그대로 돌아온다.
 * - 계산은 메시의 **바인드 공간**(`bindMatrix · v`)에서 한다. 관절 위치는 그 스켈레톤의 역바인드 행렬에서 오고,
 *   몸의 좌우 · 위 · 앞 축은 관절 위치로 세운다. 본의 로컬 축은 쓰지 않는다 — VRM 1.0 표본 여럿이 큰 rest 회전을
 *   가진다. 앞쪽은 `left × up` 이고(VRM 1.0 은 +Z, VRM 0.x 는 바인드 공간에서 −Z), 눈 · 발가락 · 턱이 있으면 그쪽이
 *   앞인지 확인한다.
 * - 정점은 스킨 가중치로 부위(사람형 본)에 속한다. 사람형이 아닌 본(치마 · 가슴 보조 본)은 가장 가까운 사람형 조상을
 *   따른다(호출자가 `jointRegions` 로 넘긴다). 몸통 사슬에서 빠진 선택 본(생성 VRM 의 chest · upperChest · neck)은
 *   기준 골격 비율로 가상 관절을 세우고, 바로 아래 본의 가중치를 높이에 따라 나눠 준다.
 * - 선형장 `D(p) = A(p − c)` 의 1차 법선 변화는 `−(Aᵀn − (n·Aᵀn)n)` 이다. 한쪽만 미는 장(`max(0, ·)`)과 가중치
 *   섞기는 본마다 따로 미분한다.
 * - 변위장 자체(몸 근처로 묶는 감쇠 포함)는 `studio-vrm-body-shape-fields` 에 있다.
 */

import type { StudioHumanoidBoneName } from "./humanoid-bones";

import { tryWasmVrmBodyShapeMorphs } from "../wasm64/scene3d-accelerator/scene3d-wasm64-vrm-body-shape-ops";

import { evaluateStudioVrmBodyShapeField } from "./studio-vrm-body-shape-fields";

export const STUDIO_VRM_BODY_SHAPE_KEYS = Object.freeze([
  "neckThickness",
  "shoulderSlope",
  "chestWidth",
  "chestDepth",
  "waistWidth",
  "waistHeight",
  "hipWidth",
  "hipDepth",
  "thighThickness",
  "calfThickness",
  "upperArmThickness",
  "forearmThickness",
] as const);

export type StudioVrmBodyShapeKey = (typeof STUDIO_VRM_BODY_SHAPE_KEYS)[number];

/** 슬라이더 값 [-1, 1]. 중립(0)인 키는 담지 않고, 모두 중립이면 객체 자체를 두지 않는다. */
export type StudioVrmBodyShape = Readonly<Partial<Record<StudioVrmBodyShapeKey, number>>>;

/** 팔다리 반지름 — ±1 에서 반지름 ×0.78..×1.22. 타깃은 반지름 벡터 자체다. */
const LIMB_RADIUS_GAIN = 0.22;
/** 목 반지름 — ±1 에서 ×0.8..×1.2. */
const NECK_RADIUS_GAIN = 0.2;
/** 가슴 · 허리 · 골반 폭과 가슴 · 힙 볼륨 — ±1 에서 ±18%. */
const TORSO_GAIN = 0.18;
/** 허리선 높이 — 골반→목 길이 대비. 기준 골격(1.6 m, 골반→목 0.37 m)에서 ±3 cm. */
const WAIST_HEIGHT_GAIN = 0.08;
/** 어깨 기울기 — 목 둘레 밖 가로 거리 대비 내림. 기준 골격 어깨 관절 위 표면에서 약 ±2 cm. */
const SHOULDER_SLOPE_GAIN = 0.2;

export const STUDIO_VRM_BODY_SHAPE_GAINS: Readonly<Record<StudioVrmBodyShapeKey, number>> = Object.freeze({
  neckThickness: NECK_RADIUS_GAIN,
  shoulderSlope: SHOULDER_SLOPE_GAIN,
  chestWidth: TORSO_GAIN,
  chestDepth: TORSO_GAIN,
  waistWidth: TORSO_GAIN,
  waistHeight: WAIST_HEIGHT_GAIN,
  hipWidth: TORSO_GAIN,
  hipDepth: TORSO_GAIN,
  thighThickness: LIMB_RADIUS_GAIN,
  calfThickness: LIMB_RADIUS_GAIN,
  upperArmThickness: LIMB_RADIUS_GAIN,
  forearmThickness: LIMB_RADIUS_GAIN,
});

/** 모프 타깃 이름(`mesh.morphTargetDictionary` 키이자 BufferAttribute 이름). */
export const STUDIO_VRM_BODY_SHAPE_MORPH_PREFIX = "toonstudio:body-shape:";

export function studioVrmBodyShapeMorphName(key: StudioVrmBodyShapeKey): string {
  return `${STUDIO_VRM_BODY_SHAPE_MORPH_PREFIX}${key}`;
}

function toNumeric(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return Number.NaN;
}

/** 저장 해상도 — 슬라이더 표시(정수 %)보다 촘촘하고, 패드 화살표 누적 오차(1e-17 대)는 0 으로 떨어진다. */
const BODY_SHAPE_RESOLUTION = 1e-4;

/**
 * [-1, 1] 로 자르고 1e-4 단위로 반올림한 뒤 숫자가 아닌 값 · 0 은 버린다. 모두 중립이면 `undefined`(직렬화에서
 * 키가 사라진다). 반올림은 2D 패드를 제자리로 되돌렸을 때 남는 부동소수 잔차가 중립이 아닌 체형으로 저장되지
 * 않게 한다.
 */
export function sanitizeStudioVrmBodyShape(raw: unknown): StudioVrmBodyShape | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const next: Partial<Record<StudioVrmBodyShapeKey, number>> = {};
  let count = 0;
  for (const key of STUDIO_VRM_BODY_SHAPE_KEYS) {
    const value = toNumeric(source[key]);
    if (!Number.isFinite(value)) continue;
    const clamped = Math.min(1, Math.max(-1, value));
    const rounded = Number((Math.round(clamped / BODY_SHAPE_RESOLUTION) * BODY_SHAPE_RESOLUTION).toFixed(4));
    if (rounded === 0) continue;
    next[key] = rounded;
    count += 1;
  }
  return count > 0 ? Object.freeze(next) : undefined;
}

/**
 * 직렬화된 `proportions.bodyShape` 가 공유 장면에서 그대로 재현되는 값인지 — 없음 · null 이거나, 알려진 키만
 * 유한한 숫자로 담은 레코드. 모르는(미래) 키는 거부한다.
 */
export function isStudioVrmBodyShapeEnvelope(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== "object" || Array.isArray(value)) return false;
  const known: readonly string[] = STUDIO_VRM_BODY_SHAPE_KEYS;
  return Object.entries(value).every(([key, entry]) =>
    known.includes(key) && typeof entry === "number" && Number.isFinite(entry));
}

/** 모프 영향도 = 슬라이더 값 × 이득. */
export function studioVrmBodyShapeInfluence(
  bodyShape: StudioVrmBodyShape | undefined,
  key: StudioVrmBodyShapeKey,
): number {
  const value = bodyShape?.[key] ?? 0;
  return value === 0 ? 0 : value * STUDIO_VRM_BODY_SHAPE_GAINS[key];
}

/* -------------------------------------------------------------------------- */
/* 부위와 몸 좌표계                                                             */
/* -------------------------------------------------------------------------- */

type ChainBone = "hips" | "spine" | "chest" | "upperChest" | "neck";
type LimbRegion =
  | "leftUpperArm" | "rightUpperArm" | "leftLowerArm" | "rightLowerArm"
  | "leftUpperLeg" | "rightUpperLeg" | "leftLowerLeg" | "rightLowerLeg";
export type StudioVrmBodyShapeRegion = ChainBone | LimbRegion | "leftShoulder" | "rightShoulder";
export type StudioVrmBodyShapeRegionWeights = readonly (readonly [StudioVrmBodyShapeRegion, number])[];

const KEY_REGIONS: Readonly<Record<StudioVrmBodyShapeKey, readonly StudioVrmBodyShapeRegion[]>> = {
  neckThickness: ["neck"],
  // 목 둘레 안쪽은 움직이지 않으므로 목 · 윗가슴도 함께 넣는다. 어깨 본이 없는 리그는 어깨 윗면이 거기 속한다.
  shoulderSlope: ["leftShoulder", "rightShoulder", "upperChest", "neck"],
  chestWidth: ["chest", "upperChest"],
  chestDepth: ["chest", "upperChest"],
  waistWidth: ["spine"],
  waistHeight: ["spine"],
  hipWidth: ["hips"],
  hipDepth: ["hips", "leftUpperLeg", "rightUpperLeg"],
  thighThickness: ["leftUpperLeg", "rightUpperLeg"],
  calfThickness: ["leftLowerLeg", "rightLowerLeg"],
  upperArmThickness: ["leftUpperArm", "rightUpperArm"],
  forearmThickness: ["leftLowerArm", "rightLowerArm"],
};

const REGIONS: readonly StudioVrmBodyShapeRegion[] = [
  "hips", "spine", "chest", "upperChest", "neck", "leftShoulder", "rightShoulder",
  "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm",
  "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg",
];
const REGION_INDEX = new Map<string, number>(REGIONS.map((region, index) => [region, index]));

/** 이 사람형 본(또는 그 아래 보조 본)에 붙은 정점이 체형 둘레의 영향을 받을 수 있는지. */
export function isStudioVrmBodyShapeRegionBone(name: StudioHumanoidBoneName | null | undefined): boolean {
  return typeof name === "string" && REGION_INDEX.has(name);
}

/** 기준 골격(`STUDIO_VRM_REFERENCE_BONE_SNAPSHOT`, 1.6 m) 몸통 사슬 높이. 빠진 관절을 세울 때만 쓴다. */
const REFERENCE_CHAIN_HEIGHT = { hips: 0.95, spine: 1.06, chest: 1.16, upperChest: 1.26, neck: 1.32, head: 1.4 };
const CHAIN: readonly (ChainBone | "head")[] = ["hips", "spine", "chest", "upperChest", "neck", "head"];

type Vec3 = readonly [number, number, number];
export type StudioVrmBodyShapeJoints = Readonly<Partial<Record<StudioHumanoidBoneName, Vec3>>>;

type Segment = { readonly a: Vec3; readonly d: Vec3; readonly length: number };
type Knot = { readonly region: ChainBone; readonly height: number };
type ShoulderSide = { readonly height: number; readonly reach: number };

/** 한 바인드 공간에서 세운 몸 좌표계와 부위 기하. 같은 입력이면 같은 값이다. */
export type StudioVrmBodyShapeLayout = {
  readonly origin: Vec3;
  readonly left: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  /** 골반→목(빠졌으면 가상 목) 높이. 허리선 높이의 길이 단위다. */
  readonly torsoLength: number;
  /** 목 둘레 반경 추정(어깨 관절 가로 거리의 35%). 어깨 기울기와 목 굵기 감쇠의 기준이다. */
  readonly neckRadius: number;
  /** 좌우 고관절 사이 거리의 절반(다리가 없으면 몸통 길이의 24%). */
  readonly hipHalfSpan: number;
  /**
   * 몸통 반경 추정 — 어깨 관절 가로 거리와 고관절 반폭의 두 배 가운데 큰 값(기준 골격 약 0.18 m). 장이 줄어들기
   * 시작하는 거리의 기준이다.
   */
  readonly bodyRadius: number;
  readonly chain: Readonly<Partial<Record<ChainBone, Vec3>>>;
  /** 실제 사슬 본이 아래에서부터 떠맡는 가상 본(자기 자신 포함, 높이 오름차순). */
  readonly knots: Readonly<Partial<Record<ChainBone, readonly Knot[]>>>;
  readonly segments: Readonly<Partial<Record<LimbRegion | "neck", Segment>>>;
  readonly shoulders: { readonly left: ShoulderSide; readonly right: ShoulderSide };
};

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function normalize(a: Vec3): Vec3 | null {
  const length = Math.hypot(a[0], a[1], a[2]);
  return length > 1e-9 && Number.isFinite(length) ? scale(a, 1 / length) : null;
}

function finiteVec(value: Vec3 | undefined): Vec3 | null {
  return value && value.length === 3 && value.every(Number.isFinite) ? value : null;
}

function midpoint(joints: StudioVrmBodyShapeJoints, a: StudioHumanoidBoneName, b: StudioHumanoidBoneName): Vec3 | null {
  const left = finiteVec(joints[a]);
  const right = finiteVec(joints[b]);
  return left && right ? lerp(left, right, 0.5) : null;
}

/** 앞쪽 부호 확인용 벡터: 눈 → 발가락 → 턱 순서로, 머리 · 발 관절에서 앞쪽에 있는 랜드마크를 본다. */
function facingProbes(joints: StudioVrmBodyShapeJoints): Vec3[] {
  const probes: Vec3[] = [];
  const head = finiteVec(joints.head);
  const eyes = midpoint(joints, "leftEye", "rightEye");
  if (head && eyes) probes.push(sub(eyes, head));
  const toes = midpoint(joints, "leftToes", "rightToes");
  const feet = midpoint(joints, "leftFoot", "rightFoot");
  if (toes && feet) probes.push(sub(toes, feet));
  const jaw = finiteVec(joints.jaw);
  if (head && jaw) probes.push(sub(jaw, head));
  return probes;
}

function segment(from: Vec3 | null | undefined, to: Vec3 | null | undefined): Segment | undefined {
  if (!from || !to) return undefined;
  const offset = sub(to, from);
  const length = Math.hypot(offset[0], offset[1], offset[2]);
  const d = normalize(offset);
  return d && length > 1e-6 ? { a: from, d, length } : undefined;
}

function resolveChain(
  joints: StudioVrmBodyShapeJoints,
  origin: Vec3,
  up: Vec3,
): { chain: Partial<Record<ChainBone | "head", Vec3>>; present: Set<string> } {
  const chain: Partial<Record<ChainBone | "head", Vec3>> = {};
  const present = new Set<string>();
  for (const name of CHAIN) {
    const point = finiteVec(joints[name]);
    if (point) {
      chain[name] = point;
      present.add(name);
    }
  }
  const height = (point: Vec3) => dot(sub(point, origin), up);
  const below = (index: number) => CHAIN.slice(0, index).reverse().find((name) => chain[name]);
  if (!chain.neck && chain.head) {
    // 목 관절은 어깨선 높이에 둔다(기준 골격도 어깨선 0.01 m 위다). 목 길이 슬라이더가 머리만 올려도 어깨는 그대로다.
    const lo = below(CHAIN.indexOf("neck"));
    const arms = midpoint(joints, "leftUpperArm", "rightUpperArm");
    if (lo) {
      const span = height(chain.head) - height(chain[lo]!);
      const reference = (REFERENCE_CHAIN_HEIGHT.neck - REFERENCE_CHAIN_HEIGHT[lo])
        / (REFERENCE_CHAIN_HEIGHT.head - REFERENCE_CHAIN_HEIGHT[lo]);
      const t = arms && span > 1e-6 ? (height(arms) - height(chain[lo]!)) / span : reference;
      chain.neck = lerp(chain[lo]!, chain.head, Math.min(0.95, Math.max(0.05, t)));
    }
  }
  for (const name of ["spine", "chest", "upperChest"] as const) {
    if (chain[name]) continue;
    const index = CHAIN.indexOf(name);
    const lo = below(index);
    const hi = CHAIN.slice(index + 1).find((candidate) => chain[candidate]);
    if (!lo || !hi) continue;
    const t = (REFERENCE_CHAIN_HEIGHT[name] - REFERENCE_CHAIN_HEIGHT[lo]) / (REFERENCE_CHAIN_HEIGHT[hi] - REFERENCE_CHAIN_HEIGHT[lo]);
    chain[name] = lerp(chain[lo]!, chain[hi]!, t);
  }
  return { chain, present };
}

/**
 * 관절 위치(바인드 공간)에서 몸 좌표계와 부위 기하를 세운다. 골반과 좌우 한 쌍(다리 → 팔 → 어깨), 위쪽 관절이
 * 없으면 `null` 이다.
 */
export function resolveStudioVrmBodyShapeLayout(joints: StudioVrmBodyShapeJoints): StudioVrmBodyShapeLayout | null {
  const origin = finiteVec(joints.hips);
  if (!origin) return null;
  const pair = ([["leftUpperLeg", "rightUpperLeg"], ["leftUpperArm", "rightUpperArm"], ["leftShoulder", "rightShoulder"]] as const)
    .map(([a, b]) => {
      const l = finiteVec(joints[a]);
      const r = finiteVec(joints[b]);
      return l && r ? normalize(sub(l, r)) : null;
    })
    .find((axis): axis is Vec3 => axis !== null);
  const top = finiteVec(joints.neck) ?? finiteVec(joints.head) ?? finiteVec(joints.upperChest)
    ?? finiteVec(joints.chest) ?? finiteVec(joints.spine);
  if (!pair || !top) return null;
  const rise = sub(top, origin);
  const up = normalize(sub(rise, scale(pair, dot(rise, pair))));
  if (!up) return null;
  let forward = cross(pair, up);
  const probe = facingProbes(joints).find((candidate) => Math.abs(dot(candidate, forward)) > 1e-6);
  if (probe && dot(probe, forward) < 0) forward = scale(forward, -1);

  const { chain, present } = resolveChain(joints, origin, up);
  const height = (point: Vec3) => dot(sub(point, origin), up);
  const knots: Partial<Record<ChainBone, Knot[]>> = {};
  for (let index = 0; index < CHAIN.length - 1; index += 1) {
    const bone = CHAIN[index] as ChainBone;
    if (!present.has(bone) || !chain[bone]) continue;
    const list: Knot[] = [{ region: bone, height: height(chain[bone]!) }];
    for (const next of CHAIN.slice(index + 1)) {
      if (next === "head" || present.has(next) || !chain[next]) break;
      list.push({ region: next, height: height(chain[next]!) });
    }
    const increasing = list.every((knot, at) => at === 0 || knot.height > list[at - 1]!.height + 1e-6);
    knots[bone] = increasing ? list : list.slice(0, 1);
  }

  const at = (name: StudioHumanoidBoneName) => finiteVec(joints[name]);
  const mid = chain.neck ?? origin;
  const shoulderSide = (arm: StudioHumanoidBoneName, clavicle: StudioHumanoidBoneName, fallbackReach: number): ShoulderSide => {
    const joint = at(arm) ?? at(clavicle);
    return joint
      ? { height: height(joint), reach: Math.max(1e-4, Math.abs(dot(sub(joint, mid), pair))) }
      : { height: height(mid), reach: fallbackReach };
  };
  const torsoLength = Math.max(1e-4, chain.neck ? height(chain.neck) : 0.82 * height(top));
  const shoulders = {
    left: shoulderSide("leftUpperArm", "leftShoulder", 0.42 * torsoLength),
    right: shoulderSide("rightUpperArm", "rightShoulder", 0.42 * torsoLength),
  };
  const shoulderReach = 0.5 * (shoulders.left.reach + shoulders.right.reach);
  const legs = [at("leftUpperLeg"), at("rightUpperLeg")] as const;
  const hipHalfSpan = legs[0] && legs[1]
    ? Math.max(1e-4, 0.5 * Math.abs(dot(sub(legs[0], legs[1]), pair)))
    : 0.24 * torsoLength;
  return {
    origin,
    left: pair,
    up,
    forward,
    torsoLength,
    neckRadius: 0.35 * shoulderReach,
    hipHalfSpan,
    bodyRadius: Math.max(shoulderReach, 2 * hipHalfSpan),
    chain,
    knots,
    segments: {
      neck: segment(chain.neck, chain.head),
      leftUpperArm: segment(at("leftUpperArm"), at("leftLowerArm")),
      rightUpperArm: segment(at("rightUpperArm"), at("rightLowerArm")),
      leftLowerArm: segment(at("leftLowerArm"), at("leftHand")),
      rightLowerArm: segment(at("rightLowerArm"), at("rightHand")),
      leftUpperLeg: segment(at("leftUpperLeg"), at("leftLowerLeg")),
      rightUpperLeg: segment(at("rightUpperLeg"), at("rightLowerLeg")),
      leftLowerLeg: segment(at("leftLowerLeg"), at("leftFoot")),
      rightLowerLeg: segment(at("rightLowerLeg"), at("rightFoot")),
    },
    shoulders,
  };
}

/** 사슬 본 가중치를 그 본이 떠맡은 가상 본들에 높이로 나눈다(일반 스킨 가중치처럼 이웃 관절 사이 선형). */
function forEachShare(
  layout: StudioVrmBodyShapeLayout,
  bone: StudioHumanoidBoneName,
  height: number,
  visit: (region: StudioVrmBodyShapeRegion, share: number) => void,
  weight = 1,
): void {
  if (!REGION_INDEX.has(bone)) return;
  const knots = layout.knots[bone as ChainBone];
  if (!knots || knots.length < 2 || height <= knots[0]!.height) {
    visit(knots?.[0]?.region ?? (bone as StudioVrmBodyShapeRegion), weight);
    return;
  }
  for (let index = 0; index + 1 < knots.length; index += 1) {
    const low = knots[index]!;
    const high = knots[index + 1]!;
    if (height < high.height) {
      const t = (height - low.height) / (high.height - low.height);
      visit(low.region, weight * (1 - t));
      visit(high.region, weight * t);
      return;
    }
  }
  visit(knots[knots.length - 1]!.region, weight);
}

/** 한 점이 `bone` 에 붙었을 때의 부위 가중치(합 1). 둘레와 무관한 본이면 빈 목록이다. 콜라이더가 쓴다. */
export function resolveStudioVrmBodyShapeRegionWeights(
  layout: StudioVrmBodyShapeLayout,
  bone: StudioHumanoidBoneName | null,
  point: Vec3,
): StudioVrmBodyShapeRegionWeights {
  if (!bone) return [];
  const weights: (readonly [StudioVrmBodyShapeRegion, number])[] = [];
  forEachShare(layout, bone, dot(sub(point, layout.origin), layout.up), (region, share) => {
    if (share > 0) weights.push([region, share]);
  });
  return weights;
}

/** 이 본들(정점 가중치가 실제로 붙은 사람형 본)이 받는 슬라이더. 메시마다 타깃을 만들지 판단한다. */
export function studioVrmBodyShapeKeysForBones(
  layout: StudioVrmBodyShapeLayout,
  bones: Iterable<StudioHumanoidBoneName>,
): ReadonlySet<StudioVrmBodyShapeKey> {
  const regions = new Set<StudioVrmBodyShapeRegion>();
  for (const bone of bones) {
    if (!REGION_INDEX.has(bone)) continue;
    const knots = layout.knots[bone as ChainBone];
    if (knots) for (const knot of knots) regions.add(knot.region);
    else regions.add(bone as StudioVrmBodyShapeRegion);
  }
  return new Set(STUDIO_VRM_BODY_SHAPE_KEYS.filter((key) => KEY_REGIONS[key].some((region) => regions.has(region))));
}

/* -------------------------------------------------------------------------- */
/* 콜라이더 반경 배율                                                           */
/* -------------------------------------------------------------------------- */

function regionRadialFactor(bodyShape: StudioVrmBodyShape, region: StudioVrmBodyShapeRegion): number {
  const factor = (key: StudioVrmBodyShapeKey, gain = 1) => 1 + studioVrmBodyShapeInfluence(bodyShape, key) * gain;
  switch (region) {
    case "neck": return factor("neckThickness");
    case "leftUpperArm": case "rightUpperArm": return factor("upperArmThickness");
    case "leftLowerArm": case "rightLowerArm": return factor("forearmThickness");
    case "leftUpperLeg": case "rightUpperLeg": return factor("thighThickness");
    case "leftLowerLeg": case "rightLowerLeg": return factor("calfThickness");
    // 한쪽만 미는 볼륨은 반대쪽 표면이 그대로라 콜라이더를 1 보다 작게 만들지 않는다.
    case "chest": case "upperChest": return (factor("chestWidth") + Math.max(1, factor("chestDepth"))) / 2;
    case "spine": return (factor("waistWidth") + factor("waistWidth", 0.5)) / 2;
    case "hips": return (factor("hipWidth") + Math.max(1, factor("hipDepth"))) / 2;
    default: return 1;
  }
}

/** 부위 가중치로 섞은 콜라이더 반경 배율. 팔다리 · 목은 `1 + 이득·값`, 몸통은 폭 · 깊이 배율의 평균이다. */
export function resolveStudioVrmBodyShapeColliderFactor(
  bodyShape: StudioVrmBodyShape | undefined,
  regions: StudioVrmBodyShapeRegionWeights,
): number {
  if (!bodyShape || regions.length === 0) return 1;
  let factor = 0;
  let total = 0;
  for (const [region, weight] of regions) {
    factor += weight * regionRadialFactor(bodyShape, region);
    total += weight;
  }
  const blended = factor + Math.max(0, 1 - total);
  return Number.isFinite(blended) && blended > 0 ? blended : 1;
}

/* -------------------------------------------------------------------------- */
/* 메시 모프                                                                    */
/* -------------------------------------------------------------------------- */

type StudioVrmBodyShapeMeshInput = {
  /** 메시 로컬 위치, 정점마다 xyz. */
  readonly positions: ArrayLike<number>;
  /** 메시 로컬 법선. 없으면 법선 델타를 만들지 않는다. */
  readonly normals?: ArrayLike<number> | null;
  /** 정점마다 `influences` 개(스켈레톤 관절 번호). */
  readonly skinIndices: ArrayLike<number>;
  readonly skinWeights: ArrayLike<number>;
  /** 정점당 영향 수. glTF 스킨은 4 다(기본값). 생성기의 살갗 가중치 전이는 더 많이 넘긴다. */
  readonly influences?: number;
  /** 스켈레톤 관절 번호 → 그 본 자신 또는 가장 가까운 사람형 조상. */
  readonly jointRegions: readonly (StudioHumanoidBoneName | null)[];
  /** 이 메시 바인드 공간에서 세운 몸 좌표계. */
  readonly layout: StudioVrmBodyShapeLayout;
  /** 메시 로컬 → 바인드 공간(열 우선 4×4). 생략하면 항등. */
  readonly bindMatrix?: ArrayLike<number> | null;
};

export type StudioVrmBodyShapeMorph = {
  readonly key: StudioVrmBodyShapeKey;
  /** 메시 로컬 위치 델타(영향도 1). */
  readonly positions: Float32Array;
  /** 메시 로컬 1차 법선 델타. 입력에 법선이 없으면 null. */
  readonly normals: Float32Array | null;
};

type BindTransform = {
  readonly forward: readonly number[];
  readonly translation: Vec3;
  readonly inverse: readonly number[];
} | null;

function invert3(m: readonly number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const k = 1 / det;
  return [
    (e * i - f * h) * k, (c * h - b * i) * k, (b * f - c * e) * k,
    (f * g - d * i) * k, (a * i - c * g) * k, (c * d - a * f) * k,
    (d * h - e * g) * k, (b * g - a * h) * k, (a * e - b * d) * k,
  ];
}

/** 열 우선 4×4 의 선형부(행 우선 3×3)와 이동. 항등이면 null(변환 생략). */
function resolveBindTransform(matrix: ArrayLike<number> | null | undefined): BindTransform | "invalid" {
  if (!matrix) return null;
  if (matrix.length < 16 || !Array.from(matrix).every(Number.isFinite)) return "invalid";
  const identity = Array.from({ length: 16 }, (_, index) => (index % 5 === 0 ? 1 : 0));
  if (identity.every((value, index) => matrix[index] === value)) return null;
  const forward = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => matrix[column * 4 + row]!));
  const inverse = invert3(forward);
  return inverse ? { forward, translation: [matrix[12]!, matrix[13]!, matrix[14]!], inverse } : "invalid";
}

const apply3 = (m: readonly number[], x: number, y: number, z: number): Vec3 =>
  [m[0]! * x + m[1]! * y + m[2]! * z, m[3]! * x + m[4]! * y + m[5]! * z, m[6]! * x + m[7]! * y + m[8]! * z];
const applyTransposed3 = (m: readonly number[], x: number, y: number, z: number): Vec3 =>
  [m[0]! * x + m[3]! * y + m[6]! * z, m[1]! * x + m[4]! * y + m[7]! * z, m[2]! * x + m[5]! * y + m[8]! * z];

/**
 * 요청한 슬라이더마다 이 메시의 상대 모프 델타(영향도 1, 메시 로컬)를 계산한다. 영향이 전혀 없는 슬라이더는 결과에서
 * 빠진다. 위치 델타는 바인드 공간에서 계산해 `bindMatrix` 선형부의 역으로, 법선 델타는 대응하는 법선 행렬로 되돌린다.
 */
export function computeStudioVrmBodyShapeMorphs(
  input: StudioVrmBodyShapeMeshInput,
  keys: readonly StudioVrmBodyShapeKey[] = STUDIO_VRM_BODY_SHAPE_KEYS,
): readonly StudioVrmBodyShapeMorph[] {
  const { layout, positions, skinIndices, skinWeights, jointRegions } = input;
  const stride = Math.max(1, Math.floor(input.influences ?? 4));
  const vertexCount = Math.floor(positions.length / 3);
  const normals = input.normals && input.normals.length >= vertexCount * 3 ? input.normals : null;
  const wanted = STUDIO_VRM_BODY_SHAPE_KEYS.filter((key) => keys.includes(key));
  const transform = resolveBindTransform(input.bindMatrix);
  if (transform === "invalid" || wanted.length === 0 || vertexCount === 0
    || skinIndices.length < vertexCount * stride || skinWeights.length < vertexCount * stride) return [];

  const accelerated = tryWasmVrmBodyShapeMorphs(
    positions,
    normals,
    vertexCount,
    skinIndices,
    skinWeights,
    stride,
    jointRegions,
    layout,
    transform,
    wanted,
  );
  if (accelerated) return accelerated;

  const keyMasks = wanted.map((key) => new Set(KEY_REGIONS[key].map((region) => REGION_INDEX.get(region)!)));
  const outputs = wanted.map(() => ({
    positions: new Float32Array(vertexCount * 3),
    normals: normals ? new Float32Array(vertexCount * 3) : null,
    touched: false,
  }));
  const regionWeight = new Float64Array(REGIONS.length);
  const regionTouched = new Uint8Array(REGIONS.length);
  const touchedRegions: number[] = [];
  const sample = new Float64Array(12);
  const jacobian = new Float64Array(9);
  const addShare = (region: StudioVrmBodyShapeRegion, share: number) => {
    if (!(share > 0)) return;
    const index = REGION_INDEX.get(region)!;
    if (regionTouched[index] === 0) {
      regionTouched[index] = 1;
      touchedRegions.push(index);
    }
    regionWeight[index] += share;
  };

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const lx = positions[vertex * 3]!;
    const ly = positions[vertex * 3 + 1]!;
    const lz = positions[vertex * 3 + 2]!;
    if (!Number.isFinite(lx) || !Number.isFinite(ly) || !Number.isFinite(lz)) continue;
    const bound = transform ? apply3(transform.forward, lx, ly, lz) : ([lx, ly, lz] as Vec3);
    const p: Vec3 = transform
      ? [bound[0] + transform.translation[0], bound[1] + transform.translation[1], bound[2] + transform.translation[2]]
      : bound;
    const height = dot(sub(p, layout.origin), layout.up);
    for (let slot = 0; slot < stride; slot += 1) {
      const weight = skinWeights[vertex * stride + slot]!;
      if (!(weight > 0)) continue;
      const bone = jointRegions[skinIndices[vertex * stride + slot]!];
      if (bone) forEachShare(layout, bone, height, addShare, weight);
    }
    if (touchedRegions.length === 0) continue;

    let normal: Vec3 | null = null;
    let normalScale = 1;
    if (normals) {
      const nx = normals[vertex * 3]!;
      const ny = normals[vertex * 3 + 1]!;
      const nz = normals[vertex * 3 + 2]!;
      const bindNormal = transform ? applyTransposed3(transform.inverse, nx, ny, nz) : ([nx, ny, nz] as Vec3);
      normalScale = Math.hypot(bindNormal[0], bindNormal[1], bindNormal[2]);
      normal = normalize(bindNormal);
    }

    for (let keyIndex = 0; keyIndex < wanted.length; keyIndex += 1) {
      const key = wanted[keyIndex]!;
      let dx = 0;
      let dy = 0;
      let dz = 0;
      jacobian.fill(0);
      let any = false;
      for (const regionIndex of touchedRegions) {
        if (!keyMasks[keyIndex]!.has(regionIndex)) continue;
        if (!evaluateStudioVrmBodyShapeField(layout, key, REGIONS[regionIndex]!, p, sample)) continue;
        const weight = regionWeight[regionIndex]!;
        dx += weight * sample[0]!;
        dy += weight * sample[1]!;
        dz += weight * sample[2]!;
        for (let index = 0; index < 9; index += 1) jacobian[index] += weight * sample[3 + index]!;
        any = true;
      }
      if (!any || (dx === 0 && dy === 0 && dz === 0)) continue;
      const local = transform ? apply3(transform.inverse, dx, dy, dz) : ([dx, dy, dz] as Vec3);
      if (!local.every(Number.isFinite)) continue;
      const output = outputs[keyIndex]!;
      output.positions.set(local, vertex * 3);
      output.touched = true;
      if (!normal || !output.normals) continue;
      // g = Jᵀn, δn = −(g − (n·g)n)
      const g: Vec3 = [
        jacobian[0]! * normal[0] + jacobian[3]! * normal[1] + jacobian[6]! * normal[2],
        jacobian[1]! * normal[0] + jacobian[4]! * normal[1] + jacobian[7]! * normal[2],
        jacobian[2]! * normal[0] + jacobian[5]! * normal[1] + jacobian[8]! * normal[2],
      ];
      const along = dot(normal, g);
      const bindDelta: Vec3 = [along * normal[0] - g[0], along * normal[1] - g[1], along * normal[2] - g[2]];
      const localDelta = transform
        ? scale(applyTransposed3(transform.forward, ...bindDelta), normalScale)
        : bindDelta;
      if (localDelta.every(Number.isFinite)) output.normals.set(localDelta, vertex * 3);
    }

    for (const regionIndex of touchedRegions) {
      regionWeight[regionIndex] = 0;
      regionTouched[regionIndex] = 0;
    }
    touchedRegions.length = 0;
  }

  return wanted.flatMap((key, index) => {
    const output = outputs[index]!;
    return output.touched ? [{ key, positions: output.positions, normals: output.normals }] : [];
  });
}
