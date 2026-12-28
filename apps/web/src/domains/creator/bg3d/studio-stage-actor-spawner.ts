/** 무대에 배경·인물·소품을 함께 불러오고 두 사람의 위치와 시선을 맞춘다. */
import { planWebtoonStageScene, WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { WORKSHOP_SCENE } from "./studio-stage-workshop";
import { planStageBackdrop } from "./studio-stage-backdrop-placement";
import { stageMascotPair } from "./studio-stage-mascot-pair";
import { fetchBundledStageFile } from "./studio-stage-bundled-records";
import { getLang } from "@/shared/lib/i18n";
import { resolveBundledVrmDisplayName } from "../vrm/studio-vrm-display-name";
import { readStageVerticalExtent } from "./studio-stage-model-contact";
import { stageModelSoleY } from "./studio-stage-floor-contact";
import { stageSoleLift } from "./studio-bg3d-pose-grounding";
import { measureStageWorkshopHeight } from "./studio-stage-workshop-height";
import { captureStageCastLayout, placeBundleCast, placeStageCast, readStageCastFrame, type StageCastFrameHint } from "./studio-stage-cast-placement";
import { isStageSupportModel, stageSupportRooms, stageSupportYAt } from "./studio-stage-support-surface";
import { readStudioBg3dObjectWorldBounds, type BgViewportApi } from "./studio-bg3d-camera-application";
import { studioBg3dModelRequestUrl } from "./studio-bg3d-model-request-url";
import { isStudioStageCastModel, findStudioStageActorCatalogEntry, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS, type StudioBg3dWebtoonAtmospherePreset, type StudioBg3dWebtoonAtmospherePresetId } from "./studio-bg3d-lighting-studio";
import { captureStudioStageReplacement, type StudioStageImportReplacement, type StudioStageSettingItem, type StudioStageTemplateSwitch } from "./studio-bg3d-selected-model-replacement";
import type { StudioBg3dPoseLayer, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { planStageDialogueLayout, planStageDialogueTurn, type StageDialogueSpacing } from "./studio-stage-dialogue-layout";
import { stageDialogueSeating } from "./studio-stage-dialogue-seating";
import { captureStageRecast } from "./studio-stage-recast-target";
import { captureStageImportLayout, placeStageSetBehindCast, replacementOffset, resolveStageSceneOffset, type StageImportLayout, type StageImportMark } from "./studio-stage-scene-offset";
import { captureStageSettingFit } from "./studio-stage-setting-fit";
import { captureStageBackdropReplacement } from "./studio-stage-backdrop-replacement";
import { findStageCompanion } from "./studio-stage-character-props";
import { captureStageCompanionPlacement } from "./studio-stage-companion-placement";
import type { StudioStageImportSession, StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { sha256HexPortable } from "../studio-sha256";
import { commitStageFormationOnHost, type StageFormation, type StageFormationPatch } from "./studio-stage-formation";
import {
  hasStagePlacement, resolveStageCast, stageDialoguePlacementIssue,
  type StageDialogueHost, type StageDialogueSelection, type StudioStageModel,
} from "./studio-stage-dialogue-pair";
import type { Camera, Object3D } from "three";
import { captureStageActorPlacement, type StudioBg3dPlacementRequestHost } from "./studio-bg3d-placement-request";
import type { StudioBg3dImportPlacement } from "./studio-bg3d-import-placement";
import type { StudioBg3dCatalogMount } from "./studio-bg3d-model-metric-placement";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";

import type { AssetShelfEntry } from "./StudioBg3dAssetShelf";
import type { StudioShared3dCharacterTransformCommitHandler } from "../workspace/shared-3d-scene-bridge";

export { readStudioStageReplacementTarget } from "./studio-bg3d-selected-model-replacement";

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a;

export interface StudioStageSpawnerHostLike extends StageDialogueHost, StudioBg3dPlacementRequestHost {
  readonly setStageCastFrameHint?: (hint: StageCastFrameHint | null) => void;
  readonly viewportApiRef?: { readonly current: Partial<Pick<BgViewportApi, "readView" | "readFramingState">> | null };
  readonly physicsRuntimeSourceRef?: { readonly current?: {
    readonly customModels?: readonly StudioStageModel[];
    readonly primitives?: readonly { readonly id: string; readonly parentId?: string | null; readonly linkedSourceId?: string }[];
    readonly document?: Pick<StudioBg3dSceneDocument, "nodes" | "shots"> & {
      readonly camera?: StudioBg3dSceneDocument["camera"];
      readonly output?: Pick<StudioBg3dSceneDocument["output"], "objectScope" | "exportAspectRatio">;
    };
  } };
  readonly sceneRecoveryError?: string | null;
  readonly canRecastStageFamily?: (ids: readonly string[]) => boolean;
  readonly primitiveObjectsRef?: { readonly current: ReadonlyMap<string, Object3D> };
  readonly captureRef?: { readonly current: { readonly camera: Camera | null } | null };
  readonly getCustomModels?: () => StudioStageSpawnerHostLike["customModels"];
  readonly getSelectedCustomModel?: () => StudioStageSpawnerHostLike["selectedCustomModel"];
  readonly selectedModelCacheEntry?: {
    readonly root: Object3D;
    readonly record: { readonly id: string; readonly contentHash: string; readonly byteSize: number };
  } | null;
  readonly selectedModelJoints?: readonly StageJointDescriptorLike[];
  readonly beginStageImport?: () => StudioStageImportSession | null;
  readonly captureStageTemplateSwitch?: (instanceId: string, models: readonly StageSpawnSpec[]) => StudioStageTemplateSwitch | null;
  readonly importMarketplaceModelFiles?: (
    files: readonly File[],
    rights?: {
      readonly status?: "owned" | "licensed" | "public-domain" | "unknown";
      readonly commercialUse?: boolean;
      readonly attributionRequired?: boolean;
      readonly licenseName?: string;
      readonly attribution?: string;
      readonly aiGenerated?: "yes" | "no";
      readonly aiTraining?: "allowed" | "prohibited";
    },
    signal?: AbortSignal,
    catalogMount?: StudioBg3dCatalogMount,
    placements?: readonly StudioBg3dImportPlacement[],
    initialCamera?: StudioStageInitialCamera,
    replacement?: StudioStageImportReplacement,
    placementIsCurrent?: () => boolean,
    onPlacementCommitted?: () => void,
  ) => Promise<boolean>;
  readonly addSceneTemplate?: (templateId: string) => boolean;
  readonly addComposite?: (presetId: string) => void;
  readonly addPrimitive?: (kind: "box" | "cylinder" | "plane" | "sphere") => void;
  readonly updateCustomModelTransform?: (
    id: string,
    patchOrField: "position" | "rotation" | "scale" | {
      readonly scale: [number, number, number]; readonly position: [number, number, number];
    },
    optionsOrAxis: 0 | 1 | 2 | { readonly snap: boolean },
    value?: number,
  ) => void;
  readonly updateCustomModelPose?: (
    id: string,
    updater: (current: Pick<StudioBg3dPoseLayer, "joints">) => {
      readonly joints: readonly { readonly jointKey: string; readonly rotation?: readonly [number, number, number, number] }[];
    },
    edit?: "hand-drag",
  ) => void;
  readonly finishStageHandGesture?: (id: string) => void;
  readonly changeSelectedGenericModelClassification?: (
    classification: "character" | "creature" | "prop",
  ) => void;
  readonly groundSelectedEntity?: () => void;
  readonly focusSelectedEntity?: () => void;
  readonly applyWebtoonAtmospherePreset?: (
    preset: StudioBg3dWebtoonAtmospherePreset | StudioBg3dWebtoonAtmospherePresetId,
  ) => void;
  readonly firstSelectedId?: string;
  readonly applySurfacePreset?: (id: string, presetId: string | null) => void;
  readonly setLineArtPreview?: (enabled: boolean | ((prev: boolean) => boolean)) => void;
  readonly frozenCut?: boolean;
  readonly sharedStageUpdateBlockedReason?: string | null;
  readonly commitStageFormation?: (formation: StageFormation) => boolean;
  readonly withStageAccessories?: (
    placements: readonly StageFormationPatch[], models: readonly StudioStageModel[],
  ) => readonly StageFormationPatch[] | null;
  readonly commitSharedCharacterTransform?: StudioShared3dCharacterTransformCommitHandler;
  readonly [key: string]: unknown;
}

/** 스킨·표정·내장 텍스처를 보존하며 VRM을 GLB 검증기가 읽을 수 있게 정규화한다. */
export function normalizeVrmBytesToStageGlb(input: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = input instanceof Uint8Array
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : new Uint8Array(input);
  if (bytes.byteLength < 20) {
    return Uint8Array.from(bytes);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== GLB_VERSION) {
    return Uint8Array.from(bytes);
  }
  const jsonLength = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== GLB_JSON_CHUNK_TYPE || 20 + jsonLength > bytes.byteLength) {
    return Uint8Array.from(bytes);
  }

  let parsed: Record<string, unknown>;
  try {
    const jsonText = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, 20 + jsonLength));
    const candidate = JSON.parse(jsonText) as unknown;
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return Uint8Array.from(bytes);
    }
    parsed = { ...(candidate as Record<string, unknown>) };
  } catch {
    return Uint8Array.from(bytes);
  }

  let mutated = false;
  if (Array.isArray(parsed.extensionsUsed)) {
    const deduped = [...new Set(parsed.extensionsUsed.filter((ext): ext is string => typeof ext === "string"))];
    if (deduped.length !== parsed.extensionsUsed.length) {
      parsed.extensionsUsed = deduped;
      mutated = true;
    }
  }
  if (Array.isArray(parsed.extensionsRequired)) {
    const filteredReq = parsed.extensionsRequired.filter(
      (ext): ext is string =>
        typeof ext === "string"
        && !ext.startsWith("VRM")
        && ext !== "VRMC_vrm"
        && ext !== "VRMC_materials_mtoon"
        && ext !== "VRMC_springBone"
        && ext !== "VRMC_node_constraint",
    );
    if (filteredReq.length !== parsed.extensionsRequired.length) {
      if (filteredReq.length > 0) parsed.extensionsRequired = filteredReq;
      else delete parsed.extensionsRequired;
      mutated = true;
    }
  }

  if (!mutated) {
    return Uint8Array.from(bytes);
  }

  const encodedJson = new TextEncoder().encode(JSON.stringify(parsed));
  const paddedJsonLength = Math.ceil(encodedJson.byteLength / 4) * 4;
  const restBytes = bytes.subarray(20 + jsonLength);
  const totalLength = 12 + 8 + paddedJsonLength + restBytes.byteLength;

  const output = new Uint8Array(totalLength);
  const outView = new DataView(output.buffer);
  outView.setUint32(0, GLB_MAGIC, true);
  outView.setUint32(4, GLB_VERSION, true);
  outView.setUint32(8, totalLength, true);
  outView.setUint32(12, paddedJsonLength, true);
  outView.setUint32(16, GLB_JSON_CHUNK_TYPE, true);
  output.set(encodedJson, 20);
  output.fill(0x20, 20 + encodedJson.byteLength, 20 + paddedJsonLength);
  output.set(restBytes, 20 + paddedJsonLength);
  return output;
}

/** 선택한 파일 중 VRM만 GLB로 변환한다. */
export async function prepareStageModelFilesWithVrmSupport(
  files: readonly File[],
): Promise<{ readonly files: readonly File[]; readonly hadVrm: boolean; readonly vrmFiles: ReadonlySet<File> }> {
  const prepared: File[] = [];
  // 같은 이름의 GLB와 VRM이 한 번에 선택되어도 원본 VRM에서 변환한 객체만 분류한다.
  const vrmFiles = new Set<File>();
  for (const file of files) {
    if (/\.vrm$/iu.test(file.name)) {
      const normalizedGlb = normalizeVrmBytesToStageGlb(await file.arrayBuffer());
      const safeStem = file.name.replace(/\.vrm$/iu, "").trim() || "vrm-character";
      const converted = new File([normalizedGlb], `${safeStem}.glb`, {
        type: "model/gltf-binary",
        lastModified: file.lastModified,
      });
      vrmFiles.add(converted);
      prepared.push(converted);
    } else {
      prepared.push(file);
    }
  }
  return { files: prepared, hadVrm: vrmFiles.size > 0, vrmFiles };
}

async function stageAssetSha256(buffer: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) return sha256HexPortable(new Uint8Array(buffer));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function fetchStageActorEntryAsFile(
  entry: StudioStageActorCatalogEntry,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<File> {
  if (!/^\/[a-z0-9_./-]+\.(?:vrm|glb)$/iu.test(entry.assetUrl)
    || entry.assetUrl.startsWith("//") || entry.assetUrl.split("/").includes("..")
    || !Number.isSafeInteger(entry.byteLength) || entry.byteLength < 20 || !/^[\da-f]{64}$/u.test(entry.sha256)) {
    throw new Error(`3D 에셋 등록 정보를 확인해 주세요. ${entry.labelKo}`);
  }
  signal?.throwIfAborted();
  const bundled = fetchBundledStageFile(entry, signal);
  if (bundled) return bundled;
  const requestUrl = studioBg3dModelRequestUrl(entry.assetUrl, entry.sha256);
  const response = signal ? await fetchImpl(requestUrl, { signal }) : await fetchImpl(requestUrl);
  signal?.throwIfAborted();
  if (!response.ok) {
    throw new Error(`3D 에셋을 불러오지 못했어요 (${response.status}): ${entry.labelKo}`);
  }
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("text/html")) {
    throw new Error(`유효한 3D 바이너리 응답이 아니에요: ${entry.labelKo}`);
  }
  const rawBuffer = await response.arrayBuffer();
  signal?.throwIfAborted();
  const header = new DataView(rawBuffer);
  if (rawBuffer.byteLength !== entry.byteLength
    || header.getUint32(0, true) !== GLB_MAGIC || header.getUint32(4, true) !== GLB_VERSION
    || header.getUint32(8, true) !== rawBuffer.byteLength || header.getUint32(16, true) !== GLB_JSON_CHUNK_TYPE
    || await stageAssetSha256(rawBuffer) !== entry.sha256) {
    throw new Error(`3D 에셋의 원본과 내려받은 파일이 일치하지 않아요. ${entry.labelKo}`);
  }
  // 원본을 검증한 뒤 가져오기 경계에서 한 번만 정규화해야 VRM 출처를 잃지 않는다.
  const extension = /\.vrm$/iu.test(entry.assetUrl) ? "vrm" : "glb";
  const fileStem = entry.id.replace(/[^a-z0-9_-]/giu, "-");
  return new File([rawBuffer], `${fileStem}.${extension}`, { type: "model/gltf-binary" });
}

function liveModels(host: StudioStageSpawnerHostLike) {
  return host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels;
}

function sceneCast(host: StudioStageSpawnerHostLike) {
  return (liveModels(host) ?? host.customModels ?? []).filter((model) =>
    model.visible !== false && isStudioStageCastModel(model, host.genericModelClassifications));
}

function linkedCast(host: StudioStageSpawnerHostLike) {
  return (host.sharedCharacters ?? []).filter(hasStagePlacement);
}

function occupiedStagePositions(host: StudioStageSpawnerHostLike) {
  return [
    ...sceneCast(host).map((model) => model.position ?? [0, 0, 0] as const),
    ...linkedCast(host).map((actor) => actor.stageTransform.position),
  ];
}

/** 좌우를 번갈아 가며 빈 자리를 찾는다. 잠긴 인물은 자리를 차지하되 이동시키지 않는다. */
function openCastPosition(
  occupied: readonly (readonly [number, number, number])[],
  slots: readonly (readonly [x: number, z: number])[],
): number {
  for (let index = 0; ; index += 1) {
    const x = Math.ceil(index / 2) * (index % 2 === 1 ? 1 : -1) * (slots.length > 1 ? 2 : 0.68);
    if (!occupied.some(([otherX, , otherZ]) => slots.some(([dx, z]) =>
      Math.abs(otherZ - z) < 0.6 && Math.abs(otherX - x - dx) < 0.6))) {
      return Number(x.toFixed(3)) || 0;
    }
  }
}

/** 외부 인물도 기존 배역과 같은 바닥과 빈자리를 쓴다. 자세와 카메라는 덮어쓰지 않는다. */
export function findStageActorSpace(
  host: StudioStageSpawnerHostLike, heightMeters: number,
): (Pick<StudioBg3dImportPlacement, "position" | "rotationYRadians" | "stageLayout"> & { readonly revealRoomId?: string }) | null {
  const occupied = occupiedStagePositions(host);
  const marks = placeStageCast(host, occupied, false);
  if (!marks) {
    // 지정석은 발판 높이까지 확정된 자리다. 일반 배경 앞의 후보만 디코딩 후 실측 크기로 다시 확인한다.
    const candidates = placeBundleCast(host, occupied, [heightMeters]);
    if (candidates && !candidates.length) return null;
    const view = readStageCastFrame(host).view;
    const layout = (view || candidates) && readStageImportLayout(host, "character", view, candidates?.[0]);
    if (layout) return { stageLayout: layout };
    return occupied.length ? { position: [openCastPosition(occupied, [[0, 0]]), 0, 0] } : {};
  }
  const [mark] = marks;
  return mark ?? null;
}

export function readStageImportLayout(
  host: StudioStageSpawnerHostLike, role: StageImportLayout["role"], view = readStageCastFrame(host).view,
  mark?: StageImportMark,
) {
  const classify = (model: StudioStageModel) => {
    if (isStageSupportModel(host, model)) return null;
    return isStudioStageCastModel(model, host.genericModelClassifications) ? "cast" as const : "prop" as const;
  };
  return role === "character" && mark && view ? captureStageCastLayout(host, view, mark, classify)
    : captureStageImportLayout(host, role, view, classify, mark);
}

/** 각 인형의 상대 위치와 발 높이를 지키고 일행 전체를 같은 거리만큼 옮긴다. */
export function offsetIncomingStageFigures(host: StudioStageSpawnerHostLike, centers: readonly (readonly [number, number, number])[]) {
  return openCastPosition(occupiedStagePositions(host), centers.map(([x, , z]) => [x, z]));
}

export type StageSpawnSpec = {
  readonly entry: StudioStageActorCatalogEntry;
  readonly mutualGaze?: StudioBg3dImportPlacement["mutualGaze"];
  readonly footprintMeters?: readonly [width: number, depth: number];
  /** 이미 놓인 장르 가구의 균등 배율에 맞춘 누락품의 실제 높이. */
  readonly surfaceHeightMeters?: number;
  /** 한 개의 검증된 소품 파일로 위치와 크기가 다른 개체를 함께 만든다. */
  readonly additionalPlacements?: StudioBg3dImportPlacement["additionalPlacements"];
  readonly gripTarget?: StudioBg3dImportPlacement["gripTarget"];
  /** 묶음의 첫 항목만 새 장면의 촬영 구도를 제안한다. */
  readonly initialCamera?: StudioStageInitialCamera;
  /** 새 묶음의 첫 항목에서만 교체 위치의 기준을 지정한다. */
  readonly replaceInstanceId?: string;
  readonly replaceTemplateInstance?: string;
  /** 배역 교체는 같은 장면 인스턴스 하나에만 적용한다. */
  readonly replaceActorId?: string;
  /** 장소 교체 목록에서 직접 고른 경우에만 사용한다. 원고에는 기록하지 않는다. */
  readonly replaceSetting?: readonly StudioStageSettingItem[];
  /** 검증된 배경 한 개의 앞면과 방향을 보존한다. */
  readonly replaceBackdrop?: true;
  /** 선택한 웹툰 장면에서 인물들의 발 위치를 기준으로 배경을 맞춘다. */
  readonly fitSetting?: string;
  readonly positionOffset?: readonly [number, number, number];
  readonly rotationYRadians?: number;
  readonly poseId?: string;
};

/** 카탈로그에서 한 명씩 고른 배역은 가져오기와 같은 이력에서 첫 구도를 결정한다. */
export function usesStageActorOpeningView(entry: StudioStageActorCatalogEntry) {
  return (entry.kind === "vrm-character" || entry.kind === "rigged-character") && entry.defaultHeightMeters !== null;
}

export function stagePlacementHint(first: Pick<StageSpawnSpec, "entry" | "fitSetting" | "replaceBackdrop" | "replaceTemplateInstance"> | undefined, bt: (ko: string, en: string) => string) {
  if (first?.replaceTemplateInstance) return bt("현재 배경을 유지했어요. 배경의 잠금, 연결된 물체와 저장한 구도를 확인해 주세요.",
    "The current set was kept. Check for locks, linked objects or saved views.");
  if (first?.replaceBackdrop) return bt("배경을 유지했어요. 잠금이나 다른 물체와의 겹침을 확인하고 다시 골라 주세요.",
    "Backdrop unchanged. Check for locks or overlapping objects and try again.");
  if (first?.fitSetting) return bt("배경을 유지했어요. 발판과 인물 가림을 확인하거나 ‘인물에 배경 맞춤’을 꺼 주세요.",
    "Set unchanged. Check footing and visibility or turn off Fit set to cast.");
  if (findStageCompanion(first?.entry.id)) return bt("동물을 놓지 못했어요. 모델을 다 불러온 뒤 바닥에 빈자리를 마련하고 다시 골라 주세요.",
    "Couldn’t place the pet. Wait for the models to load and make space on the floor.");
  return undefined;
}

/** 재사용하는 소품을 빼기 전의 장면 카드와 대조한다. 직접 추가한 동일한 원본에는 소속을 붙이지 않는다. */
function requestedStageScene(items: readonly StageSpawnSpec[]) {
  if (items === WORKSHOP_SCENE.models) return WORKSHOP_SCENE.id;
  const camera = items[0]?.initialCamera;
  if (!camera || items[0].entry.kind !== "stage-prop" || items.slice(1).some(item => item.initialCamera)) return;
  const withCast = items.some(item => item.entry.kind !== "stage-prop");
  return WEBTOON_STAGE_SCENES.find(scene => scene.atmosphere === camera.atmosphere && scene.scenery === camera.scenery
    && [scene.withCast, scene.setOnly].some(view => view.fovDegrees === camera.fovDegrees
      && view.position.every((n, i) => n === camera.position[i]) && view.target.every((n, i) => n === camera.target[i]))
    && (["desktop", "mobile"] as const).some(profile => {
      const plan = planWebtoonStageScene(scene, profile, withCast);
      return plan.length === items.length && plan.every(({ entry, positionOffset, rotationYRadians, poseId }, index) => {
        const item = items[index];
        const matches = (asset: StudioStageActorCatalogEntry) => asset.id === item.entry.id && asset.sha256 === item.entry.sha256
          && asset.assetUrl === item.entry.assetUrl && asset.byteLength === item.entry.byteLength
          && asset.defaultHeightMeters === item.entry.defaultHeightMeters && asset.furnitureHeightMeters === item.entry.furnitureHeightMeters;
        return item.entry.kind === entry.kind && rotationYRadians === item.rotationYRadians && poseId === item.poseId
          && positionOffset.every((n, i) => n === item.positionOffset?.[i])
          && (entry.kind === "stage-prop" ? matches(entry) : WEBTOON_STAGE_CAST.some(name => matches(webtoonStageModel(name, profile))));
      });
    }))?.id;
}

/** 배경과 출연자 전체가 검증돼야 한 번의 가져오기와 한 개의 실행 취소 기록으로 배치한다. */
export async function importStageActors(
  host: StudioStageSpawnerHostLike,
  requested: readonly StageSpawnSpec[],
  fetchImpl?: typeof fetch,
  placementIsCurrent?: () => boolean,
): Promise<boolean> {
  let actors = requested;
  const first = actors[0];
  const licenseName = first?.entry.rightsLicenseTier;
  const bindPair = stageMascotPair(actors);
  if (!host.importMarketplaceModelFiles || !first || !licenseName
    || actors.some(({ entry }) => !canSelectStudioStageCatalogEntry(entry))
    || (!bindPair && actors.some(({ entry }) => entry.rightsLicenseTier !== licenseName))
    || (licenseName === "CC BY 4.0" && actors.some(({ entry }) => !entry.attribution?.trim()))
    || new Set(actors.map(({ entry }) => entry.sha256)).size !== actors.length) return false;
  if (actors.some(item => item.surfaceHeightMeters !== undefined && (
    !placementIsCurrent || item.entry.kind !== "stage-prop" || !item.positionOffset || item.gripTarget || first.initialCamera
    || !Number.isFinite(item.surfaceHeightMeters) || item.surfaceHeightMeters <= 0 || item.surfaceHeightMeters > 10_000
  ))) return false;
  if (actors.some(item => item.gripTarget && (
    actors.length !== 1 || !placementIsCurrent || item.entry.kind !== "stage-prop" || item.gripTarget.assetId !== item.entry.id
    || item.additionalPlacements || item.initialCamera || item.replaceInstanceId || item.positionOffset || item.poseId
    || item.rotationYRadians !== undefined
  ))) return false;
  if (actors.some(item => item.additionalPlacements && (
    item.entry.kind !== "stage-prop" || !item.positionOffset || first.replaceInstanceId !== undefined || first.initialCamera !== undefined
  ))) return false;
  if (actors.slice(1).some(item => item.replaceInstanceId !== undefined || item.replaceSetting !== undefined || item.fitSetting !== undefined)
    || (first.replaceSetting !== undefined && first.replaceInstanceId === undefined)) return false;
  if (actors.some(item => item.replaceActorId !== undefined) && (actors.length !== 1 || placementIsCurrent)) return false;
  const target = first.replaceActorId !== undefined ? captureStageRecast(host, first)
    : first.replaceInstanceId === undefined ? undefined
    : captureStudioStageReplacement(host, first.replaceInstanceId, first.replaceSetting);
  if (target === null || (target && !target.cast && (placementIsCurrent || !host.beginStageImport
    || actors.some(actor => actor.entry.kind !== "stage-prop" || actor.poseId)))) return false;
  const fit = first.fitSetting !== undefined && target ? captureStageSettingFit(host, actors, target) : undefined;
  if (first.fitSetting !== undefined && !fit) return false;
  const backdrop = first.replaceBackdrop && target ? captureStageBackdropReplacement(host, actors, target) : undefined;
  if (!backdrop && actors.some(item => item.replaceBackdrop !== undefined)) return false;
  const template = first.replaceTemplateInstance === undefined ? undefined
    : host.captureStageTemplateSwitch?.(first.replaceTemplateInstance, actors);
  if (actors.slice(1).some(item => item.replaceTemplateInstance !== undefined)
    || first.replaceTemplateInstance !== undefined && (!template || !host.beginStageImport || placementIsCurrent || target)) return false;
  const stageSceneId = requestedStageScene(requested);
  if (template) actors = template.imports;
  const replacement = template ?? backdrop?.replacement ?? fit?.replacement ?? target;
  const proposedCamera = replacement ? undefined : first.initialCamera;
  // 반려동물을 단독으로 고른 경우에만 발 옆의 빈자리를 찾는다. 묶음 구도와 직접 지정한 좌표를 지킨다.
  const pet = actors.length === 1 && !replacement && !proposedCamera
    && !first.positionOffset && !first.gripTarget && !first.additionalPlacements && first.rotationYRadians === undefined ? findStageCompanion(first.entry.id) : undefined;
  const beside = pet ? captureStageCompanionPlacement(host, pet.radiusMeters, pet.furnitureHeightMeters) : undefined;
  if (beside === null || (pet && placementIsCurrent && !placementIsCurrent())) return false;
  // 묶음 구도와 사용자가 지정한 좌표는 그대로 두고, 인물만 직접 추가할 때 장소에 맞춘다.
  const automatic = !replacement && !proposedCamera && !placementIsCurrent && actors.length <= 2
    && actors.every(item => item.entry.kind !== "stage-prop" && !item.positionOffset);
  // 파일을 받기 전의 모달 세션을 고정한다. 같은 호스트가 다른 원고에 재사용될 수 있다.
  const session = host.beginStageImport?.();
  if (host.beginStageImport && !session) return false;
  const planBackdrop = !replacement && !placementIsCurrent ? planStageBackdrop(actors) : undefined;
  const pending = automatic || planBackdrop ? captureStageActorPlacement(host) : undefined;
  const files = await Promise.all(actors.map(({ entry }) => fetchStageActorEntryAsFile(entry, fetchImpl, session?.signal)))
    .catch(() => null);
  if (!files || pending?.() === false || (session && !session.isCurrent()) || (replacement && !replacement.isCurrent())
    || ((pet || first.surfaceHeightMeters !== undefined) && placementIsCurrent && !placementIsCurrent())
    || (beside && !beside.isCurrent())) return false;
  const before = liveModels(host) ?? host.customModels ?? [];
  const staged = planBackdrop ? planBackdrop(readStageImportLayout(host, "set"))
    : proposedCamera?.atmosphere && before.length && !replacement
      ? placeStageSetBehindCast(readStageImportLayout(host, "set"), actors) : backdrop?.models;
  const offset = staged || template ? [0, 0, 0] as const : fit ? fit.offset : target && !target.cast ? replacementOffset(host, target.instanceId, first)
    : proposedCamera ? resolveStageSceneOffset(host, actors) : [0, 0, 0] as const;
  if (!offset) return false;
  const [dx, dy, dz] = offset;
  // 원고에서 보낸 인물 한 명에게 배경을 입힐 때는 준비된 구도를 사용할 수 있다.
  // 충돌 회피로 배경만 뒤로 민 경우에도 인물은 원래 좌표를 지킨다.
  const onlyProps = actors.every(({ entry }) => entry.kind === "stage-prop");
  const dressingCast = Boolean(host.sharedCharacters?.length && session?.allowInitialCamera && onlyProps);
  const preserveCamera = session?.allowInitialCamera === false || before.length || dx || dy
    || (!dressingCast && (host.sharedCharacters?.length || dz));
  const initialCamera: StudioStageInitialCamera | undefined = !preserveCamera ? proposedCamera
    : session?.allowInitialBackdrop && onlyProps && proposedCamera?.atmosphere
      ? { ...proposedCamera, backdropOnly: true } : undefined;
  const beforeIds = new Set(before.map((item) => item.id));
  const duo = actors.length === 2;
  const furniture = actors[0]?.entry.kind === "stage-prop" && licenseName === "CC0-1.0";
  const occupied = onlyProps ? [] : occupiedStagePositions(host);
  // 사용자가 정한 자리·방향·연기와 원고에 연결된 출연진은 그대로 둔다.
  const arrival = automatic && !duo && !occupied.length && !host.sharedCharacters?.length
    && first.poseId === undefined && first.rotationYRadians === undefined && first.entry.kind === "rigged-character"
    ? first.entry : undefined;
  const marks = automatic ? placeStageCast(host, occupied, duo)
    ?? placeBundleCast(host, occupied, actors.map(({ entry }) => entry.defaultHeightMeters ?? 1.8), arrival) : undefined;
  if (marks && marks.length !== actors.length) return false;
  // 다운로드를 시작할 때 구도가 잠겼거나 배경·원고 인물이 있었다면 도착해도 새로 맞추지 않는다.
  const frameFirstActor = automatic && !duo && !preserveCamera && !marks && session?.allowInitialCamera
    && !host.sharedCharacterCaptureElementIds?.length && usesStageActorOpeningView(first.entry);
  const center = onlyProps || marks ? 0 : openCastPosition(occupied, duo ? [[-0.65, 0], [0.65, 0]] : [[0, 0]]);
  const locale = getLang();
  const placements = (staged ?? actors).map(({
    entry, positionOffset, rotationYRadians, poseId, additionalPlacements, gripTarget, surfaceHeightMeters, mutualGaze,
  }, index): StudioBg3dImportPlacement => {
    const prop = entry.kind === "stage-prop";
    const label = locale === "ko" ? entry.labelKo : entry.labelEn;
    const mark = marks?.[index];
    const point = positionOffset ?? beside?.positionOffset;
    const yaw = rotationYRadians ?? beside?.rotationYRadians ?? mark?.rotationYRadians
      ?? (duo && automatic ? (index === 0 ? 1 : -1) * Math.PI / 2 : undefined);
    const x = duo ? center + (index === 0 ? -0.65 : 0.65) : center;
    // 손에 든 소품은 그립이 크기와 위치를 정한다. 바닥 배치용 높이를 함께 보내면 가져오기가 거절된다.
    const heightMeters = gripTarget ? undefined : surfaceHeightMeters ?? entry.defaultHeightMeters ?? entry.furnitureHeightMeters;
    return {
      classification: prop ? "prop" : "character",
      ...(prop && stageSceneId && { stageSceneId }),
      ...(frameFirstActor && { frameFirstActor: true }),
      ...(mutualGaze && { mutualGaze }),
      ...(heightMeters !== undefined ? { heightMeters } : {}),
      ...(gripTarget ? { gripTarget } : {}),
      ...(additionalPlacements ? { additionalPlacements } : {}),
      ...(point
        ? { position: [point[0] + dx, point[1] + dy, point[2] + dz] as const }
        : replacement ? { position: [dx, dy, dz] as const } : prop ? {} : { position: mark?.position ?? [x, 0, 0] as const }),
      ...(yaw !== undefined ? { rotationYRadians: yaw } : {}),
      ...(entry.kind === "vrm-character" || entry.kind === "rigged-character" ? { relaxedPose: true } : {}),
      ...(entry.kind === "rigged-character" ? { poseId: poseId ?? mark?.poseId ?? "relaxed-stand" }
        : entry.kind === "vrm-character" && poseId ? { poseId } : {}),
      // 파일명과 저장소 키는 그대로 두고 새 레이어 이름만 소재 목록의 표시명으로 정한다.
      label: entry.kind === "vrm-character" ? resolveBundledVrmDisplayName(entry.id, label, locale) : label,
    };
  });
  const current = pending ? () => pending(true)
    : beside && placementIsCurrent ? () => beside.isCurrent() && placementIsCurrent()
    : beside?.isCurrent ?? placementIsCurrent;
  const guards: [replacement?: StudioStageImportReplacement, placementIsCurrent?: () => boolean] = replacement
    ? [replacement] : current ? [undefined, current] : [];
  bindPair?.(files);
  const imported = await host.importMarketplaceModelFiles(files, {
    status: licenseName === "CC0-1.0" ? "public-domain" : "licensed",
    licenseName,
    commercialUse: true,
    attributionRequired: licenseName === "CC BY 4.0",
    // 여러 원본의 표기는 각 파일에 연결한 검증 레코드에서 읽는다.
    ...(licenseName === "CC BY 4.0" ? { aiGenerated: "yes", ...(actors.length === 1 && { attribution: first.entry.attribution }) } as const : {}),
    ...(licenseName === "paid-api-commercial" ? { aiGenerated: "yes", aiTraining: "prohibited" } as const : {}),
  }, session?.signal, furniture ? "floor" : undefined, placements, initialCamera, ...guards);
  if (!imported || (session && !session.isCurrent())) return false;

  // React 렌더 시점의 정적 배열은 성공 직후에도 이전 값이다. 실시간 목록이 있을 때만 결과를 교차 확인한다.
  const after = liveModels(host);
  if (!after) return !replacement;
  if (replacement && "instanceId" in replacement && replacement.cast) {
    const index = before.findIndex(model => model.id === replacement.instanceId);
    const actor = after[index];
    return before.length === after.length && actor?.id === replacement.instanceId && !!actor.modelId
      && actor.modelId !== replacement.modelId
      && host.attachmentByStorageModelIdRef?.current.get(actor.modelId)?.hash === replacement.cast.targetHash;
  }
  if (replacement) {
    const afterIds = new Set((template ? host.physicsRuntimeSourceRef?.current?.primitives ?? [] : after).map(item => item.id));
    if (replacement.targets.some(target => afterIds.has(target.instanceId))) return false;
  }
  const added = after.filter((item) => item.id.trim() && item.modelId?.trim() && !beforeIds.has(item.id));
  const count = actors.reduce((n, item) => n + 1 + (item.additionalPlacements?.length ?? 0), 0);
  if (new Set(added.map((item) => item.id)).size < count) return false;
  const roomId = marks?.[0]?.revealRoomId;
  const actor = added[added.length - 1];
  if (roomId && actor && added.length === count) host.setStageCastFrameHint?.({ actorId: actor.id, roomId });
  return true;
}

export async function spawnStageActorOnHost(
  host: StudioStageSpawnerHostLike,
  entry: StudioStageActorCatalogEntry,
  options?: {
    readonly positionOffset?: readonly [number, number, number];
    readonly rotationYRadians?: number;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<boolean> {
  if (!host.importMarketplaceModelFiles && entry.kind === "stage-prop" && entry.compositePresetId && host.addComposite) {
    host.addComposite(entry.compositePresetId);
    return true;
  }
  return importStageActors(host, [{ entry, ...options }], options?.fetchImpl);
}

export async function spawnDialogueDuoOnHost(
  host: StudioStageSpawnerHostLike,
  options?: { readonly fetchImpl?: typeof fetch },
): Promise<boolean> {
  const left = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-female");
  const right = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-male");
  if (!left || !right) return false;
  return importStageActors(host, [
    { entry: left },
    { entry: right },
  ], options?.fetchImpl);
}

export function canArrangeStudioStageCharacters(
  host: StudioStageSpawnerHostLike,
  cast = resolveStageCast(host, undefined, liveModels(host)),
): boolean {
  return Boolean(host.commitStageFormation) && !host.frozenCut && cast.pair.length === 2
    && cast.pair.every(actor => !stageDialoguePlacementIssue(actor)
      && !actor.locked && !actor.previewOnly && actor.status === "ready"
      && !(actor.linked && host.sharedStageUpdateBlockedReason));
}

export function turnStageDialoguePairOnHost(host: StudioStageSpawnerHostLike, selection: StageDialogueSelection): boolean {
  if (!selection?.[0] || !selection[1]) return false;
  const models = liveModels(host) ?? host.customModels ?? [];
  const cast = resolveStageCast(host, selection, models);
  if (!canArrangeStudioStageCharacters(host, cast)) return false;
  const seating = stageDialogueSeating(host, cast, models);
  if (!seating.ready) return false;
  const { patches } = planStageDialogueTurn(seating.cast);
  const turn = patches && seating.place(patches, []);
  return Boolean(turn && commitStageFormationOnHost(host, turn, models));
}

/** 두 사람의 위치와 방향을 모두 계산한 뒤 하나의 배치 명령으로 기록한다. */
export function arrangeCharactersFaceToFaceOnHost(
  host: StudioStageSpawnerHostLike,
  distanceMeters = 1.3,
  selection?: StageDialogueSelection,
): boolean {
  return arrangeStageDialogueOnHost(host, { metres: distanceMeters, turn: 90 }, selection);
}

export function arrangeStageDialogueOnHost(
  host: StudioStageSpawnerHostLike,
  spacing: StageDialogueSpacing,
  selection?: StageDialogueSelection,
): boolean {
  const models = liveModels(host) ?? host.customModels ?? [];
  const cast = resolveStageCast(host, selection, models);
  if (!canArrangeStudioStageCharacters(host, cast)) return false;
  const rooms = stageSupportRooms(host);
  const view = spacing.view ?? (rooms.length ? readStageCastFrame(host).view : undefined);
  const seating = stageDialogueSeating(host, cast, models);
  if (!seating.ready) return false;
  const layout = planStageDialogueLayout(seating.cast, { ...spacing, view, preserveCenter: rooms.length > 0 || seating.seated });
  if (!layout) return false;
  const patches: StageFormationPatch[] = [];
  for (const { subject, x, z, rotationY } of layout) {
    const [beforeX, beforeY, beforeZ] = subject.position;
    const seated = seating.anchored(subject);
    const footY = !seated && subject.model ? measureStageActorBase(host, subject.model, "arrange")?.base.y : undefined;
    const feet = footY ?? beforeY;
    let y = seated || (footY === undefined && subject.model?.pose?.soleLift) ? beforeY : beforeY - feet;
    if (!seated && rooms.length) {
      const from = stageSupportYAt(rooms, [beforeX, feet, beforeZ]);
      const to = stageSupportYAt(rooms, [x, feet, z]);
      // 사용자가 직접 띄운 위치는 보존한다. 발판 끝을 넘어서도 배우를 아래층으로 떨어뜨리지 않는다.
      y = from !== null && to !== null && Math.abs(feet - from) <= 0.08 ? beforeY + to - feet : beforeY;
    }
    if (subject.linked) {
      patches.push({ nodeId: subject.linked.elementId, sourceType: "sharedCharacter", position: [x, y, z], rotationY });
    } else {
      if (!subject.model) return false;
      patches.push({ nodeId: subject.model.id, sourceType: "customModel", position: [x, y, z], rotationY });
    }
  }
  const placed = seating.place(patches, rooms);
  return Boolean(placed && commitStageFormationOnHost(host, placed, models));
}

/** 발판 중심을 배우의 로컬 좌표로 되돌린다. 슬라이더가 렌더보다 앞서도 최신 배율만 적용한다. */
function measureStageActorBase(host: StudioStageSpawnerHostLike, actor: StudioStageModel, purpose: "display" | "resize" | "arrange" = "display") {
  const group = host.primitiveObjectsRef?.current.get(actor.id);
  if (!group || !group.visible) return null;
  const workshop = purpose === "arrange" ? undefined : measureStageWorkshopHeight(host, actor, group, purpose === "resize");
  if (workshop !== undefined) return workshop;
  if (purpose === "resize" && !isStudioStageCastModel(actor, host.genericModelClassifications)) return null;
  const extent = readStageVerticalExtent(group);
  const bounds = extent ? null : readStudioBg3dObjectWorldBounds(group, { visibleOnly: true });
  const foot = extent?.base ?? (bounds && group.position.clone().set(
    (bounds.min[0] + bounds.max[0]) / 2, bounds.min[1], (bounds.min[2] + bounds.max[2]) / 2,
  ));
  if (!foot || group.matrixWorld.determinant() === 0) return null;
  const visibleHeight = extent?.height ?? (bounds ? bounds.max[1] - foot.y : 0);
  const scale = actor.scale ?? group.scale.toArray();
  const height = visibleHeight * scale[1] / group.scale.y;
  if (!(height > 0) || !Number.isFinite(height)) return null;
  // 마주 보기에서는 선택 여부와 관계없이 두 복제본의 현재 밑창을 잰다. 키 표시에는 캐시를 쓴다.
  const lift = purpose === "display" ? 0 : stageSoleLift({ pose: actor.pose, scale });
  const jump = lift ? group.position.clone().set(0, 1, 0) : null;
  if (jump || purpose === "arrange") foot.y = stageModelSoleY(group, Boolean(jump)) ?? foot.y;
  if (jump) {
    if (group.parent) jump.setFromMatrixColumn(group.parent.matrixWorld.clone().invert(), 1);
    jump.multiplyScalar(lift / scale[1]);
  }
  const local = foot.applyMatrix4(group.matrixWorld.clone().invert());
  const rotation = actor.rotation ? group.rotation.clone().set(...actor.rotation) : group.rotation;
  const offset = ([x, y, z]: readonly [number, number, number]) => {
    const sole = local.clone().set(local.x * x, local.y * y, local.z * z).applyEuler(rotation);
    return jump ? sole.addScaledVector(jump, -y) : sole;
  };
  const base = group.position.clone();
  if (actor.position) base.set(...actor.position);
  base.add(offset(scale));
  return base.toArray().every(Number.isFinite) ? { height, base, scale, offset } : null;
}

export function measureStageActorHeight(host: StudioStageSpawnerHostLike, actor: StudioStageModel) {
  const measured = measureStageActorBase(host, actor);
  return measured && { height: measured.height, baseY: measured.base.y };
}

/** 세 축과 발 위치를 한 번에 갱신한다. 단상 위에서 키를 바꿔도 발을 아래층으로 내리지 않는다. */
export function applySelectedCharacterHeightMeters(host: StudioStageSpawnerHostLike, targetHeightMeters: number): boolean {
  const selected = host.getSelectedCustomModel ? host.getSelectedCustomModel() : host.selectedCustomModel;
  if (!selected || selected.locked || selected.visible === false || !host.updateCustomModelTransform
    || host.frozenCut || host.readyCloneIds?.has(selected.id) === false || host.failedCloneIds?.has(selected.id)
    || !Number.isFinite(targetHeightMeters)) return false;
  const target = Math.max(1, Math.min(2.2, targetHeightMeters));
  const measured = measureStageActorBase(host, selected, "resize");
  if (!measured) return false;
  const factor = target / measured.height;
  const resize = (axis: 0 | 1 | 2) => Number((measured.scale[axis] * factor).toFixed(5));
  const scale: [number, number, number] = [resize(0), resize(1), resize(2)];
  if (scale.some(value => !Number.isFinite(value) || value <= 0)) return false;
  // 원점이 몸 밖에 있는 GLB도 실제 저장할 세 축의 배율로 보정해 같은 자리에 세운다.
  const position = measured.base.sub(measured.offset(scale)).toArray();
  if (!position.every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return false;
  host.updateCustomModelTransform(selected.id, { scale, position }, { snap: false });
  return true;
}

/**
 * 소재 쉘프(`StudioBg3dAssetShelf`)의 각 카드 클릭을 실제 3D 씬 생성·조명·캐릭터 소환으로 직결한다.
 */
export async function executeShelfEntryOnHost(
  host: StudioStageSpawnerHostLike,
  entry: Pick<AssetShelfEntry, "id" | "category">,
  options?: { readonly fetchImpl?: typeof fetch },
): Promise<boolean> {
  const directCatalogMatch = findStudioStageActorCatalogEntry(entry.id);
  if (directCatalogMatch) {
    return spawnStageActorOnHost(host, directCatalogMatch, options);
  }

  switch (entry.id) {
    case "room-classroom":
      return Boolean(host.addSceneTemplate?.("classroom"));
    case "room-alley":
      return Boolean(host.addSceneTemplate?.("alley") || host.addSceneTemplate?.("city_street"));
    case "room-office":
      return Boolean(host.addSceneTemplate?.("office"));
    case "prop-desk":
    case "prop-cafe": {
      const prop = findStudioStageActorCatalogEntry(entry.id === "prop-desk" ? "stage-prop-desk-set" : "stage-prop-cafe-table");
      return prop ? spawnStageActorOnHost(host, prop, options) : false;
    }
    case "char-turnaround": {
      const actor = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-female");
      return actor ? spawnStageActorOnHost(host, actor, options) : false;
    }
    case "char-duo":
      return spawnDialogueDuoOnHost(host, options);
    case "light-sunset": {
      const sunsetPreset = STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.find((p) => p.id === "sunset")
        ?? STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS[0];
      if (sunsetPreset && typeof host.applyWebtoonAtmospherePreset === "function") {
        host.applyWebtoonAtmospherePreset(sunsetPreset);
        host.setLineArtPreview?.(true);
        return true;
      }
      return false;
    }
    case "light-cc0":
      if (typeof host.applySurfacePreset === "function" && typeof host.firstSelectedId === "string") {
        host.applySurfacePreset(host.firstSelectedId, "matte-plaster");
        return true;
      }
      return false;
    default: {
      const addModel = host.addCustomModelToScene as ((id: string) => Promise<boolean> | boolean) | undefined;
      return addModel ? Boolean(await addModel(entry.id)) : false;
    }
  }
}
