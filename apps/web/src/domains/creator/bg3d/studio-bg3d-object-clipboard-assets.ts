import * as THREE from "three";
import { makeGeometry } from "../studio-background-3d-primitives";
import { prepareStudioBg3dTemplateSave, assertStudioBg3dTemplateHydration } from "./studio-bg3d-measurement-template";
import { prepareStudioBg3dObjectClipboardInsertion } from "./studio-bg3d-object-clipboard-plan";
import { resolveBg3dModelHashV12 as resolveBg3dModelHash } from "./studio-bg3d-model-library-loader";
import { admitAndCacheStudioBg3dModel, attachmentMatchesRecord, bindModelAttachment, type StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { readStudioBg3dModelCacheEntry, studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { createStudioBg3dClipboardCacheLease } from "./studio-bg3d-object-clipboard-cache";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { calculateStudioBg3dThreeWorldMatrix } from "./studio-bg3d-three-hierarchy";
import { collectStudioBg3dEffectivelyVisibleEntityIds } from "./studio-bg3d-hierarchy";
import { strictStudioBg3dClipboardDocument } from "./studio-bg3d-object-clipboard-codec";
import type { StudioBg3dObjectClipboardHost } from "./studio-bg3d-object-clipboard-ports";
import type { StudioBg3dSceneDocument, StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

export function readStudioBg3dClipboardScene(host: StudioBg3dObjectClipboardHost) {
  const live = host.live.current;
  if (!live.primitives.length && !live.customModels.length && live.document.nodes.length) {
    throw new Error("장면 오브젝트를 복원하는 중이에요. 복원을 마친 뒤 다시 시도해 주세요.");
  }
  const document = live.primitives.length || live.customModels.length
    ? prepareStudioBg3dTemplateSave({ snapshot: live, camera: live.document.camera,
      attachmentByStorageModelId: host.attachments.current }).document
    : strictStudioBg3dClipboardDocument(live.document);
  const sources = new Map<string, THREE.Object3D>();
  for (const [storageId, attachment] of host.attachments.current) {
    const entry = readStudioBg3dModelCacheEntry(host.cache, storageId, host.materialBackend);
    if (entry && attachmentMatchesRecord(attachment, entry.record)) sources.set(attachment.hash, entry.root);
  }
  return { live, document, sources };
}

export async function verifyStudioBg3dClipboardSources(document: StudioBg3dSceneDocument, signal: AbortSignal) {
  const records = new Map<string, NonNullable<Awaited<ReturnType<typeof resolveBg3dModelHash>>["record"]>>();
  for (const attachment of document.attachments) {
    if (signal.aborted) throw new DOMException("붙여넣기를 취소했어요.", "AbortError");
    const { record } = await resolveBg3dModelHash(attachment.hash,
      { source: attachment.source === "local-library" ? "local-library" : undefined, signal });
    if (!record || !attachmentMatchesRecord(attachment, record)) {
      throw new Error("복사한 모델 원본이나 권리가 달라졌어요. 같은 브라우저의 모델 보관함을 확인해 주세요.");
    }
    records.set(attachment.id, record);
  }
  if (signal.aborted) throw new DOMException("붙여넣기를 취소했어요.", "AbortError");
  return records;
}

/** source와 destination의 중복 첨부는 같은 실제 저장 레코드에만 연결한다. */
export async function prepareStudioBg3dClipboardAssets(input: {
  readonly host: StudioBg3dObjectClipboardHost;
  readonly source: StudioBg3dSceneDocument;
  readonly createId: () => string;
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly verifySources?: import("./studio-bg3d-object-clipboard-ports").StudioBg3dPropPlacement["verify"];
}) {
  const { host, signal } = input;
  const current = readStudioBg3dClipboardScene(host);
  const insertion = prepareStudioBg3dObjectClipboardInsertion({ destination: current.document, source: input.source, createId: input.createId });
  const records = await verifyStudioBg3dClipboardSources(insertion.incoming, signal);
  input.verifySources?.(records);
  const attachments = new Map(host.attachments.current), storageIds = new Map(host.storageIds.current);
  const totalBytes = insertion.combined.attachments.reduce((sum, attachment) => sum + attachment.byteSize, 0);
  const cacheLease = createStudioBg3dClipboardCacheLease<StudioBg3dModelRootCacheEntry>(host.cache);
  try {
    for (const attachment of insertion.incoming.attachments) {
      if (!input.isCurrent() || signal.aborted) throw new Error("준비하는 동안 장면이 바뀌어 붙여넣지 않았어요.");
      const record = records.get(attachment.id);
      if (!record) throw new Error("복사한 모델의 검증된 원본이 없어요.");
      cacheLease.use(studioBg3dModelCacheKey(record.id, host.materialBackend));
      await admitAndCacheStudioBg3dModel({ record, document: insertion.combined, quality: host.quality,
        cumulativeUsedBytes: totalBytes - record.byteSize, renderer: host.renderer, materialBackend: host.materialBackend,
        cache: cacheLease.cache, pending: cacheLease.pending, isActive: input.isCurrent, signal,
        onCacheEntryCreated: (id, entry) => cacheLease.created(studioBg3dModelCacheKey(id, host.materialBackend), entry) });
      if (!bindModelAttachment({ attachmentByStorageModelId: attachments, storageModelIdByAttachmentId: storageIds }, record, attachment)) {
        throw new Error("붙여넣을 모델의 저장소 연결이 현재 장면과 달라요.");
      }
    }
    if (!input.isCurrent() || signal.aborted) throw new Error("준비하는 동안 장면이 바뀌어 붙여넣지 않았어요.");
    const hydrated = hydrateStudioBg3dDocumentToRuntime({ document: insertion.incoming, storageModelIdByAttachmentId: storageIds });
    assertStudioBg3dTemplateHydration(insertion.incoming, hydrated);
    const sources = new Map<string, THREE.Object3D>(), attachmentHashes = new Map<string, string>();
    for (const [storageId, attachment] of attachments) {
      const entry = readStudioBg3dModelCacheEntry(cacheLease.cache, storageId, host.materialBackend);
      if (entry && attachmentMatchesRecord(attachment, entry.record)) {
        sources.set(attachment.hash, entry.root); attachmentHashes.set(storageId, attachment.hash);
      }
    }
    const bounds = clipboardWorldBounds(insertion.incoming, sources);
    return { ...insertion, before: current, primitives: hydrated.primitives, models: hydrated.customModels,
      attachments, storageIds, sources, attachmentHashes, cache: cacheLease.cache, cacheLease, bounds };
  } catch (cause) { cacheLease.dispose(); throw cause; }
}

function clipboardWorldBounds(document: StudioBg3dSceneDocument, sources: ReadonlyMap<string, THREE.Object3D>) {
  const entities = document.nodes.map((node) => ({ id: node.id, parentId: node.parentId, ...node.transform }));
  const visible = collectStudioBg3dEffectivelyVisibleEntityIds(document.nodes), bounds = new THREE.Box3();
  for (const node of document.nodes) {
    if (!visible.has(node.id)) continue;
    const matrix = calculateStudioBg3dThreeWorldMatrix(entities, node.id);
    if (!matrix) throw new Error("붙여넣을 계층의 월드 좌표가 없어요.");
    const local = new THREE.Box3();
    if (node.kind === "primitive") {
      const geometry = makeGeometry(node.primitiveKind);
      try { geometry.computeBoundingBox(); if (geometry.boundingBox) local.copy(geometry.boundingBox); }
      finally { geometry.dispose(); }
    } else {
      const attachment = document.attachments.find((entry) => entry.id === node.attachmentId);
      const root = attachment ? sources.get(attachment.hash) : undefined;
      if (!root) throw new Error("붙여넣기 미리보기의 모델이 준비되지 않았어요.");
      local.setFromObject(root, true);
    }
    bounds.union(local.applyMatrix4(matrix));
  }
  if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)) {
    throw new Error("표시할 오브젝트가 없어요. 원본의 숨김을 해제하고 다시 복사해 주세요.");
  }
  return { min: [bounds.min.x, bounds.min.y, bounds.min.z] as const, max: [bounds.max.x, bounds.max.y, bounds.max.z] as const };
}

export function publishStudioBg3dClipboardAttachments(host: StudioBg3dObjectClipboardHost,
  attachments: ReadonlyMap<string, StudioBg3dModelAttachment>, storageIds: ReadonlyMap<string, string>): void {
  host.attachments.current.clear(); host.storageIds.current.clear();
  for (const [id, attachment] of attachments) host.attachments.current.set(id, attachment);
  for (const [id, storage] of storageIds) host.storageIds.current.set(id, storage);
}
