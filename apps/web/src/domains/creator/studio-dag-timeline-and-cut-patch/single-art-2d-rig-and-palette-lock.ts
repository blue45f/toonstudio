/**
 * 원화 1장 기반 2D 캐릭터 파츠 자동 세그멘테이션·메쉬 리깅 매니페스트 생성기 및
 * 에피소드 컷 간 캐릭터 공식 팔레트(OKLCH/sRGB) 잠금 · 2/3단 셀 셰이딩 일관성 감사기.
 *
 * - sourceArtUri 경로 순회 차단, canvasWidthPx/HeightPx·zOrder·maxRotateDeg 유한수 검증,
 *   피벗의 바운딩 내부 강제, Map 기반 계층 컴파일을 수행한다.
 * - createOfficialCharacterPalette는 예외 대신 결과 객체를 반환하고,
 *   auditEpisodePaletteConsistency는 예외 장면 ΔE 상한·단위 일치(exemptedCutCount)·근접 흑/백 헤드룸 보정을 적용한다.
 */

import {
  canonicalSerialize,
  isAllowedStudioAssetUri,
  isStrictSafeIdentifier,
  sha256Hex,
} from "./deterministic-crypto";
import {
  computeCiede2000Lab,
  computeOklchDeltaE00,
  deriveCelShadingRamp,
  formatOklchCss,
  oklchToCieLab,
  oklchToSrgb,
  parseHexToSrgb,
  srgbToHex,
  srgbToOklch,
  type CelShadingMode,
  type CelShadingRamp,
  type CieLabColor,
  type OklchColor,
  type SrgbColor,
} from "./palette-oklch-color-math";

export {
  computeCiede2000Lab,
  computeOklchDeltaE00,
  deriveCelShadingRamp,
  formatOklchCss,
  oklchToCieLab,
  oklchToSrgb,
  parseHexToSrgb,
  srgbToHex,
  srgbToOklch,
  type CelShadingMode,
  type CelShadingRamp,
  type CieLabColor,
  type OklchColor,
  type SrgbColor,
};

export const MAX_EXEMPT_MOOD_DELTA_E = 30;

export type CharacterRigPartKind =
  | "root-torso"
  | "head"
  | "left-eye"
  | "right-eye"
  | "mouth"
  | "hair-front"
  | "hair-back"
  | "left-arm"
  | "right-arm"
  | "costume-accessory";

export type ExpressionPresetId = "neutral" | "smile" | "surprise" | "determined" | "blink";
export interface NormalizedPoint2d { readonly x: number; readonly y: number; }
export interface NormalizedPartBounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number; }

export interface RigPartNodeInput {
  readonly partId: string;
  readonly kind: CharacterRigPartKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly parentPartId: string | null;
  readonly pivot: NormalizedPoint2d;
  readonly bounds: NormalizedPartBounds;
  readonly zOrder: number;
  readonly meshGridCols?: number;
  readonly meshGridRows?: number;
  readonly maxRotateDeg?: number;
}

export interface CompiledRigPartNode {
  readonly partId: string;
  readonly kind: CharacterRigPartKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly parentPartId: string | null;
  readonly depth: number;
  readonly pivot: NormalizedPoint2d;
  readonly localPivotOffset: NormalizedPoint2d;
  readonly bounds: NormalizedPartBounds;
  readonly zOrder: number;
  readonly meshGridCols: number;
  readonly meshGridRows: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly maxRotateDeg: number;
}

export interface RigExpressionPreset {
  readonly id: ExpressionPresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly parameters: Readonly<{
    readonly eyeOpenLeft: number;
    readonly eyeOpenRight: number;
    readonly mouthOpen: number;
    readonly mouthCurve: number;
    readonly headTiltDeg: number;
    readonly hairBounce: number;
  }>;
}

export interface SingleArtRigInput {
  readonly characterId: string;
  readonly characterName: string;
  readonly sourceArtUri: string;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly noTrainRequired: boolean;
  readonly parts: readonly RigPartNodeInput[];
}

export type RigValidationErrorCode =
  | "NO_TRAIN_POLICY_REQUIRED"
  | "INVALID_SOURCE_URI"
  | "INVALID_CANVAS_DIMENSIONS"
  | "EMPTY_PARTS"
  | "INVALID_PART_ID"
  | "DUPLICATE_PART_ID"
  | "MISSING_PARENT_PART"
  | "RIG_HIERARCHY_CYCLE"
  | "INVALID_PIVOT_COORDINATES"
  | "INVALID_PART_BOUNDS"
  | "INVALID_PART_PARAMETERS"
  | "INVALID_MESH_GRID";

export interface RigValidationError { readonly code: RigValidationErrorCode; readonly message: string; readonly partIds: readonly string[]; }

export interface SingleArt2dRigManifest {
  readonly characterId: string;
  readonly characterName: string;
  readonly sourceArtUri: string;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly noTrainRequired: true;
  readonly rootPartIds: readonly string[];
  readonly orderedParts: readonly CompiledRigPartNode[];
  readonly totalVertices: number;
  readonly totalTriangles: number;
  readonly expressionPresets: readonly RigExpressionPreset[];
  readonly rigManifestHash: string;
}

export interface SingleArt2dRigResult {
  readonly ok: boolean;
  readonly manifest: SingleArt2dRigManifest | null;
  readonly cyclePartIds: readonly string[];
  readonly errors: readonly RigValidationError[];
}

export const DEFAULT_EXPRESSION_PRESETS: readonly RigExpressionPreset[] = [
  { id: "neutral", labelKo: "기본 표정", labelEn: "Neutral", parameters: { eyeOpenLeft: 1, eyeOpenRight: 1, mouthOpen: 0.05, mouthCurve: 0, headTiltDeg: 0, hairBounce: 0.2 } },
  { id: "smile", labelKo: "온화한 미소", labelEn: "Warm Smile", parameters: { eyeOpenLeft: 0.78, eyeOpenRight: 0.78, mouthOpen: 0.24, mouthCurve: 0.85, headTiltDeg: 4, hairBounce: 0.35 } },
  { id: "surprise", labelKo: "깜짝 놀람", labelEn: "Surprise", parameters: { eyeOpenLeft: 1.2, eyeOpenRight: 1.2, mouthOpen: 0.78, mouthCurve: -0.1, headTiltDeg: -3, hairBounce: 0.7 } },
  { id: "determined", labelKo: "단호한 결의", labelEn: "Determined", parameters: { eyeOpenLeft: 0.86, eyeOpenRight: 0.86, mouthOpen: 0.12, mouthCurve: -0.35, headTiltDeg: -2, hairBounce: 0.25 } },
  { id: "blink", labelKo: "눈 깜빡임", labelEn: "Blink", parameters: { eyeOpenLeft: 0, eyeOpenRight: 0, mouthOpen: 0.04, mouthCurve: 0.1, headTiltDeg: 1, hairBounce: 0.15 } },
];

const isValidUnitCoord = (v: number): boolean => Number.isFinite(v) && v >= 0 && v <= 1;

/** 원화 1장 파츠 목록의 경로·캔버스·계층·순환·바운딩 내 피벗을 검증하고 2D 메쉬 리깅 매니페스트를 생성한다. */
export function buildSingleArt2dRigManifest(input: SingleArtRigInput): SingleArt2dRigResult {
  const errors: RigValidationError[] = [];
  if (input.noTrainRequired !== true) {
    errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: "캐릭터 원화 리깅에는 AI 비학습(noTrainRequired: true) 정책이 필수입니다.", partIds: [] });
  }
  if (!isStrictSafeIdentifier(input.characterId)) {
    errors.push({ code: "INVALID_PART_ID", message: `안전하지 않은 characterId입니다: ${String(input.characterId)}`, partIds: [] });
  }
  if (!isAllowedStudioAssetUri(input.sourceArtUri)) {
    errors.push({ code: "INVALID_SOURCE_URI", message: `허용되지 않은 원화 경로가 차단되었습니다: ${String(input.sourceArtUri)}`, partIds: [] });
  }
  if (
    !Number.isInteger(input.canvasWidthPx) || !Number.isInteger(input.canvasHeightPx) ||
    input.canvasWidthPx < 64 || input.canvasWidthPx > 16_384 ||
    input.canvasHeightPx < 64 || input.canvasHeightPx > 16_384
  ) {
    errors.push({ code: "INVALID_CANVAS_DIMENSIONS", message: "원화 캔버스 해상도는 64~16384 범위의 유한 정수여야 합니다.", partIds: [] });
  }
  if (!Array.isArray(input.parts) || input.parts.length === 0) {
    errors.push({ code: "EMPTY_PARTS", message: "2D 리깅을 생성하려면 최소 1개 이상의 파츠가 필요합니다.", partIds: [] });
    return { ok: false, manifest: null, cyclePartIds: [], errors };
  }

  const partMap = new Map<string, RigPartNodeInput>();
  for (const part of input.parts) {
    if (!isStrictSafeIdentifier(part.partId)) {
      errors.push({ code: "INVALID_PART_ID", message: `안전하지 않은 파츠 ID입니다: ${String(part.partId)}`, partIds: [String(part.partId)] });
      continue;
    }
    if (partMap.has(part.partId)) {
      errors.push({ code: "DUPLICATE_PART_ID", message: `중복된 파츠 ID입니다: ${part.partId}`, partIds: [part.partId] });
      continue;
    }
    const { x, y, width, height } = part.bounds;
    const validBounds =
      isValidUnitCoord(x) && isValidUnitCoord(y) &&
      Number.isFinite(width) && Number.isFinite(height) &&
      width > 0 && height > 0 && x + width <= 1 + 1e-9 && y + height <= 1 + 1e-9;
    if (!validBounds) {
      errors.push({ code: "INVALID_PART_BOUNDS", message: `파츠 ${part.partId}의 영역(bounds)이 [0, 1] 범위를 벗어났습니다.`, partIds: [part.partId] });
    }
    if (!isValidUnitCoord(part.pivot.x) || !isValidUnitCoord(part.pivot.y)) {
      errors.push({ code: "INVALID_PIVOT_COORDINATES", message: `파츠 ${part.partId}의 정규화 피벗 좌표는 [0, 1] 유한수여야 합니다.`, partIds: [part.partId] });
    } else if (
      validBounds &&
      (part.pivot.x < x - 1e-9 || part.pivot.x > x + width + 1e-9 || part.pivot.y < y - 1e-9 || part.pivot.y > y + height + 1e-9)
    ) {
      errors.push({ code: "INVALID_PIVOT_COORDINATES", message: `파츠 ${part.partId}의 피벗 좌표가 자신의 bounds 영역 밖에 있습니다.`, partIds: [part.partId] });
    }
    if (!Number.isInteger(part.zOrder) || part.zOrder < -10_000 || part.zOrder > 10_000) {
      errors.push({ code: "INVALID_PART_PARAMETERS", message: `파츠 ${part.partId}의 zOrder는 -10000~10000 범위의 유한 정수여야 합니다.`, partIds: [part.partId] });
    }
    const maxRot = part.maxRotateDeg ?? 25;
    if (!Number.isFinite(maxRot) || maxRot < 0 || maxRot > 180) {
      errors.push({ code: "INVALID_PART_PARAMETERS", message: `파츠 ${part.partId}의 maxRotateDeg는 0~180 유한수여야 합니다.`, partIds: [part.partId] });
    }
    const cols = part.meshGridCols ?? 6;
    const rows = part.meshGridRows ?? 6;
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || cols > 32 || rows < 2 || rows > 32) {
      errors.push({ code: "INVALID_MESH_GRID", message: `파츠 ${part.partId}의 메쉬 격자 크기는 2~32 정수여야 합니다.`, partIds: [part.partId] });
    }
    partMap.set(part.partId, part);
  }

  const childrenMap = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of partMap.keys()) { childrenMap.set(id, []); inDegree.set(id, 0); }

  for (const part of partMap.values()) {
    if (part.parentPartId === null) continue;
    if (!isStrictSafeIdentifier(part.parentPartId)) {
      errors.push({ code: "INVALID_PART_ID", message: `안전하지 않은 부모 파츠 ID입니다: ${String(part.parentPartId)}`, partIds: [part.partId] });
      continue;
    }
    if (part.parentPartId === part.partId) {
      errors.push({ code: "RIG_HIERARCHY_CYCLE", message: `파츠 ${part.partId}가 자기 자신을 부모로 참조합니다.`, partIds: [part.partId] });
      inDegree.set(part.partId, 1);
      continue;
    }
    if (!partMap.has(part.parentPartId)) {
      errors.push({ code: "MISSING_PARENT_PART", message: `파츠 ${part.partId}가 존재하지 않는 부모(${part.parentPartId})를 참조합니다.`, partIds: [part.partId, part.parentPartId] });
      continue;
    }
    childrenMap.get(part.parentPartId)?.push(part.partId);
    inDegree.set(part.partId, (inDegree.get(part.partId) ?? 0) + 1);
  }

  const queue = [...inDegree.entries()].filter(([, d]) => d === 0).map(([id]) => id).sort();
  const topoOrder: string[] = [];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    topoOrder.push(current);
    visited.add(current);
    for (const kid of [...(childrenMap.get(current) ?? [])].sort()) {
      const next = (inDegree.get(kid) ?? 0) - 1;
      inDegree.set(kid, next);
      if (next === 0) { queue.push(kid); queue.sort(); }
    }
  }

  const cyclePartIds = [...partMap.keys()].filter((id) => !visited.has(id)).sort();
  if (cyclePartIds.length > 0) {
    errors.push({ code: "RIG_HIERARCHY_CYCLE", message: `파츠 부모 계층에서 순환 참조가 탐지되었습니다: ${cyclePartIds.join(" -> ")}`, partIds: cyclePartIds });
  }
  if (errors.length > 0) return { ok: false, manifest: null, cyclePartIds, errors };

  const compiledById = new Map<string, CompiledRigPartNode>();
  const orderedParts: CompiledRigPartNode[] = [];
  let totalVertices = 0;
  let totalTriangles = 0;

  for (const id of topoOrder) {
    const raw = partMap.get(id);
    if (!raw) continue;
    const parent = raw.parentPartId ? compiledById.get(raw.parentPartId) ?? null : null;
    const cols = raw.meshGridCols ?? 6;
    const rows = raw.meshGridRows ?? 6;
    const vertexCount = (cols + 1) * (rows + 1);
    const triangleCount = cols * rows * 2;
    totalVertices += vertexCount;
    totalTriangles += triangleCount;
    const compiled: CompiledRigPartNode = {
      partId: raw.partId, kind: raw.kind, labelKo: raw.labelKo, labelEn: raw.labelEn,
      parentPartId: raw.parentPartId, depth: parent ? parent.depth + 1 : 0,
      pivot: { x: Number(raw.pivot.x.toFixed(4)), y: Number(raw.pivot.y.toFixed(4)) },
      localPivotOffset: parent
        ? { x: Number((raw.pivot.x - parent.pivot.x).toFixed(4)), y: Number((raw.pivot.y - parent.pivot.y).toFixed(4)) }
        : { x: Number(raw.pivot.x.toFixed(4)), y: Number(raw.pivot.y.toFixed(4)) },
      bounds: raw.bounds, zOrder: raw.zOrder, meshGridCols: cols, meshGridRows: rows,
      vertexCount, triangleCount, maxRotateDeg: raw.maxRotateDeg ?? 25,
    };
    compiledById.set(id, compiled);
    orderedParts.push(compiled);
  }

  const rootPartIds = orderedParts.filter((p) => p.parentPartId === null).map((p) => p.partId);
  const rigManifestHash = sha256Hex(canonicalSerialize({
    characterId: input.characterId, sourceArtUri: input.sourceArtUri,
    canvasWidthPx: input.canvasWidthPx, canvasHeightPx: input.canvasHeightPx,
    noTrainRequired: true, orderedParts, expressionPresets: DEFAULT_EXPRESSION_PRESETS,
  }));
  return {
    ok: true,
    manifest: {
      characterId: input.characterId, characterName: input.characterName, sourceArtUri: input.sourceArtUri,
      canvasWidthPx: input.canvasWidthPx, canvasHeightPx: input.canvasHeightPx, noTrainRequired: true,
      rootPartIds, orderedParts, totalVertices, totalTriangles, expressionPresets: DEFAULT_EXPRESSION_PRESETS, rigManifestHash,
    },
    cyclePartIds: [],
    errors: [],
  };
}

// ---------------------------------------------------------------------------
// 컷 간 캐릭터 공식 팔레트 잠금 · 2/3단 셀 셰이딩 일관성 감사기
// ---------------------------------------------------------------------------

export type PaletteZoneId = "skin" | "hair" | "outfit";
export type CutSceneMood = "day" | "indoor" | "night-exempt" | "flashback-exempt";
export interface LockedPaletteZoneSpec { readonly zone: PaletteZoneId; readonly labelKo: string; readonly ramp: CelShadingRamp; readonly maxAllowedDeltaE: number; }
export interface OfficialCharacterPalette {
  readonly characterId: string;
  readonly characterName: string;
  readonly locked: boolean;
  readonly celMode: CelShadingMode;
  readonly zones: Readonly<Record<PaletteZoneId, LockedPaletteZoneSpec>>;
  readonly paletteLockHash: string;
}
export interface OfficialCharacterPaletteResult {
  readonly ok: boolean;
  readonly palette: OfficialCharacterPalette | null;
  readonly errors: readonly string[];
}
export interface CutZoneObservation { readonly baseHex: string; readonly shadowHex: string; readonly highlightHex?: string | null; }
export interface EpisodeCutColorSample { readonly cutId: string; readonly cutNumber: number; readonly sceneMood: CutSceneMood; readonly zones: Readonly<Record<PaletteZoneId, CutZoneObservation>>; }
export interface PaletteDriftFinding {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly zone: PaletteZoneId;
  readonly zoneLabelKo: string;
  readonly status: "pass" | "drift" | "cel-inversion" | "exempted" | "exempt-cap-exceeded" | "invalid-hex";
  readonly baseDeltaE: number;
  readonly shadowDeltaE: number;
  readonly highlightDeltaE: number | null;
  readonly maxAllowedDeltaE: number;
  readonly observedBaseHex: string;
  readonly lockedBaseHex: string;
  readonly message: string;
}
export interface BatchPaletteCorrectionItem {
  readonly cutId: string;
  readonly zone: PaletteZoneId;
  readonly fromBaseHex: string;
  readonly toBaseHex: string;
  readonly toShadowHex: string;
  readonly toHighlightHex: string | null;
  readonly reason: string;
}
export interface PaletteConsistencyAuditReport {
  readonly characterId: string;
  readonly celMode: CelShadingMode;
  readonly locked: boolean;
  readonly totalCutsAudited: number;
  readonly driftViolationCount: number;
  readonly exemptedCutCount: number;
  readonly exemptedZoneCount: number;
  readonly maxObservedDeltaE: number;
  readonly findings: readonly PaletteDriftFinding[];
  readonly batchCorrectionPlan: { readonly items: readonly BatchPaletteCorrectionItem[]; readonly planHash: string };
}

const ZONE_META: readonly { readonly id: PaletteZoneId; readonly labelKo: string; readonly maxDeltaE: number }[] = [
  { id: "skin", labelKo: "피부 톤", maxDeltaE: 2.8 },
  { id: "hair", labelKo: "머리카락", maxDeltaE: 3.5 },
  { id: "outfit", labelKo: "의상 메인", maxDeltaE: 4.0 },
];

/** 캐릭터의 공식 잠금 팔레트를 예외 없이 결과 객체로 생성한다(잘못된 16진수 시 ok: false). */
export function createOfficialCharacterPalette(options: {
  readonly characterId: string;
  readonly characterName: string;
  readonly locked?: boolean;
  readonly celMode: CelShadingMode;
  readonly baseHexByZone: Readonly<Record<PaletteZoneId, string>>;
}): OfficialCharacterPaletteResult {
  const errors: string[] = [];
  if (!isStrictSafeIdentifier(options.characterId)) errors.push("characterId가 유효하지 않습니다.");
  if (options.celMode !== "2-tone" && options.celMode !== "3-tone") errors.push("celMode는 2-tone 또는 3-tone이어야 합니다.");
  const skinRamp = deriveCelShadingRamp(options.baseHexByZone.skin, options.celMode);
  const hairRamp = deriveCelShadingRamp(options.baseHexByZone.hair, options.celMode);
  const outfitRamp = deriveCelShadingRamp(options.baseHexByZone.outfit, options.celMode);
  if (!skinRamp) errors.push("skin 색상이 유효한 #RRGGBB 형식이 아닙니다.");
  if (!hairRamp) errors.push("hair 색상이 유효한 #RRGGBB 형식이 아닙니다.");
  if (!outfitRamp) errors.push("outfit 색상이 유효한 #RRGGBB 형식이 아닙니다.");

  if (errors.length > 0 || !skinRamp || !hairRamp || !outfitRamp) {
    return { ok: false, palette: null, errors };
  }
  const zones: Record<PaletteZoneId, LockedPaletteZoneSpec> = {
    skin: { zone: "skin", labelKo: "피부 톤", ramp: skinRamp, maxAllowedDeltaE: 2.8 },
    hair: { zone: "hair", labelKo: "머리카락", ramp: hairRamp, maxAllowedDeltaE: 3.5 },
    outfit: { zone: "outfit", labelKo: "의상 메인", ramp: outfitRamp, maxAllowedDeltaE: 4.0 },
  };
  const locked = options.locked ?? true;
  const paletteLockHash = sha256Hex(canonicalSerialize({ characterId: options.characterId, celMode: options.celMode, locked, zones }));
  return { ok: true, palette: { characterId: options.characterId, characterName: options.characterName, locked, celMode: options.celMode, zones, paletteLockHash }, errors: [] };
}

/** 에피소드 전 컷의 ΔE00 드리프트·셀 명도 계층·예외 장면 상한을 감사하고 1클릭 보정 플랜을 생성한다. */
export function auditEpisodePaletteConsistency(
  palette: OfficialCharacterPalette,
  cutSamples: readonly EpisodeCutColorSample[],
): PaletteConsistencyAuditReport {
  const findings: PaletteDriftFinding[] = [];
  const corrections: BatchPaletteCorrectionItem[] = [];
  let maxObservedDeltaE = 0;
  let exemptedCutCount = 0;
  let exemptedZoneCount = 0;

  for (const cut of cutSamples) {
    const isExemptMood = cut.sceneMood === "night-exempt" || cut.sceneMood === "flashback-exempt";
    let cutHadValidExemptZone = false;

    for (const meta of ZONE_META) {
      const spec = palette.zones[meta.id];
      const obs = cut.zones[meta.id];
      const baseRgb = parseHexToSrgb(obs.baseHex);
      const shadowRgb = parseHexToSrgb(obs.shadowHex);
      const hiRgb = palette.celMode === "3-tone" && obs.highlightHex ? parseHexToSrgb(obs.highlightHex) : null;

      if (!baseRgb || !shadowRgb || (palette.celMode === "3-tone" && obs.highlightHex && !hiRgb)) {
        findings.push({
          cutId: cut.cutId, cutNumber: cut.cutNumber, zone: meta.id, zoneLabelKo: meta.labelKo, status: "invalid-hex",
          baseDeltaE: 100, shadowDeltaE: 100, highlightDeltaE: palette.celMode === "3-tone" ? 100 : null,
          maxAllowedDeltaE: spec.maxAllowedDeltaE, observedBaseHex: obs.baseHex, lockedBaseHex: spec.ramp.baseHex,
          message: isExemptMood
            ? `${cut.cutId} ${meta.labelKo}: 예외 장면의 색상 코드 형식이 손상되었습니다(주간 색 자동 덮어쓰기 보류).`
            : `${cut.cutId} ${meta.labelKo}: 잘못된 색상 코드가 감지되어 공식 팔레트로 교정이 필요합니다.`,
        });
        // 예외 장면에 주간 공식 색상을 강제 덮어쓰지 않고 비예외 컷에만 자동 주간 보정 큐잉
        if (!isExemptMood) {
          corrections.push({ cutId: cut.cutId, zone: meta.id, fromBaseHex: obs.baseHex, toBaseHex: spec.ramp.baseHex, toShadowHex: spec.ramp.shadowHex, toHighlightHex: spec.ramp.highlightHex, reason: "유효하지 않은 16진수 복구" });
        }
        continue;
      }

      const baseOk = srgbToOklch(baseRgb);
      const shadowOk = srgbToOklch(shadowRgb);
      const baseDeltaE = computeOklchDeltaE00(spec.ramp.baseOklch, baseOk);
      const shadowDeltaE = computeOklchDeltaE00(spec.ramp.shadowOklch, shadowOk);
      let highlightDeltaE: number | null = null;
      let missing3ToneHi = false;

      // 근접 흑/백 헤드룸을 반영해 기준 램프 자체 명도 간격에 비례한 셀 역전 허용 오차 산출
      const shadowHeadroom = Math.max(0, spec.ramp.baseOklch.l - spec.ramp.shadowOklch.l);
      const shadowEps = Math.min(0.02, Math.max(0.002, shadowHeadroom * 0.4));
      const nearBlackMatch = spec.ramp.baseOklch.l <= 0.04 && shadowDeltaE <= spec.maxAllowedDeltaE;
      let celInversion = !nearBlackMatch && shadowHeadroom > 0.002 && shadowOk.l >= baseOk.l - shadowEps;

      if (palette.celMode === "3-tone" && spec.ramp.highlightOklch) {
        if (!hiRgb) {
          missing3ToneHi = true;
          highlightDeltaE = 15;
        } else {
          const hiOk = srgbToOklch(hiRgb);
          highlightDeltaE = computeOklchDeltaE00(spec.ramp.highlightOklch, hiOk);
          const hiHeadroom = Math.max(0, spec.ramp.highlightOklch.l - spec.ramp.baseOklch.l);
          const hiEps = Math.min(0.02, Math.max(0.002, hiHeadroom * 0.4));
          const nearWhiteMatch = spec.ramp.baseOklch.l >= 0.96 && highlightDeltaE <= spec.maxAllowedDeltaE;
          if (!nearWhiteMatch && hiHeadroom > 0.002 && hiOk.l <= baseOk.l + hiEps) {
            celInversion = true;
          }
        }
      }

      const observedHex = srgbToHex(baseRgb);
      if (isExemptMood) {
        if (baseDeltaE > MAX_EXEMPT_MOOD_DELTA_E) {
          if (baseDeltaE > maxObservedDeltaE) maxObservedDeltaE = baseDeltaE;
          findings.push({
            cutId: cut.cutId, cutNumber: cut.cutNumber, zone: meta.id, zoneLabelKo: meta.labelKo, status: "exempt-cap-exceeded",
            baseDeltaE, shadowDeltaE, highlightDeltaE, maxAllowedDeltaE: MAX_EXEMPT_MOOD_DELTA_E,
            observedBaseHex: observedHex, lockedBaseHex: spec.ramp.baseHex,
            message: `${cut.cutId} ${meta.labelKo}: 예외 장면 허용 상한(ΔE00 ≤ ${MAX_EXEMPT_MOOD_DELTA_E})을 초과했습니다(${baseDeltaE.toFixed(1)}).`,
          });
          corrections.push({ cutId: cut.cutId, zone: meta.id, fromBaseHex: observedHex, toBaseHex: spec.ramp.baseHex, toShadowHex: spec.ramp.shadowHex, toHighlightHex: spec.ramp.highlightHex, reason: `예외 장면 ΔE00 상한(${MAX_EXEMPT_MOOD_DELTA_E}) 초과 복구` });
        } else {
          exemptedZoneCount += 1;
          cutHadValidExemptZone = true;
          findings.push({
            cutId: cut.cutId, cutNumber: cut.cutNumber, zone: meta.id, zoneLabelKo: meta.labelKo, status: "exempted",
            baseDeltaE, shadowDeltaE, highlightDeltaE, maxAllowedDeltaE: MAX_EXEMPT_MOOD_DELTA_E,
            observedBaseHex: observedHex, lockedBaseHex: spec.ramp.baseHex,
            message: `${cut.cutId} ${meta.labelKo}: 연출 예외 장면(${cut.sceneMood}) 범위 내 허용(ΔE00 ${baseDeltaE.toFixed(1)}).`,
          });
        }
        continue;
      }

      const worst = Math.max(baseDeltaE, shadowDeltaE, highlightDeltaE ?? 0);
      if (worst > maxObservedDeltaE) maxObservedDeltaE = worst;

      if (celInversion) {
        findings.push({
          cutId: cut.cutId, cutNumber: cut.cutNumber, zone: meta.id, zoneLabelKo: meta.labelKo, status: "cel-inversion",
          baseDeltaE, shadowDeltaE, highlightDeltaE, maxAllowedDeltaE: spec.maxAllowedDeltaE,
          observedBaseHex: observedHex, lockedBaseHex: spec.ramp.baseHex,
          message: `${cut.cutId} ${meta.labelKo}: 셀 셰이딩 명도 순서가 역전되었습니다.`,
        });
        corrections.push({ cutId: cut.cutId, zone: meta.id, fromBaseHex: observedHex, toBaseHex: spec.ramp.baseHex, toShadowHex: spec.ramp.shadowHex, toHighlightHex: spec.ramp.highlightHex, reason: "셀 셰이딩 명도 역전 복구" });
      } else if (missing3ToneHi || baseDeltaE > spec.maxAllowedDeltaE || shadowDeltaE > spec.maxAllowedDeltaE + 1.2 || (highlightDeltaE !== null && highlightDeltaE > spec.maxAllowedDeltaE + 1.2)) {
        findings.push({
          cutId: cut.cutId, cutNumber: cut.cutNumber, zone: meta.id, zoneLabelKo: meta.labelKo, status: "drift",
          baseDeltaE, shadowDeltaE, highlightDeltaE, maxAllowedDeltaE: spec.maxAllowedDeltaE,
          observedBaseHex: observedHex, lockedBaseHex: spec.ramp.baseHex,
          message: `${cut.cutId} ${meta.labelKo}: ΔE00 ${baseDeltaE.toFixed(1)} 드리프트(허용 ≤ ${spec.maxAllowedDeltaE}).`,
        });
        corrections.push({ cutId: cut.cutId, zone: meta.id, fromBaseHex: observedHex, toBaseHex: spec.ramp.baseHex, toShadowHex: spec.ramp.shadowHex, toHighlightHex: spec.ramp.highlightHex, reason: `ΔE00 ${baseDeltaE.toFixed(1)} 드리프트 일괄 보정` });
      } else {
        findings.push({
          cutId: cut.cutId, cutNumber: cut.cutNumber, zone: meta.id, zoneLabelKo: meta.labelKo, status: "pass",
          baseDeltaE, shadowDeltaE, highlightDeltaE, maxAllowedDeltaE: spec.maxAllowedDeltaE,
          observedBaseHex: observedHex, lockedBaseHex: spec.ramp.baseHex,
          message: `${cut.cutId} ${meta.labelKo}: 공식 팔레트 일치(ΔE00 ${baseDeltaE.toFixed(1)}).`,
        });
      }
    }
    if (cutHadValidExemptZone) exemptedCutCount += 1;
  }

  const driftViolationCount = findings.filter(
    (f) => f.status === "drift" || f.status === "cel-inversion" || f.status === "invalid-hex" || f.status === "exempt-cap-exceeded",
  ).length;
  return {
    characterId: palette.characterId, celMode: palette.celMode, locked: palette.locked,
    totalCutsAudited: cutSamples.length, driftViolationCount, exemptedCutCount, exemptedZoneCount,
    maxObservedDeltaE: Number(maxObservedDeltaE.toFixed(2)), findings,
    batchCorrectionPlan: { items: corrections, planHash: sha256Hex(canonicalSerialize(corrections)) },
  };
}

/** 감사 결과의 1클릭 일괄 보정 플랜을 에피소드 컷 샘플에 비파괴 적용한다. */
export function applyBatchPaletteCorrection(
  cutSamples: readonly EpisodeCutColorSample[],
  report: PaletteConsistencyAuditReport,
): readonly EpisodeCutColorSample[] {
  const byKey = new Map(report.batchCorrectionPlan.items.map((item) => [`${item.cutId}:${item.zone}`, item]));
  return cutSamples.map((cut) => {
    const nextZones: Record<PaletteZoneId, CutZoneObservation> = { ...cut.zones };
    for (const meta of ZONE_META) {
      const fix = byKey.get(`${cut.cutId}:${meta.id}`);
      if (fix) nextZones[meta.id] = { baseHex: fix.toBaseHex, shadowHex: fix.toShadowHex, highlightHex: fix.toHighlightHex };
    }
    return { ...cut, zones: nextZones };
  });
}

/** 스튜디오 패널 즉시 체험용 10파츠 2D 리깅 + 공식 팔레트 + 드리프트 컷 샘플을 생성한다. */
export function createSampleCharacterRigAndPalette(celMode: CelShadingMode = "3-tone"): {
  readonly rigInput: SingleArtRigInput;
  readonly palette: OfficialCharacterPalette;
  readonly cutSamples: readonly EpisodeCutColorSample[];
} {
  const rigInput: SingleArtRigInput = {
    characterId: "char-seoyoon", characterName: "한서윤", sourceArtUri: "toonstudio://characters/seoyoon/master-standing.png",
    canvasWidthPx: 2048, canvasHeightPx: 3072, noTrainRequired: true,
    parts: [
      { partId: "torso", kind: "root-torso", labelKo: "상체 중심", labelEn: "Torso Root", parentPartId: null, pivot: { x: 0.5, y: 0.56 }, bounds: { x: 0.34, y: 0.38, width: 0.32, height: 0.34 }, zOrder: 10, meshGridCols: 8, meshGridRows: 8, maxRotateDeg: 14 },
      { partId: "hair-back", kind: "hair-back", labelKo: "뒷머리 레이어", labelEn: "Back Hair", parentPartId: "head", pivot: { x: 0.5, y: 0.24 }, bounds: { x: 0.3, y: 0.12, width: 0.4, height: 0.36 }, zOrder: 4, meshGridCols: 8, meshGridRows: 10, maxRotateDeg: 22 },
      { partId: "head", kind: "head", labelKo: "얼굴·두상", labelEn: "Head", parentPartId: "torso", pivot: { x: 0.5, y: 0.36 }, bounds: { x: 0.38, y: 0.14, width: 0.24, height: 0.24 }, zOrder: 20, meshGridCols: 6, meshGridRows: 6, maxRotateDeg: 28 },
      { partId: "eye-left", kind: "left-eye", labelKo: "왼쪽 눈", labelEn: "Left Eye", parentPartId: "head", pivot: { x: 0.45, y: 0.25 }, bounds: { x: 0.41, y: 0.22, width: 0.08, height: 0.05 }, zOrder: 24, meshGridCols: 4, meshGridRows: 4, maxRotateDeg: 10 },
      { partId: "eye-right", kind: "right-eye", labelKo: "오른쪽 눈", labelEn: "Right Eye", parentPartId: "head", pivot: { x: 0.55, y: 0.25 }, bounds: { x: 0.51, y: 0.22, width: 0.08, height: 0.05 }, zOrder: 24, meshGridCols: 4, meshGridRows: 4, maxRotateDeg: 10 },
      { partId: "mouth", kind: "mouth", labelKo: "입·표정선", labelEn: "Mouth", parentPartId: "head", pivot: { x: 0.5, y: 0.31 }, bounds: { x: 0.46, y: 0.29, width: 0.08, height: 0.04 }, zOrder: 25, meshGridCols: 4, meshGridRows: 4, maxRotateDeg: 12 },
      { partId: "hair-front", kind: "hair-front", labelKo: "앞머리·옆머리", labelEn: "Front Hair", parentPartId: "head", pivot: { x: 0.5, y: 0.18 }, bounds: { x: 0.36, y: 0.12, width: 0.28, height: 0.18 }, zOrder: 30, meshGridCols: 8, meshGridRows: 6, maxRotateDeg: 18 },
      { partId: "arm-left", kind: "left-arm", labelKo: "왼팔", labelEn: "Left Arm", parentPartId: "torso", pivot: { x: 0.36, y: 0.43 }, bounds: { x: 0.22, y: 0.4, width: 0.18, height: 0.32 }, zOrder: 14, meshGridCols: 6, meshGridRows: 8, maxRotateDeg: 45 },
      { partId: "arm-right", kind: "right-arm", labelKo: "오른팔", labelEn: "Right Arm", parentPartId: "torso", pivot: { x: 0.64, y: 0.43 }, bounds: { x: 0.6, y: 0.4, width: 0.18, height: 0.32 }, zOrder: 16, meshGridCols: 6, meshGridRows: 8, maxRotateDeg: 45 },
      { partId: "collar-ribbon", kind: "costume-accessory", labelKo: "카라 리본 장식", labelEn: "Collar Ribbon", parentPartId: "torso", pivot: { x: 0.5, y: 0.42 }, bounds: { x: 0.44, y: 0.39, width: 0.12, height: 0.1 }, zOrder: 28, meshGridCols: 4, meshGridRows: 4, maxRotateDeg: 20 },
    ],
  };
  const paletteRes = createOfficialCharacterPalette({
    characterId: "char-seoyoon", characterName: "한서윤", locked: true, celMode,
    baseHexByZone: { skin: "#F4D6C1", hair: "#2D2A37", outfit: "#2A4D3E" },
  });
  if (!paletteRes.ok || !paletteRes.palette) {
    throw new Error("샘플 공식 팔레트 생성에 실패했습니다.");
  }
  const palette = paletteRes.palette;
  const clean = {
    skin: { baseHex: palette.zones.skin.ramp.baseHex, shadowHex: palette.zones.skin.ramp.shadowHex, highlightHex: palette.zones.skin.ramp.highlightHex },
    hair: { baseHex: palette.zones.hair.ramp.baseHex, shadowHex: palette.zones.hair.ramp.shadowHex, highlightHex: palette.zones.hair.ramp.highlightHex },
    outfit: { baseHex: palette.zones.outfit.ramp.baseHex, shadowHex: palette.zones.outfit.ramp.shadowHex, highlightHex: palette.zones.outfit.ramp.highlightHex },
  };
  const cutSamples: EpisodeCutColorSample[] = [
    { cutId: "cut-01", cutNumber: 1, sceneMood: "day", zones: clean },
    { cutId: "cut-02", cutNumber: 2, sceneMood: "indoor", zones: { skin: { baseHex: "#E3AD92", shadowHex: palette.zones.skin.ramp.shadowHex, highlightHex: palette.zones.skin.ramp.highlightHex }, hair: clean.hair, outfit: clean.outfit } },
    { cutId: "cut-03", cutNumber: 3, sceneMood: "day", zones: { skin: clean.skin, hair: { baseHex: "#4E3A5E", shadowHex: "#2F223A", highlightHex: "#6D5680" }, outfit: { baseHex: "#4E6A45", shadowHex: "#2B3D26", highlightHex: "#6E8E64" } } },
    { cutId: "cut-04", cutNumber: 4, sceneMood: "night-exempt", zones: { skin: { baseHex: "#B59C9A", shadowHex: "#7E676B", highlightHex: "#CEB7B4" }, hair: { baseHex: "#1C1C29", shadowHex: "#0E0E17", highlightHex: "#2E2E42" }, outfit: { baseHex: "#1D2F2A", shadowHex: "#101C19", highlightHex: "#2F453E" } } },
  ];
  return { rigInput, palette, cutSamples };
}
