import type { StudioBg3dDistanceLineFields, StudioBg3dDistanceToneFields } from "../contracts/studio-bg3d-distance-style";
import type { StudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import type { StageBodyProportions } from "../contracts/studio-stage-body-proportions";
/**
 * Studio BG3D 씬 문서 타입·기본값 — 엔진 중립 문서 스키마(v3)의 타입, 한도 상수,
 * 기본 설정 묶음과 예산 오류 계약. 정규화·마이그레이션 로직(studio-bg3d-scene-document)이
 * 공유하는 기반 정의만 모았다.
 */

import type {
  StudioStageScenery,
  STUDIO_BG3D_AIM_AXES,
  STUDIO_BG3D_GLB_MIME,
  STUDIO_BG3D_PRIMITIVE_KINDS,
  STUDIO_BG3D_SCENE_DOCUMENT_KIND,
  STUDIO_BG3D_SCENE_DOCUMENT_VERSION,
  STUDIO_BG3D_SIX_PASS_SCENE_DOCUMENT_VERSION,
  STUDIO_BG3D_SKY_PRESET_IDS,
} from "../contracts/studio-bg3d-scene-document-constants";
import type { StudioGeneric3dWorkflowMetadataRecord } from "../workspace/generic-3d-workflow-metadata";
import type { StudioScene3dVersionedCut } from "../scene-3d/core-runtime/studio-scene3d-shot-versions";
import type { StudioSpatialMeasurementDocument as StudioBg3dMeasurementDocument } from "@toonstudio/studio-project-model/spatial-measurement";
import type { StudioBg3dEnvironmentSettings } from "../contracts/studio-bg3d-environment-settings";
import type { StudioBg3dSceneRecipeEnvelope, StudioBg3dSurfaceRef } from "./studio-bg3d-scene-surface-types";

export {
  DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK,
  DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER,
  DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE,
  DEFAULT_STUDIO_BG3D_MORPH_LAYER,
  DEFAULT_STUDIO_BG3D_POSE_LAYER,
  STUDIO_BG3D_AIM_AXES,
  STUDIO_BG3D_GLB_MAX_BYTES,
  STUDIO_BG3D_GLB_MIME,
  STUDIO_BG3D_INTERIOR_SUPPRESSION_DEFAULT_STRENGTH,
  STUDIO_BG3D_LEGACY_SCENE_DOCUMENT_VERSION,
  STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS,
  STUDIO_BG3D_PRIMITIVE_KINDS,
  STUDIO_BG3D_SCENE_DOCUMENT_KIND,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS,
  STUDIO_BG3D_SCENE_DOCUMENT_VERSION,
  STUDIO_BG3D_SCHEMA_V2_SCENE_DOCUMENT_VERSION,
  STUDIO_BG3D_SHOT_ID_MAX_LENGTH,
  STUDIO_BG3D_SHOT_MAX_NODE_VISIBILITY_OVERRIDES,
  STUDIO_BG3D_SHOT_NAME_MAX_LENGTH,
  STUDIO_BG3D_SIX_PASS_SCENE_DOCUMENT_VERSION,
  STUDIO_BG3D_SKY_PRESET_IDS,
  StudioBg3dSceneDocumentBudgetError,
  failBudget,
} from "../contracts/studio-bg3d-scene-document-constants";

export type StudioBg3dSceneDocumentBudgetErrorCode =
  | "input-byte-budget-exceeded"
  | "attachment-count-budget-exceeded"
  | "model-byte-budget-exceeded"
  | "node-count-budget-exceeded"
  | "pose-joint-count-budget-exceeded"
  | "morph-target-count-budget-exceeded"
  | "aim-constraint-count-budget-exceeded"
  | "two-bone-ik-count-budget-exceeded"
  | "shot-count-budget-exceeded"
  | "shot-visibility-count-budget-exceeded"
  | "tag-count-budget-exceeded"
  | "hidden-tag-count-budget-exceeded"
  | "document-byte-budget-exceeded";

export type BudgetFailureMode = "null" | "throw";

export type StudioBg3dVec3 = readonly [number, number, number];
export type StudioBg3dQuaternion = readonly [number, number, number, number];

export type StudioBg3dPrimitiveKind = (typeof STUDIO_BG3D_PRIMITIVE_KINDS)[number];
export type StudioBg3dBackgroundMode = "color" | "sky-preset" | "transparent";
export type StudioBg3dSkyPresetId = (typeof STUDIO_BG3D_SKY_PRESET_IDS)[number];
export type StudioBg3dToneMapping = "none" | "neutral" | "aces";
export type StudioBg3dToneMode = "none" | "flat" | "cel" | "screentone";
export type StudioBg3dLineLayerType = "raster" | "vector";
export type StudioBg3dToneOutputType = "color" | "grayscale" | "pattern";
export type StudioBg3dTonePattern = "dot" | "line" | "crosshatch" | "noise";
export type StudioBg3dMaterialColorMode = "original" | "multiply" | "replace";
export type StudioBg3dAnimationLoopMode = "once" | "repeat" | "ping-pong";
export type StudioBg3dAttachmentSource = "upload" | "local-library" | "bundled";
export type StudioBg3dRightsStatus = "owned" | "licensed" | "public-domain" | "unknown";

export interface StudioBg3dTransform {
  readonly position: StudioBg3dVec3;
  /** Euler XYZ radians, normalized to [-PI, PI]. */
  readonly rotation: StudioBg3dVec3;
  readonly scale: StudioBg3dVec3;
}

export interface StudioBg3dMaterialUvTransform {
  readonly scale: readonly [number, number];
  readonly offset: readonly [number, number];
  readonly rotationDegrees: number;
}

/** Engine-neutral per-instance material adjustments; source textures remain asset-owned. */
export interface StudioBg3dMaterialOverride {
  readonly colorMode: StudioBg3dMaterialColorMode;
  readonly color: string;
  readonly colorStrength: number;
  readonly opacityMultiplier: number;
  readonly roughness: number | null;
  readonly metalness: number | null;
  readonly emissiveColor: string;
  readonly emissiveIntensity: number | null;
  readonly wireframe: boolean;
  readonly doubleSided: boolean;
  /** Optional CC0 2K PBR surface material catalog ID for real-time multi-channel texture binding. */
  readonly surfaceMaterialId?: string;
  readonly uvTransform?: StudioBg3dMaterialUvTransform;
}

/** UV 좌표 쌍 [u, v]. 둘 다 0..1, 원점은 텍스처 왼쪽 아래(Three UV 관례). */
export type StudioBg3dTexturePaintPoint = readonly [number, number];

/**
 * 3D 표면 직접 그리기 1단계의 획 1개 — 프리미티브 UV 공간의 브러시 투영 결과.
 * 래스터 텍스처가 아니라 획 벡터가 정본이다: 문서 예산(320KiB) 안에서 저장/재열기를
 * 보장하고, 텍스처는 획으로부터 결정적으로 재래스터화한다(device lost 복구 포함).
 * 정규화·한도는 studio-bg3d-texture-paint의 normalizeStudioBg3dTexturePaint가 강제한다.
 */
export interface StudioBg3dTexturePaintStroke {
  readonly color: string;
  /** 브러시 지름(UV 단위, 0..0.5). */
  readonly size: number;
  readonly opacity: number;
  readonly points: readonly StudioBg3dTexturePaintPoint[];
}

/** 프리미티브 1개의 표면 페인트 전체. 획 순서가 그리기 순서(z)다. */
export interface StudioBg3dTexturePaint {
  readonly version: 1;
  readonly strokes: readonly StudioBg3dTexturePaintStroke[];
}

/**
 * 3D 표면 직접 그리기 2단계 — GLB 모델 텍스처 페인트의 대상 1개.
 * `targetKey`는 렌더 가능한 메시 프리미티브의 결정적 순서 키다: `mesh-<순서>`에 재질 배열
 * 슬롯이 있을 때만 `:slot-<슬롯>`이 붙는다. glTF JSON 분석(studio-bg3d-glb-texture-paint)과
 * Three 런타임 수집기가 같은 순서 규칙(장면 DFS → 메시 → 프리미티브)을 공유한다.
 * 획은 대상 텍스처의 UV 공간에 있으며, 같은 텍스처를 공유하는 대상은 순서대로 합성된다.
 */
export interface StudioBg3dModelTexturePaintTarget {
  readonly targetKey: string;
  readonly paint: StudioBg3dTexturePaint;
}

/**
 * GLB 모델 1개의 텍스처 페인트 전체(2단계). 프리미티브 페인트와 마찬가지로 획 벡터가
 * 정본이고 래스터 텍스처는 캐시이며, 정규화·한도는
 * studio-bg3d-glb-texture-paint의 normalizeStudioBg3dModelTexturePaint가 강제한다.
 */
export interface StudioBg3dModelTexturePaint {
  readonly version: 1;
  readonly targets: readonly StudioBg3dModelTexturePaintTarget[];
}

export interface StudioBg3dAnimationPlayback {
  readonly clipIndex: number;
  readonly playing: boolean;
  readonly loop: StudioBg3dAnimationLoopMode;
  readonly timeSeconds: number;
  readonly timeScale: number;
  readonly weight: number;
}

export interface StudioBg3dJointPoseOverride {
  /** Engine-neutral canonical skin/joint ordinal, e.g. `skin-0:joint-12`. */
  readonly jointKey: string;
  /** Additive local-space rotation relative to the sampled animation/rest pose. */
  readonly rotationOffset: StudioBg3dQuaternion;
}

export interface StudioBg3dPoseLayer {
  readonly enabled: boolean;
  readonly weight: number;
  /** 포즈 강도 1에서 밑창이 바닥에서 떨어진 모델 로컬 거리. 실제 높이는 이미 위치에 반영돼 있다. */
  readonly soleLift?: number;
  readonly joints: readonly StudioBg3dJointPoseOverride[];
}

export interface StudioBg3dMorphWeightOverride {
  /** Engine-neutral canonical renderable/target ordinal, e.g. `mesh-2:target-0`. */
  readonly targetKey: string;
  /** Additive offset applied after animation sampling. */
  readonly weightOffset: number;
}

export interface StudioBg3dMorphLayer {
  readonly enabled: boolean;
  readonly weight: number;
  readonly targets: readonly StudioBg3dMorphWeightOverride[];
}

export type StudioBg3dAimAxis = (typeof STUDIO_BG3D_AIM_AXES)[number];

export interface StudioBg3dJointAimConstraint {
  readonly jointKey: string;
  /** Target point in the model instance's local coordinate system. */
  readonly target: StudioBg3dVec3;
  /** Joint-local axis that should point toward the target. */
  readonly axis: StudioBg3dAimAxis;
  readonly weight: number;
}

export interface StudioBg3dTwoBoneIkConstraint {
  readonly upperJointKey: string;
  readonly middleJointKey: string;
  readonly endJointKey: string;
  /** End-effector target in the model instance's local coordinate system. */
  readonly target: StudioBg3dVec3;
  /** Model-local point defining the elbow/knee bend plane. */
  readonly poleTarget: StudioBg3dVec3;
  readonly weight: number;
}

export interface StudioBg3dConstraintLayer {
  readonly enabled: boolean;
  readonly aims: readonly StudioBg3dJointAimConstraint[];
  readonly twoBoneIks: readonly StudioBg3dTwoBoneIkConstraint[];
}

export interface StudioBg3dCameraSettings {
  /** 수평 시선·세계 Y축과 Orbit의 수직 회전 잠금을 유지한다. 부재는 기존 카메라다. */
  readonly twoPointLocked?: boolean;
  readonly position: StudioBg3dVec3;
  readonly target: StudioBg3dVec3;
  readonly fovDegrees: number;
  readonly projection?: "perspective" | "orthographic";
  readonly zoom?: number;
  /** zoom 전 장면 단위 세로 높이. 부재는 기존 픽셀 절두체이며 원근 카메라에서는 보존만 한다. */
  readonly orthographicHeight?: number;
  readonly lensShift?: readonly [number, number];
  /** Positive scene-unit near plane. Absent only on canonical pre-Camera-vNext v3 documents. */
  readonly nearClip?: number;
  /** Unit look-at up reference. It represents Dutch roll without persisting engine quaternions. */
  readonly up?: StudioBg3dVec3;
}

export interface StudioBg3dRenderSettings {
  readonly sectionPlanes?: readonly import("../contracts/studio-bg3d-section-planes").StudioBg3dSectionPlane[];
  readonly effects?: import("../contracts/studio-bg3d-render-effects").StudioBg3dRenderEffects | null;
  readonly antialias: boolean;
  readonly shadows: boolean;
  readonly exposure: number;
  readonly toneMapping: StudioBg3dToneMapping;
  readonly colorSpace: "srgb";
}

export interface StudioBg3dBackgroundSettings {
  /** 장면과 함께 저장하는 입체 원경. 이전 원고는 이 필드가 없어도 그대로 연다. */
  readonly stageScenery?: StudioStageScenery;
  readonly backplate?: import("../contracts/studio-bg3d-scenery-settings").StudioBg3dBackplateSettings | null;
  readonly mode: StudioBg3dBackgroundMode;
  readonly color: string;
  readonly skyPresetId: StudioBg3dSkyPresetId;
  /** Horizontal rotation of the allowlisted procedural equirectangular sky, in degrees. */
  readonly panoramaRotation: number;
  readonly fogEnabled?: boolean;
  readonly fogColor?: string;
  readonly fogNear?: number;
  readonly fogFar?: number;
}

export interface StudioBg3dDirectionalLightSettings {
  readonly color: string;
  /** Unit vector from the lit subject toward the light. */
  readonly direction: StudioBg3dVec3;
  readonly intensity: number;
  readonly castsShadow: boolean;
}

export interface StudioBg3dLightingSettings {
  readonly localLights?: readonly import("../contracts/studio-bg3d-local-lights").StudioBg3dLocalLight[];
  readonly solar?: import("../contracts/studio-bg3d-scenery-settings").StudioBg3dSolarSettings | null;
  readonly ambientColor: string;
  readonly ambientIntensity: number;
  readonly key: StudioBg3dDirectionalLightSettings;
  readonly fill: StudioBg3dDirectionalLightSettings;
  /** 실제 HDRI 환경광 설정. 없으면 절차 파노라마 환경(현행 동작)이 기본입니다. */
  readonly environment?: StudioBg3dEnvironmentSettings;
}

export interface StudioBg3dQualityProfile {
  readonly targetFps: number;
  readonly dprMin: number;
  readonly dprMax: number;
  readonly maxRenderPixels: number;
  readonly shadows: boolean;
  readonly shadowMapSize: 256 | 512 | 1024 | 2048 | 4096;
  readonly textureScale: number;
  readonly lodBias: number;
}

export interface StudioBg3dQualityProfiles {
  readonly desktop: StudioBg3dQualityProfile;
  readonly mobile: StudioBg3dQualityProfile;
}

export interface StudioBg3dLineOutputSettings extends StudioBg3dDistanceLineFields {
  readonly enabled: boolean;
  readonly layerType: StudioBg3dLineLayerType;
  readonly color: string;
  readonly widthPx: number;
  readonly strength: number;
  readonly accuracy: number;
  readonly scaleAwareAccuracy: boolean;
  readonly exteriorOutlineStrength: number;
  readonly depthEnabled: boolean;
  readonly depthStrength: number;
  readonly depthOutlineOnly: boolean;
  readonly smoothing: number;
  readonly textureLineEnabled: boolean;
  readonly textureLineStrength: number;
  readonly creaseAngleDegrees: number;
  /**
   * 앞 물체에 가려지는 쪽(먼 면)에 생기는 이중선을 앞 물체의 윤곽선 한 줄로 합치고 그쪽 재질선 반점을 줄인다.
   * 깊이 캡처가 있을 때만 효과가 있다(깊이선 검출 또는 내부선 억제가 켜져 있을 때). 깊이가 없으면 아무것도
   * 바꾸지 않는다.
   */
  readonly hiddenLineRemoval: boolean;
  /**
   * 내부선 억제 켜기. 물체 안쪽 명암·재질·모서리 선을 줄이고 윤곽선과 윤곽에 붙은 선을 남긴다.
   * 선택 필드: 값이 있을 때만 저장한다. 이 키가 없는 이전 문서는 꺼짐과 같다.
   */
  readonly interiorSuppressionEnabled?: boolean;
  /** 내부선 억제 강도(0..1, 없으면 0.6). 켜져 있을 때만 의미가 있다. */
  readonly interiorSuppressionStrength?: number;
}

export interface StudioBg3dToneOutputSettings extends StudioBg3dDistanceToneFields {
  readonly mode: StudioBg3dToneMode;
  readonly type: StudioBg3dToneOutputType;
  readonly pattern: StudioBg3dTonePattern;
  readonly levels: number;
  readonly opacity: number;
  readonly frequency: number;
  readonly angleDegrees: number;
}

/** 6패스가 있는 문서만 scene v4와 project v4 reader를 요구한다. */
export interface StudioBg3dSixPassLtSettings {
  readonly version: 1;
  readonly shadowOpacity: number;
  readonly depthFogOpacity: number;
  readonly fogNearMeters: number;
  readonly fogFarMeters: number;
  readonly fogTintHex: string;
}

export interface StudioBg3dOutputSettings {
  readonly objectScope?: import("../contracts/studio-bg3d-output-object-scope").StudioBg3dOutputObjectScope | null;
  readonly transparentBackground: boolean;
  readonly exportHeight: number;
  /**
   * 명시적 캡처 가로세로 비율(width / height).
   *
   * 이 키가 없는 문서는 예전과 똑같이 "라이브 뷰포트 비율"을 따른다(자동). 기본값을 넣어 버리면
   * 이미 저장된 장면의 삽입 결과가 조용히 바뀌므로, 사용자가 비율을 고정했을 때만 기록한다.
   */
  readonly exportAspectRatio?: number;
  readonly line: StudioBg3dLineOutputSettings;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly sixPassLt?: StudioBg3dSixPassLtSettings;
}

export interface StudioBg3dComplexityBudget {
  readonly maxNodes: number;
  readonly maxTriangles: number;
  readonly maxDrawCalls: number;
  readonly maxMaterials: number;
  readonly maxLights: number;
  readonly maxAnimations: number;
  readonly maxAnimationChannels: number;
  /** Sum of timeline keys referenced by animation channels. */
  readonly maxAnimationKeyframes: number;
  /** Scalar components in animation sampler outputs after accessor type expansion. */
  readonly maxAnimationValues: number;
  readonly maxSkins: number;
  /** Sum of joint references across skins. */
  readonly maxJoints: number;
  /** Sum of morph target records across mesh primitives. */
  readonly maxMorphTargets: number;
  /** Sum of accessor element counts before component expansion. */
  readonly maxAccessorElements: number;
  /** Conservative decoded allocation estimate for all accessors. */
  readonly maxDecodedGeometryBytes: number;
  readonly maxModelBytes: number;
}

export interface StudioBg3dTextureBudget {
  readonly maxTextures: number;
  readonly maxTotalBytes: number;
  readonly maxDimension: number;
}

export interface StudioBg3dSceneBudgets {
  readonly complexity: StudioBg3dComplexityBudget;
  readonly textures: StudioBg3dTextureBudget;
}

export interface StudioBg3dAttachmentRights {
  readonly status: StudioBg3dRightsStatus;
  readonly commercialUse: boolean;
  readonly attributionRequired: boolean;
  readonly attribution?: string;
  readonly licenseName?: string;
}

export interface StudioBg3dModelAttachment {
  readonly id: string;
  readonly name: string;
  readonly mime: typeof STUDIO_BG3D_GLB_MIME;
  readonly byteSize: number;
  /** Lowercase `sha256:` followed by exactly 64 hexadecimal characters. */
  readonly hash: string;
  readonly rights: StudioBg3dAttachmentRights;
  readonly source: StudioBg3dAttachmentSource;
  /** 새 원본 미터 배치의 출처 정책. 기존 인스턴스의 저장된 scale은 바꾸지 않는다. */
  readonly metricPolicy?: import("./studio-bg3d-model-metric-policy").StudioBg3dModelMetricPolicy;
  /** 일반 3D 워크플로 분류·원본 형식. 파싱할 수 없는 값은 생략한다. */
  readonly generic3dWorkflow?: StudioGeneric3dWorkflowMetadataRecord;
}

/**
 * Input contract for the runtime GLB trust boundary. The verifier implementation lives outside
 * this persistence module. It must immediately copy `bytes`, then verify the exact response MIME,
 * metadata byte length, SHA-256, GLB `glTF` magic, version 2, header-declared length, and the
 * cumulative byte limit before handing the owned copy to an engine parser.
 */
export interface StudioBg3dGlbVerificationRequest {
  readonly attachment: StudioBg3dModelAttachment;
  readonly bytes: Uint8Array;
  readonly responseMime: string;
  readonly cumulativeResolvedBytes: number;
  readonly maxCumulativeResolvedBytes: number;
}

/** A successful verifier result; `verifiedBytes` must be the verifier-owned defensive copy. */
export interface StudioBg3dGlbVerificationSuccess {
  readonly ok: true;
  readonly attachmentId: string;
  readonly verifiedBytes: Uint8Array;
  readonly byteSize: number;
  readonly computedHash: string;
  readonly glbVersion: 2;
  readonly nextCumulativeResolvedBytes: number;
}

export type StudioBg3dGlbVerificationFailureCode =
  | "invalid-request"
  | "mime-mismatch"
  | "byte-size-mismatch"
  | "cumulative-byte-budget-exceeded"
  | "invalid-glb-header"
  | "unsupported-glb-version"
  | "declared-length-mismatch"
  | "sha256-mismatch"
  | "digest-unavailable";

export interface StudioBg3dGlbVerificationFailure {
  readonly ok: false;
  readonly code: StudioBg3dGlbVerificationFailureCode;
}

export type StudioBg3dGlbVerificationResult =
  | StudioBg3dGlbVerificationSuccess
  | StudioBg3dGlbVerificationFailure;

/**
 * Engine-reported metrics that must be checked after GLB parsing and before scene admission.
 * Counts are totals for the resolved asset, including generated primitives and decoded textures.
 */
export interface StudioBg3dParsedGlbMetrics {
  readonly nodes: number;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly materials: number;
  readonly lights: number;
  readonly animations: number;
  readonly animationChannels: number;
  readonly animationKeyframes: number;
  readonly animationValues: number;
  readonly skins: number;
  readonly joints: number;
  readonly morphTargets: number;
  readonly accessorElements: number;
  readonly estimatedDecodedGeometryBytes: number;
  readonly textures: number;
  readonly textureBytes: number;
  readonly maxTextureDimension: number;
}

/**
 * Post-parse admission contract. The runtime validator must reject non-safe/non-negative metrics,
 * then compare nodes, triangles, draw calls, materials, and lights to `budgets.complexity`, plus
 * texture count, decoded texture bytes, and maximum dimension to `budgets.textures`. This check is
 * intentionally after engine parsing; file byte size is not a proxy for decoded scene complexity.
 */
export interface StudioBg3dPostParseBudgetRequest {
  readonly metrics: StudioBg3dParsedGlbMetrics;
  readonly budgets: StudioBg3dSceneBudgets;
}

export interface StudioBg3dLegacyMigrationOptions {
  /**
   * Explicit bridge from an old IndexedDB storage key to a newly issued logical attachment id.
   * A mapping whose value equals its key is rejected, and the mapped id must resolve to canonical
   * attachment metadata in the legacy payload. Storage keys never enter the persisted document.
   */
  readonly attachmentIdByLegacyStorageKey?: ReadonlyMap<string, string>;
}

/**
 * 컴포넌트 참조 — 같은 `id` 를 가진 노드를 한 컴포넌트의 인스턴스로 묶어 본다(아웃라이너 묶음 보기).
 * 이름 기반 표지일 뿐이다: 형상·계층·SketchUp 컴포넌트 정의를 되살리지 않는다.
 */
export interface StudioBg3dComponentRef {
  /** 노드 id 와 같은 규칙의 식별자. 같은 값이면 같은 컴포넌트다. */
  readonly id: string;
  /** 사용자에게 보이는 이름(이름 바꾸기 대상). 신뢰할 수 없는 텍스트이므로 텍스트로만 그린다. */
  readonly name: string;
}

/**
 * 노드의 장면 구성 정보. 둘 다 선택 필드다: 없으면 태그·컴포넌트가 없는 것이며, 정규화는 빈 값을 생략한다
 * (이 키가 없는 기존 문서는 바이트 단위로 그대로 열린다).
 */
export interface StudioBg3dNodeOrganization {
  /** 정렬·중복 제거된 태그 목록(노드당 최대 8개). 태그 숨김은 `meta.hiddenTags` 가 정하며 `visible` 과 따로 움직인다. */
  readonly tags?: readonly string[];
  readonly componentRef?: StudioBg3dComponentRef;
  /** 절차 재질 참조(읽기 단계: 받아들여 보존만 한다). 프리미티브 노드만 가진다 — 모델 노드의 값은 정규화가 버린다. */
  readonly surface?: StudioBg3dSurfaceRef;
  /** 모델의 원본 메시 슬롯과 공유 재질 연결. 없는 레거시 노드는 키를 추가하지 않는다. */
  readonly materialSlots?: readonly import("../contracts/studio-bg3d-material-slots").StudioBg3dMaterialSlotBinding[];
  /** 카메라를 향하는 객체 표시 방향. 없으면 정본의 고정 회전 그대로다. */
  readonly billboard?: "upright" | "camera";
}

/**
 * 장면 메타. 모든 필드가 선택이고 비어 있으면 `meta` 자체를 생략한다.
 * - `hiddenTags`: 숨긴 태그(태그 가시성 사전의 `false` 항목만 기록, 정렬·중복 제거). 이 태그가 붙은 노드는
 *   `visible` 값과 무관하게 렌더에서 빠진다. 사전을 객체 대신 목록으로 둔 것은 임의 문자열 키의 프로토타입 오염을 피하기 위해서다.
 */
export interface StudioBg3dSceneMeta {
  readonly name?: string;
  readonly memo?: string;
  readonly hiddenTags?: readonly string[];
}

interface StudioBg3dSceneNodeBase extends StudioBg3dNodeOrganization {
  readonly id: string;
  readonly name: string;
  readonly transform: StudioBg3dTransform;
  readonly visible: boolean;
  /** When true, transform gizmo and numeric edits are blocked in the editor. */
  readonly locked: boolean;
  readonly castsShadow: boolean;
  readonly receivesShadow: boolean;
  /** Parent node ID for hierarchy grouping. null/undefined means root. */
  readonly parentId?: string | null;
  /**
   * Linked-clone source node ID (연결 복제). When set, this node follows the source node's
   * appearance (color/material/shadow flags) on every canonical commit; transform, name,
   * visibility and hierarchy stay independent. Always points at the root source (never a chain).
   */
  readonly linkedSourceId?: string;
}

export interface StudioBg3dPrimitiveNode extends StudioBg3dSceneNodeBase {
  readonly kind: "primitive";
  readonly primitiveKind: StudioBg3dPrimitiveKind;
  readonly color: string;
  /** Optional to preserve byte-for-byte compatibility with pre-preset documents. */
  readonly materialOverride?: StudioBg3dMaterialOverride;
  /**
   * 표면 직접 그리기(UV 텍스처 페인팅) 획. Optional — 페인트가 없는 기존 문서와
   * 바이트 단위 호환을 유지하고, 정규화에서 유효 획이 없으면 필드 자체가 생략된다.
   */
  readonly texturePaint?: StudioBg3dTexturePaint;
}

/** 부모 인물의 어느 손에 들었는지와 놓을 때 복원할 팔·손 관절만 기록한다. */
export interface StudioBg3dHandGrip {
  readonly side: "left" | "right";
  readonly before: readonly StudioBg3dJointPoseOverride[];
}

/** 장면을 넣을 때 만든 모델의 ID와 최초 배치다. 이후의 이동·회전·크기 조정과 분리한다. */
export interface StudioBg3dStagePlacement extends StudioBg3dTransform {
  readonly ownerId: string;
  readonly sceneId: string;
}

export interface StudioBg3dModelNode extends StudioBg3dSceneNodeBase {
  readonly kind: "model";
  readonly attachmentId: string;
  readonly stagePlacement?: StudioBg3dStagePlacement;
  readonly bodyProportions?: StageBodyProportions;
  readonly handGrip?: StudioBg3dHandGrip;
  readonly skpInteractions?: StudioBg3dSkpInteractionState;
  readonly materialOverride?: StudioBg3dMaterialOverride;
  /**
   * 표면 직접 그리기 2단계(GLB 텍스처 페인트) 획. Optional — 페인트가 없는 기존 문서와
   * 바이트 단위 호환을 유지하고, 정규화에서 유효한 대상이 없으면 필드 자체가 생략된다.
   */
  readonly modelTexturePaint?: StudioBg3dModelTexturePaint;
  readonly animation?: StudioBg3dAnimationPlayback;
  readonly pose?: StudioBg3dPoseLayer;
  readonly morph?: StudioBg3dMorphLayer;
  readonly constraints?: StudioBg3dConstraintLayer;
}

export type StudioBg3dSceneNode = StudioBg3dPrimitiveNode | StudioBg3dModelNode;

/**
 * A shot is a bounded, engine-neutral view of the same scene graph. It may override presentation
 * state, but it never owns geometry, model bytes, URLs, attachment metadata, or runtime handles.
 * Array order is the canonical storyboard order.
 */
export interface StudioBg3dShotCameraOverride {
  readonly twoPointLocked?: boolean;
  readonly position?: StudioBg3dVec3;
  readonly target?: StudioBg3dVec3;
  readonly fovDegrees?: number;
  readonly projection?: "perspective" | "orthographic";
  readonly zoom?: number;
  readonly orthographicHeight?: number;
  readonly lensShift?: readonly [number, number];
  readonly nearClip?: number;
  readonly up?: StudioBg3dVec3;
}

export interface StudioBg3dShotRenderOverride {
  readonly sectionPlanes?: readonly import("../contracts/studio-bg3d-section-planes").StudioBg3dSectionPlane[];
  readonly effects?: import("../contracts/studio-bg3d-render-effects").StudioBg3dRenderEffects | null;
  readonly antialias?: boolean;
  readonly shadows?: boolean;
  readonly exposure?: number;
  readonly toneMapping?: StudioBg3dToneMapping;
  readonly colorSpace?: "srgb";
}

export interface StudioBg3dShotBackgroundOverride {
  readonly stageScenery?: StudioStageScenery;
  readonly backplate?: import("../contracts/studio-bg3d-scenery-settings").StudioBg3dBackplateSettings | null;
  readonly mode?: StudioBg3dBackgroundMode;
  readonly color?: string;
  readonly skyPresetId?: StudioBg3dSkyPresetId;
  readonly panoramaRotation?: number;
  readonly fogEnabled?: boolean;
  readonly fogColor?: string;
  readonly fogNear?: number;
  readonly fogFar?: number;
}

export interface StudioBg3dShotDirectionalLightOverride {
  readonly color?: string;
  readonly direction?: StudioBg3dVec3;
  readonly intensity?: number;
  readonly castsShadow?: boolean;
}

export interface StudioBg3dShotLightingOverride {
  readonly localLights?: readonly import("../contracts/studio-bg3d-local-lights").StudioBg3dLocalLight[];
  readonly solar?: import("../contracts/studio-bg3d-scenery-settings").StudioBg3dSolarSettings | null;
  readonly ambientColor?: string;
  readonly ambientIntensity?: number;
  readonly key?: StudioBg3dShotDirectionalLightOverride;
  readonly fill?: StudioBg3dShotDirectionalLightOverride;
}

export interface StudioBg3dShotLineOutputOverride extends StudioBg3dDistanceLineFields {
  readonly enabled?: boolean;
  readonly layerType?: StudioBg3dLineLayerType;
  readonly color?: string;
  readonly widthPx?: number;
  readonly strength?: number;
  readonly accuracy?: number;
  readonly scaleAwareAccuracy?: boolean;
  readonly exteriorOutlineStrength?: number;
  readonly depthEnabled?: boolean;
  readonly depthStrength?: number;
  readonly depthOutlineOnly?: boolean;
  readonly smoothing?: number;
  readonly textureLineEnabled?: boolean;
  readonly textureLineStrength?: number;
  readonly creaseAngleDegrees?: number;
  readonly hiddenLineRemoval?: boolean;
  readonly interiorSuppressionEnabled?: boolean;
  readonly interiorSuppressionStrength?: number;
}

export interface StudioBg3dShotToneOutputOverride extends StudioBg3dDistanceToneFields {
  readonly mode?: StudioBg3dToneMode;
  readonly type?: StudioBg3dToneOutputType;
  readonly pattern?: StudioBg3dTonePattern;
  readonly levels?: number;
  readonly opacity?: number;
  readonly frequency?: number;
  readonly angleDegrees?: number;
}

/** Partial line/tone export state (LT) for one storyboard shot. */
export interface StudioBg3dShotOutputOverride {
  readonly objectScope?: import("../contracts/studio-bg3d-output-object-scope").StudioBg3dOutputObjectScope | null;
  readonly transparentBackground?: boolean;
  readonly exportHeight?: number;
  /** 누락은 이전 컷의 상속, null은 이 컷이 기록한 자동(뷰포트) 비율이다. */
  readonly exportAspectRatio?: number | null;
  readonly line?: StudioBg3dShotLineOutputOverride;
  readonly tone?: StudioBg3dShotToneOutputOverride;
  readonly sixPassLt?: StudioBg3dSixPassLtSettings;
}

export interface StudioBg3dShotNodeVisibilityOverride {
  readonly nodeId: string;
  readonly visible: boolean;
}

export interface StudioBg3dShot {
  readonly id: string;
  readonly name: string;
  /** 배역을 교체해도 이전 사람의 표정과 시선은 새 인물에게 넘기지 않는다. */
  readonly acting?: import("../contracts/studio-stage-shot-acting").StageShotActing;
  /** 구도를 다시 맞출 때 두 사람과 화자를 구별한다. 모델이나 자세는 복제하지 않는다. */
  readonly dialogue?: {
    readonly actorKeys: readonly [string, string];
    readonly subject: "both" | "first" | "second";
    /** 촬영 시 화면 기준 좌우. 배역을 나중에 옮겨도 저장 도해는 유지한다. */
    readonly firstOnLeft: boolean;
  };
  readonly camera?: StudioBg3dShotCameraOverride;
  readonly nodeVisibility?: readonly StudioBg3dShotNodeVisibilityOverride[];
  readonly render?: StudioBg3dShotRenderOverride;
  readonly background?: StudioBg3dShotBackgroundOverride;
  readonly lighting?: StudioBg3dShotLightingOverride;
  readonly output?: StudioBg3dShotOutputOverride;
  /** 이 컷이 기억하는 숨긴 태그 집합. 없으면(이전 컷) 컷을 적용해도 태그 가시성을 바꾸지 않는다. */
  readonly hiddenTags?: readonly string[];
}

export interface StudioBg3dShotCreateRequest {
  readonly id: string;
  readonly name: string;
}

export type StudioBg3dMarketplaceProvenanceLicense =
  | "toonstudio-standard"
  | "toonspectrum-standard"
  | "cc0-1.0"
  | "cc-by-4.0"
  | "cc-by-nc-4.0";

export interface StudioBg3dMarketplaceProvenance {
  readonly recordId: string;
  readonly packageId: string;
  readonly resourceVersion: string;
  readonly license: StudioBg3dMarketplaceProvenanceLicense;
  readonly attributionText: string;
  readonly publisherName: string;
  readonly title?: string;
}

export interface StudioBg3dSceneDocument {
  readonly kind: typeof STUDIO_BG3D_SCENE_DOCUMENT_KIND;
  readonly version: typeof STUDIO_BG3D_SCENE_DOCUMENT_VERSION | typeof STUDIO_BG3D_SIX_PASS_SCENE_DOCUMENT_VERSION;
  readonly camera: StudioBg3dCameraSettings;
  readonly render: StudioBg3dRenderSettings;
  readonly background: StudioBg3dBackgroundSettings;
  readonly lighting: StudioBg3dLightingSettings;
  readonly quality: StudioBg3dQualityProfiles;
  readonly output: StudioBg3dOutputSettings;
  readonly budgets: StudioBg3dSceneBudgets;
  readonly attachments: readonly StudioBg3dModelAttachment[];
  readonly nodes: readonly StudioBg3dSceneNode[];
  /** Optional to preserve byte-for-byte compatibility with canonical v3 documents. */
  readonly shots?: readonly StudioBg3dShot[];
  /** Absent means no shot is currently applied; it must reference `shots` when present. */
  readonly activeShotId?: string;
  /** 원고 레이어 재편집에도 고정한 컷 원본·버전·승인 상태를 함께 보존한다. */
  readonly pinnedVersionedCut?: StudioScene3dVersionedCut;
  /** 장면 이름·메모·숨긴 태그. 선택 필드라 이 키가 없는 기존 v3 문서는 바이트 단위로 그대로 열린다. */
  readonly meta?: StudioBg3dSceneMeta;
  /** 장면 레시피 봉투(재편집 의도, 렌더 정본은 노드). 읽기 단계는 경계 검사 후 보존만 한다. 없으면 키를 만들지 않는다. */
  readonly sceneRecipe?: StudioBg3dSceneRecipeEnvelope;
  /** 측정 가이드와 표시 단위. 없는 기존 v3 문서는 이 키를 생성하지 않아 저장 바이트를 보존한다. */
  readonly measurements?: StudioBg3dMeasurementDocument;
  /** 공유 재질 편집 정본. GPU 객체·저장소 ID는 포함하지 않는다. */
  readonly materialEditing?: import("../contracts/studio-bg3d-material-editing").StudioBg3dMaterialEditing;
  /** 마켓 3D 프리셋·모델 출처와 라이선스 정본. 없으면 기존 문서 바이트를 유지한다. */
  readonly marketplaceProvenance?: StudioBg3dMarketplaceProvenance;
}
