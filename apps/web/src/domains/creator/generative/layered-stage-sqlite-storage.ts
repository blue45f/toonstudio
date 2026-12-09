import { z } from "zod";

import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioOpfsAssetStore } from "../studio-opfs-asset-store";
import { MAX_WORKBENCH_LAYER_PIXELS, MAX_WORKBENCH_NODES, validateWorkbenchDimensions, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { MAX_CHARACTER_IMAGE_CHARS } from "./layered-stage-document-memory";
import { deserializeWorkbench, serializeWorkbench, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import {
  acquireLayeredStageAssets, acquireLayeredStageDatabase, LAYERED_WORKBENCH_NAMESPACE,
  withLayeredStageStorageLock, WorkbenchStorageConflictError, type LayeredStageStorageGuard,
} from "./layered-stage-storage-authority";

const MAX_MANIFEST_CHARS = MAX_CHARACTER_IMAGE_CHARS + 8 * 1024 * 1024;
const referenceSchema = z.object({
  hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  bytes: z.number().int().min(4).max(MAX_WORKBENCH_LAYER_PIXELS * 4),
});
const manifestSchema = z.object({
  version: z.literal(3), actorId: z.string().nullable(), documentId: z.string().min(1).max(100),
  payload: z.object({
    version: z.literal(2), documentId: z.string(), storageRevision: z.string().uuid(),
    canvasWidth: z.number().int(), canvasHeight: z.number().int(),
    layers: z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_WORKBENCH_NODES),
  }).passthrough(),
});
type Manifest = z.infer<typeof manifestSchema>;

function readManifest(raw: string, actorId: string | null, documentId: string): Manifest {
  if (raw.length > MAX_MANIFEST_CHARS) throw new Error("저장된 원고 본문이 허용 크기를 넘었어요.");
  const manifest = manifestSchema.parse(JSON.parse(raw));
  if (manifest.actorId !== actorId || manifest.documentId !== documentId || manifest.payload.documentId !== documentId) {
    throw new Error("저장된 원고의 계정·문서 범위가 일치하지 않아요.");
  }
  validateWorkbenchDimensions(manifest.payload.canvasWidth, manifest.payload.canvasHeight);
  let pixels = 0;
  for (const layer of manifest.payload.layers) {
    if (layer.kind === "folder") continue;
    if (layer.kind !== "raster" || typeof layer.width !== "number" || typeof layer.height !== "number"
      || !Number.isSafeInteger(layer.width) || !Number.isSafeInteger(layer.height)
      || layer.width < 1 || layer.height < 1 || layer.width > 16_384 || layer.height > 16_384) {
      throw new Error("저장된 원고의 래스터 크기가 올바르지 않아요.");
    }
    const ref = referenceSchema.parse(layer.rgbaRef);
    pixels += layer.width * layer.height;
    if (pixels > MAX_WORKBENCH_LAYER_PIXELS || ref.bytes !== layer.width * layer.height * 4) {
      throw new Error("저장된 원고의 픽셀 바이트 수가 올바르지 않아요.");
    }
  }
  return manifest;
}

function hashes(manifest: Manifest | null): string[] {
  return manifest?.payload.layers.flatMap((layer) => layer.kind === "raster"
    ? [referenceSchema.parse(layer.rgbaRef).hash] : []) ?? [];
}

export interface LayeredStageSqliteStorageOptions {
  readonly acquireDatabase?: () => Promise<Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
  readonly runExclusive?: <T>(key: string, work: () => Promise<T>) => Promise<T>;
}

/** SQLite가 원고 revision을 소유하며 OPFS에는 검증 가능한 RGBA 바이트만 둔다. */
export function createLayeredStageSqliteStorage(options: LayeredStageSqliteStorageOptions = {}) {
  const acquireDatabase = options.acquireDatabase ?? acquireLayeredStageDatabase;
  const acquireAssets = options.acquireAssets ?? acquireLayeredStageAssets;
  const exclusive = options.runExclusive ?? withLayeredStageStorageLock;
  return {
    async load(actorId: string | null, documentId: string): Promise<WorkbenchDocumentState | null> {
      const database = await acquireDatabase();
      const raw = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, workbenchStorageKey(actorId, documentId));
      if (raw === null) return null;
      const manifest = readManifest(raw, actorId, documentId);
      let assets: StudioOpfsAssetStore | null = null;
      const layers = [];
      for (const layer of manifest.payload.layers) {
        if (layer.kind === "folder") { layers.push(layer); continue; }
        const { rgbaRef, ...metadata } = layer;
        const ref = referenceSchema.parse(rgbaRef);
        assets ??= await acquireAssets();
        const bytes = await assets.get(ref.hash, { verify: true });
        if (!bytes || bytes.byteLength !== ref.bytes) throw new Error("저장한 원고 픽셀이 없거나 손상됐어요.");
        layers.push({ ...metadata, rgbaBuffer: bytes.slice().buffer });
      }
      return deserializeWorkbench({ ...manifest.payload, layers });
    },

    async save(state: WorkbenchDocumentState, actorId: string | null, expectedRevision: string | null,
      guard: LayeredStageStorageGuard = {}): Promise<{ readonly savedAtIso: string; readonly storageRevision: string }> {
      guard.assertCurrent?.();
      const savedAtIso = new Date().toISOString();
      const storageRevision = crypto.randomUUID();
      // 호출 후 편집자가 공유 typed array를 바꾸더라도 저장할 스냅샷은 변하지 않는다.
      const snapshot = deserializeWorkbench(serializeWorkbench({ ...state, storageRevision }, savedAtIso));
      const key = workbenchStorageKey(actorId, snapshot.documentId);
      return exclusive(key, async () => {
        guard.assertCurrent?.();
        const database = await acquireDatabase();
        const previousRaw = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key);
        const previous = previousRaw === null ? null : readManifest(previousRaw, actorId, snapshot.documentId);
        if ((previous?.payload.storageRevision ?? null) !== expectedRevision) throw new WorkbenchStorageConflictError();
        guard.assertCurrent?.();
        const assets = await acquireAssets();
        const layers = [];
        const nextHashes: string[] = [];
        for (const layer of snapshot.layers) {
          if (layer.kind === "folder") { layers.push(layer); continue; }
          guard.assertCurrent?.();
          const { rgba, ...metadata } = layer;
          const result = await assets.put(rgba, { codec: "identity", mime: "application/x-toonstudio-rgba" });
          const verified = await assets.get(result.ref.hash, { verify: true });
          if (result.ref.bytes !== rgba.byteLength || !verified || verified.byteLength !== rgba.byteLength) {
            throw new Error("원고 픽셀 저장을 확인하지 못했어요.");
          }
          layers.push({ ...metadata, rgbaRef: { hash: result.ref.hash, bytes: result.ref.bytes } });
          nextHashes.push(result.ref.hash);
        }
        const nextRaw = JSON.stringify({ version: 3, actorId, documentId: snapshot.documentId,
          payload: { ...snapshot, version: 2, layers } });
        readManifest(nextRaw, actorId, snapshot.documentId);
        const owner = `${LAYERED_WORKBENCH_NAMESPACE}:${key}`;
        guard.assertCurrent?.();
        await assets.setOwnerRefs(owner, [...new Set([...hashes(previous), ...await assets.ownerRefs(owner), ...nextHashes])]);
        guard.assertCurrent?.();
        // 읽은 원문과 새 원문을 같은 SQLite tx에서 비교·기록한다. get/set으로 대체하지 않는다.
        if (!await database.kvCompareAndSet(LAYERED_WORKBENCH_NAMESPACE, key, previousRaw, nextRaw)) {
          throw new WorkbenchStorageConflictError();
        }
        // ACK 뒤의 참조 축소 실패는 안전한 여분 참조다. 데이터 삭제·sweep은 하지 않는다.
        await assets.setOwnerRefs(owner, [...new Set(nextHashes)]).catch(() => undefined);
        return { savedAtIso, storageRevision };
      });
    },
  };
}

export const layeredStageSqliteStorage = createLayeredStageSqliteStorage();
