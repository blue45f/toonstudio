import {
  createCreatorMarketplaceAuthoringDraft,
  createCreatorMarketplaceDraftFromBrushStudio,
  type CreatorMarketplaceAuthoringDraft,
  type CreatorMarketplaceAuthoringKind,
} from "./creator-marketplace-authoring-workshop";
import type {
  CreatorMarketplaceJsonValue,
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceLicense,
  CreatorMarketplaceResourceRecord,
} from "./creator-marketplace-resource-contract";

export type MarketplacePortableBrushSanitizeMode = "publish" | "workshop";

export interface StudioMarketplaceDraftCandidate {
  readonly id: string;
  readonly kind: "brush" | "palette" | "filter";
  readonly name: string;
  readonly definition: Record<string, CreatorMarketplaceJsonValue>;
}

export interface MarketplacePortableBrushSanitizeReport {
  readonly downsampled: boolean;
  readonly dropped: boolean;
  readonly downsampledFields: readonly string[];
  readonly droppedFields: readonly string[];
  readonly strippedLocalGrainSource: boolean;
}

export interface PortableGrayscaleResampleOptions {
  readonly maxChars?: number;
  readonly sourceWidth?: number;
  readonly sourceHeight?: number;
  readonly targetSizes?: readonly number[];
}

export interface MarketplaceAuthoringDraftHandoffOptions {
  readonly resamplePicture?: MarketplacePortableBrushSanitizeOptions["resamplePicture"];
  readonly resampleTipPicture?: MarketplacePortableBrushSanitizeOptions["resampleTipPicture"];
}

export interface MarketplacePortableBrushSanitizeOptions {
  readonly mode?: MarketplacePortableBrushSanitizeMode;
  readonly onReport?: (report: MarketplacePortableBrushSanitizeReport) => void;
  readonly resamplePicture?: (
    picture: Readonly<{ width: number; height: number; data: string }>,
    maxChars: number,
  ) => Readonly<{ width: number; height: number; data: string }> | null;
  readonly resampleTipPicture?: (
    picture: Readonly<{ size: number; data: string }>,
    maxChars: number,
  ) => Readonly<{ size: number; data: string }> | null;
}

const RESOURCE_KIND_TO_AUTHORING_KIND: Readonly<
  Record<CreatorMarketplaceResourceKind, CreatorMarketplaceAuthoringKind>
> = {
  brush: "brush",
  palette: "palette",
  filter: "tone",
  template: "template",
  "3d-asset": "3d",
  "3d-preset": "3d",
  asset: "material",
};

const PORTABLE_TIP_BASE64_MAX_CHARS = 900;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/u;
const BUILTIN_PAPER_PREFIX = "paper:";
const BUILTIN_PATTERN_PREFIX = "pattern:";
export const PORTABLE_BUILTIN_PAPER_GRAIN_PREFIX = "builtin-paper--" as const;
export const PORTABLE_BUILTIN_PATTERN_GRAIN_PREFIX = "builtin-pattern--" as const;
export const CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE =
  "사용자 PNG 펜촉이 포함된 브러시는 내장 펜촉으로 바꾼 뒤 마켓에 게시해 주세요.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Portable JSON URI-scheme 정책(`^[A-Za-z][A-Za-z0-9+.-]*:`)을 통과하도록
 * 내장 질감 타일 ID의 콜론을 결정적 접두어로 인코딩한다.
 */
export function encodePortableBuiltinGrainTileId(id: string): string {
  const trimmed = id.trim();
  if (trimmed.startsWith(BUILTIN_PAPER_PREFIX)) {
    return `${PORTABLE_BUILTIN_PAPER_GRAIN_PREFIX}${trimmed.slice(BUILTIN_PAPER_PREFIX.length)}`;
  }
  if (trimmed.startsWith(BUILTIN_PATTERN_PREFIX)) {
    return `${PORTABLE_BUILTIN_PATTERN_GRAIN_PREFIX}${trimmed.slice(BUILTIN_PATTERN_PREFIX.length)}`;
  }
  return trimmed;
}

/** Portable JSON에 저장된 내장 질감 타일 ID를 Studio 런타임 형식으로 복원한다. */
export function decodePortableBuiltinGrainTileId(id: string): string {
  const trimmed = id.trim();
  if (trimmed.startsWith(PORTABLE_BUILTIN_PAPER_GRAIN_PREFIX)) {
    return `${BUILTIN_PAPER_PREFIX}${trimmed.slice(PORTABLE_BUILTIN_PAPER_GRAIN_PREFIX.length)}`;
  }
  if (trimmed.startsWith(PORTABLE_BUILTIN_PATTERN_GRAIN_PREFIX)) {
    return `${BUILTIN_PATTERN_PREFIX}${trimmed.slice(PORTABLE_BUILTIN_PATTERN_GRAIN_PREFIX.length)}`;
  }
  return trimmed;
}

function decodeStrictBase64Bytes(raw: string): Uint8Array | null {
  if (raw.length === 0 || raw.length % 4 !== 0 || !BASE64_PATTERN.test(raw)) return null;
  try {
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

function areaAverageGrayscaleGrid(
  source: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): Uint8Array {
  const output = new Uint8Array(dstWidth * dstHeight);
  const scaleX = srcWidth / dstWidth;
  const scaleY = srcHeight / dstHeight;
  for (let dstY = 0; dstY < dstHeight; dstY += 1) {
    const y0 = dstY * scaleY;
    const y1 = Math.min(srcHeight, (dstY + 1) * scaleY);
    for (let dstX = 0; dstX < dstWidth; dstX += 1) {
      const x0 = dstX * scaleX;
      const x1 = Math.min(srcWidth, (dstX + 1) * scaleX);
      let weightedSum = 0;
      let totalWeight = 0;
      for (let srcY = Math.floor(y0); srcY < y1; srcY += 1) {
        const wy = Math.min(y1, srcY + 1) - Math.max(y0, srcY);
        const rowOffset = srcY * srcWidth;
        for (let srcX = Math.floor(x0); srcX < x1; srcX += 1) {
          const wx = Math.min(x1, srcX + 1) - Math.max(x0, srcX);
          const weight = wx * wy;
          weightedSum += source[rowOffset + srcX]! * weight;
          totalWeight += weight;
        }
      }
      output[dstY * dstWidth + dstX] = totalWeight > 0
        ? Math.min(255, Math.max(0, Math.round(weightedSum / totalWeight)))
        : 0;
    }
  }
  return output;
}

function resolveRawGrayscaleGrid(
  base64: string,
  sourceWidth?: number,
  sourceHeight?: number,
): { readonly bytes: Uint8Array; readonly width: number; readonly height: number } | null {
  const cleaned = base64.replace(/^data:image\/png;base64,/iu, "").trim();
  const bytes = decodeStrictBase64Bytes(cleaned);
  if (!bytes || bytes.length === 0) return null;
  if (
    typeof sourceWidth === "number"
    && typeof sourceHeight === "number"
    && Number.isSafeInteger(sourceWidth)
    && Number.isSafeInteger(sourceHeight)
    && sourceWidth >= 8
    && sourceHeight >= 8
    && sourceWidth <= 1_024
    && sourceHeight <= 1_024
    && bytes.length === sourceWidth * sourceHeight
  ) {
    return { bytes, width: sourceWidth, height: sourceHeight };
  }
  const side = Math.round(Math.sqrt(bytes.length));
  if (side >= 8 && side <= 256 && side * side === bytes.length) {
    return { bytes, width: side, height: side };
  }
  return null;
}

function drawGrayscaleToCanvas(
  bytes: Uint8Array,
  width: number,
  height: number,
  targetSize: number,
): HTMLCanvasElement | null {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  try {
    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = width;
    srcCanvas.height = height;
    const srcCtx = srcCanvas.getContext("2d");
    if (!srcCtx || typeof srcCtx.createImageData !== "function") return null;
    const imageData = srcCtx.createImageData(width, height);
    for (let index = 0; index < bytes.length; index += 1) {
      const gray = bytes[index]!;
      const offset = index * 4;
      imageData.data[offset] = gray;
      imageData.data[offset + 1] = gray;
      imageData.data[offset + 2] = gray;
      imageData.data[offset + 3] = 255;
    }
    srcCtx.putImageData(imageData, 0, 0);

    const dstCanvas = document.createElement("canvas");
    dstCanvas.width = targetSize;
    dstCanvas.height = targetSize;
    const dstCtx = dstCanvas.getContext("2d");
    if (!dstCtx) return null;
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = "high";
    dstCtx.drawImage(srcCanvas, 0, 0, targetSize, targetSize);
    return dstCanvas;
  } catch {
    return null;
  }
}

/**
 * 브라우저 `<canvas>`를 사용해 900자를 넘는 회색조 이미지를 24×24 → 16×16 그레이스케일 PNG base64로
 * 결정적 축소한다. 캔버스를 사용할 수 없거나 축소 결과가 여전히 한도를 넘으면 null을 반환한다.
 */
export function resamplePortableGrayscalePngBase64(
  base64: string,
  options: PortableGrayscaleResampleOptions = {},
): Readonly<{ data: string; width: number; height: number }> | null {
  const maxChars = options.maxChars ?? PORTABLE_TIP_BASE64_MAX_CHARS;
  const targetSizes = options.targetSizes ?? [24, 16];
  const grid = resolveRawGrayscaleGrid(base64, options.sourceWidth, options.sourceHeight);
  if (!grid) return null;
  for (const targetSize of targetSizes) {
    if (!Number.isSafeInteger(targetSize) || targetSize < 8) continue;
    const dstCanvas = drawGrayscaleToCanvas(grid.bytes, grid.width, grid.height, targetSize);
    if (!dstCanvas || typeof dstCanvas.toDataURL !== "function") return null;
    try {
      const dataUrl = dstCanvas.toDataURL("image/png");
      if (!dataUrl.startsWith("data:image/png;base64,")) continue;
      const encoded = dataUrl.slice("data:image/png;base64,".length);
      if (encoded.length > 0 && encoded.length <= maxChars) {
        return { data: encoded, width: targetSize, height: targetSize };
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Studio 스탬프 펜촉의 raw `N×N` grayscale alphaMapBase64를 24×24 → 16×16으로 결정적 축소한다.
 * 브라우저 캔버스가 있으면 캔버스로, 없으면 동일 비율 넓이 평균으로 축소해 900자 이하를 보장한다.
 */
function resamplePortableAlphaMapBase64(
  base64: string,
  sourceSize: unknown,
  maxChars = PORTABLE_TIP_BASE64_MAX_CHARS,
): Readonly<{ alphaMapBase64: string; alphaMapSize: number }> | null {
  const parsedSize = typeof sourceSize === "number" && Number.isSafeInteger(sourceSize)
    ? sourceSize
    : undefined;
  const grid = resolveRawGrayscaleGrid(base64, parsedSize, parsedSize);
  if (!grid || grid.width !== grid.height) return null;
  for (const targetSize of [24, 16] as const) {
    let downsampled: Uint8Array | null = null;
    const dstCanvas = drawGrayscaleToCanvas(grid.bytes, grid.width, grid.height, targetSize);
    if (dstCanvas) {
      const dstCtx = dstCanvas.getContext("2d");
      if (dstCtx && typeof dstCtx.getImageData === "function") {
        try {
          const pixels = dstCtx.getImageData(0, 0, targetSize, targetSize).data;
          const gray = new Uint8Array(targetSize * targetSize);
          for (let index = 0; index < gray.length; index += 1) {
            gray[index] = pixels[index * 4]!;
          }
          downsampled = gray;
        } catch {
          downsampled = null;
        }
      }
    }
    if (!downsampled) {
      downsampled = areaAverageGrayscaleGrid(
        grid.bytes,
        grid.width,
        grid.height,
        targetSize,
        targetSize,
      );
    }
    const encoded = encodeBytesToBase64(downsampled);
    if (encoded.length <= maxChars) {
      return { alphaMapBase64: encoded, alphaMapSize: targetSize };
    }
  }
  return null;
}

interface MutableSanitizeReport {
  readonly downsampledFields: string[];
  readonly droppedFields: string[];
  strippedLocalGrainSource: boolean;
}

function sanitizeTipRecord(
  record: Record<string, unknown>,
  fieldPath: string,
  mode: MarketplacePortableBrushSanitizeMode,
  options: MarketplacePortableBrushSanitizeOptions,
  report: MutableSanitizeReport,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...record };

  if (
    typeof next.alphaMapBase64 === "string"
    && next.alphaMapBase64.length > PORTABLE_TIP_BASE64_MAX_CHARS
  ) {
    const resampledAlpha = resamplePortableAlphaMapBase64(
      next.alphaMapBase64,
      next.alphaMapSize,
      PORTABLE_TIP_BASE64_MAX_CHARS,
    );
    if (resampledAlpha) {
      next.alphaMapBase64 = resampledAlpha.alphaMapBase64;
      next.alphaMapSize = resampledAlpha.alphaMapSize;
      report.downsampledFields.push(`${fieldPath}.alphaMapBase64`);
    } else if (mode === "publish") {
      throw new Error(CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE);
    } else {
      next.alphaMapBase64 = null;
      report.droppedFields.push(`${fieldPath}.alphaMapBase64`);
    }
  }

  if (
    isRecord(next.alphaPicture)
    && typeof next.alphaPicture.data === "string"
    && next.alphaPicture.data.length > PORTABLE_TIP_BASE64_MAX_CHARS
  ) {
    const size = typeof next.alphaPicture.size === "number" && Number.isSafeInteger(next.alphaPicture.size)
      ? next.alphaPicture.size
      : 0;
    // StudioBrushTipPicture는 DCT 이진 포맷(decodeStudioBrushPicture)이므로 PNG 폴백에 넘기지 않는다.
    const resampledTip = size >= 1 && options.resampleTipPicture
      ? options.resampleTipPicture({ size, data: next.alphaPicture.data }, PORTABLE_TIP_BASE64_MAX_CHARS)
      : null;
    if (resampledTip && resampledTip.data.length <= PORTABLE_TIP_BASE64_MAX_CHARS) {
      next.alphaPicture = { size: resampledTip.size, data: resampledTip.data };
      report.downsampledFields.push(`${fieldPath}.alphaPicture`);
    } else if (mode === "publish") {
      throw new Error(CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE);
    } else {
      delete next.alphaPicture;
      report.droppedFields.push(`${fieldPath}.alphaPicture`);
    }
  }

  return next;
}

function sanitizeGrainRecord(
  grain: Record<string, unknown>,
  options: MarketplacePortableBrushSanitizeOptions,
  report: MutableSanitizeReport,
): Record<string, unknown> {
  const nextGrain: Record<string, unknown> = { ...grain };
  if ("source" in nextGrain) {
    delete nextGrain.source;
    report.strippedLocalGrainSource = true;
  }
  if (isRecord(nextGrain.tile)) {
    const tile = nextGrain.tile;
    if (tile.kind === "builtin" && typeof tile.id === "string") {
      nextGrain.tile = {
        ...tile,
        id: encodePortableBuiltinGrainTileId(tile.id),
      };
    } else if (
      tile.kind === "picture"
      && typeof tile.data === "string"
      && tile.data.length > PORTABLE_TIP_BASE64_MAX_CHARS
    ) {
      const width = typeof tile.width === "number" && Number.isSafeInteger(tile.width) ? tile.width : 0;
      const height = typeof tile.height === "number" && Number.isSafeInteger(tile.height) ? tile.height : 0;
      // StudioBrushPicture 질감 타일도 DCT 이진 포맷이므로 전용 코덱 콜백으로만 축소한다.
      const resampled = width >= 1 && height >= 1 && options.resamplePicture
        ? options.resamplePicture({ width, height, data: tile.data }, PORTABLE_TIP_BASE64_MAX_CHARS)
        : null;
      if (resampled && resampled.data.length <= PORTABLE_TIP_BASE64_MAX_CHARS) {
        nextGrain.tile = {
          kind: "picture",
          width: resampled.width,
          height: resampled.height,
          data: resampled.data,
        };
        report.downsampledFields.push("brushDynamics.grain.tile");
      } else {
        delete nextGrain.tile;
        report.droppedFields.push("brushDynamics.grain.tile");
      }
    }
  }
  return nextGrain;
}

function sanitizeBrushDynamicsForPortable(
  dynamics: Record<string, unknown>,
  mode: MarketplacePortableBrushSanitizeMode,
  options: MarketplacePortableBrushSanitizeOptions,
  report: MutableSanitizeReport,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...dynamics };
  for (const key of ["tip", "brushTip"] as const) {
    if (isRecord(next[key])) {
      next[key] = sanitizeTipRecord(next[key], `brushDynamics.${key}`, mode, options, report);
    }
  }
  if (isRecord(next.dualBrush)) {
    const cleanedDual = sanitizeTipRecord(next.dualBrush, "brushDynamics.dualBrush", mode, options, report);
    if (isRecord(cleanedDual.tip)) {
      cleanedDual.tip = sanitizeTipRecord(cleanedDual.tip, "brushDynamics.dualBrush.tip", mode, options, report);
    }
    next.dualBrush = cleanedDual;
  }
  if (Array.isArray(next.tipLayers)) {
    next.tipLayers = next.tipLayers.map((layer, index) => {
      if (!isRecord(layer)) return layer;
      const cleanedLayer = sanitizeTipRecord(layer, `brushDynamics.tipLayers[${index}]`, mode, options, report);
      if (isRecord(cleanedLayer.tip)) {
        cleanedLayer.tip = sanitizeTipRecord(
          cleanedLayer.tip,
          `brushDynamics.tipLayers[${index}].tip`,
          mode,
          options,
          report,
        );
      }
      return cleanedLayer;
    });
  }
  if (isRecord(next.grain)) {
    next.grain = sanitizeGrainRecord(next.grain, options, report);
  }
  return next;
}

export function sanitizeBrushSnapshotForMarketplacePortableWithReport(
  snapshot: Readonly<Record<string, unknown>>,
  options: MarketplacePortableBrushSanitizeOptions = {},
): Readonly<{
  snapshot: Record<string, CreatorMarketplaceJsonValue>;
  report: MarketplacePortableBrushSanitizeReport;
}> {
  const mode: MarketplacePortableBrushSanitizeMode = options.mode ?? "publish";
  const report: MutableSanitizeReport = {
    downsampledFields: [],
    droppedFields: [],
    strippedLocalGrainSource: false,
  };
  const next: Record<string, unknown> = { ...snapshot };
  if (typeof next.sourcePresetId === "string") {
    const normalized = next.sourcePresetId.trim().replaceAll(":", "--");
    if (normalized.length > 0) next.sourcePresetId = normalized;
    else delete next.sourcePresetId;
  }
  if (isRecord(next.brushDynamics)) {
    next.brushDynamics = sanitizeBrushDynamicsForPortable(next.brushDynamics, mode, options, report);
  }
  const finalReport: MarketplacePortableBrushSanitizeReport = Object.freeze({
    downsampled: report.downsampledFields.length > 0,
    dropped: report.droppedFields.length > 0,
    downsampledFields: Object.freeze([...report.downsampledFields]),
    droppedFields: Object.freeze([...report.droppedFields]),
    strippedLocalGrainSource: report.strippedLocalGrainSource,
  });
  options.onReport?.(finalReport);
  return {
    snapshot: JSON.parse(JSON.stringify(next)) as Record<string, CreatorMarketplaceJsonValue>,
    report: finalReport,
  };
}

export function sanitizeBrushSnapshotForMarketplacePortable(
  snapshot: Readonly<Record<string, unknown>>,
  options?: MarketplacePortableBrushSanitizeOptions,
): Record<string, CreatorMarketplaceJsonValue> {
  return sanitizeBrushSnapshotForMarketplacePortableWithReport(snapshot, options).snapshot;
}

export function createMarketplaceAuthoringDraftFromStudioCandidate(
  candidate: StudioMarketplaceDraftCandidate,
  options?: MarketplaceAuthoringDraftHandoffOptions,
): CreatorMarketplaceAuthoringDraft {
  if (candidate.kind === "brush") {
    const rawSnapshot = isRecord(candidate.definition.snapshot)
      ? candidate.definition.snapshot
      : candidate.definition;
    const sanitized = sanitizeBrushSnapshotForMarketplacePortable(rawSnapshot, {
      mode: "workshop",
      resamplePicture: options?.resamplePicture,
      resampleTipPicture: options?.resampleTipPicture,
    });
    const resolvedName = nonEmptyText(candidate.name)
      || nonEmptyText(sanitized.sourcePresetName)
      || nonEmptyText(sanitized.brushId)
      || "스튜디오 브러시";
    const base = createCreatorMarketplaceDraftFromBrushStudio({ ...sanitized, name: resolvedName });
    return {
      ...base,
      title: resolvedName,
      summary: `${resolvedName} 스튜디오 브러시`,
      tags: ["brush", "studio"],
      source: { ...base.source, mode: "brush-studio", name: resolvedName, studioSnapshot: sanitized },
      brush: { ...base.brush, originalSnapshot: sanitized },
      rights: { ...base.rights, license: "toonstudio-standard" },
    };
  }
  if (candidate.kind === "palette") {
    const colors = Array.isArray(candidate.definition.colors)
      ? candidate.definition.colors.filter((value): value is string => typeof value === "string")
      : [];
    const resolvedName = nonEmptyText(candidate.name) || "스튜디오 팔레트";
    const base = createCreatorMarketplaceAuthoringDraft("palette");
    return {
      ...base,
      title: resolvedName,
      summary: `${colors.length}색 스튜디오 팔레트`,
      tags: ["palette", "studio"],
      source: { mode: "studio-project", name: resolvedName, studioSnapshot: { colors } },
      technical: { colors, colorCount: colors.length },
      rights: { ...base.rights, license: "toonstudio-standard" },
    };
  }
  const engine = nonEmptyText(candidate.definition.engine) || "film-camera-style";
  const values = isRecord(candidate.definition.values) ? candidate.definition.values : {};
  const resolvedName = nonEmptyText(candidate.name) || "스튜디오 필터";
  const base = createCreatorMarketplaceAuthoringDraft("tone");
  const technical: Record<string, string | number | boolean | readonly string[]> = { filterEngine: engine };
  const strength = finiteNumber(values.strength ?? values.amount);
  if (strength !== null) technical.filterStrength = strength;
  const warmth = finiteNumber(values.warmth);
  if (warmth !== null) technical.filterWarmth = warmth;
  return {
    ...base,
    title: resolvedName,
    summary: `${resolvedName} 스튜디오 필터 프리셋`,
    tags: ["filter", "studio"],
    source: { mode: "studio-project", name: resolvedName, studioSnapshot: { engine, values } },
    technical,
    rights: { ...base.rights, license: "toonstudio-standard" },
  };
}

export function nextPatchSemVer(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/u.exec(version.trim());
  if (match) {
    const patch = Number(match[3]);
    if (Number.isInteger(patch) && patch >= 0) {
      return `${match[1]}.${match[2]}.${patch + 1}`;
    }
  }
  return "1.0.1";
}

function canonicalizeMarketplaceLicense(
  license: CreatorMarketplaceResourceLicense,
): CreatorMarketplaceResourceLicense {
  return license === "toonspectrum-standard" ? "toonstudio-standard" : license;
}

function firstPortableDefinition(
  record: CreatorMarketplaceResourceRecord,
): Record<string, CreatorMarketplaceJsonValue> | null {
  for (const entry of record.entries) {
    if (
      entry.delivery.mode === "portable-json" ||
      entry.delivery.mode === "procedural-recipe"
    ) {
      return entry.delivery.payload.definition;
    }
  }
  return null;
}

function stripKnownRuntimeRefPrefix(raw: string): string {
  for (const prefix of [
    "studio-asset:cc0/",
    "studio-3d-asset:cc0/",
    "studio-asset:",
    "studio-3d-asset:",
    "studio-bg3d-preset:",
    "studio-scene-template:",
    "cc0/",
  ]) {
    if (raw.startsWith(prefix)) return raw.slice(prefix.length);
  }
  return raw;
}

export function createMarketplaceAuthoringDraftFromPublishedRecord(
  record: CreatorMarketplaceResourceRecord,
  nextVersion?: string,
  options?: MarketplaceAuthoringDraftHandoffOptions,
): CreatorMarketplaceAuthoringDraft {
  const authoringKind = RESOURCE_KIND_TO_AUTHORING_KIND[record.kind];
  const resolvedNextVersion =
    nonEmptyText(nextVersion) || nextPatchSemVer(record.resourceVersion);
  const definition = firstPortableDefinition(record);
  const canonicalLicense = canonicalizeMarketplaceLicense(record.license);
  const publishedReleaseSnapshot = JSON.parse(
    JSON.stringify({
      kind: record.kind,
      packageId: record.packageId,
      provenance: record.provenance,
      entries: record.entries,
    }),
  ) as Record<string, CreatorMarketplaceJsonValue>;

  let base: CreatorMarketplaceAuthoringDraft;
  let studioSnapshot: Record<string, unknown> = { publishedReleaseSnapshot };
  let brushOverride: CreatorMarketplaceAuthoringDraft["brush"] | undefined;
  let technicalOverride: CreatorMarketplaceAuthoringDraft["technical"] | undefined;

  if (record.kind === "brush") {
    if (definition) {
      const rawSnapshot = isRecord(definition.snapshot) ? definition.snapshot : definition;
      const sanitized = sanitizeBrushSnapshotForMarketplacePortable(rawSnapshot, {
        mode: "workshop",
        resamplePicture: options?.resamplePicture,
        resampleTipPicture: options?.resampleTipPicture,
      });
      base = createCreatorMarketplaceDraftFromBrushStudio({
        ...sanitized,
        name: record.name,
      });
      studioSnapshot = { ...sanitized, publishedReleaseSnapshot };
      brushOverride = { ...base.brush, originalSnapshot: sanitized };
    } else {
      base = createCreatorMarketplaceAuthoringDraft("brush");
    }
  } else if (record.kind === "palette") {
    base = createCreatorMarketplaceAuthoringDraft("palette");
    if (definition) {
      const colors = Array.isArray(definition.colors)
        ? definition.colors.filter((value): value is string => typeof value === "string")
        : [];
      studioSnapshot = { colors, publishedReleaseSnapshot };
      technicalOverride = { colors, colorCount: colors.length };
    }
  } else if (record.kind === "filter") {
    base = createCreatorMarketplaceAuthoringDraft("tone");
    if (definition) {
      const engine = nonEmptyText(definition.engine) || "film-camera-style";
      const rawValues = isRecord(definition.values) ? definition.values : {};
      const values = JSON.parse(JSON.stringify(rawValues)) as Record<string, unknown>;
      studioSnapshot = { engine, values, publishedReleaseSnapshot };
      const technical: Record<string, string | number | boolean | readonly string[]> = {
        filterEngine: engine,
      };
      const strength = finiteNumber(values.strength ?? values.amount);
      if (strength !== null) technical.filterStrength = strength;
      const warmth = finiteNumber(values.warmth);
      if (warmth !== null) technical.filterWarmth = warmth;
      technicalOverride = technical;
    }
  } else {
    base = createCreatorMarketplaceAuthoringDraft(authoringKind);
    if (definition) {
      const clonedDefinition = JSON.parse(JSON.stringify(definition)) as Record<
        string,
        CreatorMarketplaceJsonValue
      >;
      studioSnapshot = { ...clonedDefinition, publishedReleaseSnapshot };
    }
    const firstEntry = record.entries[0];
    if (firstEntry?.delivery.mode === "procedural-recipe") {
      const rawRecipeId = nonEmptyText(firstEntry.delivery.payload.definition.recipeId);
      const recipeId = rawRecipeId ? stripKnownRuntimeRefPrefix(rawRecipeId) : "";
      technicalOverride = recipeId ? { recipeId } : {};
    } else if (firstEntry?.delivery.mode === "builtin-ref") {
      const stripped = stripKnownRuntimeRefPrefix(nonEmptyText(firstEntry.delivery.runtimeRef));
      if (record.kind === "template") {
        technicalOverride = stripped ? { canvasPreset: stripped } : {};
      } else {
        technicalOverride = stripped ? { recipeId: stripped } : {};
      }
    } else if (record.kind === "template" && definition) {
      const templateId = nonEmptyText(definition.templateId);
      technicalOverride = templateId ? { canvasPreset: templateId } : {};
    } else {
      technicalOverride = {};
    }
  }

  return {
    ...base,
    kind: authoringKind,
    title: record.name,
    summary: Array.from((record.description || record.name).trim()).slice(0, 140).join(""),
    description: record.description || "",
    tags: [...record.tags],
    source: {
      mode: "marketplace-update",
      name: record.name,
      sourceResourceId: record.id,
      studioSnapshot,
    },
    ...(brushOverride ? { brush: brushOverride } : {}),
    ...(technicalOverride ? { technical: technicalOverride } : {}),
    release: {
      ...base.release,
      mode: "update",
      version: resolvedNextVersion,
      previousResourceId: record.id,
      changelog: "",
      migrationNotes: "",
      breaking: false,
    },
    rights: {
      ...base.rights,
      license: canonicalLicense,
      commercialUse: canonicalLicense !== "cc-by-nc-4.0",
      redistribution:
        canonicalLicense === "cc0-1.0"
        || canonicalLicense === "cc-by-4.0"
        || canonicalLicense === "cc-by-nc-4.0",
      thirdPartyAttribution: record.attributionText ?? "",
    },
  };
}
