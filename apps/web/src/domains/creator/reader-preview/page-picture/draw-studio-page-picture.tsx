/**
 * 페이지 한 장을 캔버스와 같은 노드로 그려 PNG로 돌려준다. 받지 못한 그림은 빼고 그리고, 몇 개를 뺐는지 알린다.
 *
 * 내보내기도 같은 노드를 찍지만, 편집 중인 캔버스의 페이지를 하나씩 바꿔 가며 찍는다. 여기서는 문서 밖의 무대에 따로 그리므로
 * 고른 요소, 현재 페이지, 되돌리기가 그대로다. 두 무대가 함께 쓰는 수묵 번짐은 그리는 동안 떼어 두고, 그림은 무대의 이름으로 가린다.
 */
import { createRoot } from "react-dom/client";

import { setAsideStudioInkwashWash } from "../../brush/studio-inkwash-wash";
import { normalizeStudioPaperSurfaceSettings } from "../../brush/studio-paper-granulation-runtime";
import { resolveStudioPaperGrainVisibleV1 } from "../../brush/studio-paper-grain-visibility";
import { requestStudioPaperSubstrateTileHeightsV1, STUDIO_PAPER_SUBSTRATE_TILE_SIZE_V1 } from "../../brush/studio-paper-substrate-tile-host";
import {
  getStudioPaperSurfacePreviewTile,
  paintStudioPaperSubstrateTileCanvas,
  studioPaperSurfacePreviewOpacity,
} from "../../brush/studio-paper-surface-preview";
import { studioPageCanvasWidth } from "../../canvas/studio-page-canvas-size";
import { readStudioStageInDocumentView } from "../../canvas/studio-stage-document-view";
import { studioRasterCaptureBudget } from "../../render/studio-raster-capture-budget";
import { snapshotStudioMountedRasterImagePresentations } from "../../render/studio-raster-image-presentation";
import { elementsMissingStudioImages, type StudioCaptureMissingImages } from "../../workspace/capture-missing-images";
import { collectStudioCaptureAssetSources, waitForStudioCaptureReady } from "../../workspace/capture-readiness";

import { StudioPagePictureStage, type StudioPagePicturePaper, type StudioPagePictureSource } from "./StudioPagePictureStage";

import type { PageState } from "../../project/page-state";
import type Konva from "konva";

export type { StudioPagePictureSource } from "./StudioPagePictureStage";

/** 가장 넓은 미리보기의 폭. 폭을 바꿔도 다시 그리지 않게 늘 여기에 맞춘다. */
const WIDEST_FRAME = 480;
/** 폭 1px에 두는 화소 수의 범위. 화소가 성긴 화면에서도 넉넉히 떠서 줄여 보여야 글자가 또렷하다. */
const [LEAST_DENSITY, MOST_DENSITY] = [1.5, 2];
/** 아주 긴 페이지 한 장이 메모리를 다 쓰지 않게 하는 한도. 넘으면 배율을 낮춘다. */
const PICTURE_MAX_PIXELS = 12 * 1024 * 1024;
const DRAW_TIMEOUT_MS = 30_000;
const PAPER_TIMEOUT_MS = 3_000;
let stages = 0;

export function studioPagePictureScale(page: Pick<PageState, "canvasW" | "canvasH">, frameWidth = WIDEST_FRAME): number {
  const width = studioPageCanvasWidth(page);
  const { maxHeight, maxPixels } = studioRasterCaptureBudget();
  const density = Math.min(MOST_DENSITY, Math.max(LEAST_DENSITY, globalThis.devicePixelRatio || 1));
  return Math.min(
    (frameWidth * density) / width,
    maxHeight / page.canvasH,
    Math.sqrt(Math.min(PICTURE_MAX_PIXELS, maxPixels) / (width * page.canvasH)),
  );
}

/** 페이지에 고른 종이. 캔버스와 같은 타일을 쓰고, 제때 굽지 못하면 캔버스가 먼저 보여 주는 타일로 깐다. */
async function pagePaper(page: PageState, signal: AbortSignal): Promise<StudioPagePicturePaper | null> {
  if (!resolveStudioPaperGrainVisibleV1(page)) return null;
  const surface = normalizeStudioPaperSurfaceSettings(page.paperSurface);
  const baked = await requestStudioPaperSubstrateTileHeightsV1(
    { kind: surface.kind, seed: surface.seed, size: STUDIO_PAPER_SUBSTRATE_TILE_SIZE_V1, halo: 1 },
    AbortSignal.any([signal, AbortSignal.timeout(PAPER_TIMEOUT_MS)]),
  );
  const tile = (baked && paintStudioPaperSubstrateTileCanvas(baked.heightField, baked.size, { halo: baked.halo, relief: "lit", grainStrength: 0.68 }))
    ?? getStudioPaperSurfacePreviewTile(surface, { size: 128, grainStrength: 0.66 });
  return tile && { tile, opacity: studioPaperSurfacePreviewOpacity(surface.kind) };
}

/** 무대의 층을 한 장으로 합친다. 무대는 곧 버리므로, 읽은 뒤 되돌린 모습을 다시 그리지 않게 층을 끈다. */
function readStage(stage: Konva.Stage, page: PageState, scale: number): HTMLCanvasElement {
  const picture = document.createElement("canvas");
  const context = picture.getContext("2d");
  if (!context) throw new Error("page-picture-surface-unavailable");
  readStudioStageInDocumentView(
    stage,
    { documentWidth: studioPageCanvasWidth(page), documentHeight: page.canvasH, effectiveScale: scale, purpose: "preview" },
    () => {
      for (const layer of stage.getLayers()) {
        const drawn = layer.getNativeCanvasElement();
        if (picture.width !== drawn.width || picture.height !== drawn.height) {
          picture.width = drawn.width;
          picture.height = drawn.height;
        }
        context.drawImage(drawn, 0, 0);
        layer.hide();
      }
    },
  );
  return picture;
}

export interface DrawnStudioPagePicture {
  readonly picture: Blob;
  /** 받지 못해 빼고 그린 그림의 수. */
  readonly missingImages: number;
}

/** `missing`은 오지 않은 그림의 기록이다. 여러 장을 그릴 때 같은 기록을 건네면 오지 않는 그림을 한 번만 기다린다. */
export async function drawStudioPagePicture(
  source: StudioPagePictureSource, signal: AbortSignal, missing: StudioCaptureMissingImages = new Map(),
): Promise<DrawnStudioPagePicture> {
  const { page } = source;
  const scale = studioPagePictureScale(page, source.frameWidth);
  const paper = source.isTransparent ? null : await pagePaper(page, signal);
  signal.throwIfAborted();

  const master = { elements: page.hideMaster ? [] : source.masterElements };
  const surface = `page-picture:${stages += 1}`;
  const putBackWash = setAsideStudioInkwashWash();
  let reportBroken: (error: unknown) => void = () => undefined;
  const broken = new Promise<never>((_resolve, reject) => { reportBroken = reject; });
  const root = createRoot(document.createElement("div"), { onUncaughtError: (error) => reportBroken(error) });
  let picture: HTMLCanvasElement;
  try {
    const stage = await Promise.race([broken, new Promise<Konva.Stage>((resolve) => {
      root.render(<StudioPagePictureStage surface={surface} source={source} scale={scale} paper={paper} onMount={resolve} />);
    })]);
    await Promise.race([broken, waitForStudioCaptureReady({
      pageId: page.id,
      getRenderedPageId: () => page.id,
      getStage: () => stage,
      sourcePage: page,
      getMaster: () => master,
      assetSources: collectStudioCaptureAssetSources(page, master),
      timeoutMs: DRAW_TIMEOUT_MS,
      signal,
      usesScreenPictures: true,
      missingImages: missing,
      get rasterPresentationIdentities() { return snapshotStudioMountedRasterImagePresentations(surface); },
    })]);
    picture = readStage(stage, page, scale);
  } finally {
    root.unmount();
    putBackWash();
  }
  const missingImages = elementsMissingStudioImages(master.elements, [], missing).length
    + elementsMissingStudioImages(page.elements, page.groups ?? [], missing).length;
  return new Promise((resolve, reject) => {
    picture.toBlob((blob) => (blob ? resolve({ picture: blob, missingImages }) : reject(new Error("page-picture-encode-failed"))), "image/png");
  });
}
