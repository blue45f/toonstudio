import { inspectStrictJpegDimensions, inspectStrictStaticWebpDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import {
  assertLayeredPsdDimensions, assertLayeredPsdExportFits, encodeLayeredPsdOrPsb,
  type LayeredPsdRasterInput,
} from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { CREATIVE_LIMITS, type CreativeArtifact } from "./creative-provider-schema";
import { decodeCreativeLayerPng } from "./creative-layer-png";

export type CreativeLayerOrder = "first-at-bottom" | "first-at-top";
export const CREATIVE_LAYER_DOCUMENT_LIMITS = Object.freeze({
  maxLayers: CREATIVE_LIMITS.maxOutputs,
  maxSourceBytes: 64 * 1024 * 1024,
  maxWorkingBytes: 192 * 1024 * 1024,
  decodeTimeoutMs: 15_000,
});
interface Dimensions { readonly width: number; readonly height: number }
interface LayerSource extends Dimensions { readonly artifact: CreativeArtifact; readonly index: number }
type PixelDecoder = (blob: Blob, size: Dimensions, signal: AbortSignal) => Promise<Uint8Array>;

function aborted(): DOMException { return new DOMException("레이어 파일 만들기를 중단했어요.", "AbortError"); }
function assertCurrent(signal: AbortSignal): void { if (signal.aborted) throw aborted(); }

/** 공급자 배열 순서는 보존하고, 겹치는 방향은 사용자가 선택한다. 원본 파일은 변경하지 않는다. */
function orderedArtifacts(artifacts: readonly CreativeArtifact[], order: CreativeLayerOrder): readonly CreativeArtifact[] {
  if (order !== "first-at-bottom" && order !== "first-at-top") throw new Error("레이어 겹침 순서를 선택해 주세요.");
  if (!artifacts.length || artifacts.length > CREATIVE_LAYER_DOCUMENT_LIMITS.maxLayers) throw new Error("레이어는 1개부터 10개까지 묶을 수 있어요.");
  let bytes = 0;
  const indices = new Set<number>();
  for (const artifact of artifacts) {
    const index = artifact.layerIndex;
    if (artifact.kind !== "image" || !Number.isSafeInteger(index) || index === undefined || index < 0 || index >= artifacts.length || indices.has(index)) {
      throw new Error("분리 결과의 레이어 순서가 누락되거나 중복됐어요. 원본 작업 결과를 다시 열어 주세요.");
    }
    if (!artifact.blob.size || artifact.blob.size > CREATIVE_LIMITS.imageOutputBytes || !["image/png", "image/jpeg", "image/webp"].includes(artifact.blob.type)) {
      throw new Error("비어 있지 않은 32MiB 이하 PNG·JPEG·WebP 레이어만 묶을 수 있어요.");
    }
    if (!artifact.name.trim() || artifact.name.length > 240) throw new Error("레이어 파일 이름을 확인해 주세요.");
    indices.add(index); bytes += artifact.blob.size;
  }
  if (bytes > CREATIVE_LAYER_DOCUMENT_LIMITS.maxSourceBytes) throw new Error("레이어 원본의 합계는 64MiB 이하여야 해요.");
  const sorted = [...artifacts].sort((a, b) => (a.layerIndex ?? 0) - (b.layerIndex ?? 0));
  // 기존 PSD 계약은 시각적 위→아래 순서다.
  return order === "first-at-bottom" ? sorted.reverse() : sorted;
}

function inspectDimensions(bytes: Uint8Array, mime: string): Dimensions {
  let size: Dimensions;
  if (mime === "image/png") {
    if (bytes.byteLength < 24) throw new Error("PNG 레이어가 잘렸어요.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    size = { width: view.getUint32(16, false), height: view.getUint32(20, false) };
    assertLayeredPsdDimensions(size.width, size.height);
    inspectStudioPngStructure(bytes, size.width, size.height);
    if (bytes[24] !== 8 && bytes[24] !== 16) throw new Error("현재 레이어 PSD는 8·16비트 PNG를 지원해요. 저비트 PNG 원본은 개별 파일로 다운로드해 주세요.");
    if (bytes[25] === 0 || bytes[25] === 2) {
      // 현재 이미지 라이브러리는 RGB·회색조 tRNS를 알파 채널로 해석하지 않는다.
      for (let offset = 8; offset < bytes.byteLength; offset += 12 + view.getUint32(offset, false)) {
        if (String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)) === "tRNS") throw new Error("색상 키 투명도 PNG는 투명 픽셀을 검증할 수 없어 묶지 않았어요. RGBA PNG나 개별 원본을 사용해 주세요.");
      }
    }
  } else if (mime === "image/jpeg") size = inspectStrictJpegDimensions(bytes);
  else if (mime === "image/webp") size = inspectStrictStaticWebpDimensions(bytes);
  else throw new Error("지원하지 않는 레이어 이미지 형식이에요.");
  assertLayeredPsdDimensions(size.width, size.height);
  return size;
}

function layerMetadata(source: LayerSource) {
  return {
    kind: "raster" as const, id: `generated-layer-${source.index}`, name: source.artifact.name,
    width: source.width, height: source.height, x: 0, y: 0,
    visible: true, opacity: 1, blendMode: "normal" as const,
  };
}

async function imageBitmap(blob: Blob, signal: AbortSignal): Promise<ImageBitmap> {
  assertCurrent(signal);
  if (typeof createImageBitmap !== "function") throw new Error("이 브라우저는 레이어 이미지 읽기를 지원하지 않아요. 원본 파일을 다운로드해 주세요.");
  return new Promise((resolve, reject) => {
    let settled = false;
    const abort = () => { if (!settled) { settled = true; reject(aborted()); } };
    signal.addEventListener("abort", abort, { once: true });
    void createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" }).then((bitmap) => {
      signal.removeEventListener("abort", abort);
      if (settled || signal.aborted) { bitmap.close(); abort(); return; }
      settled = true; resolve(bitmap);
    }, (cause: unknown) => {
      signal.removeEventListener("abort", abort);
      if (!settled) { settled = true; reject(cause); }
    });
  });
}

async function decodePixels(blob: Blob, size: Dimensions, signal: AbortSignal): Promise<Uint8Array> {
  if (blob.type === "image/png") return decodeCreativeLayerPng(blob, size, signal);
  // JPEG·WebP는 기존 브라우저 디코더를 유지한다. 원본 파일 바이트는 변경하지 않는다.
  const bitmap = await imageBitmap(blob, signal);
  const canvas = document.createElement("canvas");
  try {
    assertCurrent(signal);
    if (bitmap.width !== size.width || bitmap.height !== size.height) throw new Error("레이어의 실제 크기가 헤더와 달라 파일을 만들지 않았어요.");
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("레이어 이미지를 읽을 캔버스를 열지 못했어요.");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, size.width, size.height).data;
    assertCurrent(signal);
    return new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  } finally { bitmap.close(); canvas.width = 0; canvas.height = 0; }
}

export async function createCreativeLayerPsd(
  artifacts: readonly CreativeArtifact[],
  order: CreativeLayerOrder,
  signal: AbortSignal,
  dependencies: { readonly decodePixels?: PixelDecoder } = {},
): Promise<File> {
  assertCurrent(signal);
  const ordered = orderedArtifacts(artifacts, order);
  const sources: LayerSource[] = [];
  for (const artifact of ordered) {
    const bytes = new Uint8Array(await artifact.blob.arrayBuffer());
    assertCurrent(signal);
    const size = inspectDimensions(bytes, artifact.blob.type);
    const first = sources[0];
    if (first && (first.width !== size.width || first.height !== size.height)) throw new Error("레이어 크기가 서로 달라요. 원본 크기를 유지하려고 자동 확대·축소하지 않았어요.");
    const index = artifact.layerIndex;
    if (index === undefined) throw new Error("레이어 순서를 찾지 못했어요.");
    sources.push({ artifact, index, ...size });
  }
  const first = sources[0];
  if (!first) throw new Error("묶을 레이어가 없어요.");
  const canvasPixels = first.width * first.height;
  const plannedBytes = assertLayeredPsdExportFits({
    format: "psd", canvasWidth: first.width, canvasHeight: first.height, layers: sources.map(layerMetadata),
  });
  const sourceBytes = sources.reduce((total, source) => total + source.artifact.blob.size, 0);
  const largestSourceBytes = Math.max(...sources.map((source) => source.artifact.blob.size));
  const largestPngBytes = Math.max(0, ...sources.filter((source) => source.artifact.blob.type === "image/png").map((source) => source.artifact.blob.size));
  // 원본·검사 사본, PNG 입력/해제/16→8비트/색상/반환 버퍼, 보관 RGBA와 PSD·Blob을 함께 계산한다.
  const decoderBuffers = largestPngBytes > 0 ? 10 : 4;
  const workingBytes = sourceBytes + largestSourceBytes + largestPngBytes
    + canvasPixels * 4 * (sources.length + decoderBuffers) + plannedBytes * 2
    + (largestPngBytes > 0 ? 2 * 1024 * 1024 : 0);
  if (workingBytes > CREATIVE_LAYER_DOCUMENT_LIMITS.maxWorkingBytes) throw new Error("레이어를 함께 여는 데 필요한 메모리가 192MiB 한도를 넘어요. 개별 원본을 다운로드해 주세요.");
  const layers: LayeredPsdRasterInput[] = [];
  for (const source of sources) {
    assertCurrent(signal);
    const decodeSignal = AbortSignal.any([signal, AbortSignal.timeout(CREATIVE_LAYER_DOCUMENT_LIMITS.decodeTimeoutMs)]);
    const rgba = await (dependencies.decodePixels ?? decodePixels)(source.artifact.blob, source, decodeSignal);
    assertCurrent(signal); assertCurrent(decodeSignal);
    if (rgba.byteLength !== canvasPixels * 4) throw new Error("읽은 레이어의 픽셀 수가 원본 크기와 달라요.");
    layers.push({ ...layerMetadata(source), rgba });
  }
  assertCurrent(signal);
  const bytes = encodeLayeredPsdOrPsb({ format: "psd", canvasWidth: first.width, canvasHeight: first.height, layers });
  assertCurrent(signal);
  return new File([new Uint8Array(bytes)], "분리한-레이어.psd", { type: "image/vnd.adobe.photoshop" });
}
