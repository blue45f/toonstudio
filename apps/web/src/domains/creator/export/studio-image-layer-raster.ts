import { parseStudioWorkAssetSourceUri } from "@/shared/lib/studio-work-asset-contract";
import { loadPixelEditImage, assertStudioCanvasDecodedImageSize, studioCanvasDecodedPixelLimit } from "../canvas/studio-canvas-image-io";
import { captureStudioSkiaDocumentForExport } from "../render/studio-skia-document-export";
import { isEffectivelyHidden } from "../studio-layers";
import type { PageState } from "../studio-page-state";
import { canvasToBlob } from "./studio-export";
import {
  StudioImageLayerExportError, throwIfStudioImageExportAborted,
  type StudioExportImageLayer,
} from "./studio-image-layer-export-contract";

export interface StudioImageLayerSourceLease {
  readonly src: string;
  release(): void;
}

/** 숨김 여부와 무관하게 정본 자산을 읽는다. 임시 URL은 문서에 쓰지 않는다. */
export async function acquireStudioImageLayerSource(
  layer: StudioExportImageLayer,
  sourceWorkId?: string | null,
  signal?: AbortSignal,
): Promise<StudioImageLayerSourceLease> {
  throwIfStudioImageExportAborted(signal);
  const reference = parseStudioWorkAssetSourceUri(layer.src);
  if (!reference) {
    if (!/^(?:data:image\/|blob:|https?:\/\/|\/)/iu.test(layer.src)) {
      throw new StudioImageLayerExportError("이 이미지의 원본 주소는 현재 PNG 출력에서 읽을 수 없어요.");
    }
    if (/^data:image\/(?!png[;,]|jpe?g[;,])/iu.test(layer.src)) {
      // 바이트는 그대로 두고 브라우저 자산 URL로 바꾼다. WebP도 기존 이미지 디코더가 읽는다.
      const blob = await (await fetch(layer.src, { signal })).blob();
      throwIfStudioImageExportAborted(signal);
      const src = URL.createObjectURL(blob);
      return { src, release: () => URL.revokeObjectURL(src) };
    }
    return { src: layer.src, release: () => undefined };
  }
  if (!sourceWorkId || reference.elementType !== "image" || reference.assetId !== layer.id) {
    throw new StudioImageLayerExportError("작품 자산과 이미지 레이어가 일치하지 않아요.");
  }
  const { downloadStudioWorkAsset } = await import("../studio-work-asset-client");
  const { blob } = await downloadStudioWorkAsset(sourceWorkId, reference, signal);
  throwIfStudioImageExportAborted(signal);
  const src = URL.createObjectURL(blob);
  return { src, release: () => URL.revokeObjectURL(src) };
}

/** 원고와 분리한 출력 투영. 원본 자산과 변형은 유지하고 종이·다른 레이어는 포함하지 않는다. */
export function studioImageLayerExportPage(
  page: PageState,
  layer: StudioExportImageLayer,
  readableSrc: string,
): PageState {
  if (layer.clipBelow) throw new StudioImageLayerExportError("아래 레이어 클리핑은 단독 PNG로 분리할 수 없어요. 먼저 래스터로 확정해 주세요.");
  if (layer.normalLighting || layer.normalLightingAttachment || layer.filterPageComposite || layer.adjustmentLayer
    || layer.borderEffect || (layer.colorizeMask && layer.colorizeMaskEnabled !== false)) {
    throw new StudioImageLayerExportError("실시간 조명·합성 효과는 먼저 래스터로 확정한 뒤 레이어 PNG를 출력해 주세요.");
  }
  if (layer.isAnimatedGif || layer.frames?.length || /^data:image\/gif[;,]/iu.test(layer.src)) {
    throw new StudioImageLayerExportError("움직이는 이미지는 정지 이미지로 확정한 뒤 출력해 주세요.");
  }
  return {
    id: page.id,
    canvasH: page.canvasH,
    bg: "#000000",
    bgGrad: null,
    hideMaster: true,
    elements: [{ ...layer, src: readableSrc, hidden: false, groupId: undefined }],
  };
}

interface StudioImageLayerRasterDependencies {
  readonly capture?: typeof captureStudioSkiaDocumentForExport;
  readonly encode?: typeof canvasToBlob;
  readonly loadImage?: typeof loadPixelEditImage;
  readonly createCanvas?: () => HTMLCanvasElement;
}

export async function renderStudioImageLayerDocumentPng(
  page: PageState,
  layer: StudioExportImageLayer,
  readableSrc: string,
  signal?: AbortSignal,
  dependencies: StudioImageLayerRasterDependencies = {},
): Promise<Blob> {
  throwIfStudioImageExportAborted(signal);
  const projection = studioImageLayerExportPage(page, layer, readableSrc);
  const result = await (dependencies.capture ?? captureStudioSkiaDocumentForExport)({
    page: projection, exportScale: 1, transparent: true, signal,
    frameClipElements: page.elements.filter(element => element.type === "frame" && !isEffectivelyHidden(element, page.groups ?? [])),
  });
  if (result.status !== "captured") {
    throwIfStudioImageExportAborted(signal);
    throw new StudioImageLayerExportError("현재 레이어의 크기·필터·마스크·혼합 상태를 정확히 출력할 수 없어요. 래스터로 확정한 뒤 다시 시도해 주세요.");
  }
  try {
    throwIfStudioImageExportAborted(signal);
    const blob = await (dependencies.encode ?? canvasToBlob)(result.canvas, "image/png");
    throwIfStudioImageExportAborted(signal);
    return blob;
  } finally {
    result.canvas.width = result.canvas.height = 1;
  }
}

/** 원본 픽셀 크기에 불투명도만 적용한다. 문서 위치·변형·마스크·필터와 독립된 원본 출력이다. */
export async function renderStudioImageLayerNativePng(
  layer: StudioExportImageLayer,
  readableSrc: string,
  signal?: AbortSignal,
  dependencies: StudioImageLayerRasterDependencies = {},
): Promise<Blob> {
  throwIfStudioImageExportAborted(signal);
  const opacity = layer.opacity ?? 1;
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
    throw new StudioImageLayerExportError("레이어 불투명도가 올바르지 않아요.");
  }
  if (layer.isAnimatedGif || layer.frames?.length || /^data:image\/gif[;,]/iu.test(layer.src)) {
    throw new StudioImageLayerExportError("움직이는 이미지는 정지 이미지로 확정한 뒤 출력해 주세요.");
  }
  const image = await (dependencies.loadImage ?? loadPixelEditImage)(readableSrc, signal);
  throwIfStudioImageExportAborted(signal);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  assertStudioCanvasDecodedImageSize(width, height, studioCanvasDecodedPixelLimit());
  const canvas = (dependencies.createCanvas ?? (() => document.createElement("canvas")))();
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new StudioImageLayerExportError("이미지 출력 표면을 만들지 못했어요.");
    context.globalAlpha = opacity;
    context.drawImage(image, 0, 0, width, height);
    const blob = await (dependencies.encode ?? canvasToBlob)(canvas, "image/png");
    throwIfStudioImageExportAborted(signal);
    return blob;
  } finally {
    canvas.width = canvas.height = 1;
  }
}
