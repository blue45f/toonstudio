import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { creativeOperationSchema, creativeRequestSchema, type CreativeArtifact, type CreativeRequest } from "./creative-provider-schema";
import { creativeRequestFingerprint } from "./creative-provider";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.creativeJobs", ko, en);
const DATABASE = "toonstudio-creative-media-jobs";
const TABLE = "jobs";
const MAX_JOBS = 64;
const MAX_RESULT_BYTES = 128 * 1024 * 1024;
const MAX_SCOPE_BYTES = 512 * 1024 * 1024;
const terminal = (state: CreativeJob["state"]) => ["completed", "failed", "cancelled"].includes(state);

export const creativeJobSchema = z.object({
  id: z.string().uuid(),
  operation: creativeOperationSchema,
  prompt: z.string(),
  state: z.enum(["prepared", "submission-unknown", "queued", "running", "cancel-requested", "cancelled", "completed", "failed"]),
  providerRequestId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  request: creativeRequestSchema,
  artifactCount: z.number().int().min(0).max(32),
  error: z.string().max(4000).optional(),
}).strict().superRefine((job, context) => {
  if (job.request.costConfirmed || job.operation !== job.request.operation || job.prompt !== job.request.prompt) {
    context.addIssue({ code: "custom", message: t("작업 원본과 비용 확인 기록이 올바르지 않아요.", "The job input or billing confirmation record is invalid.") });
  }
  if (["prepared", "submission-unknown"].includes(job.state) && job.providerRequestId) {
    context.addIssue({ code: "custom", message: t("접수 이전 기록에 요청 ID가 들어 있어요.", "A pre-submission record contains a request ID.") });
  }
  if (["queued", "running", "completed"].includes(job.state) && !job.providerRequestId) {
    context.addIssue({ code: "custom", message: t("공급자 요청 ID가 없어요.", "The provider request ID is missing.") });
  }
  if ((job.state === "completed") !== (job.artifactCount > 0)) {
    context.addIssue({ code: "custom", message: t("완료 상태와 보관한 원본 수가 다릅니다.", "The completed state does not match the saved original count.") });
  }
});
export type CreativeJob = Omit<z.infer<typeof creativeJobSchema>, "request"> & { readonly request: CreativeRequest };
export type CreativeJobUpdate = Pick<CreativeJob, "state" | "updatedAt"> &
  Partial<Pick<CreativeJob, "providerRequestId" | "error">>;

const artifactSchema = z.object({
  blob: z.custom<Blob>((value) => typeof Blob !== "undefined" && value instanceof Blob),
  name: z.string().min(1).max(240),
  kind: z.enum(["image", "video", "text"]),
  layerIndex: z.number().int().min(0).max(31).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();
const recordSchema = z.object({
  version: z.literal(1),
  key: z.string(),
  scope: z.string().min(1).max(1024),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
  job: creativeJobSchema,
  artifacts: z.array(artifactSchema).max(32),
}).strict();
type RecordEntry = z.infer<typeof recordSchema>;
type Guard = (() => boolean) & { readonly signal?: AbortSignal };

function assertCurrent(guard: Guard) {
  if (!guard() || guard.signal?.aborted) throw new DOMException("작업 범위가 변경되었습니다.", "AbortError");
}
function recordKey(scope: string, id: string): string {
  z.string().min(1).max(1024).parse(scope);
  z.string().uuid().parse(id);
  return JSON.stringify([scope, id]);
}
function decode(value: unknown, scope: string): RecordEntry {
  const record = recordSchema.parse(value);
  if (record.scope !== scope || record.key !== recordKey(scope, record.job.id) ||
      record.artifacts.length !== record.job.artifactCount) {
    throw new Error(t("보관한 작업의 계정·프로젝트 또는 원본 수가 다릅니다.", "The saved account, project, or original count does not match."));
  }
  return record;
}
function decodeList(value: unknown, scope: string): RecordEntry[] {
  const records = z.array(z.unknown()).max(MAX_JOBS).parse(value).map((item) => decode(item, scope));
  if (new Set(records.map((item) => item.job.id)).size !== records.length) throw new Error(t("중복된 작업 기록이 있습니다.", "Duplicate job records were found."));
  return records;
}
function retainedBytes(records: readonly RecordEntry[]): number {
  return records.reduce((sum, record) => sum +
    record.job.request.references.reduce((bytes, ref) => bytes + Math.ceil(ref.dataUrl.length * 0.75), 0) +
    record.artifacts.reduce((bytes, artifact) => bytes + artifact.blob.size, 0), 0);
}
async function digest(buffer: ArrayBuffer): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const hash = await globalThis.crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return sha256HexPortable(new Uint8Array(buffer));
}
async function verifyArtifact(artifact: CreativeArtifact) {
  const metadata = artifactSchema.omit({ sha256: true }).parse(artifact);
  const { blob, kind } = metadata;
  if (!blob.size || blob.size > MAX_RESULT_BYTES) throw new Error(t("결과 파일의 크기가 보관 한도를 벗어났어요.", "The result file is empty or exceeds the archive limit."));
  if (kind === "text") {
    if (blob.type !== "text/plain" || blob.size > 64 * 1024) throw new Error(t("설명 원본은 64KiB 이하의 일반 텍스트여야 해요.", "Caption originals must be plain text no larger than 64 KiB."));
    const buffer = await blob.arrayBuffer();
    const content = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (!content.trim()) throw new Error(t("설명 원본이 비어 있어요.", "The caption original is blank."));
    return { ...metadata, sha256: await digest(buffer) };
  }
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const starts = (values: readonly number[]) => values.every((value, index) => bytes[index] === value);
  const ascii = (offset: number, value: string) => [...value].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  const valid = kind === "image"
    ? blob.type === "image/png" && starts([137, 80, 78, 71, 13, 10, 26, 10]) ||
      blob.type === "image/jpeg" && starts([255, 216, 255]) ||
      blob.type === "image/webp" && ascii(0, "RIFF") && ascii(8, "WEBP")
    : blob.type === "video/mp4" && bytes.length >= 12 && ascii(4, "ftyp") ||
      blob.type === "video/webm" && starts([26, 69, 223, 163]);
  if (!valid) throw new Error(t("결과 파일의 종류와 실제 바이트가 일치하지 않아요.", "The result file type does not match its actual bytes."));
  return { ...metadata, sha256: await digest(await blob.arrayBuffer()) };
}

/** 원본 입력·완료 파일·상태를 같은 IDB 트랜잭션에 보관한다. 키 원문과 재사용 가능한 비용 동의는 보관하지 않는다. */
export function createCreativeJobStore(options: { readonly indexedDB?: IDBFactory; readonly databaseName?: string } = {}) {
  let connection: Promise<IDBDatabase> | undefined;
  async function database(): Promise<IDBDatabase> {
    if (!connection) {
      const factory = options.indexedDB ?? globalThis.indexedDB;
      if (!factory) throw new Error(t("이 브라우저에서 원본 보관소를 열 수 없어요.", "This browser cannot open the original archive."));
      connection = new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(options.databaseName ?? DATABASE, 1);
        request.onupgradeneeded = () => {
          const table = request.result.createObjectStore(TABLE, { keyPath: "key" });
          table.createIndex("scope", "scope", { unique: false });
        };
        request.onerror = () => reject(request.error ?? new Error(t("원본 보관소를 열지 못했어요.", "Could not open the original archive.")));
        let blocked = false;
        request.onblocked = () => { blocked = true; reject(new Error(t("다른 탭이 원본 보관소 갱신을 막고 있어요.", "Another tab is blocking the archive update."))); };
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) { db.close(); return; }
          db.onversionchange = () => { db.close(); connection = undefined; };
          resolve(db);
        };
      });
      void connection.catch(() => { connection = undefined; });
    }
    return connection;
  }
  async function transact<T>(mode: IDBTransactionMode, guard: Guard,
    run: (table: IDBObjectStore, finish: (value: T) => void, fail: (cause: unknown) => void) => void): Promise<T> {
    const db = await database();
    assertCurrent(guard);
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(TABLE, mode);
      let result: { value: T } | undefined;
      let failure: unknown;
      const fail = (cause: unknown) => {
        failure = cause;
        try { tx.abort(); } catch { reject(cause); }
      };
      const abort = () => fail(new DOMException("작업 범위가 변경되었습니다.", "AbortError"));
      const cleanup = () => guard.signal?.removeEventListener("abort", abort);
      guard.signal?.addEventListener("abort", abort, { once: true });
      tx.onabort = () => { cleanup(); reject(failure ?? tx.error ?? new Error(t("원본 저장이 취소됐어요.", "The archive transaction was aborted."))); };
      tx.onerror = () => { failure ??= tx.error; };
      tx.oncomplete = () => {
        cleanup();
        try { assertCurrent(guard); } catch (cause) { reject(cause); return; }
        if (!result) { reject(new Error(t("원본 저장 결과가 없어요.", "The archive transaction returned no result."))); return; }
        resolve(result.value);
      };
      try { assertCurrent(guard); run(tx.objectStore(TABLE), (value) => { result = { value }; }, fail); } catch (cause) { fail(cause); }
    });
  }
  function readAll<T>(scope: string, mode: IDBTransactionMode, guard: Guard,
    task: (records: RecordEntry[], table: IDBObjectStore, finish: (value: T) => void, fail: (cause: unknown) => void) => void) {
    z.string().min(1).max(1024).parse(scope);
    return transact<T>(mode, guard, (table, finish, fail) => {
      const request = table.index("scope").getAll(scope);
      request.onsuccess = () => {
        try { assertCurrent(guard); task(decodeList(request.result, scope), table, finish, fail); } catch (cause) { fail(cause); }
      };
    });
  }
  function write<T>(table: IDBObjectStore, record: RecordEntry, value: T, guard: Guard,
    finish: (value: T) => void, fail: (cause: unknown) => void) {
    assertCurrent(guard);
    const request = table.put(recordSchema.parse(record));
    request.onsuccess = () => {
      try { assertCurrent(guard); finish(value); } catch (cause) { fail(cause); }
    };
  }
  const list = (scope: string, guard: Guard = () => true): Promise<CreativeJob[]> =>
    readAll(scope, "readonly", guard, (records, _table, finish) =>
      finish(records.map((record) => record.job).sort((a, b) => b.createdAt.localeCompare(a.createdAt))));
  const get = async (scope: string, id: string, guard: Guard = () => true): Promise<CreativeJob> => {
    recordKey(scope, id);
    const job = (await list(scope, guard)).find((entry) => entry.id === id);
    if (!job) throw new Error(t("이 프로젝트의 작업 기록을 찾지 못했어요.", "This project's job record was not found."));
    return job;
  };
  return {
    list,
    get,
    async prepare(scope: string, input: CreativeJob, guard: Guard = () => true): Promise<CreativeJob> {
      const job = creativeJobSchema.parse(input);
      if (job.state !== "prepared" || job.providerRequestId || job.artifactCount) throw new Error(t("새 작업의 준비 상태가 올바르지 않아요.", "The new job is not in a valid prepared state."));
      const fingerprint = creativeRequestFingerprint(job.request);
      return readAll(scope, "readwrite", guard, (records, table, finish, fail) => {
        if (records.some((record) => record.job.id === job.id || record.fingerprint === fingerprint && !terminal(record.job.state))) {
          throw new Error(t("같은 입력의 작업이 이미 있어요. 기존 작업을 조회해 주세요.", "A job with the same input already exists. Check the existing job."));
        }
        if (records.some((record) => !terminal(record.job.state))) throw new Error(t("진행 중이거나 접수 미확정인 작업을 먼저 확인해 주세요.", "Resolve the active or uncertain submission first."));
        if (records.length >= MAX_JOBS) throw new Error(t("이 프로젝트의 작업 보관 한도에 도달했어요.", "This project's job archive limit has been reached."));
        const record = { version: 1 as const, key: recordKey(scope, job.id), scope, fingerprint, job, artifacts: [] };
        if (retainedBytes([...records, record]) + MAX_RESULT_BYTES > MAX_SCOPE_BYTES) throw new Error(t("완료 원본까지 보관할 여유가 없어 접수하지 않았어요.", "The request was not submitted because there is no room for its completed originals."));
        write(table, record, job, guard, finish, fail);
      });
    },
    async update(scope: string, id: string, patch: CreativeJobUpdate, guard: Guard = () => true): Promise<CreativeJob> {
      recordKey(scope, id);
      if (patch.state === "completed") throw new Error(t("완료 처리는 결과 파일 저장을 통해서만 할 수 있어요.", "Completion requires saving the result files."));
      return readAll(scope, "readwrite", guard, (records, table, finish, fail) => {
        const previous = records.find((record) => record.job.id === id);
        if (!previous) throw new Error(t("저장한 작업을 찾지 못했어요.", "The saved job was not found."));
        const old = previous.job;
        if (!terminal(old.state) && patch.state === "cancelled" && old.state !== "prepared" && !old.providerRequestId && !patch.providerRequestId) {
          throw new Error(t("접수 미확정 작업은 공급자 취소 확인 없이 취소 완료로 바꿀 수 없어요.", "An uncertain submission requires provider confirmation before it can be marked cancelled."));
        }
        if (old.providerRequestId && patch.providerRequestId && old.providerRequestId !== patch.providerRequestId) throw new Error(t("기존 공급자 요청 ID를 바꿀 수 없어요.", "The existing provider request ID cannot be changed."));
        if (patch.providerRequestId && records.some((record) => record.job.id !== id && record.job.providerRequestId === patch.providerRequestId)) throw new Error(t("이 요청 ID는 다른 작업에 연결돼 있어요.", "This request ID is already linked to another job."));
        if (terminal(old.state) || old.state === "running" && patch.state === "queued" || old.providerRequestId && ["prepared", "submission-unknown"].includes(patch.state)) {
          finish(old); return;
        }
        if (patch.state === "prepared" && old.state !== "prepared" || patch.state === "submission-unknown" && !["prepared", "submission-unknown"].includes(old.state)) throw new Error(t("유료 접수 이전 상태로 되돌릴 수 없어요.", "A paid submission cannot return to its pre-submission state."));
        const state = old.state === "cancel-requested" && ["queued", "running", "submission-unknown"].includes(patch.state) ? "cancel-requested" as const : patch.state;
        const job = creativeJobSchema.parse({ ...old, ...patch, state, providerRequestId: old.providerRequestId ?? patch.providerRequestId });
        write(table, { ...previous, job }, job, guard, finish, fail);
      });
    },
    async cancelIntent(scope: string, id: string, guard: Guard = () => true): Promise<CreativeJob> {
      recordKey(scope, id);
      return readAll(scope, "readwrite", guard, (records, table, finish, fail) => {
        const previous = records.find((record) => record.job.id === id);
        if (!previous) throw new Error(t("저장한 작업을 찾지 못했어요.", "The saved job was not found."));
        const old = previous.job;
        if (terminal(old.state)) { finish(old); return; }
        // 준비 상태의 확인과 취소 확정을 같은 트랜잭션에서 처리한다. 접수와 경합하면 취소 의도만 남긴다.
        const state = old.state === "prepared" ? "cancelled" : "cancel-requested";
        const error = state === "cancel-requested" && !old.providerRequestId
          ? t("접수 결과가 미확정이라 공급자 취소를 확인할 수 없어요. 요청 ID로 복구하면 취소를 이어갑니다.", "Provider cancellation cannot be confirmed while submission is uncertain. Recover the request ID to continue cancellation.")
          : old.error;
        const job = creativeJobSchema.parse({ ...old, state, error, updatedAt: new Date().toISOString() });
        write(table, { ...previous, job }, job, guard, finish, fail);
      });
    },
    async complete(scope: string, id: string, outputs: readonly CreativeArtifact[], guard: Guard = () => true): Promise<CreativeJob> {
      recordKey(scope, id); assertCurrent(guard);
      if (!outputs.length || outputs.length > 32 || outputs.reduce((size, artifact) => size + artifact.blob.size, 0) > MAX_RESULT_BYTES) {
        throw new Error(t("결과 파일 수 또는 전체 크기가 보관 한도를 벗어났어요.", "The result count or combined size exceeds the archive limit."));
      }
      const artifacts: Awaited<ReturnType<typeof verifyArtifact>>[] = [];
      for (const output of outputs) { artifacts.push(await verifyArtifact(output)); assertCurrent(guard); }
      return readAll(scope, "readwrite", guard, (records, table, finish, fail) => {
        const previous = records.find((record) => record.job.id === id);
        if (!previous?.job.providerRequestId) throw new Error(t("접수가 확인된 작업만 완료 원본을 보관할 수 있어요.", "Only a confirmed submission can receive completed originals."));
        if (terminal(previous.job.state)) { finish(previous.job); return; }
        const expectedKind = previous.job.operation === "visual-prompt" ? "text" :
          previous.job.operation.startsWith("video-") || previous.job.operation === "avatar" ? "video" : "image";
        if (artifacts.some((artifact) => artifact.kind !== expectedKind)) throw new Error(t("작업 종류와 결과 파일이 일치하지 않아요.", "The result files do not match the operation."));
        const job = creativeJobSchema.parse({ ...previous.job, state: "completed", artifactCount: artifacts.length, error: undefined, updatedAt: new Date().toISOString() });
        const next = { ...previous, job, artifacts };
        if (retainedBytes(records.map((record) => record.job.id === id ? next : record)) > MAX_SCOPE_BYTES) throw new Error(t("원본 보관 한도를 넘었어요.", "The original archive limit was exceeded."));
        write(table, next, job, guard, finish, fail);
      });
    },
    async getArtifacts(scope: string, id: string, guard: Guard = () => true): Promise<CreativeArtifact[]> {
      recordKey(scope, id);
      const record = await readAll<RecordEntry>(scope, "readonly", guard, (records, _table, finish) => {
        const found = records.find((entry) => entry.job.id === id);
        if (!found || found.job.state !== "completed" || !found.artifacts.length) throw new Error(t("보관한 완료 원본이 없어요.", "There are no saved completed originals."));
        finish(found);
      });
      const result: CreativeArtifact[] = [];
      for (const saved of record.artifacts) {
        const { sha256, ...artifact } = await verifyArtifact({ blob: saved.blob, name: saved.name, kind: saved.kind, ...(saved.layerIndex === undefined ? {} : { layerIndex: saved.layerIndex }) });
        assertCurrent(guard);
        if (sha256 !== saved.sha256) throw new Error(t("완료 원본이 손상됐어요. 기존 기록은 보존했습니다.", "A completed original is damaged. The existing record was retained."));
        result.push(artifact);
      }
      return result;
    },
    async remove(scope: string, id: string, guard: Guard = () => true): Promise<boolean> {
      recordKey(scope, id);
      return readAll(scope, "readwrite", guard, (records, table, finish, fail) => {
        const previous = records.find((record) => record.job.id === id);
        if (!previous) { finish(false); return; }
        if (!terminal(previous.job.state)) throw new Error(t("접수 미확정 또는 진행 중인 작업은 삭제할 수 없어요.", "An uncertain or active job cannot be deleted."));
        assertCurrent(guard);
        const request = table.delete(previous.key);
        request.onsuccess = () => { try { assertCurrent(guard); finish(true); } catch (cause) { fail(cause); } };
      });
    },
    async close() {
      const active = connection; connection = undefined;
      if (active) (await active).close();
    },
  };
}
export type CreativeJobStore = ReturnType<typeof createCreativeJobStore>;
