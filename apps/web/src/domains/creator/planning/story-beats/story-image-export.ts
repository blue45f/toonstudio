import type { StoryImageDisclosure } from "./story-image-disclosure";
import type { Layer } from "ag-psd";
import type { PlotrDocumentState } from "./story-beat-types";
import type { StoryCutRenderer } from "./story-image-export-renderer";
import { exportStorySourceArchive } from "./story-source-archive";
import {
  STORY_EXPORT_LIMITS,
  assertStoryExportActive,
  assertStoryWorkingBytes,
  assertStoryExportBytes,
  assertStoryRaster,
  assertStoryRasterSize,
  createStoryRaster,
  downloadStoryExportBytes,
  encodeStoryRaster,
  placeStoryRaster,
  resolveStoryExportWidth,
  squareStoryRaster,
  storyExportFilename,
  yieldStoryExport,
  type StoryRaster,
  type StoryRenderedCut,
} from "./story-export-raster";

export const STORY_IMAGE_EXPORT_FORMATS = [
  "long-png", "long-jpg", "panels-png-zip", "panels-jpg-zip",
  "square-zip", "sheets-zip", "pdf", "psd", "source-zip",
] as const;
export type StoryImageExportFormat = typeof STORY_IMAGE_EXPORT_FORMATS[number];

export function isStoryImageExportFormat(value: string): value is StoryImageExportFormat {
  return STORY_IMAGE_EXPORT_FORMATS.some((format) => format === value);
}

export interface StoryImageExportOptions {
  readonly format: StoryImageExportFormat;
  readonly widthPx?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (completed: number, total: number) => void;
}

export interface StoryImageExportResult {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly filename: string;
  readonly renderedCutCount: number;
  readonly previewCutCount: number;
  readonly sourceImageCount?: number;
  readonly disclosure?: StoryImageDisclosure;
}

interface CutPlacement {
  readonly raster: StoryRenderedCut;
  readonly left: number;
  readonly top: number;
}

function longStrip(cuts: readonly StoryRenderedCut[], gap: number): { raster: StoryRaster; placements: readonly CutPlacement[] } {
  const width = Math.max(...cuts.map((cut) => cut.width));
  const height = cuts.reduce((sum, cut) => sum + cut.height, 0) + Math.max(0, cuts.length - 1) * gap;
  assertStoryRasterSize(width, height);
  const only = cuts.length === 1 ? cuts[0] : undefined;
  if (only && only.width === width) return { raster: only, placements: [{ raster: only, left: 0, top: 0 }] };
  assertStoryWorkingBytes(width * height * 4 + cuts.reduce((sum, cut) => sum + cut.data.byteLength + cut.layers.reduce((layerSum, layer) => layerSum + layer.data.byteLength, 0), 0));
  const raster = createStoryRaster(width, height);
  const placements: CutPlacement[] = [];
  let top = 0;
  for (const cut of cuts) {
    const left = Math.floor((width - cut.width) / 2);
    placeStoryRaster(raster, cut, left, top);
    placements.push({ raster: cut, left, top });
    top += cut.height + gap;
  }
  return { raster, placements };
}

function contactSheet(cuts: readonly StoryRenderedCut[], gap: number, reservedBytes = 0): StoryRaster {
  const width = Math.max(...cuts.map((cut) => cut.width));
  const height = Math.max(...cuts.map((cut) => cut.height));
  assertStoryWorkingBytes(reservedBytes + (width * 2 + gap) * (height * 2 + gap) * 4 + cuts.reduce((sum, cut) => sum + cut.data.byteLength, 0));
  const raster = createStoryRaster(width * 2 + gap, height * 2 + gap);
  for (const [index, cut] of cuts.entries()) {
    const left = index % 2 * (width + gap) + Math.floor((width - cut.width) / 2);
    const top = Math.floor(index / 2) * (height + gap) + Math.floor((height - cut.height) / 2);
    placeStoryRaster(raster, cut, left, top);
  }
  return raster;
}

async function encodeLayeredPsd(cuts: readonly StoryRenderedCut[], gap: number, signal?: AbortSignal): Promise<Uint8Array> {
  assertStoryExportActive(signal);
  const { raster, placements } = longStrip(cuts, gap);
  const pixelCount = cuts.reduce((sum, cut) => sum + cut.layers.reduce((layerSum, layer) => layerSum + layer.width * layer.height, 0), raster.width * raster.height);
  if (pixelCount > STORY_EXPORT_LIMITS.maxLayerPixels) {
    throw new RangeError("PSD의 전체 레이어가 메모리 한도를 넘어요. 너비를 줄이거나 컷을 나누어 주세요.");
  }
  const children: Layer[] = placements.map(({ raster: cut, left, top }, index) => ({
    name: `${String(index + 1).padStart(3, "0")} · ${cut.preview ? "구도 미리보기" : "생성 이미지"}`,
    opened: false,
    children: cut.layers.map((layer) => ({
      name: layer.name,
      left, top, right: left + layer.width, bottom: top + layer.height,
      imageData: { width: layer.width, height: layer.height, data: layer.data },
    })),
  }));
  const { writePsdUint8Array } = await import("ag-psd");
  await yieldStoryExport(signal);
  const bytes = writePsdUint8Array({
    width: raster.width, height: raster.height, children,
    imageData: { width: raster.width, height: raster.height, data: raster.data },
  }, { generateThumbnail: false, trimImageData: false, noBackground: true, compress: true });
  assertStoryExportBytes(bytes.byteLength);
  await yieldStoryExport(signal);
  return bytes;
}

/** 모든 컷을 출력한다. 한도를 넘으면 생략·축소하지 않고 실패를 설명한다. */
async function renderStoryImages(
  document: PlotrDocumentState,
  options: StoryImageExportOptions,
  renderer?: StoryCutRenderer,
): Promise<StoryImageExportResult> {
  const { signal, onProgress, format } = options;
  assertStoryExportActive(signal);
  if (!isStoryImageExportFormat(format)) throw new TypeError("지원하지 않는 출력 형식이에요.");
  if (format === "source-zip") {
    const archive = await exportStorySourceArchive(document, options);
    return { ...archive, renderedCutCount: 0, previewCutCount: 0 };
  }
  if (!document.cuts.length) throw new Error("먼저 내보낼 컷을 만들어 주세요.");
  if (document.cuts.length > STORY_EXPORT_LIMITS.maxCuts) throw new RangeError("한 번에 200컷까지 내보낼 수 있어요.");
  const activeRenderer = renderer ?? (await import("./story-image-export-renderer")).renderStoryCut;
  assertStoryExportActive(signal);
  const width = resolveStoryExportWidth(options.widthPx);
  const gap = Math.max(8, Math.round(width / 40));
  const base = storyExportFilename(document.title);
  const isPsd = format === "psd";
  let previewCount = 0;
  let completed = 0;
  onProgress?.(0, document.cuts.length);
  const render = async (index: number, reservedBytes = 0): Promise<StoryRenderedCut> => {
    assertStoryExportActive(signal);
    const cut = document.cuts[index];
    if (!cut) throw new Error("내보낼 컷을 찾지 못했어요.");
    const raster = await activeRenderer(document, cut, { widthPx: width, signal, includeLayers: isPsd, reservedBytes });
    assertStoryExportActive(signal);
    assertStoryRaster(raster);
    if (raster.cutId !== cut.id || raster.width !== width) throw new Error("합성된 컷과 요청한 컷이 일치하지 않아요.");
    if (isPsd && (raster.layers.length !== 3 || new Set(raster.layers.map((layer) => layer.role)).size !== 3)) {
      throw new Error("PSD의 이미지·효과·식자 레이어가 완성되지 않았어요.");
    }
    for (const layer of raster.layers) {
      assertStoryRaster(layer);
      if (layer.width !== raster.width || layer.height !== raster.height) throw new Error("PSD 레이어 크기가 컷과 일치하지 않아요.");
    }
    if (raster.preview) previewCount += 1;
    completed += 1;
    onProgress?.(completed, document.cuts.length);
    await yieldStoryExport(signal);
    return raster;
  };
  const result = (bytes: Uint8Array, mimeType: string, suffix: string): StoryImageExportResult => {
    assertStoryExportActive(signal);
    assertStoryExportBytes(bytes.byteLength);
    return { bytes, mimeType, filename: `${base}-${suffix}`, renderedCutCount: completed, previewCutCount: previewCount };
  };

  if (format === "long-png" || format === "long-jpg" || isPsd) {
    const cuts: StoryRenderedCut[] = [];
    let totalHeight = 0;
    let layerPixels = 0;
    let retainedBytes = 0;
    for (let index = 0; index < document.cuts.length; index += 1) {
      const cut = await render(index, retainedBytes);
      retainedBytes += cut.data.byteLength + cut.layers.reduce((sum, layer) => sum + layer.data.byteLength, 0);
      assertStoryWorkingBytes(retainedBytes);
      totalHeight += cut.height + (index > 0 ? gap : 0);
      assertStoryRasterSize(width, totalHeight);
      layerPixels += cut.layers.reduce((sum, layer) => sum + layer.width * layer.height, 0);
      if (isPsd && layerPixels + width * totalHeight > STORY_EXPORT_LIMITS.maxLayerPixels) {
        throw new RangeError("PSD 레이어가 메모리 한도를 넘어요. 너비를 줄이거나 컷을 나누어 주세요.");
      }
      cuts.push(cut);
    }
    if (isPsd) return result(await encodeLayeredPsd(cuts, gap, signal), "image/vnd.adobe.photoshop", "layers.psd");
    const extension = format === "long-jpg" ? "jpg" : "png";
    const raster = longStrip(cuts, gap).raster; cuts.length = 0;
    const bytes = await encodeStoryRaster(raster, extension, signal);
    return result(bytes, extension === "jpg" ? "image/jpeg" : "image/png", `long.${extension}`);
  }

  if (format === "pdf") {
    const { PDFDocument } = await import("pdf-lib");
    assertStoryExportActive(signal);
    const pdf = await PDFDocument.create();
    let encodedBytes = 0;
    let embeddedPixels = 0;
    pdf.setTitle(document.title);
    pdf.setCreator("ToonStudio");
    pdf.setSubject(document.cuts.some((cut) => cut.generatedImage) ? "AI GENERATED content; unsigned app disclosure. C2PA and SynthID not verified." : "Composition previews; no generated images.");
    for (let index = 0; index < document.cuts.length; index += 1) {
      const cut = await render(index, embeddedPixels * 4 + encodedBytes);
      embeddedPixels += cut.width * cut.height;
      if (embeddedPixels > STORY_EXPORT_LIMITS.maxLayerPixels) {
        throw new RangeError("PDF의 전체 이미지가 메모리 한도를 넘어요. 너비를 줄이거나 개별 컷 ZIP을 선택해 주세요.");
      }
      const png = await encodeStoryRaster(cut, "png", signal, (embeddedPixels - cut.width * cut.height) * 4 + encodedBytes);
      encodedBytes += png.byteLength;
      assertStoryExportBytes(encodedBytes);
      const embedded = await pdf.embedPng(png);
      assertStoryExportActive(signal);
      const scale = Math.min(595 / cut.width, 14_400 / cut.height);
      const page = pdf.addPage([cut.width * scale, cut.height * scale]);
      page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
    }
    const bytes = await pdf.save();
    await yieldStoryExport(signal);
    return result(bytes, "application/pdf", "pages.pdf");
  }

  const { zipSync, strToU8 } = await import("fflate");
  assertStoryExportActive(signal);
  const files: Record<string, Uint8Array> = {};
  let byteCount = 0;
  const saveImage = async (name: string, raster: StoryRaster, kind: "png" | "jpg", reservedBytes = 0) => {
    const bytes = await encodeStoryRaster(raster, kind, signal, byteCount + reservedBytes);
    byteCount += bytes.byteLength;
    assertStoryExportBytes(byteCount);
    files[name] = bytes;
  };
  if (format === "sheets-zip") {
    for (let offset = 0; offset < document.cuts.length; offset += 4) {
      const cuts: StoryRenderedCut[] = [];
      for (let index = offset; index < Math.min(offset + 4, document.cuts.length); index += 1) cuts.push(await render(index, byteCount + cuts.reduce((sum, cut) => sum + cut.data.byteLength, 0)));
      const sheet = contactSheet(cuts, gap, byteCount); cuts.length = 0;
      await saveImage(`sheets/sheet-${String(offset / 4 + 1).padStart(3, "0")}.png`, sheet, "png");
    }
  } else {
    const kind = format === "panels-jpg-zip" ? "jpg" : "png";
    for (let index = 0; index < document.cuts.length; index += 1) {
      const cut = await render(index, byteCount);
      const raster = format === "square-zip" ? squareStoryRaster(cut, byteCount) : cut;
      await saveImage(`cuts/cut-${String(index + 1).padStart(3, "0")}.${kind}`, raster, kind, raster === cut ? 0 : cut.data.byteLength);
    }
  }
  const metadata = strToU8(JSON.stringify({
    title: document.title, format, cutCount: document.cuts.length, previewCutCount: previewCount,
    outputWidth: width, cutOrder: document.cuts.map((cut) => cut.id),
    aiGeneratedCutCount: document.cuts.filter((cut) => Boolean(cut.generatedImage)).length,
    authenticatedSignature: false, c2paSignatureStatus: "not-verified", synthIdStatus: "not-verified",
    note: "생성 이미지에는 AI GENERATED 표시를 넣습니다. 구도 미리보기는 생성 이미지가 아닙니다. 파생 출력의 C2PA·SynthID 보존 여부는 검증하지 않았습니다.",
  }, null, 2));
  byteCount += metadata.byteLength;
  assertStoryExportBytes(byteCount);
  files["manifest.json"] = metadata;
  await yieldStoryExport(signal);
  const bytes = zipSync(files, { level: 0 });
  await yieldStoryExport(signal);
  return result(bytes, "application/zip", `${format}.zip`);
}

export async function exportStoryImages(document: PlotrDocumentState, options: StoryImageExportOptions, renderer?: StoryCutRenderer): Promise<StoryImageExportResult> {
  const result = await renderStoryImages(document, options, renderer);
  if (options.format === "source-zip") return result;
  const { createStoryImageDisclosure } = await import("./story-image-disclosure");
  const disclosure = await createStoryImageDisclosure(document, options, result);
  assertStoryExportActive(options.signal); return { ...result, disclosure };
}

export async function downloadStoryImages(document: PlotrDocumentState, options: StoryImageExportOptions): Promise<StoryImageExportResult> {
  const result = await exportStoryImages(document, options);
  assertStoryExportActive(options.signal);
  downloadStoryExportBytes(result.bytes, result.mimeType, result.filename, options.signal);
  return result;
}
