import { resolveJosa } from "@/shared/lib/resolve-josa";

import {
  balloonSafeZoneShortBadgeKo,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import {
  stageStudioComfyFaceSheet,
  stageStudioComfyLineartGuide,
} from "../ai/studio-comfy-lineart-guide-bridge";
import {
  clearStagedContiForLayeredStage,
  publishComfyRecipeRestoreRequest,
  roundtripStageLabelKo,
  type ComfyProvenanceRecipeSnapshot,
  type ContiRoundtripTargetStage,
  type StudioContiToLayeredStagePacket,
} from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  MAX_WORKBENCH_LAYER_PIXELS,
  type RegisteredCharacterSheetEntry,
  type WorkbenchDocumentState,
} from "./layered-stage-canvas-engine";
import {
  importDocumentComfyRecipeSidecarJson,
  mergeLayerComfyRecipeMapsWithoutLoss,
  saveLayerComfyRecipe,
  serializeDocumentComfyRecipeSidecarJson,
  serializeLayerComfyRecipeManifestJson,
  type LayerComfyRecipeMap,
} from "./layered-stage-comfy-recipe-store";
import { assertWorkbenchLayeredExportFits } from "./layered-stage-export-budget";
import { activeLayerControlNetGuideDataUrl, layerFromRoundtripDataUrl } from "./layered-stage-image-assets";
import { insertGeneratedStageLayers } from "./layered-stage-layer-tree";
import { captureLayeredStageStorageGuard } from "./layered-stage-storage-authority";

type TranslatePair = (ko: string, en: string) => string;

export function downloadLayeredStageBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function safeWorkbenchFilenameStem(title: string): string {
  return (title.trim().replace(/[^\w가-힣-]+/gu, "-") || "toonstudio-cut").slice(0, 120);
}

export function exportWorkbenchRecipeSidecarFile(input: {
  readonly doc: WorkbenchDocumentState;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly bt: TranslatePair;
}): string {
  const name = safeWorkbenchFilenameStem(input.doc.title);
  const json = serializeDocumentComfyRecipeSidecarJson({
    documentId: input.doc.documentId,
    documentTitle: input.doc.title,
    layers: input.doc.layers.map((layer) => ({
      id: layer.id,
      name: layer.name,
      ...(layer.kind === "raster" ? { stage: layer.stage } : {}),
    })),
    recipes: input.layerRecipes,
  });
  downloadLayeredStageBlob(
    new Blob([json], { type: "application/json;charset=utf-8" }),
    `${name}.recipe-manifest.json`,
  );
  return input.bt(
    "사이드카 레시피 매니페스트(.recipe-manifest.json)를 내보냈어요.",
    "Exported sidecar provenance recipe manifest.",
  );
}

export async function importWorkbenchRecipeSidecarFile(input: {
  readonly file: File;
  readonly actorId: string | null;
  readonly documentIdentity: string;
  readonly doc: WorkbenchDocumentState;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly isCurrentDocument: (identity: string) => boolean;
  readonly restoreRecipes: (recipes: LayerComfyRecipeMap) => void;
  readonly bt: TranslatePair;
}): Promise<string> {
  const guard = captureLayeredStageStorageGuard(() => {
    if (!input.isCurrentDocument(input.documentIdentity)) {
      throw new Error("현재 원고가 바뀌어 레시피 가져오기를 중단했어요.");
    }
  });
  const rawJson = await input.file.text();
  guard.assertCurrent();
  const imported = await importDocumentComfyRecipeSidecarJson({
    actorId: input.actorId,
    targetDocumentId: input.doc.documentId,
    targetLayers: input.doc.layers.map((layer) => ({
      id: layer.id,
      name: layer.name,
      ...(layer.kind === "raster" ? { stage: layer.stage } : {}),
    })),
    rawJson,
    assertCurrent: guard.assertCurrent,
    embeddedRecipes: input.layerRecipes,
  });
  guard.assertCurrent();
  input.restoreRecipes(imported.nextRecipes);
  return input.bt(
    `사이드카 레시피 ${imported.importedCount}건을 검증 후 복원했어요.`,
    `Restored ${imported.importedCount} sidecar recipe(s).`,
  );
}

export function handoffActiveLayerToControlNet(input: {
  readonly actorId: string | null;
  readonly doc: WorkbenchDocumentState;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly bt: TranslatePair;
}): string {
  const { dataUrl, layerLabelKo } = activeLayerControlNetGuideDataUrl(input.doc, {
    balloonSafeZoneLayout: input.balloonSafeZoneLayout,
  });
  const maskBadge = balloonSafeZoneShortBadgeKo(input.balloonSafeZoneLayout);
  const staged = stageStudioComfyLineartGuide({
    actorId: input.actorId,
    origin: "2d-layered-canvas",
    labelKo: `${input.doc.title.trim() || "웹툰 원고"} · ${layerLabelKo}`,
    suggestedFileName: "canvas_layer_guide.png",
    dataUrl,
    balloonSafeZoneLayout: input.balloonSafeZoneLayout,
  });
  return input.bt(
    `"${layerLabelKo}"(${staged.width}×${staged.height}${maskBadge ? ` · ${maskBadge}` : ""}) 레이어를 파일 저장 없이 시나리오 워크벤치 ControlNet Lineart 가이드로 넘겼어요.`,
    `Sent layer "${layerLabelKo}" (${staged.width}×${staged.height}) directly to the Scenario Workbench ControlNet Lineart guide.`,
  );
}

export async function applyIncomingContiPacketToWorkbench(input: {
  readonly actorId: string | null;
  readonly documentId: string;
  readonly documentIdentity: string;
  readonly doc: WorkbenchDocumentState;
  readonly packet: StudioContiToLayeredStagePacket;
  readonly targetStage: ContiRoundtripTargetStage;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly isCurrentDocument: (identity: string) => boolean;
  readonly editDocument: (update: (previous: WorkbenchDocumentState) => WorkbenchDocumentState) => void;
  readonly restoreRecipes: (recipes: LayerComfyRecipeMap) => void;
  readonly clearBanner: () => void;
  readonly bt: TranslatePair;
}): Promise<string> {
  const layer = await layerFromRoundtripDataUrl({
    dataUrl: input.packet.dataUrl,
    mime: input.packet.mime,
    layerName: `${roundtripStageLabelKo(input.targetStage)} · ${input.packet.labelKo}`,
    targetStage: input.targetStage,
    state: input.doc,
  });
  const usedPixels = input.doc.layers.reduce(
    (sum, item) => sum + (item.kind === "raster" ? item.width * item.height : 0),
    0,
  );
  if (usedPixels + layer.width * layer.height > MAX_WORKBENCH_LAYER_PIXELS) {
    throw new Error(input.bt("레이어 픽셀 한도를 넘었어요. 원고를 저장한 뒤 크기를 줄여 주세요.", "The layer pixel limit was exceeded."));
  }
  assertWorkbenchLayeredExportFits(input.doc, [
    { kind: "raster", name: layer.name, width: layer.width, height: layer.height },
  ]);
  const nextRecipes = input.packet.recipeSnapshot
    ? mergeLayerComfyRecipeMapsWithoutLoss(input.layerRecipes, { [layer.id]: input.packet.recipeSnapshot })
    : input.layerRecipes;
  input.editDocument((previous) => ({
    ...previous,
    activeStage: input.targetStage,
    activeLayerId: layer.id,
    layers: insertGeneratedStageLayers(previous.layers, [layer]),
    layerRecipes: nextRecipes,
  }));
  if (input.packet.recipeSnapshot) {
    const guard = captureLayeredStageStorageGuard(() => {
      if (!input.isCurrentDocument(input.documentIdentity)) {
        throw new Error("현재 원고가 바뀌어 레시피 저장을 중단했어요.");
      }
    });
    const recipes = await saveLayerComfyRecipe(
      input.actorId,
      input.doc.documentId,
      layer.id,
      input.packet.recipeSnapshot,
      guard,
      input.layerRecipes,
    );
    guard.assertCurrent();
    input.restoreRecipes(recipes);
  }
  clearStagedContiForLayeredStage(input.actorId, input.documentId);
  input.clearBanner();
  return input.bt(
    `역전송된 콘티를 ${roundtripStageLabelKo(input.targetStage)} 레이어로 삽입했어요. 펜선 수정과 실행 취소·PSD 저장이 모두 그대로 동작해요.`,
    `Inserted the roundtrip conti into ${input.targetStage}.`,
  );
}

export function restoreActiveLayerComfyRecipe(input: {
  readonly actorId: string | null;
  readonly layerName: string;
  readonly recipe: ComfyProvenanceRecipeSnapshot;
  readonly bt: TranslatePair;
}): string {
  publishComfyRecipeRestoreRequest(input.recipe, input.actorId);
  return input.bt(
    `"${input.layerName}" 레이어의 ComfyUI 레시피(${input.recipe.templateId} · 시드 #${input.recipe.seed})를 시나리오 런타임으로 복원 요청했어요.`,
    `Restored ComfyUI recipe (#${input.recipe.seed}) to Scenario Runtime.`,
  );
}

export function downloadActiveLayerComfyRecipeManifest(input: {
  readonly doc: WorkbenchDocumentState;
  readonly layerId: string;
  readonly layerName: string;
  readonly recipe: ComfyProvenanceRecipeSnapshot;
  readonly bt: TranslatePair;
}): string {
  const json = serializeLayerComfyRecipeManifestJson({
    documentId: input.doc.documentId,
    documentTitle: input.doc.title,
    layerId: input.layerId,
    layerName: input.layerName,
    recipe: input.recipe,
  });
  downloadLayeredStageBlob(
    new Blob([json], { type: "application/json;charset=utf-8" }),
    `comfy-recipe-${input.layerId.slice(0, 24)}.json`,
  );
  return input.bt(
    "선택 레이어의 ComfyUI 레시피 매니페스트(.json)를 저장했어요.",
    "Saved ComfyUI provenance manifest JSON.",
  );
}

function primaryCharacterAsset(character: RegisteredCharacterSheetEntry, bt: TranslatePair) {
  const asset = character.assets.find((item) => item.view === "front" && item.modality === "color")
    ?? character.assets.find((item) => item.view === "front")
    ?? character.assets[0];
  if (!asset) throw new Error(bt("전송할 캐릭터 시트 이미지가 없어요.", "No character sheet image is available."));
  return asset;
}

export function handoffCharacterFaceSheetToComfy(input: {
  readonly actorId: string | null;
  readonly character: RegisteredCharacterSheetEntry;
  readonly bt: TranslatePair;
}): string {
  const asset = primaryCharacterAsset(input.character, input.bt);
  const staged = stageStudioComfyFaceSheet({
    actorId: input.actorId,
    characterName: input.character.name,
    view: asset.view ?? "front",
    modality: asset.modality ?? "color",
    dataUrl: `data:${asset.contentType};base64,${asset.base64}`,
  });
  return input.bt(
    resolveJosa`"${staged.labelKo}"(${staged.width}×${staged.height})을(를) 시나리오 워크벤치 IPAdapter FaceID 기준으로 넘겼어요.`,
    `Sent "${staged.labelKo}" to IPAdapter FaceID.`,
  );
}

export function handoffLayerAndCharacterHybridToComfy(input: {
  readonly actorId: string | null;
  readonly doc: WorkbenchDocumentState;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly character: RegisteredCharacterSheetEntry;
  readonly bt: TranslatePair;
}): string {
  const asset = primaryCharacterAsset(input.character, input.bt);
  const { dataUrl, layerLabelKo } = activeLayerControlNetGuideDataUrl(input.doc, {
    balloonSafeZoneLayout: input.balloonSafeZoneLayout,
  });
  stageStudioComfyLineartGuide({
    actorId: input.actorId,
    origin: "2d-layered-canvas",
    labelKo: `${input.doc.title.trim() || "웹툰 원고"} · ${layerLabelKo}`,
    suggestedFileName: "canvas_layer_guide.png",
    dataUrl,
    balloonSafeZoneLayout: input.balloonSafeZoneLayout,
  });
  const face = stageStudioComfyFaceSheet({
    actorId: input.actorId,
    characterName: input.character.name,
    view: asset.view ?? "front",
    modality: asset.modality ?? "color",
    dataUrl: `data:${asset.contentType};base64,${asset.base64}`,
  });
  return input.bt(
    resolveJosa`"${layerLabelKo}" 선화 레이어와 "${face.labelKo}"을(를) 선화·얼굴 복합(Hybrid) 브리지로 동시 전송했어요.`,
    `Sent layer "${layerLabelKo}" and "${face.labelKo}" for Hybrid lock.`,
  );
}
