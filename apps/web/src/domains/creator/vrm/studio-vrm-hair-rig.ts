/**
 * 생성형 캐릭터의 **헤어 체인 리그 + 스프링본 계획**.
 *
 * 왜 필요한가. 헤어 메시는 전 정점이 `head` 에 100% 묶여 있었다. 짧은 머리는 그래도 되지만
 * 긴 머리는 머리 관절 아래로 최대 0.43 m(`hime-noble` 뒷머리) 내려가므로, 고개를 돌리면 그
 * 길이가 통째로 머리 관절을 중심으로 강체 회전한다 — 머리카락이 어깨를 뚫고 지나가고,
 * 무엇보다 **흔들리지 않는다**. 익스포트한 리그에 헤어 조인트가 없으니 스프링본이 물릴 곳도
 * 없었다.
 *
 * 이 모듈은 **매달린 파츠 전부**에 조인트를 심고 `VRMC_springBone` 스프링으로 낼 계획을
 * 만든다. 스튜디오 런타임은 이미 스프링본을 돌리므로(studio-vrm-physics ·
 * studio-vrm-springbone-bridge 가 `vrm.update(dt)` 를 친다) 생성 캐릭터도 임포트한 VRM 과
 * 똑같이 머리카락이 흔들린다.
 *
 * ---------------------------------------------------------------------------
 * 파츠 모양이 세 가지라 체인 만드는 법도 세 가지다
 * ---------------------------------------------------------------------------
 *  - **가닥**(`tapered-capsule`) — 곡선 중심선을 따라 조인트를 심고, 정점은 축 방향
 *    파라미터로 이웃한 두 마디에 나눠 싣는다.
 *  - **덩어리**(매달린 `ellipsoid`/`sphere`, 주로 뒷머리 시트) — 파츠 로컬 Y 를 따라
 *    위에서 아래로 조인트를 심는다. 정점 배분은 가닥과 같은 식이다.
 *  - **땋은 머리**(`<prefix>-seg-<n>` 스피어 열) — 세그먼트가 이미 순서 있는 사슬이므로
 *    세그먼트 하나에 조인트 하나를 주고 **통째로 강체**로 묶는다(구슬 사슬과 같다).
 *    사슬의 뿌리는 매듭(`<prefix>-tie`)이고 흔들리지 않는다.
 *
 * ---------------------------------------------------------------------------
 * 본 수(흔들리는 마디 수)
 * ---------------------------------------------------------------------------
 * 가닥·덩어리는 기본으로 뿌리 + 마디 3개를 축 파라미터 0, 1/3, 2/3, 1 에 심는다. 작가가 본 수 B 를
 * 정하면(`bonesOf`) 그 체인만 다시 놓는다 — 자동(3)인 체인은 위 코드 경로를 그대로 지나 출력이 같다.
 *  - **배치**: 첫 마디는 1/3 보다 짧아지지 않고(u_1 = max(1/B, 1/3)) 나머지 마디가 아래를 고르게 나눈다.
 *    균일하게 1/8 에 심으면 그 마디가 자동 배치에 맞춘 두개골 캡슐 안에서 시작했다(큰 머리·긴 머리에서
 *    39mm 깊이). 콜라이더는 내보낼 마디에 맞추므로(생성 레시피) 그런 마디 하나가 모든 가닥의 두개골
 *    보호를 줄이게 된다.
 *  - **조율**: 자동 조율 값은 같은 가닥의 자동 배치 길이로 뽑고 `stiffness` 만 D/2 배 한다
 *    (D = Σ(u_i − u_{i−1})·i, 자동 D = 2). three-vrm 은 마디마다 stiffness·dt 와 gravityPower·dt 를
 *    더한 뒤 뼈 길이로 투영하므로 마디 하나의 평형 꺾임은 gravity/stiffness 로 정해지고 뼈 길이와
 *    무관하다. 꺾임이 부모 마디를 따라 쌓여 끝의 처짐이 D 에 비례하므로, stiffness 를 D 에 비례하게
 *    키우면 본 수와 무관하게 가만히 있을 때 처지는 정도가 같다. 중력이 아니라 stiffness 를 맞추는 것은
 *    바람처럼 중력 밖에서 오는 힘에도 같은 비율이 걸리게 하려는 것이다.
 *  - 땋은 머리는 구슬 하나에 본 하나라 본 수를 받지 않는다.
 *
 * 규약
 *  - 조인트는 전부 **비휴머노이드 노드**다. 휴머노이드 본 맵(`STUDIO_VRM_RIG_BONES`, 손가락 포함 45본)에는 들어가지 않는다.
 *  - 체인의 첫 조인트는 `head` 의 자식이고 **흔들리지 않는다**(VRM 스프링의 루트 규약).
 *  - IBM 은 휴머노이드 리그와 같은 규약 — rest 월드 위치의 **역이동만** 담는다.
 */

import {
  buildStudioVrmHairBodyColliders,
  resolveStudioVrmHairColliderPushout,
  resolveStudioVrmHairZone,
  resolveStudioVrmHairZoneSpringTuning,
  type StudioVrmHairBodyCollider,
  type StudioVrmHairZone,
} from "./studio-vrm-hair-hand-equip-refiner";
import {
  applyTrs,
  meshClamp,
  type MeshMat3,
  type MeshSkinBinding,
  type MeshVec3,
} from "./studio-vrm-humanoid-mesh-geometry";

import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";

export { buildStudioVrmHairBodyColliders, type StudioVrmHairBodyCollider, type StudioVrmHairZone };

export const STUDIO_VRM_HAIR_RIG_VERSION = 2 as const;

/**
 * 가닥·덩어리 하나에 심는 체인 조인트 수(뿌리 포함).
 *
 * 4개 = 뿌리 1 + 흔들리는 마디 3. 땋은 머리는 세그먼트 수가 곧 마디 수라 이 값을 쓰지 않는다.
 */
export const STUDIO_VRM_HAIR_CHAIN_JOINTS = 4;

/** 가닥·덩어리의 기본 본 수(흔들리는 마디 수). 흔들림 저작의 자동값이 이와 같아야 한다. */
export const STUDIO_VRM_HAIR_AUTO_BONES = STUDIO_VRM_HAIR_CHAIN_JOINTS - 1;

/** 리그가 받는 본 수의 방어 한도. 제품 입력은 흔들림 저작이 더 좁게 자른다. */
export const STUDIO_VRM_HAIR_RIG_MAX_BONES = 16;

/** 자동 배치의 축 파라미터(0, 1/3, 2/3, 1). */
const AUTO_PARAMS: readonly number[] = Array.from(
  { length: STUDIO_VRM_HAIR_CHAIN_JOINTS },
  (_unused, index) => index / (STUDIO_VRM_HAIR_CHAIN_JOINTS - 1),
);

/**
 * 이 높이보다 덜 내려온 덩어리 파츠는 리그를 달지 않는다(머리 관절 기준, 신장 배율 곱하기 전).
 *
 * 정수리에 얹힌 번·삐침머리는 흔들릴 이유가 없고, 흔들리면 오히려 두피에서 떠 보인다.
 * 실측하면 번은 머리 관절보다 **위**(−0.10 m)에 있고 뒷머리 시트는 0.14~0.43 m 아래다.
 */
const HAIR_RIG_MIN_DROP = 0.06;

/** 매달린 것으로 볼 수 있는 덩어리 역할. `cap` 은 두피 껍질, `bang` 은 이마에 붙는다. */
const HANGING_BLOB_ROLES = new Set<AvatarForgeHairPart["role"]>([
  "back",
  "side",
  "tail",
  "bun",
  "ahoge",
]);

/** 파츠에 적용된 최종 TRS(두개골 적합까지 끝난 값). */
export type StudioVrmHairPartTransform = {
  readonly translation: MeshVec3;
  readonly rotation: MeshMat3;
  readonly scale: MeshVec3;
};

export type StudioVrmHairPartInput = {
  readonly part: AvatarForgeHairPart;
  readonly transform: StudioVrmHairPartTransform;
  /** 두상에 맞춘 월드 정지 중심선. 메시와 물리 체인이 함께 쓴다. */
  readonly spine?: (t: number) => MeshVec3;
};

export type StudioVrmHairJoint = {
  readonly name: string;
  /** 부모 기준 로컬 이동. 부모는 체인의 앞 조인트이고, 첫 조인트의 부모는 `head` 다. */
  readonly localTranslation: MeshVec3;
  /** rest 월드 위치. 메시 저작 좌표계이자 IBM 의 기준. */
  readonly worldRest: MeshVec3;
  /** 이 마디가 차지하는 굵기. 스프링 충돌 반경으로 그대로 쓴다. */
  readonly hitRadius: number;
};

export type StudioVrmHairChainKind = "strand" | "blob" | "braid";

/** 본 수를 바꿔 다시 놓은 체인의 배치. 자동 배치 체인과 땋은 머리에는 없다. */
export type StudioVrmHairChainLayout = {
  readonly bones: number;
  /** 조인트를 심은 축 파라미터 t_0..t_B(0 = 뿌리, 1 = 끝). 정점 배분도 이 값으로 나눈다. */
  readonly params: readonly number[];
  /** 자동 배치였다면 조인트가 놓였을 자리. 자동 조율은 이 길이로 뽑아 본 수와 무관하게 같은 값을 준다. */
  readonly tuningPath: readonly MeshVec3[];
};

export type StudioVrmHairChain = {
  readonly id: string;
  /** 가닥(`tapered-capsule`) · 덩어리 · 땋은 머리. 땋은 머리는 본 수를 받지 않는다. */
  readonly kind: StudioVrmHairChainKind;
  /** 앞머리(front) · 옆머리(side) · 뒷머리(back) 3구역 스프링 분류. */
  readonly zone: StudioVrmHairZone;
  readonly layout?: StudioVrmHairChainLayout;
  /** 뿌리 → 끝 순서. 앞 조인트가 항상 부모다. */
  readonly joints: readonly StudioVrmHairJoint[];
  /** 펼친 조인트 목록에서 이 체인의 첫 조인트 위치. */
  readonly jointOffset: number;
  readonly stiffness: number;
  readonly gravityPower: number;
  readonly dragForce: number;
};

/**
 * 파츠 하나를 어떻게 스킨할지.
 *  - `blend` — 축 방향 파라미터로 이웃한 두 마디에 나눠 싣는다(가닥·덩어리).
 *  - `rigid` — 파츠 전체를 마디 하나에 싣는다(땋은 머리 세그먼트·매듭·흔들리지 않는 파츠).
 *
 * `jointOffset` 은 펼친 조인트 목록 기준 **절대** 인덱스다.
 */
export type StudioVrmHairBinding =
  | { readonly kind: "blend"; readonly chain: StudioVrmHairChain }
  | { readonly kind: "rigid"; readonly jointOffset: number };

/** 흔들리지 않는 고정 조인트의 위치. 항상 펼친 목록의 0번이다. */
export const STUDIO_VRM_HAIR_ANCHOR_JOINT = 0;

export type StudioVrmHairRig = {
  readonly version: typeof STUDIO_VRM_HAIR_RIG_VERSION;
  readonly chains: readonly StudioVrmHairChain[];
  /**
   * 체인들을 펼친 조인트 목록. 스킨 `joints` 확장 순서이자 조인트 인덱스 순서다.
   * 0번은 항상 고정 앵커이고 어떤 스프링에도 들어가지 않는다.
   */
  readonly joints: readonly StudioVrmHairJoint[];
  /**
   * 파츠 id → 스킨 방법. **모든 헤어 파츠가 여기 들어 있다** — 흔들리지 않는 캡·정수리
   * 파츠도 고정 앵커에 묶는다. 헤어가 통째로 역스케일 피벗 아래에 있어야 머리 조형
   * 스케일이 두 번 걸리지 않는다(리그 파일 상단 참고).
   */
  readonly bindings: ReadonlyMap<string, StudioVrmHairBinding>;
};

/**
 * 가닥의 **중심선**(파츠 로컬). `t` 0 = 뿌리, 1 = 끝.
 *
 * `addHairStrand` 가 정점을 찍는 축과 **같은 식**이어야 조인트가 가닥 한가운데를 지난다.
 * 어긋나면 흔들릴 때 가닥이 축을 중심으로 비틀린다.
 */
export function studioVrmHairStrandSpine(part: AvatarForgeHairPart, t: number): MeshVec3 {
  const waveAmount = part.wave ?? 0;
  const waveFrequency = part.waveFrequency ?? 2.4;
  const aspectX = meshClamp(part.scale[1] / Math.max(1e-4, Math.abs(part.scale[0])), 1, 10);
  const aspectZ = meshClamp(part.scale[1] / Math.max(1e-4, Math.abs(part.scale[2])), 1, 10);
  const spineCurveX = Math.sin(t * Math.PI * 2.15) * part.curl * 0.58 * t;
  const spineCurveZ = Math.sin(t * Math.PI) * part.curl * 0.34;
  const curveX =
    waveAmount > 0
      ? spineCurveX + Math.sin(t * Math.PI * waveFrequency) * waveAmount * 0.17 * aspectX * t
      : spineCurveX;
  const curveZ =
    waveAmount > 0
      ? spineCurveZ + Math.cos(t * Math.PI * waveFrequency) * waveAmount * 0.07 * aspectZ * t
      : spineCurveZ;
  return [curveX, 1 - t * 2, curveZ];
}

/** 가닥 굵기(파츠 로컬 반경). 충돌 반경용 근사로, 메시 폭(humanoid-mesh 의 `hairClumpWidth`)과는 다른 식이다. */
function strandRadius(part: AvatarForgeHairPart, t: number): number {
  return Math.max(0.08, 1 - part.taper * t ** 0.72);
}

function subtract(a: MeshVec3, b: MeshVec3): MeshVec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function place(input: StudioVrmHairPartInput, unit: MeshVec3): MeshVec3 {
  const { transform } = input;
  return applyTrs(unit, transform.translation, transform.rotation, transform.scale);
}

/** 파츠 아래 끝이 머리 관절보다 얼마나 내려와 있는가(m). 음수면 관절보다 위다. */
function partDrop(input: StudioVrmHairPartInput, headWorldRest: MeshVec3): number {
  return headWorldRest[1] - (input.transform.translation[1] - Math.abs(input.transform.scale[1]));
}

/** 땋은 머리 세그먼트 id — `<prefix>-seg-<n>`. 그룹 1 = prefix, 그룹 2 = index. */
const BRAID_SEGMENT_ID = /^(.+)-seg-(\d+)$/u;

type ChainDraft = {
  readonly id: string;
  readonly kind: StudioVrmHairChainKind;
  readonly zone: StudioVrmHairZone;
  readonly layout?: StudioVrmHairChainLayout;
  readonly joints: readonly StudioVrmHairJoint[];
  /** 이 체인에 강체로 묶일 파츠 id → 체인 안 마디 번호. */
  readonly rigid: ReadonlyMap<string, number>;
  /** 이 체인에 축 방향으로 배분될 파츠 id. */
  readonly blend: readonly string[];
};

/**
 * 3구역(앞머리·옆머리·뒷머리) 및 체인 길이로 흔들림 세기와 감쇠 상한을 정한다.
 * 길이는 조형 스케일까지 반영된 값이어야 하며, 구역별 감쇠 상한으로 앞머리 눈 관통과
 * 긴 머리의 과진동을 동시에 방지한다.
 */
function springTuning(
  length: number,
  heightScale: number,
  zone: StudioVrmHairZone,
): { stiffness: number; gravityPower: number; dragForce: number } {
  return resolveStudioVrmHairZoneSpringTuning(length, heightScale, zone);
}

/** 끝 처짐의 깊이 D = Σ(t_i − t_{i−1})·i. 자동 배치는 2 다. */
function layoutDepth(params: readonly number[]): number {
  let depth = 0;
  for (let index = 1; index < params.length; index += 1) depth += (params[index] - params[index - 1]) * index;
  return depth;
}

const AUTO_DEPTH = layoutDepth(AUTO_PARAMS);

function pathLength(points: readonly MeshVec3[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const [x, y, z] = subtract(points[index], points[index - 1]);
    total += Math.hypot(x, y, z);
  }
  return total;
}

function chainLength(joints: readonly StudioVrmHairJoint[]): number {
  return pathLength(joints.map((joint) => joint.worldRest));
}

/**
 * 다시 놓은 체인의 `stiffness` 보정 배율 D/2(파일 머리말). 자동 배치 체인과 땋은 머리는 1 이다.
 * 작가 배율과 그 상한은 이 배율을 걸기 전 값에 걸어야 한다 — 보정한 값에 상한을 걸면 단단한 설정에서
 * 본 수에 따라 처짐이 달라진다.
 */
export function studioVrmHairChainStiffnessScale(chain: Pick<StudioVrmHairChain, "layout">): number {
  return chain.layout ? layoutDepth(chain.layout.params) / AUTO_DEPTH : 1;
}

/**
 * 체인 하나의 자동 조율. 다시 놓은 체인은 같은 가닥의 자동 배치 길이로 뽑고 `stiffness` 만 D/2 배 한다
 * (파일 머리말). 자동 배치 체인은 지금까지와 같은 값이다.
 */
function chainTuning(
  joints: readonly StudioVrmHairJoint[],
  layout: StudioVrmHairChainLayout | undefined,
  heightScale: number,
  zone: StudioVrmHairZone,
): { stiffness: number; gravityPower: number; dragForce: number } {
  if (!layout) return springTuning(chainLength(joints), heightScale, zone);
  const tuning = springTuning(pathLength(layout.tuningPath), heightScale, zone);
  return { ...tuning, stiffness: tuning.stiffness * studioVrmHairChainStiffnessScale({ layout }) };
}

/**
 * 본 수 B 의 축 파라미터. 첫 마디는 자동 배치의 첫 마디(1/3)보다 짧아지지 않고, 나머지 마디가 아래를
 * 고르게 나눈다. B ≤ 3 이면 균일하다.
 */
export function studioVrmHairLayoutParams(bones: number): number[] {
  const first = Math.max(1 / bones, 1 / STUDIO_VRM_HAIR_AUTO_BONES);
  return Array.from({ length: bones + 1 }, (_unused, index) => {
    if (index === 0) return 0;
    if (index === 1) return first;
    return first + (1 - first) * ((index - 1) / (bones - 1));
  });
}

/** 본 수 요청을 리그가 받는 정수로 맞춘다. 자동과 같으면 `null`(다시 놓지 않는다). */
function relaidBones(requested: number | undefined): number | null {
  if (requested === undefined || !Number.isFinite(requested)) return null;
  const bones = Math.min(STUDIO_VRM_HAIR_RIG_MAX_BONES, Math.max(1, Math.round(requested)));
  return bones === STUDIO_VRM_HAIR_AUTO_BONES ? null : bones;
}

function jointsFrom(
  samples: readonly { readonly world: MeshVec3; readonly hitRadius: number }[],
  namePrefix: string,
  headWorldRest: MeshVec3,
): StudioVrmHairJoint[] {
  const joints: StudioVrmHairJoint[] = [];
  let previous = headWorldRest;
  samples.forEach((sample, index) => {
    joints.push({
      name: `HairJoint_${namePrefix}_${index}`,
      localTranslation: subtract(sample.world, previous),
      worldRest: sample.world,
      hitRadius: sample.hitRadius,
    });
    previous = sample.world;
  });
  return joints;
}

/** 가닥 — 곡선 중심선을 따라 축 파라미터 순서로. 본 수를 정하지 않았으면 균등하게 세 마디. */
function draftStrandChain(
  input: StudioVrmHairPartInput,
  headWorldRest: MeshVec3,
  bones: number | null,
): ChainDraft {
  const { part, transform } = input;
  // 충돌 반경은 스칼라 하나뿐인데 가닥 단면은 납작하다(앞머리는 폭 0.16 · 두께 0.09). 콜라이더를
  // 마주 보는 쪽은 **두께**이므로 평균값은 이미 두께를 39% 넘겨 잡고 있다. 여기서 최대축까지
  // 가면 가닥 전체가 이마에서 3mm 더 떠오르고 콜라이더도 그만큼 더 줄어든다 —
  // `skullColliderFit` 이 정지 헤어에 맞춰 콜라이더를 넣기 때문이다. 넓은 축은 두피에 **접하는**
  // 방향이라 파고들지 않으므로, 두께와 폭 사이의 평균을 절충값으로 쓴다.
  const girth = (Math.abs(transform.scale[0]) + Math.abs(transform.scale[2])) / 2;
  const spine = input.spine ?? ((t: number): MeshVec3 => place(input, studioVrmHairStrandSpine(part, t)));
  const params = bones === null ? AUTO_PARAMS : studioVrmHairLayoutParams(bones);
  const samples = params.map((t) => ({
    world: spine(t),
    hitRadius: Math.max(0.004, strandRadius(part, t) * girth),
  }));
  return {
    id: part.id,
    kind: "strand",
    zone: resolveStudioVrmHairZone(part.role, part.id),
    ...(bones === null ? {} : { layout: { bones, params, tuningPath: AUTO_PARAMS.map(spine) } }),
    joints: jointsFrom(samples, part.id, headWorldRest),
    rigid: new Map(),
    blend: [part.id],
  };
}

/** 덩어리 — 파츠 로컬 Y 를 따라 위에서 아래로. 뒷머리 시트가 여기 해당한다. */
function draftBlobChain(
  input: StudioVrmHairPartInput,
  headWorldRest: MeshVec3,
  bones: number | null,
): ChainDraft {
  const { part, transform } = input;
  // 충돌 반경은 **앞뒤 두께**로 잡는다. 좌우로 넓은 시트에서 좌우 폭을 쓰면 등에서 크게 떠 버린다.
  const hitRadius = meshClamp(Math.abs(transform.scale[2]), 0.004, 0.06);
  const axis = input.spine ?? ((t: number): MeshVec3 => place(input, [0, 1 - t * 2, 0]));
  const params = bones === null ? AUTO_PARAMS : studioVrmHairLayoutParams(bones);
  return {
    id: part.id,
    kind: "blob",
    zone: resolveStudioVrmHairZone(part.role, part.id),
    ...(bones === null ? {} : { layout: { bones, params, tuningPath: AUTO_PARAMS.map(axis) } }),
    joints: jointsFrom(params.map((t) => ({ world: axis(t), hitRadius })), part.id, headWorldRest),
    rigid: new Map(),
    blend: [part.id],
  };
}

/** 땋은 머리 — 세그먼트가 곧 마디다. 매듭이 있으면 그게 흔들리지 않는 뿌리가 된다. */
function draftBraidChain(
  prefix: string,
  tie: StudioVrmHairPartInput | undefined,
  segments: readonly StudioVrmHairPartInput[],
  headWorldRest: MeshVec3,
): ChainDraft {
  const members = tie ? [tie, ...segments] : segments;
  const samples = members.map((member) => ({
    world: member.transform.translation,
    hitRadius: Math.max(
      0.004,
      (Math.abs(member.transform.scale[0]) + Math.abs(member.transform.scale[2])) / 2,
    ),
  }));
  const joints = jointsFrom(samples, prefix, headWorldRest);
  const rigid = new Map<string, number>();
  // 매듭은 체인의 **위상상** 뿌리지만 정점은 싣지 않는다. VRM 스프링에서 첫 조인트도
  // 회전이 시뮬레이션되므로(three-vrm 은 (본, 자식) 쌍마다 조인트를 만든다) 여기 매듭을
  // 실으면 납작한 매듭 타원체가 땋은 머리를 따라 기울고 흔들린다. 바인딩을 비워 두면
  // 아래 기본 경로가 고정 앵커에 묶는다.
  members.forEach((member, index) => {
    if (tie !== undefined && index === 0) return;
    rigid.set(member.part.id, index);
  });
  return { id: prefix, kind: "braid", zone: "back", joints, rigid, blend: [] };
}

/**
 * 매달린 헤어 파츠에 체인 조인트를 심는다.
 *
 * 흔들림 세기는 체인 길이에서 뽑는다 — 짧은 삐침머리가 롱헤어처럼 출렁이면 어색하다.
 * `dragForce` 는 짧을수록 크게(빨리 멎게), `stiffness` 는 짧을수록 크게(덜 휘게) 잡는다.
 *
 * `bonesOf` 는 가닥·덩어리 파츠 하나의 본 수(흔들리는 마디 수)를 준다. 없거나 자동(3)이면 기본 배치다.
 */
export function buildStudioVrmHairRig(
  parts: readonly StudioVrmHairPartInput[],
  headWorldRest: MeshVec3,
  heightScale = 1,
  bonesOf?: (part: AvatarForgeHairPart) => number,
): StudioVrmHairRig | null {
  const minDrop = HAIR_RIG_MIN_DROP * heightScale;

  // 1. 땋은 머리 묶기 — `<prefix>-seg-<n>` 은 이미 순서 있는 사슬이다.
  const braidSegments = new Map<string, StudioVrmHairPartInput[]>();
  const ties = new Map<string, StudioVrmHairPartInput>();
  const singles: StudioVrmHairPartInput[] = [];
  /** 체인을 만들지 않고 고정 앵커에 묶을 파츠. */
  const anchoredParts: StudioVrmHairPartInput[] = [];
  for (const input of parts) {
    const match = BRAID_SEGMENT_ID.exec(input.part.id);
    if (match !== null && input.part.role === "braid") {
      const group = braidSegments.get(match[1]) ?? [];
      group.push(input);
      braidSegments.set(match[1], group);
      continue;
    }
    if (input.part.id.endsWith("-tie")) {
      ties.set(input.part.id.slice(0, -"-tie".length), input);
      continue;
    }
    // 묶음 부착부(`<prefix>-root`)는 매듭이다 — 아래 가닥이 자기 체인을 갖고, 이 구는
    // 그 뿌리를 두피에 고정하는 역할이다. 낙차만 보고 덩어리 체인으로 만들면 매듭이
    // 시트처럼 늘어지고 흔들린다(포니테일 `tailHeight 0` · `volume 1.45` 에서 낙차
    // 0.063m 로 문턱 0.06m 를 겨우 넘겨 걸렸다).
    if (input.part.id.endsWith("-root")) {
      anchoredParts.push(input);
      continue;
    }
    singles.push(input);
  }

  const drafts: ChainDraft[] = [];

  for (const [prefix, group] of braidSegments) {
    const ordered = [...group].sort(
      (left, right) =>
        Number(BRAID_SEGMENT_ID.exec(left.part.id)?.[2] ?? 0)
        - Number(BRAID_SEGMENT_ID.exec(right.part.id)?.[2] ?? 0),
    );
    const deepest = Math.max(...ordered.map((entry) => partDrop(entry, headWorldRest)));
    if (deepest <= minDrop) continue;
    drafts.push(draftBraidChain(prefix, ties.get(prefix), ordered, headWorldRest));
  }
  // 사슬이 만들어지지 않은 매듭은 정수리 장식이므로 머리에 그대로 둔다.
  for (const [prefix, tie] of ties) {
    if (!drafts.some((draft) => draft.id === prefix)) singles.push(tie);
  }

  for (const input of singles) {
    // 매듭에 묶인 양쪽 갈래까지 함께 고정한다. 앞머리와 볼 옆의 풀린 가닥은 움직인다.
    const { part } = input;
    if (part.sectionCut === "low-bun" && (part.role === "bun"
      || (part.role === "side" && !part.id.startsWith("cheek-wisp-")))) continue;
    // 풀린 가닥은 길이와 무관하게 전부 흔들린다. 앞머리도 뿌리가 헤어라인에 고정된 채 끝만
    // 움직이므로 자연스럽다 — 실제 아바타의 앞머리도 스프링본을 단다.
    if (input.part.primitive === "tapered-capsule") {
      drafts.push(draftStrandChain(input, headWorldRest, relaidBones(bonesOf?.(input.part))));
      continue;
    }
    // 덩어리는 **매달린 것만** 흔든다. 정수리에 얹힌 번·삐침머리가 흔들리면 두피에서 떠 보인다.
    if (!HANGING_BLOB_ROLES.has(input.part.role)) continue;
    if (partDrop(input, headWorldRest) <= minDrop) continue;
    drafts.push(draftBlobChain(input, headWorldRest, relaidBones(bonesOf?.(input.part))));
  }

  if (parts.length === 0) return null;

  const chains: StudioVrmHairChain[] = [];
  // 0번은 고정 앵커 — 머리 관절에 놓이고 절대 움직이지 않는다. 흔들리지 않는 파츠가 여기
  // 묶여야 헤어 전체가 역스케일 피벗 아래에 모인다.
  const joints: StudioVrmHairJoint[] = [
    {
      name: "HairAnchor",
      localTranslation: [0, 0, 0],
      worldRest: headWorldRest,
      hitRadius: 0.01,
    },
  ];
  const bindings = new Map<string, StudioVrmHairBinding>();

  for (const draft of drafts) {
    const chain: StudioVrmHairChain = {
      id: draft.id,
      kind: draft.kind,
      zone: draft.zone,
      ...(draft.layout ? { layout: draft.layout } : {}),
      joints: draft.joints,
      jointOffset: joints.length,
      ...chainTuning(draft.joints, draft.layout, heightScale, draft.zone),
    };
    chains.push(chain);
    joints.push(...draft.joints);
    for (const partId of draft.blend) bindings.set(partId, { kind: "blend", chain });
    for (const [partId, jointInChain] of draft.rigid) {
      bindings.set(partId, { kind: "rigid", jointOffset: chain.jointOffset + jointInChain });
    }
  }

  // 체인에 들어가지 않은 파츠(캡·정수리 번·짧은 덩어리·묶음 부착부)는 고정 앵커에 묶는다.
  for (const input of parts) {
    if (!bindings.has(input.part.id)) {
      bindings.set(input.part.id, { kind: "rigid", jointOffset: STUDIO_VRM_HAIR_ANCHOR_JOINT });
    }
  }

  return { version: STUDIO_VRM_HAIR_RIG_VERSION, chains, joints, bindings };
}

/**
 * 정점을 체인 조인트에 배분한다. `t` 0(뿌리·위) → 1(끝·아래). 이웃한 두 마디에만 실어
 * 선형 보간한다. 조인트 번호는 스킨 기준(`jointBase` = 휴머노이드 본 수)이다.
 *
 * **뿌리 쪽은 체인의 첫 조인트가 아니라 고정 앵커에 싣는다.** VRM 스프링에서 체인의 첫
 * 항목은 "움직이지 않는 루트"가 아니다 — three-vrm 은 (본, 자식) 쌍마다 조인트를 만들어
 * **첫 본의 회전도 시뮬레이션한다**. 거기에 부착 링을 100% 실으면 링이 축을 중심으로
 * 함께 돌아 두피에서 어긋난다. 앵커는 어떤 스프링에도 들어가지 않으므로 머리만 따라간다.
 *
 * 다시 놓은 체인은 조인트를 심은 축 파라미터(`layout.params`) 구간으로 나눈다. 마디가 고르지 않으므로
 * 균등 구간 식을 쓰면 정점이 엉뚱한 마디에 실린다(본 8 에서 t = 0.125 정점이 t = 1/3 마디에 100%).
 */
export function studioVrmHairChainSkin(chain: StudioVrmHairChain, jointBase: number, t: number): MeshSkinBinding {
  const stop = (index: number): number =>
    index === 0
      ? jointBase + STUDIO_VRM_HAIR_ANCHOR_JOINT
      : jointBase + chain.jointOffset + index;
  const params = chain.layout?.params;
  if (params) {
    const at = meshClamp(t, 0, 1);
    let lower = params.length - 2;
    for (let index = 0; index < params.length - 2; index += 1) {
      if (at < params[index + 1]) {
        lower = index;
        break;
      }
    }
    const blend = meshClamp((at - params[lower]) / (params[lower + 1] - params[lower]), 0, 1);
    if (blend <= 0) return [[stop(lower), 1]];
    if (blend >= 1) return [[stop(lower + 1), 1]];
    return [
      [stop(lower), 1 - blend],
      [stop(lower + 1), blend],
    ];
  }
  const span = chain.joints.length - 1;
  const position = meshClamp(t, 0, 1) * span;
  const lower = Math.min(span - 1, Math.floor(position));
  const blend = position - lower;
  const first = stop(lower);
  if (blend <= 0) return [[first, 1]];
  return [
    [first, 1 - blend],
    [stop(lower + 1), blend],
  ];
}

/** 헤어 조인트의 `inverseBindMatrices` — 휴머노이드 리그와 같은 규약(역이동만, 열 우선). */
export function studioVrmHairRigInverseBindMatrices(rig: StudioVrmHairRig): number[] {
  const matrices: number[] = [];
  for (const joint of rig.joints) {
    const [x, y, z] = joint.worldRest;
    matrices.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1);
  }
  return matrices;
}

/**
 * 리그를 **머리 조형 스케일이 적용된** 좌표로 옮긴다.
 *
 * 리그 계산(낙차 문턱·체인 길이)은 스케일 이전 좌표에서 하는 것이 안정적이다 — 문턱이
 * `heightScale` 기준이라 두신비가 끼어들면 어떤 파츠가 "매달렸는지"의 판정이 흔들린다.
 * 그래서 판정이 끝난 뒤 위치만 옮긴다.
 *
 * 사상은 머리 관절을 원점으로 하는 축별 스케일이므로(`p ↦ j + S⊙(p−j)`), 부모-자식 차이는
 * 그냥 `S⊙d` 가 된다 — 체인을 다시 걸을 필요가 없다. 체인 뿌리의 부모는 머리 관절이고
 * 그 점은 사상의 고정점이다.
 *
 * 충돌 반경만은 스칼라라 정확히 옮길 수 없다. 축 평균을 쓴다.
 */
export function shapeStudioVrmHairRig(
  rig: StudioVrmHairRig | null,
  headWorldRest: MeshVec3,
  scale: MeshVec3,
  heightScale = 1,
): StudioVrmHairRig | null {
  if (rig === null) return null;
  if (scale[0] === 1 && scale[1] === 1 && scale[2] === 1) return rig;
  // 충돌 반경은 스칼라라 축별 스케일을 정확히 담을 수 없다. 체인의 **가로 단면**(X·Z)에서
  // 가장 큰 축을 쓴다 — 이 리그의 체인은 가닥·덩어리·구슬 모두 로컬 Y 를 축으로 하므로
  // 굵기는 X·Z 평면에서 정해진다.
  //
  // 세 축 전체의 최대를 쓰면 무관한 축이 새어 든다(머리 높이만 1.6 배로 키우면 단면은
  // 그대로인데 반경만 1.6 배가 돼 머리카락이 두피에서 밀려난다). 평균을 쓰면 반대로 가장
  // 두꺼워진 축을 감싸지 못한다(깊이를 키우면 Z 두께가 커지는데 반경은 덜 커져 뚫린다).
  const radial = Math.max(scale[0], scale[2]);
  const shapePoint = (point: MeshVec3): MeshVec3 => [
    headWorldRest[0] + (point[0] - headWorldRest[0]) * scale[0],
    headWorldRest[1] + (point[1] - headWorldRest[1]) * scale[1],
    headWorldRest[2] + (point[2] - headWorldRest[2]) * scale[2],
  ];
  const moved = new Map<StudioVrmHairJoint, StudioVrmHairJoint>();
  const shapeJoint = (joint: StudioVrmHairJoint): StudioVrmHairJoint => {
    const existing = moved.get(joint);
    if (existing) return existing;
    const next: StudioVrmHairJoint = {
      name: joint.name,
      localTranslation: [
        joint.localTranslation[0] * scale[0],
        joint.localTranslation[1] * scale[1],
        joint.localTranslation[2] * scale[2],
      ],
      worldRest: shapePoint(joint.worldRest),
      hitRadius: joint.hitRadius * radial,
    };
    moved.set(joint, next);
    return next;
  };

  const joints = rig.joints.map(shapeJoint);
  const chains = rig.chains.map((chain) => {
    const shapedJoints = chain.joints.map(shapeJoint);
    const layout = chain.layout ? { ...chain.layout, tuningPath: chain.layout.tuningPath.map(shapePoint) } : undefined;
    // 길이가 달라졌으므로 3구역 감쇠 상한을 유지하며 흔들림 세기를 다시 뽑는다.
    return {
      ...chain,
      ...(layout ? { layout } : {}),
      joints: shapedJoints,
      ...chainTuning(shapedJoints, layout, heightScale, chain.zone),
    };
  });
  const chainById = new Map(chains.map((chain) => [chain.id, chain]));
  const bindings = new Map<string, StudioVrmHairBinding>();
  for (const [partId, binding] of rig.bindings) {
    bindings.set(
      partId,
      binding.kind === "blend"
        ? { kind: "blend", chain: chainById.get(binding.chain.id) ?? binding.chain }
        : binding,
    );
  }
  return { version: rig.version, chains, joints, bindings };
}

/** 머리·목·좌우 어깨 캡슐 콜라이더로 헤어 체인의 관통 조인트를 0mm 밖으로 밀어낸다. */
export function applyStudioVrmHairRigBodyColliders(
  rig: StudioVrmHairRig,
  colliders: readonly StudioVrmHairBodyCollider[],
  headWorldRest: MeshVec3,
): StudioVrmHairRig {
  const joints: StudioVrmHairJoint[] = [...rig.joints];
  const chains: StudioVrmHairChain[] = rig.chains.map((chain) => {
    const pushout = resolveStudioVrmHairColliderPushout(chain.joints, colliders);
    let previous = headWorldRest;
    const nextJoints = chain.joints.map((joint, index) => {
      const world = pushout.positions[index]!;
      const updated: StudioVrmHairJoint = {
        ...joint,
        localTranslation: subtract(world, previous),
        worldRest: world,
      };
      previous = world;
      joints[chain.jointOffset + index] = updated;
      return updated;
    });
    return { ...chain, joints: nextJoints };
  });
  const chainById = new Map(chains.map((chain) => [chain.id, chain]));
  const bindings = new Map<string, StudioVrmHairBinding>();
  for (const [partId, binding] of rig.bindings) {
    bindings.set(
      partId,
      binding.kind === "blend"
        ? { kind: "blend", chain: chainById.get(binding.chain.id) ?? binding.chain }
        : binding,
    );
  }
  return { version: rig.version, chains, joints, bindings };
}
