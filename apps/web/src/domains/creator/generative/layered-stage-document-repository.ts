import { z } from "zod";
import { acquireStudioLocalDatabase } from "../studio-local-database-runtime";
import { acquireProductStudioAssetCasStore } from "../studio-asset-library-sqlite-opfs-repository";
import type { StudioLocalDatabase } from "../studio-local-database";
import type { StudioOpfsAssetStore } from "../studio-opfs-asset-store";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { decodeWorkbenchSnapshot, encodeWorkbenchSnapshot, MAX_WORKBENCH_SNAPSHOT_BYTES } from "./layered-stage-document-snapshot";
import { workbenchStorageKey, WorkbenchStorageConflictError } from "./layered-stage-storage-scope";

export const WORKBENCH_DOCUMENT_NAMESPACE = "studio-layered-artwork";
const manifestSchema = z.object({
  version: z.literal(1),
  documentId: z.string().min(1).max(100),
  storageRevision: z.string().uuid(),
  savedAtIso: z.string().datetime(),
  hash: z.string().regex(/^sha256:[0-9a-f]{64}$/u),
  bytes: z.number().int().positive().max(MAX_WORKBENCH_SNAPSHOT_BYTES),
});
type Manifest = z.infer<typeof manifestSchema>;
export interface WorkbenchSaveReceipt { readonly savedAtIso: string; readonly storageRevision: string }
export type WorkbenchRunExclusive = <T>(scope: string, run: () => Promise<T>) => Promise<T>;

const browserExclusive: WorkbenchRunExclusive = async (scope, run) => {
  if (typeof navigator === "undefined" || !navigator.locks) {
    throw new Error("이 브라우저에서는 안전한 자동 저장 잠금을 사용할 수 없어요. PSD로 원고를 보관해 주세요.");
  }
  return navigator.locks.request(`${WORKBENCH_DOCUMENT_NAMESPACE}:${scope}`, run);
};

export function createWorkbenchDocumentRepository(options: {
  acquireDatabase?: () => Promise<Pick<StudioLocalDatabase, "kvGet" | "kvSet">>;
  acquireAssets?: () => Promise<StudioOpfsAssetStore>;
  runExclusive?: WorkbenchRunExclusive;
} = {}) {
  const database = options.acquireDatabase ?? acquireStudioLocalDatabase;
  const assets = options.acquireAssets ?? acquireProductStudioAssetCasStore;
  const exclusive = options.runExclusive ?? browserExclusive;
  function readManifest(raw: string | null, documentId: string): Manifest | null {
    if (raw === null) return null;
    const manifest = manifestSchema.parse(JSON.parse(raw));
    if (manifest.documentId !== documentId) throw new Error("다른 원고의 저장 정보여서 불러오지 않았어요.");
    return manifest;
  }
  return {
    async load(actorId: string | null, documentId = "local-layered-document"): Promise<WorkbenchDocumentState | null> {
      const scope = workbenchStorageKey(actorId, documentId);
      return exclusive(scope, async () => {
        const manifest = readManifest(await (await database()).kvGet(WORKBENCH_DOCUMENT_NAMESPACE, scope), documentId);
        if (!manifest) return null;
        const bytes = await (await assets()).get(manifest.hash, { verify: true });
        if (!bytes || bytes.byteLength !== manifest.bytes) throw new Error("저장된 원고 파일이 없거나 손상됐어요. 현재 편집은 보존했어요.");
        const restored = decodeWorkbenchSnapshot(bytes);
        if (restored.documentId !== documentId || restored.storageRevision !== manifest.storageRevision || restored.lastSavedAtIso !== manifest.savedAtIso) {
          throw new Error("원고 파일과 저장 정보가 일치하지 않아 복원을 멈췄어요.");
        }
        return restored;
      });
    },
    async save(document: WorkbenchDocumentState, actorId: string | null, expectedRevision: string | null = document.storageRevision ?? null): Promise<WorkbenchSaveReceipt> {
      const scope = workbenchStorageKey(actorId, document.documentId);
      return exclusive(scope, async () => {
        const db = await database();
        const previous = readManifest(await db.kvGet(WORKBENCH_DOCUMENT_NAMESPACE, scope), document.documentId);
        if ((previous?.storageRevision ?? null) !== expectedRevision) throw new WorkbenchStorageConflictError();
        const receipt = { storageRevision: crypto.randomUUID(), savedAtIso: new Date().toISOString() };
        const bytes = encodeWorkbenchSnapshot({ ...document, storageRevision: receipt.storageRevision }, receipt.savedAtIso);
        const store = await assets();
        const stored = await store.put(bytes, { mime: "application/vnd.toonstudio.layered-artwork", codec: "identity" });
        const verified = await store.get(stored.ref.hash, { verify: true });
        if (!verified || verified.byteLength !== bytes.byteLength || stored.ref.bytes !== bytes.byteLength) throw new Error("원고 파일 저장을 확인하지 못했어요. PSD로 보관한 뒤 다시 시도해 주세요.");
        const owner = `${WORKBENCH_DOCUMENT_NAMESPACE}:${scope}`;
        const retained = await store.ownerRefs(owner);
        // SQLite commit의 성공 여부가 불명확한 경우에도 양쪽 원본을 GC로 잃지 않는다.
        await store.setOwnerRefs(owner, [...new Set([...retained, ...(previous ? [previous.hash] : []), stored.ref.hash])]);
        const manifest: Manifest = { version: 1, documentId: document.documentId, ...receipt, hash: stored.ref.hash, bytes: stored.ref.bytes };
        const serialized = JSON.stringify(manifest);
        try {
          await db.kvSet(WORKBENCH_DOCUMENT_NAMESPACE, scope, serialized);
        } catch (error) {
          // 응답만 유실된 commit은 같은 manifest를 다시 읽어 확인할 수 있을 때만 성공이다.
          let committed = false;
          try { committed = await db.kvGet(WORKBENCH_DOCUMENT_NAMESPACE, scope) === serialized; } catch { /* 두 원본 참조를 유지한다. */ }
          if (!committed) throw error;
        }
        try { await store.setOwnerRefs(owner, [stored.ref.hash]); } catch { /* 정리 실패는 이미 내구화된 원고의 저장 실패가 아니다. 기존 참조를 유지한다. */ }
        return receipt;
      });
    },
  };
}

export const workbenchRepository = createWorkbenchDocumentRepository();
