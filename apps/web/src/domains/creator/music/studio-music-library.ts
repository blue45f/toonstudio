/** Device-local music uses the shared SQLite/OPFS authority, never a second browser database. */
import type { StudioLocalDatabase } from "../workspace/local-database";
import type { LocalMusicTrack } from "./studio-music-client";
import type {
  MusicProviderId,
  MusicTrackMetadata,
} from "@toonstudio/contracts/studio-music";

import {
  isMp3,
  isWav,
  MUSIC_IMPORTED_MAX_BYTES,
  MUSIC_IMPORTED_MP3_FORMAT,
  MUSIC_IMPORTED_WAV_FORMAT,
  MUSIC_LEGACY_OUTPUT_FORMAT,
  MUSIC_MAX_BYTES,
  MUSIC_OUTPUT_FORMAT,
  MUSIC_TERMS_URL,
  musicMimeType,
  parseMusicBrief,
} from "@toonstudio/contracts/studio-music";

export const MUSIC_LIBRARY_NAMESPACE = "studio-music-library-v1";
const MAX_TRACKS = 20;
const MAX_BASE64_LENGTH = Math.ceil(MUSIC_IMPORTED_MAX_BYTES / 3) * 4;
const MAX_ROW_LENGTH = MAX_BASE64_LENGTH + 40_000;
const PROVIDERS = new Set<MusicProviderId>([
  "elevenlabs",
  "ace-step-local",
  "adobe-firefly",
  "soundverse",
  "suno",
  "stable-audio",
  "mubert",
  "udio",
  "external",
]);
type Database = Pick<StudioLocalDatabase, "kvGet" | "kvSet">;
export type MusicLibraryLock = <T>(name: string, operation: () => Promise<T>) => Promise<T>;
interface MusicRow { version: 1; ownerId: string; metadata: MusicTrackMetadata; audioBase64: string; }

function ownerKey(ownerId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(ownerId)) throw new Error("보관함 계정을 확인해 주세요.");
  return `owner:${ownerId}`;
}

function optionalText(value: unknown, max: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("음원 제작 정보가 올바르지 않아요.");
  const clean = value.trim();
  if (!clean || clean.length > max || [...clean].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  })) {
    throw new Error("음원 제작 정보가 올바르지 않아요.");
  }
  return clean;
}

function safeTermsUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 500) throw new Error("음원 이용 조건 주소가 올바르지 않아요.");
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new Error();
    return url.toString();
  } catch {
    throw new Error("음원 이용 조건 주소가 올바르지 않아요.");
  }
}

function metadata(value: unknown): MusicTrackMetadata {
  if (!value || typeof value !== "object") throw new Error("음원 제작 정보가 올바르지 않아요.");
  const m = value as MusicTrackMetadata;
  const source = m.source ?? "generated";
  const generatedByElevenLabs = source === "generated"
    && m.provider === "elevenlabs"
    && ["music_v1", "music_v2_5"].includes(m.model)
    && [MUSIC_LEGACY_OUTPUT_FORMAT, MUSIC_OUTPUT_FORMAT].includes(m.format as typeof MUSIC_OUTPUT_FORMAT);
  const imported = source === "imported"
    && PROVIDERS.has(m.provider)
    && m.model === "external"
    && [MUSIC_IMPORTED_MP3_FORMAT, MUSIC_IMPORTED_WAV_FORMAT].includes(m.format as typeof MUSIC_IMPORTED_MP3_FORMAT);

  if (typeof m.id !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(m.id)
    || (!generatedByElevenLabs && !imported)
    || (m.format === MUSIC_OUTPUT_FORMAT && (m.c2paRequested !== true || m.storeForInpainting !== true))
    || typeof m.createdAt !== "string" || m.createdAt.length > 40 || !Number.isFinite(Date.parse(m.createdAt))) {
    throw new Error("음원 제작 정보가 올바르지 않아요.");
  }

  const termsUrl = generatedByElevenLabs ? MUSIC_TERMS_URL : safeTermsUrl(m.termsUrl);
  const sourceFilename = optionalText(m.sourceFilename, 255);
  const licenseNote = optionalText(m.licenseNote, 600);
  if (m.sha256 !== undefined && (typeof m.sha256 !== "string" || !/^[a-f0-9]{64}$/iu.test(m.sha256))) {
    throw new Error("음원 무결성 정보가 올바르지 않아요.");
  }

  return {
    id: m.id.toLowerCase(),
    createdAt: m.createdAt,
    provider: m.provider,
    model: m.model,
    format: m.format,
    source,
    ...(m.c2paRequested === true ? { c2paRequested: true } : {}),
    ...(m.storeForInpainting === true ? { storeForInpainting: true } : {}),
    ...(typeof m.songId === "string" && /^[a-zA-Z0-9_-]{1,160}$/u.test(m.songId) ? { songId: m.songId } : {}),
    ...(sourceFilename ? { sourceFilename } : {}),
    ...(licenseNote ? { licenseNote } : {}),
    ...(m.sha256 ? { sha256: m.sha256.toLowerCase() } : {}),
    brief: parseMusicBrief(m.brief),
    termsUrl,
  };
}

function byteLimit(value: MusicTrackMetadata): number {
  return value.source === "imported" ? MUSIC_IMPORTED_MAX_BYTES : MUSIC_MAX_BYTES;
}

function isExpectedAudio(bytes: Uint8Array, value: MusicTrackMetadata): boolean {
  return value.format === MUSIC_IMPORTED_WAV_FORMAT ? isWav(bytes) : isMp3(bytes);
}
function parseRow(raw: string | null, ownerId: string): MusicRow | null {
  if (raw === null || raw === "") return null;
  if (raw.length > MAX_ROW_LENGTH) throw new Error("저장된 음원이 크기 제한을 초과했어요.");
  const row = JSON.parse(raw) as MusicRow;
  if (!row || row.version !== 1 || row.ownerId !== ownerId || typeof row.audioBase64 !== "string"
    || row.audioBase64.length > MAX_BASE64_LENGTH || !/^[A-Za-z0-9+/]+={0,2}$/u.test(row.audioBase64)) {
    throw new Error("음원 보관함의 데이터 또는 계정 범위가 올바르지 않아요.");
  }
  return { version: 1, ownerId, metadata: metadata(row.metadata), audioBase64: row.audioBase64 };
}

function decodeAudio(base64: string, value: MusicTrackMetadata): Blob {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  if (bytes.byteLength > byteLimit(value) || !isExpectedAudio(bytes, value)) {
    throw new Error("보관함 음원 형식이 올바르지 않아요.");
  }
  return new Blob([bytes], { type: musicMimeType(value.format) });
}

async function encodeTrack(track: LocalMusicTrack): Promise<string> {
  ownerKey(track.ownerId);
  // Snapshot metadata before the first await, so later form edits cannot change a queued save.
  const cleanMetadata = metadata(track.metadata);
  const ownerId = track.ownerId;
  const audio = track.audio;
  const expectedMime = musicMimeType(cleanMetadata.format);
  if (!(audio instanceof Blob) || audio.type !== expectedMime || audio.size > byteLimit(cleanMetadata) || audio.size <= 10) {
    throw new Error("저장할 음원 파일을 확인해 주세요.");
  }
  const bytes = new Uint8Array(await audio.arrayBuffer());
  if (!isExpectedAudio(bytes, cleanMetadata)) throw new Error("저장할 음원 파일을 확인해 주세요.");
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  const raw = JSON.stringify({ version: 1, ownerId, metadata: cleanMetadata, audioBase64: btoa(binary) });
  if (raw.length > MAX_ROW_LENGTH) throw new Error("저장할 음원의 크기 제한을 초과했어요.");
  return raw;
}

/** Serializes read-modify-write across tabs as well as independently created repository clients.
 * No timeout races are placed around an in-flight write: completion must remain unambiguous.
 */
const withProductLock: MusicLibraryLock = async (name, operation) => {
  if (typeof navigator === "undefined" || !navigator.locks) {
    throw new Error("이 환경에서는 안전한 음원 저장을 지원하지 않아요. 음원 파일을 다운로드해 주세요.");
  }
  return navigator.locks.request(name, { mode: "exclusive", signal: AbortSignal.timeout(10_000) }, operation);
};

export function createMusicLibrary(acquireDatabase: () => Promise<Database>, lock: MusicLibraryLock = withProductLock) {
  async function access<T>(
    ownerId: string,
    operation: (database: Database, rows: (MusicRow | null)[], keys: string[]) => Promise<T>,
  ): Promise<T> {
    const scope = ownerKey(ownerId);
    return lock(`${MUSIC_LIBRARY_NAMESPACE}:${scope}`, async () => {
      const database = await acquireDatabase();
      const keys = Array.from({ length: MAX_TRACKS }, (_, slot) => `${scope}:slot:${slot}`);
      const rows: (MusicRow | null)[] = [];
      for (const key of keys) rows.push(parseRow(await database.kvGet(MUSIC_LIBRARY_NAMESPACE, key), ownerId));
      return operation(database, rows, keys);
    });
  }
  return {
    /** 다른 편집기의 선택 목록은 모든 음원 Blob을 메모리에 만들지 않는다. */
    async listMetadata(ownerId: string): Promise<MusicTrackMetadata[]> {
      const scope = ownerKey(ownerId);
      return lock(`${MUSIC_LIBRARY_NAMESPACE}:${scope}`, async () => {
        const database = await acquireDatabase(); const result: MusicTrackMetadata[] = [];
        for (let slot = 0; slot < MAX_TRACKS; slot++) {
          const row = parseRow(await database.kvGet(MUSIC_LIBRARY_NAMESPACE, `${scope}:slot:${slot}`), ownerId);
          if (row) result.push(row.metadata);
        }
        return result.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      });
    },
    /** 선택한 현재 SQLite 행을 다시 읽으며 이전 목록의 파일을 재사용하지 않는다. */
    async readTrack(ownerId: string, id: string): Promise<LocalMusicTrack | null> {
      const scope = ownerKey(ownerId);
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(id)) throw new Error("보관함 음원 ID를 확인해 주세요.");
      return lock(`${MUSIC_LIBRARY_NAMESPACE}:${scope}`, async () => {
        const database = await acquireDatabase();
        for (let slot = 0; slot < MAX_TRACKS; slot++) {
          const row = parseRow(await database.kvGet(MUSIC_LIBRARY_NAMESPACE, `${scope}:slot:${slot}`), ownerId);
          if (row?.metadata.id === id.toLowerCase()) return { ownerId, metadata: row.metadata, audio: decodeAudio(row.audioBase64, row.metadata) };
        }
        return null;
      });
    },
    load(ownerId: string): Promise<LocalMusicTrack[]> {
      return access(ownerId, async (_database, rows) => rows
        .filter((row): row is MusicRow => row !== null)
        .map((row) => ({ metadata: row.metadata, ownerId, audio: decodeAudio(row.audioBase64, row.metadata) }))
        .sort((a, b) => Date.parse(b.metadata.createdAt) - Date.parse(a.metadata.createdAt)));
    },
    async save(track: LocalMusicTrack): Promise<void> {
      const raw = await encodeTrack(track);
      const row = parseRow(raw, track.ownerId)!;
      await access(row.ownerId, async (database, rows, keys) => {
        const existing = rows.findIndex((item) => item?.metadata.id === row.metadata.id);
        const slot = existing >= 0 ? existing : rows.findIndex((item) => item === null);
        if (slot < 0) throw new Error("보관함은 계정당 20곡까지예요. 음원을 다운로드하거나 기존 곡을 삭제해 주세요.");
        // One bounded SQLite row contains both audio and metadata: no partial two-file commit.
        await database.kvSet(MUSIC_LIBRARY_NAMESPACE, keys[slot], raw);
      });
    },
    async remove(id: string, ownerId: string): Promise<void> {
      await access(ownerId, async (database, rows, keys) => {
        const slot = rows.findIndex((row) => row?.metadata.id === id.toLowerCase());
        // Empty rows are reusable tombstones; the fixed twenty slots bound even deleted metadata.
        if (slot >= 0) await database.kvSet(MUSIC_LIBRARY_NAMESPACE, keys[slot], "");
      });
    },
  };
}
const library = createMusicLibrary(async () => {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  return acquireStudioLocalDatabase();
});
export const loadMusicTracks = library.load;
export const listMusicTrackMetadata = library.listMetadata;
export const readMusicTrack = library.readTrack;
export const saveMusicTrack = library.save;
export const deleteMusicTrack = library.remove;
