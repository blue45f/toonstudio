// 스튜디오 이미지 내보내기 — 배율·포맷 옵션과 긴 스트립 합성 시 캔버스 한계 가드.
// 브라우저 캔버스는 한 변이 대략 16k~32k px를 넘으면 조용히 빈 이미지를 내놓으므로
// 합성 전에 총 높이를 검사해 배율 하향 또는 분할 저장으로 우회한다.

import {
  chooseSaveFileTarget,
  forgetStoredFileHandle,
  saveBlobWithFilePicker,
  writeBlobToFileHandle,
  type FileHandleStoreLike,
  type FilePickerAcceptTypeLike,
  type FileSystemAccessWindowLike,
  type FileSystemFileHandleLike,
} from "@/shared/lib/file-system-access";

import { tagStudioRasterBlobResolution } from "../render/studio-raster-resolution-metadata";
import { getStudioResourceLeakGuard } from "../render/studio-resource-leak-guard";

import {
  appendStudioDownloadSuffix,
  createStudioDownloadFileName,
  sanitizeStudioDownloadFileName,
  studioDownloadVersionSuffix,
  type StudioDownloadVersionContext,
} from "./studio-download-file-name";
import {
  applyExportPerturbationShield,
  readStudioExportPerturbationShieldDraft,
} from "./studio-export-perturbation-shield";
import { assertExportRightsGateCleared, type ExportRightsGateInput } from "./studio-export-rights-gate";

export const EXPORT_SCALES = [1, 2, 3] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];

export type ExportFormat = "png" | "jpg" | "webp";

// 포맷 선택 UI/순회용 — type ExportFormat과 동기 유지.
export const EXPORT_FORMATS = ["png", "jpg", "webp"] as const;

export const JPEG_QUALITY = 0.92;
export const WEBP_QUALITY = 0.92;

// 주요 브라우저 공통으로 안전한 캔버스 한 변 상한(px) — Safari/Chrome 보수값.
export const MAX_CANVAS_DIM = 16384;

// Safari/WebKit가 anchor click 직후 Blob URL을 아직 읽는 동안 revoke하면 빈 파일이 될 수 있다.
export const DOWNLOAD_OBJECT_URL_REVOKE_DELAY_MS = 30_000;

export type StudioCanvasRasterMime = "image/png" | "image/jpeg" | "image/webp";

/** 브라우저가 요청 코덱 대신 다른 컨테이너를 반환했을 때의 fail-closed 오류. */
export class StudioRasterCodecUnavailableError extends Error {
  readonly requestedMime: string;
  readonly actualMime: string;
  readonly detectedMime: StudioCanvasRasterMime | null;

  constructor(input: {
    requestedMime: string;
    actualMime: string;
    detectedMime: StudioCanvasRasterMime | null;
  }) {
    super(
      `요청한 ${input.requestedMime} 코덱이 정확한 형식으로 인코딩하지 못했어요. `
      + "다른 형식으로 자동 저장하지 않았어요."
    );
    this.name = "StudioRasterCodecUnavailableError";
    this.requestedMime = input.requestedMime;
    this.actualMime = input.actualMime;
    this.detectedMime = input.detectedMime;
  }
}

function normalizeCanvasRasterMime(type: string): StudioCanvasRasterMime | null {
  const normalized = type.trim().toLowerCase();
  if (normalized === "image/png") return "image/png";
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "image/jpeg";
  if (normalized === "image/webp") return "image/webp";
  return null;
}

function asciiAt(bytes: Uint8Array, offset: number, expected: string): boolean {
  if (bytes.byteLength < offset + expected.length) return false;
  for (let index = 0; index < expected.length; index += 1) {
    if (bytes[offset + index] !== expected.charCodeAt(index)) return false;
  }
  return true;
}

/** MIME 라벨이 아니라 컨테이너 magic으로 실제 브라우저 출력 형식을 판별한다. */
export function detectStudioCanvasRasterMime(bytes: Uint8Array): StudioCanvasRasterMime | null {
  if (
    bytes.byteLength >= 8
    && bytes[0] === 0x89
    && asciiAt(bytes, 1, "PNG")
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) return "image/webp";
  return null;
}

export function exportMimeType(format: ExportFormat): string {
  if (format === "jpg") return "image/jpeg";
  if (format === "webp") return "image/webp";
  return "image/png";
}

// 포맷 표시 라벨(드롭다운 등).
export function exportFormatLabel(format: ExportFormat): string {
  if (format === "jpg") return "JPG";
  if (format === "webp") return "WebP";
  return "PNG";
}

// 손실 압축 포맷의 품질 인자 — PNG는 무손실이라 undefined(canvas.toBlob 기본).
export function exportQuality(format: ExportFormat): number | undefined {
  if (format === "jpg") return JPEG_QUALITY;
  if (format === "webp") return WEBP_QUALITY;
  return undefined;
}

// 단일 페이지 파일명 — 제목·revision·내보내기 UTC 시각으로 OS 중복 접미사를 피한다.
export function pageExportFileName(
  title: string,
  format: ExportFormat,
  transparent: boolean,
  version: StudioDownloadVersionContext = {},
): string {
  return createStudioDownloadFileName({
    title,
    fallbackTitle: "toonstudio-comic",
    suffix: appendStudioDownloadSuffix(
      transparent ? "transparent" : "",
      studioDownloadVersionSuffix(version),
    ),
    extension: format,
  });
}

// 스트립 파일명 — 분할 식별자 뒤에 같은 revision·UTC 시각을 붙여 한 작업의 산출물을 묶는다.
export function stripExportFileName(
  title: string,
  format: ExportFormat,
  part?: { index: number; total: number },
  version: StudioDownloadVersionContext = {},
): string {
  const stripSuffix = part && part.total > 1
    ? `strip-${part.index + 1}of${part.total}`
    : "strip";
  return createStudioDownloadFileName({
    title,
    fallbackTitle: "toonstudio-webtoon",
    suffix: appendStudioDownloadSuffix(
      stripSuffix,
      studioDownloadVersionSuffix(version),
    ),
    extension: format,
  });
}

// 페이지 높이 합 + 페이지 사이 간격으로 스트립 총 높이(px)를 구한다.
export function stripTotalHeight(pageHeights: number[], spacing: number, scale = 1): number {
  if (pageHeights.length === 0) return 0;
  const content = pageHeights.reduce((sum, h) => sum + h, 0);
  return Math.ceil((content + spacing * (pageHeights.length - 1)) * scale);
}

// maxDim 안에서 단일 캔버스 합성이 가능한 최대 정수 배율(1..scale). 1×도 넘치면 null.
export function maxFittingScale(
  pageHeights: number[],
  spacing: number,
  scale: number,
  maxDim = MAX_CANVAS_DIM
): number | null {
  for (let s = Math.floor(scale); s >= 1; s--) {
    if (stripTotalHeight(pageHeights, spacing, s) <= maxDim) return s;
  }
  return null;
}

// scale 배율 기준, 각 파일이 maxDim을 넘지 않도록 연속 페이지를 앞에서부터 묶는다.
// (단일 페이지가 혼자 maxDim을 넘으면 그대로 한 묶음 — 페이지 중간을 자를 수는 없다.)
export function splitPagesForExport(
  pageHeights: number[],
  spacing: number,
  scale: number,
  maxDim = MAX_CANVAS_DIM
): number[][] {
  const chunks: number[][] = [];
  let current: number[] = [];
  let currentHeight = 0;
  pageHeights.forEach((height, index) => {
    const scaled = height * scale;
    const nextHeight = current.length === 0 ? scaled : currentHeight + spacing * scale + scaled;
    if (current.length > 0 && nextHeight > maxDim) {
      chunks.push(current);
      current = [index];
      currentHeight = scaled;
    } else {
      current.push(index);
      currentHeight = nextHeight;
    }
  });
  if (current.length > 0) chunks.push(current);
  return chunks;
}

// canvas.toBlob을 Promise로 — dataURL(base64 문자열) 대비 대형 출력 메모리 절감.
//
// canvas.toBlob 은 물리 해상도를 절대 기록하지 않는다. 그래서 인쇄 지오메트리를 정한 뒤 저장한
// 파일도 인쇄소 워크플로에서는 72DPI 배치로 떨어진다. 내보내기 옵션이 해상도를 게시했을 때만
// (studio-raster-resolution-metadata) 컨테이너 태그(PNG pHYs · JPEG JFIF density)를 덧쓴다 —
// **픽셀·색은 건드리지 않으며**, 게시된 해상도가 없으면 원본 Blob 을 그대로 돌려준다.
function resolveShieldedExportCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const draft = readStudioExportPerturbationShieldDraft();
  if (!draft?.enabled || canvas.width <= 0 || canvas.height <= 0 || typeof document === "undefined") {
    return canvas;
  }
  const srcCtx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!srcCtx || typeof srcCtx.getImageData !== "function") return canvas;
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const outCtx = typeof copy.getContext === "function" ? copy.getContext("2d") : null;
  if (!outCtx || typeof outCtx.createImageData !== "function" || typeof copy.toBlob !== "function") {
    return canvas;
  }
  const img = srcCtx.getImageData(0, 0, canvas.width, canvas.height);
  const shielded = applyExportPerturbationShield(img.data, canvas.width, canvas.height, {
    intensity: draft.intensity,
    seed: draft.seed,
  });
  const outImg = outCtx.createImageData(canvas.width, canvas.height);
  outImg.data.set(shielded.pixels);
  outCtx.putImageData(outImg, 0, 0);
  return copy;
}

export interface StudioExportC2paRuntimeConfig {
  readonly enabled: boolean;
  readonly aiContributionSource: "human" | "ai-assisted" | "ai-colorize" | "text-to-image" | "generative-fill" | "ai-background" | "ai-upscale";
  readonly tdmOptOut: boolean;
  readonly episodeTitle?: string;
}

let c2paRuntimeConfig: StudioExportC2paRuntimeConfig = {
  enabled: false,
  aiContributionSource: "human",
  tdmOptOut: true,
};

export function setStudioExportC2paRuntimeConfig(next: StudioExportC2paRuntimeConfig): void {
  c2paRuntimeConfig = { ...next };
}

export function getStudioExportC2paRuntimeConfig(): StudioExportC2paRuntimeConfig {
  return c2paRuntimeConfig;
}


/**
 * 출처 표시 토글이 켜져 있으면 형식에 맞는 표준 자리로 표시를 심는다.
 * 심을 수 없는 형식·실패는 원본을 그대로 돌려준다(내보내기를 깨뜨리지 않는다).
 */
export async function embedProvenanceIntoExportBytes(
  bytes: Uint8Array,
  format: string,
): Promise<{ readonly bytes: Uint8Array; readonly embedded: boolean }> {
  if (!c2paRuntimeConfig.enabled) return { bytes, embedded: false };
  try {
    const { embedProvenanceMetadata } = await import(
      "./studio-export-provenance-embed"
    );
    const result = embedProvenanceMetadata(bytes, format, {
      episodeTitle: c2paRuntimeConfig.episodeTitle,
      aiContributionSource: c2paRuntimeConfig.aiContributionSource,
      tdmOptOut: c2paRuntimeConfig.tdmOptOut,
    });
    return { bytes: result.bytes, embedded: result.verified };
  } catch {
    return { bytes, embedded: false };
  }
}

/** Blob에 출처 표시를 심어 돌려준다. 토글이 꺼져 있거나 실패하면 원본 그대로다. */
export async function blobWithProvenance(blob: Blob, format: string): Promise<Blob> {
  if (!c2paRuntimeConfig.enabled) return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const embedded = await embedProvenanceIntoExportBytes(bytes, format);
  if (!embedded.embedded) return blob;
  const owned = new Uint8Array(embedded.bytes.byteLength);
  owned.set(embedded.bytes);
  return new Blob([owned.buffer], { type: blob.type });
}

export interface StudioCanvasMetadataEmbedStatus {
  readonly rightsBomEmbedded: boolean;
  readonly c2paEmbedded: boolean;
  readonly embedded: boolean;
  readonly warningKo: string | null;
}

export interface StudioCanvasBlobResult {
  readonly blob: Blob;
  readonly metadata: StudioCanvasMetadataEmbedStatus;
}

/** 캔버스 인코딩과 함께 보조 메타데이터(Rights BOM / C2PA) 삽입 성공 여부를 투명하게 돌려준다. */
export async function canvasToBlobWithMetadata(
  canvas: HTMLCanvasElement,
  type = "image/png",
  quality?: number,
): Promise<StudioCanvasBlobResult> {
  const requestedMime = normalizeCanvasRasterMime(type);
  if (!requestedMime) {
    throw new StudioRasterCodecUnavailableError({ requestedMime: type, actualMime: "", detectedMime: null });
  }
  const targetCanvas = resolveShieldedExportCanvas(canvas);
  const leakGuard = getStudioResourceLeakGuard();
  const shieldedCanvasId = targetCanvas !== canvas
    ? leakGuard.trackOffscreenCanvas(targetCanvas, { owner: "export:shielded-canvas", label: requestedMime })
    : null;
  let blob: Blob;
  try {
    blob = await new Promise<Blob>((resolve, reject) => {
      targetCanvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("캔버스를 이미지로 변환하지 못했어요. 배율을 낮춰 다시 시도해주세요."))),
        type,
        quality,
      );
    });
  } finally {
    if (shieldedCanvasId !== null) leakGuard.release(shieldedCanvasId);
  }
  const actualMime = normalizeCanvasRasterMime(blob.type);
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const detectedMime = detectStudioCanvasRasterMime(header);
  if (actualMime !== requestedMime || detectedMime !== requestedMime) {
    throw new StudioRasterCodecUnavailableError({ requestedMime, actualMime: blob.type, detectedMime });
  }
  const taggedBlob = await tagStudioRasterBlobResolution(blob, requestedMime);
  let rightsBomEmbedded = false;
  let c2paEmbedded = false;
  const warnings: string[] = [];
  if (requestedMime === "image/png") {
    try {
      const { embedRightsBomIntoPngBytes } = await import("./studio-unified-preflight-contract");
      const bytes = new Uint8Array(await taggedBlob.arrayBuffer());
      const embedded = embedRightsBomIntoPngBytes(bytes);
      rightsBomEmbedded = embedded.embedded;
      if (embedded.keyword !== null && !embedded.embedded) {
        warnings.push("PNG Rights BOM 청크 삽입 검증에 실패했어요.");
      }
      let workingBytes = embedded.embedded ? embedded.bytes : bytes;
      if (c2paRuntimeConfig.enabled) {
        const { injectPngC2paMetadataChunk } = await import("./studio-export-c2pa-embedder");
        const injected = injectPngC2paMetadataChunk(workingBytes, {
          episodeTitle: c2paRuntimeConfig.episodeTitle,
          aiContributionSource: c2paRuntimeConfig.aiContributionSource,
          tdmOptOut: c2paRuntimeConfig.tdmOptOut,
        });
        c2paEmbedded = injected.bytes.byteLength > workingBytes.byteLength && injected.injectedKeywords.length > 0;
        if (!c2paEmbedded) warnings.push("PNG C2PA 출처 청크를 삽입하지 못했어요.");
        workingBytes = injected.bytes;
      }
      if (rightsBomEmbedded || c2paEmbedded) {
        const owned = new Uint8Array(workingBytes.byteLength);
        owned.set(workingBytes);
        return {
          blob: new Blob([owned.buffer], { type: "image/png" }),
          metadata: { rightsBomEmbedded, c2paEmbedded, embedded: true, warningKo: warnings.length > 0 ? warnings.join(" ") : null },
        };
      }
    } catch {
      warnings.push("보조 권리·출처 메타데이터를 PNG에 심지 못했어요. 원본 이미지만 반환합니다.");
    }
  } else if (c2paRuntimeConfig.enabled) {
    const format = requestedMime === "image/jpeg" ? "jpg" : "webp";
    const bytes = new Uint8Array(await taggedBlob.arrayBuffer());
    const embedded = await embedProvenanceIntoExportBytes(bytes, format);
    c2paEmbedded = embedded.embedded;
    if (embedded.embedded) {
      const owned = new Uint8Array(embedded.bytes.byteLength);
      owned.set(embedded.bytes);
      return {
        blob: new Blob([owned.buffer], { type: requestedMime }),
        metadata: { rightsBomEmbedded: false, c2paEmbedded: true, embedded: true, warningKo: null },
      };
    }
    warnings.push("보조 출처 메타데이터를 이미지에 심지 못했어요.");
  }
  return {
    blob: taggedBlob,
    metadata: { rightsBomEmbedded, c2paEmbedded, embedded: rightsBomEmbedded || c2paEmbedded, warningKo: warnings.length > 0 ? warnings.join(" ") : null },
  };
}

export async function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = "image/png",
  quality?: number,
): Promise<Blob> {
  return (await canvasToBlobWithMetadata(canvas, type, quality)).blob;
}

/**
 * Starts one browser download with a portable file name. Blob URLs stay alive for a grace period:
 * revoking synchronously after click can race WebKit/Safari and produce a zero-byte download.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  if (
    typeof document === "undefined"
    || !document.body
    || typeof URL === "undefined"
    || typeof URL.createObjectURL !== "function"
  ) {
    throw new Error("이 환경에서는 브라우저 파일 다운로드를 시작할 수 없어요.");
  }
  const sanitizedName = sanitizeStudioDownloadFileName(filename);
  const url = URL.createObjectURL(blob);
  const leakGuard = getStudioResourceLeakGuard();
  const trackedUrlId = leakGuard.trackObjectUrl(url, {
    owner: "export:download-blob",
    label: sanitizedName,
    estimatedBytes: blob.size,
    maxLifetimeMs: DOWNLOAD_OBJECT_URL_REVOKE_DELAY_MS + 15_000,
  });
  const link = document.createElement("a");
  link.href = url;
  link.download = sanitizedName;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    globalThis.setTimeout(() => {
      leakGuard.release(trackedUrlId);
    }, DOWNLOAD_OBJECT_URL_REVOKE_DELAY_MS);
  }
}

export type StudioExportSaveOutcome = "file-handle" | "download" | "cancelled";

/**
 * 내보내기 Blob을 로컬 파일에 저장한다 — File System Access를 쓸 수 있으면
 * 저장 위치 선택(또는 이전에 저장한 핸들로 묻지 않고 덮어쓰기)으로 쓰고,
 * 못 쓰면 기존 downloadBlob 다운로드로 폴백한다.
 *
 * 주의: 파일 선택기는 사용자 제스처 안에서만 열리므로, 클릭 핸들러에서 Blob을
 * 만든 직후 곧바로 불러야 한다. 사용자가 선택을 취소하면 다운로드도 하지 않고
 * "cancelled"를 돌려준다(취소를 실패로 포장하지 않는다).
 */
export async function saveExportBlob(
  blob: Blob,
  filename: string,
  options: {
    readonly handleKey?: string;
    readonly pickerTypes?: readonly FilePickerAcceptTypeLike[];
    readonly targetWindow?: FileSystemAccessWindowLike | null;
    readonly handleStore?: FileHandleStoreLike;
    readonly rightsGate?: ExportRightsGateInput;
  } = {},
): Promise<StudioExportSaveOutcome> {
  if (options.rightsGate) assertExportRightsGateCleared(options.rightsGate);
  const outcome = await saveBlobWithFilePicker(blob, {
    suggestedName: sanitizeStudioDownloadFileName(filename),
    types: options.pickerTypes,
    handleKey: options.handleKey,
    targetWindow: options.targetWindow,
    handleStore: options.handleStore,
  });
  switch (outcome.kind) {
    case "stored-handle":
    case "picker":
      return "file-handle";
    case "cancelled":
      return "cancelled";
    default:
      downloadBlob(blob, filename);
      return "download";
  }
}

export type StudioExportSaveTarget =
  | Readonly<{ kind: "file-handle"; handle: FileSystemFileHandleLike }>
  | Readonly<{ kind: "download" }>
  | Readonly<{ kind: "cancelled" }>;

export interface StudioExportSaveOptions {
  readonly handleKey?: string;
  readonly pickerTypes?: readonly FilePickerAcceptTypeLike[];
  readonly targetWindow?: FileSystemAccessWindowLike | null;
  readonly handleStore?: FileHandleStoreLike;
}

/**
 * 저장 대상을 Blob 생성보다 먼저 확정한다 — 조립이 비싼 내보내기(대형 PSD 등)는
 * 선택기를 클릭 제스처 안에서 먼저 띄우지 않으면 브라우저가 전환 활성화를
 * 회수해 선택기를 거부한다. writeExportBlobToTarget와 쌍으로 쓴다.
 */
export async function chooseExportSaveTarget(
  filename: string,
  options: StudioExportSaveOptions = {},
): Promise<StudioExportSaveTarget> {
  const target = await chooseSaveFileTarget({
    suggestedName: sanitizeStudioDownloadFileName(filename),
    types: options.pickerTypes,
    handleKey: options.handleKey,
    targetWindow: options.targetWindow,
    handleStore: options.handleStore,
  });
  switch (target.kind) {
    case "file-handle":
      return Object.freeze({ kind: "file-handle", handle: target.handle });
    case "cancelled":
      return Object.freeze({ kind: "cancelled" });
    default:
      return Object.freeze({ kind: "download" });
  }
}

/** chooseExportSaveTarget으로 확정한 대상에 Blob을 쓴다. 쓰기 실패 시 다운로드로 폴백한다. */
export async function writeExportBlobToTarget(
  blob: Blob,
  filename: string,
  target: StudioExportSaveTarget,
  options: StudioExportSaveOptions = {},
): Promise<StudioExportSaveOutcome> {
  if (target.kind === "cancelled") return "cancelled";
  if (target.kind === "file-handle") {
    try {
      await writeBlobToFileHandle(target.handle, blob);
      return "file-handle";
    } catch {
      if (options.handleKey) {
        await (options.handleStore?.forget(options.handleKey)
          ?? forgetStoredFileHandle(options.handleKey)).catch(() => false);
      }
      downloadBlob(blob, filename);
      return "download";
    }
  }
  downloadBlob(blob, filename);
  return "download";
}

// 이미지 클립보드 복사 지원 여부 — navigator.clipboard + ClipboardItem 둘 다 필요(Firefox 등은 미지원).
export function canCopyImageToClipboard(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.clipboard &&
    typeof (globalThis as { ClipboardItem?: unknown }).ClipboardItem !== "undefined"
  );
}

// 현재 캔버스를 PNG로 클립보드에 복사 — 클립보드 이미지 포맷은 PNG가 가장 호환성이 높다.
export async function copyCanvasToClipboard(canvas: HTMLCanvasElement): Promise<void> {
  if (!canCopyImageToClipboard()) {
    throw new Error("이 브라우저는 이미지 클립보드 복사를 지원하지 않아요.");
  }
  try {
    const blob = await canvasToBlob(canvas, "image/png");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  } catch {
    throw new Error("이미지를 클립보드에 복사하지 못했어요. 다시 시도해주세요.");
  }
}

export function safeExportBaseName(title: string): string {
  return Array.from(title.trim())
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 0x20 && !"\\/:*?\"<>|".includes(character);
    })
    .join("")
    .trim()
    .slice(0, 120) || "toonstudio-comic";
}
