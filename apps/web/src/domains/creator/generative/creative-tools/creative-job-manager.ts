import { assertGenerativeAiOn, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { parseCreativeRequest, type CreativeArtifact, type CreativeOperation, type CreativeRequest } from "./creative-provider-schema";
import { cancelCreativeTool, creativeRequestFingerprint, downloadCreativeTool, pollCreativeTool, submitCreativeTool } from "./creative-provider";
import { createCreativeJobStore, type CreativeJob, type CreativeJobSummary, type CreativeJobStore } from "./creative-job-store";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.creativeJobs", ko, en);
const unknownMessage = () => t("접수 결과가 미확정이에요. 중복 과금을 막기 위해 재접수하지 않습니다. 공급자 작업 내역의 요청 ID로 복구해 주세요.",
  "The submission is uncertain and will not be resubmitted. Recover it with the request ID from the provider history.");
const defaultStore = createCreativeJobStore();
const pendingReceipts = new Map<string, { scope: string; id: string; providerRequestId: string }>();
const receiptKey = (scope: string, id: string) => JSON.stringify([scope, id]);
const terminal = (state: CreativeJob["state"]) => ["completed", "failed", "cancelled"].includes(state);
/** 배경 지우기는 그림을 읽어 오려 내기만 하므로 생성형 AI를 꺼도 접수한다. */
const assertAllowed = (operation: CreativeOperation) => { if (operation !== "image-remove-background") assertGenerativeAiOn(); };

export interface CreativeJobSnapshot {
  readonly ready: boolean;
  readonly busy: boolean;
  readonly jobs: readonly CreativeJobSummary[];
  readonly error: string;
  readonly legacyImportAvailable?: boolean;
  readonly cleanupPending?: boolean;
}
interface Session {
  readonly generation: number;
  readonly key: string;
  readonly scope: string;
  readonly lifetime: AbortController;
  readonly auth: ReturnType<typeof captureStudioComicAuthScope>;
}
export interface CreativeJobManagerOptions {
  readonly ownerId: string;
  readonly projectId: string;
  readonly key: () => string;
  readonly store?: CreativeJobStore;
  readonly fetch?: typeof fetch;
  readonly submit?: typeof submitCreativeTool;
  readonly poll?: typeof pollCreativeTool;
  readonly cancelProvider?: typeof cancelCreativeTool;
  readonly download?: typeof downloadCreativeTool;
  readonly now?: () => string;
  readonly newId?: () => string;
}
export function creativeJobScope(ownerId: string, projectId: string, key: string): string {
  if (!ownerId.trim() || ownerId.length > 256 || !projectId.trim() || projectId.length > 256 || !key.trim()) {
    throw new Error(t("계정·프로젝트와 API 키를 확인해 주세요.", "Check the account, project, and API key."));
  }
  return JSON.stringify([ownerId.trim(), projectId.trim(), "fal:" + sha256HexPortable(new TextEncoder().encode(key.trim()))]);
}

/** 원본 보관 → 미확정 원장 → 한 번의 유료 접수 순서를 지킨다. 조회·복구에는 비용 동의를 재사용하지 않는다. */
export function createCreativeJobManager(options: CreativeJobManagerOptions) {
  const repository = options.store ?? defaultStore;
  const submit = options.submit ?? submitCreativeTool;
  const poll = options.poll ?? pollCreativeTool;
  const cancelProvider = options.cancelProvider ?? cancelCreativeTool;
  const download = options.download ?? downloadCreativeTool;
  const now = options.now ?? (() => new Date().toISOString());
  const newId = options.newId ?? (() => crypto.randomUUID());
  let generation = 0;
  let disposed = false;
  let session: Session | undefined;
  let snapshot: CreativeJobSnapshot = { ready: false, busy: false, jobs: [], error: "" };
  const operations = new Set<AbortController>();
  const listeners = new Set<() => void>();
  const current = (context: Session) => !disposed && session === context && generation === context.generation && options.key().trim() === context.key && studioComicAuthScopeIsCurrent(context.auth);
  const emit = (patch: Partial<CreativeJobSnapshot>) => {
    if (disposed) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  const invalidate = (context: Session) => {
    if (disposed || session !== context || options.key().trim() === context.key && studioComicAuthScopeIsCurrent(context.auth)) return;
    context.lifetime.abort();
    for (const operation of operations) operation.abort();
    operations.clear();
    emit({ ready: false, busy: false, jobs: [], legacyImportAvailable: false, cleanupPending: false, error: t("계정 또는 API 키가 바뀌었어요. 새 범위의 작업을 다시 읽어 주세요.", "The account or API key changed. Reload jobs for the new scope.") });
  };
  const active = (context: Session, signal: AbortSignal) => {
    if (!current(context) || signal.aborted) { invalidate(context); throw new DOMException("Aborted", "AbortError"); }
  };
  const guard = (context: Session, signal: AbortSignal) => Object.assign(() => current(context) && !signal.aborted, { signal });
  const message = (cause: unknown, context?: Session) => {
    const raw = cause instanceof Error ? cause.message : t("작업을 처리하지 못했어요.", "Could not process the job.");
    const redacted = context?.key ? raw.split(context.key).join("[redacted]") : raw;
    return redacted.replace(/data:[^\s]+/gu, "[original]").slice(0, 3900);
  };
  const reload = async (context: Session, signal: AbortSignal) => {
    const jobs = await repository.list(context.scope, guard(context, signal));
    const legacyImportAvailable = await repository.isLegacyImportAvailable(context.scope, guard(context, signal));
    active(context, signal);
    emit({ jobs, ready: true, legacyImportAvailable, cleanupPending: repository.cleanupPending(context.scope) });
    return jobs;
  };
  const update = async (context: Session, id: string, patch: Parameters<CreativeJobStore["update"]>[2], signal: AbortSignal) => {
    active(context, signal);
    const job = await repository.update(context.scope, id, patch, guard(context, signal));
    active(context, signal);
    await reload(context, signal);
    return job;
  };
  async function run<T>(action: (context: Session, controller: AbortController) => Promise<T>,
    settings: { parallel?: boolean; throwErrors?: boolean } = {}): Promise<T | undefined> {
    const context = session;
    if (!context || !current(context) || !snapshot.ready) {
      if (context) invalidate(context);
      const cause = new Error(t("작업 기록을 먼저 불러와 주세요.", "Load the job records first."));
      emit({ error: message(cause) });
      if (settings.throwErrors) throw cause;
      return undefined;
    }
    if (operations.size && !settings.parallel) {
      const cause = new Error(t("현재 작업 처리가 끝난 뒤 다시 시도해 주세요.", "Wait for the current operation to finish."));
      if (settings.throwErrors) throw cause;
      return undefined;
    }
    const controller = new AbortController();
    operations.add(controller);
    emit({ busy: true, error: "" });
    try { return await action(context, controller); }
    catch (cause) {
      if (current(context) && !controller.signal.aborted) emit({ error: message(cause, context) });
      if (settings.throwErrors) throw new Error(message(cause, context), { cause });
      return undefined;
    } finally {
      operations.delete(controller);
      invalidate(context);
      if (current(context)) emit({ busy: operations.size > 0 });
    }
  }
  async function cancelAccepted(context: Session, job: CreativeJobSummary, signal: AbortSignal) {
    const selected = await update(context, job.id, { state: "cancel-requested", updatedAt: now() }, signal);
    if (terminal(selected.state) || !selected.providerRequestId) return selected;
    const state = await cancelProvider(selected.operation, selected.providerRequestId, context.key, { signal, fetch: options.fetch });
    active(context, signal);
    return update(context, selected.id, { state, updatedAt: now() }, signal);
  }
  async function complete(context: Session, job: CreativeJobSummary, signal: AbortSignal) {
    if (!job.providerRequestId) throw new Error(unknownMessage());
    const artifacts = await download(job.operation, job.providerRequestId, context.key, { signal, fetch: options.fetch });
    active(context, signal);
    const completed = await repository.complete(context.scope, job.id, artifacts, guard(context, signal));
    active(context, signal);
    if (completed.state === "completed") await repository.getArtifacts(context.scope, job.id, guard(context, signal));
    active(context, signal);
    await reload(context, signal);
  }
  async function recordSubmission(context: Session, job: CreativeJobSummary, input: CreativeRequest, signal: AbortSignal) {
    let receivedId: string | undefined;
    try {
      assertAllowed(input.operation);
      const submittedId = await submit({ ...input, costConfirmed: true }, context.key, { signal, fetch: options.fetch });
      if (!/^[A-Za-z0-9_-]{1,128}$/u.test(submittedId)) throw new Error(t("공급자가 올바른 요청 ID를 반환하지 않았어요.", "The provider returned an invalid request ID."));
      receivedId = submittedId;
      // 범위가 바뀐 뒤 도착한 영수증은 현재 탭의 원래 범위에만 남긴다. 새 계정 원장에는 쓰지 않는다.
      pendingReceipts.set(receiptKey(context.scope, job.id), { scope: context.scope, id: job.id, providerRequestId: receivedId });
      active(context, signal);
      const saved = await update(context, job.id, { state: "queued", providerRequestId: receivedId, updatedAt: now(), error: undefined }, signal);
      if (saved.providerRequestId !== receivedId) throw new Error(t("접수 영수증의 저장을 확인하지 못했어요.", "Could not verify the saved submission receipt."));
      pendingReceipts.delete(receiptKey(context.scope, job.id));
      if (saved.state === "cancel-requested") await cancelAccepted(context, saved, signal);
    } catch (cause) {
      if (!current(context) || signal.aborted) throw cause;
      if (!receivedId && isGenerativeAiOffError(cause)) {
        // 기록한 뒤 보내기 전에 껐다. 나간 요청이 없으니 «미확정»으로 남겨 새 작업을 막지 않는다.
        await update(context, job.id, { state: "failed", updatedAt: now(), error: message(cause, context) }, signal);
        throw cause;
      }
      const detail = receivedId
        ? t("요청 ID ", "Request ID ") + receivedId + t("를 받았지만 저장·취소 확인이 끝나지 않았어요. 작업 기록을 다시 읽거나 이 ID로 복구해 주세요. ", " was received, but saving or cancellation did not finish. Reload jobs or recover with this ID. ")
        : unknownMessage() + " ";
      const text = (detail + message(cause, context)).slice(0, 3900);
      if (!receivedId) {
        try {
          const latest = await repository.getSummary(context.scope, job.id, guard(context, signal));
          active(context, signal);
          await update(context, job.id, { state: latest.state, updatedAt: now(), error: text }, signal);
        } catch (storeError) { throw new Error(text + " " + message(storeError, context), { cause: storeError }); }
      }
      throw new Error(text, { cause });
    }
  }

  async function initialize(): Promise<void> {
    disposed = false;
    session?.lifetime.abort();
    for (const controller of operations) controller.abort();
    operations.clear();
    generation += 1;
    emit({ ready: false, busy: true, jobs: [], legacyImportAvailable: false, cleanupPending: false, error: "" });
    let context: Session | undefined;
    try {
      const key = options.key().trim();
      context = { generation, key, scope: creativeJobScope(options.ownerId, options.projectId, key), lifetime: new AbortController(), auth: captureStudioComicAuthScope() };
      session = context;
      for (const [key, receipt] of pendingReceipts) {
        if (receipt.scope !== context.scope) continue;
        active(context, context.lifetime.signal);
        const saved = await repository.update(context.scope, receipt.id,
          { state: "queued", providerRequestId: receipt.providerRequestId, updatedAt: now(), error: undefined }, guard(context, context.lifetime.signal));
        active(context, context.lifetime.signal);
        if (saved.providerRequestId !== receipt.providerRequestId) throw new Error(t("접수 영수증을 복구하지 못했어요.", "Could not restore the submission receipt."));
        pendingReceipts.delete(key);
      }
      await reload(context, context.lifetime.signal);
    } catch (cause) {
      if (!disposed && (!context || current(context))) emit({ ready: false, error: message(cause, context) });
    } finally {
      if (context) invalidate(context);
      if (!disposed && (!context || current(context))) emit({ busy: operations.size > 0 });
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    initialize,
    async retryInitialize(): Promise<void> {
      if (disposed || snapshot.busy) return;
      const version = generation; const key = options.key().trim(); const auth = captureStudioComicAuthScope();
      const retryCurrent = () => !disposed && version === generation && options.key().trim() === key && studioComicAuthScopeIsCurrent(auth);
      emit({ busy: true });
      try {
        const { retryFailedStudioLocalDatabaseOpen } = await import("../../workspace/local-database-runtime");
        if (!retryCurrent()) return;
        await retryFailedStudioLocalDatabaseOpen();
        if (!retryCurrent()) return;
        await initialize();
      } catch (cause) { if (retryCurrent()) emit({ ready: false, error: message(cause, session) }); }
      finally {
        if (session) invalidate(session);
        if (retryCurrent()) emit({ busy: operations.size > 0 });
      }
    },
    async start(value: CreativeRequest): Promise<string | null> {
      const id = await run(async (context, controller) => {
        assertAllowed(value.operation);
        if (snapshot.legacyImportAvailable) throw new Error(t("새 작업 전에 이전 작업 확인을 눌러 주세요.", "Check previous jobs before starting a new job."));
        const captured = parseCreativeRequest(value);
        if (!captured.costConfirmed) throw new Error(t("이번 생성의 비용을 확인해 주세요.", "Confirm billing for this generation."));
        const input = parseCreativeRequest({ ...captured, costConfirmed: false });
        const fingerprint = creativeRequestFingerprint(input);
        active(context, controller.signal);
        const createdAt = now();
        const job: CreativeJob = { id: newId(), operation: input.operation, prompt: input.prompt, request: input,
          state: "prepared", createdAt, updatedAt: createdAt, artifactCount: 0 };
        await repository.prepare(context.scope, job, guard(context, controller.signal));
        active(context, controller.signal);
        await reload(context, controller.signal);
        const original = await repository.get(context.scope, job.id, guard(context, controller.signal));
        active(context, controller.signal);
        if (creativeRequestFingerprint(original.request) !== fingerprint) throw new Error(t("보관한 원본 입력이 달라 접수하지 않았어요.", "The saved input changed; nothing was submitted."));
        const prepared = await update(context, job.id, { state: "submission-unknown", updatedAt: now() }, controller.signal);
        active(context, controller.signal);
        if (prepared.state !== "submission-unknown" || prepared.providerRequestId) return null;
        await recordSubmission(context, prepared, original.request, controller.signal);
        return job.id;
      });
      return id ?? null;
    },
    async refresh(id: string): Promise<void> {
      await run(async (context, controller) => {
        let job = await repository.getSummary(context.scope, id, guard(context, controller.signal));
        active(context, controller.signal);
        if (job.state === "completed") { await repository.getArtifacts(context.scope, id, guard(context, controller.signal)); await reload(context, controller.signal); return; }
        if (terminal(job.state)) { await reload(context, controller.signal); return; }
        const receipt = pendingReceipts.get(receiptKey(context.scope, id));
        if (!job.providerRequestId && receipt) {
          job = await update(context, id, { state: "queued", providerRequestId: receipt.providerRequestId, updatedAt: now(), error: undefined }, controller.signal);
          if (job.providerRequestId !== receipt.providerRequestId) throw new Error(t("접수 영수증을 복구하지 못했어요.", "Could not restore the submission receipt."));
          pendingReceipts.delete(receiptKey(context.scope, id));
        }
        if (!job.providerRequestId) throw new Error(unknownMessage());
        // 취소 요청 뒤에도 공급자가 먼저 완료·실패했을 수 있다. 취소 재요청보다 확정 상태를 먼저 조회한다.
        const state = await poll(job.operation, job.providerRequestId, context.key, { signal: controller.signal, fetch: options.fetch });
        active(context, controller.signal);
        if (state === "completed") { await complete(context, job, controller.signal); return; }
        const refreshed = await update(context, id, { state, updatedAt: now(), error: state === "failed"
          ? t("공급자가 생성 실패를 확인했어요. 원본 입력은 보관했습니다.", "The provider reported failure. Original inputs were retained.") : job.error }, controller.signal);
        if ((state === "queued" || state === "running") && refreshed.state === "cancel-requested") {
          await cancelAccepted(context, refreshed, controller.signal);
        }
      });
    },
    async recover(id: string, providerRequestId: string): Promise<void> {
      await run(async (context, controller) => {
        const job = await repository.getSummary(context.scope, id, guard(context, controller.signal));
        active(context, controller.signal);
        if (job.providerRequestId || !["submission-unknown", "cancel-requested"].includes(job.state) ||
            !/^[A-Za-z0-9_-]{1,128}$/u.test(providerRequestId)) throw new Error(t("접수가 미확정인 작업의 올바른 요청 ID만 복구할 수 있어요.", "Only an uncertain submission with a valid request ID can be recovered."));
        const state = await poll(job.operation, providerRequestId, context.key, { signal: controller.signal, fetch: options.fetch });
        active(context, controller.signal);
        const restored = await update(context, id, { state: state === "completed" ? "queued" : state, providerRequestId, updatedAt: now(), error: undefined }, controller.signal);
        pendingReceipts.delete(receiptKey(context.scope, id));
        if (state === "completed") await complete(context, restored, controller.signal);
        else if (restored.state === "cancel-requested") await cancelAccepted(context, restored, controller.signal);
      });
    },
    async cancel(id: string): Promise<void> {
      await run(async (context, controller) => {
        const job = await repository.cancelIntent(context.scope, id, guard(context, controller.signal));
        active(context, controller.signal);
        await reload(context, controller.signal);
        if (terminal(job.state) || !job.providerRequestId) return;
        await cancelAccepted(context, job, controller.signal);
      }, { parallel: true });
    },
    async getArtifacts(id: string): Promise<CreativeArtifact[]> {
      const result = await run(async (context, controller) => {
        const artifacts = await repository.getArtifacts(context.scope, id, guard(context, controller.signal));
        active(context, controller.signal); return artifacts;
      }, { parallel: true, throwErrors: true });
      if (!result) throw new Error(t("보관한 원본을 읽지 못했어요.", "Could not read the saved originals."));
      return result;
    },
    async remove(id: string): Promise<boolean> {
      const removed = await run(async (context, controller) => {
        const result = await repository.remove(context.scope, id, guard(context, controller.signal));
        active(context, controller.signal);
        if (result) pendingReceipts.delete(receiptKey(context.scope, id));
        await reload(context, controller.signal);
        return result;
      });
      return removed ?? false;
    },
    async importLegacy(): Promise<number> {
      const imported = await run(async (context, controller) => {
        const result = await repository.importLegacy(context.scope, guard(context, controller.signal));
        active(context, controller.signal); await reload(context, controller.signal); return result.imported;
      }, { throwErrors: true });
      if (imported === undefined) throw new Error(t("이전 작업을 가져오지 못했어요.", "The previous jobs could not be imported."));
      return imported;
    },
    dispose() {
      disposed = true; generation += 1;
      session?.lifetime.abort();
      for (const controller of operations) controller.abort();
      operations.clear(); listeners.clear();
    },
  };
}
export type CreativeJobManager = ReturnType<typeof createCreativeJobManager>;
