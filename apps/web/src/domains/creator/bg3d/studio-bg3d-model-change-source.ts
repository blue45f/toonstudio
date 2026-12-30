import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { StudioBg3dStaleModalOperationError } from "./studio-bg3d-modal-operation-coordinator";
import { getStoredBg3dModelV12 } from "./studio-bg3d-model-library-loader";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES, type StudioBg3dCameraSettings, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

/** 장면을 저장하는 경로로 양쪽 이력을 미리 확인한다. 잘린 노드·누락된 표면이나 구도를 커밋하지 않는다. */
export function savedModelChangeDocument(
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
  const nodes = new Map(document.nodes.map(node => [node.id, node]));
  for (const model of customModels) {
    const node = nodes.get(model.id);
    if (node?.kind !== "model" || node.attachmentId !== attachmentByStorageModelId.get(model.modelId)?.id) return;
  }
  return document;
}

/** 공유 다운로드 자체는 다른 장면도 쓸 수 있다. 취소된 호출은 응답을 기다리지 않고 장면 편집 순서를 넘긴다. */
export async function readModelChangeRecord(id: string, signal: AbortSignal) {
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
