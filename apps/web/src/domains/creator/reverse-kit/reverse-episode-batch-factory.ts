/**
 * 회차 세로 스크롤 이미지 일괄 컷 분해 · 64비트 dHash 시각 군집화 · 반복 로케이션/배경 역자산 일괄 저장 공장.
 *
 * - 기존 `loadPanelSourceImage` + `detectPanelsInBackground` (`../panel-detect/`)를 재사용하며
 *   `createPanelImportRights({ confirmed: true, ... })` 로 fail-closed 권리 확인을 강제한다.
 * - 각 컷을 PNG data URL로 크롭해 대표 팔레트(hex), 64비트 지각 해시(dHash), 카메라 투시 추정을 계산하고
 *   해밍 거리 `<= 10` 인 유사 컷을 반복 로케이션 후보로 묶어 한 번에 저장한다.
 */

import type { StudioAssetSaveInput, StudioAssetWithContentHash } from "../assets/asset-library";
import { extractSerialReverseAssetPaletteHexes } from "../assets/serial-reverse-asset-palette";
import {
  panelImportRightsToStudioAssetRights,
  saveSerialReverseAssetMetadata,
  type SerialReverseAssetMetadata,
  type SerialReverseAssetRole,
  type SerialReverseAssetWriteDatabase,
} from "../assets/serial-reverse-asset-store";
import { detectPanelsInBackground } from "../panel-detect/panel-detect-client";
import type {
  PanelDetectRaster,
  PanelDetectResult,
  PanelDetectSensitivity,
  PanelReadingOrder,
  PanelRect,
} from "../panel-detect/panel-detect-types";
import {
  createPanelImportRights,
  type PanelImportRights,
} from "../panel-detect/panel-import-rights";
import {
  loadPanelSourceImage,
  type PanelSourceImage,
} from "../panel-detect/panel-source-image";
import {
  upsertRecurringLocation,
  type RecurringLocationRecord,
  type RecurringLocationStore,
} from "./recurring-location-bank-store";
import {
  estimateBackgroundCameraPerspective,
  type BackgroundPerspectiveEstimate,
} from "./reverse-perspective-estimator";
import {
  PropExtractorError,
  requireConfirmedSourceRights,
  sha256PrefixedBytes,
} from "./slimsam-prop-extractor";

export const DEFAULT_CUT_CLUSTER_HAMMING_THRESHOLD = 10;
const HEX_64_RE = /^(?:0x)?[0-9a-f]{1,16}$/iu;
const PNG_DATA_URL_RE = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/iu;

export interface CroppedCutImage {
  readonly dataUrl: string;
  readonly bytes: Uint8Array;
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface DecomposedEpisodeCut {
  readonly cutId: string;
  readonly panelId: string;
  readonly order: number;
  readonly rect: PanelRect;
  readonly width: number;
  readonly height: number;
  readonly confidence: number;
  readonly dataUrl: string;
  readonly contentHash: `sha256:${string}`;
  readonly paletteHex: readonly string[];
  /** 16자리 소문자 hex 로 직렬화된 64비트 지각 차이 해시(dHash). */
  readonly dHash: string;
  readonly cameraEstimate: BackgroundPerspectiveEstimate;
}

export interface EpisodeCutLocationCluster {
  readonly clusterId: string;
  readonly suggestedNameKo: string;
  readonly cutIds: readonly string[];
  readonly cutOrders: readonly number[];
  readonly representativeCutId: string;
  readonly representativeDataUrl: string;
  readonly paletteHex: readonly string[];
  readonly cameraEstimate: BackgroundPerspectiveEstimate;
  readonly isRecurring: boolean;
}

export interface DecomposeEpisodeInput {
  readonly file: File;
  readonly confirmedRights: boolean;
  readonly episodeNumber: number;
  readonly episodeLabel?: string;
  readonly rightsNote?: string;
  readonly readingOrder?: PanelReadingOrder;
  readonly sensitivity?: PanelDetectSensitivity;
  readonly maxHammingDistance?: number;
  readonly signal?: AbortSignal;
  readonly nowIso?: string;
  readonly onProgress?: (stage: "validating" | "loading" | "detecting" | "cropping" | "clustering" | "done") => void;
}

export interface EpisodeBatchFactoryDeps {
  readonly loadSource?: (file: File, signal?: AbortSignal) => Promise<PanelSourceImage>;
  readonly detectPanels?: (raster: PanelDetectRaster, signal?: AbortSignal) => Promise<PanelDetectResult>;
  readonly cropCutToPng?: (raster: PanelDetectRaster, rect: PanelRect) => Promise<CroppedCutImage>;
}

export interface DecomposeEpisodeResult {
  readonly episodeNumber: number;
  readonly episodeLabel: string;
  readonly sourceFileName: string;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly sourceRights: PanelImportRights;
  readonly cuts: readonly DecomposedEpisodeCut[];
  readonly clusters: readonly EpisodeCutLocationCluster[];
  readonly detectionWarnings: readonly string[];
}

export interface BatchSaveEpisodeSelection {
  readonly episodeNumber: number;
  readonly episodeLabel?: string;
  readonly sourceRights: PanelImportRights & { readonly confirmed?: boolean };
  readonly selectedCuts: readonly {
    readonly cut: DecomposedEpisodeCut;
    readonly name?: string;
    readonly role?: SerialReverseAssetRole;
    readonly tags?: readonly string[];
  }[];
  readonly selectedClusters: readonly {
    readonly cluster: EpisodeCutLocationCluster;
    readonly nameKo: string;
    readonly lightingNote?: string;
  }[];
  readonly now?: () => number;
}

export interface BatchSaveEpisodeResult {
  readonly savedAssets: readonly SerialReverseAssetMetadata[];
  readonly savedLocations: readonly RecurringLocationRecord[];
}

/**
 * 9×8 영역 평균 그레이스케일 그리드에서 64비트 차이 해시(dHash)를 16자리 16진 문자열로 계산한다.
 */
export function computePerceptualDHash(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): string {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    return "0000000000000000";
  }
  if (rgba.length < width * height * 4) {
    return "0000000000000000";
  }
  const cols = 9;
  const rows = 8;
  const grid = new Float64Array(cols * rows);
  for (let gy = 0; gy < rows; gy += 1) {
    const y0 = Math.floor((gy * height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / rows));
    for (let gx = 0; gx < cols; gx += 1) {
      const x0 = Math.floor((gx * width) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / cols));
      let lumaSum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        const rowOffset = y * width;
        for (let x = x0; x < x1; x += 1) {
          const offset = (rowOffset + x) * 4;
          const r = rgba[offset] ?? 0;
          const g = rgba[offset + 1] ?? 0;
          const b = rgba[offset + 2] ?? 0;
          lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
          count += 1;
        }
      }
      grid[gy * cols + gx] = count > 0 ? lumaSum / count : 0;
    }
  }

  const zero = BigInt(0);
  const one = BigInt(1);
  let hash = zero;
  for (let gy = 0; gy < rows; gy += 1) {
    const rowBase = gy * cols;
    for (let gx = 0; gx < 8; gx += 1) {
      hash <<= one;
      if (grid[rowBase + gx]! > grid[rowBase + gx + 1]!) {
        hash |= one;
      }
    }
  }
  return hash.toString(16).padStart(16, "0");
}

function parseHash64(value: string | bigint): bigint {
  if (typeof value === "bigint") {
    return BigInt.asUintN(64, value);
  }
  const cleaned = value.trim();
  if (!HEX_64_RE.test(cleaned)) {
    throw new Error(`유효하지 않은 64비트 dHash 값이에요: ${value}`);
  }
  return BigInt.asUintN(64, BigInt(cleaned.startsWith("0x") || cleaned.startsWith("0X") ? cleaned : `0x${cleaned}`));
}

/** 두 64비트 dHash 간의 해밍 거리(0~64)를 반환한다. */
export function hammingDistance64(left: string | bigint, right: string | bigint): number {
  const zero = BigInt(0);
  const one = BigInt(1);
  let diff = parseHash64(left) ^ parseHash64(right);
  let distance = 0;
  while (diff !== zero) {
    diff &= diff - one;
    distance += 1;
  }
  return distance;
}

/**
 * 시각적으로 유사한 컷(`hammingDistance64 <= maxHammingDistance`)을 반복 로케이션 후보로 군집화한다.
 */
export function clusterSimilarEpisodeCuts(
  cuts: readonly DecomposedEpisodeCut[],
  maxHammingDistance = DEFAULT_CUT_CLUSTER_HAMMING_THRESHOLD,
): readonly EpisodeCutLocationCluster[] {
  const threshold = Math.max(0, Math.min(64, Math.floor(maxHammingDistance)));
  const groups: DecomposedEpisodeCut[][] = [];

  for (const cut of cuts) {
    let bestGroup: DecomposedEpisodeCut[] | null = null;
    let bestDistance = threshold + 1;
    for (const group of groups) {
      const representative = group[0]!;
      const distance = hammingDistance64(representative.dHash, cut.dHash);
      if (distance <= threshold && distance < bestDistance) {
        bestDistance = distance;
        bestGroup = group;
      }
    }
    if (bestGroup) {
      bestGroup.push(cut);
    } else {
      groups.push([cut]);
    }
  }

  // 반복 등장 컷이 많은 후보를 먼저 배치한다.
  groups.sort((a, b) => b.length - a.length || a[0]!.order - b[0]!.order);

  return Object.freeze(
    groups.map((members, index) => {
      const representative = members[0]!;
      const paletteSet = new Set<string>();
      for (const member of members) {
        for (const hex of member.paletteHex) {
          paletteSet.add(hex);
          if (paletteSet.size >= 6) break;
        }
        if (paletteSet.size >= 6) break;
      }
      const isRecurring = members.length >= 2;
      return Object.freeze({
        clusterId: `cluster-${index + 1}`,
        suggestedNameKo: isRecurring
          ? `반복 장소 후보 ${index + 1}`
          : `장면 배경 ${representative.order}컷`,
        cutIds: Object.freeze(members.map((m) => m.cutId)),
        cutOrders: Object.freeze(members.map((m) => m.order)),
        representativeCutId: representative.cutId,
        representativeDataUrl: representative.dataUrl,
        paletteHex: Object.freeze([...paletteSet]),
        cameraEstimate: representative.cameraEstimate,
        isRecurring,
      });
    }),
  );
}

export function extractSubRasterRgba(
  raster: PanelDetectRaster,
  rect: PanelRect,
): { readonly rgba: Uint8ClampedArray; readonly width: number; readonly height: number } {
  const x0 = Math.max(0, Math.min(raster.width - 1, Math.floor(rect.x)));
  const y0 = Math.max(0, Math.min(raster.height - 1, Math.floor(rect.y)));
  const x1 = Math.max(x0 + 1, Math.min(raster.width, Math.ceil(rect.x + rect.width)));
  const y1 = Math.max(y0 + 1, Math.min(raster.height, Math.ceil(rect.y + rect.height)));
  const width = x1 - x0;
  const height = y1 - y0;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let dy = 0; dy < height; dy += 1) {
    const srcRow = (y0 + dy) * raster.width;
    const dstRow = dy * width;
    for (let dx = 0; dx < width; dx += 1) {
      const srcOffset = (srcRow + x0 + dx) * 4;
      const dstOffset = (dstRow + dx) * 4;
      rgba[dstOffset] = raster.data[srcOffset] ?? 0;
      rgba[dstOffset + 1] = raster.data[srcOffset + 1] ?? 0;
      rgba[dstOffset + 2] = raster.data[srcOffset + 2] ?? 0;
      rgba[dstOffset + 3] = raster.data[srcOffset + 3] ?? 255;
    }
  }
  return { rgba, width, height };
}

async function defaultCropCutToPng(
  raster: PanelDetectRaster,
  rect: PanelRect,
): Promise<CroppedCutImage> {
  if (typeof document === "undefined") {
    throw new PropExtractorError("canvas-unavailable", "이 환경에서는 컷 PNG를 인코딩할 수 없어요.");
  }
  const { rgba, width, height } = extractSubRasterRgba(raster, rect);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new PropExtractorError("canvas-unavailable", "컷 크롭용 2D 캔버스를 열지 못했어요.");
  }
  try {
    const copy = new Uint8ClampedArray(rgba.byteLength);
    copy.set(rgba);
    ctx.putImageData(new ImageData(copy, width, height), 0, 0);
    const dataUrl = canvas.toDataURL("image/png");
    const match = PNG_DATA_URL_RE.exec(dataUrl);
    if (!match) {
      throw new PropExtractorError("canvas-unavailable", "컷 PNG 인코딩에 실패했어요.");
    }
    const binary = atob(match[1]!);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { dataUrl, bytes, rgba, width, height };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * 세로 스크롤 웹툰 회차 이미지를 권리 확인 후 컷 단위로 자동 분해하고 반복 장소를 군집화한다.
 */
export async function decomposeEpisodeToCuts(
  input: DecomposeEpisodeInput,
  deps: EpisodeBatchFactoryDeps = {},
): Promise<DecomposeEpisodeResult> {
  input.onProgress?.("validating");
  if (input.confirmedRights !== true) {
    throw new PropExtractorError(
      "rights-not-confirmed",
      "직접 권리를 보유하거나 이용 허락을 받은 회차 원고인지 먼저 확인해 주세요.",
    );
  }
  if (!Number.isSafeInteger(input.episodeNumber) || input.episodeNumber < 1 || input.episodeNumber > 10_000) {
    throw new Error("회차 번호는 1 이상의 정수로 입력해 주세요.");
  }
  if (input.signal?.aborted) {
    throw new Error("회차 분해를 취소했어요.");
  }

  const episodeLabel = input.episodeLabel?.trim() || `${input.episodeNumber}화`;
  input.onProgress?.("loading");
  const loadSource = deps.loadSource ?? ((file, signal) => loadPanelSourceImage(file, { signal }));
  const source = await loadSource(input.file, input.signal);

  try {
    const sourceRights = createPanelImportRights({
      confirmed: true,
      attestedAt: input.nowIso ?? new Date().toISOString(),
      note: input.rightsNote?.trim() || `${episodeLabel} 회차 일괄 분해 자기 확인`,
      source: source.receipt(),
    });

    const raster = await source.readRaster(input.signal);
    input.onProgress?.("detecting");
    const detectPanels = deps.detectPanels ?? ((r, signal) => detectPanelsInBackground(r, {
      readingOrder: input.readingOrder ?? "webtoon",
      sensitivity: input.sensitivity ?? "normal",
      signal,
    }));
    const detection = await detectPanels(raster, input.signal);
    if (detection.panels.length === 0) {
      throw new Error("회차 이미지에서 분리할 컷을 찾지 못했어요. 여백 민감도를 조절해 다시 시도해 주세요.");
    }

    input.onProgress?.("cropping");
    const cropCut = deps.cropCutToPng ?? defaultCropCutToPng;
    const orderedPanels = [...detection.panels].sort((a, b) => a.order - b.order);
    const cuts: DecomposedEpisodeCut[] = [];
    for (const panel of orderedPanels) {
      if (input.signal?.aborted) throw new Error("회차 분해를 취소했어요.");
      const cropped = await cropCut(raster, {
        x: panel.x,
        y: panel.y,
        width: panel.width,
        height: panel.height,
      });
      const contentHash = await sha256PrefixedBytes(cropped.bytes);
      const paletteHex = extractSerialReverseAssetPaletteHexes(
        cropped.rgba,
        cropped.width,
        cropped.height,
      );
      const dHash = computePerceptualDHash(cropped.rgba, cropped.width, cropped.height);
      const cameraEstimate = estimateBackgroundCameraPerspective(
        cropped.rgba,
        cropped.width,
        cropped.height,
      );
      cuts.push(Object.freeze({
        cutId: `ep${input.episodeNumber}-cut-${String(panel.order).padStart(2, "0")}-${contentHash.slice(7, 15)}`,
        panelId: panel.id,
        order: panel.order,
        rect: Object.freeze({ x: panel.x, y: panel.y, width: panel.width, height: panel.height }),
        width: cropped.width,
        height: cropped.height,
        confidence: panel.confidence,
        dataUrl: cropped.dataUrl,
        contentHash,
        paletteHex,
        dHash,
        cameraEstimate,
      }));
    }

    input.onProgress?.("clustering");
    const clusters = clusterSimilarEpisodeCuts(
      cuts,
      input.maxHammingDistance ?? DEFAULT_CUT_CLUSTER_HAMMING_THRESHOLD,
    );

    input.onProgress?.("done");
    return Object.freeze({
      episodeNumber: input.episodeNumber,
      episodeLabel,
      sourceFileName: source.fileName,
      sourceWidth: source.width,
      sourceHeight: source.height,
      sourceRights,
      cuts: Object.freeze(cuts),
      clusters,
      detectionWarnings: Object.freeze([...detection.warnings]),
    });
  } finally {
    source.dispose();
  }
}

/**
 * 선택한 컷들과 반복 로케이션 후보를 `serial-reverse-asset-store` 와
 * `recurring-location-bank-store` 에 한 번에 저장한다.
 */
export async function batchSaveEpisodeReverseAssets(
  selection: BatchSaveEpisodeSelection,
  stores: {
    readonly serialStore?: SerialReverseAssetWriteDatabase;
    readonly locationStore?: RecurringLocationStore;
    readonly saveAsset?: (input: StudioAssetSaveInput) => Promise<StudioAssetWithContentHash>;
  } = {},
): Promise<BatchSaveEpisodeResult> {
  const confirmedRights = requireConfirmedSourceRights(selection.sourceRights);
  const episodeLabel = selection.episodeLabel?.trim() || `${selection.episodeNumber}화`;
  const persistAsset = stores.saveAsset
    ?? (await import("../assets/asset-library")).saveAsset;
  const assetRights = panelImportRightsToStudioAssetRights(confirmedRights);
  const savedAssets: SerialReverseAssetMetadata[] = [];
  const savedAssetIdByCutId = new Map<string, string>();

  for (const item of selection.selectedCuts) {
    const assetName = item.name?.trim() || `${episodeLabel} ${item.cut.order}컷 배경`;
    const role: SerialReverseAssetRole = item.role ?? "serial-bg";
    const storedAsset = await persistAsset({
      name: assetName,
      dataUrl: item.cut.dataUrl,
      width: item.cut.width,
      height: item.cut.height,
      kind: role,
      rights: assetRights,
    });
    const saved = await saveSerialReverseAssetMetadata(
      {
        assetId: storedAsset.id,
        contentHash: storedAsset.contentHash,
        name: assetName,
        role,
        episode: episodeLabel,
        tags: item.tags ?? [episodeLabel, `컷-${item.cut.order}`, item.cut.cameraEstimate.perspectiveKind],
        palette: item.cut.paletteHex,
        sourceRights: confirmedRights,
        now: selection.now,
      },
      stores.serialStore,
    );
    savedAssets.push(saved);
    savedAssetIdByCutId.set(item.cut.cutId, saved.assetId);
  }

  const savedLocations: RecurringLocationRecord[] = [];
  for (const entry of selection.selectedClusters) {
    const nameKo = entry.nameKo.trim() || entry.cluster.suggestedNameKo;
    // 자산 저장소에 실제 등록한 컷만 연결한다. 선택하지 않은 컷도 출현 횟수에는 남긴다.
    const linkedBgIds = entry.cluster.cutIds
      .flatMap((cutId) => {
        const assetId = savedAssetIdByCutId.get(cutId);
        return assetId ? [assetId] : [];
      });
    const savedLoc = await upsertRecurringLocation(
      {
        nameKo,
        appearances: [selection.episodeNumber],
        appearanceCount: Math.max(1, entry.cluster.cutIds.length),
        basis: "measured",
        bgAssetIds: linkedBgIds,
        paletteHex: entry.cluster.paletteHex,
        lightingNote: entry.lightingNote ?? "",
        cameraEstimate: entry.cluster.cameraEstimate,
        mergeExisting: true,
        now: selection.now,
      },
      stores.locationStore,
    );
    savedLocations.push(savedLoc);
  }

  return Object.freeze({
    savedAssets: Object.freeze(savedAssets),
    savedLocations: Object.freeze(savedLocations),
  });
}
