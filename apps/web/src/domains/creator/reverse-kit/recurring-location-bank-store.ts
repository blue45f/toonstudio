/**
 * 반복 로케이션 뱅크 SQLite KV 저장소(`studio-recurring-location-bank`).
 *
 * - 트랙 E 역세계관(`NamedFrequencyEntry`, kind === "location") 빈도표를 locationId slug 기준으로 가져온다.
 * - 트랙 A `serial-reverse-asset-store` 의 `serial-bg` 자산 ID 와 팔레트·조명 메모·권리 요약을 연결한다.
 * - 자기 확인 역자산은 법률 인증이 아니므로 `verifiedCommercial` 을 기본 `false` 로 유지한다.
 */

import type { SerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import type { NamedFrequencyEntry } from "../storyworld/reverse-analysis/reverse-analysis-types";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  parseBackgroundPerspectiveEstimate,
  type BackgroundPerspectiveEstimate,
} from "./reverse-perspective-estimator";

export const RECURRING_LOCATION_BANK_KV_NAMESPACE = "studio-recurring-location-bank";
export const RECURRING_LOCATION_BANK_KEY = "catalog";
export const RECURRING_LOCATION_BANK_REVISION = 1 as const;

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;
const MAX_LOCATIONS = 200;
const MAX_PALETTE = 6;
const MAX_CAS_ATTEMPTS = 4;

export type RecurringLocationStore = StudioAsyncKeyValueStore & {
  readonly kvGet?: (namespace: string, key: string) => Promise<string | null>;
  readonly kvCompareAndSet?: (
    namespace: string,
    key: string,
    expected: string | null,
    next: string | null,
  ) => Promise<boolean>;
};

export type LocationBasis = "measured" | "inferred" | "manual";

export interface RecurringLocationRecord {
  readonly locationId: string;
  readonly nameKo: string;
  readonly appearances: readonly number[];
  readonly appearanceCount: number;
  readonly basis: LocationBasis;
  readonly bgAssetIds: readonly string[];
  readonly bg3dSceneRef?: string;
  readonly paletteHex: readonly string[];
  readonly lightingNote: string;
  readonly cameraEstimate?: BackgroundPerspectiveEstimate;
  readonly sourceRightsSummary: string;
  readonly verifiedCommercial: boolean;
  readonly updatedAt: number;
}

export interface UpsertRecurringLocationInput {
  readonly locationId?: string;
  readonly nameKo: string;
  readonly appearances?: readonly number[];
  readonly appearanceCount?: number;
  readonly basis?: LocationBasis;
  readonly bgAssetIds?: readonly string[];
  readonly bg3dSceneRef?: string;
  readonly paletteHex?: readonly string[];
  readonly lightingNote?: string;
  readonly cameraEstimate?: BackgroundPerspectiveEstimate | null;
  readonly sourceRightsSummary?: string;
  readonly verifiedCommercial?: boolean;
  readonly mergeExisting?: boolean;
  readonly now?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: string, maxLength: number): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, maxLength);
}

function deterministicLocationHash(text: string): string {
  // 2개 독립 32비트 FNV-1a 시드를 결합해 비ASCII/한자·가나 이름 충돌을 방지한다.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((code << 7) | (code >>> 25)), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`.slice(0, 12);
}

export function slugifyLocationId(raw: string): string {
  const trimmed = raw.replace(/\s+/gu, " ").trim();
  if (!trimmed) return "location";
  const normalized = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9가-힣_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  const hasNonAsciiNonHangul = /[^\p{ASCII}가-힣]/u.test(trimmed);
  if (!normalized) {
    return `loc-${deterministicLocationHash(trimmed.toLowerCase())}`;
  }
  if (hasNonAsciiNonHangul) {
    const suffix = deterministicLocationHash(trimmed.toLowerCase());
    return `${normalized.slice(0, 51)}-${suffix}`;
  }
  return normalized.slice(0, 64);
}

function normalizeEpisodes(values: readonly number[] | undefined): readonly number[] {
  if (!values || values.length === 0) return Object.freeze([]);
  const unique = new Set<number>();
  for (const ep of values) {
    if (typeof ep === "number" && Number.isSafeInteger(ep) && ep > 0 && ep <= 10_000) {
      unique.add(ep);
    }
  }
  return Object.freeze([...unique].sort((a, b) => a - b));
}

function normalizePalette(values: readonly string[] | undefined): readonly string[] {
  if (!values || values.length === 0) return Object.freeze([]);
  const unique = new Set<string>();
  for (const hex of values) {
    const cleaned = hex.trim().toLowerCase();
    if (HEX_COLOR_RE.test(cleaned)) unique.add(cleaned);
    if (unique.size >= MAX_PALETTE) break;
  }
  return Object.freeze([...unique]);
}

function normalizeIds(values: readonly string[] | undefined): readonly string[] {
  if (!values || values.length === 0) return Object.freeze([]);
  const unique = new Set<string>();
  for (const id of values) {
    const cleaned = cleanText(id, 120);
    if (cleaned) unique.add(cleaned);
  }
  return Object.freeze([...unique].sort());
}

function parseLocationRecord(value: unknown): RecurringLocationRecord | null {
  if (!isRecord(value)) return null;
  if (typeof value.locationId !== "string" || !value.locationId.trim()) return null;
  if (typeof value.nameKo !== "string" || !value.nameKo.trim()) return null;
  const basis: LocationBasis =
    value.basis === "measured" || value.basis === "inferred" || value.basis === "manual"
      ? value.basis
      : "manual";
  const appearances = Array.isArray(value.appearances)
    ? normalizeEpisodes(value.appearances.filter((n): n is number => typeof n === "number"))
    : Object.freeze([]);
  const bgAssetIds = Array.isArray(value.bgAssetIds)
    ? normalizeIds(value.bgAssetIds.filter((s): s is string => typeof s === "string"))
    : Object.freeze([]);
  const paletteHex = Array.isArray(value.paletteHex)
    ? normalizePalette(value.paletteHex.filter((s): s is string => typeof s === "string"))
    : Object.freeze([]);
  const bg3dSceneRef = typeof value.bg3dSceneRef === "string" && value.bg3dSceneRef.trim()
    ? cleanText(value.bg3dSceneRef, 120)
    : undefined;
  const cameraEstimate = parseBackgroundPerspectiveEstimate(value.cameraEstimate) ?? undefined;
  const appearanceCount = typeof value.appearanceCount === "number" && Number.isSafeInteger(value.appearanceCount) && value.appearanceCount >= 0
    ? value.appearanceCount
    : appearances.length;
  const updatedAt = typeof value.updatedAt === "number" && Number.isSafeInteger(value.updatedAt) && value.updatedAt >= 0
    ? value.updatedAt
    : 0;
  return Object.freeze({
    locationId: slugifyLocationId(value.locationId),
    nameKo: cleanText(value.nameKo, 80),
    appearances,
    appearanceCount,
    basis,
    bgAssetIds,
    ...(bg3dSceneRef ? { bg3dSceneRef } : {}),
    paletteHex,
    lightingNote: typeof value.lightingNote === "string" ? cleanText(value.lightingNote, 240) : "",
    ...(cameraEstimate ? { cameraEstimate } : {}),
    sourceRightsSummary: typeof value.sourceRightsSummary === "string"
      ? cleanText(value.sourceRightsSummary, 200)
      : "연결 배경 자산 없음",
    verifiedCommercial: value.verifiedCommercial === true,
    updatedAt,
  });
}

const DEFAULT_STORE_LOCK = Object.freeze({});
const locationStoreMutexes = new WeakMap<object, Promise<void>>();

async function withLocationStoreMutex<T>(
  storeKey: object,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = locationStoreMutexes.get(storeKey) ?? Promise.resolve();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => gate, () => gate);
  locationStoreMutexes.set(storeKey, tail);
  await previous.catch(() => undefined);
  try {
    return await operation();
  } finally {
    release();
    if (locationStoreMutexes.get(storeKey) === tail) {
      locationStoreMutexes.delete(storeKey);
    }
  }
}

async function defaultStore(): Promise<RecurringLocationStore> {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  const database = await acquireStudioLocalDatabase();
  const kv = database.asAsyncKeyValueStore(RECURRING_LOCATION_BANK_KV_NAMESPACE);
  const atomic = "kvCompareAndSet" in database && typeof database.kvCompareAndSet === "function"
    ? database as {
      readonly kvGet: (namespace: string, key: string) => Promise<string | null>;
      readonly kvCompareAndSet: (
        namespace: string,
        key: string,
        expected: string | null,
        next: string | null,
      ) => Promise<boolean>;
    }
    : null;
  return {
    get: (key) => kv.get(key),
    set: (key, value) => kv.set(key, value),
    delete: (key) => kv.delete(key),
    ...(atomic
      ? {
        kvGet: (namespace, key) => atomic.kvGet(namespace, key),
        kvCompareAndSet: (namespace, key, expected, next) =>
          atomic.kvCompareAndSet(namespace, key, expected, next),
      }
      : {}),
  };
}

function parseLocationCatalogRaw(raw: string | null): RecurringLocationRecord[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`로케이션 뱅크 저장소를 읽지 못했어요: ${(error as Error).message}`, { cause: error });
  }
  if (!isRecord(parsed) || parsed.revision !== RECURRING_LOCATION_BANK_REVISION || !Array.isArray(parsed.records)) {
    throw new Error("로케이션 뱅크 저장소 형식이 올바르지 않아요.");
  }
  const items: RecurringLocationRecord[] = [];
  for (const row of parsed.records) {
    const valid = parseLocationRecord(row);
    if (!valid) throw new Error("저장된 로케이션 뱅크 항목 중 손상된 항목이 있어요.");
    items.push(valid);
  }
  return items;
}

function serializeLocationCatalog(records: readonly RecurringLocationRecord[]): string {
  const sorted = [...records]
    .sort((a, b) => b.appearanceCount - a.appearanceCount || a.locationId.localeCompare(b.locationId))
    .slice(0, MAX_LOCATIONS);
  return JSON.stringify({ revision: RECURRING_LOCATION_BANK_REVISION, records: sorted });
}

async function mutateLocationCatalog<T>(
  store: RecurringLocationStore | undefined,
  transform: (existing: readonly RecurringLocationRecord[]) => {
    readonly next: readonly RecurringLocationRecord[];
    readonly result: T;
    readonly changed: boolean;
  },
): Promise<T> {
  const lockKey = store ?? DEFAULT_STORE_LOCK;
  return withLocationStoreMutex(lockKey, async () => {
    const target = store ?? (await defaultStore());
    const hasCas = typeof target.kvCompareAndSet === "function";
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const raw = typeof target.kvGet === "function"
        ? await target.kvGet(RECURRING_LOCATION_BANK_KV_NAMESPACE, RECURRING_LOCATION_BANK_KEY)
        : await target.get(RECURRING_LOCATION_BANK_KEY);
      const existing = parseLocationCatalogRaw(raw);
      const { next, result, changed } = transform(existing);
      if (!changed) return result;
      const serialized = serializeLocationCatalog(next);
      if (hasCas) {
        const committed = await target.kvCompareAndSet!(
          RECURRING_LOCATION_BANK_KV_NAMESPACE,
          RECURRING_LOCATION_BANK_KEY,
          raw,
          serialized,
        );
        if (!committed) continue;
        return result;
      }
      await target.set(RECURRING_LOCATION_BANK_KEY, serialized);
      return result;
    }
    throw new Error("다른 로케이션 저장과 겹쳤어요. 기존 목록은 유지했으니 다시 시도해 주세요.");
  });
}

export async function listRecurringLocations(
  store?: RecurringLocationStore,
): Promise<readonly RecurringLocationRecord[]> {
  const target = store ?? (await defaultStore());
  const raw = typeof target.kvGet === "function"
    ? await target.kvGet(RECURRING_LOCATION_BANK_KV_NAMESPACE, RECURRING_LOCATION_BANK_KEY)
    : await target.get(RECURRING_LOCATION_BANK_KEY);
  const records = parseLocationCatalogRaw(raw);
  return Object.freeze(
    [...records].sort((a, b) => b.appearanceCount - a.appearanceCount || a.locationId.localeCompare(b.locationId)),
  );
}

export async function upsertRecurringLocation(
  input: UpsertRecurringLocationInput,
  store?: RecurringLocationStore,
): Promise<RecurringLocationRecord> {
  const nameKo = cleanText(input.nameKo, 80);
  if (!nameKo) throw new Error("장소 이름을 입력해 주세요.");
  const locationId = slugifyLocationId(input.locationId ?? nameKo);
  const inputBgAssetIds = normalizeIds(input.bgAssetIds);
  const inputAppearances = normalizeEpisodes(input.appearances);
  const inputPalette = normalizePalette(input.paletteHex);
  const parsedCameraEstimate = input.cameraEstimate === null
    ? undefined
    : parseBackgroundPerspectiveEstimate(input.cameraEstimate) ?? undefined;
  const inputLightingNote = cleanText(input.lightingNote ?? "", 240);
  const inputBg3dSceneRef = input.bg3dSceneRef?.trim()
    ? cleanText(input.bg3dSceneRef, 120)
    : undefined;
  const updatedAt = Math.max(0, Math.floor((input.now ?? Date.now)()));

  return mutateLocationCatalog(store, (existing) => {
    const prev = input.mergeExisting === true
      ? existing.find((entry) => entry.locationId === locationId)
      : undefined;

    const appearances = prev
      ? normalizeEpisodes([...prev.appearances, ...inputAppearances])
      : inputAppearances;
    const bgAssetIds = prev
      ? normalizeIds([...prev.bgAssetIds, ...inputBgAssetIds])
      : inputBgAssetIds;
    const paletteHex = prev
      ? normalizePalette([...inputPalette, ...prev.paletteHex])
      : inputPalette;

    const inputCount = input.appearanceCount ?? inputAppearances.length;
    let appearanceCount = inputCount;
    if (prev) {
      const prevEpisodes = new Set(prev.appearances);
      const hasNewEpisode = inputAppearances.some((ep) => !prevEpisodes.has(ep));
      appearanceCount = hasNewEpisode
        ? prev.appearanceCount + inputCount
        : Math.max(prev.appearanceCount, inputCount);
    }

    const lightingNote = prev
      ? (inputLightingNote || prev.lightingNote)
      : inputLightingNote;
    const cameraEstimate = prev
      ? (input.cameraEstimate === null ? undefined : (parsedCameraEstimate ?? prev.cameraEstimate))
      : parsedCameraEstimate;
    const bg3dSceneRef = prev
      ? (inputBg3dSceneRef ?? prev.bg3dSceneRef)
      : inputBg3dSceneRef;
    const defaultSummary = bgAssetIds.length > 0
      ? `연재 배경 자산 ${bgAssetIds.length}건 연결(자기 확인 · 상업 검증 별도 필요)`
      : "연결 배경 자산 없음";
    const sourceRightsSummary = input.sourceRightsSummary !== undefined
      ? cleanText(input.sourceRightsSummary, 200)
      : bgAssetIds.length > 0 || !prev
        ? defaultSummary
        : prev.sourceRightsSummary;

    const record: RecurringLocationRecord = Object.freeze({
      locationId,
      nameKo,
      appearances,
      appearanceCount,
      basis: input.basis ?? prev?.basis ?? "manual",
      bgAssetIds,
      ...(bg3dSceneRef ? { bg3dSceneRef } : {}),
      paletteHex,
      lightingNote,
      ...(cameraEstimate ? { cameraEstimate } : {}),
      sourceRightsSummary,
      // 자기 확인 역자산(serial-bg)만 연결된 경우 상업 검증 완료로 올리지 않는다.
      verifiedCommercial: input.verifiedCommercial === true && bgAssetIds.length === 0,
      updatedAt,
    });

    return {
      next: existing.filter((entry) => entry.locationId !== locationId).concat(record),
      result: record,
      changed: true,
    };
  });
}

export async function deleteRecurringLocation(
  locationId: string,
  store?: RecurringLocationStore,
): Promise<boolean> {
  const normalizedId = slugifyLocationId(locationId);
  return mutateLocationCatalog(store, (existing) => {
    const next = existing.filter((entry) => entry.locationId !== normalizedId);
    const changed = next.length !== existing.length;
    return { next, result: changed, changed };
  });
}

function matchSerialBgAssetsForLocation(
  locationName: string,
  serialBgAssets: readonly SerialReverseAssetMetadata[],
): readonly SerialReverseAssetMetadata[] {
  const key = locationName.replace(/\s+/gu, "").toLowerCase();
  if (!key) return [];
  return serialBgAssets.filter((asset) => {
    if (asset.role !== "serial-bg") return false;
    const assetName = asset.name.replace(/\s+/gu, "").toLowerCase();
    const tagMatch = asset.tags.some((tag) => {
      const cleanTag = tag.replace(/\s+/gu, "").toLowerCase();
      return cleanTag.length > 0 && (cleanTag.includes(key) || key.includes(cleanTag));
    });
    return assetName.includes(key) || tagMatch;
  });
}

/**
 * 트랙 E 역세계관 반복 로케이션 빈도표(`NamedFrequencyEntry[]`)를 기존 로케이션 뱅크와 병합하고
 * 트랙 A `serial-bg` 자산을 이름/태그 기준으로 자동 매핑한다(순수 함수).
 */
export function importLocationsFromReverseWorldview(
  entries: readonly NamedFrequencyEntry[],
  options: {
    readonly existing?: readonly RecurringLocationRecord[];
    readonly serialBgAssets?: readonly SerialReverseAssetMetadata[];
    readonly now?: () => number;
  } = {},
): readonly RecurringLocationRecord[] {
  const now = Math.max(0, Math.floor((options.now ?? Date.now)()));
  const serialBgAssets = options.serialBgAssets ?? [];
  const merged = new Map<string, RecurringLocationRecord>();
  for (const row of options.existing ?? []) {
    merged.set(row.locationId, row);
  }

  for (const entry of entries) {
    if (entry.kind !== "location") continue;
    const nameKo = cleanText(entry.name, 80);
    if (!nameKo) continue;
    const locationId = slugifyLocationId(entry.id || nameKo);
    const prev = merged.get(locationId);
    const matchedBg = matchSerialBgAssetsForLocation(nameKo, serialBgAssets);
    const bgAssetIds = normalizeIds([
      ...(prev?.bgAssetIds ?? []),
      ...matchedBg.map((asset) => asset.assetId),
    ]);
    const appearances = normalizeEpisodes([
      ...(prev?.appearances ?? []),
      ...entry.episodeNumbers,
    ]);
    const matchedPalettes = matchedBg.flatMap((asset) => asset.palette);
    const paletteHex = prev && prev.paletteHex.length > 0
      ? prev.paletteHex
      : normalizePalette(matchedPalettes);
    const sourceRightsSummary = bgAssetIds.length > 0
      ? `연재 배경 자기 확인 ${bgAssetIds.length}건 연결(상업 검증 별도 필요)`
      : prev?.sourceRightsSummary ?? "연결 배경 자산 없음";
    merged.set(
      locationId,
      Object.freeze({
        locationId,
        nameKo: prev?.nameKo ?? nameKo,
        appearances,
        appearanceCount: Math.max(prev?.appearanceCount ?? 0, entry.count, appearances.length),
        basis: prev?.basis === "measured" || entry.basis === "measured" ? "measured" : entry.basis,
        bgAssetIds,
        ...(prev?.bg3dSceneRef ? { bg3dSceneRef: prev.bg3dSceneRef } : {}),
        paletteHex,
        lightingNote: prev?.lightingNote ?? "",
        ...(prev?.cameraEstimate ? { cameraEstimate: prev.cameraEstimate } : {}),
        sourceRightsSummary,
        verifiedCommercial: bgAssetIds.length > 0 ? false : (prev?.verifiedCommercial ?? false),
        updatedAt: now,
      }),
    );
  }

  return Object.freeze(
    [...merged.values()].sort((a, b) => b.appearanceCount - a.appearanceCount || a.locationId.localeCompare(b.locationId)),
  );
}

export async function persistImportedLocationsFromReverseWorldview(
  entries: readonly NamedFrequencyEntry[],
  options: {
    readonly serialBgAssets?: readonly SerialReverseAssetMetadata[];
    readonly now?: () => number;
    readonly store?: RecurringLocationStore;
  } = {},
): Promise<readonly RecurringLocationRecord[]> {
  return mutateLocationCatalog(options.store, (existing) => {
    const next = importLocationsFromReverseWorldview(entries, {
      existing,
      serialBgAssets: options.serialBgAssets,
      now: options.now,
    });
    return { next, result: next, changed: true };
  });
}
