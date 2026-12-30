import { createHash } from "node:crypto";
import { vi } from "vitest";
import { createStudioOpfsAssetStore } from "../../../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../../wasm64/core-runtime/studio-opfs-filesystem";
import type { CreativeJobMetadataStore, CreativeJobStorageDependencies } from "../creative-job-storage";
import { creativeJobHeadSchema, creativeJobRevisionSchema, creativeJobScopeKey, type CreativeJobRevision, type CreativeJobGuard } from "../creative-job-storage-model";

/** 원자적 메타데이터 포트 대역과 실제 CAS 구현으로 저장 실패 지점을 제어한다. */
export function creativeJobStorageFixture() {
  const values = new Map<string, string>();
  const kv = {
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    delete: vi.fn(async (key: string) => { values.delete(key); }),
    compareAndSet: vi.fn(async (key: string, expected: string | null, next: string | null) => {
      if ((values.get(key) ?? null) !== expected) return false;
      if (next === null) values.delete(key); else values.set(key, next); return true;
    }),
  } satisfies CreativeJobMetadataStore;
  const fs = createStudioOpfsMemoryFileSystem();
  const cas = createStudioOpfsAssetStore({ fs, compressionScope: {}, digest: async (bytes) => Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer });
  const locks = new Map<string, Promise<unknown>>();
  const exclusive = <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const pending = (locks.get(key) ?? Promise.resolve()).then(action, action);
    locks.set(key, pending.catch(() => undefined)); return pending;
  };
  const readLegacy = vi.fn<NonNullable<CreativeJobStorageDependencies["readLegacy"]>>(async (_scope: string, _guard: CreativeJobGuard) => null);
  const options = { metadata: async () => kv, assets: async () => cas, exclusive, readLegacy } satisfies CreativeJobStorageDependencies;
  const currentKey = (scope: string) => "current:" + creativeJobScopeKey(scope);
  const current = (scope: string) => {
    const raw = values.get(currentKey(scope)); if (!raw) throw new Error("현재 포인터 fixture 누락");
    const head = creativeJobHeadSchema.parse(JSON.parse(raw));
    const key = "revision:" + creativeJobScopeKey(scope) + ":" + head.revision;
    const stored = values.get(key); if (!stored) throw new Error("revision fixture 누락");
    return { head, key, value: creativeJobRevisionSchema.parse(JSON.parse(stored)), raw };
  };
  const rewrite = (scope: string, change: (value: CreativeJobRevision) => void) => {
    const record = current(scope); change(record.value); const raw = JSON.stringify(record.value);
    values.set(record.key, raw);
    values.set(currentKey(scope), JSON.stringify({ ...record.head, digest: createHash("sha256").update(raw).digest("hex") }));
  };
  return { values, kv, fs, cas, options, readLegacy, currentKey, current, rewrite };
}
