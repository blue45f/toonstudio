/**
 * 일관성 소재 비파괴 보호 및 30일 로컬 스냅샷 보관함.
 *
 * - 소재 외형 메모나 참조 이미지가 이미 존재하면 일괄 조립·가져오기에서 덮어쓰지 않는다.
 * - 외형을 수정하거나 비우기 직전의 원본 스냅샷을 30일간 보관해
 *   저장에 성공한 경우 보관 기한 안에 복원을 지원한다. 원고에 포함된 사본은 별개다.
 * - 기기 내장 SQLite/OPFS 저장소를 우선 사용하고, 미지원 환경에서는
 *   세션 저장소와 메모리 캐시로 안전하게 폴백한다.
 */
import { acquireStudioLocalDatabase } from "../../workspace/local-database-runtime";

// 이미지 휴지통과 같은 복구 기간을 유지한다. 원고 자체를 만료 처리하지 않는다.
export const MAX_RETENTION_DAYS = 30;
export const MAX_RETENTION_MS = MAX_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const SNAPSHOT_SQLITE_NAMESPACE = "studio-story-asset-snapshots";
const SNAPSHOT_SESSION_PREFIX = "toonstudio:story-asset-snapshots:v1:";

export interface StoryAssetVisualSnapshot {
  readonly visualNote: string;
  readonly referenceImageDataUrl?: string;
  readonly costumeOrMaterial: string;
  readonly savedAtIso: string;
}

export interface StoredAssetSnapshotRecord {
  readonly assetId: string;
  readonly projectId: string;
  readonly assetName: string;
  readonly snapshot: StoryAssetVisualSnapshot;
  readonly expiresAtIso: string;
}

const memoryVault = new Map<string, readonly StoredAssetSnapshotRecord[]>();

function vaultKey(projectId: string): string {
  const normalized = projectId.trim() || "default";
  return `${SNAPSHOT_SESSION_PREFIX}${encodeURIComponent(normalized)}`;
}

/**
 * 소재에 이미 외형 메모나 참조 이미지가 들어 있어 일괄 덮어쓰기로부터 보호해야 하는지 판별한다.
 */
export function hasProtectedAssetAppearance(asset: {
  readonly visualNote?: string;
  readonly referenceImageDataUrl?: string;
  readonly imageRef?: string;
  readonly generatedImage?: { readonly dataUrl: string };
}): boolean {
  return (
    Boolean(asset.visualNote && asset.visualNote.trim().length > 0) ||
    Boolean(asset.referenceImageDataUrl && asset.referenceImageDataUrl.trim().length > 0) ||
    Boolean(asset.imageRef && asset.imageRef.trim().length > 0) || Boolean(asset.generatedImage?.dataUrl)
  );
}

/**
 * 스냅샷 저장 시각이 30일 보관 기한을 넘겼는지 확인한다.
 */
export function isSnapshotExpired(
  savedAtIso: string,
  nowMs: number = Date.now(),
): boolean {
  const parsed = Date.parse(savedAtIso);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed > MAX_RETENTION_MS;
}

export function createAssetVisualSnapshot(input: {
  readonly visualNote: string;
  readonly referenceImageDataUrl?: string;
  readonly costumeOrMaterial: string;
  readonly nowIso?: string;
}): StoryAssetVisualSnapshot {
  const savedAtIso = input.nowIso ?? new Date().toISOString();
  return Object.freeze({
    visualNote: input.visualNote,
    ...(input.referenceImageDataUrl
      ? { referenceImageDataUrl: input.referenceImageDataUrl }
      : {}),
    costumeOrMaterial: input.costumeOrMaterial,
    savedAtIso,
  });
}

export function pruneExpiredSnapshots(
  records: readonly StoredAssetSnapshotRecord[],
  nowMs: number = Date.now(),
): readonly StoredAssetSnapshotRecord[] {
  return Object.freeze(
    records.filter((record) => !isSnapshotExpired(record.snapshot.savedAtIso, nowMs)),
  );
}

function parseStoredRecords(raw: string | null): readonly StoredAssetSnapshotRecord[] {
  if (!raw) return Object.freeze([]);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return Object.freeze([]);
    const valid: StoredAssetSnapshotRecord[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof (item as Partial<StoredAssetSnapshotRecord>).assetId === "string" &&
        typeof (item as Partial<StoredAssetSnapshotRecord>).projectId === "string" &&
        (item as Partial<StoredAssetSnapshotRecord>).snapshot &&
        typeof (item as Partial<StoredAssetSnapshotRecord>).snapshot?.savedAtIso === "string"
      ) {
        valid.push(item as StoredAssetSnapshotRecord);
      }
    }
    return Object.freeze(valid);
  } catch {
    return Object.freeze([]);
  }
}

function readSessionRecords(projectId: string): readonly StoredAssetSnapshotRecord[] {
  const key = vaultKey(projectId);
  const fromMemory = memoryVault.get(key);
  if (fromMemory) return fromMemory;
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const parsed = parseStoredRecords(raw);
        memoryVault.set(key, parsed);
        return parsed;
      }
    } catch {
      return Object.freeze([]);
    }
  }
  return Object.freeze([]);
}

function writeSessionRecords(
  projectId: string,
  records: readonly StoredAssetSnapshotRecord[],
): void {
  const key = vaultKey(projectId);
  memoryVault.set(key, records);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(key, JSON.stringify(records));
    } catch {
      // 세션 저장소가 제한된 환경에서도 메모리 보관함을 유지한다.
    }
  }
}

async function persistRecordsToSqlite(
  projectId: string,
  records: readonly StoredAssetSnapshotRecord[],
): Promise<void> {
  if (typeof Worker === "undefined") return;
  try {
    const db = await acquireStudioLocalDatabase();
    const store = db.asAsyncKeyValueStore(SNAPSHOT_SQLITE_NAMESPACE);
    await store.set(vaultKey(projectId), JSON.stringify(records));
  } catch {
    // 오프라인/테스트 환경에서는 세션·메모리 폴백으로 안전하게 이어간다.
  }
}

/**
 * 소재의 원본 외형 스냅샷을 30일 보관함에 저장한다(만료된 항목은 자동 정리).
 */
export function saveAssetSnapshotToVault(
  projectId: string,
  assetId: string,
  assetName: string,
  snapshot: StoryAssetVisualSnapshot,
  nowMs: number = Date.now(),
): StoredAssetSnapshotRecord {
  const savedMs = Number.isFinite(Date.parse(snapshot.savedAtIso))
    ? Date.parse(snapshot.savedAtIso)
    : nowMs;
  const record: StoredAssetSnapshotRecord = Object.freeze({
    assetId,
    projectId: projectId.trim() || "default",
    assetName,
    snapshot,
    expiresAtIso: new Date(savedMs + MAX_RETENTION_MS).toISOString(),
  });
  const active = pruneExpiredSnapshots(readSessionRecords(projectId), nowMs).filter(
    (entry) => entry.assetId !== assetId,
  );
  const next = Object.freeze([record, ...active].slice(0, 64));
  writeSessionRecords(projectId, next);
  void persistRecordsToSqlite(projectId, next);
  return record;
}

/**
 * 특정 소재의 30일 이내 원본 스냅샷을 조회한다(만료되었으면 null).
 */
export function loadAssetSnapshotFromVault(
  projectId: string,
  assetId: string,
  nowMs: number = Date.now(),
): StoryAssetVisualSnapshot | null {
  const active = pruneExpiredSnapshots(readSessionRecords(projectId), nowMs);
  writeSessionRecords(projectId, active);
  const hit = active.find((entry) => entry.assetId === assetId);
  return hit ? hit.snapshot : null;
}

export function listActiveAssetSnapshots(
  projectId: string,
  nowMs: number = Date.now(),
): readonly StoredAssetSnapshotRecord[] {
  const active = pruneExpiredSnapshots(readSessionRecords(projectId), nowMs);
  writeSessionRecords(projectId, active);
  return active;
}

export async function hydrateAssetSnapshotVault(
  projectId: string,
  nowMs: number = Date.now(),
): Promise<readonly StoredAssetSnapshotRecord[]> {
  if (typeof Worker !== "undefined") {
    try {
      const db = await acquireStudioLocalDatabase();
      const store = db.asAsyncKeyValueStore(SNAPSHOT_SQLITE_NAMESPACE);
      const raw = await store.get(vaultKey(projectId));
      const parsed = pruneExpiredSnapshots(parseStoredRecords(raw), nowMs);
      if (parsed.length > 0) {
        writeSessionRecords(projectId, parsed);
        return parsed;
      }
    } catch {
      // 기기 DB 미가용 시 현재 세션/메모리 스냅샷을 반환한다.
    }
  }
  return listActiveAssetSnapshots(projectId, nowMs);
}

export function clearAssetSnapshotVaultForTest(): void {
  memoryVault.clear();
}

/**
 * 결정론적 파일명 시드 또는 평균 sRGB 채널(0~255)에서 OKLCH 시맨틱 스와치 토큰을 계산한다.
 */
export function computeOklchSwatchFromChannels(
  redByte: number,
  greenByte: number,
  blueByte: number,
): string {
  const toLinear = (channel: number): number => {
    const s = Math.max(0, Math.min(255, channel)) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = toLinear(redByte);
  const g = toLinear(greenByte);
  const b = toLinear(blueByte);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const okL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const lightness = Math.max(0.36, Math.min(0.82, okL));
  const chroma = Math.max(0.06, Math.min(0.22, Math.hypot(okA, okB)));
  const hueRaw = (Math.atan2(okB, okA) * 180) / Math.PI;
  const hue = Math.round(hueRaw < 0 ? hueRaw + 360 : hueRaw);
  return `oklch(${lightness.toFixed(2)} ${chroma.toFixed(2)} ${hue})`;
}

export function deriveDeterministicOklchSwatch(seed: string): string {
  let hash = 2166136261;
  for (let idx = 0; idx < seed.length; idx += 1) {
    hash ^= seed.charCodeAt(idx);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  const chroma = (0.13 + ((Math.abs(hash >> 8) % 8) * 0.01)).toFixed(2);
  const lightness = (0.58 + ((Math.abs(hash >> 16) % 14) * 0.01)).toFixed(2);
  return `oklch(${lightness} ${chroma} ${hue})`;
}
