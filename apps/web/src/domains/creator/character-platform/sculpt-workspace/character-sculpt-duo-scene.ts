/** 원고 인물의 자세와 새 3D 배경에 배치할 상대역을 한 구성으로 묶는다. */
import { studioManuscriptPortraitUrl } from "../../catalog/studio-manuscript-portrait";
import { STUDIO_VRM_HERO_MANUSCRIPT_SAMPLES } from "../../vrm/studio-vrm-hero-catalog-entries";
import { isStudioVrmProductionCatalogEntry } from "../../vrm/studio-vrm-production-catalog";

import type { StudioCharacterStageCast } from "../../contracts/studio-character-stage-cast";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

export type DuoSceneGenre = "romance" | "action" | "school" | "office" | "fantasy";

export interface DuoActorPlacement {
  readonly id: string;
  readonly labelKo: string;
  readonly role: "primary" | "partner" | "support";
  /** 모델 에셋 ID. 주연은 현재 작업실에 열린 원고 인물을 가리킨다. */
  readonly modelId: string;
  /** 월드 좌표 오프셋 (m) */
  readonly position: readonly [number, number, number];
  /** Y축 회전 (rad) */
  readonly rotationY: number;
  /** 적용 포즈 프리셋 ID */
  readonly poseId: string;
}

export interface CharacterShaperDuoPosePack {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly genre: DuoSceneGenre;
  readonly guestFocus?: "lead";
  /** 권장 카메라 프리셋 ID */
  readonly recommendedCameraId: string;
  /** 두 캐릭터 간 기본 간격 (m) */
  readonly defaultSpacingMeters: number;
  /** 2인 또는 3인(군상) 배치 */
  readonly actors: readonly DuoActorPlacement[];
}

const trio = {
  id: "ensemble:trio-hero-formation",
  labelKo: "세 사람", labelEn: "Group of three",
  summaryKo: "표지·오프닝 컷용 주연 1인 + 좌우 조연 2인 삼각 구도",
  genre: "fantasy",
  recommendedCameraId: "fullBody",
  defaultSpacingMeters: 0.95,
  actors: [
    { id: "lead-a", labelKo: "센터 주연", role: "primary", modelId: "active", position: [0, 0, 0.25], rotationY: 0, poseId: "xp_hands_on_hips", expressionId: "happy" },
    { id: "lead-b", labelKo: "좌측 동료", role: "partner", modelId: "ts-vrm-hero-v1-romance-female", position: [-0.95, 0, -0.25], rotationY: 0.22, poseId: "relaxed-stand", expressionId: "smile" },
    { id: "lead-c", labelKo: "우측 동료", role: "support", modelId: "ts-vrm-hero-v1-action-hunter", position: [0.95, 0, -0.25], rotationY: -0.22, poseId: "contrapposto-idle", expressionId: "serious" },
  ],
} as const;

function faceLead(actors: readonly DuoActorPlacement[]) {
  const [lead] = actors;
  if (!lead) return actors;
  // 좌우 반전과 간격을 적용한 뒤 몸이 수평 회전의 65%를 맡는다. 나머지는 장면에서 실제 눈높이에 맞춘다.
  return actors.map(actor => actor === lead ? actor : {
    ...actor, poseId: "relaxed-stand",
    rotationY: Math.atan2(lead.position[0] - actor.position[0], lead.position[2] - actor.position[2]) * 0.65,
  });
}

export const CHARACTER_SHAPER_DUO_POSE_PACKS: readonly CharacterShaperDuoPosePack[] = Object.freeze([
  {
    id: "duo:romance-eye-contact",
    labelKo: "눈 맞춤", labelEn: "Eye contact",
    summaryKo: "키 차이를 살려 마주 보는 로맨스 웹툰 클로즈업 2인 구도",
    genre: "romance",
    recommendedCameraId: "bust",
    defaultSpacingMeters: 0.62,
    actors: [
      { id: "lead-a", labelKo: "주연 A", role: "primary", modelId: "active", position: [-0.31, 0, 0], rotationY: Math.PI * 0.44, poseId: "ni_weight_left", expressionId: "smile" },
      { id: "lead-b", labelKo: "상대역 B", role: "partner", modelId: "ts-vrm-hero-v1-romance-female", position: [0.31, 0, 0.04], rotationY: -Math.PI * 0.46, poseId: "contrapposto-idle", expressionId: "shy" },
    ],
  },
  {
    id: "duo:action-blade-clash",
    labelKo: "맞서기", labelEn: "Face-off",
    summaryKo: "대각선 동세로 서로를 겨누는 액션·판타지 2인 대결 구도",
    genre: "action",
    recommendedCameraId: "fullBody",
    defaultSpacingMeters: 1.25,
    actors: [
      { id: "lead-a", labelKo: "주연 A", role: "primary", modelId: "active", position: [-0.625, 0, 0.1], rotationY: Math.PI * 0.38, poseId: "xp_guard_up", expressionId: "angry" },
      { id: "lead-b", labelKo: "라이벌 B", role: "partner", modelId: "ts-vrm-hero-v1-action-hunter", position: [0.625, 0, -0.1], rotationY: -Math.PI * 0.62, poseId: "confident-crossed", expressionId: "serious" },
    ],
  },
  {
    id: "duo:school-hallway-walk",
    labelKo: "복도에서", labelEn: "In the hall",
    summaryKo: "등하굣길·복도 대화를 자연스럽게 담는 2인 나란한 보행 구도",
    genre: "school",
    recommendedCameraId: "fullBody",
    defaultSpacingMeters: 0.78,
    actors: [
      { id: "lead-a", labelKo: "주연 A", role: "primary", modelId: "active", position: [-0.39, 0, 0], rotationY: 0.14, poseId: "ni_open_easy", expressionId: "happy" },
      { id: "lead-b", labelKo: "친구 B", role: "partner", modelId: "ts-vrm-hero-v1-academy-male", position: [0.39, 0, -0.06], rotationY: -0.18, poseId: "walk-forward", expressionId: "smile" },
    ],
  },
  {
    id: "duo:office-briefing",
    labelKo: "업무 설명", labelEn: "Briefing",
    summaryKo: "현대 직장물에서 태블릿·서류를 두고 대화하는 2인 비즈니스 구도",
    genre: "office",
    recommendedCameraId: "bust",
    defaultSpacingMeters: 0.88,
    actors: [
      { id: "lead-a", labelKo: "팀장 A", role: "primary", modelId: "active", position: [-0.44, 0, 0], rotationY: Math.PI * 0.28, poseId: "xp_present", expressionId: "neutral" },
      { id: "lead-b", labelKo: "동료 B", role: "partner", modelId: "ts-vrm-hero-v1-romance-male", position: [0.44, 0, 0.05], rotationY: -Math.PI * 0.32, poseId: "relaxed-stand", expressionId: "smile" },
    ],
  },
  {
    id: "duo:back-to-back-trust",
    labelKo: "등 맞대기", labelEn: "Back to back",
    summaryKo: "포위전·버디물에서 서로의 등을 지키는 카리스마 2인 구도",
    genre: "action",
    recommendedCameraId: "fullBody",
    defaultSpacingMeters: 0.48,
    actors: [
      { id: "lead-a", labelKo: "주연 A", role: "primary", modelId: "active", position: [-0.24, 0, 0.08], rotationY: -Math.PI * 0.18, poseId: "xp_one_hand_hip", expressionId: "serious" },
      { id: "lead-b", labelKo: "파트너 B", role: "partner", modelId: "ts-vrm-hero-v1-rofan-empress", position: [0.24, 0, -0.08], rotationY: Math.PI * 0.82, poseId: "confident-crossed", expressionId: "confident" },
    ],
  },
  {
    id: "duo:rescue-support",
    labelKo: "손 내밀기", labelEn: "Reaching out",
    summaryKo: "다친 상대역을 부축하거나 끌어올리는 감정선 강조 2인 포즈",
    genre: "romance",
    recommendedCameraId: "bust",
    defaultSpacingMeters: 0.56,
    actors: [
      { id: "lead-a", labelKo: "구출자 A", role: "primary", modelId: "active", position: [-0.28, 0, 0], rotationY: Math.PI * 0.25, poseId: "xp_present", expressionId: "worried" },
      { id: "lead-b", labelKo: "상대역 B", role: "partner", modelId: "ts-vrm-hero-v1-romance-female", position: [0.28, 0, 0.08], rotationY: -Math.PI * 0.22, poseId: "surprised-step-back", expressionId: "surprised" },
    ],
  },
  {
    id: "duo:rofan-tea-parlor",
    labelKo: "마주 앉기", labelEn: "Tea for two",
    summaryKo: "응접실 테이블을 사이에 두고 대화하는 로맨스 판타지 2인 구도",
    genre: "fantasy",
    recommendedCameraId: "bust",
    defaultSpacingMeters: 1.46,
    actors: [
      { id: "lead-a", labelKo: "영애 A", role: "primary", modelId: "active", position: [-0.73, 0, 0], rotationY: Math.PI * 0.42, poseId: "xp_chair_sit", expressionId: "smile" },
      { id: "lead-b", labelKo: "공작 B", role: "partner", modelId: "ts-vrm-hero-v1-rofan-duke", position: [0.73, 0, 0], rotationY: -Math.PI * 0.42, poseId: "chair-seated", expressionId: "neutral" },
    ],
  },
  trio,
  {
    ...trio, id: "ensemble:trio-lead-focus", guestFocus: "lead",
    labelKo: "주연 보기", labelEn: "Face the lead",
    summaryKo: "양옆의 두 사람이 주연을 바라보는 대화 구도",
    actors: faceLead(trio.actors),
  },
]);

export interface CharacterShaperDuoSceneState {
  readonly enabled: boolean;
  readonly activePackId: string;
  /** 주연과 상대역 사이 간격 (0.35m .. 2m) */
  readonly spacingMeters: number;
  /** 주연/상대역 위치 좌우 교체 */
  readonly swapped: boolean;
  /** 2인 기본 또는 3인 군상 */
  readonly actorCount: 2 | 3;
  /** 상대역 캐릭터 모델 프리셋 ID */
  readonly leadModelId?: string;
  readonly partnerModelId: string;
  readonly supportModelId?: string;
  readonly keepCast?: boolean;
}

export const DUO_PARTNER_MODEL_OPTIONS = STUDIO_VRM_HERO_MANUSCRIPT_SAMPLES
  .filter(({ id }) => isStudioVrmProductionCatalogEntry(id))
  .map(({ id, name }) => ({ id, labelKo: name, thumbnailUrl: studioManuscriptPortraitUrl(id) }));

function suggestPartner(pack: CharacterShaperDuoPosePack, lead?: string) {
  const preferred = pack.actors[1]?.modelId;
  if (preferred && preferred !== lead) return preferred;
  return DUO_PARTNER_MODEL_OPTIONS.find(item => item.id !== lead && item.id !== pack.actors[2]?.modelId)?.id
    ?? "ts-vrm-hero-v1-romance-male";
}

export function createDefaultDuoSceneState(leadModelId?: string): CharacterShaperDuoSceneState {
  const first = CHARACTER_SHAPER_DUO_POSE_PACKS[0]!;
  return Object.freeze({
    enabled: false,
    activePackId: first.id,
    spacingMeters: first.defaultSpacingMeters,
    swapped: false,
    actorCount: 2,
    leadModelId,
    partnerModelId: suggestPartner(first, leadModelId),
  });
}

export function getDuoPosePackById(id: string): CharacterShaperDuoPosePack {
  return CHARACTER_SHAPER_DUO_POSE_PACKS.find((pack) => pack.id === id) ?? CHARACTER_SHAPER_DUO_POSE_PACKS[0]!;
}

/** 인물을 직접 고르면 배치만 교체한다. 조연은 두 사람 구도로 돌아가도 같은 편집 안에서 기억한다. */
export function castForPosePack(
  current: CharacterShaperDuoSceneState,
  pack: CharacterShaperDuoPosePack,
  count: 2 | 3 = pack.actors.length === 3 ? 3 : current.actorCount,
): CharacterShaperDuoSceneState {
  // 추천할 때만 주연과 같은 모델을 제외한다. 같은 얼굴로 두 배역을 맡기는 직접 선택은 허용한다.
  const partnerModelId = current.keepCast ? current.partnerModelId : suggestPartner(pack, current.leadModelId);
  const choices = [
    pack.actors[2]?.modelId,
    "ts-vrm-hero-v1-action-hunter",
    ...DUO_PARTNER_MODEL_OPTIONS.map(option => option.id),
  ];
  const supportModelId = current.keepCast && current.supportModelId && current.supportModelId !== partnerModelId
    ? current.supportModelId
    : choices.find(id => id && id !== partnerModelId && id !== current.leadModelId);
  return {
    ...current, activePackId: pack.id, actorCount: count, spacingMeters: pack.defaultSpacingMeters,
    partnerModelId, supportModelId,
  };
}

export function changeCastSize(state: CharacterShaperDuoSceneState, count: 2 | 3) {
  if (count === state.actorCount) return state;
  const pack = getDuoPosePackById(state.activePackId);
  if (count === 2 && pack.actors.length === 3) return castForPosePack(state, CHARACTER_SHAPER_DUO_POSE_PACKS[0]!, count);
  const group = CHARACTER_SHAPER_DUO_POSE_PACKS.find(item => item.actors.length === 3);
  if (count === 3 && group && pack === CHARACTER_SHAPER_DUO_POSE_PACKS[0]) return castForPosePack(state, group);
  return { ...castForPosePack(state, pack, count), spacingMeters: state.spacingMeters };
}

export function resolveDuoSceneActors(state: CharacterShaperDuoSceneState): readonly DuoActorPlacement[] {
  const pack = getDuoPosePackById(state.activePackId);
  const spacing = Number.isFinite(state.spacingMeters) ? Math.min(2, Math.max(0.35, state.spacingMeters)) : pack.defaultSpacingMeters;
  const ratio = spacing / pack.defaultSpacingMeters;
  const swapSign = state.swapped ? -1 : 1;

  const baseActors = pack.actors.map((actor, index) => ({
    ...actor,
    modelId: index === 1 ? state.partnerModelId : index === 2 ? state.supportModelId ?? actor.modelId : actor.modelId,
    position: [
      Number((actor.position[0] * ratio * swapSign).toFixed(3)),
      actor.position[1],
      actor.position[2],
    ] as const,
    rotationY: Number((actor.rotationY * swapSign).toFixed(4)),
  }));

  if (state.actorCount === 3 && baseActors.length < 3) {
    baseActors.push({
      id: "support-c",
      labelKo: "조연 C",
      role: "support",
      modelId: state.supportModelId ?? "ts-vrm-hero-v1-academy-male",
      position: [Number((spacing * 0.9 * swapSign).toFixed(3)), 0, -0.75],
      rotationY: Number((-0.25 * swapSign).toFixed(4)),
      poseId: "relaxed-stand",
    });
  }
  return Object.freeze(pack.guestFocus ? faceLead(baseActors) : baseActors);
}

export function buildCharacterStageCast(state: CharacterShaperDuoSceneState): StudioCharacterStageCast | undefined {
  if (!state.enabled) return;
  const [primary, ...others] = resolveDuoSceneActors(state);
  if (!primary || !others.length) return;
  return {
    lead: { position: primary.position, rotationY: primary.rotationY },
    ...(getDuoPosePackById(state.activePackId).guestFocus && { guestFocus: "lead" as const }),
    guests: others.map(({ modelId, position, rotationY, poseId }) => ({ modelId, position, rotationY, poseId })),
  };
}

/**
 * 선택한 2인 상호작용 포즈 팩의 주연 회전·포즈·카메라를 독립 포저에서 적용한다.
 */
export function applyDuoPosePackToPrimaryHost(
  host: StudioVrmPoserHost,
  state: CharacterShaperDuoSceneState,
): { readonly primaryActor: DuoActorPlacement; readonly partnerCount: number } {
  const actors = resolveDuoSceneActors(state);
  const primary = actors[0]!;
  const pack = getDuoPosePackById(state.activePackId);

  if (typeof host.setBodyRotation === "function") {
    host.setBodyRotation(primary.rotationY);
  }
  if (typeof host.handlePoseSelect === "function") {
    host.handlePoseSelect(primary.poseId);
  }
  if (typeof host.setActiveCameraId === "function" && pack.recommendedCameraId) {
    host.setActiveCameraId(pack.recommendedCameraId);
  }
  return Object.freeze({
    primaryActor: primary,
    partnerCount: Math.max(0, actors.length - 1),
  });
}
