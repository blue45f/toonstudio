import { AppApiError } from "@/platform/api-error";
import { assertGenerativeAiOn, generativeAiOffMessage, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { bindStudioMediaOriginal } from "../media-provenance/studio-media-provenance";
import { motionInputFingerprint, motionOperation, motionScope, motionScopeParts, motionResourceIdSchema, validatedMotionPayload, type MotionJob, type MotionOperation } from "./motion-production-contract";
import { downloadMotionArtifact, readMotionTask, submitMotionRequest } from "./motion-production-client";
import { motionProductionRepository, type MotionProductionRepository } from "./motion-production-store";
import { probeGeneratedVideo } from "./generated-video-media";

export const MOTION_AUDIO_VERIFICATION_ERROR = "오디오를 확인하지 못해 영상 생성 요청을 보내지 않았어요. 이 계정의 오디오 ID와 파일을 확인해 주세요.";
export interface MotionProductionSnapshot { readonly ready: boolean; readonly busy: boolean; readonly jobs: readonly MotionJob[]; readonly error: string }
const receipts = new Map<string, MotionJob>();
export async function withMotionSubmissionLock<T>(scope: string, run: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) throw new Error("탭 간 중복 접수를 막을 수 있는 최신 브라우저를 사용해 주세요.");
  return navigator.locks.request("motion-submit:" + scope, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error("다른 탭이 같은 작품을 접수 중이에요. 잠시 후 목록을 다시 읽어 주세요.");
    return run();
  });
}
export function createMotionProductionManager(options: {
  readonly ownerId: string; readonly scope: string; readonly apiKey: string; readonly isCurrent: () => boolean;
  readonly repository?: MotionProductionRepository;
  readonly submit?: typeof submitMotionRequest; readonly read?: typeof readMotionTask; readonly download?: typeof downloadMotionArtifact;
  readonly probe?: typeof probeGeneratedVideo; readonly lock?: typeof withMotionSubmissionLock;
  readonly currentOwner?: () => string | null;
}) {
  const [, projectId] = motionScopeParts(options.scope);
  if (motionScope(options.ownerId, projectId, options.apiKey) !== options.scope) throw new Error("현재 계정과 API 키의 제작 기록만 열 수 있어요.");
  const repository = options.repository ?? motionProductionRepository;
  let snapshot: MotionProductionSnapshot = { ready: false, busy: false, jobs: [], error: "" };
  let disposed = false; let query: AbortController | null = null;
  const listeners = new Set<() => void>();
  const current = () => !disposed && options.isCurrent() && (options.currentOwner ?? getAuthUserId)() === options.ownerId;
  const emit = (patch: Partial<MotionProductionSnapshot>) => {
    if (!current()) return;
    snapshot = { ...snapshot, ...patch }; for (const listener of listeners) listener();
  };
  const assertCurrent = () => { if (!current()) throw new DOMException("Aborted", "AbortError"); };
  const now = () => new Date().toISOString();
  const readJobs = async () => { const jobs = await repository.list(options.scope); emit({ ready: true, jobs }); return jobs; };
  const message = (cause: unknown) => isGenerativeAiOffError(cause) ? generativeAiOffMessage() : cause instanceof Error && cause.name === "AbortError"
    ? "기다림을 중단했어요. 공급자의 생성 작업은 취소되지 않습니다."
    : "작업을 확인하지 못했어요. 접수된 요청은 다시 보내지 않습니다. 저장 기록과 공급자 작업 ID를 확인해 주세요.";
  const begin = () => { if (!current() || snapshot.busy) return false; emit({ busy: true, error: "" }); return true; };
  const find = async (id: string) => {
    const job = (await repository.list(options.scope)).find((entry) => entry.id === id);
    if (!job) throw new Error("이 작품의 작업 기록을 찾지 못했어요.");
    return job;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async initialize() {
      if (options.isCurrent() && (options.currentOwner ?? getAuthUserId)() === options.ownerId) disposed = false;
      if (!begin()) return;
      try {
        for (const [key, job] of receipts) if (job.scope === options.scope) { await repository.upsert(options.scope, job); receipts.delete(key); }
        await readJobs();
      } catch { emit({ ready: false, error: "제작 기록을 읽지 못했어요. 원본 기록을 보존한 채 다시 읽어 주세요." }); }
      finally { emit({ busy: false }); }
    },
    async start(input: { operation: MotionOperation; payload: Record<string, unknown>; costConfirmed: boolean; signal?: AbortSignal; beforeSubmit?: (job: MotionJob) => Promise<void> }) {
      if (!begin()) return;
      const submission: { prepared: MotionJob | null; received: MotionJob | null; sent: boolean; checkingWorkflow: boolean } = { prepared: null, received: null, sent: false, checkingWorkflow: false };
      try {
        input.signal?.throwIfAborted();
        assertGenerativeAiOn();
        if (!input.costConfirmed) throw new Error("생성 비용 확인이 필요해요.");
        const definition = motionOperation(input.operation);
        if (definition.result === "data") throw new Error("입력 확인 작업은 생성 접수와 구분해 주세요.");
        const kind = definition.result;
        const payload = validatedMotionPayload(input.operation, input.payload);
        await (options.lock ?? withMotionSubmissionLock)(options.scope, async () => {
          assertCurrent(); const existing = await repository.list(options.scope); assertCurrent();
          if (existing.some((job) => job.state === "submission-unknown")) throw new Error("접수 결과를 확인하지 못한 이전 작업을 먼저 복구해 주세요.");
          const fingerprint = motionInputFingerprint(input.operation, payload);
          if (existing.some((job) => job.fingerprint === fingerprint && ["queued", "running", "ready"].includes(job.state))) throw new Error("동일한 입력의 작업이 이미 진행 중이에요.");
          input.signal?.throwIfAborted();
          const createdAt = now();
          const job: MotionJob = { id: crypto.randomUUID(), scope: options.scope, operation: input.operation,
            kind, payload, fingerprint, state: "submission-unknown", createdAt, updatedAt: createdAt };
          // 이 기록을 다시 읽어 확인하기 전에는 비용이 발생하는 요청을 보내지 않는다.
          // 쓰기 뒤 재읽기만 실패해도 미전송 기록을 거절 상태로 확정할 수 있어야 한다.
          submission.prepared = job;
          await repository.upsert(options.scope, job);
          const saved = (await repository.list(options.scope)).find((entry) => entry.id === job.id);
          if (saved?.state !== "submission-unknown" || saved.fingerprint !== fingerprint) throw new Error("접수 전 기록 저장을 확인하지 못했어요.");
          await readJobs();
          // 흐름 참조·현재 입력·보관 원본의 확인도 유료 요청보다 먼저 끝낸다.
          submission.checkingWorkflow = Boolean(input.beforeSubmit);
          await input.beforeSubmit?.(job);
          submission.checkingWorkflow = false;
          assertCurrent();
          // 전송 직전까지만 중지한다. 이미 접수된 요청의 응답과 ID는 계속 저장한다.
          input.signal?.throwIfAborted();
          assertGenerativeAiOn();
          submission.sent = true;
          const response = await (options.submit ?? submitMotionRequest)(job.operation, payload, options.apiKey, AbortSignal.timeout(60_000), true);
          if (response.kind === "data" || response.kind !== job.kind) throw new Error("생성 작업 접수 형식이 달라요.");
          const received: MotionJob = { ...job, providerId: response.id, state: "queued", updatedAt: now() };
          submission.received = received;
          receipts.set(options.scope + ":" + job.id, received);
          // 화면이 닫혀도 이미 받은 접수 ID는 원래 작품 범위에 보존한다.
          await repository.upsert(options.scope, received);
          receipts.delete(options.scope + ":" + job.id);
          await readJobs();
        });
      } catch (cause) {
        const definitivelyRejected = !submission.sent || isGenerativeAiOffError(cause) || (cause instanceof AppApiError && cause.code !== "MOTION_SUBMISSION_UNKNOWN" && cause.status !== null && [400, 401, 403, 404, 413, 422, 429].includes(cause.status));
        let persistenceFailed = false;
        if (submission.prepared && !submission.received && definitivelyRejected) {
          try { await repository.upsert(options.scope, { ...submission.prepared, state: "rejected", updatedAt: now() }); }
          catch { persistenceFailed = true; }
        }
        try { await readJobs(); } catch { persistenceFailed = true; }
        const pending = submission.received;
        emit({ ...(persistenceFailed ? { ready: false } : {}), error: pending?.providerId
          ? "접수 ID " + pending.providerId + "를 받았지만 저장을 끝내지 못했어요. 현재 탭을 닫지 말고 작업 기록을 다시 읽어 주세요."
          : submission.checkingWorkflow && !isGenerativeAiOffError(cause)
            ? "흐름 연결을 확인하지 못해 생성 요청을 보내지 않았어요. 흐름을 저장하고 원본을 확인한 뒤 다시 준비해 주세요."
            : input.operation === "vibe-mv" && cause instanceof AppApiError && cause.status === 400 && cause.code === "MOTION_AUDIO_VERIFICATION_FAILED"
              ? MOTION_AUDIO_VERIFICATION_ERROR : message(cause) });
      } finally { emit({ busy: false }); }
    },
    async refresh(id: string) {
      if (!begin()) return;
      query = new AbortController();
      try {
        const job = await find(id); assertCurrent();
        if (!job.providerId || ["completed", "failed", "blocked", "rejected"].includes(job.state)) return;
        const status = await (options.read ?? readMotionTask)(job.providerId, job.kind, options.apiKey, query.signal);
        assertCurrent();
        const state = status.state === "succeeded" ? "ready" : status.state;
        await repository.upsert(options.scope, { ...job, state, updatedAt: now() }); await readJobs();
      } catch (cause) { emit({ error: message(cause) }); }
      finally { query = null; emit({ busy: false }); }
    },
    async recover(id: string, providerId: string) {
      if (!begin()) return;
      query = new AbortController();
      try {
        const controller = query;
        motionResourceIdSchema.parse(providerId);
        await (options.lock ?? withMotionSubmissionLock)(options.scope, async () => {
          const job = await find(id); assertCurrent();
          if (job.providerId || job.state !== "submission-unknown") throw new Error("접수 확인이 필요한 기록만 복구할 수 있어요.");
          const status = await (options.read ?? readMotionTask)(providerId, job.kind, options.apiKey, controller.signal); assertCurrent();
          if (status.id !== providerId || status.kind !== job.kind) throw new Error("다른 제작 작업의 응답을 받았어요.");
          await repository.upsert(options.scope, { ...job, providerId: status.id, recovered: true, state: status.state === "succeeded" ? "ready" : status.state, updatedAt: now() }); await readJobs();
        });
      } catch (cause) { emit({ error: message(cause) }); }
      finally { query = null; emit({ busy: false }); }
    },
    async collect(id: string) {
      if (!begin()) return;
      query = new AbortController();
      try {
        const job = await find(id); assertCurrent();
        if (!job.providerId || job.state !== "ready") return;
        const blob = await (options.download ?? downloadMotionArtifact)(job.providerId, job.kind, options.apiKey, query.signal); assertCurrent();
        if (job.kind === "video") await (options.probe ?? probeGeneratedVideo)(blob, query.signal);
        assertCurrent(); const artifact = await repository.saveArtifact(job, blob);
        await repository.upsert(options.scope, { ...job, state: "completed", artifact, updatedAt: now() });
        await readJobs();
      } catch (cause) { emit({ error: message(cause) }); }
      finally { query = null; emit({ busy: false }); }
    },
    async original(id: string): Promise<IncomingGeneratedVideo | null> {
      if (!current()) return null;
      const job = await find(id);
      if (job.state !== "completed" || !job.artifact || !job.providerId) return null;
      const blob = await repository.loadArtifact(job); assertCurrent();
      const provenance = await bindStudioMediaOriginal(blob, {
        schemaVersion: 1, origin: "ai-generated", provider: "PixVerse",
        ...(typeof job.payload.model === "string" ? { model: job.payload.model } : {}),
        providerRequestId: job.providerId, generatedAtIso: job.updatedAt,
        ...(!job.recovered ? { inputFingerprint: job.fingerprint } : {}),
        sourceSha256: job.artifact.hash.slice(7),
      });
      assertCurrent(); return { id: job.id, blob, name: job.artifact.name, provenance };
    },
    stopWaiting() { query?.abort(); },
    dispose() { disposed = true; query?.abort(); listeners.clear(); },
  };
}
export type MotionProductionManager = ReturnType<typeof createMotionProductionManager>;

