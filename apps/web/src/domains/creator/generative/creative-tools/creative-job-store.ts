import { z } from "zod";
import { creativeReferenceBytes, creativeRequestFingerprint } from "./creative-provider-request";
import type { CreativeArtifact } from "./creative-provider-schema";
import { createCreativeJobStorage, type CreativeJobStorageDependencies } from "./creative-job-storage";
import { externalizeCreativeArtifact, externalizeCreativeJob, hydrateCreativeArtifacts, hydrateCreativeJob } from "./creative-job-storage-assets";
import {
  assertCreativeJobCurrent as active, CREATIVE_JOB_LIMITS as LIMITS, creativeJobSchema, creativeJobSummary, creativeJobConflict,
  jobText as t, parseLegacyCreativeJobs, retainedCreativeJobBytes, storedCreativeJobSchema, terminalCreativeJob as terminal,
  type CreativeJob, type CreativeJobGuard, type CreativeJobSummary, type CreativeJobUpdate, type StoredCreativeJobRecord,
} from "./creative-job-storage-model";

export { creativeJobSchema, type CreativeJob, type CreativeJobSummary, type CreativeJobUpdate } from "./creative-job-storage-model";
const idSchema = z.string().uuid();
function find(records: readonly StoredCreativeJobRecord[], id: string): StoredCreativeJobRecord {
  idSchema.parse(id); const record = records.find((entry) => entry.job.id === id);
  if (!record) throw new Error(t("이 프로젝트의 작업 기록을 찾지 못했어요.", "This project's job record was not found."));
  return record;
}
function replace(records: readonly StoredCreativeJobRecord[], record: StoredCreativeJobRecord): StoredCreativeJobRecord[] {
  return records.map((previous) => previous.job.id === record.job.id ? record : previous);
}
function expectedKind(operation: CreativeJob["operation"]): CreativeArtifact["kind"] {
  return operation === "visual-prompt" ? "text" : operation.startsWith("video-") || operation === "avatar" ? "video" : "image";
}

/** SQLite의 원자적 현재 포인터와 OPFS 원본을 사용한다. 비용 동의·API 키 원문은 보관하지 않는다. */
export function createCreativeJobStore(options: CreativeJobStorageDependencies = {}) {
  const storage = createCreativeJobStorage(options);
  const list = (scope: string, guard: CreativeJobGuard = () => true): Promise<CreativeJobSummary[]> =>
    storage.read(scope, guard, async (value) => (value?.jobs ?? []).map((record) => creativeJobSummary(record.job)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  const get = (scope: string, id: string, guard: CreativeJobGuard = () => true): Promise<CreativeJob> =>
    storage.read(scope, guard, async (value, assets) => hydrateCreativeJob(find(value?.jobs ?? [], id), await assets(), guard));
  return {
    list, get,
    getSummary: (scope: string, id: string, guard: CreativeJobGuard = () => true) => storage.read(scope, guard, async (value) => creativeJobSummary(find(value?.jobs ?? [], id).job)),
    isLegacyImportAvailable: (scope: string, guard: CreativeJobGuard = () => true) => storage.read(scope, guard, async (value) => value === null),
    cleanupPending: storage.cleanupPending,
    async prepare(scope: string, input: CreativeJob, guard: CreativeJobGuard = () => true): Promise<CreativeJob> {
      const job = creativeJobSchema.parse(input);
      if (job.state !== "prepared" || job.providerRequestId || job.artifactCount) throw new Error(t("새 작업의 준비 상태가 올바르지 않아요.", "The new job is not in a valid prepared state."));
      const fingerprint = creativeRequestFingerprint(job.request);
      return storage.mutate(scope, guard, async (value, assets) => {
        const records = value?.jobs ?? [];
        if (records.some((record) => record.job.id === job.id || record.fingerprint === fingerprint && !terminal(record.job.state))) {
          throw new Error(t("같은 입력의 작업이 이미 있어요. 기존 작업을 조회해 주세요.", "A job with the same input already exists. Check the existing job."));
        }
        if (records.some((record) => !terminal(record.job.state))) throw new Error(t("진행 중이거나 접수 미확정인 작업을 먼저 확인해 주세요.", "Resolve the active or uncertain submission first."));
        if (records.length >= LIMITS.jobs) throw new Error(t("이 프로젝트의 작업 보관 한도에 도달했어요.", "This project's job archive limit has been reached."));
        if (retainedCreativeJobBytes(records) + job.request.references.reduce((sum, reference) => sum + creativeReferenceBytes(reference), 0) + LIMITS.resultBytes > LIMITS.scopeBytes) {
          throw new Error(t("완료 원본까지 보관할 여유가 없어 접수하지 않았어요.", "The request was not submitted because there is no room for its completed originals."));
        }
        const record = await externalizeCreativeJob(job, await assets(), guard);
        return { records: [...records, record], result: job };
      });
    },
    async update(scope: string, id: string, patch: CreativeJobUpdate, guard: CreativeJobGuard = () => true): Promise<CreativeJobSummary> {
      idSchema.parse(id);
      if (patch.state === "completed") throw new Error(t("완료 처리는 결과 파일 저장을 통해서만 할 수 있어요.", "Completion requires saving the result files."));
      const captured = { ...patch };
      return storage.mutate(scope, guard, async (value) => {
        const records = value?.jobs ?? []; const previous = find(records, id); const old = previous.job;
        if (!terminal(old.state) && captured.state === "cancelled" && old.state !== "prepared" && !old.providerRequestId && !captured.providerRequestId) {
          throw new Error(t("접수 미확정 작업은 공급자 취소 확인 없이 취소 완료로 바꿀 수 없어요.", "An uncertain submission requires provider confirmation before it can be marked cancelled."));
        }
        if (old.providerRequestId && captured.providerRequestId && old.providerRequestId !== captured.providerRequestId) throw new Error(t("기존 공급자 요청 ID를 바꿀 수 없어요.", "The existing provider request ID cannot be changed."));
        if (captured.providerRequestId && records.some((record) => record.job.id !== id && record.job.providerRequestId === captured.providerRequestId)) throw new Error(t("이 요청 ID는 다른 작업에 연결돼 있어요.", "This request ID is already linked to another job."));
        if (terminal(old.state) || old.state === "running" && captured.state === "queued" || old.providerRequestId && ["prepared", "submission-unknown"].includes(captured.state)) {
          return { records, result: creativeJobSummary(old) };
        }
        if (captured.state === "prepared" && old.state !== "prepared" || captured.state === "submission-unknown" && !["prepared", "submission-unknown"].includes(old.state)) throw new Error(t("유료 접수 이전 상태로 되돌릴 수 없어요.", "A paid submission cannot return to its pre-submission state."));
        const state = old.state === "cancel-requested" && ["queued", "running", "submission-unknown"].includes(captured.state) ? "cancel-requested" as const : captured.state;
        const job = storedCreativeJobSchema.parse({ ...old, ...captured, state, providerRequestId: old.providerRequestId ?? captured.providerRequestId });
        return { records: replace(records, { ...previous, job }), result: creativeJobSummary(job) };
      });
    },
    async cancelIntent(scope: string, id: string, guard: CreativeJobGuard = () => true): Promise<CreativeJobSummary> {
      return storage.mutate(scope, guard, async (value) => {
        const records = value?.jobs ?? []; const previous = find(records, id); const old = previous.job;
        if (terminal(old.state)) return { records, result: creativeJobSummary(old) };
        const state = old.state === "prepared" ? "cancelled" : "cancel-requested";
        const error = state === "cancel-requested" && !old.providerRequestId
          ? t("접수 결과가 미확정이라 공급자 취소를 확인할 수 없어요. 요청 ID로 복구하면 취소를 이어갑니다.", "Provider cancellation cannot be confirmed while submission is uncertain. Recover the request ID to continue cancellation.")
          : old.error;
        const job = storedCreativeJobSchema.parse({ ...old, state, error, updatedAt: new Date().toISOString() });
        return { records: replace(records, { ...previous, job }), result: creativeJobSummary(job) };
      });
    },
    async complete(scope: string, id: string, outputs: readonly CreativeArtifact[], guard: CreativeJobGuard = () => true): Promise<CreativeJobSummary> {
      idSchema.parse(id); active(guard);
      if (!outputs.length || outputs.length > 32 || outputs.reduce((size, artifact) => size + artifact.blob.size, 0) > LIMITS.resultBytes) throw new Error(t("결과 파일 수 또는 전체 크기가 보관 한도를 벗어났어요.", "The result count or combined size exceeds the archive limit."));
      const captured = outputs.map((output) => ({ ...output }));
      return storage.mutate(scope, guard, async (value, assets) => {
        const records = value?.jobs ?? []; const previous = find(records, id);
        if (!previous.job.providerRequestId) throw new Error(t("접수가 확인된 작업만 완료 원본을 보관할 수 있어요.", "Only a confirmed submission can receive completed originals."));
        if (terminal(previous.job.state)) return { records, result: creativeJobSummary(previous.job) };
        if (captured.some((artifact) => artifact.kind !== expectedKind(previous.job.operation))) throw new Error(t("작업 종류와 결과 파일이 일치하지 않아요.", "The result files do not match the operation."));
        const cas = await assets(); const artifacts = [];
        for (const output of captured) { artifacts.push(await externalizeCreativeArtifact(output, cas, guard)); active(guard); }
        const job = storedCreativeJobSchema.parse({ ...previous.job, state: "completed", artifactCount: artifacts.length, error: undefined, updatedAt: new Date().toISOString() });
        const next = replace(records, { ...previous, job, artifacts });
        if (retainedCreativeJobBytes(next) > LIMITS.scopeBytes) throw new Error(t("원본 보관 한도를 넘었어요.", "The original archive limit was exceeded."));
        return { records: next, result: creativeJobSummary(job) };
      });
    },
    getArtifacts(scope: string, id: string, guard: CreativeJobGuard = () => true): Promise<CreativeArtifact[]> {
      return storage.read(scope, guard, async (value, assets) => {
        const record = find(value?.jobs ?? [], id);
        if (record.job.state !== "completed" || !record.artifacts.length) throw new Error(t("보관한 완료 원본이 없어요.", "There are no saved completed originals."));
        return hydrateCreativeArtifacts(record, await assets(), guard);
      });
    },
    async remove(scope: string, id: string, guard: CreativeJobGuard = () => true): Promise<boolean> {
      idSchema.parse(id);
      return storage.mutate(scope, guard, async (value) => {
        const records = value?.jobs ?? []; const previous = records.find((record) => record.job.id === id);
        if (!previous) return { records, result: false };
        if (!terminal(previous.job.state)) throw new Error(t("접수 미확정 또는 진행 중인 작업은 삭제할 수 없어요.", "An uncertain or active job cannot be deleted."));
        return { records: records.filter((record) => record.job.id !== id), result: true };
      });
    },
    async importLegacy(scope: string, guard: CreativeJobGuard = () => true): Promise<{ imported: number; found: boolean }> {
      return storage.mutate<{ imported: number; found: boolean }>(scope, guard, async (value, assets) => {
        // 빈 목록이더라도 현재 포인터가 있으면 기존 삭제·가져오기 결정을 보존한다.
        if (value) throw new Error(t("현재 저장 기록이 있는 범위에는 이전 기록을 다시 가져올 수 없어요.", "Previous records cannot be imported into a scope that already has current history."));
        const raw = await storage.readLegacy(scope, guard); active(guard);
        if (raw === null) return { records: [], result: { imported: 0, found: false } };
        const before = await parseLegacyCreativeJobs(raw, scope, guard);
        const records: StoredCreativeJobRecord[] = []; const cas = await assets(); active(guard);
        for (const old of before.records) {
          const record = await externalizeCreativeJob(old.job, cas, guard); const artifacts = [];
          for (const { sha256: _sha256, ...artifact } of old.artifacts) artifacts.push(await externalizeCreativeArtifact(artifact, cas, guard));
          records.push({ ...record, artifacts }); active(guard);
        }
        return { records, legacyImported: true, result: { imported: records.length, found: true }, beforeCommit: async () => {
          const latest = await storage.readLegacy(scope, guard); active(guard);
          if (latest === null || (await parseLegacyCreativeJobs(latest, scope, guard)).signature !== before.signature) throw creativeJobConflict();
        } };
      });
    },
    // SQLite와 OPFS 런타임은 앱이 공유하므로 작업 보관함을 닫아도 전역 연결을 종료하지 않는다.
    async close(): Promise<void> { return; },
  };
}
export type CreativeJobStore = ReturnType<typeof createCreativeJobStore>;
