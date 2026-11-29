import {
  AVATAR_FORGE_PRESETS,
  buildAvatarForgeHairParts,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  serializeAvatarForgeState,
  type AvatarForgeHairPart,
  type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { carryAvatarForgeVrmAuthoring, readAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import {
  serializeStudioVrmExport,
  type StudioVrmExportMesh,
  type StudioVrmExportNode,
  type StudioVrmExportSceneSnapshot,
} from "./studio-vrm-export-plan";
import {
  isStudioVrmCustomExpressionName,
  strongerStudioVrmBlinkOverride,
  studioVrmExpressionOverridePolicy,
  type StudioVrmEditableExpressionPreset,
  type StudioVrmExpressionAuthoring,
} from "./studio-vrm-generate-expressions";
import {
  applyStudioVrmHairSway,
  STUDIO_VRM_HAIR_SWAY_GROUPS,
  studioVrmHairSwayGroupForRole,
  type StudioVrmHairSwayAuthoring,
  type StudioVrmHairSwayGroupId,
} from "./studio-vrm-generate-hair-sway";
import {
  studioVrmHairRigInverseBindMatrices,
  type StudioVrmHairRig,
} from "./studio-vrm-hair-rig";
import {
  buildStudioVrmHumanoidHairRig,
  buildStudioVrmHumanoidMesh,
  STUDIO_VRM_HUMANOID_MATERIALS,
  type StudioVrmHumanoidMesh,
} from "./studio-vrm-humanoid-mesh";
import { meshClamp } from "./studio-vrm-humanoid-mesh-geometry";
import {
  STUDIO_VRM_RIG_BONES,
  STUDIO_VRM_RIG_NEUTRAL_HEIGHT,
  STUDIO_VRM_RIG_PARENTS,
  studioVrmRigInverseBindMatrices,
  type StudioVrmRig,
} from "./studio-vrm-humanoid-rig";

import type { StudioVrmExportLookAt } from "./studio-vrm-export-look-at";
import type {
  StudioVrmExportExpression,
  StudioVrmExportExpressionPreset,
  StudioVrmExportFirstPersonAnnotation,
  StudioVrmExportHumanoidBones,
  StudioVrmExportMeta,
  StudioVrmExportSpringBoneConfig,
} from "./studio-vrm-export-vrm-extension";
import type { StudioVrmThumbnailImage } from "./studio-vrm-generate-export-meta";

export const STUDIO_VRM_GENERATE_RECIPE_VERSION = 1 as const;
export const STUDIO_VRM_GENERATE_GENERATOR = "ToonStudio Studio VRM Generate";

/**
 * 아무것도 고르지 않고 생성했을 때 대신 쓰는 스타일.
 *
 * 조형 상태의 헤어 기본값은 `style: "none"` 이고, 그건 **오버레이 쪽에서는 옳다** — 불러온
 * VRM 위에 절차형 헤어를 씌우지 않는다는 뜻이고, 뷰포트의 조형 오버레이에는 다른 게이트가
 * 없어서 이 값이 곧 스위치다. 하지만 같은 상태가 생성에도 쓰이므로, 패널을 열자마자
 * "VRM 생성"을 누르면 머리 없는 캐릭터가 나온다. 생성 경로에서만 기본 스타일을 씌운다.
 */
export const STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID = "natural-short";

export type StudioVrmGenerateSeed = {
  readonly state: AvatarForgeState;
  readonly presetId: string | null;
  /** 순정 기본 상태라 기본 프리셋으로 갈아끼웠다면 그 id. 아니면 null. */
  readonly appliedDefaultPresetId: string | null;
};

/**
 * 조형 상태가 **손대지 않은 순정 기본값**인지 본다.
 *
 * `hair.style === "none"` 만으로는 판단할 수 없다 — "없음"은 헤어 실루엣 목록에 있는
 * 정식 선택지라, 사용자가 프리셋을 고른 뒤 일부러 머리를 지운 상태와 구분해야 한다.
 * 그래서 직렬화 결과 전체를 순정 기본값과 비교한다. 슬라이더 하나라도 움직였거나 프리셋을
 * 골랐다면 순정이 아니므로 그대로 존중한다.
 */
function isPristineAvatarForgeState(state: AvatarForgeState): boolean {
  // 생성 전용 저작 설정(표정·흔들림)은 외형 선택이 아니다. 표정만 다듬었다고 기본 스타일 대신
  // 민머리가 나오면 안 되므로 비교에서 뺀다.
  const { authoring: _authoring, ...appearance } = serializeAvatarForgeState(state);
  return JSON.stringify(appearance) === JSON.stringify(serializeAvatarForgeState(createAvatarForgeState()));
}

/**
 * 생성에 쓸 조형 상태를 정한다. 명시적으로 고른 프리셋이나 사용자가 조정한 상태는 절대
 * 덮어쓰지 않고, 아무 흔적도 없는 순정 기본값일 때만 기본 프리셋을 대신 넣는다.
 */
export function resolveStudioVrmGenerateSeed(input: {
  readonly presetId?: string | null;
  readonly state?: unknown;
  /**
   * false 면 순정 기본 상태여도 기본 프리셋을 넣지 않는다.
   *
   * 상태 비교만으로는 "아직 아무것도 안 골랐다"와 "일부러 머리 없음을 골랐다"를 가를 수
   * 없다 — 기본 헤어가 이미 `none` 이라 목록에서 "없음"을 눌러도 상태가 그대로다. 그래서
   * 실제 선택 행위는 UI 가 알려 준다.
   */
  readonly allowDefaultPreset?: boolean;
} = {}): StudioVrmGenerateSeed {
  const requestedPresetId = typeof input.presetId === "string" && input.presetId.trim()
    ? input.presetId.trim()
    : null;
  const state = input.state === undefined
    ? createAvatarForgeState(requestedPresetId ?? undefined)
    : sanitizeAvatarForgeState(input.state);
  const presetId = state.presetId ?? requestedPresetId ?? null;

  if (
    presetId !== null ||
    input.allowDefaultPreset === false ||
    !isPristineAvatarForgeState(state)
  ) {
    return { state, presetId, appliedDefaultPresetId: null };
  }
  return {
    // 기본 스타일로 갈아끼워도 작가가 다듬은 표정·흔들림은 그대로 가져간다.
    state: carryAvatarForgeVrmAuthoring(createAvatarForgeState(STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID), state),
    presetId: STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID,
    appliedDefaultPresetId: STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID,
  };
}

/** 노드 0 은 아마추어, 그 뒤가 리그의 본(`STUDIO_VRM_RIG_BONES` 순서), 그 뒤가 스킨드 메시 노드다. */
const ARMATURE_NODE = 0;
const FIRST_BONE_NODE = 1;
const BONE_COUNT = STUDIO_VRM_RIG_BONES.length;
const FIRST_MESH_NODE = FIRST_BONE_NODE + BONE_COUNT;

export type StudioVrmGenerateRecipe = {
  readonly version: typeof STUDIO_VRM_GENERATE_RECIPE_VERSION;
  readonly presetId: string | null;
  readonly label: string;
  readonly state: AvatarForgeState;
  /** 순정 기본 상태라 기본 프리셋이 대신 적용됐다면 그 id. UI 가 이 사실을 알린다. */
  readonly appliedDefaultPresetId: string | null;
  /**
   * 작가가 내보내기 폼에서 정한 아바타 정보·이용 조건(검증을 마친 VRM 1.0 메타). 생략하면 예전
   * 기본 메타를 쓴다. 썸네일 번호는 생성기가 붙이므로 여기 들어 있어도 무시한다.
   */
  readonly exportMeta?: StudioVrmExportMeta;
  /** VRM `meta.thumbnailImage` 로 넣을 정사각형 이미지. */
  readonly thumbnail?: Pick<StudioVrmThumbnailImage, "mimeType" | "bytes">;
};

export type StudioVrmGenerateRecipeInput = {
  readonly presetId?: string | null;
  readonly state?: unknown;
  readonly allowDefaultPreset?: boolean;
  readonly exportMeta?: StudioVrmExportMeta;
  readonly thumbnail?: Pick<StudioVrmThumbnailImage, "mimeType" | "bytes">;
};

export function resolveStudioVrmGeneratePresetLabel(presetId: string | null): string {
  if (!presetId) return "커스텀 캐릭터";
  return AVATAR_FORGE_PRESETS.find((preset) => preset.id === presetId)?.label ?? "커스텀 캐릭터";
}

export function createStudioVrmGenerateRecipe(input: StudioVrmGenerateRecipeInput = {}): StudioVrmGenerateRecipe {
  const seed = resolveStudioVrmGenerateSeed(input);
  return {
    version: STUDIO_VRM_GENERATE_RECIPE_VERSION,
    presetId: seed.presetId,
    label: resolveStudioVrmGeneratePresetLabel(seed.presetId),
    state: seed.state,
    appliedDefaultPresetId: seed.appliedDefaultPresetId,
    ...(input.exportMeta ? { exportMeta: input.exportMeta } : {}),
    ...(input.thumbnail ? { thumbnail: input.thumbnail } : {}),
  };
}

/**
 * 눈을 움직이는 감정 표정이 깜빡임과 **겹쳐 쌓이지 않게** 하는 VRM 메타데이터.
 *
 * 표정 가중치는 런타임에서 모프 델타로 더해진다. 그래서 웃으면서 깜빡이는 평범한 상황에서
 * `happy`(눈을 30% 높이로 접음)와 `blink`(6% 로 접음)의 델타가 합산돼, 눈꺼풀이 닫히는 게
 * 아니라 아래 가장자리를 지나쳐 뒤집힌다.
 *
 * 눈이 크게 변형되는 표정은 깜빡임을 아예 막고(`block`), 눈 변화가 완만한 표정은 표정 세기에
 * 비례해 깜빡임을 줄인다(`blend`). 둘 다 VRM 1.0 이 이 문제를 위해 둔 장치다.
 */
const STUDIO_VRM_GENERATE_BLINK_OVERRIDES: Readonly<Record<string, "block" | "blend" | undefined>> =
  Object.freeze({
    happy: "block",
    relaxed: "block",
    surprised: "block",
    angry: "blend",
    sad: "blend",
  });

/** 본 인덱스 맵. `humanBones` 와 노드 자식 배열이 같은 규약을 쓰도록 한 곳에서 만든다. */
function humanoidBones(): StudioVrmExportHumanoidBones {
  return Object.fromEntries(
    STUDIO_VRM_RIG_BONES.map((bone, index) => [bone, index + FIRST_BONE_NODE]),
  ) as StudioVrmExportHumanoidBones;
}

/**
 * 리그의 부모 체인을 glTF 노드 트리로 편다.
 *
 * `headChildren` 은 `head` 에 추가로 달 노드(헤어 역스케일 피벗)다. 머리를 돌릴 때 체인이
 * 따라오려면 `head` 아래에 있어야 한다.
 */
function buildBoneNodes(
  rig: StudioVrmRig,
  headChildren: readonly number[] = [],
): StudioVrmExportNode[] {
  const childrenOf = new Map<string, number[]>();
  STUDIO_VRM_RIG_BONES.forEach((bone, index) => {
    const parent = STUDIO_VRM_RIG_PARENTS[bone];
    if (parent === null) return;
    const siblings = childrenOf.get(parent) ?? [];
    siblings.push(index + FIRST_BONE_NODE);
    childrenOf.set(parent, siblings);
  });
  if (headChildren.length > 0) {
    childrenOf.set("head", [...(childrenOf.get("head") ?? []), ...headChildren]);
  }

  return STUDIO_VRM_RIG_BONES.map((bone) => {
    const children = childrenOf.get(bone);
    const scale = rig.nodeScale[bone];
    return {
      name: bone,
      translation: rig.localTranslation[bone],
      ...(scale ? { scale } : {}),
      ...(children && children.length > 0 ? { children } : {}),
    } satisfies StudioVrmExportNode;
  });
}

/**
 * 콜라이더 배율의 하한. 정지 헤어에 맞추려면 대개 0.6 근처까지 줄어드는데, 그건 이상 현상이
 * 아니라 표준적인 값이다 — 콜라이더는 살갗이 아니라 **살갗에서 가닥 반경만큼 안쪽**에 있어야
 * 가닥이 표면에 얹힌 채로 평형이 된다. 하한은 병적인 경우에 보호가 통째로 사라지는 것만 막는다.
 */
const COLLIDER_MIN_FIT = 0.5;

type SkullEllipsoid = {
  readonly center: readonly [number, number, number];
  readonly radiusX: number;
  readonly radiusY: number;
  readonly radiusZ: number;
};

/** 점에서 선분까지의 거리. three-vrm 의 캡슐 판정과 같은 식이다. */
function segmentDistance(
  point: readonly [number, number, number],
  from: readonly [number, number, number],
  to: readonly [number, number, number],
): number {
  const ax = to[0] - from[0];
  const ay = to[1] - from[1];
  const az = to[2] - from[2];
  const lengthSq = ax * ax + ay * ay + az * az;
  const px = point[0] - from[0];
  const py = point[1] - from[1];
  const pz = point[2] - from[2];
  const t = lengthSq === 0 ? 0 : meshClamp((px * ax + py * ay + pz * az) / lengthSq, 0, 1);
  return Math.hypot(px - ax * t, py - ay * t, pz - az * t);
}

/**
 * 헤어 마디들이 콜라이더에 남기는 최소 여유. `surfaceGap` 은 마디 위치에서 콜라이더 표면까지의
 * 거리이고, 거기서 `hitRadius` 를 뺀 값이 스프링 해석이 보는 침투량이다.
 *
 * 위치와 반경의 짝은 three-vrm 이 실제로 판정하는 대로 맞춘다. 로더는 이웃한 두 마디마다
 * 조인트 하나를 만들어 **앞 마디**의 `hitRadius` 를 주고, 충돌은 그 조인트의 꼬리인 **뒤 마디
 * 위치**에서만 본다. 그래서 마디 i(i ≥ 1)는 마디 i−1 의 반경으로 시험되고 체인 뿌리는 시험되지
 * 않는다. 예전처럼 모든 마디를 자기 반경으로 재면, 끝으로 갈수록 가늘어지는 가닥에서 실제
 * 침투를 놓쳤고(앞 마디가 더 굵다) 시험하지도 않는 뿌리 때문에 두개골을 필요 없이 줄였다.
 */
function hairJointClearance(
  chains: StudioVrmHairRig["chains"],
  origin: readonly [number, number, number],
  surfaceGap: (point: readonly [number, number, number]) => number,
): number {
  let worst = Number.POSITIVE_INFINITY;
  for (const chain of chains) {
    for (let index = 1; index < chain.joints.length; index += 1) {
      const head = chain.joints[index - 1];
      const tail = chain.joints[index];
      if (!head || !tail) continue;
      const point: [number, number, number] = [
        tail.worldRest[0] - origin[0],
        tail.worldRest[1] - origin[1],
        tail.worldRest[2] - origin[2],
      ];
      worst = Math.min(worst, surfaceGap(point) - head.hitRadius);
    }
  }
  return worst;
}

/**
 * 정지 헤어를 밀어내지 않는 가장 큰 반경을 찾는다. 여유는 반경에 대해 단조감소라 이분법으로
 * 정확히 푼다.
 */
function fitRadiusInsideHair(nominal: number, clearance: (radius: number) => number): number {
  if (clearance(nominal) >= 0) return nominal;
  const floor = nominal * COLLIDER_MIN_FIT;
  if (clearance(floor) < 0) return floor;
  let low = floor;
  let high = nominal;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (clearance(mid) >= 0) low = mid;
    else high = mid;
  }
  return low;
}

/** 배율 `fit` 로 줄인 두개골 캡슐 두 개에 대해, 모든 헤어 마디가 남기는 최소 여유. */
function skullClearance(
  skull: SkullEllipsoid,
  hairRig: StudioVrmHairRig,
  headJoint: readonly [number, number, number],
  fit: number,
): number {
  const verticalRadius = fit * Math.min(skull.radiusX, skull.radiusZ);
  const verticalHalf = Math.max(0, fit * skull.radiusY - verticalRadius);
  const lateralRadius = fit * Math.min(skull.radiusY, skull.radiusZ);
  const lateralHalf = Math.max(0, fit * skull.radiusX - lateralRadius);
  const [cx, cy, cz] = skull.center;
  return hairJointClearance(hairRig.chains, headJoint, (point) =>
    Math.min(
      segmentDistance(point, [cx, cy - verticalHalf, cz], [cx, cy + verticalHalf, cz]) -
        verticalRadius,
      segmentDistance(point, [cx - lateralHalf, cy, cz], [cx + lateralHalf, cy, cz]) - lateralRadius,
    ),
  );
}

/**
 * 두개골 콜라이더를 **정지 상태의 헤어 안쪽**에 맞추는 배율을 찾는다.
 *
 * 헤어는 렌더링된 두상 표면에 붙도록 저작된다. 그 표면은 원 타원체가 아니다 — 정면은
 * `headFrontFlatten` 으로 0.87 배 눌린다. 그래서 원 타원체에서 뽑은 캡슐은 이마 앞으로 1cm 넘게
 * 삐져나오고, 거기에 마디의 `hitRadius` 까지 더해져 **머리를 전혀 움직이지 않아도** 스프링
 * 해석이 앞머리를 4.5cm 앞으로 밀어냈다.
 *
 * 고칠 지점은 헤어가 아니라 콜라이더다. 정지 포즈가 곧 보이길 원하는 포즈이므로, 콜라이더는
 * 그 포즈를 밀어내지 않으면서 **그보다 더 파고드는 것만** 막아야 한다. 즉 정지 헤어에
 * 내접해야 한다 — 손으로 만든 VRM 에서 두상 콜라이더를 살갗보다 작게 두는 것과 같은 이유다.
 */
function skullColliderFit(
  skull: SkullEllipsoid,
  hairRig: StudioVrmHairRig,
  headJoint: readonly [number, number, number],
): number {
  if (hairRig.chains.length === 0) return 1;
  return fitRadiusInsideHair(1, (fit) => skullClearance(skull, hairRig, headJoint, fit));
}

function buildHairSpringBone(
  hairRig: StudioVrmHairRig,
  rig: StudioVrmRig,
  firstHairNode: number,
  hairPivotNode: number,
  sway: {
    readonly authoring?: StudioVrmHairSwayAuthoring;
    readonly roleOf: ReadonlyMap<string, AvatarForgeHairPart["role"]>;
  },
): StudioVrmExportSpringBoneConfig {
  const spine = rig.worldRest.spine;
  const unit = rig.heightScale * STUDIO_VRM_RIG_NEUTRAL_HEIGHT;
  const spineNode = STUDIO_VRM_RIG_BONES.indexOf("spine") + FIRST_BONE_NODE;
  const torsoNominal = 0.076 * unit;
  // 캡슐의 **외곽**이 엉덩이~어깨가 되도록 끝점을 반경만큼 안으로 넣는다. 예전처럼 끝점을
  // 그대로 두면 위쪽 반구가 어깨보다 반경만큼(12cm) 더 올라가 목과 목덜미를 통째로 삼켰고,
  // 정지 상태의 나페·포니테일 뿌리가 그 안에 들어가 첫 프레임부터 3cm 밀려났다.
  const spanBottom = rig.worldRest.hips[1] - 0.02 * rig.heightScale;
  const spanTop = rig.worldRest.leftUpperArm[1] - 0.02 * rig.heightScale;
  // 끝점은 엉덩이·어깨 관절에 **그대로** 둔다. 반경만큼 안으로 넣어 겉면을 맞추던 방식은
  // 두 가지를 깨뜨렸다 — 체형이 바뀔 때 반경은 굵기(불변)를 따르고 끝점은 관절(가변)을 따르므로
  // 인셋이 함께 커지지 않아 캡슐이 어깨에서 7cm 모자랐고, 애초에 그 인셋은 캡슐이 목덜미를
  // 삼키지 못하게 하려던 장치인데 지금은 `fitRadiusInsideHair` 가 정지 헤어를 기준으로 반경을
  // 직접 줄여 같은 일을 더 정확히 한다. 관절에 붙여 두면 체형 배율이 그대로 곱해진다.

  // 두개골 캡슐 — 앞머리·옆머리가 이제 스프링 체인이라, 이게 없으면 고개를 흔들 때
  // 얼굴을 그대로 통과한다(실측: 두개골 정규거리 0.19~0.24 까지, 1.0 이 표면이다).
  // 예전에는 헤어가 `head` 에 강체로 묶여 있어 애초에 일어날 수 없던 일이다.
  //
  // 콜라이더는 **헤어 피벗**에 붙인다. 그 노드는 월드 스케일이 정확히 1 이라(머리 노드의
  // 조형 스케일을 상쇄한다) 반경·오프셋을 조형이 반영된 월드 단위로 그대로 줄 수 있다.
  // `head` 에 붙이면 비균등 스케일이 구/캡슐 반경에 모호하게 걸린다.
  const headScale = rig.nodeScale.head ?? [1, 1, 1];
  const headJoint = rig.worldRest.head;
  const skull = {
    center: [0, 1, 2].map(
      (axis) => (rig.head.center[axis] - headJoint[axis]) * headScale[axis],
    ) as [number, number, number],
    radiusX: rig.head.radiusX * headScale[0],
    radiusY: rig.head.radiusY * headScale[1],
    radiusZ: rig.head.radiusZ * headScale[2],
  };
  // 타원체를 캡슐 **두 개의 합집합**으로 덮는다. 하나로는 가로 두 축 중 작은 쪽밖에 못
  // 감싼다 — 폭 1.6 · 깊이 0.6 처럼 가로가 크게 찌그러진 머리에서 옆머리가 두개골 안으로
  // 10% 들어갔다.
  //  - 세로 캡슐: 반경 min(rx, rz), Y 축으로 신장 → 정수리·턱과 좁은 가로 축을 덮는다.
  //  - 가로 캡슐: 반경 min(ry, rz), X 축으로 신장 → 넓은 가로 축을 끝까지 덮는다.
  //
  // 그리고 그 합집합을 **정지 상태의 머리카락 안쪽으로** 집어넣는다(`skullColliderFit`).
  // 그러지 않으면 rest 자체가 평형이 아니어서, 고개를 전혀 움직이지 않아도 첫 프레임부터
  // 앞머리가 앞으로 튀어나간다.
  // 몸통도 같은 원칙으로 정지 헤어 안쪽에 넣는다. 끝점은 위에서 정한 채로 반경만 줄인다.
  const bottomY = spanBottom;
  const topY = spanTop;
  const torsoRadius = fitRadiusInsideHair(torsoNominal, (radius) =>
    hairJointClearance(hairRig.chains, [0, 0, 0], (point) =>
      segmentDistance(point, [spine[0], bottomY, spine[2]], [spine[0], topY, spine[2]]) - radius,
    ),
  );
  const fit = skullColliderFit(skull, hairRig, headJoint);
  const verticalRadius = fit * Math.min(skull.radiusX, skull.radiusZ);
  const verticalHalf = Math.max(0, fit * skull.radiusY - verticalRadius);
  const lateralRadius = fit * Math.min(skull.radiusY, skull.radiusZ);
  const lateralHalf = Math.max(0, fit * skull.radiusX - lateralRadius);

  return {
    colliders: [
      {
        node: spineNode,
        shape: "capsule",
        offset: [0, bottomY - spine[1], 0],
        radius: torsoRadius,
        tail: [0, topY - spine[1], 0],
      },
      {
        node: hairPivotNode,
        shape: "capsule",
        offset: [skull.center[0], skull.center[1] - verticalHalf, skull.center[2]],
        radius: verticalRadius,
        tail: [skull.center[0], skull.center[1] + verticalHalf, skull.center[2]],
      },
      {
        node: hairPivotNode,
        shape: "capsule",
        offset: [skull.center[0] - lateralHalf, skull.center[1], skull.center[2]],
        radius: lateralRadius,
        tail: [skull.center[0] + lateralHalf, skull.center[1], skull.center[2]],
      },
    ],
    colliderGroups: [
      { name: "Torso", colliders: [0] },
      { name: "Skull", colliders: [1, 2] },
    ],
    springs: hairRig.chains.map((chain) => {
      const group = studioVrmHairSwayGroupForRole(sway.roleOf.get(chain.id));
      const tuning = applyStudioVrmHairSway(chain, sway.authoring, group, chain.id);
      return {
        name: `Hair_${chain.id}`,
        colliderGroups: [0, 1],
        joints: chain.joints.map((joint, index) => ({
          node: firstHairNode + chain.jointOffset + index,
          hitRadius: joint.hitRadius,
          stiffness: tuning.stiffness,
          gravityPower: tuning.gravityPower,
          dragForce: tuning.dragForce,
        })),
      };
    }),
  };
}

/**
 * 헤어 체인 id → 파츠 역할. 체인 id 는 파츠 id(가닥·덩어리)이거나 땋은 머리 접두사다. 흔들림을
 * 조정하지 않았다면 역할이 쓰이지 않으므로 파츠 계획을 다시 만들지 않는다.
 */
/** 헤어 파츠 id → 역할. 체인 id 는 파츠 id 와 같고, 땋은 머리 체인은 접두사 id 라 비어 묶음 머리로 간다. */
function hairPartRoles(state: AvatarForgeState): ReadonlyMap<string, AvatarForgeHairPart["role"]> {
  return new Map(buildAvatarForgeHairParts(state).map((part) => [part.id, part.role]));
}

function hairSwayRoles(state: AvatarForgeState): ReadonlyMap<string, AvatarForgeHairPart["role"]> {
  return readAvatarForgeVrmAuthoring(state)?.hairSway ? hairPartRoles(state) : new Map();
}

export type StudioVrmGenerateHairSwayChain = {
  /** 헤어 리그 체인 id. 가닥별 배율의 키다. */
  readonly id: string;
  readonly group: StudioVrmHairSwayGroupId;
  /** 같은 묶음 안에서 화면 왼쪽(아바타의 오른쪽, -X)부터 센 1 기반 번호. */
  readonly order: number;
};

/** 이 조형 상태로 만든 VRM 의 스프링 체인(흔들리는 가닥) 목록. 묶음 순서, 묶음 안에서는 화면 왼쪽부터. */
export function listStudioVrmGenerateHairSwayChains(state: AvatarForgeState): readonly StudioVrmGenerateHairSwayChain[] {
  const chains = buildStudioVrmHumanoidHairRig(state)?.chains ?? [];
  const roleOf = hairPartRoles(state);
  const rows = chains.map((chain) => ({
    id: chain.id,
    group: studioVrmHairSwayGroupForRole(roleOf.get(chain.id)),
    rootX: chain.joints[0]?.worldRest[0] ?? 0,
  }));
  const groupRank = new Map(STUDIO_VRM_HAIR_SWAY_GROUPS.map((group, index) => [group.id, index]));
  rows.sort((left, right) =>
    (groupRank.get(left.group) ?? 0) - (groupRank.get(right.group) ?? 0)
    || left.rootX - right.rootX
    || left.id.localeCompare(right.id, "en"));
  const counts = new Map<StudioVrmHairSwayGroupId, number>();
  return rows.map(({ id, group }) => {
    const order = (counts.get(group) ?? 0) + 1;
    counts.set(group, order);
    return { id, group, order };
  });
}

/** 이 조형 상태로 만든 VRM 에서 스프링 체인이 실제로 달리는 흔들림 묶음(흔들림 편집의 묶음 탭). */
export function listStudioVrmGenerateHairSwayGroups(state: AvatarForgeState): readonly StudioVrmHairSwayGroupId[] {
  const present = new Set(listStudioVrmGenerateHairSwayChains(state).map((chain) => chain.group));
  return STUDIO_VRM_HAIR_SWAY_GROUPS.map((group) => group.id).filter((id) => present.has(id));
}

/**
 * 레시피를 헤드리스 VRM 저작 스냅샷으로 바꾼다.
 *
 * 몸·머리·얼굴·헤어·의상은 studio-vrm-humanoid-mesh 가 절차적으로 만들고, 여기서는 그 결과를
 * 노드 트리·스킨·표정 바인딩으로 묶는 일만 한다.
 */
export function buildStudioVrmGenerateAuthoringSnapshot(
  recipe: StudioVrmGenerateRecipe,
): StudioVrmExportSceneSnapshot {
  const { state, label } = recipe;
  const humanoid = buildStudioVrmHumanoidMesh(state);
  const rig = humanoid.rig;

  const meshNodeIndex = (partIndex: number): number => FIRST_MESH_NODE + partIndex;
  const meshNodes: StudioVrmExportNode[] = humanoid.parts.map((part, index) => ({
    name: part.nodeName,
    mesh: index,
    skin: 0,
  }));

  // 헤어 노드는 메시 노드 **뒤에** 붙인다 — 앞에 끼우면 본·메시 노드 인덱스가 전부 밀려
  // 표정 바인딩·1인칭 주석이 함께 흔들린다.
  const hairPivotNode = FIRST_MESH_NODE + humanoid.parts.length;
  const firstHairJointNode = hairPivotNode + 1;
  const hairRig = humanoid.hairRig;
  const hairJointNodes: StudioVrmExportNode[] = (hairRig?.joints ?? []).map((joint, index) => {
    // 체인 안에서 다음 조인트가 자식이다. 체인의 마지막 마디만 자식이 없다 — VRM 1.0 에서
    // 체인의 끝은 꼬리(tail)라 스스로 회전하지 않고, 부모가 회전하면 위치가 따라 움직인다.
    const chain = hairRig?.chains.find(
      (entry) => index >= entry.jointOffset && index < entry.jointOffset + entry.joints.length,
    );
    // 체인에 속하지 않는 조인트(고정 앵커)와 체인의 마지막 마디는 자식이 없다. 앵커에
    // 자식을 달면 다음 체인의 뿌리를 중복으로 입양해 노드 트리가 깨진다.
    const isLast = chain === undefined || index === chain.jointOffset + chain.joints.length - 1;
    return {
      name: joint.name,
      translation: joint.localTranslation,
      ...(isLast ? {} : { children: [firstHairJointNode + index + 1] }),
    } satisfies StudioVrmExportNode;
  });

  /**
   * 헤어 체인이 매달리는 **역스케일 피벗**.
   *
   * `head` 노드에는 조형 스케일 S 가 붙어 있다(두신비 × 얼굴 비율). 체인을 그 밑에 바로
   * 달면 두 가지가 깨진다:
   *
   *  1. **rest 위치가 어긋난다.** 리그는 조인트 로컬 이동을 월드 차이로 계산하는데 부모의
   *     S 가 거기 곱해진다 — 두신비 1.5 에서 28cm, 2.5(SD)에서 81cm 어긋나 머리카락이
   *     캐릭터에서 이탈했다. 배포 프리셋에서도 1.5cm 떴다.
   *  2. **회전이 전단·이방성 신축을 받는다.** 리그가 세운 "스케일이 붙은 본은 말단"
   *     불변식을 깨는 경로다(얼굴 비율이 다르면 S 가 비균등하다 — 배포 프리셋 21개 중
   *     18개가 그렇고 최대 1.083배).
   *
   * 피벗은 S⁻¹ 스케일에 이동 0 이다. 스케일로 이동을 감싸면 이동만 남으므로
   * (`S · T(t) · S⁻¹ = T(S·t)`) 피벗 아래는 **선형부가 항등**이 된다 — rest 위치가
   * 정확해지고, 아래에서 일어나는 회전에 S 가 섞이지 않는다. 피벗 자신은 절대 회전하지
   * 않으므로 `head` 는 여전히 전단을 전파하지 않는다.
   */
  const headScale = rig.nodeScale.head ?? [1, 1, 1];
  const hairPivot: StudioVrmExportNode = {
    name: "HairRoot",
    scale: [1 / headScale[0], 1 / headScale[1], 1 / headScale[2]],
    // 고정 앵커(0번)와 각 체인의 첫 조인트가 피벗의 직계 자식이다.
    children: hairRig
      ? [
          firstHairJointNode,
          ...hairRig.chains.map((chain) => firstHairJointNode + chain.jointOffset),
        ]
      : [],
  };

  const nodes: StudioVrmExportNode[] = [
    {
      name: "Armature",
      children: [
        FIRST_BONE_NODE,
        ...humanoid.parts.map((_part, index) => meshNodeIndex(index)),
      ],
    },
    ...buildBoneNodes(rig, hairRig ? [hairPivotNode] : []),
    ...meshNodes,
    ...(hairRig ? [hairPivot, ...hairJointNodes] : []),
  ];

  const meshes: StudioVrmExportMesh[] = humanoid.parts.map((part) => ({
    name: part.meshName,
    primitives: part.primitives,
  }));

  // 표정 이름과 모프 타깃 이름이 1:1이다 — 가중치 1로 같은 이름의 타깃 하나를 잡는다.
  // 프리셋이 아닌 이름은 표정 편집기에서 더한 커스텀 표정이라 `expressions.custom` 으로 나간다.
  const faceNode = meshNodeIndex(humanoid.facePartIndex);
  const preset: Partial<Record<StudioVrmExportExpressionPreset, StudioVrmExportExpression>> = {};
  const custom: Record<string, StudioVrmExportExpression> = {};
  const authoring = readAvatarForgeVrmAuthoring(state);
  const expressionAuthoring: StudioVrmExpressionAuthoring | undefined = authoring?.expressions;
  humanoid.morphTargetNames.forEach((name, index) => {
    const bind = { morphTargetBinds: [{ node: faceNode, index, weight: 1 }] };
    if (isStudioVrmCustomExpressionName(name)) {
      const delta = expressionAuthoring?.custom?.find((entry) => entry.name === name)?.delta ?? {};
      custom[name] = { ...bind, ...studioVrmExpressionOverridePolicy(delta) };
      return;
    }
    const edited = expressionAuthoring?.presets?.[name as StudioVrmEditableExpressionPreset];
    const overrideBlink = strongerStudioVrmBlinkOverride(
      STUDIO_VRM_GENERATE_BLINK_OVERRIDES[name],
      edited ? studioVrmExpressionOverridePolicy(edited).overrideBlink : undefined,
    );
    preset[name as StudioVrmExportExpressionPreset] = {
      ...bind,
      ...(overrideBlink ? { overrideBlink } : {}),
    };
  });

  const firstPerson: StudioVrmExportFirstPersonAnnotation[] = humanoid.parts.map(
    (_part, index) => ({ node: meshNodeIndex(index), type: "auto" }),
  );

  // 썸네일은 이 VRM 의 유일한 이미지다(생성 캐릭터의 재질은 색 값만 쓴다). 그래서 번호가 늘 0 이다.
  const thumbnail = recipe.thumbnail;
  const meta: StudioVrmExportMeta = recipe.exportMeta
    ? { ...recipe.exportMeta, thumbnailImage: undefined }
    : {
        name: label,
        authors: [STUDIO_VRM_GENERATE_GENERATOR],
        version: `generate-${recipe.presetId ?? "custom"}-v${STUDIO_VRM_GENERATE_RECIPE_VERSION}`,
        copyrightInformation: "Generated in ToonStudio Studio",
        avatarPermission: "onlyAuthor",
        commercialUsage: "personalNonProfit",
        creditNotation: "required",
        modification: "allowModification",
      };

  return {
    meta: thumbnail ? { ...meta, thumbnailImage: 0 } : meta,
    ...(thumbnail
      ? { images: [{ name: "Thumbnail", mimeType: thumbnail.mimeType, bytes: thumbnail.bytes }] }
      : {}),
    humanoidBones: humanoidBones(),
    roots: [ARMATURE_NODE],
    nodes,
    meshes,
    skins: [
      {
        joints: [
          ...Array.from({ length: BONE_COUNT }, (_unused, index) => index + FIRST_BONE_NODE),
          ...(hairRig?.joints ?? []).map((_joint, index) => firstHairJointNode + index),
        ],
        skeleton: FIRST_BONE_NODE,
        inverseBindMatrices: [
          ...studioVrmRigInverseBindMatrices(rig),
          ...(hairRig ? studioVrmHairRigInverseBindMatrices(hairRig) : []),
        ],
      },
    ],
    materials: humanoid.materials,
    expressions: { preset, ...(Object.keys(custom).length > 0 ? { custom } : {}) },
    firstPerson,
    lookAt: generatedLookAt(humanoid),
    ...(hairRig
      ? {
          springBone: buildHairSpringBone(hairRig, rig, firstHairJointNode, hairPivotNode, {
            authoring: authoring?.hairSway,
            roleOf: hairSwayRoles(state),
          }),
        }
      : {}),
  };
}

/**
 * 시선 형식의 기본 범위. VRM 1.0 과 three-vrm 이 `expression` 형식에 주는 기본값(90° 에서 가중치 1)과 같다.
 * 30° 를 보면 시선 표정이 1/3 만큼 걸린다.
 */
const GENERATED_LOOK_AT_RANGE = Object.freeze({ inputMaxValue: 90, outputScale: 1 });

/**
 * 생성 캐릭터의 시선. 눈 본 없이 눈동자 모프(lookUp·lookDown·lookLeft·lookRight)로 시선을 옮기므로
 * `expression` 형식이다. 원점은 두 눈동자를 감싼 상자의 중심이다. 얼굴은 head 조형 스케일을 받기 전 좌표로
 * 저작되고 런타임에 head 노드의 스케일을 함께 받으므로, head 조인트와의 차이가 곧 head 로컬 좌표다.
 */
function generatedLookAt(humanoid: StudioVrmHumanoidMesh): StudioVrmExportLookAt {
  const iris = humanoid.parts[humanoid.facePartIndex]?.primitives
    .find((primitive) => primitive.material === STUDIO_VRM_HUMANOID_MATERIALS.iris);
  const head = humanoid.rig.worldRest.head;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const positions = iris?.positions ?? [];
  for (let index = 0; index + 2 < positions.length; index += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], positions[index + axis]);
      max[axis] = Math.max(max[axis], positions[index + axis]);
    }
  }
  // 눈동자가 없는 얼굴(이론상)은 three-vrm 기본 원점(head 위 6cm)을 쓴다.
  const offset = positions.length >= 3
    ? ([0, 1, 2] as const).map((axis) => Math.round(((min[axis] + max[axis]) / 2 - head[axis]) * 1e4) / 1e4)
    : [0, 0.06, 0];
  return {
    type: "expression",
    offsetFromHeadBone: [offset[0], offset[1], offset[2]],
    rangeMapHorizontalInner: GENERATED_LOOK_AT_RANGE,
    rangeMapHorizontalOuter: GENERATED_LOOK_AT_RANGE,
    rangeMapVerticalDown: GENERATED_LOOK_AT_RANGE,
    rangeMapVerticalUp: GENERATED_LOOK_AT_RANGE,
  };
}

/** Headless export used by tests and by the generate MCP host. */
export function exportStudioVrmFromGenerateRecipe(
  recipe: StudioVrmGenerateRecipe,
): Uint8Array<ArrayBuffer> {
  return serializeStudioVrmExport(buildStudioVrmGenerateAuthoringSnapshot(recipe));
}
