import { STUDIO_HUMANOID_BONE_NAMES, isStudioHumanoidBoneName } from "../humanoid-bones";
import { POSER_FINGER_BONES } from "../../studio-pose-presets";
import { cloneStudioVrmIkConstraints, parseStudioVrmIkConstraints } from "../studio-vrm-ik-constraints";
import { parseVrmPhysicsSettings, type VrmPhysicsSettings } from "../studio-vrm-physics";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, normalizeStudioVrmPoseTranslations } from "../studio-vrm-pose-translations";
import { restoreStudioVrmBakedPose } from "../studio-vrm-pose-bake";
import { parseVrmProps, type PropInstance } from "../studio-vrm-props";
import {
  DEFAULT_STUDIO_VRM_LIGHTING_TONE,
  STUDIO_VRM_LIGHTING_TONES,
  type StudioVrmIkConstraint,
  type StudioVrmLightingTone,
  type StudioVrmPoseTranslations,
} from "../studio-vrm-scene-document";
import { parseSceneProps, type SerializedSceneProps } from "../studio-vrm-scene-props";

import { applyFingerRotations, type FingerRotationMap } from "./finger-controls";

import type { VrmMaterialFx } from "./custom-colors-and-materials";
import type { PoseBoneMap, Vec3 } from "../studio-vrm-pose-preset";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export type BodyScale = {
  height: number; // 0.7 ~ 1.4
  width: number; // 0.7 ~ 1.3
};

export function applyBodyScale(vrm: VRM, scale: BodyScale) {
  const s = Math.max(0.5, Math.min(1.6, scale.height || 1));
  const w = Math.max(0.5, Math.min(1.6, scale.width || 1));
  const sc = vrm.scene?.scale;
  if (sc && typeof sc.set === "function") sc.set(w, s, w);
  vrm.scene.updateMatrixWorld(true);
}

export type LightingParams = {
  intensity: number; // 0.2~3
  colorTemp: number; // 0=cool blue ~1=warm orange
  directionDeg: number; // azimuth
};

export function computeLightingUniforms(params: LightingParams) {
  const i = Math.max(0.1, Math.min(4, params.intensity ?? 1));
  const t = Math.max(0, Math.min(1, params.colorTemp ?? 0.5));
  const dir = (params.directionDeg ?? 45) * (Math.PI / 180);
  // 중앙은 무채색이고, 양 끝에서는 반대 채널만 줄여 선택한 조명 톤을 유지한다.
  const cool = Math.max(0, 1 - 2 * t);
  const warm = Math.max(0, 2 * t - 1);
  return {
    intensity: i,
    color: [1 - 0.28 * cool, 1 - 0.1 * cool - 0.14 * warm, 1 - 0.38 * warm] as const,
    dir: { x: Math.cos(dir), y: 0.9, z: Math.sin(dir) },
  };
}

export type EnvVariant = "none" | "floor" | "wall" | "room" | "outdoor";

export type FullVrmState = {
  version: 3;
  /** 명시적 모델 간 이식은 허용하지만 undo/redo는 같은 모델에서만 복원한다. */
  modelId?: string;
  /** 셰이퍼에서 저장한 변형의 편집 원본. 기존 포저 상태에는 없다. */
  characterDocumentV3?: string;
  poseId?: string;
  /** `bones`를 적은 캐릭터의 관절이 -Z를 앞으로 여겼는지. 없으면 지금 캐릭터의 값이다. */
  bonesFaceBack?: boolean;
  bones: PoseBoneMap;
  yOffset: number;
  /** Canonical v3 root/hips/spine translation state; absent v2 payloads migrate to zero. */
  poseTranslations: StudioVrmPoseTranslations;
  /** Canonical scene-local persistent hand/foot targets; absent v2 payloads migrate to empty. */
  ikConstraints: readonly StudioVrmIkConstraint[];
  /** 캐릭터 루트의 사용자 Y축 회전(라디안, -PI~PI). */
  bodyRotation: number;
  expressionId?: string;
  expressionWeights?: Record<string, number>;
  costume?: unknown;
  /** 실장착 워드로브(studio-vrm-wardrobe SerializedWardrobe) — 옵셔널 하위호환. */
  wardrobe?: unknown;
  props?: unknown;
  /** 캐릭터 주변 월드/본 배치 동물·이펙트 상태. */
  sceneProps?: unknown;
  physics?: unknown;
  bodyScale?: BodyScale;
  lighting?: LightingParams;
  /** 카메라와 별개인 장면 조명 프리셋. 구버전 저장본은 morning으로 이행한다. */
  lightingTone?: StudioVrmLightingTone;
  env?: EnvVariant;
  fingerOverrides?: FingerRotationMap;
  materialFx?: VrmMaterialFx;
  /** VRoid형 비파괴 얼굴·헤어·체형 조형 상태. 구버전 저장본과 호환되는 선택 필드. */
  avatarForge?: unknown;
  /** 원본 VRM의 머리·피부·의상 재질에 적용한 비파괴 색상 오버라이드. */
  customColors?: Record<string, string>;
};

/** Historical v2 payloads are accepted at read boundaries and promoted by serializeFullVrmState. */
export type FullVrmStateInput = Partial<Omit<FullVrmState, "version" | "ikConstraints">> & {
  version: 2 | 3;
  ikConstraints?: unknown;
};

const MAX_VRM_MODEL_ID_LENGTH = 256;
const MAX_VRM_STATE_TEXT_LENGTH = 256;
const MAX_VRM_RUNTIME_NUMBER = 10_000;
const MAX_VRM_RUNTIME_DATA_DEPTH = 16;
const MAX_VRM_RUNTIME_DATA_NODES = 8_192;
const MAX_VRM_RUNTIME_ARRAY_ITEMS = 1_024;
const MAX_VRM_RUNTIME_OBJECT_KEYS = 1_024;
const MAX_VRM_RUNTIME_STRING_LENGTH = 1_024;
const SAFE_VRM_RUNTIME_KEY_PATTERN = /^[\p{L}\p{N}_. :/@+-]{1,64}$/u;
const CSS_HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FORBIDDEN_VRM_RUNTIME_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const FINGER_BONE_SET = new Set<string>(POSER_FINGER_BONES);
const FULL_VRM_LIGHTING_TONE_SET = new Set<string>(STUDIO_VRM_LIGHTING_TONES);
const FULL_VRM_STATE_KEYS = new Set([
  "version", "characterDocumentV3", "modelId", "poseId", "bonesFaceBack", "bones",
  "yOffset", "poseTranslations", "ikConstraints", "bodyRotation", "expressionId",
  "expressionWeights", "costume", "wardrobe", "props", "sceneProps", "physics",
  "bodyScale", "lighting", "lightingTone", "env", "fingerOverrides", "materialFx",
  "avatarForge", "customColors",
]);
const FULL_VRM_FRAGMENT_KEYS = new Set([
  ...FULL_VRM_STATE_KEYS,
  "tool",
  "modelName",
  "vrmProps",
]);

function isFullVrmStateRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyFullVrmKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => allowed.has(key));
}

function isFiniteFullVrmNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isStrictFullVrmVec3(value: unknown, maxAbs = MAX_VRM_RUNTIME_NUMBER): value is Vec3 {
  return Array.isArray(value)
    && value.length === 3
    && value.every((coordinate) => isFiniteFullVrmNumber(coordinate, -maxAbs, maxAbs));
}

function isStrictFullVrmPoseBones(value: unknown): value is PoseBoneMap {
  if (!isFullVrmStateRecord(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > STUDIO_HUMANOID_BONE_NAMES.length) return false;
  for (const [boneName, rawBone] of entries) {
    if (!isStudioHumanoidBoneName(boneName) || !isFullVrmStateRecord(rawBone)) return false;
    const keys = Object.keys(rawBone);
    if (
      keys.length === 0
      || keys.some((key) => key !== "rotation" && key !== "direction")
    ) return false;
    if (Object.prototype.hasOwnProperty.call(rawBone, "rotation")
      && !isStrictFullVrmVec3(rawBone.rotation, Math.PI * 4)) return false;
    if (Object.prototype.hasOwnProperty.call(rawBone, "direction")) {
      const direction = rawBone.direction;
      if (Array.isArray(direction)) {
        if (!isStrictFullVrmVec3(direction, 4)) return false;
      } else if (
        !isFullVrmStateRecord(direction)
        || !hasOnlyFullVrmKeys(direction, new Set(["sideX", "y", "z"]))
        || !Object.prototype.hasOwnProperty.call(direction, "sideX")
        || !Object.prototype.hasOwnProperty.call(direction, "y")
        || !isFiniteFullVrmNumber(direction.sideX, -4, 4)
        || !isFiniteFullVrmNumber(direction.y, -4, 4)
        || (Object.prototype.hasOwnProperty.call(direction, "z")
          && !isFiniteFullVrmNumber(direction.z, -4, 4))
      ) return false;
    }
  }
  return true;
}

function isStrictFullVrmFingerOverrides(value: unknown): value is FingerRotationMap {
  if (!isFullVrmStateRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= POSER_FINGER_BONES.length
    && entries.every(([boneName, rotation]) => (
      FINGER_BONE_SET.has(boneName) && isStrictFullVrmVec3(rotation, Math.PI * 4)
    ));
}

function isSafeFullVrmRuntimeKey(key: string): boolean {
  return SAFE_VRM_RUNTIME_KEY_PATTERN.test(key)
    && !FORBIDDEN_VRM_RUNTIME_KEYS.has(key.toLowerCase());
}

function isStrictFullVrmNumberRecord(
  value: unknown,
  maxEntries: number,
  min: number,
  max: number,
): value is Record<string, number> {
  if (!isFullVrmStateRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= maxEntries && entries.every(([key, entry]) => (
    isSafeFullVrmRuntimeKey(key) && isFiniteFullVrmNumber(entry, min, max)
  ));
}

function isStrictFullVrmBodyScale(value: unknown): value is BodyScale {
  return isFullVrmStateRecord(value)
    && Object.keys(value).length === 2
    && Object.prototype.hasOwnProperty.call(value, "height")
    && Object.prototype.hasOwnProperty.call(value, "width")
    && isFiniteFullVrmNumber(value.height, 0.5, 1.6)
    && isFiniteFullVrmNumber(value.width, 0.5, 1.6);
}

function isStrictFullVrmCustomColors(value: unknown): value is Record<string, string> {
  if (!isFullVrmStateRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= 32 && entries.every(([key, color]) => (
    isSafeFullVrmRuntimeKey(key)
    && typeof color === "string"
    && CSS_HEX_COLOR_PATTERN.test(color)
  ));
}

function isStrictFullVrmMaterialFx(value: unknown): boolean {
  if (!isFullVrmStateRecord(value)) return false;
  const colorKeys = ["shadeColor", "outlineColor", "rimColor", "emissiveColor"] as const;
  const allowed = new Set([...colorKeys, "rimIntensity", "emissiveIntensity"]);
  return Object.keys(value).length <= allowed.size
    && hasOnlyFullVrmKeys(value, allowed)
    && colorKeys.every((key) => (
      !Object.prototype.hasOwnProperty.call(value, key)
      || value[key] === null
      || (typeof value[key] === "string" && CSS_HEX_COLOR_PATTERN.test(value[key]))
    ))
    && (!Object.prototype.hasOwnProperty.call(value, "rimIntensity")
      || isFiniteFullVrmNumber(value.rimIntensity, 0, 1))
    && (!Object.prototype.hasOwnProperty.call(value, "emissiveIntensity")
      || isFiniteFullVrmNumber(value.emissiveIntensity, 0, 1));
}

function isStrictFullVrmLighting(value: unknown): value is LightingParams {
  if (!isFullVrmStateRecord(value)) return false;
  return Object.keys(value).length === 3
    && hasOnlyFullVrmKeys(value, new Set(["intensity", "colorTemp", "directionDeg"]))
    && isFiniteFullVrmNumber(value.intensity, 0.1, 4)
    && isFiniteFullVrmNumber(value.colorTemp, 0, 1)
    && isFiniteFullVrmNumber(value.directionDeg, -180, 180);
}

function isStrictFullVrmLightingTone(value: unknown): value is StudioVrmLightingTone {
  return typeof value === "string" && FULL_VRM_LIGHTING_TONE_SET.has(value);
}

function isStrictFullVrmPhysics(value: unknown): value is VrmPhysicsSettings {
  if (!isFullVrmStateRecord(value)) return false;
  const keys = new Set([
    "version",
    "stiffnessScale",
    "gravityScale",
    "windDirectionDeg",
    "windStrength",
  ]);
  if (Object.keys(value).length !== keys.size || !hasOnlyFullVrmKeys(value, keys)) return false;
  const normalized = parseVrmPhysicsSettings(value);
  return value.version === normalized.version
    && value.stiffnessScale === normalized.stiffnessScale
    && value.gravityScale === normalized.gravityScale
    && value.windDirectionDeg === normalized.windDirectionDeg
    && value.windStrength === normalized.windStrength;
}

function isSafeFullVrmOpaqueId(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_VRM_STATE_TEXT_LENGTH) {
    return false;
  }
  return value === value.trim() && !Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}

function isBoundedFullVrmRuntimeData(
  value: unknown,
  state: { nodes: number },
  depth = 0,
): boolean {
  state.nodes += 1;
  if (state.nodes > MAX_VRM_RUNTIME_DATA_NODES || depth > MAX_VRM_RUNTIME_DATA_DEPTH) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return Array.from(value).length <= MAX_VRM_RUNTIME_STRING_LENGTH;
  if (Array.isArray(value)) {
    return value.length <= MAX_VRM_RUNTIME_ARRAY_ITEMS
      && value.every((item) => isBoundedFullVrmRuntimeData(item, state, depth + 1));
  }
  if (!isFullVrmStateRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= MAX_VRM_RUNTIME_OBJECT_KEYS
    && entries.every(([key, entry]) => (
      isSafeFullVrmRuntimeKey(key)
      && isBoundedFullVrmRuntimeData(entry, state, depth + 1)
    ));
}

function hasStrictFullVrmRuntimeFields(value: Record<string, unknown>): boolean {
  if (value.characterDocumentV3 !== undefined && (typeof value.characterDocumentV3 !== "string" || value.characterDocumentV3.length > 2 * 1024 * 1024)) return false;
  if (!isStrictFullVrmPoseBones(value.bones)) return false;
  if (value.modelId !== undefined && normalizeFullVrmModelId(value.modelId) !== value.modelId) return false;
  if (value.poseId !== undefined && !isSafeFullVrmOpaqueId(value.poseId)) return false;
  if (value.bonesFaceBack !== undefined && typeof value.bonesFaceBack !== "boolean") return false;
  if (value.expressionId !== undefined && !isSafeFullVrmOpaqueId(value.expressionId)) return false;
  if (value.expressionWeights !== undefined
    && !isStrictFullVrmNumberRecord(value.expressionWeights, 64, 0, 1)) return false;
  if (value.fingerOverrides !== undefined
    && !isStrictFullVrmFingerOverrides(value.fingerOverrides)) return false;
  if (value.bodyScale !== undefined && !isStrictFullVrmBodyScale(value.bodyScale)) return false;
  if (value.customColors !== undefined && !isStrictFullVrmCustomColors(value.customColors)) return false;
  if (value.materialFx !== undefined && !isStrictFullVrmMaterialFx(value.materialFx)) return false;
  if (value.lighting !== undefined && !isStrictFullVrmLighting(value.lighting)) return false;
  if (value.lightingTone !== undefined && !isStrictFullVrmLightingTone(value.lightingTone)) {
    return false;
  }
  if (value.physics !== undefined && !isStrictFullVrmPhysics(value.physics)) return false;
  if (value.env !== undefined && !["none", "floor", "wall", "room", "outdoor"].includes(String(value.env))) {
    return false;
  }
  for (const key of ["costume", "wardrobe", "props", "sceneProps", "avatarForge"] as const) {
    if (value[key] !== undefined && !isBoundedFullVrmRuntimeData(value[key], { nodes: 0 })) return false;
  }
  return true;
}

/** 외부 저장/공유 데이터가 NaN, Infinity, 과도한 회전을 React/Three 상태에 주입하지 못하게 한다. */
export function normalizeVrmBodyRotation(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(-Math.PI, Math.min(Math.PI, value));
}

function normalizeFullVrmYOffset(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(-10, Math.min(10, Object.is(value, -0) ? 0 : value));
}

/** 히스토리 소유권에 쓰는 모델 ID에서 빈 값·제어문자·과도한 문자열을 제외한다. */
export function normalizeFullVrmModelId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value || value.length > MAX_VRM_MODEL_ID_LENGTH || value !== value.trim()) return undefined;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x1f || codePoint === 0x7f) return undefined;
  }
  return value;
}

/**
 * Undo/redo는 명시적 포즈 이식이 아니다. 소유권이 없거나 현재 모델과 다르면 fail closed한다.
 * 구버전 저장 상태는 명시적 불러오기 경로에서는 계속 사용할 수 있다.
 */
export function canRestoreFullVrmHistoryState(state: FullVrmStateInput, activeModelId: unknown): boolean {
  const stateModelId = normalizeFullVrmModelId(state.modelId);
  const currentModelId = normalizeFullVrmModelId(activeModelId);
  return stateModelId !== undefined && currentModelId !== undefined && stateModelId === currentModelId;
}

export function serializeFullVrmState(
  state: Partial<Omit<FullVrmState, "version" | "ikConstraints">> & {
    version?: 2 | 3;
    ikConstraints?: unknown;
  },
): FullVrmState {
  const poseTranslations = normalizeStudioVrmPoseTranslations(state.poseTranslations)
    ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
  const ikConstraints = parseStudioVrmIkConstraints(state.ikConstraints ?? []) ?? [];
  return {
    version: 3,
    modelId: normalizeFullVrmModelId(state.modelId),
    ...(state.characterDocumentV3 !== undefined ? { characterDocumentV3: state.characterDocumentV3 } : {}),
    poseId: state.poseId,
    ...(state.bonesFaceBack !== undefined ? { bonesFaceBack: state.bonesFaceBack } : {}),
    bones: state.bones || {},
    yOffset: normalizeFullVrmYOffset(state.yOffset),
    poseTranslations,
    ikConstraints: cloneStudioVrmIkConstraints(ikConstraints),
    bodyRotation: normalizeVrmBodyRotation(state.bodyRotation),
    expressionId: state.expressionId,
    expressionWeights: state.expressionWeights,
    costume: state.costume,
    wardrobe: state.wardrobe,
    props: state.props,
    sceneProps: state.sceneProps,
    physics: state.physics,
    bodyScale: state.bodyScale,
    lighting: state.lighting,
    lightingTone: isStrictFullVrmLightingTone(state.lightingTone)
      ? state.lightingTone
      : DEFAULT_STUDIO_VRM_LIGHTING_TONE,
    env: state.env,
    fingerOverrides: state.fingerOverrides,
    materialFx: state.materialFx,
    avatarForge: state.avatarForge,
    customColors: state.customColors,
  };
}

/** Strict external reader: current v3 must contain the exact canonical persistent-IK block. */
export function deserializeFullVrmState(value: unknown): FullVrmState | null {
  if (!isFullVrmStateRecord(value) || (value.version !== 2 && value.version !== 3)) return null;
  const keys = Object.keys(value);
  if (
    keys.some((key) => !FULL_VRM_STATE_KEYS.has(key))
    || !Object.prototype.hasOwnProperty.call(value, "bones")
    || !Object.prototype.hasOwnProperty.call(value, "yOffset")
    || !Object.prototype.hasOwnProperty.call(value, "bodyRotation")
    || !hasStrictFullVrmRuntimeFields(value)
  ) return null;
  const hasPoseTranslations = Object.prototype.hasOwnProperty.call(value, "poseTranslations");
  const normalizedTranslations = hasPoseTranslations
    ? normalizeStudioVrmPoseTranslations(value.poseTranslations)
    : null;
  if (value.version === 2) {
    if (Object.prototype.hasOwnProperty.call(value, "ikConstraints")) return null;
    if (
      hasPoseTranslations
      && (!normalizedTranslations
        || JSON.stringify(normalizedTranslations) !== JSON.stringify(value.poseTranslations))
    ) return null;
  } else {
    if (!Object.prototype.hasOwnProperty.call(value, "ikConstraints")) return null;
    const constraints = parseStudioVrmIkConstraints(value.ikConstraints);
    if (!constraints || JSON.stringify(constraints) !== JSON.stringify(value.ikConstraints)) return null;
    if (
      !hasPoseTranslations
      || !normalizedTranslations
      || JSON.stringify(normalizedTranslations) !== JSON.stringify(value.poseTranslations)
    ) return null;
  }
  if (
    typeof value.yOffset !== "number"
    || normalizeFullVrmYOffset(value.yOffset) !== value.yOffset
    || normalizeVrmBodyRotation(value.bodyRotation) !== value.bodyRotation
    || !isFullVrmStateRecord(value.bones)
  ) return null;
  return serializeFullVrmState(value as FullVrmStateInput);
}

export function applyFullState(vrm: VRM, state: FullVrmStateInput, applyers: {
  applyPose: (
    bones: PoseBoneMap,
    y: number,
    translations: StudioVrmPoseTranslations,
  ) => void;
  applyExpr: (weights: Record<string, number>) => void;
  applyCostume?: (c: unknown) => void;
  applyWardrobe?: (w: unknown) => void;
  applyProps?: (p: unknown) => void;
  applySceneProps?: (p: unknown) => void;
  applyPhysics?: (p: unknown) => void;
  applyMaterialFx?: (fx: VrmMaterialFx) => void;
  applyCustomColors?: (colors: Record<string, string>) => void;
}) {
  if (state.bones) applyers.applyPose(
    stripFingerBones(state.bones),
    state.yOffset ?? 0,
    normalizeStudioVrmPoseTranslations(state.poseTranslations)
      ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
  );
  if (state.expressionWeights) applyers.applyExpr(state.expressionWeights);
  if (state.bodyScale) applyBodyScale(vrm, state.bodyScale);
  if (state.fingerOverrides) applyFingerRotations(vrm, state.fingerOverrides);
  if (state.costume && applyers.applyCostume) applyers.applyCostume(state.costume);
  if (state.wardrobe && applyers.applyWardrobe) applyers.applyWardrobe(state.wardrobe);
  // Full-state 복원은 authoritative 하다. props 필드가 없더라도 빈 배열을 전달해 이전 장착물이
  // 다음 문서에 눌어붙지 않게 하고, 외부/구버전 입력은 반드시 동일 parser를 통과시킨다.
  if (applyers.applyProps) applyers.applyProps(parseVrmProps(state.props));
  if (applyers.applySceneProps) applyers.applySceneProps(parseSceneProps(state.sceneProps));
  if (state.physics && applyers.applyPhysics) applyers.applyPhysics(state.physics);
  if (state.materialFx && applyers.applyMaterialFx) applyers.applyMaterialFx(state.materialFx);
  if (state.customColors && applyers.applyCustomColors) applyers.applyCustomColors(state.customColors);
  // lighting/env applied in scene setup (UI side)
}

export function stripFingerBones(bones: PoseBoneMap): PoseBoneMap {
  const result: PoseBoneMap = {};
  (Object.keys(bones) as VRMHumanBoneName[]).forEach((k) => {
    if (!POSER_FINGER_BONES.includes(k)) {
      result[k] = bones[k];
    }
  });
  return result;
}

/**
 * Pure planner for full state restore (AC2).
 * Returns a plan object with every React state field + stripped bones.
 */
export function planFullStateRestore(state: FullVrmStateInput): {
  modelId?: string;
  strippedBones: PoseBoneMap;
  yOffset: number;
  poseTranslations: StudioVrmPoseTranslations;
  ikConstraints: readonly StudioVrmIkConstraint[];
  bodyRotation: number;
  expressionWeights: Record<string, number>;
  bodyScale?: BodyScale;
  lighting?: LightingParams;
  lightingTone: StudioVrmLightingTone;
  env?: EnvVariant;
  fingerOverrides?: FingerRotationMap;
  costume?: unknown;
  wardrobe?: unknown;
  /** 항상 정규화된 소품 목록. props가 없는 authoritative 상태는 빈 목록으로 복원한다. */
  propsItems: PropInstance[];
  sceneProps: SerializedSceneProps;
  physics?: unknown;
  materialFx?: VrmMaterialFx;
  avatarForge?: unknown;
  customColors?: Record<string, string>;
} {
  return {
    modelId: normalizeFullVrmModelId(state.modelId),
    strippedBones: stripFingerBones(state.bones || {}),
    yOffset: state.yOffset ?? 0,
    poseTranslations: normalizeStudioVrmPoseTranslations(state.poseTranslations)
      ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
    ikConstraints: cloneStudioVrmIkConstraints(
      parseStudioVrmIkConstraints(state.ikConstraints) ?? [],
    ),
    bodyRotation: normalizeVrmBodyRotation(state.bodyRotation),
    expressionWeights: state.expressionWeights || {},
    bodyScale: state.bodyScale,
    lighting: state.lighting,
    lightingTone: isStrictFullVrmLightingTone(state.lightingTone)
      ? state.lightingTone
      : DEFAULT_STUDIO_VRM_LIGHTING_TONE,
    env: state.env,
    fingerOverrides: state.fingerOverrides,
    costume: state.costume,
    wardrobe: state.wardrobe,
    propsItems: parseVrmProps(state.props).items,
    sceneProps: parseSceneProps(state.sceneProps),
    physics: state.physics,
    materialFx: state.materialFx,
    avatarForge: state.avatarForge,
    customColors: state.customColors,
  };
}

/**
 * 공유 PNG와 캔버스 삽입 PNG가 동일한 authoritative full-state 직렬화를 사용하게 한다.
 * 기존 재편집 payload가 기대하는 `vrmProps` 별칭은 유지한다.
 */
export function buildVrmPoseDataUrlMetadata(state: Partial<FullVrmState>, modelName: string) {
  const { props, ...fullState } = serializeFullVrmState(state);
  return {
    tool: "vrm-poser" as const,
    ...fullState,
    modelName,
    vrmProps: props,
  };
}

/**
 * Pure helpers so component handlers can delegate.
 * Tests import and call these (aliased as handle*) to drive the exact shipped restore logic.
 */
export function buildFullVrmStateFromSharedDataUrl(dataUrl: string): FullVrmState | null {
  try {
    const hashIndex = dataUrl.indexOf("#");
    if (hashIndex === -1) return null;
    const hashStr = dataUrl.substring(hashIndex + 1);
    const poseData: unknown = JSON.parse(decodeURIComponent(hashStr));
    if (!isFullVrmStateRecord(poseData)) return null;
    const keys = Object.keys(poseData);
    if (
      keys.some((key) => !FULL_VRM_FRAGMENT_KEYS.has(key))
      || (poseData.tool !== undefined && poseData.tool !== "vrm-poser")
      || (poseData.version !== undefined && poseData.version !== 2 && poseData.version !== 3)
    ) return null;
    const sourceVersion = poseData.version === 3 ? 3 : 2;
    if (sourceVersion === 3) {
      for (const requiredKey of [
        "bones",
        "yOffset",
        "bodyRotation",
        "poseTranslations",
        "ikConstraints",
      ]) {
        if (!Object.prototype.hasOwnProperty.call(poseData, requiredKey)) return null;
      }
    }
    const candidate = {
      version: sourceVersion,
      modelId: poseData.modelId,
      poseId: poseData.poseId,
      bonesFaceBack: poseData.bonesFaceBack,
      bones: poseData.bones || {},
      yOffset: typeof poseData.yOffset === "number" ? poseData.yOffset : 0,
      bodyRotation: sourceVersion === 2 && poseData.bodyRotation === undefined
        ? 0
        : poseData.bodyRotation,
      expressionId: poseData.expressionId,
      expressionWeights: poseData.expressionWeights || {},
      bodyScale: poseData.bodyScale,
      fingerOverrides: poseData.fingerOverrides,
      lighting: poseData.lighting,
      lightingTone: poseData.lightingTone,
      env: poseData.env,
      costume: poseData.costume,
      wardrobe: poseData.wardrobe,
      props: poseData.props != null
        ? parseVrmProps(poseData.props)
        : poseData.vrmProps != null
          ? parseVrmProps(poseData.vrmProps)
          : undefined,
      sceneProps: poseData.sceneProps != null ? parseSceneProps(poseData.sceneProps) : undefined,
      physics: poseData.physics,
      materialFx: poseData.materialFx,
      avatarForge: poseData.avatarForge,
      customColors: poseData.customColors,
      ...(sourceVersion === 3 || Object.prototype.hasOwnProperty.call(poseData, "poseTranslations")
        ? { poseTranslations: poseData.poseTranslations }
        : {}),
      ...(sourceVersion === 3 ? { ikConstraints: poseData.ikConstraints } : {}),
    };
    return deserializeFullVrmState(candidate);
  } catch {
    return null;
  }
}

/** 프리셋 대조는 PNG의 원본 XYZ를 쓰고, 실제 적용할 때만 제어축으로 바꾼다. 방향 목표가 있으면 편집값이다. */
export function readStudioVrmSharedPoseForPlayback(dataUrl: string): FullVrmState | null {
  const full = buildFullVrmStateFromSharedDataUrl(dataUrl);
  if (!full || Object.values(full.bones).some((bone) => bone?.direction)) return full;
  return { ...full, bones: restoreStudioVrmBakedPose(full.bones) };
}

/**
 * Factory so that the real handlers inside the component and the tests
 * use the exact same logic objects.
 * Tests call the returned handle* functions with controlled deps.
 */
export function createFullStateLoadHandlers(deps: {
  savedFullStates: Record<string, FullVrmState>;
  commitFullStateRestore: (s: FullVrmState, vrm: VRM | null) => boolean | void;
  vrmRef: { current: VRM | null };
  setActivePoseId?: (id: string) => void;
  setCustomColors?: (c: Record<string, string>) => void;
  noticeFn?: (noticeKey: string) => void;
}) {
  return {
    handleLoadFullLocal(name: string) {
      const s = deps.savedFullStates[name];
      if (!s) return false;
      return deps.commitFullStateRestore(s, deps.vrmRef.current) !== false;
    },
    handlePasteFullStateFromParsed(s: FullVrmStateInput | null) {
      const full = deserializeFullVrmState(s);
      if (!full) return false;
      return deps.commitFullStateRestore(full, deps.vrmRef.current) !== false;
    },
    handleSelectSharedPose(asset: { dataUrl: string }) {
      const full = readStudioVrmSharedPoseForPlayback(asset.dataUrl);
      if (!full) {
        deps.noticeFn?.("studio.vrmPoser.notice.sharedPoseMissing3dSettings");
        return false;
      }
      if (deps.commitFullStateRestore(full, deps.vrmRef.current) === false) {
        return false;
      }

      if (full.customColors) deps.setCustomColors?.(full.customColors);
      return true;
    },
  };
}
