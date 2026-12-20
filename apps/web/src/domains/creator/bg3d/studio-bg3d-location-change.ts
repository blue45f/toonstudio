import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { applyOrDeferStudioBg3dHistoryCamera } from "./studio-bg3d-camera-history-transition";
import { isFiniteStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { resolveDeviceQuality } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dLocationHost as Host } from "./studio-bg3d-location-offer";
import { getStudioBg3dEnvironmentAsset, type StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { planStudioBg3dImportBindings } from "./studio-bg3d-import-source-binding";
import { fitStudioStageBackdrop, studioLocationSky } from "./studio-stage-setting-backdrop";
import {
  fitLocationToLinkedActor, frameInitialLocationActor, placeChangedStudioLocation, placeInitialStudioLocation, planChangedStudioLocation,
} from "./studio-bg3d-location-layout";
import { captureLocationActor } from "./studio-bg3d-location-linked-actor";
import {
  combineStudioBg3dAbortSignals, studioBg3dModalOperationCoordinator,
  StudioBg3dStaleModalOperationError, type StudioBg3dModalSession,
} from "./studio-bg3d-modal-operation-coordinator";
import { getStoredBg3dModelV12 } from "./studio-bg3d-model-library-loader";
import { deleteStudioBg3dOwnedModelCacheEntry, readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { assertStudioBg3dModelAttachmentAdmission, calculateStudioBg3dPlacedModelBytes } from "./studio-bg3d-model-placement-admission";
import { admitAndCacheStudioBg3dModel, attachmentMatchesRecord, type StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS, STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  type StudioBg3dCameraSettings, type StudioBg3dModelAttachment,
} from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { commitWithStageModelBindings, firstStudioLocationLight, readIncomingActorAspect } from "./studio-bg3d-stage-import";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

interface Change {
  readonly live: StudioBg3dCanonicalDocumentSnapshot;
  readonly room: BgCustomModelInstance | undefined;
  readonly destination: StudioBg3dEnvironmentAsset;
  readonly view: StudioBg3dCameraSettings;
  readonly linked?: Host["sharedCharacters"][number];
  readonly cameraLocked: boolean;
  readonly realign?: boolean;
  readonly session: StudioBg3dModalSession;
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
}

/** 장면을 저장하는 경로로 양쪽 이력을 미리 확인한다. 잘린 노드·누락된 표면이나 구도를 커밋하지 않는다. */
function savedDocument(
  live: StudioBg3dCanonicalDocumentSnapshot, customModels: readonly BgCustomModelInstance[],
  attachmentByStorageModelId: ReadonlyMap<string, StudioBg3dModelAttachment>, camera: StudioBg3dCameraSettings,
) {
  const baseDocument = { ...live.document, camera };
  const candidate = tryAdaptStudioBg3dRuntimeToDocument({
    primitives: live.primitives, customModels, baseDocument, attachmentByStorageModelId,
  });
  if (!candidate.ok || candidate.value.diagnostics.length
    || candidate.value.counts.emittedPrimitives !== live.primitives.length
    || candidate.value.counts.emittedCustomModels !== customModels.length
    || new TextEncoder().encode(candidate.value.serialized).byteLength > STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES) return;
  const { document } = candidate.value;
  if (!sameStudioBg3dNavigationView(camera, document.camera)
    || !jsonStructuresEqual(document.materialEditing, baseDocument.materialEditing)
    || !jsonStructuresEqual(document.shots, baseDocument.shots) || !jsonStructuresEqual(document.output, baseDocument.output)) return;
  for (const model of customModels) {
    const node = document.nodes.find(item => item.id === model.id);
    if (node?.kind !== "model" || node.attachmentId !== attachmentByStorageModelId.get(model.modelId)?.id) return;
  }
  return document;
}

/** 공유 다운로드 자체는 다른 장면도 쓸 수 있다. 취소된 호출은 응답을 기다리지 않고 장면 편집 순서를 넘긴다. */
async function readLocationRecord(id: string, signal: AbortSignal) {
  if (signal.aborted) throw new StudioBg3dStaleModalOperationError();
  let revoke: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    revoke = () => reject(new StudioBg3dStaleModalOperationError());
    signal.addEventListener("abort", revoke, { once: true });
  });
  try {
    return await Promise.race([getStoredBg3dModelV12(id, { signal }), cancelled]);
  } finally {
    if (revoke) signal.removeEventListener("abort", revoke);
  }
}

/** 준비 중에는 원래 장면을 계속 그린다. 새 첨부·인물 이동·카메라를 한 번의 실행 취소로 묶는다. */
export async function changeStudioBg3dLocation(h: Host, change: Change): Promise<boolean> {
  const { live, room, destination, view, session, isCurrent, cameraLocked } = change;
  const actors = live.customModels.filter(model => model.id !== room?.id);
  const actor = change.linked && captureLocationActor(h, change.linked);
  if (change.linked && (!actor || actors.length || !cameraLocked)) return false;
  if (!room && (!actor || live.primitives.length || live.document.nodes.length || live.document.attachments.length)) return false;
  const cache = h.modelRootCacheRef.current;
  const cached = (id: string) => readStudioBg3dModelCacheEntry(cache, id, h.materialBackend);
  const checkedSource = (model: BgCustomModelInstance) => {
    const entry = cached(model.modelId);
    const attachment = h.attachmentByStorageModelIdRef.current.get(model.modelId);
    return entry && attachment && attachmentMatchesRecord(attachment, entry.record) ? entry : undefined;
  };
  const source = room && checkedSource(room);
  const previous = room && getStudioBg3dEnvironmentAsset(room.modelId);
  if (!isCurrent() || room && (!source || !previous || source.record.contentHash !== previous.sha256)) return false;
  const validated = savedDocument(live, live.customModels, h.attachmentByStorageModelIdRef.current, view);
  if (!validated) return false;
  const initialAspect = !room && actor && readIncomingActorAspect(h, live, view);
  const currentSource = () => h.modelRootCacheRef.current === cache && (!room || checkedSource(room) === source);

  // 직전 배치가 아직 문서 노드로 직렬화되지 않았다면 그 상태도 그대로 이력에 남겨 빈 편집 한 건이 생기지 않게 한다.
  const before = { ...live, document: { ...live.document, camera: view } };
  if (change.realign) {
    if (!room || !actor || !source || room.modelId !== destination.id) return false;
    // 현재 모델을 그대로 쓴다. 원본을 다시 받거나 다른 첨부·이름·조명을 덮어쓰지 않는다.
    const same = () => isCurrent() && currentSource() && actor.current();
    const result = await studioBg3dModalOperationCoordinator.runSceneMutation(session, async lease => {
      if (!lease.isCurrent() || !same()) throw new StudioBg3dStaleModalOperationError();
      const contact = actor.measure();
      const layout = contact && fitLocationToLinkedActor(room, destination, source.root, view, contact);
      const position = layout?.customModels[0]?.position;
      if (!layout || !position || position.every((v, i) => Math.abs(v - room.position[i]) < 1e-5)) return null;
      const document = savedDocument(live, layout.customModels, h.attachmentByStorageModelIdRef.current, view);
      return document ? { document, customModels: layout.customModels } : null;
    }, next => {
      if (!next || !same()) throw new StudioBg3dStaleModalOperationError();
      h.commitImmediateHistoryTransition(live.primitives, next.customModels, next.document, before, {
        commandId: "studio.bg3d.model.align-location", label: "인물 발밑에 장소 맞추기", source: "menu", preserveBeforeCamera: true,
      });
      h.replaceCanonicalDocumentState(next);
      h.setRefTick(n => n + 1);
      h.setError(null);
    });
    return result.status === "committed";
  }
  let created: StudioBg3dModelRootCacheEntry | undefined;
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
        const record = await readLocationRecord(destination.id, combined.signal);
        assertCurrent();
        if (!record || record.id !== destination.id || record.contentHash !== destination.sha256 || record.byteSize !== destination.byteSize
          || record.rights.status !== (destination.provenance.license === "CC0-1.0" ? "public-domain" : "licensed")
          || record.rights.commercialUse !== destination.provenance.commercialUse
          || record.rights.attributionRequired !== destination.provenance.attributionRequired) throw new Error("location-source");
        const binding = await planStudioBg3dImportBindings({ ctx: h, records: [record], formats: ["glb"], placements: [undefined], assertCurrent });
        const attachment = binding.bindings[0]?.attachment;
        if (!attachment || attachment.source !== "bundled" || !attachmentMatchesRecord(attachment, record)) throw new Error("location-rights");
        const { nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent } = binding;
        const checkBudget = () => assertStudioBg3dModelAttachmentAdmission({
          models: actors, attachments: nextAttachmentByStorageId, candidateAttachments: [attachment],
          maximumAttachments: STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
          maximumCumulativeBytes: live.document.budgets.complexity.maxModelBytes,
        });
        checkBudget();
        const next = await admitAndCacheStudioBg3dModel({
          record, document: live.document, quality: resolveDeviceQuality(live.document, h.viewportHostRef.current, "edit", h.recoveryQuality?.active === true),
          cumulativeUsedBytes: calculateStudioBg3dPlacedModelBytes(actors, nextAttachmentByStorageId, record.id),
          renderer: h.modelRenderer, materialBackend: h.materialBackend, cache, pending: h.modelLoadPendingRef.current,
          signal: combined.signal, isActive: active, onCacheEntryCreated: (_, entry) => { created = entry; },
        });
        assertCurrent();
        assertBindingsCurrent();
        if (next !== cached(destination.id) || !attachmentMatchesRecord(attachment, next.record)) throw new Error("location-cache");
        const contact = actor?.measure();
        const plan = (camera: StudioBg3dCameraSettings) => {
          const placed = room
            ? source && previous && placeChangedStudioLocation(room, source, next, destination,
              [previous.name, previous.fileName, source.record.name], actors)
            : contact && placeInitialStudioLocation(destination, next, camera, contact);
          return placed && (actor
            ? contact && fitLocationToLinkedActor(placed, destination, next.root, camera, contact)
            : planChangedStudioLocation(h, live.customModels, placed, destination, next.root,
              model => checkedSource(model)?.root, camera, cameraLocked));
        };
        const portrait = initialAspect && contact && change.linked && frameInitialLocationActor(
          contact, change.linked.stageTransform.rotationY, view, initialAspect, live.document.output.exportAspectRatio,
        );
        const layout = (portrait && plan(portrait)) || plan(view);
        if (!layout || layout.customModels.length !== actors.length + 1
          || !isFiniteStudioBg3dNavigationView(layout.camera)) throw new Error("location-layout");
        const surroundings = previous
          ? { background: fitStudioStageBackdrop(live.document, studioLocationSky(previous), studioLocationSky(destination)) }
          : firstStudioLocationLight(h, live, attachment.hash);
        const snapshot = { ...live, document: { ...live.document, ...surroundings } };
        const document = savedDocument(snapshot, layout.customModels, nextAttachmentByStorageId, layout.camera);
        if (!document) throw new Error("location-document");
        return { next, nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent, checkBudget, document, layout };
      } finally {
        combined.dispose();
      }
    }, ({ next, nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent, checkBudget, document, layout }) => {
      if (!isCurrent() || actor && !actor.current() || !currentSource() || cached(destination.id) !== next
        || !room && !h.canAdmitSceneNodes?.(1)
        || initialAspect && readIncomingActorAspect(h, live, view) !== initialAspect) {
        throw new StudioBg3dStaleModalOperationError();
      }
      assertBindingsCurrent();
      checkBudget();
      commitWithStageModelBindings(h, nextAttachmentByStorageId, nextStorageIdByAttachment, () => {
        h.commitImmediateHistoryTransition(live.primitives, layout.customModels, document, before, {
          commandId: room ? "studio.bg3d.model.change-location" : "studio.bg3d.model.place-location",
          label: room ? "선택한 장소 바꾸기" : "원고 인물에 장소 맞추기", source: "menu", preserveBeforeCamera: true,
        });
        h.replaceCanonicalDocumentState({ customModels: layout.customModels, document });
      });
      committed = true;
      if (!cameraLocked || !room && layout.camera !== view) {
        applyOrDeferStudioBg3dHistoryCamera(h.viewportApiRef.current, h.pendingInitialCameraRef, document.camera);
      }
      h.setGenericModelSourceFormats(formats => formats.get(destination.id) === "glb" ? formats : new Map(formats).set(destination.id, "glb"));
      if (!actor && room) h.setSelectedIds(new Set([room.id]));
      h.setRefTick(n => n + 1);
      h.setError(null);
    });
    return result.status === "committed";
  } finally {
    if (!committed && created && !h.attachmentByStorageModelIdRef.current.has(destination.id)
      && !h.physicsRuntimeSourceRef.current.customModels.some(item => item.modelId === destination.id)
      && deleteStudioBg3dOwnedModelCacheEntry(cache, destination.id, created)) created.dispose();
  }
}
