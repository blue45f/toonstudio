import { z } from "zod";

import { decodeStudioAssetDataUrl } from "../assets/asset-library";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { parseStudioUploadImageDimensions } from "../studio-upload-image-safety";
import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { CreativeImageResult } from "./creative-image-engine";

export interface CreativeImageScope {
  readonly ownerId: string;
  readonly projectId: string;
}

export const CREATIVE_IMAGE_HISTORY_NAMESPACE = "studio-creative-image-history";
export const CREATIVE_IMAGE_HISTORY_LIMITS = Object.freeze({
  maxResults: 16,
  imageBytes: 12 * 1024 * 1024,
  maxBytes: 32 * 1024 * 1024,
  manifestChars: 256 * 1024,
  edge: 8192,
  pixels: 16_777_216,
});

function canonicalText(value: string): boolean {
  return value.trim() === value && [...value].every((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code > 31 && code !== 127;
  });
}

const scopeId = z.string().min(1).max(160).refine(canonicalText);
const scopeSchema = z.object({ ownerId: scopeId, projectId: scopeId }).strict();
const metadataSchema = z.object({
  id: z.string().uuid(),
  prompt: z.string().max(10_000),
  userPrompt: z.string().max(4_000).optional(),
  operation: z.enum(["generate", "edit", "restyle", "background", "lighting", "camera", "remove-object"]),
  model: z.string().min(1).max(160).refine(canonicalText),
  createdAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  width: z.number().int().min(1).max(CREATIVE_IMAGE_HISTORY_LIMITS.edge),
  height: z.number().int().min(1).max(CREATIVE_IMAGE_HISTORY_LIMITS.edge),
  sourceId: scopeId.optional(),
}).strict();
const mimeSchema = z.enum(["image/png", "image/jpeg", "image/webp"]);
const entrySchema = metadataSchema.extend({
  contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  byteLength: z.number().int().min(1).max(CREATIVE_IMAGE_HISTORY_LIMITS.imageBytes),
  mimeType: mimeSchema,
});
const manifestSchema = z.object({
  version: z.literal(1),
  scope: scopeSchema,
  entries: z.array(entrySchema).max(CREATIVE_IMAGE_HISTORY_LIMITS.maxResults),
}).strict();
type Metadata = z.infer<typeof metadataSchema>;
type Entry = z.infer<typeof entrySchema>;
type Manifest = z.infer<typeof manifestSchema>;
type ImageMime = z.infer<typeof mimeSchema>;
type HistoryDatabase = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;
type HistoryAssets = Pick<StudioOpfsAssetStore, "put" | "get" | "ownerRefs" | "setOwnerRefs">;

export interface CreativeImageHistoryDependencies {
  readonly acquireDatabase?: () => Promise<HistoryDatabase>;
  readonly acquireAssets?: () => Promise<HistoryAssets>;
  readonly runExclusive?: <T>(key: string, work: () => Promise<T>) => Promise<T>;
}

export class CreativeImageHistoryConflictError extends Error {
  constructor() {
    super("같은 생성 결과가 다른 내용으로 저장됐거나 다른 탭에서 기록이 바뀌었어요. 현재 이미지를 내려받고 다시 시도해 주세요.");
    this.name = "CreativeImageHistoryConflictError";
  }
}

/** 구분자가 들어 있는 계정·프로젝트도 JSON 튜플로 서로 다른 키를 갖는다. */
function storageKey(scope: CreativeImageScope): string {
  return JSON.stringify([scope.ownerId, scope.projectId]);
}

function assertDimensions(metadata: Metadata): void {
  if (metadata.width * metadata.height > CREATIVE_IMAGE_HISTORY_LIMITS.pixels) {
    throw new Error("생성 이미지의 해상도가 저장 한도를 넘었어요.");
  }
}

function readManifest(raw: string | null, scope: CreativeImageScope): Manifest {
  if (raw === null) return { version: 1, scope, entries: [] };
  if (raw.length > CREATIVE_IMAGE_HISTORY_LIMITS.manifestChars) {
    throw new Error("생성 기록의 본문이 저장 한도를 넘었어요.");
  }
  const manifest = manifestSchema.parse(JSON.parse(raw));
  if (manifest.scope.ownerId !== scope.ownerId || manifest.scope.projectId !== scope.projectId) {
    throw new Error("생성 기록의 계정·프로젝트 범위가 일치하지 않아요.");
  }
  const ids = new Set<string>();
  let bytes = 0;
  for (const entry of manifest.entries) {
    assertDimensions(entry);
    if (ids.has(entry.id)) throw new Error("생성 기록에 중복 식별자가 있어요.");
    ids.add(entry.id);
    bytes += entry.byteLength;
  }
  if (bytes > CREATIVE_IMAGE_HISTORY_LIMITS.maxBytes) {
    throw new Error("생성 기록의 이미지 크기가 저장 한도를 넘었어요.");
  }
  return manifest;
}

function metadataOf(entry: Entry): Metadata {
  const { contentHash: _hash, byteLength: _bytes, mimeType: _mime, ...metadata } = entry;
  return metadata;
}

function sameBytes(first: Uint8Array, second: Uint8Array): boolean {
  return first.byteLength === second.byteLength && first.every((byte, index) => byte === second[index]);
}

function assertImage(bytes: Uint8Array, mimeType: ImageMime, metadata: Metadata): void {
  if (bytes.byteLength < 1 || bytes.byteLength > CREATIVE_IMAGE_HISTORY_LIMITS.imageBytes) {
    throw new Error("생성 이미지의 파일 크기가 저장 한도를 넘었어요.");
  }
  const image = parseStudioUploadImageDimensions(bytes);
  // EXIF 회전을 적용한 브라우저 디코드는 헤더와 가로·세로가 뒤바뀔 수 있다.
  const matches = (image.width === metadata.width && image.height === metadata.height)
    || (image.width === metadata.height && image.height === metadata.width);
  if ("image/" + image.format !== mimeType || !matches) {
    throw new Error("생성 이미지의 형식·크기 정보가 원본 바이트와 달라요.");
  }
  assertDimensions(metadata);
}

function decodeResult(value: CreativeImageResult): { metadata: Metadata; bytes: Uint8Array; mimeType: ImageMime } {
  // 큰 문자열은 Base64를 풀기 전에 거절한다. 원본 파일은 OPFS에만 보관한다.
  const result = metadataSchema.extend({
    dataUrl: z.string().max(4 * Math.ceil(CREATIVE_IMAGE_HISTORY_LIMITS.imageBytes / 3) + 64),
  }).parse(value);
  if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u.test(result.dataUrl)) {
    throw new Error("저장할 생성 이미지는 PNG, JPG, WebP 데이터 URL이어야 해요.");
  }
  const { dataUrl, ...metadata } = result;
  const decoded = decodeStudioAssetDataUrl(dataUrl);
  const mimeType = mimeSchema.parse(decoded.mimeType);
  assertImage(decoded.bytes, mimeType, metadata);
  return { metadata, bytes: decoded.bytes, mimeType };
}

function encodeImage(bytes: Uint8Array, mimeType: ImageMime): string {
  const chunks: string[] = [];
  // 각 조각을 3바이트 단위로 끊어 중간 Base64 padding을 만들지 않는다.
  for (let start = 0; start < bytes.byteLength; start += 24_576) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(start, start + 24_576))));
  }
  return "data:" + mimeType + ";base64," + chunks.join("");
}

async function readImage(assets: HistoryAssets, entry: Entry): Promise<Uint8Array> {
  const bytes = await assets.get(entry.contentHash, { verify: true });
  if (!bytes || bytes.byteLength !== entry.byteLength) {
    throw new Error("저장한 생성 이미지가 없거나 손상됐어요.");
  }
  assertImage(bytes, entry.mimeType, entry);
  return bytes;
}

async function acquireDatabase(): Promise<HistoryDatabase> {
  const [{ acquireStudioLocalDatabase }, { requireStudioAtomicKeyValueDatabase }] = await Promise.all([
    import("../workspace/local-database-runtime"),
    import("../storage/studio-local-conditional-writes"),
  ]);
  return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
}

async function acquireAssets(): Promise<HistoryAssets> {
  const { acquireProductStudioAssetCasStore } = await import("../assets/asset-library-sqlite-opfs-repository");
  return acquireProductStudioAssetCasStore();
}

function runExclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) {
    return Promise.reject(new Error("생성 기록의 저장 잠금을 사용할 수 없어요. 현재 이미지를 내려받아 보관해 주세요."));
  }
  return navigator.locks.request("toonstudio:creative-image-history:" + key, work);
}

/** SQLite는 범위별 목록, 기존 OPFS CAS는 검증 가능한 이미지 바이트를 소유한다. */
export function createCreativeImageHistoryStore(deps: CreativeImageHistoryDependencies = {}) {
  const databaseFor = deps.acquireDatabase ?? acquireDatabase;
  const assetsFor = deps.acquireAssets ?? acquireAssets;
  const exclusive = deps.runExclusive ?? runExclusive;
  return {
    async list(input: CreativeImageScope): Promise<CreativeImageResult[]> {
      const scope = scopeSchema.parse(input);
      const database = await databaseFor();
      const manifest = readManifest(await database.kvGet(CREATIVE_IMAGE_HISTORY_NAMESPACE, storageKey(scope)), scope);
      if (manifest.entries.length === 0) return [];
      const assets = await assetsFor();
      const results: CreativeImageResult[] = [];
      for (const entry of manifest.entries) {
        results.push({ ...metadataOf(entry), dataUrl: encodeImage(await readImage(assets, entry), entry.mimeType) });
      }
      return results.sort((first, second) => second.createdAt - first.createdAt || first.id.localeCompare(second.id));
    },

    async remove(input: CreativeImageScope, id: string): Promise<void> {
      const scope = scopeSchema.parse(input);
      const resultId = metadataSchema.shape.id.parse(id);
      const key = storageKey(scope);
      return exclusive(key, async () => {
        const database = await databaseFor();
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const previousRaw = await database.kvGet(CREATIVE_IMAGE_HISTORY_NAMESPACE, key);
          const previous = readManifest(previousRaw, scope);
          const removed = previous.entries.find((entry) => entry.id === resultId);
          if (!removed) return;
          const entries = previous.entries.filter((entry) => entry.id !== resultId);
          const nextRaw = JSON.stringify({ version: 1, scope, entries });
          if (!await database.kvCompareAndSet(CREATIVE_IMAGE_HISTORY_NAMESPACE, key, previousRaw, nextRaw)) continue;
          try {
            const assets = await assetsFor();
            const owner = CREATIVE_IMAGE_HISTORY_NAMESPACE + ":" + key;
            const liveHashes = entries.map((entry) => entry.contentHash);
            const protectedHashes = await assets.ownerRefs(owner);
            const retained = liveHashes.includes(removed.contentHash)
              ? protectedHashes
              : protectedHashes.filter((hash) => hash !== removed.contentHash);
            // 같은 바이트를 쓰는 다른 결과와 실패한 저장의 여분 참조는 유지한다.
            await assets.setOwnerRefs(owner, [...new Set([...retained, ...liveHashes])]);
          } catch {
            // 목록 삭제는 이미 확정됐다. 참조 정리 실패는 여분 참조만 남기며 바이트를 지우지 않는다.
            return;
          }
          return;
        }
        throw new CreativeImageHistoryConflictError();
      });
    },

    async save(input: CreativeImageScope, value: CreativeImageResult): Promise<void> {
      // await 전에 값으로 복제해 호출 이후 변경된 객체가 다른 범위·결과로 저장되지 않게 한다.
      const scope = scopeSchema.parse(input);
      const { metadata, bytes, mimeType } = decodeResult(value);
      const key = storageKey(scope);
      return exclusive(key, async () => {
        const database = await databaseFor();
        const assets = await assetsFor();
        let stored: Entry | null = null;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const previousRaw = await database.kvGet(CREATIVE_IMAGE_HISTORY_NAMESPACE, key);
          const previous = readManifest(previousRaw, scope);
          const existing = previous.entries.find((entry) => entry.id === metadata.id);
          if (existing) {
            if (JSON.stringify(metadataOf(existing)) !== JSON.stringify(metadata)
              || existing.mimeType !== mimeType || !sameBytes(await readImage(assets, existing), bytes)) {
              throw new CreativeImageHistoryConflictError();
            }
            return; // ACK 유실 뒤 재시도도 같은 UUID·메타데이터·바이트라면 멱등이다.
          }
          if (previous.entries.length >= CREATIVE_IMAGE_HISTORY_LIMITS.maxResults
            || previous.entries.reduce((total, entry) => total + entry.byteLength, bytes.byteLength)
              > CREATIVE_IMAGE_HISTORY_LIMITS.maxBytes) {
            throw new Error("이 프로젝트의 생성 기록은 16개·32MiB까지 보관해요. 기존 이미지는 유지했어요. 새 이미지를 내려받아 보관해 주세요.");
          }
          if (!stored) {
            const result = await assets.put(bytes, { codec: "identity", mime: mimeType });
            stored = entrySchema.parse({ ...metadata, contentHash: result.ref.hash, byteLength: result.ref.bytes, mimeType });
            if (!sameBytes(await readImage(assets, stored), bytes)) {
              throw new Error("생성 이미지의 저장 바이트를 확인하지 못했어요.");
            }
          }
          const entries = [...previous.entries, stored];
          const nextRaw = JSON.stringify({ version: 1, scope, entries });
          readManifest(nextRaw, scope);
          const owner = CREATIVE_IMAGE_HISTORY_NAMESPACE + ":" + key;
          // CAS 실패·ACK 유실·탭 종료에도 이전/새 바이트를 보호한다. 저장 중 자동 축소는 없다.
          await assets.setOwnerRefs(owner, [...new Set([
            ...await assets.ownerRefs(owner), ...entries.map((entry) => entry.contentHash),
          ])]);
          if (await database.kvCompareAndSet(CREATIVE_IMAGE_HISTORY_NAMESPACE, key, previousRaw, nextRaw)) return;
          // 다른 탭이 먼저 추가했으면 새 목록을 다시 읽어 합친다. 전체 목록 덮어쓰기는 금지한다.
        }
        throw new CreativeImageHistoryConflictError();
      });
    },
  };
}

export const creativeImageHistoryStore = createCreativeImageHistoryStore();
