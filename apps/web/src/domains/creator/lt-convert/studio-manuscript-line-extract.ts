import { assertStudioCanvasDecodedImageSize, createPixelEditCanvas, loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import type { StudioBg3dOutputSettings } from "../bg3d/studio-bg3d-scene-document-types";
import { resolveStudioLineExtractJob, studioLineExtractJobToBg3dLineSettings } from "../bg3d/studio-line-extract-pipeline";
import type { EdgeDetectionAlgorithm } from "../scene-3d/studio-3d-line-art-extractor";
import type { StudioPhotoDevelopPreset } from "../studio-photo-develop";
import { encodeStudioLtPng } from "./studio-lt-raster-output";

export type StudioLineExtractMaterial =
  | { kind: "bg3d-lt"; output: StudioBg3dOutputSettings }
  | { kind: "scene-3d" }
  | { kind: "colorize-photo" };

export type SceneRasterAlgorithm = Extract<EdgeDetectionAlgorithm, "sobel" | "canny" | "dog">;
export interface StudioLineExtractRequest {
  src: string;
  material: StudioLineExtractMaterial;
  widthPx: number;
  sensitivity: number;
  algorithm: SceneRasterAlgorithm;
  develop: StudioPhotoDevelopPreset;
  signal: AbortSignal;
}

export interface StudioLineExtractPreview {
  dataUrl: string;
  original?: string;
}

// 원고에 삽입된 3D 캡처는 색 픽셀만 보관한다. 깊이·법선 입력이 필요한 모드는 표시하지 않는다.
export async function previewStudioManuscriptLines(request: StudioLineExtractRequest): Promise<StudioLineExtractPreview> {
  const { material, signal, src, sensitivity, widthPx, algorithm, develop } = request;
  if (material.kind === "colorize-photo") {
    const { extractLineArtOnDevice } = await import("../studio-onnx-line-extract");
    const original = await extractLineArtOnDevice(src, { sensitivity, signal });
    if (develop.id === "none") return { dataUrl: original.dataUrl };
    signal.throwIfAborted();
    const developed = await extractLineArtOnDevice(src, { sensitivity, signal, develop: develop.settings });
    return { original: original.dataUrl, dataUrl: developed.dataUrl };
  }

  const image = await loadPixelEditImage(src, signal);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const { STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS } = await import("../bg3d/studio-bg3d-lt-depth-edges");
  assertStudioCanvasDecodedImageSize(width, height, STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS);
  const surface = createPixelEditCanvas(width, height);
  if (!surface) throw new Error("선화 캔버스를 만들 수 없습니다.");
  let pixels: Uint8ClampedArray;
  try {
    surface.ctx.drawImage(image, 0, 0);
    pixels = surface.ctx.getImageData(0, 0, width, height).data;
  } finally {
    surface.canvas.width = 0;
    surface.canvas.height = 0;
  }

  let data: Uint8ClampedArray;
  if (material.kind === "bg3d-lt") {
    const job = resolveStudioLineExtractJob({
      source: material.kind, algorithm: "sobel", widthPx, strength: sensitivity,
      depthEnabled: false, interiorSuppressionEnabled: false, hiddenLineRemoval: false,
    });
    if (!job) throw new Error("배경 선화 설정을 확인해 주세요.");
    const { renderStudioBg3dLtLayersInWorker } = await import("../bg3d/studio-bg3d-lt-render-worker-client");
    const result = await renderStudioBg3dLtLayersInWorker({ width, height, rgba: pixels }, {
      line: { ...material.output.line, ...studioLineExtractJobToBg3dLineSettings(job), layerType: "raster" },
      tone: { ...material.output.tone, mode: "none" },
    }, { signal });
    const lines = result.layers.find((layer) => layer.role === "main-line");
    if (!lines) throw new Error("추출된 선이 없습니다. 선 강도를 조정해 주세요.");
    data = lines.data;
  } else {
    const { extractStudio3DLineArt } = await import("../scene-3d/studio-3d-line-art-extractor");
    signal.throwIfAborted();
    const result = extractStudio3DLineArt(pixels, width, height, {
      algorithm, lineThickness: widthPx, threshold: Math.max(1, Math.round(255 * (1 - sensitivity))),
    });
    if (!result.linePixelCount) throw new Error("추출된 선이 없습니다. 민감도를 조정해 주세요.");
    data = new Uint8ClampedArray(result.rgba);
  }
  signal.throwIfAborted();
  const imageData = new ImageData(new Uint8ClampedArray(data), width, height);
  return { dataUrl: encodeStudioLtPng({ kind: "lt-convert-line", name: "선화", width, height, imageData }).src };
}
