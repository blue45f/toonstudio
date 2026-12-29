import {
  layeredStageImageReferenceSchema,
  type LayeredDrawingStage,
  type LayeredStageCommercialRights,
  type LayeredStageGeneratedAsset,
  type RegionGenerationRequest,
} from "@toonstudio/contracts/layered-stage-pipeline";

import { inspectStrictJpegDimensions, inspectStrictStaticWebpDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

import {
  applyBalloonSafeZoneMaskToCanvas,
  applyBalloonSafeZoneMaskToRgba,
  encodeRgbaToLineartPngDataUrl,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import {
  clampRegion,
  STAGE_METADATA,
  validateWorkbenchDimensions,
  type RegionRectBounds,
  type WorkbenchDocumentState,
  type WorkbenchRasterLayer,
} from "./layered-stage-canvas-engine";
import { renderWorkbenchCompositeRgba } from "./layered-stage-storage-and-psd";

type ImageReference = NonNullable<RegionGenerationRequest["references"]>[number];

function canvas(width: number, height: number): {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
} {
  validateWorkbenchDimensions(width, height);
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const context = element.getContext("2d");
  if (!context) throw new Error("이미지 편집용 캔버스를 열지 못했어요.");
  return { canvas: element, context };
}

export function inspectLayeredImageBytes(bytes: Uint8Array, contentType: string): { readonly width: number; readonly height: number } {
  let size: { readonly width: number; readonly height: number };
  if (contentType === "image/png") {
    if (bytes.byteLength < 24) throw new Error("PNG 이미지가 잘렸어요.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    size = { width: view.getUint32(16, false), height: view.getUint32(20, false) };
    validateWorkbenchDimensions(size.width, size.height);
    inspectStudioPngStructure(bytes, size.width, size.height);
  } else if (contentType === "image/jpeg") size = inspectStrictJpegDimensions(bytes);
  else if (contentType === "image/webp") size = inspectStrictStaticWebpDimensions(bytes);
  else throw new Error("PNG·JPEG·WebP 이미지만 지원해요.");
  validateWorkbenchDimensions(size.width, size.height);
  return size;
}

export function generatedAssetBlob(asset: Pick<LayeredStageGeneratedAsset, "base64" | "contentType">): Blob {
  if (asset.base64.length > 8 * 1024 * 1024) throw new Error("생성 이미지 데이터가 너무 커요.");
  let decoded: string;
  try { decoded = atob(asset.base64); }
  catch { throw new Error("생성 이미지의 데이터가 손상되었어요."); }
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  inspectLayeredImageBytes(bytes, asset.contentType);
  return new Blob([bytes], { type: asset.contentType });
}

async function bitmapFromAsset(asset: LayeredStageGeneratedAsset): Promise<ImageBitmap> {
  validateWorkbenchDimensions(asset.width, asset.height);
  const bitmap = await createImageBitmap(generatedAssetBlob(asset));
  if (bitmap.width !== asset.width || bitmap.height !== asset.height) {
    bitmap.close();
    throw new Error("생성 이미지의 실제 크기가 서버 응답과 달라 적용하지 않았어요.");
  }
  return bitmap;
}

/** 표시 가능한 이미지가 확인된 뒤에만 캐릭터 시트의 전달 장수에 반영한다. */
export async function assertGeneratedAssetDecodes(asset: LayeredStageGeneratedAsset, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException("이미지 적용이 중단되었어요.", "AbortError");
  const bitmap = await bitmapFromAsset(asset);
  try {
    if (signal?.aborted) throw new DOMException("이미지 적용이 중단되었어요.", "AbortError");
  } finally { bitmap.close(); }
}

function referenceFromCanvas(source: HTMLCanvasElement): ImageReference {
  let url = source.toDataURL("image/png");
  let contentType: ImageReference["contentType"] = "image/png";
  // 이미지가 복잡해 PNG 제한을 넘으면 실제 JPEG로 인코딩한 뒤 타입도 함께 바꾼다.
  if (url.length > 1_000_000) {
    url = source.toDataURL("image/jpeg", 0.85);
    contentType = "image/jpeg";
  }
  const prefix = "data:" + contentType + ";base64,";
  if (!url.startsWith(prefix)) throw new Error("참고 이미지를 지원 형식으로 변환하지 못했어요.");
  return layeredStageImageReferenceSchema.parse({ contentType, base64: url.slice(prefix.length) });
}

export function regionReference(
  state: WorkbenchDocumentState,
  selection: RegionRectBounds,
): ImageReference {
  const region = clampRegion(selection, state.canvasWidth, state.canvasHeight);
  const source = canvas(state.canvasWidth, state.canvasHeight);
  source.context.putImageData(new ImageData(new Uint8ClampedArray(renderWorkbenchCompositeRgba(state)),
    state.canvasWidth, state.canvasHeight), 0, 0);
  const scale = Math.min(1, 512 / region.width, 512 / region.height);
  const target = canvas(Math.max(1, Math.round(region.width * scale)), Math.max(1, Math.round(region.height * scale)));
  target.context.fillStyle = "#ffffff";
  target.context.fillRect(0, 0, target.canvas.width, target.canvas.height);
  target.context.drawImage(source.canvas, region.x, region.y, region.width, region.height,
    0, 0, target.canvas.width, target.canvas.height);
  return referenceFromCanvas(target.canvas);
}

export async function assetReference(asset: LayeredStageGeneratedAsset): Promise<ImageReference> {
  const bitmap = await bitmapFromAsset(asset);
  try {
    const scale = Math.min(1, 512 / bitmap.width, 512 / bitmap.height);
    const target = canvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    target.context.fillStyle = "#ffffff";
    target.context.fillRect(0, 0, target.canvas.width, target.canvas.height);
    target.context.drawImage(bitmap, 0, 0, target.canvas.width, target.canvas.height);
    return referenceFromCanvas(target.canvas);
  } finally { bitmap.close(); }
}

export async function readLocalImageReference(file: File): Promise<ImageReference> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 16 * 1024 * 1024) {
    throw new Error("16MiB 이하의 PNG·JPEG·WebP 이미지를 선택해 주세요.");
  }
  inspectLayeredImageBytes(new Uint8Array(await file.arrayBuffer()), file.type);
  const bitmap = await createImageBitmap(file);
  try {
    validateWorkbenchDimensions(bitmap.width, bitmap.height);
    const scale = Math.min(1, 512 / bitmap.width, 512 / bitmap.height);
    const target = canvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    target.context.fillStyle = "#ffffff";
    target.context.fillRect(0, 0, target.canvas.width, target.canvas.height);
    target.context.drawImage(bitmap, 0, 0, target.canvas.width, target.canvas.height);
    return referenceFromCanvas(target.canvas);
  } finally { bitmap.close(); }
}

export function generatedAssetLayerStage(stage: LayeredStageGeneratedAsset["stage"]): LayeredDrawingStage {
  return stage === "crowd" ? "background" : stage;
}

export function generatedAssetLayerName(asset: Pick<LayeredStageGeneratedAsset, "id" | "stage">): string {
  const label = asset.stage === "crowd" ? "군중" : STAGE_METADATA[asset.stage].labelKo;
  return `${label} · ${asset.id.slice(-8)}`;
}

export async function layerFromGeneratedAsset(input: {
  readonly asset: LayeredStageGeneratedAsset;
  readonly region: RegionRectBounds;
  readonly rights: LayeredStageCommercialRights;
  readonly characterId: string | null;
}): Promise<WorkbenchRasterLayer> {
  const { asset, region } = input;
  const bitmap = await bitmapFromAsset(asset);
  try {
    const target = canvas(region.width, region.height);
    const scale = Math.min(region.width / bitmap.width, region.height / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    target.context.drawImage(bitmap, Math.floor((region.width - width) / 2),
      Math.floor((region.height - height) / 2), width, height);
    const stage = generatedAssetLayerStage(asset.stage);
    return {
      kind: "raster", id: asset.id, parentId: null,
      name: generatedAssetLayerName(asset),
      stage, visible: true, opacity: 1,
      blendMode: STAGE_METADATA[stage].defaultBlend,
      x: region.x, y: region.y, width: region.width, height: region.height,
      rgba: new Uint8Array(target.context.getImageData(0, 0, region.width, region.height).data),
      sourceAssetId: asset.id, characterId: input.characterId, commercialRights: input.rights,
    };
  } finally { bitmap.close(); }
}

export async function exportWorkbenchPng(state: WorkbenchDocumentState): Promise<Blob> {
  const target = canvas(state.canvasWidth, state.canvasHeight);
  target.context.putImageData(new ImageData(new Uint8ClampedArray(renderWorkbenchCompositeRgba(state)),
    state.canvasWidth, state.canvasHeight), 0, 0);
  return new Promise((resolve, reject) => {
    target.canvas.toBlob((blob) => {
      if (!blob || blob.type !== "image/png") reject(new Error("PNG 파일을 만들지 못했어요."));
      else resolve(blob);
    }, "image/png");
  });
}

export async function layerFromLocalImage(file: File, state: WorkbenchDocumentState): Promise<WorkbenchRasterLayer> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 16 * 1024 * 1024) {
    throw new Error("16MiB 이하의 PNG·JPEG·WebP 원고를 선택해 주세요.");
  }
  inspectLayeredImageBytes(new Uint8Array(await file.arrayBuffer()), file.type);
  const bitmap = await createImageBitmap(file);
  try {
    validateWorkbenchDimensions(bitmap.width, bitmap.height);
    const scale = Math.min(1, state.canvasWidth / bitmap.width, state.canvasHeight / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const target = canvas(width, height);
    target.context.drawImage(bitmap, 0, 0, width, height);
    return {
      kind: "raster", id: "import-" + crypto.randomUUID(), parentId: null,
      name: file.name.slice(0, 150), stage: state.activeStage, visible: true,
      opacity: 1, blendMode: STAGE_METADATA[state.activeStage].defaultBlend,
      x: Math.floor((state.canvasWidth - width) / 2), y: Math.floor((state.canvasHeight - height) / 2),
      width, height, rgba: new Uint8Array(target.context.getImageData(0, 0, width, height).data),
      characterId: null, commercialRights: null,
    };
  } finally { bitmap.close(); }
}

export function activeLayerControlNetGuideDataUrl(
  state: WorkbenchDocumentState,
  options: {
    readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
  } = {},
): {
  readonly dataUrl: string;
  readonly layerLabelKo: string;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
} {
  const layout: BalloonSafeZoneMaskLayout = options.balloonSafeZoneLayout ?? "none";
  const active = state.layers.find((layer) => layer.id === state.activeLayerId);
  const full = canvas(state.canvasWidth, state.canvasHeight);
  full.context.fillStyle = "rgb(255, 255, 255)";
  full.context.fillRect(0, 0, state.canvasWidth, state.canvasHeight);

  if (active?.kind === "raster") {
    const layerSurface = canvas(active.width, active.height);
    layerSurface.context.putImageData(
      new ImageData(new Uint8ClampedArray(active.rgba), active.width, active.height),
      0,
      0,
    );
    full.context.save();
    full.context.globalAlpha = Math.max(0.1, Math.min(1, active.opacity));
    full.context.drawImage(layerSurface.canvas, active.x, active.y);
    full.context.restore();
  } else {
    full.context.putImageData(
      new ImageData(
        new Uint8ClampedArray(renderWorkbenchCompositeRgba(state)),
        state.canvasWidth,
        state.canvasHeight,
      ),
      0,
      0,
    );
  }

  const scale = Math.min(1, 1024 / Math.max(state.canvasWidth, state.canvasHeight));
  const outWidth = Math.max(1, Math.round(state.canvasWidth * scale));
  const outHeight = Math.max(1, Math.round(state.canvasHeight * scale));
  const out = canvas(outWidth, outHeight);
  out.context.fillStyle = "rgb(255, 255, 255)";
  out.context.fillRect(0, 0, outWidth, outHeight);
  out.context.drawImage(full.canvas, 0, 0, outWidth, outHeight);
  applyBalloonSafeZoneMaskToCanvas(out.context, outWidth, outHeight, layout);

  try {
    const ref = referenceFromCanvas(out.canvas);
    return {
      dataUrl: `data:${ref.contentType};base64,${ref.base64}`,
      layerLabelKo: active?.name ?? "합성 캔버스",
      balloonSafeZoneLayout: layout,
    };
  } catch {
    const fallbackRgba = new Uint8Array(
      active?.kind === "raster" && active.width === state.canvasWidth && active.height === state.canvasHeight
        ? active.rgba
        : renderWorkbenchCompositeRgba(state),
    );
    applyBalloonSafeZoneMaskToRgba(fallbackRgba, state.canvasWidth, state.canvasHeight, layout);
    return {
      dataUrl: encodeRgbaToLineartPngDataUrl(state.canvasWidth, state.canvasHeight, fallbackRgba),
      layerLabelKo: active?.name ?? "합성 캔버스",
      balloonSafeZoneLayout: layout,
    };
  }
}

export async function layerFromRoundtripDataUrl(input: {
  readonly dataUrl: string;
  readonly mime: "image/png" | "image/jpeg" | "image/webp";
  readonly layerName: string;
  readonly targetStage: "lineart" | "coloring";
  readonly state: WorkbenchDocumentState;
}): Promise<WorkbenchRasterLayer> {
  const prefix = `data:${input.mime};base64,`;
  if (!input.dataUrl.startsWith(prefix)) {
    throw new Error("역전송 콘티 이미지 형식과 데이터 URL 헤더가 일치하지 않아요.");
  }
  let binary: string;
  try {
    binary = atob(input.dataUrl.slice(prefix.length));
  } catch {
    throw new Error("역전송 콘티 이미지 Base64 데이터를 복원하지 못했어요.");
  }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const ext = input.mime === "image/png" ? "png" : input.mime === "image/jpeg" ? "jpg" : "webp";
  const file = new File([bytes], `${input.layerName.slice(0, 100)}.${ext}`, {
    type: input.mime,
  });
  const base = await layerFromLocalImage(file, {
    ...input.state,
    activeStage: input.targetStage,
  });
  return {
    ...base,
    id: `roundtrip-${crypto.randomUUID()}`,
    name: input.layerName.slice(0, 150),
    stage: input.targetStage,
    blendMode: STAGE_METADATA[input.targetStage].defaultBlend,
  };
}
