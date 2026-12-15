import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import type { PlotrDocumentState } from "./story-beat-types";
import { isStoryRasterDataUrl } from "./story-image-model";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import { assertStoryImageNotAborted, decodeStoryImage } from "./story-image-raster";
import {
  STORY_IMAGE_TRASH_LIMITS, STORY_IMAGE_TRASH_RETENTION_MS, storyImageChangesBeforeDiscard,
  storyImageTrashExpired, storyImageTrashLedgerSchema, storyImageTrashMediaSchema, storyImageTrashOriginal,
  storyImageTrashScopeKey, storyImageTrashScopeSchema, storyImageTrashSnapshotDocument, storyImageTrashText as t,
  type StoryImageTrashLedger, type StoryImageTrashListing, type StoryImageTrashMedia,
  type StoryImageTrashRecovered, type StoryImageTrashScope, type StoryImageTrashSnapshot,
} from "./story-image-trash";

const NAMESPACE = "studio-story-image-trash";
const pointerSchema = z.object({ version: z.literal(1), scope: storyImageTrashScopeSchema, revision: z.string().min(1).max(96), previousRevision: z.string().min(1).max(96).optional() }).strict();
const documentEnvelope = z.object({ version: z.literal(1), scope: storyImageTrashScopeSchema, document: z.unknown() }).strict();
type Pointer = z.infer<typeof pointerSchema>;
type Json = null | boolean | number | string | Json[] | { readonly [key: string]: Json };
const pending = new Map<string, Promise<void>>();
function withLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const name = `${NAMESPACE}:${key}`;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, operation);
  const work = (pending.get(name) ?? Promise.resolve()).then(operation, operation); const settled = work.then(() => undefined, () => undefined);
  pending.set(name, settled); void settled.then(() => { if (pending.get(name) === settled) pending.delete(name); }); return work;
}
function corrupt(cause?: unknown): Error { return new Error(t("이미지 보관 기록이 손상됐거나 현재 형식과 맞지 않아요. 기존 원고와 기록은 유지했어요.", "The image archive is damaged or unsupported. The current document and archive have been retained."), { cause }); }
function headKey(scope: string) { return `current:${scope}`; }
function recordKey(scope: string, revision: string) { return `revision:${scope}:${revision}`; }
function ownerKey(scope: string) { return `${NAMESPACE}:${scope}`; }
async function writeVerified(kv: StudioAsyncKeyValueStore, key: string, serialized: string) {
  try { await kv.set(key, serialized); } catch (cause) { if (await kv.get(key) !== serialized) throw cause; }
  if (await kv.get(key) !== serialized) throw new Error(t("이미지 보관 쓰기를 다시 읽어 확인하지 못했어요. 기존 이미지를 유지했어요.", "The image archive write could not be verified. The current image was retained."));
}
function mediaRefs(ledger: StoryImageTrashLedger): Map<string, { readonly hash: string; readonly bytes: number }> {
  const refs = new Map<string, { readonly hash: string; readonly bytes: number }>();
  for (const snapshot of ledger.snapshots) {
    refs.set(snapshot.hash, snapshot);
    for (const image of snapshot.images) {
      const known = refs.get(image.hash); if (known && known.bytes !== image.bytes) throw corrupt(); refs.set(image.hash, image);
    }
  }
  return refs;
}
function trimExpired(ledger: StoryImageTrashLedger, now: number): StoryImageTrashLedger {
  const entries = ledger.entries.filter((entry) => !storyImageTrashExpired(entry, now));
  const used = new Set(entries.map((entry) => entry.snapshotHash));
  return { ...ledger, entries, snapshots: ledger.snapshots.filter((snapshot) => used.has(snapshot.hash)) };
}
function rasterDataUrl(bytes: Uint8Array, mime: string): string {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  const result = `data:${mime};base64,${btoa(parts.join(""))}`;
  if (!isStoryRasterDataUrl(result)) throw corrupt(); return result;
}

export interface StoryImageTrashRepository {
  list(scope: StoryImageTrashScope, signal?: AbortSignal): Promise<StoryImageTrashListing>;
  archiveBeforeChange(scope: StoryImageTrashScope, before: PlotrDocumentState, next: PlotrDocumentState, signal?: AbortSignal): Promise<StoryImageTrashListing>;
  recover(scope: StoryImageTrashScope, id: string, signal?: AbortSignal): Promise<StoryImageTrashRecovered>;
}
interface Options {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
  readonly decode?: typeof decodeStoryImage;
  readonly now?: () => number;
}

/** 원본은 공유 CAS의 해시 한 개로 재사용하고 문서 스냅샷의 이미지도 해시 참조로 보관한다. */
export function createStoryImageTrashRepository(options: Options = {}): StoryImageTrashRepository {
  const metadata = options.acquireMetadata ?? (async () => {
    const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../../workspace/local-database-runtime");
    await resetFailedStudioLocalDatabaseOwnership(); return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = options.acquireAssets ?? (async () => (await import("../../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  const decode = options.decode ?? decodeStoryImage; const now = options.now ?? Date.now;
  const time = () => { const value = now(); if (!Number.isFinite(value) || value < 0 || value > 8_640_000_000_000_000 - STORY_IMAGE_TRASH_RETENTION_MS) throw new Error(t("기기 시각을 확인해 주세요.", "Check the device clock.")); return value; };
  async function read(kv: StudioAsyncKeyValueStore, scope: StoryImageTrashScope) {
    const key = storyImageTrashScopeKey(scope); const raw = await kv.get(headKey(key));
    if (raw === null) return { raw, pointer: null, ledger: { version: 1, scope, revision: "empty", entries: [], snapshots: [] } satisfies StoryImageTrashLedger };
    try {
      if (raw.length > 4096) throw corrupt();
      const pointer = pointerSchema.parse(JSON.parse(raw));
      if (storyImageTrashScopeKey(pointer.scope) !== key || pointer.revision === pointer.previousRevision) throw corrupt();
      const stored = await kv.get(recordKey(key, pointer.revision));
      if (stored === null || stored.length > STORY_IMAGE_TRASH_LIMITS.metadataChars) throw corrupt();
      const ledger = storyImageTrashLedgerSchema.parse(JSON.parse(stored));
      if (storyImageTrashScopeKey(ledger.scope) !== key || ledger.revision !== pointer.revision) throw corrupt();
      mediaRefs(ledger); return { raw, pointer, ledger };
    } catch (cause) { throw corrupt(cause); }
  }
  async function commit(kv: StudioAsyncKeyValueStore, cas: StudioOpfsAssetStore, previous: Awaited<ReturnType<typeof read>>, next: StoryImageTrashLedger, signal?: AbortSignal) {
    assertStoryImageNotAborted(signal);
    const key = storyImageTrashScopeKey(next.scope); const revision = crypto.randomUUID();
    const ledger = storyImageTrashLedgerSchema.parse({ ...next, revision }); const refs = [...mediaRefs(ledger).values()];
    if (refs.reduce((sum, ref) => sum + ref.bytes, 0) > STORY_IMAGE_TRASH_LIMITS.retainedBytes) throw new Error(t("30일 이미지 보관함이 512MiB 한도에 도달했어요. 현재 이미지를 유지했어요.", "The 30-day image archive has reached its 512 MiB limit. The current image was retained."));
    const serialized = JSON.stringify(ledger);
    if (serialized.length > STORY_IMAGE_TRASH_LIMITS.metadataChars) throw new Error(t("이미지 보관 기록이 한도에 도달했어요. 현재 이미지를 유지했어요.", "The image archive metadata limit was reached. The current image was retained."));
    const owner = ownerKey(key); const retained = refs.map((ref) => ref.hash);
    // 새 원장 확정 전에 기존 owner 참조를 덜어내지 않는다. 실패 시 안전한 과잉 보관만 남는다.
    await cas.setOwnerRefs(owner, [...new Set([...await cas.ownerRefs(owner), ...retained])]); assertStoryImageNotAborted(signal);
    const confirmed = new Set<string>(await cas.ownerRefs(owner));
    if (retained.some((hash) => !confirmed.has(hash))) throw new Error(t("이미지 원본의 보관 참조를 확인하지 못했어요.", "The original image retention references could not be verified."));
    if (await kv.get(recordKey(key, revision)) !== null) throw corrupt();
    await writeVerified(kv, recordKey(key, revision), serialized); assertStoryImageNotAborted(signal);
    if (await kv.get(headKey(key)) !== previous.raw) throw new Error(t("다른 탭에서 보관함이 바뀌었어요. 다시 읽은 뒤 시도해 주세요.", "Another tab changed the archive. Reload it and retry."));
    const pointer: Pointer = { version: 1, scope: next.scope, revision, ...(previous.pointer ? { previousRevision: previous.pointer.revision } : {}) };
    const nextHead = JSON.stringify(pointer);
    // 쓰기 전의 검증 포인터를 별도 불변 복구 지점으로 보존한다.
    await writeVerified(kv, `verified-head:${key}:${revision}`, JSON.stringify({ version: 1, scope: next.scope, previousHead: previous.raw, attemptedHead: nextHead }));
    assertStoryImageNotAborted(signal);
    if (await kv.get(headKey(key)) !== previous.raw) throw new Error(t("다른 탭에서 보관함이 바뀌었어요. 현재 기록을 덮어쓰지 않았어요.", "Another tab changed the archive. Its current record was not overwritten."));
    // SQLite 포인터만 커밋 지점이다. 늦은 취소도 이미 보관된 원본을 지우지 않는다.
    try { await writeVerified(kv, headKey(key), nextHead); }
    catch (cause) {
      const observed = await kv.get(headKey(key));
      if (observed !== nextHead) {
        if (observed === previous.raw) throw cause;
        let other: Pointer | undefined;
        try { const parsed = pointerSchema.safeParse(JSON.parse(observed ?? "null")); other = parsed.success ? parsed.data : undefined; }
        catch { other = undefined; }
        // 계약을 따르는 쓰기는 Web Lock으로 직렬화한다. 다른 유효 revision은 복구 대상이 아니다.
        if (other && other.revision !== revision) throw new Error(t("다른 탭의 저장 지점이 있어 이전 값으로 되돌리지 않았어요. 보관함을 다시 읽어 주세요.", "Another tab has a save point. It was not rolled back. Reload the archive."), { cause });
        // 손상 바이트까지 먼저 보존한 뒤, 관찰한 head가 그대로일 때만 이전 검증 값으로 되돌린다.
        await writeVerified(kv, `rejected-head:${key}:${revision}`, JSON.stringify({ version: 1, scope: next.scope, previousHead: previous.raw, attemptedHead: nextHead, rejectedHead: observed }));
        if (previous.pointer) {
          const priorRaw = await kv.get(recordKey(key, previous.pointer.revision));
          if (priorRaw === null || priorRaw.length > STORY_IMAGE_TRASH_LIMITS.metadataChars) throw corrupt(cause);
          const verifiedPrior = storyImageTrashLedgerSchema.parse(JSON.parse(priorRaw));
          if (storyImageTrashScopeKey(verifiedPrior.scope) !== key || verifiedPrior.revision !== previous.pointer.revision || JSON.stringify(verifiedPrior) !== JSON.stringify(previous.ledger)) throw corrupt(cause);
        }
        if (await kv.get(headKey(key)) !== observed) throw new Error(t("복구 중 보관함이 다시 바뀌어 덮어쓰지 않았어요.", "The archive changed again during recovery and was not overwritten."), { cause });
        if (previous.raw === null) {
          await kv.delete(headKey(key)); if (await kv.get(headKey(key)) !== null) throw corrupt(cause);
        } else { await writeVerified(kv, headKey(key), previous.raw); }
        throw new Error(t("보관 기록 쓰기 후 손상을 확인해 이전 저장 지점을 복구했어요. 현재 원본을 유지했으니 다시 시도해 주세요.", "The archive write was damaged, so its previous save point was restored. The current original was retained. Please retry."), { cause });
      }
    }
    let cleanupPending = false;
    try {
      await cas.setOwnerRefs(owner, retained);
      if (previous.pointer?.previousRevision) { await kv.delete(recordKey(key, previous.pointer.previousRevision)); await kv.delete(`verified-head:${key}:${previous.pointer.previousRevision}`); }
    }
    catch { cleanupPending = true; } // 원장 저장은 검증됐고 만료 자산의 참조 정리만 재시도 대상이다.
    return { ledger, cleanupPending };
  }
  async function bytes(cas: StudioOpfsAssetStore, ref: { readonly hash: string; readonly bytes: number }, signal?: AbortSignal): Promise<Uint8Array> {
    assertStoryImageNotAborted(signal); const value = await cas.get(ref.hash, { verify: true }); assertStoryImageNotAborted(signal);
    if (!value || value.byteLength !== ref.bytes) throw new Error(t("보관한 이미지 원본이 없거나 손상됐어요. 기록과 현재 원고는 유지했어요.", "An archived original is missing or damaged. Its record and the current document have been retained.")); return value;
  }
  async function snapshot(cas: StudioOpfsAssetStore, scope: StoryImageTrashScope, document: PlotrDocumentState, signal?: AbortSignal) {
    const imageRefs = new Map<string, StoryImageTrashMedia>(); const urls = new Map<string, StoryImageTrashMedia>();
    async function encode(value: unknown): Promise<Json> {
      assertStoryImageNotAborted(signal);
      if (typeof value === "string" && isStoryRasterDataUrl(value)) {
        let ref = urls.get(value);
        if (!ref) {
          await decode(value, signal); assertStoryImageNotAborted(signal);
          const original = decodeStoryOriginalRaster(value); const stored = await cas.put(original.bytes, { mime: original.mimeType });
          ref = storyImageTrashMediaSchema.parse({ hash: stored.ref.hash, bytes: original.bytes.byteLength, mime: original.mimeType });
          await bytes(cas, ref, signal); urls.set(value, ref); imageRefs.set(ref.hash, ref);
        }
        return { $storyImage: ref.hash };
      }
      if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return value;
      if (Array.isArray(value)) { const result: Json[] = []; for (const child of value) result.push(await encode(child)); return result; }
      if (value && typeof value === "object") { const result: Record<string, Json> = {}; for (const [key, child] of Object.entries(value)) result[key] = await encode(child); return result; }
      throw corrupt();
    }
    // 먼저 JSON으로 정규화해 선택 필드의 undefined를 제외한 원고 전체를 보존한다.
    const encoded = await encode(JSON.parse(JSON.stringify(document))); assertStoryImageNotAborted(signal);
    const serialized = new TextEncoder().encode(JSON.stringify({ version: 1, scope, document: encoded }));
    if (serialized.byteLength > STORY_IMAGE_TRASH_LIMITS.snapshotBytes) throw new Error(t("원래 원고 정보가 보관 상한을 넘었어요. 현재 이미지를 유지했어요.", "The source document metadata exceeds the archive limit. The current image was retained."));
    const stored = await cas.put(serialized, { mime: "application/json" });
    const ref: StoryImageTrashSnapshot = { hash: stored.ref.hash, bytes: serialized.byteLength, images: [...imageRefs.values()] };
    await bytes(cas, ref, signal); return { ref, urls };
  }
  const listing = (ledger: StoryImageTrashLedger, expiredCount = 0, cleanupPending = false): StoryImageTrashListing => ({ entries: [...ledger.entries].sort((a, b) => b.archivedAtIso.localeCompare(a.archivedAtIso)), expiredCount, cleanupPending });
  return {
    async list(scope, signal) {
      const key = storyImageTrashScopeKey(scope); assertStoryImageNotAborted(signal);
      return withLock(key, async () => {
        const kv = await metadata(); const current = await read(kv, scope); assertStoryImageNotAborted(signal);
        const next = trimExpired(current.ledger, time()); const expiredCount = current.ledger.entries.length - next.entries.length;
        if (!expiredCount) {
          if (!current.pointer) return listing(next);
          const cas = await assets(); const expected = [...mediaRefs(next).keys()];
          const owner = ownerKey(key); const known = await cas.ownerRefs(owner); const knownSet = new Set<string>(known); assertStoryImageNotAborted(signal);
          if (known.length === expected.length && expected.every((hash) => knownSet.has(hash))) return listing(next);
          // 이전 보관 실패 또는 만료 정리 실패로 남은 과잉 참조만 정리한다.
          try {
            await cas.setOwnerRefs(owner, expected); const confirmed = new Set<string>(await cas.ownerRefs(owner));
            if (expected.some((hash) => !confirmed.has(hash))) throw corrupt();
            return listing(next);
          } catch { return listing(next, 0, true); }
        }
        const saved = await commit(kv, await assets(), current, next, signal); return listing(saved.ledger, expiredCount, saved.cleanupPending);
      });
    },
    async archiveBeforeChange(scope, before, next, signal) {
      const key = storyImageTrashScopeKey(scope); const original = storyImageTrashSnapshotDocument(before, scope.projectId);
      storyImageTrashSnapshotDocument(next, scope.projectId); const changes = storyImageChangesBeforeDiscard(original, next); assertStoryImageNotAborted(signal);
      return withLock(key, async () => {
        const kv = await metadata(); const current = await read(kv, scope); const stamp = time();
        const active = trimExpired(current.ledger, stamp); const expiredCount = current.ledger.entries.length - active.entries.length;
        if (!changes.length && !expiredCount) return listing(active);
        const cas = await assets(); assertStoryImageNotAborted(signal);
        const entries = [...active.entries]; const snapshots = [...active.snapshots];
        if (changes.length) {
          const captured = await snapshot(cas, scope, original, signal);
          if (!snapshots.some((entry) => entry.hash === captured.ref.hash)) snapshots.push(captured.ref);
          for (const change of changes) {
            const image = captured.urls.get(change.image.dataUrl); if (!image) throw corrupt();
            const dimension = await decode(change.image.dataUrl, signal);
            if ("width" in change.image && (dimension.width !== change.image.width || dimension.height !== change.image.height)) throw corrupt();
            const id = sha256HexPortable(new TextEncoder().encode(JSON.stringify([key, change.kind, change.targetId, change.slot, change.reason, captured.ref.hash, image.hash])));
            if (entries.some((entry) => entry.id === id)) continue;
            entries.push({ id, kind: change.kind, targetId: change.targetId, slot: change.slot, reason: change.reason,
              label: change.label.slice(0, 240), ...("model" in change.image ? { model: change.image.model.slice(0, 240) } : {}), imageHash: image.hash, snapshotHash: captured.ref.hash,
              archivedAtIso: new Date(stamp).toISOString(), expiresAtIso: new Date(stamp + STORY_IMAGE_TRASH_RETENTION_MS).toISOString() });
          }
        }
        if (entries.length > STORY_IMAGE_TRASH_LIMITS.entries) throw new Error(t("30일 보관함에는 생성 이미지 200개까지 보관해요. 현재 원본을 유지했어요.", "The 30-day archive can retain 200 generated images. The current original was retained."));
        const saved = await commit(kv, cas, current, { ...active, entries, snapshots }, signal);
        return listing(saved.ledger, expiredCount, saved.cleanupPending);
      });
    },
    async recover(scope, entryId, signal) {
      const key = storyImageTrashScopeKey(scope); assertStoryImageNotAborted(signal);
      return withLock(key, async () => {
        const current = await read(await metadata(), scope); const entry = current.ledger.entries.find((item) => item.id === entryId);
        if (!entry || storyImageTrashExpired(entry, time())) throw new Error(t("보관 이미지가 없거나 30일 복원 기한이 지났어요.", "The archived image is missing or its 30-day recovery period has expired."));
        const snapshot = current.ledger.snapshots.find((item) => item.hash === entry.snapshotHash); if (!snapshot) throw corrupt();
        const cas = await assets(); const raw = await bytes(cas, snapshot, signal);
        let envelope: z.infer<typeof documentEnvelope>;
        try { envelope = documentEnvelope.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw))); } catch (cause) { throw corrupt(cause); }
        if (storyImageTrashScopeKey(envelope.scope) !== key) throw corrupt();
        const images = new Map(snapshot.images.map((ref) => [ref.hash, ref])); const cached = new Map<string, string>();
        async function hydrate(value: unknown): Promise<Json> {
          assertStoryImageNotAborted(signal);
          if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return value;
          if (Array.isArray(value)) { const result: Json[] = []; for (const child of value) result.push(await hydrate(child)); return result; }
          if (value && typeof value === "object") {
            const fields = Object.entries(value);
            if (fields.length === 1 && fields[0]?.[0] === "$storyImage") {
              const hash: unknown = fields[0][1]; if (typeof hash !== "string") throw corrupt(); const ref = images.get(hash); if (!ref) throw corrupt();
              let url = cached.get(hash); if (!url) { url = rasterDataUrl(await bytes(cas, ref, signal), ref.mime); await decode(url, signal); cached.set(hash, url); } return url;
            }
            const result: Record<string, Json> = {}; for (const [key, child] of fields) result[key] = await hydrate(child); return result;
          }
          throw corrupt();
        }
        const document = storyImageTrashSnapshotDocument(await hydrate(envelope.document), scope.projectId);
        const image = storyImageTrashOriginal(document, entry); const rawImage = decodeStoryOriginalRaster(image.dataUrl);
        if (`sha256:${sha256HexPortable(rawImage.bytes)}` !== entry.imageHash) throw corrupt();
        const dimensions = await decode(image.dataUrl, signal); if ("width" in image && (dimensions.width !== image.width || dimensions.height !== image.height)) throw corrupt();
        const expectedId = sha256HexPortable(new TextEncoder().encode(JSON.stringify([key, entry.kind, entry.targetId, entry.slot, entry.reason, snapshot.hash, entry.imageHash])));
        if (entry.id !== expectedId) throw corrupt();
        assertStoryImageNotAborted(signal);
        if (storyImageTrashExpired(entry, time())) throw new Error(t("읽는 동안 30일 복원 기한이 지났어요. 현재 원고를 유지했어요.", "The 30-day recovery period expired while reading. The current document was retained."));
        return { entry, document, image: "width" in image ? image : null, raster: { dataUrl: image.dataUrl, ...dimensions } };
      });
    },
  };
}
export const storyImageTrashRepository = createStoryImageTrashRepository();
