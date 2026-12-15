import type { Layer, PixelData } from "ag-psd";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type {
  UnderpaintingBlendMode,
  UnderpaintingImageLike,
  UnderpaintingLayerRole,
  UnderpaintingMarkingStroke,
  UnderpaintingOutputLayer,
  UnderpaintingRunResult,
} from "./studio-underpainting-three-layer-engine";

export type UnderpaintingCanvasImageEl = Extract<El, { type: "image" }>;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32Bytes(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + (bytes[i] ?? 0)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32Bytes(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function encodeRawRgbaToPngBase64(image: UnderpaintingImageLike): string {
  const { width, height, data } = image;
  const rowStride = width * 4 + 1;
  const raw = new Uint8Array(rowStride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * rowStride] = 0;
    const srcStart = y * width * 4;
    raw.set(data.subarray(srcStart, srcStart + width * 4), y * rowStride + 1);
  }
  const chunks: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  for (let offset = 0; offset < raw.length; offset += 65535) {
    const end = Math.min(raw.length, offset + 65535);
    const len = end - offset;
    const isLast = end >= raw.length ? 1 : 0;
    const block = new Uint8Array(5 + len);
    block[0] = isLast;
    block[1] = len & 0xff;
    block[2] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    block[3] = nlen & 0xff;
    block[4] = (nlen >>> 8) & 0xff;
    block.set(raw.subarray(offset, end), 5);
    chunks.push(block);
  }
  const adler = new Uint8Array(4);
  new DataView(adler.buffer).setUint32(0, adler32Bytes(raw), false);
  chunks.push(adler);
  const idatSize = chunks.reduce((sum, part) => sum + part.length, 0);
  const idat = new Uint8Array(idatSize);
  let cursor = 0;
  for (const part of chunks) {
    idat.set(part, cursor);
    cursor += part.length;
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, buildPngChunk("IHDR", ihdr), buildPngChunk("IDAT", idat), buildPngChunk("IEND", new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let pos = 0;
  for (const part of parts) {
    png.set(part, pos);
    pos += part.length;
  }
  let binary = "";
  for (let i = 0; i < png.length; i += 0x8000) {
    binary += String.fromCharCode(...png.subarray(i, i + 0x8000));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

/** 브라우저 캔버스 우선, 테스트(jsdom) 환경은 무압축 PNG 바이너리로 안전하게 직렬화한다. */
export function encodeUnderpaintingImageToPngDataUrl(image: UnderpaintingImageLike): string {
  if (typeof document !== "undefined") {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, image.width);
      canvas.height = Math.max(1, image.height);
      const ctx = canvas.getContext("2d");
      if (ctx && typeof ImageData !== "undefined") {
        const clamped = new Uint8ClampedArray(image.data);
        ctx.putImageData(new ImageData(clamped, image.width, image.height), 0, 0);
        const url = canvas.toDataURL("image/png");
        if (url.startsWith("data:image/png")) return url;
      }
    } catch {
      // jsdom 등 2D 컨텍스트 미지원 시 아래 순수 PNG 코덱으로 폴백
    }
  }
  return encodeRawRgbaToPngBase64(image);
}

/** 3층 A~F 마킹 즉시 체험을 위한 닫힌 외곽선 데모 선화를 생성한다(투명 배경). */
export function createDefaultUnderpaintingDemoLineart(
  width = 192,
  height = 192,
): { readonly image: UnderpaintingImageLike; readonly defaultStrokes: readonly UnderpaintingMarkingStroke[] } {
  const data = new Uint8ClampedArray(width * height * 4);
  const putInk = (x: number, y: number, thickness = 2) => {
    for (let dy = -thickness; dy <= thickness; dy += 1) {
      for (let dx = -thickness; dx <= thickness; dx += 1) {
        if (dx * dx + dy * dy > thickness * thickness + 1) continue;
        const px = Math.round(x + dx);
        const py = Math.round(y + dy);
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const off = (py * width + px) * 4;
        data[off] = 28;
        data[off + 1] = 30;
        data[off + 2] = 38;
        data[off + 3] = 255;
      }
    }
  };
  const drawEllipse = (cx: number, cy: number, rx: number, ry: number) => {
    const steps = Math.max(180, Math.round((rx + ry) * 6));
    for (let i = 0; i < steps; i += 1) {
      const t = (i / steps) * Math.PI * 2;
      putInk(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, 2);
    }
  };
  const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
    const steps = Math.max(12, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      putInk(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 2);
    }
  };

  // 인물 A(상단 흉상)
  drawEllipse(width * 0.34, height * 0.30, width * 0.14, height * 0.15);
  drawEllipse(width * 0.34, height * 0.62, width * 0.18, height * 0.21);
  // 인물 B(우측 인물/소품)
  drawEllipse(width * 0.71, height * 0.35, width * 0.12, height * 0.13);
  drawEllipse(width * 0.71, height * 0.66, width * 0.15, height * 0.19);
  drawLine(width * 0.14, height * 0.85, width * 0.88, height * 0.85);

  return {
    image: { width, height, data },
    defaultStrokes: [
      { cutId: "CUT-01", label: "A", normalizedXY: [0.34, 0.30] },
      { cutId: "CUT-01", label: "A", normalizedXY: [0.34, 0.62] },
      { cutId: "CUT-01", label: "B", normalizedXY: [0.71, 0.35] },
      { cutId: "CUT-01", label: "B", normalizedXY: [0.71, 0.66] },
    ],
  };
}

export async function loadUnderpaintingImageFromSrc(
  src: string,
  maxDimension = 640,
): Promise<UnderpaintingImageLike> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("브라우저 환경에서만 이미지를 디코드할 수 있어요.");
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("선화 이미지를 불러오지 못했어요."));
    el.src = src;
  });
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, maxDimension / Math.max(natW, natH));
  const width = Math.max(16, Math.round(natW * scale));
  const height = Math.max(16, Math.round(natH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D 캔버스를 열 수 없어요.");
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return { width, height, data: new Uint8ClampedArray(imageData.data) };
}

function mapLayerRoleToStudioRole(role: UnderpaintingLayerRole): UnderpaintingCanvasImageEl["layerRole"] {
  if (role === "lineart") return "lineart";
  if (role === "shadow") return "tone";
  if (role === "highlight") return "effect";
  return "color";
}

function mapBlendToStudio(blendMode: UnderpaintingBlendMode): string {
  if (blendMode === "multiply") return "multiply";
  if (blendMode === "screen") return "screen";
  return "source-over";
}

function mapBlendToPsd(blendMode: UnderpaintingBlendMode): Layer["blendMode"] {
  if (blendMode === "multiply") return "multiply";
  if (blendMode === "screen") return "screen";
  return "normal";
}

export function buildUnderpaintingCanvasImageElements(
  result: UnderpaintingRunResult,
  pageSize: { readonly width: number; readonly height: number },
  suffix = Date.now().toString(36),
): UnderpaintingCanvasImageEl[] {
  const bottomToTop: readonly UnderpaintingOutputLayer[] = [...result.layers].reverse();
  const sample = bottomToTop[0]?.imageData;
  const imgW = Math.max(1, sample?.width ?? 512);
  const imgH = Math.max(1, sample?.height ?? 512);
  const maxW = Math.max(160, pageSize.width * 0.86);
  const maxH = Math.max(160, pageSize.height * 0.86);
  const scale = Math.min(maxW / imgW, maxH / imgH);
  const drawW = Math.round(imgW * scale);
  const drawH = Math.round(imgH * scale);
  const x = Math.round((pageSize.width - drawW) * 0.5);
  const y = Math.round((pageSize.height - drawH) * 0.5);

  return bottomToTop.map((layer) => ({
    id: `${layer.id}-${suffix}`,
    type: "image",
    name: `${result.cutId} · ${layer.label}`,
    src: encodeUnderpaintingImageToPngDataUrl(layer.imageData),
    x,
    y,
    width: drawW,
    height: drawH,
    rotation: 0,
    opacity: layer.opacity,
    blendMode: mapBlendToStudio(layer.blendMode),
    clipBelow: layer.clipping,
    locked: layer.locked,
    fillReference: layer.role === "lineart",
    layerRole: mapLayerRoleToStudioRole(layer.role),
  }));
}

export function mergeUnderpaintingLayersIntoPages(
  pages: readonly PageState[],
  currentPageId: string | undefined,
  elements: readonly UnderpaintingCanvasImageEl[],
): { readonly nextPages: PageState[]; readonly targetPageId: string; readonly insertedCount: number } {
  const targetIndex = currentPageId ? pages.findIndex((p) => p.id === currentPageId) : 0;
  const resolvedIndex = targetIndex >= 0 ? targetIndex : 0;
  if (pages.length === 0) {
    const newPage: PageState = {
      id: `page-underpaint-${Date.now().toString(36)}`,
      bg: "#ffffff",
      bgGrad: null,
      canvasH: 1350,
      elements: [...elements],
    };
    return { nextPages: [newPage], targetPageId: newPage.id, insertedCount: elements.length };
  }
  const nextPages = pages.map((page, idx) =>
    idx === resolvedIndex
      ? { ...page, elements: [...page.elements, ...elements] }
      : page,
  );
  return {
    nextPages,
    targetPageId: nextPages[resolvedIndex]!.id,
    insertedCount: elements.length,
  };
}

/** 3층 분리 레이어(Base -> Shadow -> Highlight -> Line Multiply)를 표준 PSD Blob으로 내보낸다. */
export async function exportUnderpaintingResultToPsdBlob(
  result: UnderpaintingRunResult,
): Promise<{ readonly blob: Blob; readonly filename: string; readonly layerCount: number }> {
  const { writePsd } = await import("ag-psd");
  const bottomToTop = [...result.layers].reverse();
  const baseImage = bottomToTop[0]?.imageData;
  const width = Math.max(1, baseImage?.width ?? 192);
  const height = Math.max(1, baseImage?.height ?? 192);
  const children: Layer[] = bottomToTop.map((layer) => {
    const pixelData: PixelData = {
      width: layer.imageData.width,
      height: layer.imageData.height,
      data: new Uint8ClampedArray(layer.imageData.data),
    };
    return {
      name: layer.label,
      left: 0,
      top: 0,
      opacity: layer.opacity,
      blendMode: mapBlendToPsd(layer.blendMode),
      clipping: layer.clipping,
      ...(layer.locked ? { protected: { position: true, composite: true } } : {}),
      imageData: pixelData,
    };
  });
  const buffer = writePsd(
    { width, height, children },
    { generateThumbnail: false, noBackground: true },
  );
  const safeCut = result.cutId.replace(/[^A-Za-z0-9_-]/g, "_");
  return {
    blob: new Blob([buffer], { type: "image/vnd.adobe.photoshop" }),
    filename: `${safeCut}_3layer_underpainting.psd`,
    layerCount: children.length,
  };
}
