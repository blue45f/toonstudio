import { writePsd, type BlendMode, type Layer, type Psd } from "ag-psd";

import { captureStudioAiGeneratedAssetProvenance } from "../ai/studio-ai-generated-asset-model";
import type { StudioLayerRole } from "../layer/studio-layer-role-color";
import { calculateStudioCrc32 } from "../wasm64/core-runtime/studio-crc32";
import type { El, ImageEl } from "../studio-element-model";
import {
  assertCutDimensions,
  assertCutRgbaBuffer,
  clamp01,
  CUT_PSD_FOLDERS,
  type CutBlendMode,
  type CutProductionLayer,
  type CutProductionLayerRole,
  type CutPsdFolderName,
  type CutRgbaBuffer,
} from "./cut-production-types";

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZLIB_STORED_MAX_BLOCK = 65_535;

/** PSD 5폴더 아래→위(뒤→앞) 합성 순서. ag-psd `children[0]`이 가장 뒤쪽 폴더다. */
const PSD_FOLDER_ORDER_BOTTOM_UP: readonly CutPsdFolderName[] = Object.freeze([
  CUT_PSD_FOLDERS.roughSketch,
  CUT_PSD_FOLDERS.backgroundCrowd,
  CUT_PSD_FOLDERS.characterColor,
  CUT_PSD_FOLDERS.bubblesDialogue,
  CUT_PSD_FOLDERS.foregroundFx,
]);

const ROLE_TO_LAYER_ROLE: Readonly<Record<CutProductionLayerRole, StudioLayerRole>> = Object.freeze({
  "rough-sketch": "rough",
  lineart: "lineart",
  "base-color": "color",
  "cel-shadow": "color",
  highlight: "effect",
  background: "tone",
  "foreground-fx": "effect",
});

const CUT_BLEND_TO_STUDIO_BLEND: Readonly<Record<CutBlendMode, string>> = Object.freeze({
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
});

const CUT_BLEND_TO_PSD_BLEND: Readonly<Record<CutBlendMode, BlendMode>> = Object.freeze({
  normal: "normal",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
});

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    s1 = (s1 + bytes[i]!) % 65_521;
    s2 = (s2 + s1) % 65_521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function deflateStoredZlib(raw: Uint8Array): Uint8Array {
  const blockCount = Math.max(1, Math.ceil(raw.length / ZLIB_STORED_MAX_BLOCK));
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  let cursor = 0;
  out[cursor++] = 0x78;
  out[cursor++] = 0x01;
  let offset = 0;
  for (let block = 0; block < blockCount; block += 1) {
    const len = Math.min(ZLIB_STORED_MAX_BLOCK, raw.length - offset);
    out[cursor++] = block === blockCount - 1 ? 0x01 : 0x00;
    out[cursor++] = len & 0xff;
    out[cursor++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[cursor++] = nlen & 0xff;
    out[cursor++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(offset, offset + len), cursor);
    cursor += len;
    offset += len;
  }
  const sum = adler32(raw);
  out[cursor++] = (sum >>> 24) & 0xff;
  out[cursor++] = (sum >>> 16) & 0xff;
  out[cursor++] = (sum >>> 8) & 0xff;
  out[cursor] = sum & 0xff;
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, calculateStudioCrc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === "function") {
    let binary = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return globalThis.btoa(binary);
  }
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  throw new Error("base64 인코더를 사용할 수 없는 환경이에요.");
}

function encodeRgbaToPurePngBytes(buffer: CutRgbaBuffer): Uint8Array {
  const { width, height, data } = buffer;
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const stride = width * 4 + 1;
  const scanlines = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    scanlines[y * stride] = 0;
    scanlines.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }
  const parts = [
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateStoredZlib(scanlines)),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

/**
 * RGBA 버퍼를 유효한 `data:image/png;base64,...` 문자열로 변환한다.
 * 브라우저 캔버스가 동작하면 네이티브 압축을 쓰고, Node/jsdom 등에서는 순수 JS CRC32 + 무압축 DEFLATE로 폴백한다.
 */
export function encodeRgbaToPngDataUrl(buffer: CutRgbaBuffer): string {
  assertCutRgbaBuffer(buffer);
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      const ctx = canvas.getContext("2d");
      if (ctx && typeof ImageData !== "undefined") {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(buffer.data), buffer.width, buffer.height), 0, 0);
        const url = canvas.toDataURL("image/png");
        if (url.startsWith("data:image/png;base64,") && url.length > 22) return url;
      }
    } catch (error) {
      // jsdom 또는 보안 제한 환경에서는 순수 JS PNG 인코더로 폴백한다.
      void error;
    }
  }
  return `data:image/png;base64,${bytesToBase64(encodeRgbaToPurePngBytes(buffer))}`;
}

export interface CutKonvaCommitPlanInput {
  readonly existingElements: readonly El[];
  readonly layers: readonly CutProductionLayer[];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly x?: number;
  readonly y?: number;
  readonly idPrefix?: string;
  readonly includeHidden?: boolean;
  readonly frameClipId?: string;
  readonly insertAfterFrameId?: string;
}

export interface CutKonvaCommitPlan {
  readonly elements: El[];
  readonly insertedElementIds: readonly string[];
  readonly insertionIndex: number;
  readonly firstOverlayIndex: number | null;
  readonly aiProvenanceCount: number;
}

/**
 * 컷 작화 레이어들을 Konva 문서 요소 배열에 배치한다.
 * - `BubbleEl`/`TextEl`보다 항상 아래 인덱스에 삽입한다.
 * - 로컬 생성 레이어는 `aiProvenance`를 부여하지 않는다(`undefined`) — Rights BOM 상업 내보내기 차단 방지.
 * - 서버 AI 레이어(`isServerAi: true`)에만 명시적 `StudioAiGeneratedAssetProvenance`를 기록한다.
 */
export function planCutProductionKonvaCommit(input: CutKonvaCommitPlanInput): CutKonvaCommitPlan {
  assertCutDimensions(input.canvasWidth, input.canvasHeight);
  const existing = [...input.existingElements];
  const anchorFrameIndex = input.insertAfterFrameId
    ? existing.findIndex((el) => el.type === "frame" && el.id === input.insertAfterFrameId)
    : -1;
  const searchStart = anchorFrameIndex >= 0 ? anchorFrameIndex + 1 : 0;
  const nextFrameOffset = anchorFrameIndex >= 0
    ? existing.slice(searchStart).findIndex((el) => el.type === "frame")
    : -1;
  const searchEnd = nextFrameOffset >= 0 ? searchStart + nextFrameOffset : existing.length;
  const overlayOffset = existing.slice(searchStart, searchEnd).findIndex((el) => el.type === "bubble" || el.type === "text");
  const firstOverlayIndex = overlayOffset >= 0 ? searchStart + overlayOffset : -1;
  const insertionIndex = firstOverlayIndex >= 0 ? firstOverlayIndex : searchEnd;
  const x = input.x ?? 0;
  const y = input.y ?? 0;
  const idPrefix = input.idPrefix?.trim() || "cut-prod";
  const usedIds = new Set(existing.map((el) => el.id));

  const newElements: ImageEl[] = [];
  let aiProvenanceCount = 0;

  for (const layer of input.layers) {
    if (!input.includeHidden && !layer.visible) continue;
    assertCutRgbaBuffer(layer.rgba);
    let candidateId = `${idPrefix}-${layer.id}`;
    let suffix = 2;
    while (usedIds.has(candidateId)) {
      candidateId = `${idPrefix}-${layer.id}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidateId);

    const base: ImageEl = {
      id: candidateId,
      type: "image",
      name: layer.name,
      src: encodeRgbaToPngDataUrl(layer.rgba),
      x,
      y,
      width: input.canvasWidth,
      height: input.canvasHeight,
      rotation: 0,
      opacity: clamp01(layer.opacity),
      blendMode: CUT_BLEND_TO_STUDIO_BLEND[layer.blendMode],
      clipBelow: layer.clipBelow,
      hidden: !layer.visible,
      locked: false,
      ...(input.frameClipId ? { frameClipId: input.frameClipId, noClip: false } : {}),
      layerRole: ROLE_TO_LAYER_ROLE[layer.role],
    };

    if (layer.source.isServerAi) {
      const createdAt = layer.source.createdAt ? new Date(layer.source.createdAt) : new Date();
      const provenance = captureStudioAiGeneratedAssetProvenance(
        {
          provider: layer.source.provider?.trim() || "server",
          model: layer.source.model?.trim() || "unknown",
          transport: layer.source.transport ?? "server",
        },
        "generated",
        Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
      );
      base.aiProvenance = provenance;
      aiProvenanceCount += 1;
    }
    newElements.push(base);
  }

  const elements: El[] = [
    ...existing.slice(0, insertionIndex),
    ...newElements,
    ...existing.slice(insertionIndex),
  ];
  return {
    elements,
    insertedElementIds: newElements.map((el) => el.id),
    insertionIndex,
    firstOverlayIndex: firstOverlayIndex >= 0 ? firstOverlayIndex : null,
    aiProvenanceCount,
  };
}

export interface CutLayeredPsdExportInput {
  readonly width: number;
  readonly height: number;
  readonly layers: readonly CutProductionLayer[];
  readonly backgroundRgba?: CutRgbaBuffer;
  readonly foregroundFxRgba?: CutRgbaBuffer;
  readonly dialogueRgba?: CutRgbaBuffer;
}

export interface CutLayeredPsdExportResult {
  readonly buffer: ArrayBuffer;
  readonly bytes: Uint8Array;
  readonly folders: readonly CutPsdFolderName[];
  readonly layerCount: number;
}

function toPsdRasterLayer(
  name: string,
  rgba: CutRgbaBuffer,
  canvasWidth: number,
  canvasHeight: number,
  options: {
    readonly blendMode: CutBlendMode;
    readonly opacity: number;
    readonly clipping: boolean;
    readonly hidden: boolean;
  },
): Layer {
  assertCutRgbaBuffer(rgba);
  if (rgba.width !== canvasWidth || rgba.height !== canvasHeight) {
    throw new RangeError(`PSD 레이어(${name}) 해상도(${rgba.width}×${rgba.height})가 캔버스(${canvasWidth}×${canvasHeight})와 맞지 않아요.`);
  }
  return {
    name,
    left: 0,
    top: 0,
    right: rgba.width,
    bottom: rgba.height,
    blendMode: CUT_BLEND_TO_PSD_BLEND[options.blendMode],
    opacity: clamp01(options.opacity),
    clipping: options.clipping,
    hidden: options.hidden,
    imageData: {
      width: rgba.width,
      height: rgba.height,
      data: new Uint8ClampedArray(rgba.data),
    },
  };
}

/**
 * 5폴더(`01 전경 연출`, `02 말풍선·대사`, `03 캐릭터 채색`, `04 배경·군중`, `05 러프 스케치`) 구조의
 * 실제 `8BPS` PSD 바이너리를 생성한다. `ag-psd`의 `readPsd`로 왕복 검증 가능한 레이어/블렌드모드/클리핑 마스크를 보존한다.
 */
export function exportCutProductionToLayeredPsd(
  input: CutLayeredPsdExportInput,
): CutLayeredPsdExportResult {
  assertCutDimensions(input.width, input.height);
  const buckets = new Map<CutPsdFolderName, Layer[]>();
  for (const folder of PSD_FOLDER_ORDER_BOTTOM_UP) buckets.set(folder, []);

  let layerCount = 0;
  if (input.backgroundRgba) {
    buckets.get(CUT_PSD_FOLDERS.backgroundCrowd)!.push(
      toPsdRasterLayer("배경", input.backgroundRgba, input.width, input.height, { blendMode: "normal", opacity: 1, clipping: false, hidden: false }),
    );
    layerCount += 1;
  }
  for (const layer of input.layers) {
    const target = buckets.get(layer.folder) ?? buckets.get(CUT_PSD_FOLDERS.characterColor)!;
    target.push(
      toPsdRasterLayer(layer.name, layer.rgba, input.width, input.height, {
        blendMode: layer.blendMode,
        opacity: layer.opacity,
        clipping: layer.clipBelow,
        hidden: !layer.visible,
      }),
    );
    layerCount += 1;
  }
  if (input.dialogueRgba) {
    buckets.get(CUT_PSD_FOLDERS.bubblesDialogue)!.push(
      toPsdRasterLayer("말풍선·대사", input.dialogueRgba, input.width, input.height, { blendMode: "normal", opacity: 1, clipping: false, hidden: false }),
    );
    layerCount += 1;
  }
  if (input.foregroundFxRgba) {
    buckets.get(CUT_PSD_FOLDERS.foregroundFx)!.push(
      toPsdRasterLayer("전경 효과", input.foregroundFxRgba, input.width, input.height, { blendMode: "screen", opacity: 0.9, clipping: false, hidden: false }),
    );
    layerCount += 1;
  }

  const children: Layer[] = PSD_FOLDER_ORDER_BOTTOM_UP.map((folderName) => ({
    name: folderName,
    blendMode: "pass through",
    opacity: 1,
    opened: true,
    children: buckets.get(folderName) ?? [],
  }));

  const psd: Psd = {
    width: input.width,
    height: input.height,
    channels: 3,
    bitsPerChannel: 8,
    children,
  };
  const buffer = writePsd(psd, { noBackground: true, generateThumbnail: false });
  return {
    buffer,
    bytes: new Uint8Array(buffer),
    folders: [...PSD_FOLDER_ORDER_BOTTOM_UP].reverse(),
    layerCount,
  };
}
