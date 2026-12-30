import type { Mesh, Object3D } from "three";

import { getAuthUserId } from "@/platform/auth-session-bridge";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import { readStudioBg3dArtworkPropMesh } from "./studio-bg3d-artwork-prop";
import { findStudioBg3dBundleAssetByHash, isStudioBg3dBundleAssetId } from "./studio-bg3d-bundle-theme-packs";
import type { Bg3dModelLibraryEntry, Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import { getStudioBg3dEnvironmentAsset, getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { resolveStudioBg3dMetricInstanceScale, type StudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import {
  STUDIO_BG3D_GLB_MIME, type StudioBg3dHandGrip, type StudioBg3dModelAttachment, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document-types";
import { readSessionModelSource } from "./studio-bg3d-session-model-storage";
import { sameStudioBg3dModelRights } from "./studio-bg3d-model-source-storage";
import { stageIdentityCatalog } from "./studio-stage-catalog-identity";

type CacheRecord = Pick<Bg3dVerifiedStoredRecord, "id"> & Partial<Omit<Bg3dVerifiedStoredRecord, "contentHash">>
  & { readonly contentHash?: string; readonly blobRef?: { readonly hash: string; readonly bytes: number; readonly mime: string } };
type CacheEntry = Partial<Omit<StudioBg3dModelRootCacheEntry, "record">> & { readonly record: CacheRecord };
type LibraryRow = Partial<Omit<Bg3dModelLibraryEntry, "contentHash">> & { readonly id: string; readonly contentHash?: string | null };
type ReadonlyIndex<T> = { readonly current: ReadonlyMap<string, T> };
type SourceModel = Partial<Pick<BgCustomModelInstance,
  "id" | "modelId" | "parentId" | "linkedSourceId" | "bodyProportions" | "skpInteractions" | "animation">>
  & { readonly handGrip?: Partial<StudioBg3dHandGrip> };

/** 간편 화면과 건네기·배역 교체는 일부 필드만 노출한다. 실제 바인딩과 권리 검사는 모두 동일하다. */
interface SourceHost {
  readonly modelRootCacheRef?: ReadonlyIndex<CacheEntry>;
  readonly attachmentByStorageModelIdRef?: ReadonlyIndex<Partial<StudioBg3dModelAttachment>>;
  readonly storageModelIdByAttachmentIdRef?: ReadonlyIndex<string>;
  readonly materialBackend?: StudioBg3dMaterialBackend;
  readonly isMaterialBackendCurrent?: () => boolean;
  readonly genericModelClassifications?: ReadonlyMap<string, string>;
  readonly genericModelSourceFormats?: ReadonlyMap<string, string>;
  readonly modelLibrary?: readonly LibraryRow[];
  readonly modelLibraryStatus?: string;
  readonly recoveryScope?: { readonly durability: string; readonly authUserId: string } | null;
  readonly physicsRuntimeSourceRef?: { readonly current?: {
    readonly customModels?: readonly SourceModel[];
    readonly document?: Partial<Pick<StudioBg3dSceneDocument, "nodes" | "attachments">>;
  } };
}

export interface StageArtworkGripSource {
  readonly hash: `sha256:${string}`;
  /** 정점은 원래 미터 단위다. 캐시의 메시와 재질은 공유하므로 수정하지 않는다. */
  readonly mesh: Mesh;
  readonly normalizationScale: number;
  /** 정규화된 캐시를 원래 크기로 놓는 배율이다. 이미 배치한 인스턴스의 크기와는 구분한다. */
  readonly scale: StudioBg3dMetricInstanceScale;
}

function originalAttachment(attachment: Partial<StudioBg3dModelAttachment> | undefined): attachment is StudioBg3dModelAttachment {
  return !!attachment?.id && attachment.source === "local-library" && attachment.metricPolicy === "authored-metres"
    && typeof attachment.name === "string" && typeof attachment.hash === "string" && typeof attachment.byteSize === "number"
    && attachment.mime === STUDIO_BG3D_GLB_MIME && !!attachment.rights;
}

/** 빈 보관함에서 원고를 열면 반출 권리와 최초 출처를 복구하지 않는다.
 * 이때도 실제로 복원된 연결을 푸는 데 필요한 양 끝과 저장된 손 관절은 확인할 수 있다. */
function matchesArchivedGrip(host: SourceHost, model: SourceModel, attachment: StudioBg3dModelAttachment, record: CacheRecord) {
  const { blobRef } = record;
  const live = host.physicsRuntimeSourceRef?.current;
  const document = live?.document;
  if (!model.id || !model.parentId || !model.handGrip?.before || !document?.nodes || !document.attachments
    || !blobRef || blobRef.hash !== attachment.hash || blobRef.bytes !== attachment.byteSize || blobRef.mime !== attachment.mime
    || readSessionModelSource(attachment, record.id) || !live?.customModels?.includes(model)) return false;
  const actor = live.customModels.find(item => item.id === model.parentId);
  if (!actor?.modelId || actor.linkedSourceId || actor.parentId || actor.handGrip || actor.id === model.id) return false;
  const propNode = document.nodes.find(node => node.id === model.id);
  const actorNode = document.nodes.find(node => node.id === actor.id);
  if (propNode?.kind !== "model" || actorNode?.kind !== "model" || propNode.parentId !== actor.id
    || propNode.attachmentId !== attachment.id || !jsonStructuresEqual(propNode.handGrip, model.handGrip)
    || !jsonStructuresEqual(document.attachments.find(item => item.id === attachment.id), attachment)) return false;
  const actorFile = host.attachmentByStorageModelIdRef?.current.get(actor.modelId);
  const actorEntry = host.modelRootCacheRef && readStudioBg3dModelCacheEntry(host.modelRootCacheRef.current, actor.modelId, host.materialBackend);
  return !!actorFile?.hash && actorFile.id === actorNode.attachmentId
    && host.storageModelIdByAttachmentIdRef?.current.get(actorNode.attachmentId) === actor.modelId
    && actorEntry?.record.contentHash === actorFile.hash && actorEntry.record.byteSize === actorFile.byteSize
    && stageIdentityCatalog.actor(actorFile.hash) !== undefined
    && jsonStructuresEqual(document.attachments.find(item => item.id === actorFile.id), actorFile);
}

function readOrigin(host: SourceHost, attachment: StudioBg3dModelAttachment, record: CacheRecord, archived?: SourceModel) {
  const { id, contentHash, rights, validatorMetrics: metrics, byteSize, blob } = record;
  if (!metrics || !rights || !blob || !sameStudioBg3dModelRights(attachment.rights, rights)
    || attachment.hash !== contentHash || attachment.byteSize !== byteSize || attachment.mime !== record.mime || record.format !== "glb"
    || blob.size !== byteSize || blob.type !== record.mime || metrics.byteSize !== byteSize
    || !Number.isSafeInteger(byteSize) || byteSize <= 0 || metrics.nodes !== 1 || metrics.meshes !== 1
    || metrics.meshPrimitives !== 1 || metrics.materials !== 1 || metrics.animations || metrics.skins || metrics.morphTargets) return null;
  const source = readStudioBg3dEffectiveModelSourceRestriction(record);
  // 이 판정은 장면 안에서의 자세 변경만 허용한다. 반출·상업 이용 권리는 원본 그대로 둔다.
  if (source.parent || (rights.status !== "owned" && rights.status !== "public-domain"
    && !(rights.status === "unknown" && rights.commercialUse === false && source.modelFileExport === "unknown"))) return null;
  if (archived) {
    if (!Object.hasOwn(record, "sourceRestriction") || source.origin !== null || source.modelFileExport !== "unknown"
      || rights.status === "unknown" || !matchesArchivedGrip(host, archived, attachment, record)) return null;
  } else if (source.origin?.kind !== "studio-generated" || source.origin.recordId !== id || source.origin.sha256 !== contentHash) return null;
  if (!isArtworkHash(contentHash)) return null;
  const hash = contentHash;
  const workflow = parseStudioGeneric3dWorkflowMetadata(attachment);
  const classification = host.genericModelClassifications?.get(id);
  const format = host.genericModelSourceFormats?.get(id);
  if ((attachment.generic3dWorkflow && !workflow) || (workflow?.classification ?? "prop") !== "prop"
    || (workflow?.sourceFormat ?? "glb") !== "glb" || (classification ?? "prop") !== "prop" || (format ?? "glb") !== "glb"
    || isStudioBg3dBundleAssetId(id) || findStudioBg3dBundleAssetByHash(hash) || getStudioBg3dEnvironmentAsset(id)
    || getStudioBg3dEnvironmentAssetByHash(hash) || stageIdentityCatalog.byHash(hash.slice(7)) !== undefined) return null;

  // 보관함이 아직 열리지 않았을 수 있다. 임시 원본은 재저장 뒤에도 처음 첨부와 같은 객체를 사용한다.
  const session = readSessionModelSource(attachment, id);
  if (session && session !== record) return null;
  const rows = host.modelLibrary?.filter(row => row.id === id);
  const row = rows?.[0];
  if (row ? rows?.length !== 1 || row.source !== "sqlite-opfs" || !row.canUse || row.status !== "verified"
    || row.format !== "glb" || row.contentHash !== hash || row.byteSize !== byteSize || row.commercialUse !== rights.commercialUse
    : !session && host.modelLibraryStatus === "ready") return null;
  return { hash, metrics };
}

function untransformed(node: Object3D) {
  const { x, y, z, w } = node.quaternion;
  return node.visible && node.matrixAutoUpdate && node.position.lengthSq() === 0 && x === 0 && y === 0 && z === 0 && Math.abs(w) === 1;
}

/** 현재 장면의 연결과 검증을 마친 캐시만 읽는다. 인스턴스의 손 부모는 건네기·재개방에도 유지된다. */
export function readStageArtworkGripSource(host: SourceHost, model: SourceModel): StageArtworkGripSource | null {
  return readSource(host, model, false);
}

function isArtworkHash(value: string | undefined): value is `sha256:${string}` {
  return !!value && /^sha256:[0-9a-f]{64}$/u.test(value);
}

/** 복원된 연결의 분리만 허용하며 새로 쥘 수 있는 원본으로 취급하지 않는다. */
export function readStageArchivedGripSource(host: SourceHost, model: SourceModel): StageArtworkGripSource | null {
  return model.parentId && model.handGrip ? readSource(host, model, true) : null;
}

function readSource(host: SourceHost, model: SourceModel, archived: boolean): StageArtworkGripSource | null {
  const id = model.modelId;
  if (!id || model.linkedSourceId || model.bodyProportions || model.skpInteractions || model.animation
    || host.isMaterialBackendCurrent?.() === false) return null;
  if (host.recoveryScope?.durability === "durable" && host.recoveryScope.authUserId !== getAuthUserId()) return null;
  const attachments = host.attachmentByStorageModelIdRef?.current;
  const reverse = host.storageModelIdByAttachmentIdRef?.current;
  const cache = host.modelRootCacheRef?.current;
  if (!attachments || !reverse || !cache) return null;
  const attachment = attachments.get(id);
  if (!originalAttachment(attachment) || attachment.id === id || reverse.get(attachment.id) !== id) return null;
  for (const [key, other] of attachments) {
    if (key !== id && (other.id === attachment.id || other.hash === attachment.hash)) return null;
  }
  for (const [key, storageId] of reverse) if (key !== attachment.id && storageId === id) return null;
  const cached = readStudioBg3dModelCacheEntry(cache, id, host.materialBackend);
  if (!cached?.admissionPolicyKeys?.size || !cached.admittedProfiles?.size || cached.animations?.length
    || cached.joints?.length || cached.morphTargets?.length || !cached.root || cached.root.parent) return null;
  const { record, root, normalizationScale } = cached;
  if (normalizationScale === undefined) return null;
  try {
    const origin = readOrigin(host, attachment, record, archived ? model : undefined);
    if (!origin || !untransformed(root)) return null;
    const mesh = readStudioBg3dArtworkPropMesh(root, { normalizationScale, cacheOriginalBounds: true });
    if (!mesh || mesh.parent !== root || !untransformed(mesh) || mesh.scale.toArray().some(value => value !== 1)) return null;
    const { index, attributes: { position, normal, uv } } = mesh.geometry;
    const { hash, metrics } = origin;
    // 원화 인코더의 네 접근자만 허용한다. 바깥 치수가 같아도 정점이나 UV를 다시 쓴 캐시는 제외한다.
    if (!index || !index.count || index.count !== 3 * metrics.triangles || cached.metrics?.triangles !== metrics.triangles
      || position?.itemSize !== 3 || normal?.itemSize !== 3 || uv?.itemSize !== 2
      || position.count !== normal.count || position.count !== uv.count || position.count * 3 + index.count !== metrics.accessorElements
      || [index, position, normal, uv].some(attribute => !("version" in attribute) || attribute.version !== 0)) return null;
    return { hash, mesh, normalizationScale, scale: resolveStudioBg3dMetricInstanceScale(attachment.metricPolicy, { root, normalizationScale }) };
  } catch {
    // 손상된 출처·형상·미터 배율은 일반 장면 모델로 남기고 손 소품 후보에서는 제외한다.
    return null;
  }
}
