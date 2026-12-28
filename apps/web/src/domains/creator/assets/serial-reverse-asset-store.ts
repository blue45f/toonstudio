/**
 * 연재 웹툰 역자산화 메타데이터 사이드카 저장소.
 *
 * asset-metadata-registry.ts 와 같은 단일 키 canonical JSON 스냅샷 패턴으로
 * Studio 로컬 SQLite KV 네임스페이스("serial-asset-provenance-v1")에 저장한다.
 * DB 스키마 변경이나 자산 테이블 확장은 하지 않는다.
 */

import {
  panelImportRightsAssetId,
  parsePanelImportRights,
  type PanelImportRights,
} from "@toonstudio/contracts/panel-import-rights";

import type { StudioAssetRightsMetadata } from "./asset-library";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { requireStudioAtomicKeyValueDatabase, type StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";

export const SERIAL_ASSET_PROVENANCE_KV_NAMESPACE = "serial-asset-provenance-v1";
export const SERIAL_ASSET_PROVENANCE_CATALOG_KEY = "catalog";
export const SERIAL_ASSET_PROVENANCE_REVISION = 1 as const;

export const SERIAL_REVERSE_ASSET_ROLES = [
  "serial-fg",
  "serial-bg",
  "serial-prop",
] as const;
export type SerialReverseAssetRole = (typeof SERIAL_REVERSE_ASSET_ROLES)[number];

export const SERIAL_REVERSE_ASSET_ROLE_LABELS: Readonly<Record<SerialReverseAssetRole, string>> =
  Object.freeze({
    "serial-fg": "연재 전경",
    "serial-bg": "연재 배경",
    "serial-prop": "연재 소품",
  });

const SHA256_HEX_PATTERN = /^(?:sha256:)?([0-9a-f]{64})$/iu;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/iu;
const MAX_TEXT_LENGTH = 160;
const MAX_EPISODE_LENGTH = 48;
const MAX_TAGS = 20;
const MAX_PALETTE_COLORS = 6;
const MAX_CATALOG_WRITE_ATTEMPTS = 4;
export type SerialReverseAssetWriteDatabase = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;

export type SerialReverseAssetRightsMetadata = StudioAssetRightsMetadata & {
  readonly commercialUse: "unknown";
};

export interface SerialReverseAssetMetadata {
  readonly assetId: string;
  readonly contentHash: `sha256:${string}`;
  readonly name: string;
  readonly role: SerialReverseAssetRole;
  readonly episode: string;
  readonly tags: readonly string[];
  readonly palette: readonly string[];
  readonly sourceRights: PanelImportRights;
  readonly aiProvenance?: StudioPublishAiProvenance;
  readonly savedAt: number;
}

export type SerialReverseAssetRightsInput =
  | PanelImportRights
  | (PanelImportRights & { readonly confirmed?: boolean });

export interface SaveSerialReverseAssetInput {
  readonly assetId: string;
  readonly contentHash: string;
  readonly name: string;
  readonly role: SerialReverseAssetRole;
  readonly episode?: string;
  readonly tags?: readonly string[];
  readonly palette?: readonly string[];
  readonly sourceRights: SerialReverseAssetRightsInput | null | undefined;
  readonly aiProvenance?: StudioPublishAiProvenance;
  readonly now?: () => number;
}

export type SerialReverseAssetStoreErrorCode =
  | "rights-not-confirmed"
  | "missing-sha256"
  | "invalid-record"
  | "corrupt-catalog"
  | "catalog-write-conflict"
  | "catalog-identity-conflict";

export class SerialReverseAssetStoreError extends Error {
  readonly code: SerialReverseAssetStoreErrorCode;

  constructor(code: SerialReverseAssetStoreErrorCode, message: string) {
    super(message);
    this.name = "SerialReverseAssetStoreError";
    this.code = code;
  }
}

interface PersistedSerialAssetCatalog {
  readonly revision: typeof SERIAL_ASSET_PROVENANCE_REVISION;
  readonly records: readonly SerialReverseAssetMetadata[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeSha256(value: unknown): `sha256:${string}` | null {
  if (typeof value !== "string") return null;
  const match = SHA256_HEX_PATTERN.exec(value.trim());
  return match ? `sha256:${match[1]!.toLowerCase()}` : null;
}

function normalizeText(value: string, maxLength: number): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, maxLength);
}

function normalizeTags(tags: readonly string[] | undefined): readonly string[] {
  if (!tags || tags.length === 0) return Object.freeze([]);
  const unique = new Set<string>();
  for (const tag of tags) {
    const cleaned = normalizeText(tag, 40);
    if (cleaned) unique.add(cleaned);
    if (unique.size >= MAX_TAGS) break;
  }
  return Object.freeze([...unique]);
}

function normalizePalette(palette: readonly string[] | undefined): readonly string[] {
  if (!palette || palette.length === 0) return Object.freeze([]);
  const unique = new Set<string>();
  for (const color of palette) {
    const trimmed = color.trim().toLowerCase();
    if (HEX_COLOR_PATTERN.test(trimmed)) unique.add(trimmed);
    if (unique.size >= MAX_PALETTE_COLORS) break;
  }
  return Object.freeze([...unique]);
}

function isRole(value: unknown): value is SerialReverseAssetRole {
  return typeof value === "string" && (SERIAL_REVERSE_ASSET_ROLES as readonly string[]).includes(value);
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalStringify(entryValue)}`).join(",")}}`;
}

/**
 * PanelImportRights 생성기(createPanelImportRights)는 confirmed === true 를 이미 강제한다.
 * 여기에 더해 호출자가 { ...rights, confirmed: false } 형태를 넘겨도 fail-closed 로 거부한다.
 */
function requireConfirmedPanelImportRights(
  sourceRights: unknown,
): PanelImportRights {
  if (!isRecord(sourceRights)) {
    throw new SerialReverseAssetStoreError(
      "rights-not-confirmed",
      "권리 확인 기록이 없어 연재 소재 메타데이터를 저장할 수 없어요.",
    );
  }
  if (Object.hasOwn(sourceRights, "confirmed") && sourceRights.confirmed !== true) {
    throw new SerialReverseAssetStoreError(
      "rights-not-confirmed",
      "원고 권리 확인을 완료해야 저장할 수 있어요.",
    );
  }
  const source = isRecord(sourceRights.source) ? sourceRights.source : null;
  if (!source || !normalizeSha256(source.sha256)) {
    throw new SerialReverseAssetStoreError(
      "missing-sha256",
      "원본 파일의 SHA-256 해시가 없어 저장할 수 없어요.",
    );
  }
  const parsed = parsePanelImportRights(sourceRights);
  if (!parsed) {
    throw new SerialReverseAssetStoreError(
      "rights-not-confirmed",
      "권리 확인 기록 형식이 올바르지 않아 저장을 거부했어요.",
    );
  }
  return parsed;
}

/**
 * PanelImportRights 자기 확인 기록을 StudioAsset 권리 메타데이터로 투영한다.
 * 자기 확인은 상업 게시 허용 여부를 보증하지 않으므로 commercialUse 는 항상 "unknown" 으로 둔다.
 */
export function panelImportRightsToStudioAssetRights(
  rights: SerialReverseAssetRightsInput | null | undefined,
): SerialReverseAssetRightsMetadata {
  const parsed = requireConfirmedPanelImportRights(rights);
  const attributionText = parsed.note
    ? parsed.note
    : `원본 ${parsed.source.fileName} (SHA-256 ${parsed.source.sha256.slice(0, 12)}…)`;
  return Object.freeze({
    sourceKind: "local-upload",
    sourceId: panelImportRightsAssetId(parsed),
    licenseId: "custom",
    licenseLabel: "사용자 확인: 직접 권리 보유 또는 이용 허락",
    licenseUrl: null,
    attributionRequired: null,
    attributionText,
    rightsConfirmed: true,
    commercialUse: "unknown",
  });
}

const AI_PROVENANCE_ACTIONS = new Set<StudioPublishAiProvenance["action"]>([
  "generated",
  "edited",
  "translated",
  "other",
]);

function parseAiProvenance(value: unknown): StudioPublishAiProvenance | undefined {
  if (!isRecord(value) || typeof value.action !== "string") return undefined;
  const action = value.action as StudioPublishAiProvenance["action"];
  if (!AI_PROVENANCE_ACTIONS.has(action)) return undefined;
  const transport = value.transport === "server" || value.transport === "byok" ? value.transport : undefined;
  return Object.freeze({
    action,
    ...(typeof value.assetId === "string" ? { assetId: value.assetId } : {}),
    ...(typeof value.provider === "string" ? { provider: value.provider } : {}),
    ...(typeof value.model === "string" ? { model: value.model } : {}),
    ...(transport ? { transport } : {}),
    ...(typeof value.promptVersion === "number" && Number.isFinite(value.promptVersion)
      ? { promptVersion: value.promptVersion }
      : {}),
    ...(typeof value.createdAt === "string" ? { createdAt: value.createdAt } : {}),
  });
}

function parsePersistedRecord(value: unknown): SerialReverseAssetMetadata | null {
  if (!isRecord(value)) return null;
  const assetId = typeof value.assetId === "string" ? normalizeText(value.assetId, MAX_TEXT_LENGTH) : "";
  const contentHash = normalizeSha256(value.contentHash);
  const name = typeof value.name === "string" ? normalizeText(value.name, MAX_TEXT_LENGTH) : "";
  const episode = typeof value.episode === "string" ? normalizeText(value.episode, MAX_EPISODE_LENGTH) : "";
  const savedAt = typeof value.savedAt === "number" && Number.isSafeInteger(value.savedAt) && value.savedAt >= 0
    ? value.savedAt
    : null;
  if (!assetId || !contentHash || !name || !isRole(value.role) || savedAt === null) return null;
  let sourceRights: PanelImportRights;
  try {
    sourceRights = requireConfirmedPanelImportRights(value.sourceRights);
  } catch {
    return null;
  }
  const tags = Array.isArray(value.tags)
    ? normalizeTags(value.tags.filter((item): item is string => typeof item === "string"))
    : Object.freeze([]);
  const palette = Array.isArray(value.palette)
    ? normalizePalette(value.palette.filter((item): item is string => typeof item === "string"))
    : Object.freeze([]);
  const aiProvenance = parseAiProvenance(value.aiProvenance);
  return Object.freeze({
    assetId,
    contentHash,
    name,
    role: value.role,
    episode,
    tags,
    palette,
    sourceRights,
    ...(aiProvenance ? { aiProvenance } : {}),
    savedAt,
  });
}

// 동기 카탈로그 조회(unified-asset-catalog, 기존 sync 삽입 경로)를 위한 메모리 캐시.
const cacheByAssetId = new Map<string, SerialReverseAssetMetadata>();
const cacheByContentHash = new Map<string, SerialReverseAssetMetadata>();

function indexRecordInCache(record: SerialReverseAssetMetadata): void {
  cacheByAssetId.set(record.assetId, record);
  cacheByContentHash.set(record.contentHash, record);
}

function replaceCache(records: readonly SerialReverseAssetMetadata[]): void {
  cacheByAssetId.clear();
  cacheByContentHash.clear();
  for (const record of records) indexRecordInCache(record);
}

async function defaultStore(): Promise<StudioAsyncKeyValueStore> {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  const database = await acquireStudioLocalDatabase();
  return database.asAsyncKeyValueStore(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
}

async function defaultWriteDatabase(): Promise<SerialReverseAssetWriteDatabase> {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
}

async function loadCatalogRecords(store: StudioAsyncKeyValueStore): Promise<SerialReverseAssetMetadata[]> {
  return parseCatalogRecords(await store.get(SERIAL_ASSET_PROVENANCE_CATALOG_KEY));
}

function parseCatalogRecords(raw: string | null): SerialReverseAssetMetadata[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new SerialReverseAssetStoreError(
      "corrupt-catalog",
      `연재 소재 메타데이터 JSON을 읽을 수 없어요: ${(error as Error).message}`,
    );
  }
  if (
    !isRecord(parsed)
    || parsed.revision !== SERIAL_ASSET_PROVENANCE_REVISION
    || !Array.isArray(parsed.records)
  ) {
    throw new SerialReverseAssetStoreError(
      "corrupt-catalog",
      "연재 소재 메타데이터 형식이 올바르지 않아 부분 복원을 거부했어요.",
    );
  }
  const records: SerialReverseAssetMetadata[] = [];
  for (const candidate of parsed.records) {
    const record = parsePersistedRecord(candidate);
    if (!record) {
      throw new SerialReverseAssetStoreError(
        "corrupt-catalog",
        "저장된 연재 소재 메타데이터 중 검증에 실패한 항목이 있어요.",
      );
    }
    records.push(record);
  }
  return records;
}

export async function saveSerialReverseAssetMetadata(
  input: SaveSerialReverseAssetInput,
  database?: SerialReverseAssetWriteDatabase,
  options: { readonly insertOnly?: boolean } = {},
): Promise<SerialReverseAssetMetadata> {
  const assetId = normalizeText(input.assetId, MAX_TEXT_LENGTH);
  const name = normalizeText(input.name, MAX_TEXT_LENGTH);
  if (!assetId || !name || !isRole(input.role)) {
    throw new SerialReverseAssetStoreError(
      "invalid-record",
      "소재 ID, 이름, 역할 정보를 확인해 주세요.",
    );
  }
  const contentHash = normalizeSha256(input.contentHash);
  if (!contentHash) {
    throw new SerialReverseAssetStoreError(
      "missing-sha256",
      "자산 SHA-256 해시가 없어 연재 소재 메타데이터를 저장할 수 없어요.",
    );
  }
  const sourceRights = requireConfirmedPanelImportRights(input.sourceRights);
  const now = input.now ?? Date.now;
  const record: SerialReverseAssetMetadata = Object.freeze({
    assetId,
    contentHash,
    name,
    role: input.role,
    episode: normalizeText(input.episode ?? "", MAX_EPISODE_LENGTH),
    tags: normalizeTags(input.tags),
    palette: normalizePalette(input.palette),
    sourceRights,
    ...(input.aiProvenance ? { aiProvenance: Object.freeze({ ...input.aiProvenance }) } : {}),
    savedAt: Math.max(0, Math.floor(now())),
  });

  const target = database ?? (await defaultWriteDatabase());
  for (let attempt = 0; attempt < MAX_CATALOG_WRITE_ATTEMPTS; attempt += 1) {
    const raw = await target.kvGet(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, SERIAL_ASSET_PROVENANCE_CATALOG_KEY);
    const records = parseCatalogRecords(raw);
    if (options.insertOnly) {
      const existing = records.find((entry) => entry.assetId === record.assetId);
      if (existing) {
        if (existing.contentHash !== record.contentHash || existing.role !== record.role) {
          throw new SerialReverseAssetStoreError("catalog-identity-conflict", "같은 소재 ID의 기존 등록 내용이 달라 수정하지 않았어요.");
        }
        if (!database) replaceCache(records);
        else indexRecordInCache(existing);
        return existing;
      }
    }
    const next = records
      .filter((entry) => entry.assetId !== record.assetId)
      .concat(record)
      .sort((a, b) => (a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0));
    const payload: PersistedSerialAssetCatalog = {
      revision: SERIAL_ASSET_PROVENANCE_REVISION,
      records: next,
    };
    const committed = await target.kvCompareAndSet(
      SERIAL_ASSET_PROVENANCE_KV_NAMESPACE, SERIAL_ASSET_PROVENANCE_CATALOG_KEY,
      raw, canonicalStringify(payload),
    );
    if (!committed) continue;
    if (!database) replaceCache(next);
    else indexRecordInCache(record);
    return record;
  }
  throw new SerialReverseAssetStoreError(
    "catalog-write-conflict",
    "다른 소재의 저장과 겹쳤어요. 기존 기록은 유지했으니 다시 시도해 주세요.",
  );
}

export async function readSerialReverseAssetMetadata(
  assetIdOrHash: string | null | undefined,
  store?: StudioAsyncKeyValueStore,
): Promise<SerialReverseAssetMetadata | null> {
  if (!assetIdOrHash) return null;
  const key = assetIdOrHash.trim();
  if (!key) return null;
  const normalizedHash = normalizeSha256(key);
  const targetStore = store ?? (await defaultStore());
  const records = await loadCatalogRecords(targetStore);
  if (!store) replaceCache(records);
  else for (const record of records) indexRecordInCache(record);
  const found = records.find(
    (entry) => entry.assetId === key || (normalizedHash !== null && entry.contentHash === normalizedHash),
  );
  return found ?? null;
}

export async function listSerialReverseAssetMetadata(
  role?: SerialReverseAssetRole,
  store?: StudioAsyncKeyValueStore,
): Promise<readonly SerialReverseAssetMetadata[]> {
  const targetStore = store ?? (await defaultStore());
  const records = await loadCatalogRecords(targetStore);
  if (!store) replaceCache(records);
  else for (const record of records) indexRecordInCache(record);
  const sorted = [...records].sort((a, b) => b.savedAt - a.savedAt || (a.assetId < b.assetId ? -1 : 1));
  return Object.freeze(role ? sorted.filter((entry) => entry.role === role) : sorted);
}

export async function loadSerialReverseAssetCache(
  store?: StudioAsyncKeyValueStore,
): Promise<readonly SerialReverseAssetMetadata[]> {
  return listSerialReverseAssetMetadata(undefined, store);
}

/** 동기 조회용 캐시 읽기. 저장 또는 loadSerialReverseAssetCache 호출 뒤 값을 돌려준다. */
export function peekSerialReverseAssetMetadata(
  assetIdOrHash: string | null | undefined,
): SerialReverseAssetMetadata | null {
  if (!assetIdOrHash) return null;
  const key = assetIdOrHash.trim();
  if (!key) return null;
  const direct = cacheByAssetId.get(key);
  if (direct) return direct;
  const normalizedHash = normalizeSha256(key);
  return normalizedHash ? (cacheByContentHash.get(normalizedHash) ?? null) : null;
}

export function clearSerialReverseAssetCacheForTests(): void {
  cacheByAssetId.clear();
  cacheByContentHash.clear();
}
