/** 부품의 예상 고정 위치와 작업 순서를 정한다. 실제 모델을 등록하거나 외부 작업을 실행하지 않는다. */
import type {
  CharacterCanonicalPartDescriptor,
  CharacterCanonicalPartSlot,
  CharacterSemanticPart,
  CharacterTopologyFamily,
} from "../character-platform/assets/character-canonical-manifest";
import type {
  StudioAsset3dCharacterLabModularItem,
  StudioAsset3dCharacterLabSlot,
} from "./studio-asset3d-character-lab-diorama-catalog";

export type StudioAsset3d12ViewAngle =
  | "front"
  | "right"
  | "back"
  | "left"
  | "top"
  | "bottom"
  | "front2"
  | "right2"
  | "back2"
  | "left2"
  | "top2"
  | "bottom2";

export type StudioAsset3d12ViewMapFamily = "mvImages" | "mvAlbedo" | "mvOrm";

export const STUDIO_ASSET3D_12VIEW_CAMERA_RING: readonly StudioAsset3d12ViewAngle[] = Object.freeze([
  "front",
  "right",
  "back",
  "left",
  "top",
  "bottom",
  "front2",
  "right2",
  "back2",
  "left2",
  "top2",
  "bottom2",
]);

export interface StudioAsset3d12ViewInspectionResult {
  readonly angle: StudioAsset3d12ViewAngle;
  readonly mapFamily: StudioAsset3d12ViewMapFamily;
  readonly ringIndex: number;
  readonly isSecondaryElevationRing: boolean;
  readonly pipelineStageKey:
    | "pipeline:multiview-generator"
    | "pipeline:diffuse-to-albedo"
    | "pipeline:orm-multiview-generator";
}

export function planAsset3dTextureView(input: {
  readonly angle: StudioAsset3d12ViewAngle;
  readonly mapFamily: StudioAsset3d12ViewMapFamily;
}): StudioAsset3d12ViewInspectionResult {
  const ringIndex = STUDIO_ASSET3D_12VIEW_CAMERA_RING.indexOf(input.angle);
  const stageByFamily: Record<
    StudioAsset3d12ViewMapFamily,
    StudioAsset3d12ViewInspectionResult["pipelineStageKey"]
  > = {
    mvImages: "pipeline:multiview-generator",
    mvAlbedo: "pipeline:diffuse-to-albedo",
    mvOrm: "pipeline:orm-multiview-generator",
  };

  return {
    angle: input.angle,
    mapFamily: input.mapFamily,
    ringIndex,
    isSecondaryElevationRing: input.angle.endsWith("2"),
    pipelineStageKey: stageByFamily[input.mapFamily],
  };
}

export interface StudioAsset3dPreparationPlan {
  readonly id: string;
  readonly assetId: string;
  readonly operation: "PBR" | "AI_UNWRAP" | "REMESH";
  readonly topology?: "quad" | "tri";
  readonly polygonCount?: number;
  readonly labelKo: string;
}

export const STUDIO_ASSET3D_PREPARATION_PLANS: readonly StudioAsset3dPreparationPlan[] =
  Object.freeze([
    { id: "char_student_council_president:PBR", assetId: "char_student_council_president", operation: "PBR", labelKo: "학생회장 PBR 재질 분리" },
    { id: "char_student_council_president:AI_UNWRAP", assetId: "char_student_council_president", operation: "AI_UNWRAP", labelKo: "학생회장 AI UV 언랩" },
    { id: "char_student_council_president:REMESH:quad", assetId: "char_student_council_president", operation: "REMESH", topology: "quad", polygonCount: 15000, labelKo: "학생회장 쿼드 리메시 15K" },
    { id: "char_student_council_president:REMESH:tri", assetId: "char_student_council_president", operation: "REMESH", topology: "tri", polygonCount: 20000, labelKo: "학생회장 트라이 리메시 20K" },
    { id: "diorama_school_hallway:REMESH:quad", assetId: "diorama_school_hallway", operation: "REMESH", topology: "quad", polygonCount: 25000, labelKo: "학교 복도 디오라마 쿼드 리메시 25K" },
    { id: "diorama_school_hallway:PBR", assetId: "diorama_school_hallway", operation: "PBR", labelKo: "학교 복도 디오라마 PBR 분리" },
    { id: "diorama_school_hallway:AI_UNWRAP", assetId: "diorama_school_hallway", operation: "AI_UNWRAP", labelKo: "학교 복도 디오라마 AI UV 언랩" },
    { id: "diorama_modern_cafe:PBR", assetId: "diorama_modern_cafe", operation: "PBR", labelKo: "모던 카페 디오라마 PBR 분리" },
    { id: "diorama_joseon_palace_hall:PBR", assetId: "diorama_joseon_palace_hall", operation: "PBR", labelKo: "조선 궁궐 근정전 PBR 분리" },
    { id: "prop_school_desk_chair:REMESH:quad", assetId: "prop_school_desk_chair", operation: "REMESH", topology: "quad", polygonCount: 10000, labelKo: "학교 책걸상 소품 쿼드 리메시 10K" },
    { id: "prop_pojangmacha_cart:PBR", assetId: "prop_pojangmacha_cart", operation: "PBR", labelKo: "포장마차 리어카 소품 PBR 분리" },
  ]);

export type StudioAsset3dPointPolicyCategory = "task" | "instant" | "pipeline";

export interface StudioAsset3dPointPolicyEntry {
  readonly targetKey: string;
  readonly category: StudioAsset3dPointPolicyCategory;
  readonly parallelConstrained: boolean;
  readonly labelKo: string;
}

export const STUDIO_ASSET3D_MAX_PARALLEL_STUDIO_TASKS = 30 as const;

export const STUDIO_ASSET3D_POINT_POLICIES: readonly StudioAsset3dPointPolicyEntry[] = Object.freeze([
  { targetKey: "task:GENERATE_TEXTURED_MESH", category: "task", parallelConstrained: true, labelKo: "텍스처 3D 메시 생성" },
  { targetKey: "task:GENERATE_MESH", category: "task", parallelConstrained: true, labelKo: "화이트박스 3D 메시 생성" },
  { targetKey: "task:GENERATE_TEXTURE", category: "task", parallelConstrained: true, labelKo: "PBR 텍스처 단독 생성" },
  { targetKey: "task:UPDATE_MESH", category: "task", parallelConstrained: true, labelKo: "파츠 로컬 에디팅 메시 재생성" },
  { targetKey: "task:UPDATE_TEXTURE", category: "task", parallelConstrained: true, labelKo: "파츠 로컬 에디팅 텍스처 재생성" },
  { targetKey: "task:AI_RIG", category: "task", parallelConstrained: true, labelKo: "AI 자동 리깅" },
  { targetKey: "task:ANIMATE", category: "task", parallelConstrained: true, labelKo: "모션 리타겟팅" },
  { targetKey: "task:REMESH", category: "task", parallelConstrained: true, labelKo: "쿼드/트라이 리메시" },
  { targetKey: "task:PBR", category: "task", parallelConstrained: true, labelKo: "PBR 재질 분리" },
  { targetKey: "task:AI_UNWRAP", category: "task", parallelConstrained: true, labelKo: "AI UV 언랩" },
  { targetKey: "task:GENERATE_MULTIVIEW_INPUT", category: "task", parallelConstrained: false, labelKo: "4-View 턴어라운드 생성" },
  { targetKey: "task:GENERATE_IMAGE", category: "task", parallelConstrained: false, labelKo: "2D 레퍼런스 이미지 생성 V1" },
  { targetKey: "task:GENERATE_IMAGE_V2", category: "task", parallelConstrained: false, labelKo: "고속 2D 이미지 생성 V2" },
  { targetKey: "task:GENERATE_TEXT", category: "task", parallelConstrained: false, labelKo: "프롬프트 확장 LLM 생성" },
  { targetKey: "instant:VIBE_WORLD_IMAGE_GENERATION", category: "instant", parallelConstrained: false, labelKo: "Vibe World 씬 컨셉 이미지 생성" },
  { targetKey: "instant:VIBE_WORLD_COARSE_MESH", category: "instant", parallelConstrained: false, labelKo: "Vibe World 고속 코어스 3D 메시" },
  { targetKey: "instant:VIBE_WORLD_AI_RENDER", category: "instant", parallelConstrained: false, labelKo: "Vibe World AI 신경망 씬 렌더" },
  { targetKey: "pipeline:background-remover", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 배경 제거" },
  { targetKey: "pipeline:image-generator", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 이미지 생성기" },
  { targetKey: "pipeline:mesh-generator", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 형상 메시 생성기" },
  { targetKey: "pipeline:remesh", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 토폴로지 리메시" },
  { targetKey: "pipeline:multiview-generator", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 12-View 멀티뷰 생성" },
  { targetKey: "pipeline:texture-mapper", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 UV 텍스처 베이커" },
  { targetKey: "pipeline:thumbnail-generator", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 썸네일 렌더러" },
  { targetKey: "pipeline:diffuse-to-albedo", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 디퓨즈→알베도 디라이팅" },
  { targetKey: "pipeline:orm-multiview-generator", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 12-View ORM 생성기" },
  { targetKey: "pipeline:obj-to-glb", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 OBJ→GLB 변환" },
  { targetKey: "pipeline:glb-to-obj", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 GLB→OBJ 변환" },
  { targetKey: "pipeline:glb-to-fbx", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 GLB→FBX 변환" },
  { targetKey: "pipeline:fbx-to-glb", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 FBX→GLB 변환" },
  { targetKey: "pipeline:obj-to-fbx", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 OBJ→FBX 변환" },
  { targetKey: "pipeline:fbx-to-obj", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 FBX→OBJ 변환" },
  { targetKey: "pipeline:mesh-normalizer", category: "pipeline", parallelConstrained: false, labelKo: "파이프라인 메시 정규화" },
]);

export interface StudioAsset3dPointReservationEvaluation {
  readonly policy: StudioAsset3dPointPolicyEntry;
  readonly quantity: number;
  readonly totalPointCost: number;
  readonly hasSufficientPoints: boolean;
  readonly errorCode: "OK" | "INSUFFICIENT_POINT" | "QUEUE_CAPACITY_EXCEEDED";
  readonly availableParallelSlots: number;
  readonly immediateBatchSize: number;
}

export function evaluateAsset3dPointPolicyReservation(input: {
  readonly targetKey: string;
  readonly quantity: number;
  readonly unitPoints: number;
  readonly remainingPoints: number;
  readonly runningStudioTaskCount: number;
}): StudioAsset3dPointReservationEvaluation {
  const policy = STUDIO_ASSET3D_POINT_POLICIES.find((entry) => entry.targetKey === input.targetKey);
  if (!policy || !Number.isSafeInteger(input.unitPoints) || input.unitPoints < 0) {
    throw new RangeError("작업 유형과 0 이상의 정수 단가를 확인하세요.");
  }
  const safeQuantity = Math.max(1, Math.floor(input.quantity));
  const totalPointCost = input.unitPoints * safeQuantity;
  const hasSufficientPoints = totalPointCost <= input.remainingPoints;
  const availableParallelSlots = Math.max(
    0,
    STUDIO_ASSET3D_MAX_PARALLEL_STUDIO_TASKS - Math.max(0, input.runningStudioTaskCount),
  );
  const immediateBatchSize = policy.parallelConstrained
    ? Math.min(safeQuantity, availableParallelSlots)
    : safeQuantity;

  let errorCode: StudioAsset3dPointReservationEvaluation["errorCode"] = "OK";
  if (!hasSufficientPoints) {
    errorCode = "INSUFFICIENT_POINT";
  } else if (policy.parallelConstrained && availableParallelSlots === 0) {
    errorCode = "QUEUE_CAPACITY_EXCEEDED";
  }

  return {
    policy,
    quantity: safeQuantity,
    totalPointCost,
    hasSufficientPoints,
    errorCode,
    availableParallelSlots,
    immediateBatchSize,
  };
}

// 참고 자료의 분류 통계다. 작업실에서 사용할 수 있는 파일 수나 현재 요금제가 아니다.
export const STUDIO_ASSET3D_ANIMATION_LIBRARY_SUMMARY = Object.freeze({
  totalClips: 598,
  plusClips: 581,
  freeClips: 17,
  defaultHumanoidSkeleton: "mixamo52" as const,
  defaultHumanoidClass: "HUMANOID_FINGERS" as const,
  categoryCounts: Object.freeze({
    COMBAT: 230,
    LOCOMOTION: 160,
    EMOTION: 38,
    ACROBATICS: 33,
    POSE: 29,
    GESTURE: 25,
    JUMP: 17,
    ACTION: 11,
    WALK: 10,
    INTERACTION: 9,
    CANTER: 8,
    GALLOP: 8,
    IDLE: 6,
    SOCIAL: 5,
    TROT: 4,
    DANCE: 3,
    SPORTS: 2,
  }),
});

// 파일·검수 결과·라이선스가 없으므로 완성된 자산의 등록 계약과 타입을 분리한다.
export type StudioAsset3dPartBindingPlan = Pick<
  CharacterCanonicalPartDescriptor,
  "id" | "label" | "slot" | "binding" | "fitting" | "semanticLayers"
> & {
  readonly availability: "plan-only";
  readonly rightsStatus: "unverified";
};

export function planAsset3dPartBinding(
  item: StudioAsset3dCharacterLabModularItem,
): StudioAsset3dPartBindingPlan {
  const slotMap: Record<
    StudioAsset3dCharacterLabSlot,
    {
      readonly slot: CharacterCanonicalPartSlot;
      readonly bindingKind: "skinned-transplant" | "socket" | "rigid-follow";
      readonly targetBone: string;
      readonly targetSocket?: string;
      readonly semanticLayers: readonly CharacterSemanticPart[];
      readonly hideTargetPart: boolean;
      readonly topologies: readonly CharacterTopologyFamily[];
    }
  > = {
    "head-hair": {
      slot: "hair",
      bindingKind: "skinned-transplant",
      targetBone: "head",
      semanticLayers: ["hair-front", "hair-back"],
      hideTargetPart: true,
      topologies: ["toon-standard", "toon-young"],
    },
    "outfit-set": {
      slot: "top",
      bindingKind: "skinned-transplant",
      targetBone: "upperChest",
      semanticLayers: ["top", "bottom"],
      hideTargetPart: true,
      topologies: ["toon-standard", "toon-young"],
    },
    "head-accessory": {
      slot: "accessory",
      bindingKind: "rigid-follow",
      targetBone: "head",
      semanticLayers: ["accessory"],
      hideTargetPart: false,
      topologies: ["toon-standard", "toon-young", "toon-sd"],
    },
    "weapon-r": {
      slot: "accessory",
      bindingKind: "socket",
      targetBone: "rightHand",
      targetSocket: "rightHandGrip",
      semanticLayers: ["accessory"],
      hideTargetPart: false,
      topologies: ["toon-standard", "toon-young", "toon-sd"],
    },
    "weapon-l": {
      slot: "accessory",
      bindingKind: "socket",
      targetBone: "leftHand",
      targetSocket: "leftHandGrip",
      semanticLayers: ["accessory"],
      hideTargetPart: false,
      topologies: ["toon-standard", "toon-young", "toon-sd"],
    },
    "back-wings": {
      slot: "accessory",
      bindingKind: "rigid-follow",
      targetBone: "upperChest",
      semanticLayers: ["accessory"],
      hideTargetPart: false,
      topologies: ["toon-standard", "toon-young", "toon-sd"],
    },
  };

  const mapped = slotMap[item.slot];

  return {
    id: item.id,
    label: item.labelKo,
    slot: mapped.slot,
    availability: "plan-only",
    rightsStatus: "unverified",
    binding: {
      kind: mapped.bindingKind,
      ...(mapped.targetSocket ? { targetSocket: mapped.targetSocket } : {}),
      targetBone: mapped.targetBone,
      requiredRigRevisions: ["mixamo52-v1", "humanoid-fingers-v1"],
      requiredTopologyFamilies: mapped.topologies,
    },
    fitting: {
      drivers: [
        {
          measurement: mapped.targetBone === "head" ? "headWidth" : "chestWidth",
          reference: mapped.targetBone === "head" ? 0.16 : 0.32,
          axis: "uniform",
          weight: 1.0,
          minimumScale: 0.85,
          maximumScale: 1.2,
        },
      ],
      clearanceMeters: mapped.hideTargetPart ? 0.002 : 0.005,
      hideTargetPart: mapped.hideTargetPart,
      correctiveMorphs: {},
    },
    semanticLayers: mapped.semanticLayers,
  };
}
