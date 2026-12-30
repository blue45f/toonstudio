import { Euler, Vector3 } from "three";

import { jsonStructuresEqual, MAX_WORLD_COORDINATE } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import { resolveDeviceQuality } from "./studio-bg3d-editor-derivations";
import { readStudioBg3dImageCharacterSource } from "./studio-bg3d-image-character-source";
import { planStudioBg3dImportBindings, studioBg3dPlacementName } from "./studio-bg3d-import-source-binding";
import { nameNewStudioBg3dCustomModel, splitStudioBg3dInstanceNameStem } from "./studio-bg3d-instance-naming";
import {
  combineStudioBg3dAbortSignals, studioBg3dModalOperationCoordinator, StudioBg3dStaleModalOperationError, type StudioBg3dModalSession,
} from "./studio-bg3d-modal-operation-coordinator";
import { readModelChangeRecord, savedModelChangeDocument } from "./studio-bg3d-model-change-source";
import { deleteStudioBg3dOwnedModelCacheEntry, readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { loadStudioBg3dMetricAttachment, measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { copyStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { assertStudioBg3dModelAttachmentAdmission, calculateStudioBg3dPlacedModelBytes } from "./studio-bg3d-model-placement-admission";
import { admitAndCacheStudioBg3dModel, attachmentMatchesRecord, type StudioBg3dModelRootCacheEntry as Model } from "./studio-bg3d-model-runtime-admission";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS, type StudioBg3dCameraSettings, type StudioBg3dModelAttachment, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { verifyStudioModelSourceReuse } from "./studio-bg3d-session-model-storage";
import { commitWithStageModelBindings } from "./studio-bg3d-stage-import";
import type { StagePropSwapHost as Host } from "./studio-stage-prop-swap-offer";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

interface Change {
  readonly live: StudioBg3dCanonicalDocumentSnapshot;
  readonly prop: BgCustomModelInstance;
  readonly entry: Bg3dModelLibraryEntry;
  readonly view: StudioBg3dCameraSettings;
  readonly session: StudioBg3dModalSession;
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
}

function staticProp(model: Model) {
  const { root, metrics, normalizationScale } = model;
  const axes = root.scale.toArray();
  return !root.parent && !model.joints.length && !model.animations.length && !model.morphTargets.length
    && !metrics.skins && !metrics.animations && !metrics.morphTargets && !metrics.lights
    && !readStudioBg3dImageCharacterSource(root)
    && axes.every(axis => Number.isFinite(axis) && axis > 0
      && (normalizationScale === undefined || Math.abs(axis - normalizationScale) <= 1e-12));
}

/** 캐시 원본의 축·중심·배율까지 반영한 두 경계로 배치 높이와 회전된 바닥 중앙을 일치시킨다. */
function placeReplacement(change: Change, from: Model, to: Model, original: StudioBg3dModelAttachment, attachment: StudioBg3dModelAttachment) {
  const { prop, live } = change;
  const before = measureStudioBg3dPlacementAsset(from.root);
  const after = measureStudioBg3dPlacementAsset(to.root);
  const ratio = before.size[1] / after.size[1];
  const scale = copyStudioBg3dMetricInstanceScale(prop.scale.map(axis => axis * ratio));
  const angle = new Euler(...prop.rotation);
  const offset = (bounds: typeof before, axes: typeof scale) => new Vector3(...bounds.localInsertionPoint)
    .multiply(new Vector3(...axes)).applyEuler(angle);
  const position = new Vector3(...prop.position).add(offset(before, prop.scale).sub(offset(after, scale))).toArray();
  if (!position.every(axis => Number.isFinite(axis) && Math.abs(axis) <= MAX_WORLD_COORDINATE)) throw new Error("prop-position");
  const next: BgCustomModelInstance = { ...prop, modelId: to.record.id, position, scale };
  // 원본 해시에 묶인 배치 표식은 새 모델에 넘기지 않는다. 사람이 지은 별칭과 컷별 참조는 그대로 둔다.
  delete next.stagePlacement;
  const name = prop.name?.trim();
  if (name) {
    const { suffix } = splitStudioBg3dInstanceNameStem(name);
    const stems = [from.record.name, studioBg3dPlacementName(from.record.id, from.record.name, original)];
    if (suffix === null || !stems.some(stem => name === stem + " " + suffix)) return next;
  }
  return nameNewStudioBg3dCustomModel({ ...next, name: undefined },
    studioBg3dPlacementName(to.record.id, change.entry.name, attachment),
    { primitives: live.primitives, customModels: live.customModels.filter(item => item.id !== prop.id) });
}

/** 장면의 조명·구도·다른 개체를 통째로 대조한다. 두 시점 모두 같은 노드 ID를 가져야 한다. */
function surroundings(document: StudioBg3dSceneDocument, id: string) {
  return { ...document, nodes: document.nodes.filter(node => node.id !== id), attachments: [] };
}

/** 미리보기나 새 배치 없이 단일 이력으로 바꾼다. 양쪽 원본의 첨부를 유지해야 실행 취소·다시 실행이 가능하다. */
export async function swapStageProp(h: Host, change: Change): Promise<boolean> {
  const { live, prop, entry, view, session, isCurrent } = change;
  const cache = h.modelRootCacheRef.current;
  const cached = (id: string) => readStudioBg3dModelCacheEntry(cache, id, h.materialBackend);
  const original = h.attachmentByStorageModelIdRef.current.get(prop.modelId);
  const source = cached(prop.modelId);
  if (!isCurrent() || !original || !source || source.record.id !== prop.modelId
    || !staticProp(source) || !attachmentMatchesRecord(original, source.record)) return false;
  const validated = savedModelChangeDocument(live, live.customModels, h.attachmentByStorageModelIdRef.current, view);
  if (!validated) return false;
  const before = { ...live, document: { ...live.document, camera: view } };
  const others = live.customModels.filter(item => item.id !== prop.id);
  const currentSource = () => h.modelRootCacheRef.current === cache && cached(prop.modelId) === source
    && h.attachmentByStorageModelIdRef.current.get(prop.modelId) === original && attachmentMatchesRecord(original, source.record);
  let created: Model | undefined;
  let committed = false;
  try {
    const result = await studioBg3dModalOperationCoordinator.runSceneMutation(session, async lease => {
      const combined = combineStudioBg3dAbortSignals([lease.signal, change.signal]);
      const active = () => lease.isCurrent() && isCurrent() && currentSource();
      const assertCurrent = () => {
        if (!active()) throw new StudioBg3dStaleModalOperationError();
      };
      try {
        assertCurrent();
        const incoming = await readModelChangeRecord(entry.id, combined.signal);
        assertCurrent();
        if (!incoming || incoming.id !== entry.id || incoming.contentHash !== entry.contentHash || incoming.byteSize !== entry.byteSize
          || incoming.updatedAt !== entry.updatedAt || incoming.name !== entry.name
          || incoming.rights.commercialUse !== entry.commercialUse || incoming.contentHash === original.hash) throw new Error("prop-version");
        // 복제·파생이 아닌 다른 원본의 선택이다. 새 파일 자체의 권리와 원본 반출 제한을 사용한다.
        const binding = await planStudioBg3dImportBindings({
          ctx: h, records: [incoming], formats: [h.genericModelSourceFormats.get(incoming.id) ?? "glb"],
          placements: [undefined], assertCurrent,
        });
        const bound = binding.bindings[0];
        if (!bound || bound.attachment.source !== "local-library" || !attachmentMatchesRecord(bound.attachment, incoming)) {
          throw new Error("prop-binding");
        }
        const { record, attachment } = bound;
        const classification = parseStudioGeneric3dWorkflowMetadata(attachment)?.classification ?? h.genericModelClassifications.get(record.id);
        if (classification && classification !== "prop") throw new Error("prop-classification");
        const { nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent } = binding;
        const checkBudget = () => assertStudioBg3dModelAttachmentAdmission({
          models: others, attachments: nextAttachmentByStorageId, candidateAttachments: [attachment],
          maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
          maximumCumulativeBytes: live.document.budgets.complexity.maxModelBytes,
        });
        checkBudget();
        const next = await admitAndCacheStudioBg3dModel({
          record, document: live.document, quality: resolveDeviceQuality(live.document, h.viewportHostRef.current, "edit", h.recoveryQuality?.active === true),
          cumulativeUsedBytes: calculateStudioBg3dPlacedModelBytes(others, nextAttachmentByStorageId, record.id),
          renderer: h.modelRenderer, materialBackend: h.materialBackend, cache, pending: h.modelLoadPendingRef.current,
          signal: combined.signal, isActive: active, onCacheEntryCreated: (_, value) => { created = value; },
        });
        assertCurrent();
        if (next !== cached(record.id) || !staticProp(next) || !attachmentMatchesRecord(attachment, next.record)
          || next.record.id !== record.id || (next.record !== record && !await verifyStudioModelSourceReuse(next.record, record))) {
          throw new Error("prop-cache");
        }
        const updated = await loadStudioBg3dMetricAttachment(attachment,
          h.attachmentByStorageModelIdRef.current.get(record.id), record.contentHash, next);
        assertCurrent();
        assertBindingsCurrent();
        nextAttachmentByStorageId.set(record.id, updated);
        const sourceFormat = parseStudioGeneric3dWorkflowMetadata(updated)?.sourceFormat ?? bound.sourceFormat;
        const placed = placeReplacement(change, source, next, original, updated);
        const customModels = live.customModels.map(item => item.id === prop.id ? placed : item);
        const document = savedModelChangeDocument(live, customModels, nextAttachmentByStorageId, view);
        if (!document || !jsonStructuresEqual(surroundings(validated, prop.id), surroundings(document, prop.id))) {
          throw new Error("prop-document");
        }
        return { next, nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent, checkBudget, document, customModels, sourceFormat };
      } finally {
        combined.dispose();
      }
    }, ({ next, nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent, checkBudget, document, customModels, sourceFormat }) => {
      const id = next.record.id;
      if (!isCurrent() || !currentSource() || cached(id) !== next) throw new StudioBg3dStaleModalOperationError();
      assertBindingsCurrent();
      checkBudget();
      commitWithStageModelBindings(h, nextAttachmentByStorageId, nextStorageIdByAttachment, () => {
        h.commitImmediateHistoryTransition(live.primitives, customModels, document, before, {
          commandId: "studio.bg3d.model.swap-prop", label: "소품 교체", source: "menu", preserveBeforeCamera: true,
        });
        h.replaceCanonicalDocumentState({ customModels, document });
      });
      committed = true;
      h.setGenericModelSourceFormats(formats => formats.get(id) === sourceFormat ? formats : new Map(formats).set(id, sourceFormat));
      h.setSelectedIds(new Set([prop.id]));
      h.setRefTick(n => n + 1);
      h.setError(null);
    });
    return result.status === "committed";
  } finally {
    if (!committed && created && !h.attachmentByStorageModelIdRef.current.has(created.record.id)
      && !h.physicsRuntimeSourceRef.current.customModels.some(item => item.modelId === created?.record.id)
      && deleteStudioBg3dOwnedModelCacheEntry(cache, created.record.id, created)) created.dispose();
  }
}
