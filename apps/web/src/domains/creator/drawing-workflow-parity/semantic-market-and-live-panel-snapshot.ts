/**
 * 시맨틱 소재 마켓 Rights BOM 사전검사 & 살아있는 3D 백엔드 컷 스냅샷(<= 8,192B).
 * DAG 에피소드 공간 기억과 모바일 9:16 스크롤 호흡 분석기도 함께 재수출한다.
 */

import type { Vec3 } from "./parametric-strand-hair-and-sculpt";

export {
  analyzeMobileScrollPacing,
  resolveEpisodeStageStateFromDag,
  type EpisodeCutPropOverride,
  type EpisodeDagNode,
  type EpisodeDagResolutionResult,
  type EpisodePropDelta,
  type MobileScrollPacingReport,
  type PropConditionStatus,
  type ResolvedPropMemory,
  type ScrollPacingPanelInput,
} from "./episode-dag-memory-and-scroll-pacing";

export type MarketAssetKind = "3d_scene" | "3d_prop" | "2d_brush" | "2d_background" | "pose_pack";
export type AssetEra = "contemporary" | "medieval_fantasy" | "joseon_historical" | "sci_fi_future";
export type AssetTimeOfDay = "morning" | "daylight" | "sunset" | "night" | "any";
export type RightsLicenseTier =
  | "commercial_verified"
  | "cc0_verified"
  | "editorial_only"
  | "non_commercial"
  | "unverified";

export interface AssetRightsBomRecord {
  readonly licenseTier: RightsLicenseTier;
  readonly commercialAllowed: boolean;
  readonly attributionRequired: boolean;
  readonly sourceHashSha256: string;
}

export interface SemanticMarketAsset {
  readonly assetId: string;
  readonly titleKo: string;
  readonly kind: MarketAssetKind;
  readonly genres: readonly string[];
  readonly era: AssetEra;
  readonly timeOfDay: AssetTimeOfDay;
  readonly triangleCount: number;
  readonly vramMb: number;
  readonly tags: readonly string[];
  readonly rightsBom: AssetRightsBomRecord;
}

export interface SemanticMarketQuery {
  readonly query?: string;
  readonly kind?: MarketAssetKind;
  readonly genre?: string;
  readonly era?: AssetEra;
  readonly timeOfDay?: AssetTimeOfDay;
  readonly maxTriangles?: number;
  readonly maxVramMb?: number;
  /** 기본값 false (Fail-Closed: 검증된 상업 라이선스 + SHA-256 해시가 없으면 차단). */
  readonly allowUnverifiedCommercial?: boolean;
}

export interface BlockedMarketAsset {
  readonly assetId: string;
  readonly reason:
    | "UNVERIFIED_COMMERCIAL_LICENSE"
    | "NON_COMMERCIAL_ONLY"
    | "MISSING_CONTENT_HASH";
}

export interface SemanticMarketSearchResult {
  readonly clearedAssets: readonly SemanticMarketAsset[];
  readonly blockedByRightsBom: readonly BlockedMarketAsset[];
  readonly totalFacetMatched: number;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/u;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

function evaluateRightsBomClearance(
  bom: AssetRightsBomRecord,
): BlockedMarketAsset["reason"] | null {
  if (!SHA256_HEX_RE.test(bom.sourceHashSha256)) return "MISSING_CONTENT_HASH";
  if (!bom.commercialAllowed || bom.licenseTier === "non_commercial" || bom.licenseTier === "editorial_only") {
    return "NON_COMMERCIAL_ONLY";
  }
  if (bom.licenseTier !== "commercial_verified" && bom.licenseTier !== "cc0_verified") {
    return "UNVERIFIED_COMMERCIAL_LICENSE";
  }
  return null;
}

/**
 * 장르·시대·시간대·삼각형/VRAM 예산과 Fail-Closed Rights BOM 상업 검증으로 3D/2D 소재를 필터링한다.
 */
export function filterSemanticMarketAssets(
  catalog: readonly SemanticMarketAsset[],
  query: SemanticMarketQuery,
): SemanticMarketSearchResult {
  const tokens = (query.query ?? "").trim().toLowerCase().split(/\s+/u).filter(Boolean);
  const allowUnverified = query.allowUnverifiedCommercial === true;

  const clearedAssets: SemanticMarketAsset[] = [];
  const blockedByRightsBom: BlockedMarketAsset[] = [];
  let totalFacetMatched = 0;

  for (const asset of catalog) {
    if (query.kind && asset.kind !== query.kind) continue;
    if (query.genre && !asset.genres.includes(query.genre)) continue;
    if (query.era && asset.era !== query.era) continue;
    if (query.timeOfDay && asset.timeOfDay !== "any" && asset.timeOfDay !== query.timeOfDay) continue;
    if (query.maxTriangles !== undefined && asset.triangleCount > query.maxTriangles) continue;
    if (query.maxVramMb !== undefined && asset.vramMb > query.maxVramMb) continue;

    if (tokens.length > 0) {
      const corpus = [asset.assetId, asset.titleKo, asset.era, asset.timeOfDay, ...asset.genres, ...asset.tags]
        .join(" ")
        .toLowerCase();
      if (!tokens.every((token) => corpus.includes(token))) continue;
    }

    totalFacetMatched += 1;
    const blockReason = evaluateRightsBomClearance(asset.rightsBom);
    if (blockReason && !allowUnverified) {
      blockedByRightsBom.push({ assetId: asset.assetId, reason: blockReason });
      continue;
    }
    clearedAssets.push(asset);
  }

  return { clearedAssets, blockedByRightsBom, totalFacetMatched };
}

export const LIVE_PANEL_SNAPSHOT_SCHEMA = "toonstudio.live-panel-snapshot/1" as const;
export const LIVE_PANEL_SNAPSHOT_MAX_BYTES = 8192;

export interface LivePanelAssetPin {
  readonly assetId: string;
  readonly r2Sha256: string;
  readonly pos: Vec3;
  readonly rotDeg: Vec3;
  readonly scale: Vec3;
}

export interface LivePanelPosePin {
  readonly actorId: string;
  readonly poseId: string;
  readonly overridesDeg?: Readonly<Record<string, Vec3>>;
}

export interface LivePanelSnapshot {
  readonly schemaVersion: typeof LIVE_PANEL_SNAPSHOT_SCHEMA;
  readonly episodeId: string;
  readonly panelId: string;
  readonly assets: readonly LivePanelAssetPin[];
  readonly camera: {
    readonly position: Vec3;
    readonly target: Vec3;
    readonly fovDeg: number;
    readonly rollDeg: number;
  };
  readonly poseRefs: readonly LivePanelPosePin[];
  readonly lighting: {
    readonly sunAzimuthDeg: number;
    readonly sunElevationDeg: number;
    readonly keyIntensity: number;
    readonly shadowTintHex: string;
  };
  readonly ltParams: {
    readonly lineThicknessPx: number;
    readonly creaseThresholdDeg: number;
    readonly screentoneSteps: number;
    readonly inkColorHex: string;
  };
}

export interface SerializeLivePanelResult {
  readonly ok: boolean;
  readonly json?: string;
  readonly byteLength: number;
  readonly errorCode?: "INVALID_SNAPSHOT" | "SNAPSHOT_EXCEEDS_8192_BYTES";
  readonly errors: readonly string[];
}

export interface VerifyLivePanelResult {
  readonly valid: boolean;
  readonly snapshot?: LivePanelSnapshot;
  readonly byteLength: number;
  readonly errors: readonly string[];
}

const isFiniteVec3 = (value: unknown): value is Vec3 =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((n) => typeof n === "number" && Number.isFinite(n));

const utf8ByteLength = (text: string): number => new TextEncoder().encode(text).byteLength;

function validateSnapshotObject(raw: unknown): readonly string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return ["Snapshot payload must be a JSON object"];
  }
  const s = raw as Partial<LivePanelSnapshot>;
  if (s.schemaVersion !== LIVE_PANEL_SNAPSHOT_SCHEMA) {
    errors.push(`schemaVersion must be ${LIVE_PANEL_SNAPSHOT_SCHEMA}`);
  }
  if (typeof s.episodeId !== "string" || !s.episodeId.trim()) errors.push("episodeId must be non-empty");
  if (typeof s.panelId !== "string" || !s.panelId.trim()) errors.push("panelId must be non-empty");
  if (!Array.isArray(s.assets)) {
    errors.push("assets must be an array");
  } else {
    s.assets.forEach((asset, idx) => {
      if (!asset || typeof asset !== "object") {
        errors.push(`assets[${idx}] must be an object`);
        return;
      }
      if (typeof asset.assetId !== "string" || !asset.assetId.trim()) {
        errors.push(`assets[${idx}].assetId must be non-empty`);
      }
      if (typeof asset.r2Sha256 !== "string" || !SHA256_HEX_RE.test(asset.r2Sha256)) {
        errors.push(`assets[${idx}].r2Sha256 must be a 64-char lowercase SHA-256 hex digest`);
      }
      if (!isFiniteVec3(asset.pos) || !isFiniteVec3(asset.rotDeg) || !isFiniteVec3(asset.scale)) {
        errors.push(`assets[${idx}] transform vectors must be finite Vec3`);
      }
    });
  }
  if (
    !s.camera ||
    !isFiniteVec3(s.camera.position) ||
    !isFiniteVec3(s.camera.target) ||
    !Number.isFinite(s.camera.fovDeg) ||
    s.camera.fovDeg <= 5 ||
    s.camera.fovDeg >= 160 ||
    !Number.isFinite(s.camera.rollDeg)
  ) {
    errors.push("camera parameters are invalid");
  }
  if (!Array.isArray(s.poseRefs)) errors.push("poseRefs must be an array");
  if (
    !s.lighting ||
    !Number.isFinite(s.lighting.sunAzimuthDeg) ||
    !Number.isFinite(s.lighting.sunElevationDeg) ||
    !Number.isFinite(s.lighting.keyIntensity) ||
    typeof s.lighting.shadowTintHex !== "string" ||
    !HEX_COLOR_RE.test(s.lighting.shadowTintHex)
  ) {
    errors.push("lighting parameters are invalid");
  }
  if (
    !s.ltParams ||
    !Number.isFinite(s.ltParams.lineThicknessPx) ||
    s.ltParams.lineThicknessPx < 0 ||
    !Number.isFinite(s.ltParams.creaseThresholdDeg) ||
    !Number.isFinite(s.ltParams.screentoneSteps) ||
    typeof s.ltParams.inkColorHex !== "string" ||
    !HEX_COLOR_RE.test(s.ltParams.inkColorHex)
  ) {
    errors.push("ltParams are invalid");
  }
  return errors;
}

/**
 * 3D 백엔드 컷 스냅샷을 8,192바이트 이하의 불변 R2 SHA-256 핀 JSON으로 직렬화한다.
 */
export function serializeLivePanelSnapshot(snapshot: LivePanelSnapshot): SerializeLivePanelResult {
  const errors = validateSnapshotObject(snapshot);
  if (errors.length > 0) {
    return { ok: false, byteLength: 0, errorCode: "INVALID_SNAPSHOT", errors };
  }
  const json = JSON.stringify(snapshot);
  const byteLength = utf8ByteLength(json);
  if (byteLength > LIVE_PANEL_SNAPSHOT_MAX_BYTES) {
    return {
      ok: false,
      byteLength,
      errorCode: "SNAPSHOT_EXCEEDS_8192_BYTES",
      errors: [`Snapshot size ${byteLength}B exceeds ${LIVE_PANEL_SNAPSHOT_MAX_BYTES}B cap`],
    };
  }
  return { ok: true, json, byteLength, errors: [] };
}

/**
 * 직렬화된 3D 백엔드 컷 스냅샷의 바이트 상한·스키마·R2 SHA-256 해시 무결성을 검증한다.
 */
export function verifyLivePanelSnapshot(rawJson: string): VerifyLivePanelResult {
  const byteLength = utf8ByteLength(rawJson);
  if (byteLength > LIVE_PANEL_SNAPSHOT_MAX_BYTES) {
    return {
      valid: false,
      byteLength,
      errors: [`Payload ${byteLength}B exceeds ${LIVE_PANEL_SNAPSHOT_MAX_BYTES}B cap`],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, byteLength, errors: ["Malformed JSON payload"] };
  }
  const errors = validateSnapshotObject(parsed);
  if (errors.length > 0) return { valid: false, byteLength, errors };
  return { valid: true, snapshot: parsed as LivePanelSnapshot, byteLength, errors: [] };
}
