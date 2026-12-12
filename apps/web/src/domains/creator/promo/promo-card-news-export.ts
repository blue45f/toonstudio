import "../localization/creator-media-i18n";
import { assertStudioCanvasDecodedImageSize, loadPixelEditImage, studioCanvasDecodedPixelLimit } from "../canvas/studio-canvas-image-io";
import { inspectStudioUploadSourceImage, parseStudioUploadImageDimensions, STUDIO_UPLOAD_MAX_SOURCE_FILE_BYTES } from "../studio-upload-image-safety";
import { PROMO_CARD_NEWS_COVER_IMAGE, PROMO_CARD_NEWS_PRESETS, type PromoCardNewsPack, type PromoCardNewsSlide } from "./promo-card-news-bridge";
import { promoZip } from "./promo-zip";

const MAX_PNG_BYTES = 16 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;
const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;

export class PromoCardNewsExportError extends Error {
  constructor(readonly code: "invalid" | "source" | "size" | "canvas" | "encode") {
    super(`creatorMedia.cardNews.${code}`); this.name = "PromoCardNewsExportError";
  }
}

export interface PromoCardNewsPng {
  readonly blob: Blob;
  readonly filename: string;
  readonly slideNumber: number;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
  readonly textTruncated: boolean;
}

interface CardNewsSnapshot {
  readonly width: number;
  readonly height: number;
  readonly presetId: string;
  readonly workTitle: string;
  readonly brandText: string;
  readonly brandColor: string;
  readonly slides: readonly PromoCardNewsSlide[];
}

function active(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}

function text(value: string): string {
  if (typeof value !== "string" || value.length > 500) throw new PromoCardNewsExportError("invalid");
  return value;
}

/** Only current in-device raster inputs and the bundled fallback artwork are decoded. */
function source(value: string): string {
  if (value === PROMO_CARD_NEWS_COVER_IMAGE) return value;
  if (typeof value !== "string" || value.length > 14_000_000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    throw new PromoCardNewsExportError("source");
  }
  return value;
}

/** data URL의 압축 바이트와 geometry를 이미지 디코더를 열기 전에 검사한다. */
async function preflightSource(value: string, maximumPixels: number, signal?: AbortSignal): Promise<void> {
  active(signal);
  if (value === PROMO_CARD_NEWS_COVER_IMAGE) return;
  const comma = value.indexOf(",");
  const mimeType = value.slice(5, value.indexOf(";"));
  const encoded = value.slice(comma + 1);
  try {
    const binary = atob(encoded);
    if (btoa(binary) !== encoded) throw new PromoCardNewsExportError("source");
    if (binary.length > STUDIO_UPLOAD_MAX_SOURCE_FILE_BYTES) throw new PromoCardNewsExportError("size");
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const geometry = parseStudioUploadImageDimensions(bytes);
    if (geometry.pixels > maximumPixels) throw new PromoCardNewsExportError("size");
    await inspectStudioUploadSourceImage({ name: "card-news-source", type: mimeType, size: bytes.byteLength,
      arrayBuffer: async () => bytes.buffer }, maximumPixels);
  } catch (error) {
    active(signal);
    throw error instanceof PromoCardNewsExportError ? error : new PromoCardNewsExportError("source");
  }
  active(signal);
}

function snapshot(pack: PromoCardNewsPack): CardNewsSnapshot {
  const preset = PROMO_CARD_NEWS_PRESETS[pack.preset.id];
  if (!preset || pack.preset.width !== preset.width || pack.preset.height !== preset.height || pack.preset.ratio !== preset.ratio
    || !/^#[0-9a-f]{6}$/iu.test(pack.brandColor) || pack.slides.length !== 4) throw new PromoCardNewsExportError("invalid");
  const ids = new Set<number>();
  const slides = pack.slides.map((slide) => {
    if (![1, 2, 3, 4].includes(slide.slideNumber) || ids.has(slide.slideNumber)) throw new PromoCardNewsExportError("invalid");
    ids.add(slide.slideNumber);
    if (slide.sourcePanelId !== null) text(slide.sourcePanelId);
    return { ...slide, kicker: text(slide.kicker), headline: text(slide.headline), body: text(slide.body), captionLine: text(slide.captionLine),
      previewImageSrc: source(slide.previewImageSrc) };
  }).sort((a, b) => a.slideNumber - b.slideNumber);
  return { width: preset.width, height: preset.height, presetId: preset.id,
    workTitle: text(pack.workTitle), brandText: text(pack.brandText), brandColor: pack.brandColor, slides };
}

function drawText(context: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, font: number, lineHeight: number, maxLines: number, weight = 500): boolean {
  context.font = `${weight} ${font}px ${FONT}`;
  const lines: string[] = []; let line = "";
  for (const word of value.replace(/\s+/gu, " ").trim().split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= width) { line = candidate; continue; }
    if (line) { lines.push(line); line = ""; }
    for (const letter of Array.from(word)) {
      if (line && context.measureText(line + letter).width > width) { lines.push(line); line = ""; }
      line += letter;
    }
  }
  if (line) lines.push(line);
  const truncated = lines.length > maxLines;
  if (truncated) {
    let last = lines[maxLines - 1] ?? "";
    while (last && context.measureText(`${last}…`).width > width) last = Array.from(last).slice(0, -1).join("");
    lines[maxLines - 1] = `${last}…`;
  }
  lines.slice(0, maxLines).forEach((entry, index) => context.fillText(entry, x, y + index * lineHeight));
  return truncated;
}

function drawCard(context: CanvasRenderingContext2D, image: HTMLImageElement, pack: CardNewsSnapshot, slide: PromoCardNewsSlide): boolean {
  const { width, height } = pack; const margin = 60; const contentWidth = width - margin * 2;
  context.globalAlpha = 1; context.globalCompositeOperation = "source-over";
  context.fillStyle = "#10151f"; context.fillRect(0, 0, width, height);
  context.fillStyle = pack.brandColor; context.fillRect(margin, 40, contentWidth, 8);
  context.textBaseline = "top"; context.textAlign = "left"; context.fillStyle = "#f8fafc";
  let truncated = drawText(context, pack.workTitle, margin, 64, contentWidth, 30, 36, 2, 700);
  const imageY = 144; const imageHeight = height - 800;
  const scale = Math.min(contentWidth / image.naturalWidth, imageHeight / image.naturalHeight);
  const imageWidth = image.naturalWidth * scale; const drawnHeight = image.naturalHeight * scale;
  context.drawImage(image, margin + (contentWidth - imageWidth) / 2, imageY + (imageHeight - drawnHeight) / 2, imageWidth, drawnHeight);
  const textY = imageY + imageHeight + 36;
  truncated = drawText(context, slide.kicker, margin, textY, contentWidth, 24, 30, 2, 600) || truncated;
  truncated = drawText(context, slide.headline, margin, textY + 78, contentWidth, 52, 60, 3, 800) || truncated;
  context.fillStyle = "#dce5f0";
  truncated = drawText(context, slide.body, margin, textY + 276, contentWidth, 29, 38, 3) || truncated;
  context.fillStyle = "#f8fafc";
  truncated = drawText(context, slide.captionLine, margin, textY + 402, contentWidth, 25, 32, 2, 600) || truncated;
  truncated = drawText(context, pack.brandText, margin, height - 64, contentWidth - 100, 24, 30, 1, 700) || truncated;
  context.textAlign = "right"; context.fillText(`${slide.slideNumber} / 4`, width - margin, height - 64);
  return truncated;
}

function encode(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (blob: Blob | null, error?: Error) => {
      if (settled) return;
      settled = true; signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else if (!blob || blob.type !== "image/png" || blob.size === 0 || blob.size > MAX_PNG_BYTES) reject(new PromoCardNewsExportError("encode"));
      else resolve(blob);
    };
    const abort = () => finish(null, new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    try { canvas.toBlob((blob) => finish(blob), "image/png"); }
    catch { finish(null, new PromoCardNewsExportError("encode")); }
  });
}

function waitForFonts(signal?: AbortSignal): Promise<void> {
  active(signal);
  if (!document.fonts) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const abort = () => { signal?.removeEventListener("abort", abort); reject(new DOMException("Aborted", "AbortError")); };
    signal?.addEventListener("abort", abort, { once: true });
    document.fonts.ready.then(() => { signal?.removeEventListener("abort", abort); resolve(); }, () => {
      signal?.removeEventListener("abort", abort); reject(new PromoCardNewsExportError("canvas"));
    });
  });
}

async function renderSnapshot(pack: CardNewsSnapshot, slide: PromoCardNewsSlide, signal?: AbortSignal): Promise<PromoCardNewsPng> {
  active(signal); let image: HTMLImageElement | null = null; let canvas: HTMLCanvasElement | null = null;
  try {
    const maximumPixels = Math.min(studioCanvasDecodedPixelLimit(), 16_000_000);
    await preflightSource(slide.previewImageSrc, maximumPixels, signal);
    try { image = await loadPixelEditImage(slide.previewImageSrc, signal); }
    catch { active(signal); throw new PromoCardNewsExportError("source"); }
    active(signal);
    try { assertStudioCanvasDecodedImageSize(image.naturalWidth, image.naturalHeight, maximumPixels); }
    catch { throw new PromoCardNewsExportError("size"); }
    await waitForFonts(signal);
    active(signal);
    canvas = document.createElement("canvas"); canvas.width = pack.width; canvas.height = pack.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new PromoCardNewsExportError("canvas");
    const textTruncated = drawCard(context, image, pack, slide);
    const blob = await encode(canvas, signal); active(signal);
    const bytes = await blob.arrayBuffer(); active(signal);
    const header = new Uint8Array(bytes); const view = new DataView(bytes);
    if (header.length < 33 || PNG_SIGNATURE.some((byte, index) => header[index] !== byte)
      || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 || view.getUint32(16) !== pack.width || view.getUint32(20) !== pack.height) {
      throw new PromoCardNewsExportError("encode");
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)); active(signal);
    const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return { blob, filename: `card-${String(slide.slideNumber).padStart(2, "0")}-${pack.width}x${pack.height}.png`,
      slideNumber: slide.slideNumber, width: pack.width, height: pack.height, sha256, textTruncated };
  } finally {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (image) { image.onload = null; image.onerror = null; image.removeAttribute("src"); }
  }
}

export async function renderPromoCardNewsPng(pack: PromoCardNewsPack, slideNumber: number, signal?: AbortSignal): Promise<PromoCardNewsPng> {
  active(signal); const input = snapshot(pack); const slide = input.slides.find((item) => item.slideNumber === slideNumber);
  if (!slide) throw new PromoCardNewsExportError("invalid");
  return renderSnapshot(input, slide, signal);
}

export async function exportPromoCardNewsZip(pack: PromoCardNewsPack, signal?: AbortSignal, onProgress?: (completed: number) => void): Promise<{
  readonly blob: Blob; readonly filename: string; readonly cards: readonly Omit<PromoCardNewsPng, "blob">[];
}> {
  active(signal); const input = snapshot(pack); const files: Record<string, Uint8Array | string> = {};
  const cards: Omit<PromoCardNewsPng, "blob">[] = []; let bytes = 0;
  for (const slide of input.slides) {
    const rendered = await renderSnapshot(input, slide, signal); active(signal);
    bytes += rendered.blob.size;
    if (bytes > MAX_PACKAGE_BYTES) throw new PromoCardNewsExportError("size");
    files[rendered.filename] = new Uint8Array(await rendered.blob.arrayBuffer()); active(signal);
    const { blob: _blob, ...record } = rendered; cards.push(record); onProgress?.(cards.length);
  }
  files["manifest.json"] = JSON.stringify({ schemaVersion: 1, format: "toonstudio-card-news-png", presetId: input.presetId,
    workTitle: input.workTitle, brandColor: input.brandColor, brandText: input.brandText, cards,
    sourceCards: input.slides.map(({ slideNumber, sourcePanelId, kicker, headline, body, captionLine, previewImageSrc }) => ({
      slideNumber, sourcePanelId, kicker, headline, body, captionLine, bundledArtwork: previewImageSrc === PROMO_CARD_NEWS_COVER_IMAGE,
    })),
  }, null, 2);
  active(signal); const archive = promoZip(files); active(signal);
  if (archive.byteLength > MAX_PACKAGE_BYTES) throw new PromoCardNewsExportError("size");
  return { blob: new Blob([new Uint8Array(archive)], { type: "application/zip" }), filename: `card-news-${input.width}x${input.height}.zip`, cards };
}
