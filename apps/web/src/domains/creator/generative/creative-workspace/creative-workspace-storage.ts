import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import {
  creativeAssetMetadataSchema, creativeBoardItemSchema, creativeScopeSchema, creativeScopeKey, creativeImageBytes, creativeBytesDataUrl,
  parseCreativeWorkspace, CREATIVE_LIMITS, workspaceText as t, type CreativeScope, type CreativeWorkspace,
} from "./creative-workspace-model";

const NAMESPACE = "studio-creative-workspace";
const refSchema = z.object({ hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().positive().max(12 * 1024 * 1024), mime: z.enum(["image/png", "image/jpeg", "image/webp"]) }).strict();
const storedSchema = z.object({
  schemaVersion: z.literal(1), scope: creativeScopeSchema, revision: z.string().uuid(), savedAt: z.string().datetime(), title: z.string().min(1).max(160),
  assets: z.array(creativeAssetMetadataSchema.extend({ ref: refSchema })).max(48), items: z.array(creativeBoardItemSchema).max(160),
}).strict();
type Stored = z.infer<typeof storedSchema>;
const pointerSchema = z.object({ scope: creativeScopeSchema, revision: z.string().uuid(), previousRevision: z.string().uuid().optional() }).strict();
type Pointer = z.infer<typeof pointerSchema>;
export interface CreativeWorkspaceReceipt { revision: string; savedAt: string; cleanupPending?: boolean }
export interface CreativeWorkspaceRepository {
  load(scope: CreativeScope, signal?: AbortSignal): Promise<(CreativeWorkspaceReceipt & { value: CreativeWorkspace }) | null>;
  save(scope: CreativeScope, value: CreativeWorkspace, expectedRevision: string | null, signal?: AbortSignal): Promise<CreativeWorkspaceReceipt>;
}
interface Dependencies {
  metadata?: () => Promise<StudioAsyncKeyValueStore>;
  assets?: () => Promise<StudioOpfsAssetStore>;
  exclusive?: <T>(key: string, action: () => Promise<T>) => Promise<T>;
}
export class CreativeWorkspaceStorageError extends Error {
  constructor(readonly code: "conflict" | "corrupt" | "unverified" | "unsupported", message: string) { super(message); this.name = "CreativeWorkspaceStorageError"; }
}
const corrupt = () => new CreativeWorkspaceStorageError("corrupt", t("보드 저장본을 확인하지 못했어요. 기존 저장본은 보존했어요.", "The saved board could not be verified. The existing save has been retained."));
const conflict = () => new CreativeWorkspaceStorageError("conflict", t("다른 탭에서 보드가 바뀌었어요. 저장본을 다시 불러온 뒤 편집해 주세요.", "The board changed in another tab. Reload the saved board before editing."));
function active(signal?: AbortSignal): void { signal?.throwIfAborted(); }
async function verifiedWrite(kv: StudioAsyncKeyValueStore, key: string, value: string): Promise<void> {
  try { await kv.set(key, value); } catch (cause) { if (await kv.get(key) !== value) throw cause; }
  if (await kv.get(key) !== value) throw new CreativeWorkspaceStorageError("unverified", t("저장 결과를 다시 읽어 확인하지 못했어요.", "The save could not be verified by reading it back."));
}
function pointer(raw: string, key: string): Pointer {
  try {
    if (raw.length > 4096) throw corrupt();
    const value = pointerSchema.parse(JSON.parse(raw));
    if (creativeScopeKey(value.scope) !== key || value.revision === value.previousRevision) throw corrupt();
    return value;
  } catch { throw corrupt(); }
}
async function record(kv: StudioAsyncKeyValueStore, key: string, revision: string): Promise<Stored> {
  const raw = await kv.get("revision:" + key + ":" + revision);
  try {
    if (!raw || raw.length > CREATIVE_LIMITS.metadataCharacters) throw corrupt();
    const value = storedSchema.parse(JSON.parse(raw));
    if (creativeScopeKey(value.scope) !== key || value.revision !== revision) throw corrupt();
    if (value.assets.reduce((total, asset) => total + asset.ref.bytes, 0) > CREATIVE_LIMITS.totalBytes
      || new Set(value.assets.map((asset) => asset.id)).size !== value.assets.length
      || new Set(value.items.map((item) => item.id)).size !== value.items.length) throw corrupt();
    return value;
  } catch { throw corrupt(); }
}
export function createCreativeWorkspaceRepository(deps: Dependencies = {}): CreativeWorkspaceRepository {
  const metadata = deps.metadata ?? (async () => {
    const runtime = await import("../../workspace/local-database-runtime");
    await runtime.resetFailedStudioLocalDatabaseOwnership();
    return (await runtime.acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = deps.assets ?? (async () => (await import("../../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  const exclusive = deps.exclusive ?? (<T>(key: string, action: () => Promise<T>): Promise<T> => {
    if (typeof navigator === "undefined" || !navigator.locks) throw new CreativeWorkspaceStorageError("unsupported", t("이 브라우저에서는 안전한 보드 저장 잠금을 사용할 수 없어요. 최신 브라우저에서 열어 주세요.", "Safe board storage locks are unavailable. Open this in a current browser."));
    return navigator.locks.request(NAMESPACE + ":" + key, action);
  });
  async function hydrate(value: Stored, cas: StudioOpfsAssetStore, signal?: AbortSignal): Promise<CreativeWorkspace> {
    const images = [];
    for (const { ref, ...asset } of value.assets) {
      active(signal);
      const bytes = await cas.get(ref.hash, { verify: true }); active(signal);
      if (!bytes || bytes.length !== ref.bytes) throw corrupt();
      images.push({ ...asset, dataUrl: creativeBytesDataUrl(bytes, ref.mime) });
    }
    return parseCreativeWorkspace({ schemaVersion: 1, title: value.title, assets: images, items: value.items });
  }
  return {
    async load(scope, signal) {
      const key = creativeScopeKey(scope); active(signal);
      return exclusive(key, async () => {
        const kv = await metadata(); active(signal);
        const raw = await kv.get("current:" + key); active(signal);
        if (raw === null) return null;
        const head = pointer(raw, key); const saved = await record(kv, key, head.revision);
        const value = await hydrate(saved, await assets(), signal); active(signal);
        return { value, revision: saved.revision, savedAt: saved.savedAt };
      });
    },
    async save(scope, input, expectedRevision, signal) {
      const selectedScope = creativeScopeSchema.parse(scope); const key = creativeScopeKey(selectedScope);
      const value = parseCreativeWorkspace(input); active(signal);
      return exclusive(key, async () => {
        const kv = await metadata(); const rawBefore = await kv.get("current:" + key); active(signal);
        const before = rawBefore === null ? null : pointer(rawBefore, key);
        if ((before?.revision ?? null) !== expectedRevision) throw conflict();
        const previous = before ? await record(kv, key, before.revision) : null;
        const cas = await assets(); active(signal);
        if (previous) await hydrate(previous, cas, signal);
        const storedAssets: Stored["assets"] = [];
        for (const { dataUrl, ...asset } of value.assets) {
          const image = creativeImageBytes(dataUrl); active(signal);
          const written = await cas.put(image.bytes, { mime: image.mime }); active(signal);
          const ref = refSchema.parse(written.ref);
          if (ref.bytes !== image.bytes.length || ref.mime !== image.mime) throw corrupt();
          const check = await cas.get(ref.hash, { verify: true }); active(signal);
          if (!check || check.length !== image.bytes.length || check.some((byte, index) => byte !== image.bytes[index])) throw corrupt();
          storedAssets.push({ ...asset, ref });
        }
        const revision = crypto.randomUUID(); const savedAt = new Date().toISOString();
        const saved = storedSchema.parse({ schemaVersion: 1, scope: selectedScope, revision, savedAt, title: value.title, assets: storedAssets, items: value.items });
        const rawRecord = JSON.stringify(saved);
        if (rawRecord.length > CREATIVE_LIMITS.metadataCharacters) throw corrupt();
        const owner = NAMESPACE + ":" + key;
        const retained = [...new Set([...storedAssets.map((asset) => asset.ref.hash), ...(previous?.assets.map((asset) => asset.ref.hash) ?? [])])];
        const pins = [...new Set([...await cas.ownerRefs(owner), ...retained])]; active(signal);
        await cas.setOwnerRefs(owner, pins);
        const actual = new Set<string>(await cas.ownerRefs(owner));
        if (pins.some((hash) => !actual.has(hash))) throw new CreativeWorkspaceStorageError("unverified", t("원본 보관 상태를 확인하지 못했어요.", "The original assets could not be pinned."));
        for (const asset of [...storedAssets, ...(previous?.assets ?? [])]) {
          const bytes = await cas.get(asset.ref.hash, { verify: true }); active(signal);
          if (!bytes || bytes.length !== asset.ref.bytes) throw corrupt();
        }
        active(signal);
        const recordKey = "revision:" + key + ":" + revision;
        if (await kv.get(recordKey) !== null) throw conflict();
        await verifiedWrite(kv, recordKey, rawRecord); active(signal);
        if (await kv.get("current:" + key) !== rawBefore) throw conflict();
        const next: Pointer = { scope: selectedScope, revision, ...(before ? { previousRevision: before.revision } : {}) };
        active(signal);
        await verifiedWrite(kv, "current:" + key, JSON.stringify(next));
        // SQLite의 현재 포인터가 커밋 지점이다. 정리 실패는 저장 성공과 별도로 기록한다.
        let cleanupPending = false;
        try { await cas.setOwnerRefs(owner, retained); if (before?.previousRevision) await kv.delete("revision:" + key + ":" + before.previousRevision); }
        catch { cleanupPending = true; }
        return { revision, savedAt, ...(cleanupPending ? { cleanupPending: true } : {}) };
      });
    },
  };
}
export const creativeWorkspaceRepository = createCreativeWorkspaceRepository();

