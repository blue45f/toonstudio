import {
  type LayeredDrawingStage,
} from "@toonstudio/contracts/layered-stage-pipeline";
import {
  compositeLayeredDocumentRgba,
  decodeLayeredPsdOrPsb,
  encodeLayeredPsdOrPsb,
} from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import {
  validateWorkbenchDimensions,
  validateWorkbenchLayers,
  type WorkbenchDocumentState,
  type WorkbenchLayer,
} from "./layered-stage-canvas-engine";
import { workbenchLayersToPsdNodes } from "./layered-stage-layer-tree";

export function exportWorkbenchToLayeredPsd(
  state: WorkbenchDocumentState,
  format: "psd" | "psb" = "psd",
): Uint8Array {
  validateWorkbenchDimensions(state.canvasWidth, state.canvasHeight);
  return encodeLayeredPsdOrPsb({
    format, canvasWidth: state.canvasWidth, canvasHeight: state.canvasHeight,
    layers: workbenchLayersToPsdNodes(state.layers),
  });
}

function inferStage(name: string): LayeredDrawingStage {
  if (/배경|background|(^|\W)bg(\W|$)|^04/iu.test(name)) return "background";
  if (/채색|color|밑색|^03/iu.test(name)) return "coloring";
  if (/선화|line|펜|^02/iu.test(name)) return "lineart";
  return "sketch";
}

export function importLayeredPsdIntoWorkbench(
  previous: WorkbenchDocumentState,
  bytes: Uint8Array,
  fileName: string,
): WorkbenchDocumentState {
  const decoded = decodeLayeredPsdOrPsb(bytes);
  validateWorkbenchDimensions(decoded.canvasWidth, decoded.canvasHeight);
  const layers: WorkbenchLayer[] = decoded.layers.map((node): WorkbenchLayer => {
    const common = {
      id: node.id, parentId: node.parentId, name: node.name,
      stage: inferStage(node.name), visible: node.visible,
      opacity: node.opacity, blendMode: node.blendMode,
    };
    if (node.kind === "folder") return { ...common, kind: "folder" };
    // 픽셀이 없는 PSD 레이어는 투명 1픽셀로 편집 가능하게 유지한다.
    const empty = node.width === 0 || node.height === 0;
    return {
      ...common, kind: "raster", x: node.left, y: node.top,
      width: empty ? 1 : node.width, height: empty ? 1 : node.height,
      rgba: empty ? new Uint8Array(4) : node.rgba,
      characterId: null, commercialRights: null,
    };
  });
  let active: WorkbenchLayer | undefined = layers.find((layer) => layer.kind === "raster") ?? layers[0];
  if (layers.length === 0) {
    active = {
      kind: "raster", id: "imported-composite", parentId: null,
      name: "가져온 합성 원고", stage: "lineart", visible: true, opacity: 1,
      blendMode: "normal", x: 0, y: 0, width: decoded.canvasWidth,
      height: decoded.canvasHeight, rgba: decoded.compositeRgba,
      characterId: null, commercialRights: null,
    };
    layers.push(active);
  }
  validateWorkbenchLayers(layers);
  if (!active) throw new Error("가져올 레이어나 폴더가 없어요.");
  return {
    ...previous, title: fileName.replace(/\.(psd|psb)$/iu, ""),
    canvasWidth: decoded.canvasWidth, canvasHeight: decoded.canvasHeight,
    layers, activeLayerId: active.id, activeStage: active.stage,
    lastSavedAtIso: null,
  };
}

export function renderWorkbenchCompositeRgba(
  state: Pick<WorkbenchDocumentState, "canvasWidth" | "canvasHeight" | "layers">,
  options?: { readonly beforeSketchOnly?: boolean },
): Uint8Array {
  const layers = options?.beforeSketchOnly
    ? state.layers.map((layer) => layer.kind === "raster" && layer.stage !== "sketch"
      ? { ...layer, visible: false } : layer)
    : state.layers;
  return compositeLayeredDocumentRgba(
    state.canvasWidth, state.canvasHeight, workbenchLayersToPsdNodes(layers),
  );
}

export { serializeWorkbench, deserializeWorkbench } from "./layered-stage-document-codec";
export { workbenchStorageKey, WorkbenchStorageConflictError } from "./layered-stage-storage-scope";

export async function saveWorkbenchToLocalDb(
  state: WorkbenchDocumentState,
  actorId: string | null,
  expectedRevision: string | null = state.storageRevision ?? null,
) {
  const { workbenchRepository } = await import("./layered-stage-document-repository");
  return workbenchRepository.save(state, actorId, expectedRevision);
}

export async function loadWorkbenchFromLocalDb(actorId: string | null, documentId = "local-layered-document") {
  const { workbenchRepository } = await import("./layered-stage-document-repository");
  return workbenchRepository.load(actorId, documentId);
}

export async function retryWorkbenchStorage(): Promise<void> {
  const { retryFailedStudioLocalDatabaseOpen } = await import("../studio-local-database-runtime");
  await retryFailedStudioLocalDatabaseOpen();
}
