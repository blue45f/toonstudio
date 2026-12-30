import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import { normalizedRotation } from "../contracts/studio-bg3d-scene-document-primitives";
import { resolveStudio3dUploadLimitPolicy } from "../import-safety/studio-3d-upload-limit-policy";
import { isStudioArtworkOriginal } from "../lift3d/studio-lift3d-prop-file";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import type {
  StudioGeneric3dClassification,
  StudioGeneric3dSourceFormat,
} from "../workspace/generic-3d-model-mode";
import {
  normalizeStudioGeneric3dClassification,
  normalizeStudioGeneric3dSourceFormat,
  parseStudioGeneric3dWorkflowMetadata,
} from "../workspace/generic-3d-workflow-metadata";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { isStageHandProp } from "./studio-stage-grip-shapes";
import type { Bg3dModelImportItem, Bg3dModelUploadSource } from "./bg3d-model-library";
import type { StudioBg3dGlbValidationPolicy } from "./studio-bg3d-device-quality";
import { applyStudioBg3dImageCharacterDefaults, readStudioBg3dImageCharacterSource } from "./studio-bg3d-image-character-source";
import type { StudioBg3dImportFile, StudioBg3dImportPlanItem } from "./studio-bg3d-model-import";
import {
  measureStudioBg3dPlacementAsset,
  placeStudioBg3dCatalogFurniture,
  type StudioBg3dCatalogMount,
} from "./studio-bg3d-model-metric-placement";
import {
  copyStudioBg3dMetricInstanceScale,
  resolveStudioBg3dMetricInstanceScale,
  StudioBg3dModelMetricPolicyError,
} from "./studio-bg3d-model-metric-policy";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { planStageGuestGaze, planStagePairGaze } from "./studio-stage-guest-gaze";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { planImportedArmRest } from "./studio-stage-imported-arm-rest";
import { buildStageActingHandOverrides } from "./studio-stage-acting-hand";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { placeStageImport, projectStageFloorSize, type StageImportLayout } from "./studio-stage-scene-offset";
import { WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { CERAMIC_WORKSHOP, WORKSHOP_SCENE } from "./studio-stage-workshop";

interface AdditionalPropPlacement {
  readonly position: readonly [number, number, number];
  readonly rotationYRadians: number;
  readonly heightMeters?: number;
}

/** 파일별 초기 배치. 위치는 모델 원점이 아니라 바닥 중앙이 닿을 장면 좌표다. */
export interface StudioBg3dImportPlacement {
  /** AI 도구에서 받은 모델은 입력 경로를 보존하고 원본 반출 권리는 별도 확인한다. */
  readonly source?: "studio-generated" | "user-file";
  readonly classification?: StudioGeneric3dClassification;
  /** 장면 카드의 묶음을 확인한 소품에만 전달한다. 실제 소속은 배치가 끝난 인스턴스에 기록한다. */
  readonly stageSceneId?: string;
  /** 빈 장면에서 단독 배역을 고른 순간 허용된 첫 구도 요청. 원고에는 카메라 결과만 기록한다. */
  readonly frameFirstActor?: true;
  /** 함께 배치하는 두 배역만 상대 눈높이에 맞춘다. 카메라를 고정해도 유지한다. */
  readonly mutualGaze?: true;
  readonly stageLayout?: StageImportLayout;
  readonly heightMeters?: number;
  readonly position?: readonly [number, number, number];
  readonly rotationYRadians?: number;
  /** 외부 GLB의 정면을 자동 배치 또는 지정석 방향에서 90도 단위로 보정한다. */
  readonly yawOffsetRadians?: number;
  readonly relaxedPose?: boolean;
  readonly relaxedHands?: boolean;
  /** 새로 불러오는 인물의 목과 머리를 맞출 주연의 눈 중심이다. 원고에는 좌표를 저장하지 않는다. */
  readonly guestGazeTarget?: readonly [number, number, number];
  readonly poseId?: string;
  readonly label?: string;
  /** 같은 GLB 소품의 추가 위치. 첨부나 복원용 문서에는 기록하지 않는다. */
  readonly additionalPlacements?: readonly AdditionalPropPlacement[];
  /** 불러오는 동안에만 쓰는 요청이다. 원고에는 계산한 팔 자세와 손 소품 연결만 남긴다. */
  readonly gripTarget?: import("./studio-stage-hand-prop").StageGripTarget;
}

export function studioBg3dPlacementIngress(
  placement: StudioBg3dImportPlacement | undefined,
  file?: Bg3dModelUploadSource,
  rights?: Bg3dModelImportItem["rights"],
) {
  if (placement?.source === "studio-generated" && placement.classification === "prop"
    && isStudioArtworkOriginal(file, rights)) {
    return { kind: "studio-generated", modelFileExport: "allowed" } as const;
  }
  return placement?.source
    ? { kind: placement.source, modelFileExport: "unknown" } as const
    : { kind: "user-file", modelFileExport: "allowed" } as const;
}

export type StudioBg3dImportPlacements = readonly (StudioBg3dImportPlacement | undefined)[];

function validCoordinate(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= 10_000;
}

function validPosition(value: unknown): value is readonly [number, number, number] {
  return Array.isArray(value) && value.length === 3
    && validCoordinate(value[0]) && validCoordinate(value[1]) && validCoordinate(value[2]);
}

function copyAdditionalProp(item: AdditionalPropPlacement, useAuthoredSize: boolean): AdditionalPropPlacement {
  if (!item || !validPosition(item.position) || !validCoordinate(item.rotationYRadians)
    || (item.heightMeters === undefined ? !useAuthoredSize
      : useAuthoredSize || !validCoordinate(item.heightMeters) || item.heightMeters <= 0)
    || Object.keys(item).some(key => !["position", "rotationYRadians", "heightMeters"].includes(key))) {
    throw new StudioBg3dModelMetricPolicyError();
  }
  return { position: [...item.position], rotationYRadians: item.rotationYRadians, heightMeters: item.heightMeters };
}

/** 요청자가 전달한 좌표 배열을 디코드 대기 중 바꾸더라도 이미 검사한 자리만 배치한다. */
function copyPropPlacements(placement: StudioBg3dImportPlacement | undefined, format: string | undefined): StudioBg3dImportPlacement | undefined {
  if (!placement || placement.additionalPlacements === undefined) return placement;
  const extra = placement.additionalPlacements;
  // 같은 파일의 모든 자리는 원본 단위를 따르거나 각자 높이를 지정한다. 두 기준을 섞지 않는다.
  const useAuthoredSize = placement.heightMeters === undefined;
  if (format !== "glb" || placement.classification !== "prop" || placement.relaxedPose || placement.poseId
    || placement.relaxedHands || !validPosition(placement.position)
    || (!useAuthoredSize && (!validCoordinate(placement.heightMeters) || placement.heightMeters <= 0))
    || (placement.rotationYRadians !== undefined && !validCoordinate(placement.rotationYRadians))
    || !Array.isArray(extra) || extra.length < 1 || extra.length > 2) {
    throw new StudioBg3dModelMetricPolicyError();
  }
  return { ...placement, position: [...placement.position], additionalPlacements: Array.from(extra, item => copyAdditionalProp(item, useAuthoredSize)) };
}

function acceptsGuestGaze(placement: StudioBg3dImportPlacement) {
  return placement.relaxedHands && (placement.poseId === "relaxed-stand" || (placement.poseId === "chair-seated"
    && placement.relaxedPose && validPosition(placement.position) && Number.isFinite(placement.rotationYRadians)));
}

export function snapshotStudioBg3dImportPlacements(
  placements: StudioBg3dImportPlacements, formats: readonly string[],
): StudioBg3dImportPlacements {
  const pairCount = placements.filter(item => item?.mutualGaze).length;
  return placements.map((placement, index) => {
    if (placement?.stageSceneId !== undefined && (formats[index] !== "glb" || placement.classification !== "prop"
      || placement.source || placement.stageLayout || placement.gripTarget || placement.additionalPlacements
      || placement.relaxedPose || placement.poseId || !validPosition(placement.position)
      || (placement.stageSceneId === WORKSHOP_SCENE.id
        ? placements.length !== WORKSHOP_SCENE.models.length || pairCount !== 2
        : !WEBTOON_STAGE_SCENES.some(scene => scene.id === placement.stageSceneId)))) {
      throw new StudioBg3dModelMetricPolicyError();
    }
    if (placement?.mutualGaze !== undefined && (placement.mutualGaze !== true || pairCount !== 2
      || formats[index] !== "glb" || placement.classification !== "character"
      || placement.source || !placement.position || !validPosition(placement.position) || !placement.poseId
      || placement.guestGazeTarget || placement.gripTarget || placement.additionalPlacements)) {
      throw new StudioBg3dModelMetricPolicyError();
    }
    if (placement?.yawOffsetRadians !== undefined && (placements.length !== 1 || formats[index] !== "glb"
      || !placement.source || placement.heightMeters === undefined || placement.additionalPlacements
      || ![0, Math.PI / 2, -Math.PI / 2, Math.PI, -Math.PI].includes(placement.yawOffsetRadians))) {
      throw new StudioBg3dModelMetricPolicyError();
    }
    if (placement?.frameFirstActor !== undefined && (placement.frameFirstActor !== true || placements.length !== 1
      || formats[index] !== "glb" || placement.source || placement.classification !== "character" || !placement.relaxedPose
      || placement.relaxedHands || placement.guestGazeTarget || !placement.position || placement.heightMeters === undefined)) {
      throw new StudioBg3dModelMetricPolicyError();
    }
    if (placement?.guestGazeTarget !== undefined) {
      if (formats[index] !== "glb" || placement.classification !== "character"
        || !acceptsGuestGaze(placement) || (placement.poseId === "chair-seated" && placements.length !== 1)
        || placement.additionalPlacements || placement.gripTarget
        || !validPosition(placement.guestGazeTarget)) throw new StudioBg3dModelMetricPolicyError();
      return {
        ...placement, ...(placement.position && { position: [...placement.position] as const }),
        guestGazeTarget: [...placement.guestGazeTarget] as const,
      };
    }
    const target = placement?.gripTarget;
    if (target === undefined) return copyPropPlacements(placement, formats[index]);
    if (placements.length !== 1 || formats[index] !== "glb" || placement?.classification !== "prop"
      || placement.additionalPlacements || placement.relaxedPose || placement.relaxedHands || placement.poseId
      || placement.position || placement.heightMeters !== undefined || placement.rotationYRadians !== undefined
      || !target || (target.hand !== "left" && target.hand !== "right")
      || typeof target.actorId !== "string" || !target.actorId.trim()
      || typeof target.actorModelId !== "string" || !target.actorModelId.trim()
      || !isStageHandProp(target.assetId)) {
      throw new StudioBg3dModelMetricPolicyError();
    }
    return { ...placement, gripTarget: { ...target } };
  });
}

/** 노드는 자리마다 계산하고 가져오기·해시·첨부 예산은 원본 단위를 유지한다. */
export function studioBg3dExtraPropCount(placements: StudioBg3dImportPlacements, replacing: boolean) {
  const count = placements.reduce((total, item) => total + (item?.additionalPlacements?.length ?? 0), 0);
  if (replacing && (count || placements.some(item => item?.gripTarget || item?.guestGazeTarget))) {
    throw new StudioBg3dModelMetricPolicyError();
  }
  return count;
}

/** 일반 가져오기 플래너보다 먼저 읽는 VRM 원본에도 기기와 문서의 용량 한도를 적용한다. */
export function assertStudioBg3dVrmUploadBudget(
  files: readonly File[],
  policy: StudioBg3dGlbValidationPolicy,
  runtime: typeof import("./studio-bg3d-model-import"),
): void {
  const avatars = files.filter(file => /\.vrm$/iu.test(file.name));
  if (!avatars.length) return;
  const { StudioBg3dModelImportError } = runtime;
  if (files.length > runtime.STUDIO_BG3D_IMPORT_MAX_FILES) throw new StudioBg3dModelImportError("too-many-files");
  if (avatars.length > runtime.STUDIO_BG3D_IMPORT_MAX_MODELS) throw new StudioBg3dModelImportError("too-many-models");
  const limits = resolveStudio3dUploadLimitPolicy({ profile: policy.profile });
  const maxBytes = Math.min(limits.maxLocalVrmBytes, policy.budgets[policy.profile].complexity.maxModelBytes);
  let total = 0;
  for (const file of avatars) {
    if (!Number.isSafeInteger(file.size) || file.size <= 0) throw new StudioBg3dModelImportError("empty-file");
    if (file.size > maxBytes) throw new StudioBg3dModelImportError("file-too-large");
    total += file.size;
    if (total > limits.maxLocalBatchTotalBytes) throw new StudioBg3dModelImportError("total-too-large");
  }
}

/** 텍스처·MTL 등 동반 파일이 목록에서 빠져도 원본 파일과 인물 정보가 엇갈리지 않게 한다. */
export function planStudioBg3dImportPlacements(
  files: readonly File[],
  vrmFiles: ReadonlySet<File>,
  items: readonly StudioBg3dImportPlanItem[],
  requested?: readonly StudioBg3dImportPlacement[],
): StudioBg3dImportPlacements {
  if (!requested && !vrmFiles.size) return [];
  if (requested && (requested.length !== files.length || items.length !== files.length)) {
    throw new Error("import-placement-count");
  }
  const byFile = new Map<StudioBg3dImportFile, StudioBg3dImportPlacement>();
  for (const [index, file] of files.entries()) {
    const options = requested?.[index];
    const vrm = vrmFiles.has(file);
    if (requested && !options) throw new Error("import-placement-missing");
    if (!vrm && !options) continue;
    const { classification, heightMeters, position, rotationYRadians, relaxedPose, relaxedHands, poseId, label } = options ?? {};
    const stageLayout = options?.stageLayout;
    if ((stageLayout && (!options?.source || files.length !== 1 || heightMeters === undefined
      || !["character", "set", "prop"].includes(stageLayout.role)
      || classification !== (stageLayout.role === "character" ? "character" : "prop")
      || position || rotationYRadians !== undefined || options.gripTarget || options.additionalPlacements))
      || (options?.source !== undefined && options.source !== "studio-generated" && options.source !== "user-file")
      || (classification !== undefined && !normalizeStudioGeneric3dClassification(classification))
      || (vrm && classification !== undefined && classification !== "character")
      || (heightMeters !== undefined && (!validCoordinate(heightMeters) || heightMeters <= 0))
      || (position !== undefined && !validPosition(position))
      || (rotationYRadians !== undefined && !Number.isFinite(rotationYRadians))
      || (relaxedPose !== undefined && typeof relaxedPose !== "boolean")
      || (relaxedHands !== undefined && (typeof relaxedHands !== "boolean" || !vrm || !poseId))
      || (label !== undefined && (typeof label !== "string" || !label.trim() || label.length > 64 || /\p{Cc}/u.test(label)))
      || (poseId !== undefined && ((!vrm && classification !== "character")
        || !STUDIO_STAGE_ACTING_POSE_PRESETS.some(preset => preset.id === poseId)))) {
      throw new StudioBg3dModelMetricPolicyError();
    }
    byFile.set(file, {
      ...(options?.source && { source: options.source }),
      ...(options?.stageSceneId !== undefined && { stageSceneId: options.stageSceneId }),
      ...(options?.yawOffsetRadians !== undefined && { yawOffsetRadians: options.yawOffsetRadians }),
      ...(options?.frameFirstActor !== undefined && { frameFirstActor: options.frameFirstActor }),
      ...(options?.mutualGaze !== undefined && { mutualGaze: options.mutualGaze }),
      ...(stageLayout && { stageLayout: {
        ...stageLayout, right: { ...stageLayout.right }, obstacles: stageLayout.obstacles.map(box => ({ ...box })),
      } }),
      ...(options?.guestGazeTarget !== undefined && { guestGazeTarget: options.guestGazeTarget }),
      ...(options?.gripTarget !== undefined && { gripTarget: options.gripTarget }),
      ...(options?.additionalPlacements !== undefined && { additionalPlacements: options.additionalPlacements }),
      classification: vrm ? "character" : classification,
      heightMeters,
      position: position && [...position],
      rotationYRadians,
      relaxedPose: relaxedPose ?? (vrm || Boolean(options?.source && classification === "character")),
      ...(relaxedHands ? { relaxedHands } : {}),
      ...(poseId ? { poseId } : {}),
      ...(label ? { label: label.trim() } : {}),
    });
  }
  const placements = items.map(({ primary }) => byFile.get(primary));
  if (placements.filter(Boolean).length !== byFile.size) throw new Error("import-placement-unmatched");
  return snapshotStudioBg3dImportPlacements(placements, items.map(item => item.format));
}

/**
 * 보관함은 같은 해시를 한 번만 돌려준다. 실제 중복이 있을 때만 바이트를 다시 읽어
 * 각 저장 레코드에 대응하는 원본 인덱스를 복구한다. 같은 모델의 VRM 출처를 우선한다.
 */
export async function studioBg3dUniqueImportIndexes(
  inputs: readonly Bg3dModelUploadSource[],
  records: readonly { readonly contentHash: string }[],
  placements: StudioBg3dImportPlacements,
  signal: AbortSignal,
): Promise<number[]> {
  const byHash = new Map<string, number>();
  for (const [index, input] of inputs.entries()) {
    signal.throwIfAborted();
    const bytes = await input.arrayBuffer();
    signal.throwIfAborted();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const key = "sha256:" + Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
    if (!byHash.has(key) || placements[index]?.classification === "character") byHash.set(key, index);
  }
  if (byHash.size !== records.length) throw new Error("import-record-count");
  return records.map(({ contentHash }) => {
    const index = byHash.get(contentHash);
    if (index === undefined) throw new Error("import-record-missing");
    return index;
  });
}

/** 렌더용 분류와 원고에 저장되는 분류를 같은 첨부 정보에서 가져온다. */
export function studioBg3dImportedWorkflowMaps(
  records: readonly { readonly id: string }[],
  attachments: ReadonlyMap<string, StudioBg3dModelAttachment>,
  formats: readonly StudioGeneric3dSourceFormat[],
) {
  const importedFormats = new Map<string, StudioGeneric3dSourceFormat>();
  const importedClassifications = new Map<string, StudioGeneric3dClassification>();
  for (const [index, { id }] of records.entries()) {
    const workflow = parseStudioGeneric3dWorkflowMetadata(attachments.get(id));
    importedFormats.set(id, workflow?.sourceFormat ?? normalizeStudioGeneric3dSourceFormat(formats[index]) ?? "glb");
    if (workflow?.classification) importedClassifications.set(id, workflow.classification);
  }
  return { importedFormats, importedClassifications };
}

/** 서로 바라보도록 지정한 두 인물의 발 위치와 눈높이를 실제 배치에서 구한다. */
export function faceImportedStagePair(
  scene: BgCustomModelInstance[],
  actors: ReadonlyMap<string, Pick<StudioBg3dModelRootCacheEntry, "root" | "joints" | "record">>,
): BgCustomModelInstance[] {
  if (actors.size !== 2) return scene;
  const pair = scene.flatMap((model, index) => {
    const cached = actors.get(model.id);
    return cached ? [{ index, model, root: cached.root, joints: cached.joints, contentHash: cached.record.contentHash }] : [];
  });
  if (pair.length !== 2) return scene;
  const change = planStagePairGaze(pair[0], pair[1], "gaze");
  if (typeof change === "string") return scene;
  const result = [...scene];
  result[pair[0].index] = change[0];
  result[pair[1].index] = change[1];
  return result;
}

type PlacementCache = Pick<StudioBg3dModelRootCacheEntry, "root" | "normalizationScale" | "joints"> & {
  readonly animations?: StudioBg3dModelRootCacheEntry["animations"];
  readonly record?: Pick<StudioBg3dModelRootCacheEntry["record"], "contentHash">;
};

/** 배치 계획과 실제로 디코딩한 GLB가 같은 장면의 소품일 때만 최초 좌표를 보관한다. */
function recordStageProp(model: BgCustomModelInstance, placement: StudioBg3dImportPlacement, cached: PlacementCache): BgCustomModelInstance {
  const { stageSceneId: sceneId } = placement;
  if (!sceneId || !cached.record || placement.classification !== "prop" || placement.source || placement.stageLayout
    || placement.additionalPlacements || placement.gripTarget) return model;
  const scene = WEBTOON_STAGE_SCENES.find(item => item.id === sceneId);
  const matches = scene?.members.some(member => (["desktop", "mobile"] as const).some(profile => {
    const entry = webtoonStageModel(member.model, profile);
    return entry.kind === "stage-prop" && cached.record?.contentHash === "sha256:" + entry.sha256;
  }));
  const workshop = sceneId === WORKSHOP_SCENE.id && cached.record.contentHash === "sha256:" + CERAMIC_WORKSHOP.sha256;
  if (!matches && !workshop) return model;
  // 배경 방향과 소품의 원래 각도를 합치면 ±π를 넘을 수 있다. 저장·복원과 같은 범위로 두 좌표를 맞춘다.
  const rotation = normalizedRotation(model.rotation);
  const stagePlacement = {
    ownerId: model.id, sceneId, position: [...model.position] as const, rotation, scale: [...model.scale] as const,
  };
  return { ...model, rotation: [...rotation], stagePlacement };
}

/** 한 번 검사한 원본의 경계와 바닥 중심을 공유하되 선택·편집 대상은 각각 새로 만든다. */
export function createStudioBg3dImportedInstances(
  modelId: string, existingCount: number, scale: [number, number, number], cached: PlacementCache,
  mount: StudioBg3dCatalogMount | undefined, placement: StudioBg3dImportPlacement | undefined,
  onFrame?: (camera: StudioStageInitialCamera) => void,
): BgCustomModelInstance[] {
  const extra = placement?.additionalPlacements;
  if (extra && readStudioBg3dImageCharacterSource(cached.root)) throw new StudioBg3dModelMetricPolicyError();
  const frame = !extra && placement?.heightMeters !== undefined
    && (placement.source || (placement.frameFirstActor && existingCount === 0)) ? onFrame : undefined;
  const bounds = extra || frame ? measureStudioBg3dPlacementAsset(cached.root) : undefined;
  return [placement, ...(extra ?? [])].map((target, offset) => {
    const instance = createBgCustomModelInstance(modelId, existingCount + offset, scale);
    const placed = placeStudioBg3dImportedModel(instance, cached, mount, target, bounds);
    if (frame && bounds) {
      const pose = placement?.frameFirstActor && placed.pose;
      frame(frameExternalStageModel(placed, pose?.enabled ? measureOpeningPose(cached.root, pose) : bounds, placement?.yawOffsetRadians));
    }
    return extra ? placed : applyStudioBg3dImageCharacterDefaults(placed, cached.root);
  });
}

/** 팔을 벌린 원본의 폭에 맞추면 세로 컷에서 인물이 작아진다. 첫 배역만 렌더와 같은 복제본에서 잰다. */
function measureOpeningPose(root: PlacementCache["root"], pose: NonNullable<BgCustomModelInstance["pose"]>) {
  const copy = clone(root);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(pose);
  return measureStudioBg3dPlacementAsset(copy);
}

/** 배치한 모델의 바닥 중심과 실측 크기로 첫 구도를 잡는다. */
export function frameExternalStageModel(
  placed: BgCustomModelInstance,
  { size, localInsertionPoint }: ReturnType<typeof measureStudioBg3dPlacementAsset>,
  yawOffsetRadians = 0,
): StudioStageInitialCamera {
  const yaw = placed.rotation[1], scale = placed.scale[0];
  const [x, floor, z] = studioBg3dPositionAtContact(placed.position, localInsertionPoint, yaw, -scale);
  // 모델과 카메라가 함께 돌면 사용자가 바꾼 정면이 첫 화면에 반영되지 않는다.
  const cameraYaw = yaw - yawOffsetRadians;
  const { width, depth } = projectStageFloorSize(size[0] * scale, size[2] * scale, yawOffsetRadians);
  const height = size[1] * scale;
  const fovDegrees = 32;
  // 인물·소품이 가장 가까운 면에서도 프레임의 80% 이내에 들어가도록 한다.
  const halfFrame = Math.max(0.08, height * 0.625);
  const distance = halfFrame / Math.tan(fovDegrees * Math.PI / 360) + depth / 2;
  const center = floor + height / 2;
  return {
    target: [x, center, z],
    position: [x + Math.sin(cameraYaw) * distance, center, z + Math.cos(cameraYaw) * distance],
    fovDegrees,
    bundleFrame: { width: width * 0.625 / halfFrame, height: 1, farDepth: distance + depth / 2 },
  };
}

/** 몸을 돌려도 GLB 원점 대신 원본 발판 중심이 지정석에 놓여야 한다. */
export function studioBg3dPositionAtContact(
  [px, py, pz]: readonly [number, number, number],
  [x, y, z]: readonly [number, number, number],
  yaw: number,
  scale: number,
): [number, number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [
    px - (c * x + s * z) * scale,
    py - y * scale,
    pz - (c * z - s * x) * scale,
  ];
}

/** 공유 캐시와 이전 선택을 건드리지 않고 가져오기 한 건에 포함할 최종 인스턴스를 만든다. */
export function placeStudioBg3dImportedModel(
  instance: BgCustomModelInstance,
  cached: PlacementCache,
  mount: StudioBg3dCatalogMount | undefined,
  placement: StudioBg3dImportPlacement | undefined,
  bounds?: ReturnType<typeof measureStudioBg3dPlacementAsset>,
): BgCustomModelInstance {
  // 자유 배치에서 방향만 고른 경우에는 원본 기준점 주위로 돌린다. 지정한 좌표에는 바닥 중앙을 맞춘다.
  if (!placement || (placement.classification !== "character" && !placement.position
    && (placement.rotationYRadians === undefined || mount === "free") && placement.heightMeters === undefined)) {
    const placed = mount ? placeStudioBg3dCatalogFurniture(instance, cached, mount) : instance;
    return placement?.rotationYRadians === undefined ? placed
      : { ...placed, rotation: [0, placement.rotationYRadians % (2 * Math.PI), 0] };
  }
  const { size, localInsertionPoint } = bounds ?? measureStudioBg3dPlacementAsset(cached.root);
  const scale = placement.heightMeters === undefined
    ? resolveStudioBg3dMetricInstanceScale("authored-metres", cached)[0]
    : placement.heightMeters / size[1];
  const yawOffset = placement.yawOffsetRadians ?? 0;
  const automatic = placement.stageLayout && placeStageImport(
    placement.stageLayout, size[0] * scale, size[2] * scale, size[1] * scale, yawOffset,
  );
  const yaw = (automatic?.rotationYRadians ?? (placement.rotationYRadians ?? 0) + yawOffset) % (2 * Math.PI);
  const base = placement.position ?? automatic?.position ?? (placement.source ? [0, 0, 0] as const : instance.position);
  const position = studioBg3dPositionAtContact(base, localInsertionPoint, yaw, scale);
  if (!position.every(validCoordinate) || !size.every(value => validCoordinate(value * scale))) {
    throw new StudioBg3dModelMetricPolicyError();
  }
  const placed: BgCustomModelInstance = {
    ...instance, position, rotation: [0, yaw, 0], scale: copyStudioBg3dMetricInstanceScale([scale, scale, scale]),
  };
  if (!placement.relaxedPose && !placement.poseId) return recordStageProp(placed, placement, cached);
  const poseId = placement.poseId ?? "relaxed-stand";
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(candidate => candidate.id === poseId);
  if (!preset || !cached.joints.length) {
    if (placement.poseId) throw new Error("import-pose-unavailable");
    return placed;
  }
  const byCanonicalKey = new Map<string, PlacementCache["joints"][number]>();
  for (const joint of cached.joints) {
    if (!byCanonicalKey.has(joint.canonicalKey) || joint.key === joint.canonicalKey) {
      byCanonicalKey.set(joint.canonicalKey, joint.key === joint.canonicalKey ? joint : { ...joint, key: joint.canonicalKey });
    }
  }
  const descriptors = [...byCanonicalKey.values()];
  const external = Boolean(placement.source && !placement.poseId);
  if (external && (placement.classification !== "character" || cached.animations?.length)) return placed;
  const joints = external ? planImportedArmRest(cached.root, descriptors)
    : buildStagePoseJointOverrides(descriptors, preset, size);
  if (!joints.length && placement.poseId) throw new Error("import-pose-unavailable");
  if (!joints.length) return placed;
  const fingers = external ? [] : buildStageActingHandOverrides(descriptors, poseId, placement.relaxedHands);
  const pose = normalizeStudioBg3dPoseLayer({
    enabled: true, weight: 1,
    joints: [...joints, ...fingers].map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation })),
  });
  if (!pose || pose.joints.length !== joints.length + fingers.length) throw new Error("import-pose-unavailable");
  if (external) return { ...placed, pose };
  const grounded = groundBgCustomModelPose(placed, { ...placed, pose }, cached.root, cached.record?.contentHash);
  if (!placement.guestGazeTarget || placement.classification !== "character"
    || !acceptsGuestGaze(placement) || !cached.record) return grounded;
  // 마스코트와 장신 인물의 키 차이가 커도 좌우 시선은 유지하고, 상하 각도만 편안한 범위로 제한한다.
  const facing = planStageGuestGaze({
    model: grounded, root: cached.root, joints: cached.joints, contentHash: cached.record.contentHash,
  }, placement.guestGazeTarget, { clampPitch: poseId === "relaxed-stand" });
  return typeof facing === "string" ? grounded : facing;
}
