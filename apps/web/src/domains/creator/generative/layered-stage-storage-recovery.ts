import { z } from "zod";

import type { StudioAtomicKeyValueDatabase, StudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { encodeWorkbenchSnapshot } from "./layered-stage-document-snapshot";
import { workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { LAYERED_WORKBENCH_NAMESPACE, type LayeredStageStorageGuard } from "./layered-stage-storage-authority";
import {
  ALTERNATE_WORKBENCH_NAMESPACE, WORKBENCH_SESSION_NAMESPACE, MAX_WORKBENCH_MANIFEST_CHARS,
  layeredStageManifestHashes, readLayeredStageManifest, readWorkbenchSnapshotManifest, workbenchSourceFingerprint,
} from "./layered-stage-storage-manifest";

export const LAYERED_RECOVERY_NAMESPACE = "studio-layered-recovery";
export type LayeredStageStorageDatabase = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet"> & {
  readonly kvList?: StudioEnumerableKeyValueDatabase["kvList"];
};
const sourceNamespaceSchema = z.enum([LAYERED_WORKBENCH_NAMESPACE, ALTERNATE_WORKBENCH_NAMESPACE, WORKBENCH_SESSION_NAMESPACE]);
const recoverySchema = z.object({
  version: z.literal(1), actorId: z.string().nullable(), documentId: z.string().min(1).max(100),
  sourceNamespace: sourceNamespaceSchema, sourceKey: z.string(), sourceRaw: z.string().max(MAX_WORKBENCH_MANIFEST_CHARS),
  sourceFingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  refs: z.array(z.string().regex(/^sha256:[a-f0-9]{64}$/u)), createdAtIso: z.string().datetime(),
}).strict();

export interface LayeredStageRecoveryCandidate {
  readonly id: string;
  readonly label: string;
  readonly sourceNamespace: string;
  readonly sourceKey: string;
  readonly sourceRaw: string;
  readonly recordNamespace: string;
  readonly recordKey: string;
  readonly recordRaw: string;
}
export interface LayeredStageRecoveryPreview {
  readonly candidate: LayeredStageRecoveryCandidate;
  readonly document: WorkbenchDocumentState;
  readonly currentRaw: string | null;
  readonly alternateRaw: string | null;
}

export function liveWorkbenchCandidate(namespace: string, key: string, raw: string): LayeredStageRecoveryCandidate {
  return { id: `${namespace}:${key}`, label: namespace === LAYERED_WORKBENCH_NAMESPACE ? "현재 기기 원고" : "전체 스냅샷 원고",
    sourceNamespace: namespace, sourceKey: key, sourceRaw: raw, recordNamespace: namespace, recordKey: key, recordRaw: raw };
}

async function archivedCandidate(key: string, raw: string, actorId: string | null, documentId: string): Promise<LayeredStageRecoveryCandidate> {
  const record = recoverySchema.parse(JSON.parse(raw));
  const fingerprint = await workbenchSourceFingerprint(record.sourceRaw);
  if (record.actorId !== actorId || record.documentId !== documentId
    || record.sourceKey !== workbenchStorageKey(actorId, documentId) || record.sourceFingerprint !== fingerprint
    || key !== JSON.stringify([actorId, documentId, record.sourceNamespace, fingerprint])) {
    throw new Error("복구 기록의 계정·원고·원문 무결성이 일치하지 않아요.");
  }
  return { id: `${LAYERED_RECOVERY_NAMESPACE}:${key}`, label: `보존 원고 · ${record.createdAtIso}`,
    sourceNamespace: record.sourceNamespace, sourceKey: record.sourceKey, sourceRaw: record.sourceRaw,
    recordNamespace: LAYERED_RECOVERY_NAMESPACE, recordKey: key, recordRaw: raw };
}

/** 원문과 별도 자산 소유권을 함께 보존한다. 성공한 복구 행은 수정하거나 삭제하지 않는다. */
export async function archiveWorkbenchRaw(database: LayeredStageStorageDatabase, assets: StudioOpfsAssetStore,
  actorId: string | null, documentId: string, namespace: string, raw: string,
  guard: LayeredStageStorageGuard = {}): Promise<LayeredStageRecoveryCandidate> {
  guard.assertCurrent?.();
  sourceNamespaceSchema.parse(namespace);
  if (raw.length > MAX_WORKBENCH_MANIFEST_CHARS) throw new Error("원본 복구 기록의 크기 한도를 넘었어요. 원고를 교체하지 않았어요.");
  const sourceKey = workbenchStorageKey(actorId, documentId);
  const fingerprint = await workbenchSourceFingerprint(raw);
  const key = JSON.stringify([actorId, documentId, namespace, fingerprint]);
  const owner = `${LAYERED_RECOVERY_NAMESPACE}:${key}`;
  const sourceOwner = `${namespace}:${sourceKey}`;
  const refs = new Set<string>([...await assets.ownerRefs(sourceOwner), ...await assets.ownerRefs(owner)]);
  let verifiedRefs: string[] = [];
  try {
    verifiedRefs = namespace === LAYERED_WORKBENCH_NAMESPACE
      ? layeredStageManifestHashes(readLayeredStageManifest(raw, actorId, documentId))
      : [readWorkbenchSnapshotManifest(raw, documentId).hash];
  } catch {
    // 손상 원문도 내려받을 수 있게 그대로 보존한다. 기존 owner의 해시는 절대 줄이지 않는다.
  }
  for (const hash of verifiedRefs) refs.add(hash);
  guard.assertCurrent?.();
  await assets.setOwnerRefs(owner, [...refs], { retainFromOwner: sourceOwner });
  // 참조 등록 전 sweep이 끼어들었다면 발행하지 않는다. 원본 저장소의 참조는 건드리지 않는다.
  for (const hash of verifiedRefs) {
    if (!await assets.get(hash, { verify: true })) throw new Error("원본 이미지의 복구 사본을 확인하지 못해 원고를 교체하지 않았어요.");
  }
  const record = recoverySchema.parse({ version: 1, actorId, documentId, sourceNamespace: namespace, sourceKey,
    sourceRaw: raw, sourceFingerprint: fingerprint, refs: [...refs], createdAtIso: new Date().toISOString() });
  const serialized = JSON.stringify(record);
  guard.assertCurrent?.();
  const existing = await database.kvGet(LAYERED_RECOVERY_NAMESPACE, key);
  if (existing === null) {
    try { await database.kvCompareAndSet(LAYERED_RECOVERY_NAMESPACE, key, null, serialized); }
    catch (cause) {
      // ACK가 없어도 정확한 원문을 다시 읽은 경우에만 보존 완료로 인정한다.
      const confirmed = await database.kvGet(LAYERED_RECOVERY_NAMESPACE, key);
      if (confirmed === null) throw cause;
      const candidate = await archivedCandidate(key, confirmed, actorId, documentId);
      if (candidate.sourceRaw !== raw) throw cause;
      guard.assertCurrent?.();
      return candidate;
    }
  }
  const confirmed = await database.kvGet(LAYERED_RECOVERY_NAMESPACE, key);
  if (confirmed === null) throw new Error("원본 복구 기록의 저장을 확인하지 못했어요.");
  const candidate = await archivedCandidate(key, confirmed, actorId, documentId);
  if (candidate.sourceRaw !== raw) throw new Error("복구 기록의 원문이 달라 원고를 교체하지 않았어요.");
  guard.assertCurrent?.();
  return candidate;
}

export async function archiveWorkbenchDocument(database: LayeredStageStorageDatabase, assets: StudioOpfsAssetStore,
  document: WorkbenchDocumentState, actorId: string | null, guard: LayeredStageStorageGuard = {}): Promise<LayeredStageRecoveryCandidate> {
  const savedAtIso = new Date().toISOString();
  const storageRevision = document.storageRevision ?? crypto.randomUUID();
  const bytes = encodeWorkbenchSnapshot({ ...document, storageRevision }, savedAtIso);
  guard.assertCurrent?.();
  const result = await assets.put(bytes, { mime: "application/vnd.toonstudio.layered-artwork", codec: "identity" });
  if (result.ref.bytes !== bytes.byteLength) throw new Error("현재 편집의 복구 바이트 수가 일치하지 않아요.");
  return archiveWorkbenchRaw(database, assets, actorId, document.documentId, WORKBENCH_SESSION_NAMESPACE,
    JSON.stringify({ version: 1, documentId: document.documentId, storageRevision, savedAtIso,
      hash: result.ref.hash, bytes: result.ref.bytes }), guard);
}

export async function listWorkbenchRecovery(database: LayeredStageStorageDatabase, actorId: string | null,
  documentId: string, afterKey?: string): Promise<{ candidates: LayeredStageRecoveryCandidate[]; nextKey: string | null }> {
  if (!database.kvList) throw new Error("저장소의 복구 목록 기능을 사용할 수 없어요. 원본은 보존돼요.");
  const candidates: LayeredStageRecoveryCandidate[] = [];
  const sourceKey = workbenchStorageKey(actorId, documentId);
  if (afterKey === undefined) {
    for (const namespace of [LAYERED_WORKBENCH_NAMESPACE, ALTERNATE_WORKBENCH_NAMESPACE]) {
      const raw = await database.kvGet(namespace, sourceKey);
      if (raw !== null) candidates.push(liveWorkbenchCandidate(namespace, sourceKey, raw));
    }
  }
  const prefix = `${JSON.stringify([actorId, documentId]).slice(0, -1)},`;
  const rows = await database.kvList(LAYERED_RECOVERY_NAMESPACE, { prefix, afterKey, limit: 10 });
  for (const row of rows) {
    try { candidates.push(await archivedCandidate(row.key, row.value, actorId, documentId)); }
    catch {
      // 읽지 못하는 복구 기록 하나가 정상 원고의 선택·원문 내보내기까지 막아서는 안 된다.
      candidates.push({ id: `${LAYERED_RECOVERY_NAMESPACE}:${row.key}`, label: "읽지 못한 복구 기록",
        sourceNamespace: LAYERED_WORKBENCH_NAMESPACE, sourceKey, sourceRaw: row.value,
        recordNamespace: LAYERED_RECOVERY_NAMESPACE, recordKey: row.key, recordRaw: row.value });
    }
  }
  return { candidates, nextKey: rows.length === 10 ? rows.at(-1)?.key ?? null : null };
}

export async function assertWorkbenchRecoverySource(database: LayeredStageStorageDatabase,
  candidate: LayeredStageRecoveryCandidate, actorId: string | null, documentId: string): Promise<void> {
  if (candidate.sourceKey !== workbenchStorageKey(actorId, documentId)) throw new Error("복구할 원고의 계정·문서 범위가 바뀌었어요.");
  sourceNamespaceSchema.parse(candidate.sourceNamespace);
  if (candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE) {
    const verified = await archivedCandidate(candidate.recordKey, candidate.recordRaw, actorId, documentId);
    if (verified.sourceRaw !== candidate.sourceRaw || verified.sourceNamespace !== candidate.sourceNamespace) {
      throw new Error("복구할 원고의 원문이 일치하지 않아요.");
    }
  } else if (candidate.recordNamespace !== candidate.sourceNamespace || candidate.recordKey !== candidate.sourceKey
    || candidate.recordRaw !== candidate.sourceRaw || candidate.sourceNamespace === WORKBENCH_SESSION_NAMESPACE) {
    throw new Error("복구 원고의 저장 위치가 일치하지 않아요.");
  }
  if (await database.kvGet(candidate.recordNamespace, candidate.recordKey) !== candidate.recordRaw) {
    throw new Error("미리보기 이후 원고가 바뀌었어요. 복구 목록을 다시 열어 주세요.");
  }
}
