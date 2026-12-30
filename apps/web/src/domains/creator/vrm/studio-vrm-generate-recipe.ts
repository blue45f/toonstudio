import { webtoonStylePack, type StudioWebtoonStyleId, type WebtoonEyes } from "./studio-vrm-webtoon-face";
import { paintWebtoonPortrait } from "./studio-vrm-webtoon-materials";
import {
  AVATAR_FORGE_PRESETS,
  createAvatarForgeState,
  sanitizeAvatarForgeState,
  serializeAvatarForgeState,
  type AvatarForgeHairPart,
  type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { buildGeneratedHairParts, FLOWING_BACK_SHELL_IDS } from "./studio-vrm-avatar-forge-hair-layers";
import { avatarForgeAppearanceSignature, carryAvatarForgeVrmAuthoring, readAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { bakeStudioVrmBodyShape, createStudioVrmBakedColliderFactor } from "./studio-vrm-body-shape-bake";
import { studioVrmExportError } from "./studio-vrm-export-error";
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
import { buildStudioVrmGeneratedHairColliders, type StudioVrmColliderRadiusFactor } from "./studio-vrm-generate-hair-colliders";
import {
  applyStudioVrmHairSway,
  resolveStudioVrmHairSwayHitRadiusScale,
  STUDIO_VRM_HAIR_SWAY_GROUPS,
  studioVrmHairSwayGroupForRole,
  type StudioVrmHairSwayAuthoring,
  type StudioVrmHairSwayGroupId,
} from "./studio-vrm-generate-hair-sway";
import { buildStudioVrmSkirtSpringBone, mergeStudioVrmSpringBoneConfigs } from "./studio-vrm-generate-skirt-springs";
import { listStudioVrmSpringChainIssues } from "./studio-vrm-generate-spring-chain";
import {
  studioVrmHairChainStiffnessScale,
  studioVrmHairRigInverseBindMatrices,
  type StudioVrmHairChainKind,
  type StudioVrmHairRig,
} from "./studio-vrm-hair-rig";
import {
  buildStudioVrmHumanoidHairRig,
  buildStudioVrmHumanoidMesh,
  STUDIO_VRM_HUMANOID_MATERIALS,
  STUDIO_VRM_HUMANOID_MESH_VERSION,
  type StudioVrmHumanoidMesh,
} from "./studio-vrm-humanoid-mesh";
import {
  STUDIO_VRM_RIG_BONES,
  STUDIO_VRM_RIG_PARENTS,
  studioVrmRigInverseBindMatrices,
  type StudioVrmRig,
  type StudioVrmRigBone,
} from "./studio-vrm-humanoid-rig";
import { studioVrmSkirtRigInverseBindMatrices } from "./studio-vrm-generate-skirt-rig";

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

export const STUDIO_VRM_GENERATE_RECIPE_VERSION = STUDIO_VRM_HUMANOID_MESH_VERSION;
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
  // 표정과 머리 움직임만 조절했다면 기본 헤어가 있는 외형을 계속 추천한다.
  return avatarForgeAppearanceSignature(serializeAvatarForgeState(state))
    === avatarForgeAppearanceSignature(serializeAvatarForgeState(createAvatarForgeState()));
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
  readonly version: 1 | typeof STUDIO_VRM_GENERATE_RECIPE_VERSION;
  /** 새 캐릭터의 팔레트는 sRGB다. 이 필드가 없는 저장 레시피는 원래 재질 계수를 재현한다. */
  readonly paletteColorSpace?: "srgb";
  /** 새 생성에서 고른 두피·어깨 맞춤만 기록한다. 저장된 레시피의 출력은 변하지 않는다. */
  readonly hairFit?: "scalp";
  readonly webtoonStyle?: StudioWebtoonStyleId;
  readonly webtoonEyes?: WebtoonEyes;
  readonly webtoonIris?: string;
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
  /** 내보내기 폼을 쓰지 않을 때 VRM 에 적을 이름. 화면에 보인 스타일 이름을 넘긴다. 생략하면 `label` 을 쓴다. */
  readonly characterName?: string;
  /** VRM `meta.thumbnailImage` 로 넣을 정사각형 이미지. */
  readonly thumbnail?: Pick<StudioVrmThumbnailImage, "mimeType" | "bytes">;
};

export type StudioVrmGenerateRecipeInput = {
  readonly webtoonStyle?: StudioWebtoonStyleId;
  readonly webtoonEyes?: WebtoonEyes;
  readonly webtoonIris?: string;
  readonly presetId?: string | null;
  readonly state?: unknown;
  readonly allowDefaultPreset?: boolean;
  readonly exportMeta?: StudioVrmExportMeta;
  readonly characterName?: string;
  readonly thumbnail?: Pick<StudioVrmThumbnailImage, "mimeType" | "bytes">;
};

export function resolveStudioVrmGeneratePresetLabel(presetId: string | null): string {
  if (!presetId) return "커스텀 캐릭터";
  return AVATAR_FORGE_PRESETS.find((preset) => preset.id === presetId)?.label ?? "커스텀 캐릭터";
}

export function createStudioVrmGenerateRecipe(
  input: StudioVrmGenerateRecipeInput = {},
  paletteColorSpace?: StudioVrmGenerateRecipe["paletteColorSpace"],
  hairFit?: StudioVrmGenerateRecipe["hairFit"],
): StudioVrmGenerateRecipe {
  const seed = resolveStudioVrmGenerateSeed(input);
  const style = hairFit === "scalp" && paletteColorSpace === "srgb"
    ? webtoonStylePack(input.webtoonStyle, input.webtoonEyes) : undefined;
  return {
    version: STUDIO_VRM_GENERATE_RECIPE_VERSION,
    ...(paletteColorSpace ? { paletteColorSpace } : {}),
    ...(hairFit ? { hairFit } : {}),
    ...(style
      ? {
        webtoonStyle: input.webtoonStyle,
        ...(style.eyes ? { webtoonEyes: style.eyes } : {}),
        ...(typeof input.webtoonIris === "string" && /^#[0-9a-f]{6}$/i.test(input.webtoonIris) ? { webtoonIris: input.webtoonIris } : {}),
      } : {}),
    presetId: seed.presetId,
    label: resolveStudioVrmGeneratePresetLabel(seed.presetId),
    state: seed.state,
    appliedDefaultPresetId: seed.appliedDefaultPresetId,
    ...(input.exportMeta ? { exportMeta: input.exportMeta } : {}),
    ...(input.characterName ? { characterName: input.characterName } : {}),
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
  extraChildren: Readonly<Partial<Record<StudioVrmRigBone, readonly number[]>>> = {},
): StudioVrmExportNode[] {
  const childrenOf = new Map<string, number[]>();
  STUDIO_VRM_RIG_BONES.forEach((bone, index) => {
    const parent = STUDIO_VRM_RIG_PARENTS[bone];
    if (parent === null) return;
    const siblings = childrenOf.get(parent) ?? [];
    siblings.push(index + FIRST_BONE_NODE);
    childrenOf.set(parent, siblings);
  });
  for (const [bone, extra] of Object.entries(extraChildren)) {
    if (extra && extra.length > 0) childrenOf.set(bone, [...(childrenOf.get(bone) ?? []), ...extra]);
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
 * 헤어 스프링과 콜라이더. 콜라이더는 내보내는 마디(본 수로 다시 놓은 체인 포함)에 맞춘다. 다시 놓은 마디는
 * 자동 배치 마디 사이에 놓여, 자동 배치에 맞춘 캡슐 안에서 시작할 수 있다 — 머리가 큰 체형에서는 옆머리
 * 가운데 마디가 위팔 캡슐에 8~9cm 묻혀 첫 프레임에 튀고 25cm 다른 자리에 가라앉았다. 본 수를 정하지
 * 않으면 리그가 기본 배치 그대로라 출력이 이전과 같다.
 */
function buildHairSpringBone(
  hairRig: StudioVrmHairRig,
  rig: StudioVrmRig,
  firstHairNode: number,
  hairPivotNode: number,
  meshVersion: StudioVrmGenerateRecipe["version"],
  sway: {
    readonly authoring?: StudioVrmHairSwayAuthoring;
    readonly roleOf: ReadonlyMap<string, AvatarForgeHairPart["role"]>;
  },
  collider: {
    readonly restHair: StudioVrmHairRig;
    readonly factor: StudioVrmColliderRadiusFactor;
    readonly fitEditedTwinTails: boolean;
  },
): StudioVrmExportSpringBoneConfig {
  const { colliders, colliderGroups, groupsForChain, restSurfaceGap } = buildStudioVrmGeneratedHairColliders(
    collider.restHair,
    rig,
    hairPivotNode,
    boneNodeOf,
    meshVersion,
    collider.factor,
  );
  const originalSurfaceGap = collider.fitEditedTwinTails
    ? buildStudioVrmGeneratedHairColliders(collider.restHair, rig, hairPivotNode, boneNodeOf, meshVersion).restSurfaceGap
    : undefined;
  return {
    colliders,
    colliderGroups,
    springs: hairRig.chains.map((chain) => {
      const group = studioVrmHairSwayGroupForRole(sway.roleOf.get(chain.id));
      // 작가 배율과 그 상한은 본 수 보정(D/2) 전의 자동 값에 건다. 보정한 값에 상한(8)을 걸면 '거의 고정'
      // 같은 단단한 설정에서 본 8 의 앞머리가 자동 배치보다 더 처진다.
      const stiffnessScale = studioVrmHairChainStiffnessScale(chain);
      // 뒤머리는 이미 옷깃과 등을 따라 늘어뜨린 형상이다. 중력으로 같은 처짐을 두 번 주지 않는다.
      const draped = meshVersion === 2 && FLOWING_BACK_SHELL_IDS.has(chain.id);
      const swayed = applyStudioVrmHairSway(
        { stiffness: chain.stiffness / stiffnessScale, gravityPower: chain.gravityPower * (draped ? 0.02 : 1), dragForce: chain.dragForce },
        sway.authoring,
        group,
        chain.id,
      );
      const tuning = stiffnessScale === 1 ? swayed : { ...swayed, stiffness: swayed.stiffness * stiffnessScale };
      const reach = resolveStudioVrmHairSwayHitRadiusScale(sway.authoring, group, chain.id);
      // 충돌 반경 배율. three-vrm 은 마디 i 의 반경으로 마디 i+1 위치를 판정하므로 그 위치의 정지 여유가
      // 키울 수 있는 상한이다 — 넘기면 가만히 있어도 첫 프레임부터 밀려난다. 콜라이더는 배율 전 반경으로
      // 맞췄으므로 그대로 두고, 이미 닿아 있는 마디는 원래 굵기에 머문다. 마지막 마디의 반경은 쓰이지 않는다.
      const originalTailGap = chain.id === "twin-left" || chain.id === "twin-right" ? originalSurfaceGap : undefined;
      const shapedRadius = (radius: number, gap: number) => reach <= 1 ? radius * reach : Math.max(radius, Math.min(radius * reach, gap));
      const hitRadiusOf = (index: number): number => {
        const radius = chain.joints[index]?.hitRadius ?? 0;
        const next = chain.joints[index + 1];
        if (!next) return radius;
        const originalTail = collider.restHair.joints[chain.jointOffset + index + 1]?.worldRest;
        if (originalTailGap && originalTail) {
          // 편집 화면의 마디는 중립 위치에 있고, 내보낸 마디는 구운 살갗을 따라 이동한다.
          // 원래 겹치지 않은 가닥은 양쪽 위치 모두에서 팔 바깥에 남는 굵기로 제한한다.
          const originalGap = originalTailGap(chain.id, originalTail);
          const authored = shapedRadius(radius, originalGap);
          if (originalGap >= authored) {
            const liveGap = restSurfaceGap(chain.id, originalTail);
            const bakedGap = restSurfaceGap(chain.id, next.worldRest);
            if (liveGap >= 0 && bakedGap >= 0) return Math.min(authored, liveGap, bakedGap);
          }
        }
        return reach <= 1 ? radius * reach : shapedRadius(radius, restSurfaceGap(chain.id, next.worldRest));
      };
      return {
        name: `Hair_${chain.id}`,
        colliderGroups: groupsForChain(chain.id),
        joints: chain.joints.map((_joint, index) => ({
          node: firstHairNode + chain.jointOffset + index,
          hitRadius: hitRadiusOf(index),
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
  return new Map(buildGeneratedHairParts(state).map((part) => [part.id, part.role]));
}

function hairSwayRoles(state: AvatarForgeState): ReadonlyMap<string, AvatarForgeHairPart["role"]> {
  return readAvatarForgeVrmAuthoring(state)?.hairSway ? hairPartRoles(state) : new Map();
}

export type StudioVrmGenerateHairSwayChain = {
  /** 헤어 리그 체인 id. 가닥별 배율의 키다. */
  readonly id: string;
  readonly group: StudioVrmHairSwayGroupId;
  /** 땋은 머리는 구슬 하나에 본이 하나라 본 수를 받지 않는다. */
  readonly kind: StudioVrmHairChainKind;
  /** 같은 묶음 안에서 화면 왼쪽(아바타의 오른쪽, -X)부터 센 1 기반 번호. */
  readonly order: number;
};

/** 이 조형 상태로 만든 VRM 의 스프링 체인(흔들리는 가닥) 목록. 묶음 순서, 묶음 안에서는 화면 왼쪽부터. */
export function listStudioVrmGenerateHairSwayChains(state: AvatarForgeState, scalpFit = false): readonly StudioVrmGenerateHairSwayChain[] {
  const chains = buildStudioVrmHumanoidHairRig(state, scalpFit)?.chains ?? [];
  const roleOf = hairPartRoles(state);
  const rows = chains.map((chain) => ({
    id: chain.id,
    group: studioVrmHairSwayGroupForRole(roleOf.get(chain.id)),
    kind: chain.kind,
    rootX: chain.joints[0]?.worldRest[0] ?? 0,
  }));
  const groupRank = new Map(STUDIO_VRM_HAIR_SWAY_GROUPS.map((group, index) => [group.id, index]));
  rows.sort((left, right) =>
    (groupRank.get(left.group) ?? 0) - (groupRank.get(right.group) ?? 0)
    || left.rootX - right.rootX
    || left.id.localeCompare(right.id, "en"));
  const counts = new Map<StudioVrmHairSwayGroupId, number>();
  return rows.map(({ id, group, kind }) => {
    const order = (counts.get(group) ?? 0) + 1;
    counts.set(group, order);
    return { id, group, kind, order };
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
  // 관절 비율처럼 둘레도 여기서 굽는다. 다시 연 모델은 중립 조형 상태로 시작하므로 두 번 적용되지 않는다.
  const style = recipe.version === 2 && recipe.hairFit === "scalp" && recipe.paletteColorSpace === "srgb"
    ? webtoonStylePack(recipe.webtoonStyle, recipe.webtoonEyes) : undefined;
  const restMesh = buildStudioVrmHumanoidMesh(
    state, recipe.version, recipe.version === 1 ? undefined : recipe.paletteColorSpace,
    recipe.version === 2 && recipe.hairFit === "scalp", style,
  );
  const humanoid = bakeStudioVrmBodyShape(restMesh, state.proportions.bodyShape);
  const rig = humanoid.rig;
  // v2부터는 런타임처럼 중립 헤어에 맞춘 콜라이더 반경에 체형 둘레를 적용한다.
  const colliderFactor = createStudioVrmBakedColliderFactor(rig, state.proportions.bodyShape);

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

  // 치마 조인트는 헤어 노드 뒤에 붙이고 체인 뿌리는 `hips` 의 자식이다(본 노드에는 회전·스케일이 없어 로컬 이동이
  // 곧 월드 차이다). 체인 안에서는 다음 조인트가 자식이고 끝 마디는 자식이 없다.
  const skirtRig = humanoid.skirtRig;
  const firstSkirtNode = hairPivotNode + (hairRig ? 1 + hairRig.joints.length : 0);
  const skirtJointNodes: StudioVrmExportNode[] = (skirtRig?.chains ?? []).flatMap((chain) =>
    chain.joints.map((joint, index) => ({
      name: joint.name,
      translation: joint.localTranslation,
      ...(index < chain.joints.length - 1 ? { children: [firstSkirtNode + chain.jointOffset + index + 1] } : {}),
    } satisfies StudioVrmExportNode)));

  // Skinned meshes inherit their bones' transforms. Keep them at the scene root on new exports.
  const skinnedNodes = humanoid.parts.map((_part, index) => meshNodeIndex(index));
  const nodes: StudioVrmExportNode[] = [
    {
      name: "Armature",
      children: style ? [FIRST_BONE_NODE] : [FIRST_BONE_NODE, ...skinnedNodes],
    },
    ...buildBoneNodes(rig, {
      head: hairRig ? [hairPivotNode] : [],
      hips: (skirtRig?.chains ?? []).map((chain) => firstSkirtNode + chain.jointOffset),
    }),
    ...meshNodes,
    ...(hairRig ? [hairPivot, ...hairJointNodes] : []),
    ...skirtJointNodes,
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

  // 썸네일이 있으면 첫 번째 이미지로 예약하고 웹툰 재질의 텍스처를 그 뒤에 추가한다.
  const thumbnail = recipe.thumbnail;
  const meta: StudioVrmExportMeta = recipe.exportMeta
    ? { ...recipe.exportMeta, thumbnailImage: undefined }
    : {
        name: recipe.characterName ?? label,
        authors: [STUDIO_VRM_GENERATE_GENERATOR],
        version: `generate-${recipe.presetId ?? "custom"}-v${recipe.version}`,
        copyrightInformation: "Generated in ToonStudio Studio",
        avatarPermission: "onlyAuthor",
        commercialUsage: "personalNonProfit",
        creditNotation: "required",
        modification: "allowModification",
      };

  const snapshot: StudioVrmExportSceneSnapshot = {
    meta: thumbnail ? { ...meta, thumbnailImage: 0 } : meta,
    ...(thumbnail
      ? { images: [{ name: "Thumbnail", mimeType: thumbnail.mimeType, bytes: thumbnail.bytes }] }
      : {}),
    humanoidBones: humanoidBones(),
    roots: style ? [ARMATURE_NODE, ...skinnedNodes] : [ARMATURE_NODE],
    nodes,
    meshes,
    skins: [
      {
        joints: [
          ...Array.from({ length: BONE_COUNT }, (_unused, index) => index + FIRST_BONE_NODE),
          ...(hairRig?.joints ?? []).map((_joint, index) => firstHairJointNode + index),
          ...(skirtRig?.joints ?? []).map((_joint, index) => firstSkirtNode + index),
        ],
        skeleton: FIRST_BONE_NODE,
        inverseBindMatrices: [
          ...studioVrmRigInverseBindMatrices(rig),
          ...(hairRig ? studioVrmHairRigInverseBindMatrices(hairRig) : []),
          ...(skirtRig ? studioVrmSkirtRigInverseBindMatrices(skirtRig) : []),
        ],
      },
    ],
    materials: humanoid.materials,
    expressions: { preset, ...(Object.keys(custom).length > 0 ? { custom } : {}) },
    firstPerson,
    lookAt: generatedLookAt(humanoid),
    ...withSpringBone(mergeStudioVrmSpringBoneConfigs(
      hairRig
        ? buildHairSpringBone(hairRig, rig, firstHairJointNode, hairPivotNode, recipe.version, {
          authoring: authoring?.hairSway,
          roleOf: hairSwayRoles(state),
        }, {
          restHair: recipe.version === 1 ? hairRig : restMesh.hairRig ?? hairRig,
          factor: colliderFactor,
          fitEditedTwinTails: recipe.version === 2 && state.hair.style === "twintail" && !!state.proportions.bodyShape,
        })
        : undefined,
      skirtRig ? buildStudioVrmSkirtSpringBone(skirtRig, rig, firstSkirtNode, boneNodeOf, colliderFactor) : undefined,
    )),
  };
  return style ? paintWebtoonPortrait(snapshot, state, style, recipe.webtoonIris) : snapshot;
}

/** 리그 본의 glTF 노드 번호. */
function boneNodeOf(bone: StudioVrmRigBone): number {
  return STUDIO_VRM_RIG_BONES.indexOf(bone) + FIRST_BONE_NODE;
}

function withSpringBone(springBone: StudioVrmExportSpringBoneConfig | undefined): { springBone?: StudioVrmExportSpringBoneConfig } {
  return springBone ? { springBone } : {};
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
  const snapshot = buildStudioVrmGenerateAuthoringSnapshot(recipe);
  // 스프링 체인 구조는 값 검증이 보지 않는다. 헤어·의상 체인이 곧은 사슬이고 서로 노드를 나누지 않는지 본다.
  const issues = listStudioVrmSpringChainIssues(snapshot);
  if (issues.length > 0) throw studioVrmExportError("spring-bone-invalid", { issues });
  return serializeStudioVrmExport(snapshot);
}
