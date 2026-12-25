/**
 * 마켓 Creator Pack의 브러시·팔레트·필터 portable-json 정의 검증과 런타임 하이드레이션을 담당한다.
 * `studio-creator-pack-runtime.ts`의 파일 크기 예산을 낮추고 SQLite/localStorage 설치 경로가
 * 동일한 내장 질감 타일 복원(`builtin-paper--*` / `builtin-pattern--*`)과 팔레트 정규화를 공유한다.
 */
import {
  MAX_BRUSHES,
  listBrushes,
  sanitizeBrushSnapshot,
  saveBrushBatchWithResult,
  type StudioSavedBrush,
} from "../brush/studio-brush-library";
import {
  MAX_COLORS_PER_PALETTE,
  MAX_PALETTES,
  listPalettes,
  savePalette,
  type StudioNamedPalette,
} from "../color/palette-library";
import {
  STUDIO_FILTER_PACK_DEFS,
  isStudioFilterPackKind,
  normalizeStudioFilterPackValues,
  type StudioFilterPackValues,
} from "../filter/studio-filter-pack";

import type { StudioCreatorPackDefinition } from "./creator-pack-catalog";
import type {
  StudioCreatorPackInstallStatus,
  StudioCreatorPackStorage,
} from "../studio-creator-pack-runtime";

import { canonicalizeCreatorMarketplaceJson } from "@/shared/lib/creator-marketplace-resource-contract";
import { decodePortableBuiltinGrainTileId } from "@/shared/lib/creator-marketplace-studio-draft-handoff";

export const PORTABLE_PALETTE_HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

const SNAPSHOT_KEYS = new Set([
  "sourcePresetId",
  "sourcePresetName",
  "brushId",
  "strokeWidth",
  "brushOpacity",
  "color",
  "stabilizer",
  "stabilizerMode",
  "postCorrection",
  "preserveCorners",
  "pressureCurve",
  "pressureMinSize",
  "useVelocityPressure",
  "velocitySensitivity",
  "tiltEnabled",
  "tipAngle",
  "tipRoundness",
  "brushDynamics",
  "stampTuning",
  "enginePrograms",
  "operation",
]);

/**
 * `enginePrograms`와 `operation`은 선택 필드다. 기존에 게시된 팩이 이 키를 생략해도
 * 설치·실행 호환을 유지한다.
 */
const OPTIONAL_SNAPSHOT_KEYS = new Set([
  "sourcePresetId",
  "sourcePresetName",
  "enginePrograms",
  "operation",
]);

const REQUIRED_SNAPSHOT_KEYS = [...SNAPSHOT_KEYS].filter(
  (key) => !OPTIONAL_SNAPSHOT_KEYS.has(key),
);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  allowed: ReadonlySet<string> = new Set(required),
): boolean {
  return required.every((key) => key in value)
    && Object.keys(value).every((key) => allowed.has(key));
}

/**
 * portable JSON 브러시 스냅샷에서 URI-scheme 충돌을 피하기 위해 인코딩된 내장 질감 타일 ID
 * (`builtin-paper--<id>` / `builtin-pattern--<id>`)를 Studio 런타임 형식(`paper:<id>` / `pattern:<id>`)으로 복원한다.
 */
export function hydratePortableBrushSnapshot(snapshot: unknown): unknown {
  const root = asRecord(snapshot);
  if (!root) return snapshot;
  const dynamics = asRecord(root.brushDynamics);
  if (!dynamics) return root;
  const grain = asRecord(dynamics.grain);
  if (!grain) return root;
  const tile = asRecord(grain.tile);
  if (!tile || tile.kind !== "builtin" || typeof tile.id !== "string") return root;
  const decodedId = decodePortableBuiltinGrainTileId(tile.id);
  if (decodedId === tile.id) return root;
  return {
    ...root,
    brushDynamics: {
      ...dynamics,
      grain: {
        ...grain,
        tile: {
          ...tile,
          id: decodedId,
        },
      },
    },
  };
}

/** 대소문자 혼합 hex를 소문자 `#rrggbb`로 정규화하고 입력 순서를 유지하며 중복을 제거한다. */
export function normalizePortablePaletteColors(colors: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  const limit = Math.min(64, MAX_COLORS_PER_PALETTE);
  for (const color of colors) {
    if (typeof color !== "string") continue;
    const trimmed = color.trim();
    if (!PORTABLE_PALETTE_HEX_COLOR_RE.test(trimmed)) continue;
    const lowered = trimmed.toLowerCase();
    if (seen.has(lowered)) continue;
    seen.add(lowered);
    normalized.push(lowered);
    if (normalized.length >= limit) break;
  }
  return normalized;
}

export function validatePortableBrushDefinition(definition: Record<string, unknown>): string[] {
  if (!exactKeys(definition, ["snapshot"])) return ["브러시 definition 필드가 올바르지 않아요."];
  const rawSnapshot = asRecord(definition.snapshot);
  if (!rawSnapshot || !exactKeys(rawSnapshot, REQUIRED_SNAPSHOT_KEYS, SNAPSHOT_KEYS)) {
    return ["브러시 snapshot 필드가 빠졌거나 알 수 없는 필드가 있어요."];
  }
  const hydrated = asRecord(hydratePortableBrushSnapshot(rawSnapshot));
  if (!hydrated) return ["브러시 snapshot 필드가 빠졌거나 알 수 없는 필드가 있어요."];
  const normalized = sanitizeBrushSnapshot(hydrated);
  const rawDynamics = asRecord(hydrated.brushDynamics);
  const comparable = {
    ...hydrated,
    ...(!("enginePrograms" in hydrated) && normalized.snapshot.enginePrograms === null ? { enginePrograms: null } : {}),
    ...(rawDynamics ? {
      brushDynamics: {
        ...rawDynamics,
        ...(rawDynamics.colorDynamics === undefined ? { colorDynamics: normalized.snapshot.brushDynamics.colorDynamics } : {}),
        ...(rawDynamics.grain === undefined ? { grain: normalized.snapshot.brushDynamics.grain } : {}),
        ...(rawDynamics.tipLayers === undefined ? { tipLayers: normalized.snapshot.brushDynamics.tipLayers } : {}),
      },
    } : {}),
  };
  if (
    normalized.adjustedFields.length > 0
    || canonicalizeCreatorMarketplaceJson(comparable) !== canonicalizeCreatorMarketplaceJson(normalized.snapshot)
  ) {
    return ["브러시 값이 Studio 런타임 범위를 벗어났어요."];
  }
  return [];
}

export function validatePortableFilterDefinition(definition: Record<string, unknown>): string[] {
  if (!exactKeys(definition, ["engine", "values"])) {
    return ["필터 definition 필드가 올바르지 않아요."];
  }
  if (typeof definition.engine !== "string" || !isStudioFilterPackKind(definition.engine)) {
    return ["지원하지 않는 Studio 필터 엔진이에요."];
  }
  const values = asRecord(definition.values);
  if (!values) return ["필터 values는 객체여야 해요."];
  const expected = new Set(
    STUDIO_FILTER_PACK_DEFS[definition.engine].params.map((param) => param.key),
  );
  if (!exactKeys(values, [...expected], expected)) {
    return ["필터 파라미터가 빠졌거나 알 수 없는 값이 있어요."];
  }
  const normalized = normalizeStudioFilterPackValues(
    definition.engine,
    values as StudioFilterPackValues,
  );
  return canonicalizeCreatorMarketplaceJson(values)
    === canonicalizeCreatorMarketplaceJson(normalized)
    ? []
    : ["필터 값이 Studio 런타임 범위를 벗어났어요."];
}

export function validatePortablePaletteDefinition(definition: Record<string, unknown>): string[] {
  if (!exactKeys(definition, ["colors"])) return ["팔레트 definition 필드가 올바르지 않아요."];
  if (!Array.isArray(definition.colors) || definition.colors.length === 0) {
    return ["팔레트는 겹치지 않는 #rrggbb 색상 1~64개여야 해요."];
  }
  const normalized = normalizePortablePaletteColors(definition.colors);
  if (
    normalized.length === 0
    || normalized.length !== definition.colors.length
    || definition.colors.length > Math.min(64, MAX_COLORS_PER_PALETTE)
  ) {
    return ["팔레트는 겹치지 않는 #rrggbb 색상 1~64개여야 해요."];
  }
  return [];
}

export function installPortablePackBrushes(
  pack: StudioCreatorPackDefinition,
  storage: StudioCreatorPackStorage,
  now: number,
  buildRuntimeItemId: (packageId: string, entryId: string) => string,
): StudioCreatorPackInstallStatus {
  const current = listBrushes(storage);
  const existing = new Map(current.map((brush) => [brush.id, brush]));
  const incoming: StudioSavedBrush[] = pack.entries.map((entry) => {
    const id = buildRuntimeItemId(pack.metadata.id, entry.id);
    const previous = existing.get(id);
    const definition = (entry.delivery as { definition: Record<string, unknown> }).definition;
    const snapshot = sanitizeBrushSnapshot(hydratePortableBrushSnapshot(definition.snapshot)).snapshot;
    return {
      ...snapshot,
      id,
      name: entry.name,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      pinned: previous?.pinned ?? false,
      lastUsedAt: previous?.lastUsedAt ?? null,
    };
  });
  const newCount = incoming.filter((brush) => !existing.has(brush.id)).length;
  if (current.length + newCount > MAX_BRUSHES) return "full";
  const result = saveBrushBatchWithResult(storage, incoming);
  return result.status === "saved" ? "installed" : result.status === "full" ? "full" : "storage-error";
}

export function installPortablePackPalettes(
  pack: StudioCreatorPackDefinition,
  storage: StudioCreatorPackStorage,
  now: number,
  buildRuntimeItemId: (packageId: string, entryId: string) => string,
  hasInstalledItems: (pack: StudioCreatorPackDefinition, storage: StudioCreatorPackStorage) => boolean,
): StudioCreatorPackInstallStatus {
  const current = listPalettes(storage);
  const existing = new Map(current.map((palette) => [palette.id, palette]));
  const newCount = pack.entries.filter(
    (entry) => !existing.has(buildRuntimeItemId(pack.metadata.id, entry.id)),
  ).length;
  if (current.length + newCount > MAX_PALETTES) return "full";
  for (const entry of [...pack.entries].reverse()) {
    const id = buildRuntimeItemId(pack.metadata.id, entry.id);
    const previous = existing.get(id);
    const definition = (entry.delivery as { definition: Record<string, unknown> }).definition;
    const palette: StudioNamedPalette = {
      id,
      name: entry.name,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      colors: normalizePortablePaletteColors(definition.colors as readonly unknown[]),
    };
    savePalette(storage, palette);
  }
  return hasInstalledItems(pack, storage) ? "installed" : "storage-error";
}
