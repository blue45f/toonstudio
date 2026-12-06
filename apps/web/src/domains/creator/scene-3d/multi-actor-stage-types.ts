/**
 * 다중 캐릭터 3D 스테이지 합성 · 스프링 물리 · 3점 조명 · 크로키 도우미 공유 계약 및 프리셋.
 */

export type Vec3 = readonly [number, number, number];

export const MAX_STAGE_ACTORS = 4 as const;
export const MIN_STAGE_ACTORS = 1 as const;
export const MIN_HEAD_COUNT = 5.0;
export const MAX_HEAD_COUNT = 8.0;
export const STANDARD_DESK_HEIGHT_M = 0.74;

export type InteractionPresetId =
  | "face-to-face"
  | "back-to-back"
  | "cafe-table"
  | "combat-standoff"
  | "reach-out";

export type PropSnapSlot = "deskSurface" | "floorSnap" | "leftHand" | "rightHand";
export type SpringChainKind = "hair" | "cape" | "skirt";
export type LightingMoodId = "morning-sun" | "sunset-backlight" | "night-neon" | "indoor-fluorescent";
export type ActorPostureTag = "neutral" | "dialogue" | "guarded" | "seated" | "combat" | "reaching" | "receiving";

export interface ActorProportionSpec {
  readonly headCount: number;
  readonly shoulderRatio: number;
  readonly limbRatio: number;
  readonly heightCm: number;
}

export interface StageAabb3D {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface TorsoCapsule3D {
  readonly centerBottom: Vec3;
  readonly centerTop: Vec3;
  readonly radiusM: number;
}

export interface StageActor {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly position: Vec3;
  readonly yawDeg: number;
  readonly posture: ActorPostureTag;
  readonly proportion: ActorProportionSpec;
  readonly halfExtents: Vec3;
  readonly torsoCapsule: TorsoCapsule3D;
}

export interface StageProp {
  readonly id: string;
  readonly catalogId: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly snapSlot: PropSnapSlot;
  readonly attachedActorId: string | null;
  readonly supportPropId: string | null;
  readonly position: Vec3;
  readonly halfExtents: Vec3;
  readonly yawDeg: number;
}

export interface MultiActorStageState {
  readonly presetId: InteractionPresetId;
  readonly actors: readonly StageActor[];
  readonly props: readonly StageProp[];
  readonly selectedActorId: string;
  readonly lastResolvedCollisions: number;
}

export interface InteractionPresetDefinition {
  readonly id: InteractionPresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

export interface StagePropCatalogItem {
  readonly catalogId: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly defaultSlot: PropSnapSlot;
  readonly halfExtents: Vec3;
}

export interface CollisionOverlapPair {
  readonly idA: string;
  readonly idB: string;
  readonly overlapX: number;
  readonly overlapY: number;
  readonly overlapZ: number;
  readonly pushDistanceM: number;
}

export interface StageCollisionResult {
  readonly stage: MultiActorStageState;
  readonly iterations: number;
  readonly resolvedCount: number;
  readonly remainingCollisions: number;
  readonly resolvedPairs: readonly CollisionOverlapPair[];
}

export interface SpringPhysicsParams {
  readonly windAngleDeg: number;
  readonly windSpeedMs: number;
  readonly gravityMs2: number;
  readonly stiffness: number;
  readonly damping: number;
  readonly steps?: number;
  readonly enabledChains?: readonly SpringChainKind[];
}

export interface SpringNode3D {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tension: number;
}

export interface SimulatedSpringChain {
  readonly id: string;
  readonly kind: SpringChainKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly anchor: Vec3;
  readonly segmentLengthM: number;
  readonly nodes: readonly SpringNode3D[];
  readonly tipDisplacementM: number;
  readonly capsuleViolations: number;
}

export interface GltfVrmSpringBoneGroup {
  readonly name: string;
  readonly kind: SpringChainKind;
  readonly stiffnessForce: number;
  readonly gravityPower: number;
  readonly gravityDir: Vec3;
  readonly dragForce: number;
  readonly hitRadius: number;
  readonly jointCount: number;
}

export interface SpringSimulationResult {
  readonly params: Required<Omit<SpringPhysicsParams, "enabledChains">> & {
    readonly enabledChains: readonly SpringChainKind[];
  };
  readonly windVector: Vec3;
  readonly chains: readonly SimulatedSpringChain[];
  readonly totalCapsuleViolations: number;
  readonly springBoneExport: {
    readonly schema: "gltf-vrm-springbone/1.0";
    readonly windVector: Vec3;
    readonly colliderCapsule: TorsoCapsule3D;
    readonly jointGroups: readonly GltfVrmSpringBoneGroup[];
  };
}

export interface ThreePointLightChannel {
  readonly role: "key" | "fill" | "rim";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly kelvin: number;
  readonly intensity: number;
  readonly directionVec3: Vec3;
  readonly colorHex: string;
}

export interface ActorLightingSyncEntry {
  readonly actorId: string;
  readonly shadowAzimuthDeg: number;
  readonly shadowLengthRatio: number;
  readonly shadowOffsetXRatio: number;
  readonly shadowOffsetZRatio: number;
  readonly keyHighlightSide: "left" | "right" | "center";
  readonly rimSide: "left" | "right" | "center";
  readonly rimIntensity: number;
}

export interface StageLightingAtmosphere {
  readonly skyTopHex: string;
  readonly horizonHex: string;
  readonly groundHex: string;
  readonly keyBeamHex: string;
  readonly keyBeamOpacity: number;
  readonly fillWashHex: string;
  readonly rimGlowHex: string;
  readonly shadowColorHex: string;
  readonly shadowOpacity: number;
}

export interface CutLightingSyncResult {
  readonly moodId: LightingMoodId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly stageCentroid: Vec3;
  readonly lights: readonly [ThreePointLightChannel, ThreePointLightChannel, ThreePointLightChannel];
  readonly actorSync: readonly ActorLightingSyncEntry[];
  readonly atmosphere: StageLightingAtmosphere;
}

export interface CroquisTimerPreset {
  readonly id: "30s" | "60s" | "120s";
  readonly seconds: number;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly cueKo: string;
  readonly cueEn: string;
}

export interface ActorAnatomyGuide {
  readonly headRadiusM: number;
  readonly headCenterY: number;
  readonly clavicleY: number;
  readonly shoulderHalfWidthM: number;
  readonly ribcageTopY: number;
  readonly ribcageBottomY: number;
  readonly pelvisY: number;
  readonly pelvisHalfWidthM: number;
  readonly kneeY: number;
  readonly elbowY: number;
}

export interface StageExportSnapshot {
  readonly schema: "toonstudio.multi-actor-physics-stage/1.0";
  readonly presetId: InteractionPresetId;
  readonly actorCount: number;
  readonly propCount: number;
  readonly remainingCollisions: number;
  readonly anatomyGuideEnabled: boolean;
  readonly actors: readonly StageActor[];
  readonly props: readonly StageProp[];
  readonly springPhysics: SpringSimulationResult;
  readonly lighting: CutLightingSyncResult;
}

export const INTERACTION_PRESETS: readonly InteractionPresetDefinition[] = [
  { id: "face-to-face", labelKo: "마주보기 대화", labelEn: "Face-to-Face", summaryKo: "두 인물이 대화 거리를 유지하며 시선을 맞추는 기본 컷 구도", summaryEn: "Two actors facing each other at dialogue distance" },
  { id: "back-to-back", labelKo: "등 맞대기", labelEn: "Back-to-Back", summaryKo: "등을 맞대고 사방을 경계하는 협력·긴장 연출 구도", summaryEn: "Allied duo watching opposite directions back to back" },
  { id: "cafe-table", labelKo: "카페 테이블", labelEn: "Cafe Table", summaryKo: "원형 테이블과 머그컵 소품을 사이에 둔 일상 대화 구도", summaryEn: "Two actors seated across a grounded cafe table and mug" },
  { id: "combat-standoff", labelKo: "전투 대치", labelEn: "Combat Standoff", summaryKo: "넓은 간격과 낮은 무게중심, 소품 파지로 긴장을 살린 대치 구도", summaryEn: "Wide action stance with gripped prop across a duel gap" },
  { id: "reach-out", labelKo: "손 내밀기", labelEn: "Reaching Hand", summaryKo: "한쪽이 팔을 뻗고 상대가 시선을 올리는 감정선 대각 구도", summaryEn: "Emotional diagonal staging with one actor reaching forward" },
] as const;

export const STAGE_PROP_CATALOG: readonly StagePropCatalogItem[] = [
  { catalogId: "cafe-round-table", labelKo: "카페 원형 테이블", labelEn: "Cafe Round Table", defaultSlot: "floorSnap", halfExtents: [0.36, 0.37, 0.36] },
  { catalogId: "ceramic-mug", labelKo: "도자기 머그컵", labelEn: "Ceramic Mug", defaultSlot: "deskSurface", halfExtents: [0.055, 0.06, 0.055] },
  { catalogId: "practice-blade", labelKo: "연습용 목검", labelEn: "Practice Wooden Sword", defaultSlot: "rightHand", halfExtents: [0.05, 0.38, 0.05] },
  { catalogId: "sketch-tablet", labelKo: "스케치 패드", labelEn: "Sketch Pad", defaultSlot: "leftHand", halfExtents: [0.12, 0.02, 0.16] },
  { catalogId: "studio-stool", labelKo: "원목 스툴", labelEn: "Wood Stool", defaultSlot: "floorSnap", halfExtents: [0.22, 0.24, 0.22] },
] as const;

export const CROQUIS_TIMER_PRESETS: readonly CroquisTimerPreset[] = [
  { id: "30s", seconds: 30, labelKo: "30초 제스처", labelEn: "30s Gesture", cueKo: "척추 흐름선과 무게중심만 빠르게 포착하세요.", cueEn: "Capture the line of action and center of gravity first." },
  { id: "60s", seconds: 60, labelKo: "60초 실루엣", labelEn: "60s Silhouette", cueKo: "어깨·골반 기울기와 팔다리 등신 비율을 잡으세요.", cueEn: "Establish shoulder/pelvis tilt and limb proportions." },
  { id: "120s", seconds: 120, labelKo: "120초 정밀 크로키", labelEn: "120s Detailed Study", cueKo: "큰 근육 덩어리와 주광 명암 경계를 정리하세요.", cueEn: "Block major muscle masses and key-light shadow borders." },
] as const;

export const LIGHTING_MOOD_SPECS: Readonly<
  Record<
    LightingMoodId,
    {
      readonly labelKo: string;
      readonly labelEn: string;
      readonly key: Omit<ThreePointLightChannel, "role" | "labelKo" | "labelEn" | "directionVec3" | "colorHex">;
      readonly fill: Omit<ThreePointLightChannel, "role" | "labelKo" | "labelEn" | "directionVec3" | "colorHex">;
      readonly rim: Omit<ThreePointLightChannel, "role" | "labelKo" | "labelEn" | "directionVec3" | "colorHex">;
    }
  >
> = {
  "morning-sun": {
    labelKo: "아침 햇살",
    labelEn: "Morning Sunlight",
    key: { azimuthDeg: 38, elevationDeg: 42, kelvin: 5200, intensity: 1.15 },
    fill: { azimuthDeg: -52, elevationDeg: 24, kelvin: 6800, intensity: 0.48 },
    rim: { azimuthDeg: -145, elevationDeg: 36, kelvin: 5800, intensity: 0.52 },
  },
  "sunset-backlight": {
    labelKo: "노을 역광",
    labelEn: "Sunset Backlight",
    key: { azimuthDeg: 142, elevationDeg: 18, kelvin: 3200, intensity: 1.25 },
    fill: { azimuthDeg: -28, elevationDeg: 20, kelvin: 4800, intensity: 0.36 },
    rim: { azimuthDeg: -162, elevationDeg: 26, kelvin: 2700, intensity: 0.92 },
  },
  "night-neon": {
    labelKo: "밤 네온",
    labelEn: "Night Neon",
    key: { azimuthDeg: -58, elevationDeg: 28, kelvin: 7800, intensity: 1.05 },
    fill: { azimuthDeg: 64, elevationDeg: 16, kelvin: 3900, intensity: 0.45 },
    rim: { azimuthDeg: 158, elevationDeg: 32, kelvin: 9200, intensity: 0.88 },
  },
  "indoor-fluorescent": {
    labelKo: "실내 형광등",
    labelEn: "Indoor Fluorescent",
    key: { azimuthDeg: 12, elevationDeg: 68, kelvin: 5600, intensity: 0.96 },
    fill: { azimuthDeg: -85, elevationDeg: 34, kelvin: 5000, intensity: 0.56 },
    rim: { azimuthDeg: 175, elevationDeg: 52, kelvin: 6200, intensity: 0.34 },
  },
};

export const DEFAULT_SPRING_PARAMS: Readonly<
  Required<Omit<SpringPhysicsParams, "enabledChains">> & {
    readonly enabledChains: readonly SpringChainKind[];
  }
> = {
  windAngleDeg: 15,
  windSpeedMs: 4.5,
  gravityMs2: 9.81,
  stiffness: 0.48,
  damping: 0.34,
  steps: 36,
  enabledChains: ["hair", "cape", "skirt"],
};

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function deriveHeightCm(headCount: number, limbRatio: number): number {
  const safeHeads = clampNumber(headCount, MIN_HEAD_COUNT, MAX_HEAD_COUNT);
  const safeLimb = clampNumber(limbRatio, 0.8, 1.25);
  const baseCm = 136 + (safeHeads - 5.0) * 14.5;
  return Math.round(clampNumber(baseCm * (0.72 + 0.28 * safeLimb), 125, 205));
}
