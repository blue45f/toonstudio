/**
 * 단일 통합 3D 스테이지 액터(VRM 캐릭터·포즈 마네킹·가구 소품·쉘프 프리셋) 실배치 및 2인 구도 정렬 실행기.
 *
 * 1. `.vrm` 바이너리(GLB 2.0 컨테이너)의 `extensionsUsed` 중복 제거 및 `extensionsRequired` 안전 정규화를 수행해
 *    배경과 동일한 Three.js/R3F 씬 그래프(`customModels`)에 스켈레톤·모프 타겟 손실 없이 반입한다.
 * 2. 소재 쉘프(`StudioBg3dAssetShelf`)의 모든 카드 ID를 실제 3D 씬 뮤테이션으로 직결하여 더미 동작을 제거한다.
 * 3. 같은 공간 안의 복수 캐릭터(투샷 대화, 마주 보기 정렬, 신장 미터 스케일링)를 즉시 배치·정렬한다.
 */

import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  STUDIO_STAGE_VRM_CHARACTER_CATALOG,
  findStudioStageActorCatalogEntry,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import {
  STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS,
  type StudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import {
  STUDIO_STAGE_ACTING_POSE_PRESETS,
  buildStagePoseJointOverrides,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

import type { AssetShelfEntry } from "./StudioBg3dAssetShelf";
import type { StudioShared3dCharacterTransformCommitHandler } from "../studio-shared-3d-scene-bridge";

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a;

export interface StudioStageSpawnerHostLike {
  readonly customModels?: ReadonlyArray<{
    readonly id: string;
    readonly modelId?: string;
    readonly name?: string;
    readonly position?: readonly [number, number, number];
    readonly rotation?: readonly [number, number, number];
    readonly scale?: readonly [number, number, number];
  }>;
  readonly sharedCharacters?: ReadonlyArray<{
    readonly elementId: string;
    readonly runtimeKey: string;
    readonly placementHash: `sha256:${string}`;
    readonly label: string;
    readonly stageTransform: {
      readonly position: readonly [number, number, number];
      readonly rotationY: number;
    };
  }>;
  readonly selectedCustomModel?: {
    readonly id: string;
    readonly modelId?: string;
    readonly name?: string;
    readonly position?: readonly [number, number, number];
    readonly rotation?: readonly [number, number, number];
    readonly scale?: readonly [number, number, number];
  } | null;
  readonly getCustomModels?: () => StudioStageSpawnerHostLike["customModels"];
  readonly getSelectedCustomModel?: () => StudioStageSpawnerHostLike["selectedCustomModel"];
  readonly selectedModelJoints?: readonly StageJointDescriptorLike[];
  readonly importMarketplaceModelFiles?: (
    files: readonly File[],
    rights?: {
      readonly status?: "owned" | "licensed" | "public-domain" | "unknown";
      readonly commercialUse?: boolean;
      readonly attributionRequired?: boolean;
      readonly licenseName?: string;
    },
  ) => Promise<boolean>;
  readonly addSceneTemplate?: (templateId: string) => boolean;
  readonly addComposite?: (presetId: string) => void;
  readonly addPrimitive?: (kind: "box" | "cylinder" | "plane" | "sphere") => void;
  readonly updateCustomModelTransform?: (
    id: string,
    key: "position" | "rotation" | "scale",
    axis: 0 | 1 | 2,
    value: number,
  ) => void;
  readonly updateCustomModelPose?: (
    id: string,
    updater: (current: { readonly joints: readonly { readonly jointKey: string; readonly rotation?: readonly [number, number, number, number] }[] }) => {
      readonly joints: readonly { readonly jointKey: string; readonly rotation?: readonly [number, number, number, number] }[];
    },
  ) => void;
  readonly changeSelectedGenericModelClassification?: (
    classification: "character" | "creature" | "prop",
  ) => void;
  readonly groundSelectedEntity?: () => void;
  readonly focusSelectedEntity?: () => void;
  readonly applyWebtoonAtmospherePreset?: (
    preset: StudioBg3dWebtoonAtmospherePreset | StudioBg3dWebtoonAtmospherePresetId,
  ) => void;
  readonly applySurfacePreset?: (presetId: string) => void;
  readonly setLineArtPreview?: (enabled: boolean | ((prev: boolean) => boolean)) => void;
  readonly commitSharedCharacterTransform?: StudioShared3dCharacterTransformCommitHandler;
  readonly [key: string]: unknown;
}

/**
 * `.vrm` 파일(GLB 2.0 바이너리)을 BG3D 엄격 GLB 검증기와 호환되는 표준 `.glb` 바이트로 정규화한다.
 * 스킨(관절), 모프 타겟(표정), 내장 PNG/JPEG 텍스처는 100% 그대로 보존한다.
 */
export function normalizeVrmBytesToStageGlb(
  input: ArrayBuffer | Uint8Array,
): Uint8Array<ArrayBuffer> {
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

/**
 * 사용자가 선택한 로컬 파일 목록에서 `.vrm` 파일을 자동으로 스테이지 호환 `.glb` `File`로 변환한다.
 */
export async function prepareStageModelFilesWithVrmSupport(
  files: readonly File[],
): Promise<{ readonly files: readonly File[]; readonly hadVrm: boolean }> {
  const prepared: File[] = [];
  let hadVrm = false;
  for (const file of files) {
    if (/\.vrm$/iu.test(file.name)) {
      hadVrm = true;
      const rawBuffer = await file.arrayBuffer();
      const normalizedGlb = normalizeVrmBytesToStageGlb(rawBuffer);
      const safeStem = file.name.replace(/\.vrm$/iu, "").trim() || "vrm-character";
      prepared.push(
        new File([normalizedGlb], `${safeStem}.glb`, {
          type: "model/gltf-binary",
          lastModified: file.lastModified || Date.now(),
        }),
      );
    } else {
      prepared.push(file);
    }
  }
  return { files: prepared, hadVrm };
}

export async function fetchStageActorEntryAsFile(
  entry: StudioStageActorCatalogEntry,
  fetchImpl: typeof fetch = fetch,
): Promise<File> {
  const response = await fetchImpl(entry.assetUrl);
  if (!response.ok) {
    throw new Error(`3D 에셋을 불러오지 못했어요 (${response.status}): ${entry.labelKo}`);
  }
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("text/html")) {
    throw new Error(`유효한 3D 바이너리 응답이 아니에요: ${entry.labelKo}`);
  }
  const rawBuffer = await response.arrayBuffer();
  const isVrm = /\.vrm(?:$|\?)/iu.test(entry.assetUrl);
  const bytes = isVrm
    ? normalizeVrmBytesToStageGlb(rawBuffer)
    : new Uint8Array(rawBuffer);
  const fileStem = entry.id.replace(/[^a-z0-9_-]/giu, "-");
  return new File([bytes], `${fileStem}.glb`, { type: "model/gltf-binary" });
}

/**
 * 카탈로그 캐릭터·포즈 마네킹·소품을 현재 열려 있는 3D 스테이지 공간(Y=0 바닥 기준)에 즉시 소환한다.
 */
export async function spawnStageActorOnHost(
  host: StudioStageSpawnerHostLike,
  entry: StudioStageActorCatalogEntry,
  options?: {
    readonly positionOffset?: readonly [number, number, number];
    readonly rotationYRadians?: number;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<boolean> {
  if (entry.kind === "stage-prop" && entry.compositePresetId && typeof host.addComposite === "function") {
    host.addComposite(entry.compositePresetId);
    host.groundSelectedEntity?.();
    return true;
  }

  if (typeof host.importMarketplaceModelFiles !== "function") {
    return false;
  }

  const liveBeforeModels =
    (typeof host.getCustomModels === "function" ? host.getCustomModels() : undefined)
    ?? (host as { readonly physicsRuntimeSourceRef?: { readonly current?: { readonly customModels?: StudioStageSpawnerHostLike["customModels"] } } }).physicsRuntimeSourceRef?.current?.customModels
    ?? host.customModels
    ?? [];
  const beforeIds = new Set(liveBeforeModels.map((item) => item.id));
  const file = await fetchStageActorEntryAsFile(entry, options?.fetchImpl);
  const imported = await host.importMarketplaceModelFiles([file], {
    status: "owned",
    commercialUse: true,
    attributionRequired: false,
  });
  if (!imported) return false;

  if (entry.kind === "vrm-character" || entry.kind === "pose-mannequin") {
    host.changeSelectedGenericModelClassification?.("character");
  }

  const liveAfterModels =
    (typeof host.getCustomModels === "function" ? host.getCustomModels() : undefined)
    ?? (host as { readonly physicsRuntimeSourceRef?: { readonly current?: { readonly customModels?: StudioStageSpawnerHostLike["customModels"] } } }).physicsRuntimeSourceRef?.current?.customModels
    ?? host.customModels
    ?? [];
  const addedModel = liveAfterModels.find((item) => !beforeIds.has(item.id))
    ?? (typeof host.getSelectedCustomModel === "function" ? host.getSelectedCustomModel() : undefined)
    ?? host.selectedCustomModel
    ?? liveAfterModels[liveAfterModels.length - 1]
    ?? null;

  if (addedModel && typeof host.updateCustomModelTransform === "function") {
    // 기존 씬에 캐릭터가 이미 있으면 겹치지 않도록 좌우로 자연스럽게 벌려 배치한다.
    const existingCount = Math.max(0, liveAfterModels.length - 1);
    const autoSpreadX = options?.positionOffset
      ? options.positionOffset[0]
      : existingCount === 0
        ? 0
        : (existingCount % 2 === 1 ? 0.68 : -0.68) * Math.ceil(existingCount / 2);
    const targetZ = options?.positionOffset ? options.positionOffset[2] : 0;

    host.updateCustomModelTransform(addedModel.id, "position", 0, Number(autoSpreadX.toFixed(3)));
    host.updateCustomModelTransform(addedModel.id, "position", 1, options?.positionOffset?.[1] ?? 0);
    host.updateCustomModelTransform(addedModel.id, "position", 2, Number(targetZ.toFixed(3)));
    if (options?.rotationYRadians !== undefined) {
      host.updateCustomModelTransform(addedModel.id, "rotation", 1, options.rotationYRadians);
    }
  }

  host.groundSelectedEntity?.();

  // VRM 캐릭터는 소환 직후 T포즈 대신 자연스러운 기본 서기 자세를 적용해 즉시 웹툰 컷에 쓸 수 있게 한다.
  if (
    entry.kind === "vrm-character"
    && addedModel
    && typeof host.updateCustomModelPose === "function"
    && (host.selectedModelJoints?.length ?? 0) > 0
  ) {
    const relaxedPreset = STUDIO_STAGE_ACTING_POSE_PRESETS[0];
    if (relaxedPreset) {
      const overrides = buildStagePoseJointOverrides(host.selectedModelJoints ?? [], relaxedPreset);
      if (overrides.length > 0) {
        host.updateCustomModelPose(addedModel.id, () => ({ joints: overrides }));
      }
    }
  }

  return true;
}

/**
 * 원클릭 2인 대화 투샷 소환: 두 캐릭터를 1.3m 간격으로 마주 보게 배치한다.
 */
export async function spawnDialogueDuoOnHost(
  host: StudioStageSpawnerHostLike,
  options?: { readonly fetchImpl?: typeof fetch },
): Promise<boolean> {
  const actorA = STUDIO_STAGE_VRM_CHARACTER_CATALOG[1] ?? STUDIO_STAGE_POSE_MANNEQUIN_CATALOG[3];
  const actorB = STUDIO_STAGE_VRM_CHARACTER_CATALOG[2] ?? STUDIO_STAGE_POSE_MANNEQUIN_CATALOG[0];
  if (!actorA || !actorB) return false;

  const firstOk = await spawnStageActorOnHost(host, actorA, {
    positionOffset: [-0.65, 0, 0],
    rotationYRadians: Math.PI / 2,
    fetchImpl: options?.fetchImpl,
  });
  const secondOk = await spawnStageActorOnHost(host, actorB, {
    positionOffset: [0.65, 0, 0],
    rotationYRadians: -Math.PI / 2,
    fetchImpl: options?.fetchImpl,
  });
  return firstOk || secondOk;
}

/**
 * 현재 3D 공간에 배치된 최근 두 인물(또는 연결 캐릭터)을 웹툰 표준 대화 거리(1.3m)로 마주 보게 정렬한다.
 */
export function arrangeCharactersFaceToFaceOnHost(
  host: StudioStageSpawnerHostLike,
  distanceMeters = 1.3,
): boolean {
  const half = Number((Math.max(0.5, Math.min(4, distanceMeters)) / 2).toFixed(3));
  const models =
    (typeof host.getCustomModels === "function" ? host.getCustomModels() : undefined)
    ?? (host as { readonly physicsRuntimeSourceRef?: { readonly current?: { readonly customModels?: StudioStageSpawnerHostLike["customModels"] } } }).physicsRuntimeSourceRef?.current?.customModels
    ?? host.customModels
    ?? [];
  if (models.length >= 2 && typeof host.updateCustomModelTransform === "function") {
    const left = models[models.length - 2]!;
    const right = models[models.length - 1]!;
    const centerZ = Number((((left.position?.[2] ?? 0) + (right.position?.[2] ?? 0)) / 2).toFixed(3));
    host.updateCustomModelTransform(left.id, "position", 0, -half);
    host.updateCustomModelTransform(left.id, "position", 1, 0);
    host.updateCustomModelTransform(left.id, "position", 2, centerZ);
    host.updateCustomModelTransform(left.id, "rotation", 1, Math.PI / 2);

    host.updateCustomModelTransform(right.id, "position", 0, half);
    host.updateCustomModelTransform(right.id, "position", 1, 0);
    host.updateCustomModelTransform(right.id, "position", 2, centerZ);
    host.updateCustomModelTransform(right.id, "rotation", 1, -Math.PI / 2);
    return true;
  }

  const shared = host.sharedCharacters ?? [];
  if (shared.length >= 2 && typeof host.commitSharedCharacterTransform === "function") {
    const left = shared[0]!;
    const right = shared[1]!;
    host.commitSharedCharacterTransform({
      elementId: left.elementId,
      expectedRuntimeKey: left.runtimeKey,
      expectedPlacementHash: left.placementHash,
      transform: { position: [-half, 0, 0], rotationY: Math.PI / 2 },
    });
    host.commitSharedCharacterTransform({
      elementId: right.elementId,
      expectedRuntimeKey: right.runtimeKey,
      expectedPlacementHash: right.placementHash,
      transform: { position: [half, 0, 0], rotationY: -Math.PI / 2 },
    });
    return true;
  }

  return false;
}

/**
 * 선택된 커스텀 캐릭터의 등신대 신장 배율(기본 1.70m 대비 균일 스케일)을 조정한다.
 */
export function applySelectedCharacterHeightMeters(
  host: StudioStageSpawnerHostLike,
  targetHeightMeters: number,
  referenceHeightMeters = 1.7,
): boolean {
  const selected =
    (typeof host.getSelectedCustomModel === "function" ? host.getSelectedCustomModel() : undefined)
    ?? host.selectedCustomModel;
  if (!selected || typeof host.updateCustomModelTransform !== "function") return false;
  const clamped = Math.max(1.2, Math.min(2.2, targetHeightMeters));
  const scaleFactor = Number((clamped / referenceHeightMeters).toFixed(3));
  host.updateCustomModelTransform(selected.id, "scale", 0, scaleFactor);
  host.updateCustomModelTransform(selected.id, "scale", 1, scaleFactor);
  host.updateCustomModelTransform(selected.id, "scale", 2, scaleFactor);
  host.groundSelectedEntity?.();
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
      if (typeof host.addComposite === "function") {
        host.addComposite("desk_set");
        host.groundSelectedEntity?.();
        return true;
      }
      return false;
    case "prop-cafe":
      if (typeof host.addComposite === "function") {
        host.addComposite("cafe_table");
        host.groundSelectedEntity?.();
        return true;
      }
      return false;
    case "char-turnaround": {
      const mannequin = STUDIO_STAGE_VRM_CHARACTER_CATALOG[0] ?? STUDIO_STAGE_POSE_MANNEQUIN_CATALOG[0];
      return mannequin ? spawnStageActorOnHost(host, mannequin, options) : false;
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
      if (typeof host.applySurfacePreset === "function") {
        host.applySurfacePreset("matte-plaster");
        return true;
      }
      return false;
    default: {
      const addModel = host.addCustomModelToScene as ((id: string) => Promise<boolean> | boolean) | undefined;
      return addModel ? Boolean(await addModel(entry.id)) : false;
    }
  }
}
