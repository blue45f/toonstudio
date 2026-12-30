/**
 * SlimSAM 클릭 마스크 기반 소품·실루엣 역추출기 (100% 온디바이스 · ₩0).
 *
 * - 기존 `studio-onnx-slimsam-runtime.ts` 의 `segmentStudioSlimSamPoint` 를 동적 import 로 재사용한다.
 *   (약 14MB ONNX 모델과 런타임은 스튜디오 진입 그래프에 포함되지 않으며, 첫 추출 시에만 내려받는다.)
 * - 원본 이미지 4096² 픽셀 상한, 지원 MIME(PNG/JPEG/WebP), `sourceRights.confirmed === true` 를
 *   모델 로드·디코드 전에 fail-closed 로 검증한다.
 * - 추출 결과는 투명 배경 바운딩박스 크롭 PNG, SHA-256 해시, 대표 팔레트 스와치(트랙 A)로 반환하며
 *   로컬 SQLite KV(`studio-reverse-extracted-stamps`)에 저장한다.
 */

import type { StudioSlimSamContours } from "../onnx-slimsam/studio-onnx-slimsam";
import {
  createPanelImportRights,
  parsePanelImportRights,
  type PanelImportRights,
} from "../panel-detect/panel-import-rights";
import {
  extractSerialReverseAssetPalette,
  type SerialReverseAssetPaletteSwatch,
} from "../assets/serial-reverse-asset-palette";
import {
  saveSerialReverseAssetMetadata,
  type SerialReverseAssetRightsInput,
  type SerialReverseAssetWriteDatabase,
} from "../assets/serial-reverse-asset-store";
import { sha256HexPortable } from "../studio-sha256";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";

export const REVERSE_EXTRACTED_STAMPS_KV_NAMESPACE = "studio-reverse-extracted-stamps";
export const REVERSE_EXTRACTED_STAMPS_KEY = "catalog";
export const REVERSE_EXTRACTED_STAMPS_REVISION = 1 as const;
/** SlimSAM q8 인코더(약 8.9MB) + 디코더(약 4.9MB) 총 내려받기 근사 용량(MB). */
export const SLIMSAM_MODEL_APPROX_MB = 14 as const;
/** 클릭 마스크를 허용하는 원본 픽셀 상한(studio-onnx-slimsam-runtime.ts 와 동일). */
export const PROP_EXTRACTOR_MAX_SOURCE_PIXELS = 4096 * 4096;

const SUPPORTED_DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/iu;
const SHA256_PREFIX_RE = /^sha256:([0-9a-f]{64})$/iu;
const MAX_STAMPS = 120;

export type ExtractedPropRole = "serial-prop" | "pose-ref";
export type PropExtractorErrorCode =
  | "rights-not-confirmed"
  | "invalid-source"
  | "image-too-large"
  | "empty-mask"
  | "canvas-unavailable"
  | "corrupt-store";

export class PropExtractorError extends Error {
  readonly code: PropExtractorErrorCode;

  constructor(code: PropExtractorErrorCode, message: string) {
    super(message);
    this.name = "PropExtractorError";
    this.code = code;
  }
}

export interface MaskBoundingBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
}

export interface ExtractedPropResult {
  readonly stampId: string;
  readonly name: string;
  readonly role: ExtractedPropRole;
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly contentHash: `sha256:${string}`;
  readonly palette: readonly SerialReverseAssetPaletteSwatch[];
  readonly boundingBox: MaskBoundingBox;
  readonly score: number;
  readonly executionProvider: string;
  readonly sourceRights: PanelImportRights;
  readonly savedAt: number;
}

export interface ExtractPropInput {
  /** 후보는 화면에만 전달하고 저장용 스탬프에는 넣지 않는다. */
  readonly onContours?: (contours: StudioSlimSamContours) => void;
  readonly sourceDataUrl: string;
  readonly fileName?: string;
  readonly name: string;
  readonly role: ExtractedPropRole;
  readonly point: { readonly x: number; readonly y: number };
  readonly sourceRights: SerialReverseAssetRightsInput | null | undefined;
  readonly paddingPx?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (stage: "validating" | "loading-model" | "segmenting" | "cropping" | "done") => void;
  readonly now?: () => number;
}

export interface SlimSamSegmentResult {
  readonly contours?: StudioSlimSamContours;
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  readonly score: number;
  readonly executionProvider: string;
}

export interface ExtractPropDeps {
  readonly segmentPoint?: (
    source: string,
    point: { readonly x: number; readonly y: number },
    signal?: AbortSignal,
  ) => Promise<SlimSamSegmentResult>;
  readonly decodeImageRgba?: (dataUrl: string) => Promise<{
    readonly width: number;
    readonly height: number;
    readonly rgba: Uint8ClampedArray;
  }>;
  readonly encodeRgbaToPng?: (
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
  ) => Promise<{ readonly bytes: Uint8Array; readonly dataUrl: string }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * sourceRights 자기 확인을 데이터 계층에서 fail-closed 검증한다.
 * `{ ...rights, confirmed: false }` 형태로 들어와도 반드시 거부한다.
 */
export function requireConfirmedSourceRights(
  sourceRights: SerialReverseAssetRightsInput | null | undefined,
): PanelImportRights {
  if (!isRecord(sourceRights)) {
    throw new PropExtractorError(
      "rights-not-confirmed",
      "원고 권리 확인 기록이 없어 소품을 추출할 수 없어요.",
    );
  }
  if (Object.hasOwn(sourceRights, "confirmed") && sourceRights.confirmed !== true) {
    throw new PropExtractorError(
      "rights-not-confirmed",
      "직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 확인해 주세요.",
    );
  }
  const parsed = parsePanelImportRights(sourceRights);
  if (!parsed) {
    throw new PropExtractorError(
      "rights-not-confirmed",
      "권리 확인 기록 형식이 올바르지 않아 추출을 중단했어요.",
    );
  }
  return parsed;
}

export function validateSourceImageDataUrl(dataUrl: string): { readonly mimeType: string; readonly approxBytes: number } {
  const match = SUPPORTED_DATA_URL_RE.exec(dataUrl.trim());
  if (!match) {
    throw new PropExtractorError(
      "invalid-source",
      "PNG, JPEG, WebP data URL 그림만 기기 안에서 추출할 수 있어요.",
    );
  }
  const base64 = match[2] ?? "";
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return {
    mimeType: match[1]!.toLowerCase(),
    approxBytes: Math.max(0, Math.floor((base64.length * 3) / 4) - padding),
  };
}

export function validateSourceDimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new PropExtractorError("invalid-source", "원본 그림 크기를 읽지 못했어요.");
  }
  if (width * height > PROP_EXTRACTOR_MAX_SOURCE_PIXELS) {
    throw new PropExtractorError(
      "image-too-large",
      "가로×세로가 4096² 픽셀을 넘는 그림은 안전을 위해 추출하지 않아요.",
    );
  }
}

/**
 * `object-contain` 미리보기 요소의 클릭 좌표를 실제 원본 이미지 픽셀 좌표로 변환한다.
 * 레터박스 여백을 클릭하면 `null` 을 돌려줘 가장자리 픽셀 오클램핑을 막는다.
 */
export function mapObjectContainClickToSourcePoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
  sourceSize: { readonly width: number; readonly height: number },
): { readonly x: number; readonly y: number } | null {
  if (sourceSize.width <= 0 || sourceSize.height <= 0) return null;
  if (rect.width <= 0 || rect.height <= 0) {
    return {
      x: Math.round(sourceSize.width * 0.5),
      y: Math.round(sourceSize.height * 0.5),
    };
  }
  const scale = Math.min(rect.width / sourceSize.width, rect.height / sourceSize.height);
  const renderedWidth = sourceSize.width * scale;
  const renderedHeight = sourceSize.height * scale;
  const offsetX = (rect.width - renderedWidth) / 2;
  const offsetY = (rect.height - renderedHeight) / 2;
  const localX = clientX - rect.left - offsetX;
  const localY = clientY - rect.top - offsetY;
  if (localX < 0 || localX > renderedWidth || localY < 0 || localY > renderedHeight) {
    return null;
  }
  return {
    x: Math.max(0, Math.min(sourceSize.width - 1, Math.round((localX / renderedWidth) * sourceSize.width))),
    y: Math.max(0, Math.min(sourceSize.height - 1, Math.round((localY / renderedHeight) * sourceSize.height))),
  };
}

export function computeMaskBoundingBox(
  mask: Uint8Array,
  width: number,
  height: number,
  paddingPx = 4,
): MaskBoundingBox {
  if (mask.length !== width * height) {
    throw new PropExtractorError("invalid-source", "마스크 크기와 원본 그림 크기가 맞지 않아요.");
  }
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let pixelCount = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if ((mask[row + x] ?? 0) === 0) continue;
      pixelCount += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (pixelCount === 0 || maxX < minX || maxY < minY) {
    throw new PropExtractorError(
      "empty-mask",
      "선택한 위치에서 물체 영역을 찾지 못했어요. 다른 지점을 눌러 주세요.",
    );
  }
  const pad = Math.max(0, Math.floor(paddingPx));
  const paddedMinX = Math.max(0, minX - pad);
  const paddedMinY = Math.max(0, minY - pad);
  const paddedMaxX = Math.min(width - 1, maxX + pad);
  const paddedMaxY = Math.min(height - 1, maxY + pad);
  return Object.freeze({
    minX: paddedMinX,
    minY: paddedMinY,
    maxX: paddedMaxX,
    maxY: paddedMaxY,
    width: paddedMaxX - paddedMinX + 1,
    height: paddedMaxY - paddedMinY + 1,
    pixelCount,
  });
}

export function cropMaskedRgbaPixels(
  sourceRgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  mask: Uint8Array,
  box: MaskBoundingBox,
): Uint8ClampedArray {
  if (sourceRgba.length !== sourceWidth * sourceHeight * 4) {
    throw new PropExtractorError("invalid-source", "원본 RGBA 버퍼 길이가 그림 크기와 맞지 않아요.");
  }
  const out = new Uint8ClampedArray(box.width * box.height * 4);
  for (let dy = 0; dy < box.height; dy += 1) {
    const sy = box.minY + dy;
    for (let dx = 0; dx < box.width; dx += 1) {
      const sx = box.minX + dx;
      const maskIdx = sy * sourceWidth + sx;
      const maskAlpha = mask[maskIdx] ?? 0;
      if (maskAlpha === 0) continue;
      const srcOffset = maskIdx * 4;
      const dstOffset = (dy * box.width + dx) * 4;
      out[dstOffset] = sourceRgba[srcOffset] ?? 0;
      out[dstOffset + 1] = sourceRgba[srcOffset + 1] ?? 0;
      out[dstOffset + 2] = sourceRgba[srcOffset + 2] ?? 0;
      out[dstOffset + 3] = Math.round(((sourceRgba[srcOffset + 3] ?? 255) * maskAlpha) / 255);
    }
  }
  return out;
}

export async function sha256PrefixedBytes(bytes: Uint8Array): Promise<`sha256:${string}`> {
  const subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (subtle && typeof subtle.digest === "function") {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = new Uint8Array(await subtle.digest("SHA-256", copy));
    const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `sha256:${hex}`;
  }
  return `sha256:${sha256HexPortable(bytes)}`;
}

async function defaultDecodeImageRgba(dataUrl: string) {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new PropExtractorError("canvas-unavailable", "이 환경에서는 그림 픽셀을 읽을 수 없어요.");
  }
  const image = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
  if (!image) throw new PropExtractorError("invalid-source", "그림을 불러오지 못했어요.");
  validateSourceDimensions(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new PropExtractorError("canvas-unavailable", "2D 캔버스를 열지 못했어요.");
  try {
    ctx.drawImage(image, 0, 0);
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      rgba: ctx.getImageData(0, 0, image.naturalWidth, image.naturalHeight).data,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function defaultEncodeRgbaToPng(rgba: Uint8ClampedArray, width: number, height: number) {
  if (typeof document === "undefined") {
    throw new PropExtractorError("canvas-unavailable", "이 환경에서는 PNG를 인코딩할 수 없어요.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new PropExtractorError("canvas-unavailable", "PNG 인코딩 캔버스를 열지 못했어요.");
  try {
    const copy = new Uint8ClampedArray(rgba.byteLength);
    copy.set(rgba);
    ctx.putImageData(new ImageData(copy, width, height), 0, 0);
    const dataUrl = canvas.toDataURL("image/png");
    const match = SUPPORTED_DATA_URL_RE.exec(dataUrl);
    if (!match) throw new PropExtractorError("canvas-unavailable", "PNG 결과를 인코딩하지 못했어요.");
    const binary = atob(match[2]!);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { bytes, dataUrl };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * 명장면 이미지의 클릭 좌표 (x, y)에서 SlimSAM 온디바이스 모델로 물체를 추출한다.
 */
export async function extractPropWithSlimSam(
  input: ExtractPropInput,
  deps: ExtractPropDeps = {},
): Promise<ExtractedPropResult> {
  input.signal?.throwIfAborted();
  input.onProgress?.("validating");
  const sourceRights = requireConfirmedSourceRights(input.sourceRights);
  validateSourceImageDataUrl(input.sourceDataUrl);
  const decode = deps.decodeImageRgba ?? defaultDecodeImageRgba;
  const encode = deps.encodeRgbaToPng ?? defaultEncodeRgbaToPng;
  const decoded = await decode(input.sourceDataUrl);
  input.signal?.throwIfAborted();
  validateSourceDimensions(decoded.width, decoded.height);

  input.onProgress?.("loading-model");
  const segmentPoint = deps.segmentPoint ?? (async (src, point, signal) => {
    const runtime = await import("../onnx-slimsam/studio-onnx-slimsam-runtime");
    signal?.throwIfAborted();
    return runtime.segmentStudioSlimSamPoint(src, point, signal, Boolean(input.onContours));
  });

  input.onProgress?.("segmenting");
  const segmented = await segmentPoint(input.sourceDataUrl, input.point, input.signal);
  input.signal?.throwIfAborted();
  validateSourceDimensions(segmented.width, segmented.height);
  if (segmented.width !== decoded.width || segmented.height !== decoded.height) {
    throw new PropExtractorError("invalid-source", "마스크 크기와 원본 그림 크기가 달라요.");
  }

  input.onProgress?.("cropping");
  const box = computeMaskBoundingBox(segmented.mask, decoded.width, decoded.height, input.paddingPx ?? 4);
  const croppedRgba = cropMaskedRgbaPixels(decoded.rgba, decoded.width, decoded.height, segmented.mask, box);
  const palette = extractSerialReverseAssetPalette(croppedRgba, box.width, box.height);
  const png = await encode(croppedRgba, box.width, box.height);
  input.signal?.throwIfAborted();
  const contentHash = await sha256PrefixedBytes(png.bytes);
  const savedAt = Math.max(0, Math.floor((input.now ?? Date.now)()));
  const cleanName = input.name.replace(/\s+/gu, " ").trim().slice(0, 80) || "추출 소품";

  input.signal?.throwIfAborted();
  if (segmented.contours) input.onContours?.(segmented.contours);
  input.onProgress?.("done");
  return Object.freeze({
    stampId: `prop-${contentHash.slice(7, 23)}`,
    name: cleanName,
    role: input.role,
    dataUrl: png.dataUrl,
    width: box.width,
    height: box.height,
    contentHash,
    palette,
    boundingBox: box,
    score: segmented.score,
    executionProvider: segmented.executionProvider,
    sourceRights,
    savedAt,
  });
}

/** 사용자 자기 확인 체크박스와 원본 data URL 로 PanelImportRights 기록을 생성한다. */
export async function buildConfirmedPanelImportRightsForDataUrl(input: {
  readonly confirmed: boolean;
  readonly dataUrl: string;
  readonly fileName: string;
  readonly width: number;
  readonly height: number;
  readonly note?: string;
  readonly nowIso?: string;
}): Promise<PanelImportRights> {
  if (input.confirmed !== true) {
    throw new PropExtractorError(
      "rights-not-confirmed",
      "직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 확인해 주세요.",
    );
  }
  const match = SUPPORTED_DATA_URL_RE.exec(input.dataUrl.trim());
  if (!match) {
    throw new PropExtractorError("invalid-source", "PNG, JPEG, WebP 형식만 지원해요.");
  }
  const binary = atob(match[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const hash = await sha256PrefixedBytes(bytes);
  return createPanelImportRights({
    confirmed: true,
    attestedAt: input.nowIso ?? new Date().toISOString(),
    note: input.note,
    source: {
      fileName: input.fileName.trim().slice(0, 200) || "scene-source.png",
      mimeType: match[1]!.toLowerCase(),
      sizeBytes: Math.max(1, bytes.byteLength),
      width: input.width,
      height: input.height,
      sha256: hash.slice(7),
    },
  });
}

async function defaultStampStore(): Promise<StudioAsyncKeyValueStore> {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  const database = await acquireStudioLocalDatabase();
  return database.asAsyncKeyValueStore(REVERSE_EXTRACTED_STAMPS_KV_NAMESPACE);
}

function parseStampRecord(value: unknown): ExtractedPropResult | null {
  if (!isRecord(value)) return null;
  if (typeof value.stampId !== "string" || !value.stampId.trim()) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;
  if (value.role !== "serial-prop" && value.role !== "pose-ref") return null;
  if (typeof value.dataUrl !== "string" || !SUPPORTED_DATA_URL_RE.test(value.dataUrl)) return null;
  if (typeof value.contentHash !== "string" || !SHA256_PREFIX_RE.test(value.contentHash)) return null;
  if (typeof value.width !== "number" || !Number.isSafeInteger(value.width) || value.width < 1) return null;
  if (typeof value.height !== "number" || !Number.isSafeInteger(value.height) || value.height < 1) return null;
  const sourceRights = parsePanelImportRights(value.sourceRights);
  if (!sourceRights) return null;
  const palette = Array.isArray(value.palette)
    ? value.palette.filter((swatch): swatch is SerialReverseAssetPaletteSwatch => (
        isRecord(swatch) && typeof swatch.hex === "string" && /^#[0-9a-f]{6}$/iu.test(swatch.hex)
        && typeof swatch.count === "number" && typeof swatch.ratio === "number"
      ))
    : [];
  const box = isRecord(value.boundingBox) ? value.boundingBox : null;
  if (!box || typeof box.minX !== "number" || typeof box.minY !== "number" || typeof box.maxX !== "number" || typeof box.maxY !== "number") {
    return null;
  }
  return Object.freeze({
    stampId: value.stampId,
    name: value.name,
    role: value.role,
    dataUrl: value.dataUrl,
    width: value.width,
    height: value.height,
    contentHash: value.contentHash as `sha256:${string}`,
    palette: Object.freeze(palette),
    boundingBox: Object.freeze({
      minX: box.minX,
      minY: box.minY,
      maxX: box.maxX,
      maxY: box.maxY,
      width: value.width,
      height: value.height,
      pixelCount: typeof box.pixelCount === "number" ? box.pixelCount : 0,
    }),
    score: typeof value.score === "number" && Number.isFinite(value.score) ? value.score : 0,
    executionProvider: typeof value.executionProvider === "string" ? value.executionProvider : "wasm",
    sourceRights,
    savedAt: typeof value.savedAt === "number" && Number.isSafeInteger(value.savedAt) ? value.savedAt : 0,
  });
}

async function loadStampList(store: StudioAsyncKeyValueStore): Promise<ExtractedPropResult[]> {
  const raw = await store.get(REVERSE_EXTRACTED_STAMPS_KEY);
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new PropExtractorError("corrupt-store", `추출 스탬프 저장소를 읽지 못했어요: ${(error as Error).message}`);
  }
  if (!isRecord(parsed) || parsed.revision !== REVERSE_EXTRACTED_STAMPS_REVISION || !Array.isArray(parsed.records)) {
    throw new PropExtractorError("corrupt-store", "추출 스탬프 저장소 형식이 올바르지 않아요.");
  }
  const items: ExtractedPropResult[] = [];
  for (const row of parsed.records) {
    const valid = parseStampRecord(row);
    if (!valid) throw new PropExtractorError("corrupt-store", "저장된 스탬프 항목 중 검증에 실패한 항목이 있어요.");
    items.push(valid);
  }
  return items;
}

export async function listExtractedPropStamps(
  store?: StudioAsyncKeyValueStore,
): Promise<readonly ExtractedPropResult[]> {
  const target = store ?? (await defaultStampStore());
  const list = await loadStampList(target);
  return Object.freeze([...list].sort((a, b) => b.savedAt - a.savedAt || a.stampId.localeCompare(b.stampId)));
}

export async function saveExtractedPropStamp(
  result: ExtractedPropResult,
  options: { readonly store?: StudioAsyncKeyValueStore; readonly serialStore?: SerialReverseAssetWriteDatabase; readonly syncSerialStore?: boolean } = {},
): Promise<ExtractedPropResult> {
  requireConfirmedSourceRights(result.sourceRights);
  validateSourceImageDataUrl(result.dataUrl);
  if (!SHA256_PREFIX_RE.test(result.contentHash)) {
    throw new PropExtractorError("invalid-source", "추출 스탬프의 SHA-256 해시가 올바르지 않아요.");
  }
  const target = options.store ?? (await defaultStampStore());
  const existing = await loadStampList(target);
  const next = existing
    .filter((item) => item.stampId !== result.stampId)
    .concat(result)
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, MAX_STAMPS);
  await target.set(
    REVERSE_EXTRACTED_STAMPS_KEY,
    JSON.stringify({ revision: REVERSE_EXTRACTED_STAMPS_REVISION, records: next }),
  );
  if (options.syncSerialStore !== false && result.role === "serial-prop") {
    await saveSerialReverseAssetMetadata(extractedSerialPropInput(result), options.serialStore);
  }
  return result;
}

/** Restore only an absent sidecar for a locally retained, byte-verified prop stamp. */
export async function recoverExtractedSerialPropMetadata(
  stampId: string,
  contentHash: string,
  options: { readonly store?: StudioAsyncKeyValueStore; readonly serialStore?: SerialReverseAssetWriteDatabase } = {},
) {
  const stamp = (await listExtractedPropStamps(options.store)).find(
    (item) => item.stampId === stampId && item.contentHash === contentHash && item.role === "serial-prop",
  );
  if (!stamp || stamp.stampId !== `prop-${stamp.contentHash.slice(7, 23)}`) {
    throw new PropExtractorError("invalid-source", "등록하려는 로컬 스탬프의 원본을 확인하지 못했어요.");
  }
  validateSourceDimensions(stamp.width, stamp.height);
  const match = SUPPORTED_DATA_URL_RE.exec(stamp.dataUrl);
  if (!match) throw new PropExtractorError("invalid-source", "저장된 이미지 형식을 확인하지 못했어요.");
  const binary = atob(match[2]!);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (await sha256PrefixedBytes(bytes) !== stamp.contentHash) {
    throw new PropExtractorError("invalid-source", "저장된 이미지와 원본 해시가 달라 등록하지 않았어요.");
  }
  return saveSerialReverseAssetMetadata(extractedSerialPropInput(stamp), options.serialStore, { insertOnly: true });
}

function extractedSerialPropInput(result: ExtractedPropResult) {
  return {
    assetId: result.stampId,
    contentHash: result.contentHash,
    name: result.name,
    role: "serial-prop" as const,
    tags: ["slimsam-stamp"],
    palette: result.palette.map((swatch) => swatch.hex),
    sourceRights: result.sourceRights,
    now: () => result.savedAt,
  };
}

export async function deleteExtractedPropStamp(
  stampId: string,
  store?: StudioAsyncKeyValueStore,
): Promise<boolean> {
  const target = store ?? (await defaultStampStore());
  const existing = await loadStampList(target);
  const next = existing.filter((item) => item.stampId !== stampId);
  if (next.length === existing.length) return false;
  await target.set(
    REVERSE_EXTRACTED_STAMPS_KEY,
    JSON.stringify({ revision: REVERSE_EXTRACTED_STAMPS_REVISION, records: next }),
  );
  return true;
}
