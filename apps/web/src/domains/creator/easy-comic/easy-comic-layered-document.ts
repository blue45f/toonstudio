import { createInitialWorkbenchState, type WorkbenchDocumentState, type WorkbenchRasterLayer } from "../generative/layered-stage-canvas-engine";
import type { EasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import { easyComicHandoffSchema, type EasyComicHandoff } from "./easy-comic-project-model";

export function hasEasyComicArtworkReceipt(document: WorkbenchDocumentState, packet: EasyComicHandoff): boolean {
  const origin = document.easyComicOrigin;
  return document.documentId === packet.documentId && origin?.handoffId === packet.id
    && origin.projectId === packet.origin.projectId && origin.panelId === packet.origin.panelId
    && origin.projectRevision === packet.origin.projectRevision;
}

export function assertEasyComicArtworkDestination(document: WorkbenchDocumentState, input: EasyComicHandoff, actorId: string | null): void {
  const packet = easyComicHandoffSchema.parse(input);
  if (packet.actorId !== actorId || packet.direction !== "to-artwork" || packet.documentId !== document.documentId
    || packet.origin.handoffId !== packet.id || !document.documentId.startsWith("easy-comic-cut-")) {
    throw new Error("현재 계정과 컷 전용 원고에 맞는 인계가 아니에요.");
  }
  if (hasEasyComicArtworkReceipt(document, packet)) return;
  if (packet.status === "applied") throw new Error("이미 저장된 인계예요. 원고가 교체되었으므로 같은 그림을 다시 넣지 않았어요.");
  const empty = document.title === "새 원고" && document.characters.length === 0 && !document.easyComicOrigin
    && document.layers.every((layer) => layer.kind === "raster" && layer.rgba.every((value) => value === 0));
  if (!empty) throw new Error("이 컷 전용 원고에는 다른 편집이 있어요. 기존 작업을 보관한 뒤 새 인계를 만들어 주세요.");
}

export function createEasyComicLayeredDocument(previous: WorkbenchDocumentState, packet: EasyComicHandoff,
  asset: EasyComicArtworkAsset, decoded: WorkbenchRasterLayer, actorId: string | null): WorkbenchDocumentState {
  assertEasyComicArtworkDestination(previous, packet, actorId);
  if (hasEasyComicArtworkReceipt(previous, packet)) return previous;
  if (packet.assetId !== asset.id || decoded.width !== asset.width || decoded.height !== asset.height) throw new Error("컷 그림의 실제 크기가 인계 내용과 달라요.");
  const base = createInitialWorkbenchState(asset.width, asset.height);
  const source = { ...decoded, id: `comic-source-${packet.id}`, sourceAssetId: `easy-comic-${packet.id}`, name: "쉬운 웹툰 원본 장면", stage: "coloring" as const, blendMode: "normal" as const };
  return { ...base, documentId: previous.documentId, title: "쉬운 웹툰 컷 작화", easyComicOrigin: packet.origin,
    layers: [...base.layers, source], activeStage: "lineart", activeLayerId: "layer-lineart" };
}
