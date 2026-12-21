/**
 * Freedesktop OpenRaster v0.0.6 (`.ora` — Krita · GIMP · MyPaint · Inkscape · Scribus 표준)
 * 비파괴 4레이어(배경여백 · 컷패널원화 · 한글SFX · SDF말풍선) 스튜디오 상호운용 패키저 & 바이트 규격 검증기.
 *
 * OpenRaster v0.0.6 핵심 규격 준수:
 * 1) 아카이브 첫 번째 로컬 엔트리는 반드시 무압축(STORE, method=0, extraLen=0) `mimetype` 파일이며
 *    정확히 바이트 오프셋 30..38 = `"mimetype"`, 바이트 오프셋 38..54 = `"image/openraster"`(개행 없음)여야 한다.
 * 2) `stack.xml` 루트 `<image version="0.0.6" w="..." h="..." xres="300" yres="300">` 내부 `<stack>`은
 *    최상단 전경 레이어부터 최하단 배경 레이어 순서(`top-to-bottom`)로 `<layer ... composite-op="svg:src-over"/>`를 선언한다.
 * 3) 루트에 병합 프리뷰 `mergedimage.png`와 긴 변 `<= 256px` 규격의 `Thumbnails/thumbnail.png`를 수록한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  computeIEEE8023Crc32,
  encodePkzipStoreArchive,
  inspectPkzipCentralDirectory,
  type ZipArchiveInputEntry,
} from "./story-platform-submission-zip";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import {
  compositeVerticalWebtoonEpisodeStrip,
  encodeLargeRgbaToPngDataUrl,
} from "./story-vertical-webtoon-strip-compositor";

export interface OpenRasterLayerManifestItem {
  readonly name: string;
  readonly src: string;
  readonly compositeOp: string;
  readonly opacity: number;
  readonly x: number;
  readonly y: number;
}

export interface OpenRasterInspectionReport {
  readonly validMimetypeAtOffset30: boolean;
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly thumbnailWidth: number;
  readonly thumbnailHeight: number;
  readonly thumbnailFits256Spec: boolean;
  readonly layersTopToBottom: readonly OpenRasterLayerManifestItem[];
  readonly entryPaths: readonly string[];
}

function pngDataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1).trim() : dataUrl.trim();
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

function downscaleRgbaMax256(
  srcRgba: Uint8Array,
  srcW: number,
  srcH: number,
): { readonly width: number; readonly height: number; readonly rgba: Uint8Array } {
  const maxDim = Math.max(srcW, srcH, 1);
  if (maxDim <= 256) {
    return { width: srcW, height: srcH, rgba: srcRgba };
  }
  const scale = 256 / maxDim;
  const dstW = Math.max(1, Math.min(256, Math.round(srcW * scale)));
  const dstH = Math.max(1, Math.min(256, Math.round(srcH * scale)));
  const out = new Uint8Array(dstW * dstH * 4);

  for (let dy = 0; dy < dstH; dy += 1) {
    const sy = Math.min(srcH - 1, Math.floor((dy / dstH) * srcH));
    for (let dx = 0; dx < dstW; dx += 1) {
      const sx = Math.min(srcW - 1, Math.floor((dx / dstW) * srcW));
      const sp = (sy * srcW + sx) * 4;
      const dp = (dy * dstW + dx) * 4;
      out[dp] = srcRgba[sp] ?? 248;
      out[dp + 1] = srcRgba[sp + 1] ?? 249;
      out[dp + 2] = srcRgba[sp + 2] ?? 252;
      out[dp + 3] = srcRgba[sp + 3] ?? 255;
    }
  }
  return { width: dstW, height: dstH, rgba: out };
}

function escapeXmlAttr(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/**
 * 회차 세로 웹툰 원고를 비파괴 4레이어 OpenRaster v0.0.6 (`.ora`) 아카이브 바이트로 직렬화한다.
 */
export function buildEpisodeOpenRasterOraBytes(
  doc: PlotrDocumentState,
  options?: { readonly scaleFactor?: number },
): Uint8Array {
  const episode = compositeVerticalWebtoonEpisodeStrip(doc, {
    scaleFactor: options?.scaleFactor ?? 0.35,
  });
  const w = episode.widthPx;
  const h = episode.heightPx;
  const encoder = new TextEncoder();

  const bgPng = pngDataUrlToBytes(
    encodeLargeRgbaToPngDataUrl(w, h, new Uint8Array(episode.backgroundLayerRgba)),
  );
  const panelsPng = pngDataUrlToBytes(
    encodeLargeRgbaToPngDataUrl(w, h, new Uint8Array(episode.panelsLayerRgba)),
  );
  const sfxPng = pngDataUrlToBytes(
    encodeLargeRgbaToPngDataUrl(w, h, new Uint8Array(episode.sfxLayerRgba)),
  );
  const balloonsPng = pngDataUrlToBytes(
    encodeLargeRgbaToPngDataUrl(w, h, new Uint8Array(episode.balloonsLayerRgba)),
  );
  const mergedPng = pngDataUrlToBytes(episode.compositePngDataUrl);

  const thumb = downscaleRgbaMax256(episode.compositeRgba, w, h);
  const thumbPng = pngDataUrlToBytes(
    encodeLargeRgbaToPngDataUrl(thumb.width, thumb.height, thumb.rgba),
  );

  // OpenRaster stack.xml: 첫 번째 <layer>가 최상단(전경 말풍선), 마지막 <layer>가 최하단(배경 여백)
  const stackTitle = escapeXmlAttr(doc.title.trim() || "ToonStudio Episode");
  const stackXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<image version="0.0.6" w="${w}" h="${h}" xres="300" yres="300">`,
    `  <stack name="${stackTitle}" opacity="1.0" visibility="visible">`,
    `    <layer name="04_말풍선_식자레이어" src="data/03_speech_balloons.png" composite-op="svg:src-over" opacity="1.0" visibility="visible" x="0" y="0" />`,
    `    <layer name="03_효과음_타이포레이어" src="data/02_sfx_and_fx.png" composite-op="svg:src-over" opacity="1.0" visibility="visible" x="0" y="0" />`,
    `    <layer name="02_컷패널_합성원화" src="data/01_panel_artwork.png" composite-op="svg:src-over" opacity="1.0" visibility="visible" x="0" y="0" />`,
    `    <layer name="01_세로원고_배경여백" src="data/00_paper_gutter.png" composite-op="svg:src-over" opacity="1.0" visibility="visible" x="0" y="0" />`,
    `  </stack>`,
    `</image>\n`,
  ].join("\n");

  const entries: ZipArchiveInputEntry[] = [
    // 반드시 0번 엔트리 = 무압축 mimetype ("image/openraster")
    { path: "mimetype", bytes: encoder.encode("image/openraster") },
    { path: "stack.xml", bytes: encoder.encode(stackXml) },
    { path: "data/00_paper_gutter.png", bytes: bgPng },
    { path: "data/01_panel_artwork.png", bytes: panelsPng },
    { path: "data/02_sfx_and_fx.png", bytes: sfxPng },
    { path: "data/03_speech_balloons.png", bytes: balloonsPng },
    { path: "Thumbnails/thumbnail.png", bytes: thumbPng },
    { path: "mergedimage.png", bytes: mergedPng },
  ];

  return encodePkzipStoreArchive(entries);
}

function readZipEntryBytes(
  zipBytes: Uint8Array,
  localHeaderOffset: number,
  uncompressedBytes: number,
  expectedCrc32: number,
): Uint8Array {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const nameLen = view.getUint16(localHeaderOffset + 26, true);
  const extraLen = view.getUint16(localHeaderOffset + 28, true);
  const start = localHeaderOffset + 30 + nameLen + extraLen;
  const payload = zipBytes.subarray(start, start + uncompressedBytes);
  if (computeIEEE8023Crc32(payload) !== expectedCrc32) {
    throw new Error("OpenRaster 엔트리 CRC-32 손상이 감지됐어요.");
  }
  return payload;
}

function bytesToBase64DataUrl(pngBytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < pngBytes.length; i += 1) {
    bin += String.fromCharCode(pngBytes[i] ?? 0);
  }
  return `data:image/png;base64,${btoa(bin)}`;
}

/**
 * 생성된 `.ora` 바이너리가 Freedesktop OpenRaster v0.0.6 규격(바이트 오프셋 30 `mimetype`,
 * `stack.xml` 레이어 트리, `Thumbnails/thumbnail.png <= 256px`, 전체 CRC-32)을 만족하는지 감사한다.
 */
export function inspectOpenRasterArchive(oraBytes: Uint8Array): OpenRasterInspectionReport {
  const decoder = new TextDecoder();
  const headerName =oraBytes.length >= 54 ? decoder.decode(oraBytes.subarray(30, 38)) : "";
  const headerMime = oraBytes.length >= 54 ? decoder.decode(oraBytes.subarray(38, 54)) : "";
  const validMimetypeAtOffset30 = headerName === "mimetype" && headerMime === "image/openraster";

  const entries = inspectPkzipCentralDirectory(oraBytes);
  const byPath = new Map(entries.map((e) => [e.path, e]));

  const stackEntry = byPath.get("stack.xml");
  if (!stackEntry) {
    throw new Error("OpenRaster 아카이브에 필수 stack.xml이 없어요.");
  }
  const stackXml = decoder.decode(
    readZipEntryBytes(oraBytes, stackEntry.localHeaderOffset, stackEntry.uncompressedBytes, stackEntry.crc32),
  );

  const imgMatch = stackXml.match(/<image\b[^>]*\bw="(\d+)"[^>]*\bh="(\d+)"/u);
  const imageWidth = Number.parseInt(imgMatch?.[1] ?? "0", 10) || 0;
  const imageHeight = Number.parseInt(imgMatch?.[2] ?? "0", 10) || 0;

  const layersTopToBottom: OpenRasterLayerManifestItem[] = [];
  for (const m of stackXml.matchAll(/<layer\b([^>]+)\/>/gu)) {
    const attrs = m[1] ?? "";
    const attr = (key: string): string => attrs.match(new RegExp(`\\b${key}="([^"]*)"`, "u"))?.[1] ?? "";
    layersTopToBottom.push({
      name: attr("name"),
      src: attr("src"),
      compositeOp: attr("composite-op"),
      opacity: Number.parseFloat(attr("opacity") || "1"),
      x: Number.parseInt(attr("x") || "0", 10) || 0,
      y: Number.parseInt(attr("y") || "0", 10) || 0,
    });
  }

  const thumbEntry = byPath.get("Thumbnails/thumbnail.png");
  if (!thumbEntry) {
    throw new Error("OpenRaster 아카이브에 필수 Thumbnails/thumbnail.png가 없어요.");
  }
  const thumbBytes = readZipEntryBytes(
    oraBytes,
    thumbEntry.localHeaderOffset,
    thumbEntry.uncompressedBytes,
    thumbEntry.crc32,
  );
  const decodedThumb = decodePngDataUrlToRgba(bytesToBase64DataUrl(thumbBytes));
  const thumbnailWidth = decodedThumb?.width ?? 0;
  const thumbnailHeight = decodedThumb?.height ?? 0;

  return {
    validMimetypeAtOffset30,
    imageWidth,
    imageHeight,
    thumbnailWidth,
    thumbnailHeight,
    thumbnailFits256Spec:
      thumbnailWidth > 0 &&
      thumbnailHeight > 0 &&
      thumbnailWidth <= 256 &&
      thumbnailHeight <= 256,
    layersTopToBottom,
    entryPaths: entries.map((e) => e.path),
  };
}

export function triggerStoryOraDownload(filename: string, oraBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const safeBuffer = new Uint8Array(oraBytes.byteLength);
    safeBuffer.set(oraBytes);
    const blob = new Blob([safeBuffer.buffer], { type: "image/openraster" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
