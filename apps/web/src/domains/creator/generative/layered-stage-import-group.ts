import {
  validateWorkbenchDimensions,
  validateWorkbenchLayers,
  type WorkbenchDocumentState,
  type WorkbenchLayer,
} from "./layered-stage-canvas-engine";
import { assertWorkbenchLayeredExportFits } from "./layered-stage-export-budget";
import { importLayeredPsdIntoWorkbench } from "./layered-stage-storage-and-psd";
import { MAX_RETAINED_DOCUMENT_BYTES, retainedDocumentBytes } from "./layered-stage-document-memory";
import type { LayeredPsdDecodeAllocation } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

/** 파일 사본·Undo 이력·디코드·저장 스냅샷과 검증 읽기를 함께 사전 계산한다. */
export function assertLayeredPsdImportBudget(
  previous: WorkbenchDocumentState,
  fileBytes: number,
  retainedBytes = retainedDocumentBytes([previous]),
  allocation?: LayeredPsdDecodeAllocation,
): void {
  const rasters = previous.layers.filter((layer) => layer.kind === "raster");
  const existingBytes = rasters.reduce((sum, layer) => sum + layer.rgba.byteLength, 0);
  const incomingBytes = allocation ? allocation.rasterBytes || allocation.compositeBytes : 0;
  const largest = Math.max(allocation?.largestRasterBytes ?? 0,
    allocation && allocation.rasterBytes === 0 ? allocation.compositeBytes : 0,
    ...rasters.map((layer) => layer.rgba.byteLength));
  // 원본 Blob+읽기 사본, 저장 사본 두 개, OPFS 검증 버퍼와 합성 임시 버퍼를 보수적으로 포함한다.
  const estimated = retainedBytes + fileBytes * 2 + incomingBytes
    + (allocation?.compositeBytes ?? 0) * 2 + (existingBytes + incomingBytes) * 2
    + largest * 3 + 8 * 1024 * 1024;
  if (![fileBytes, retainedBytes, estimated].every((value) => Number.isSafeInteger(value) && value >= 0)
    || estimated > MAX_RETAINED_DOCUMENT_BYTES) {
    throw new Error("기존 원고와 레이어를 함께 보관할 메모리가 부족해요. 기존 원고를 PSD로 보관한 뒤 더 작은 레이어 묶음을 가져와 주세요.");
  }
}

/** 기존 원고·참조·픽셀을 남기고 가져온 계층을 별도 그룹으로 추가한다. */
export function addLayeredPsdGroup(
  previous: WorkbenchDocumentState,
  bytes: Uint8Array,
  fileName: string,
  retainedBytes = retainedDocumentBytes([previous]),
): WorkbenchDocumentState {
  assertLayeredPsdImportBudget(previous, bytes.byteLength, retainedBytes);
  const imported = importLayeredPsdIntoWorkbench(previous, bytes, fileName, {
    beforePixelAllocation: (allocation) => assertLayeredPsdImportBudget(previous, bytes.byteLength, retainedBytes, allocation),
  });
  const canvasWidth = Math.max(previous.canvasWidth, imported.canvasWidth);
  const canvasHeight = Math.max(previous.canvasHeight, imported.canvasHeight);
  validateWorkbenchDimensions(canvasWidth, canvasHeight);
  const folderId = crypto.randomUUID();
  const ids = new Map(imported.layers.map((layer) => [layer.id, crypto.randomUUID()]));
  const transferred = imported.layers.map((layer): WorkbenchLayer => {
    const id = ids.get(layer.id);
    const parentId = layer.parentId === null ? folderId : ids.get(layer.parentId);
    if (!id || !parentId) throw new Error("가져온 레이어의 계층을 확인하지 못했어요.");
    return { ...layer, id, parentId };
  });
  const active = transferred.find((layer) => layer.kind === "raster") ?? transferred[0];
  if (!active) throw new Error("가져올 레이어가 없어요.");
  const layers: WorkbenchLayer[] = [{
    id: folderId, parentId: null, kind: "folder", name: imported.title || "가져온 레이어",
    stage: active.stage, visible: true, opacity: 1, blendMode: "normal",
  }, ...transferred, ...previous.layers];
  validateWorkbenchLayers(layers);
  const next = { ...previous, canvasWidth, canvasHeight, layers,
    activeStage: active.stage, activeLayerId: active.id, lastSavedAtIso: null };
  assertWorkbenchLayeredExportFits(next);
  return next;
}
