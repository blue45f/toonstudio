import { studioMediaProvenanceSchema, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { assertGenerativeAiOn, GenerativeAiOffError, isGenerativeAiOffError, isGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { probeGeneratedVideo } from "./generated-video-media";
import { cancelGeneratedVideoProvider, downloadGeneratedVideoProvider, generatedVideoRequestFingerprint, GeneratedVideoProviderHttpError,
  GENERATED_VIDEO_ACTIVE_LIMIT, GENERATED_VIDEO_BATCH_LIMIT, generatedVideoEngine, generatedVideoResolution, pollGeneratedVideoProvider, submitGeneratedVideoProvider,
  type GeneratedVideoEngineId, type GeneratedVideoProviderInput, type GeneratedVideoProviderJob } from "./generated-video-provider";
import { generatedVideoProviderRepository, type GeneratedVideoProviderRepository } from "./generated-video-provider-store";
import type { GeneratedVideoBatchItem } from "./generated-video-batch";
import { pendingGeneratedVideoReceipts, releaseGeneratedVideoReceipt, reserveGeneratedVideoReceipt, retainGeneratedVideoReceipt } from "./generated-video-submission-receipts";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.videoJobs", ko, en);
const unknownMessage = () => t("접수 결과를 확인하지 못했어요. 중복 과금을 막기 위해 자동 재접수하지 않습니다. fal 작업 내역의 요청 ID로 복구해 주세요.", "The submission result is unknown. It will not be resubmitted automatically. Recover it using the request ID from your fal history.");
const busyStates = new Set<GeneratedVideoProviderJob["state"]>(["prepared", "submission-unknown", "queued", "running", "cancel-requested"]);
const acceptedStates = new Set<GeneratedVideoProviderJob["state"]>(["queued", "running", "cancel-requested"]);
export interface GeneratedVideoProviderSnapshot {
  readonly jobs: readonly GeneratedVideoProviderJob[]; readonly busy: boolean; readonly ready: boolean; readonly error: string;
  readonly activeBatchId?: string | null;
}
async function withSubmissionLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) throw new Error(t("중복 접수를 막을 수 있는 최신 브라우저에서 영상 생성을 열어 주세요.", "Open video generation in a browser that supports submission locking."));
  return navigator.locks.request(`video-submit:${name}`, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error(t("다른 탭이 영상을 접수하고 있어요. 잠시 후 작업 목록을 새로고침해 주세요.", "Another tab is submitting a video. Refresh the job list shortly."));
    return task();
  });
}
function rejectedSubmission(cause: unknown): boolean {
  return cause instanceof GeneratedVideoProviderHttpError && cause.status >= 400 && cause.status < 500 && cause.status !== 408;
}

/** 접수 응답 유실 시 재제출하지 않는다. 준비 원본·모든 원장을 검증한 뒤에만 배치 유료 POST를 시작한다. */
export function createGeneratedVideoProviderManager(options: {
  readonly scope: string; readonly apiKey: string; readonly isCurrent: () => boolean;
  readonly repository?: GeneratedVideoProviderRepository; readonly fetch?: typeof fetch;
  readonly withSubmissionLock?: typeof withSubmissionLock; readonly probe?: typeof probeGeneratedVideo;
}) {
  const repository = options.repository ?? generatedVideoProviderRepository;
  let snapshot: GeneratedVideoProviderSnapshot = { jobs: [], busy: false, ready: false, error: "", activeBatchId: null };
  let disposed = false; let operation: AbortController | null = null; let authorizedBatch: string | null = null;
  const listeners = new Set<() => void>();
  const current = () => !disposed && options.isCurrent();
  const emit = (patch: Partial<GeneratedVideoProviderSnapshot>) => { if (!current()) return; snapshot = { ...snapshot, ...patch }; for (const listener of listeners) listener(); };
  const now = () => new Date().toISOString();
  const reload = async () => { const jobs = await repository.list(options.scope); emit({ jobs, ready: true }); return jobs; };
  const error = (cause: unknown) => emit({ error: cause instanceof Error ? cause.message : t("영상 작업을 처리하지 못했어요.", "Could not process the video job.") });
  const authorize = (id: string | null) => { authorizedBatch = id; emit({ activeBatchId: id }); };
  const begin = () => { if (!current() || operation) return null; const controller = new AbortController(); operation = controller; emit({ busy: true, error: "" }); return controller; };
  const done = (controller: AbortController) => { if (operation === controller) { operation = null; emit({ busy: false }); } };
  const active = (controller: AbortController) => { if (!current() || controller.signal.aborted) throw new DOMException("Aborted", "AbortError"); };
  const find = async (id: string) => { const job = (await repository.list(options.scope)).find((item) => item.id === id); if (!job) throw new Error(t("이 프로젝트의 영상 작업을 찾을 수 없어요.", "This project's video job was not found.")); return job; };
  const store = async (job: GeneratedVideoProviderJob) => { await repository.upsert(options.scope, job); const jobs = await reload(); return jobs.find((item) => item.id === job.id) ?? job; };
  const locked = <T>(task: () => Promise<T>) => (options.withSubmissionLock ?? withSubmissionLock)(options.scope, task);
  const baseJob = (input: GeneratedVideoProviderInput, fingerprint: string): GeneratedVideoProviderJob => {
    const createdAt = now();
    return { id: crypto.randomUUID(), scope: options.scope, engine: input.engine, prompt: input.prompt.trim(), fingerprint,
      durationSec: input.durationSec, generateAudio: input.generateAudio, aspect: input.aspect, resolution: generatedVideoResolution(input),
      state: "prepared", createdAt, updatedAt: createdAt };
  };
  const inputFor = async (job: GeneratedVideoProviderJob): Promise<GeneratedVideoProviderInput> => {
    const input = { engine: job.engine, prompt: job.prompt, image: await repository.loadSourceImage(job), durationSec: job.durationSec,
      generateAudio: job.generateAudio, aspect: job.aspect, resolution: job.resolution, costConfirmed: true };
    if (generatedVideoRequestFingerprint(input) !== job.fingerprint) throw new Error(t("보관한 생성 입력 지문이 달라져 접수하지 않았어요.", "The saved input fingerprint changed; nothing was submitted."));
    return input;
  };
  async function cancelAccepted(job: GeneratedVideoProviderJob, signal: AbortSignal) {
    if (!job.providerRequestId || ["completed", "failed", "cancelled"].includes(job.state)) return;
    const selected = await store({ ...job, cancellationRequested: true, state: "cancel-requested", updatedAt: now() });
    if (selected.state !== "cancel-requested" || !selected.providerRequestId) return;
    const cancellation = await cancelGeneratedVideoProvider(selected.engine, selected.providerRequestId, options.apiKey, { fetch: options.fetch, signal });
    if (cancellation === "cancelled") await store({ ...selected, state: "cancelled", updatedAt: now() });
  }
  async function submitPrepared(prepared: GeneratedVideoProviderJob, input: GeneratedVideoProviderInput, controller: AbortController, isInputCurrent?: () => boolean) {
    let job = prepared; let submitted = false; let receivedId: string | null = null; let receiptSaved = false;
    const reservation = reserveGeneratedVideoReceipt(options.scope, prepared.id);
    try {
      active(controller);
      job = await store({ ...job, state: "submission-unknown", updatedAt: now() }); active(controller);
      if (job.state !== "submission-unknown" || job.providerRequestId || job.cancellationRequested) throw new DOMException("Aborted", "AbortError");
      assertGenerativeAiOn();
      if (isInputCurrent && !isInputCurrent()) throw new Error(t("접수 직전에 선택한 원고나 설정이 바뀌었어요. 준비 기록을 확인한 뒤 재개해 주세요.", "The selection or settings changed immediately before submission. Review the prepared records before resuming."));
      submitted = true;
      // 화면·계정 변경과 독립된 최대30초 접수 읽기: 늦은 ID도 원래 범위에 반드시 보관한다.
      const id = await submitGeneratedVideoProvider(input, options.apiKey, { fetch: options.fetch, signal: AbortSignal.timeout(30_000) });
      receivedId = id;
      const receipt = { ...job, providerRequestId: id, state: "queued" as const, updatedAt: now() };
      retainGeneratedVideoReceipt(reservation, receipt);
      job = await store(receipt);
      if (job.providerRequestId !== id) throw new Error(t("접수 영수증 저장을 확인하지 못했어요.", "Could not verify the saved submission receipt."));
      releaseGeneratedVideoReceipt(reservation); receiptSaved = true;
      // 배치 취소 도중 도착한 영수증도 먼저 보존한 뒤, 이미 기록한 취소 의도를 수행한다.
      if (job.cancellationRequested) await cancelAccepted(job, AbortSignal.timeout(30_000));
    } catch (cause) {
      // 꺼 두어서 막힌 요청은 나가지 않았다. 배치의 컷은 준비 상태로 돌아가 다시 켠 뒤 이어서 접수한다.
      if (!receivedId && isGenerativeAiOffError(cause)) submitted = false;
      if (!receivedId && (!submitted || rejectedSubmission(cause))) {
        const latest = await find(job.id);
        await store({ ...latest, state: latest.cancellationRequested && !submitted ? "cancelled"
          : !submitted && latest.batch ? "prepared" : "failed", updatedAt: now() });
      }
      if (receivedId && !receiptSaved) throw new Error(t(`공급자 요청 ID ${receivedId}를 받았지만 기기 저장 또는 취소 확인을 끝내지 못했어요. 작업 기록 다시 읽기로 저장을 재시도하세요. 미저장 영수증은 현재 탭에서만 보관됩니다. ${cause instanceof Error ? cause.message : ""}`,
        `Received provider request ID ${receivedId}, but device saving or cancellation confirmation did not finish. Reload job records to retry saving. Unsaved receipts are kept only in this tab. ${cause instanceof Error ? cause.message : ""}`), { cause });
      if (receiptSaved) throw cause;
      throw submitted && !rejectedSubmission(cause) ? new Error(unknownMessage()) : cause;
    } finally { if (!receivedId) releaseGeneratedVideoReceipt(reservation); }
  }
  async function pumpLocked(batchId: string, controller: AbortController, isInputCurrent?: () => boolean) {
    let firstSubmissionGuard = isInputCurrent;
    while (authorizedBatch === batchId) {
      active(controller); const jobs = await reload(); active(controller);
      if (jobs.some((job) => job.state === "submission-unknown")) { authorize(null); throw new Error(unknownMessage()); }
      const next = jobs.filter((job) => job.batch?.id === batchId && job.state === "prepared" && !job.cancellationRequested)
        .sort((left, right) => (left.batch?.index ?? 0) - (right.batch?.index ?? 0))[0];
      if (!next) { authorize(null); return; }
      if (!isGenerativeAiOn()) throw new Error(t("생성형 AI를 꺼 두어서 남은 컷은 접수하지 않았어요. 다시 켠 뒤 이어서 접수할 수 있어요.", "Generative AI is turned off, so the remaining cuts were not submitted. Turn it on to resume them."), { cause: new GenerativeAiOffError() });
      if (jobs.filter((job) => acceptedStates.has(job.state)).length >= GENERATED_VIDEO_ACTIVE_LIMIT) return;
      const input = await inputFor(next); active(controller);
      await submitPrepared(next, input, controller, firstSubmissionGuard); firstSubmissionGuard = undefined; active(controller);
    }
  }
  const pump = async (controller: AbortController) => {
    const batch = authorizedBatch; if (batch) await locked(() => pumpLocked(batch, controller));
  };
  const stop = () => { authorize(null); operation?.abort(); operation = null; emit({ busy: false }); };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async initialize() {
      emit({ error: "" });
      try {
        for (const receipt of pendingGeneratedVideoReceipts(options.scope)) {
          const saved = await store(receipt.job);
          if (saved.providerRequestId !== receipt.job.providerRequestId) throw new Error(t("접수 영수증 저장을 확인하지 못했어요.", "Could not verify the saved submission receipt."));
          releaseGeneratedVideoReceipt(receipt.reservation);
        }
        await reload();
      } catch (cause) { emit({ ready: false }); error(cause); }
    },
    async start(input: GeneratedVideoProviderInput) {
      const controller = begin(); if (!controller) return;
      const captured = { ...input }; let sourceId: string | null = null; let recorded = false;
      try {
        assertGenerativeAiOn();
        const fingerprint = generatedVideoRequestFingerprint(captured); active(controller);
        await locked(async () => {
          active(controller); const jobs = await reload(); active(controller);
          if (jobs.some((entry) => entry.fingerprint === fingerprint && (busyStates.has(entry.state) || entry.state === "completed"))) throw new Error(t("같은 입력의 영상 작업이 이미 있어요. 기존 작업을 조회하거나 원본을 추가해 주세요.", "A job with the same input already exists. Refresh it or add its saved original."));
          if (jobs.some((entry) => busyStates.has(entry.state))) throw new Error(t("진행 중이거나 접수 결과가 미확정인 작업을 먼저 확인해 주세요.", "Resolve the active or uncertain submission first."));
          const prepared = baseJob(captured, fingerprint); sourceId = prepared.id;
          const sourceImage = await repository.saveSourceImage(options.scope, prepared.id, captured.image); active(controller);
          const job = await store({ ...prepared, sourceImage }); recorded = true; active(controller);
          const verifiedInput = await inputFor(job); active(controller);
          await submitPrepared(job, verifiedInput, controller);
        });
      } catch (cause) { if (!controller.signal.aborted) error(cause); }
      finally {
        if (!recorded && sourceId) {
          try { await repository.discardUnrecordedSources(options.scope, [sourceId]); } catch (cause) { if (!controller.signal.aborted) error(cause); }
        }
        done(controller);
      }
    },
    async startBatch(items: readonly GeneratedVideoBatchItem[], isInputCurrent: () => boolean = () => true) {
      const controller = begin(); if (!controller) return;
      const sourceIds: string[] = []; let recorded = false;
      try {
        assertGenerativeAiOn();
        if (!items.length || items.length > GENERATED_VIDEO_BATCH_LIMIT) throw new RangeError(t("일괄 생성할 컷은 최대8개예요.", "A batch supports up to 8 cuts."));
        const captured = items.map((item) => ({ ...item, input: { ...item.input }, fingerprint: generatedVideoRequestFingerprint(item.input) }));
        if (new Set(captured.map((item) => item.sourceCutId)).size !== captured.length || new Set(captured.map((item) => item.fingerprint)).size !== captured.length) throw new Error(t("같은 컷·입력을 중복 접수할 수 없어요.", "Duplicate cuts or inputs cannot be submitted."));
        await locked(async () => {
          active(controller); const jobs = await reload(); active(controller);
          if (!isInputCurrent()) throw new Error(t("선택한 원고나 설정이 바뀌어 접수하지 않았어요.", "The selection or settings changed; nothing was submitted."));
          if (jobs.some((job) => busyStates.has(job.state)) || jobs.length + captured.length > 64) throw new Error(t("진행·미확정 작업을 먼저 확인하거나 작업 기록 한도를 확인해 주세요.", "Resolve active or uncertain jobs, or check the job-record limit."));
          if (jobs.some((job) => captured.some((item) => item.fingerprint === job.fingerprint) && job.state === "completed")) throw new Error(t("선택한 입력의 완료 원본이 있어요. 기존 원본을 편집에 추가해 주세요.", "A completed original already exists for a selected input. Add that saved original to the editor."));
          const batchId = crypto.randomUUID(); const prepared: GeneratedVideoProviderJob[] = [];
          for (const [index, item] of captured.entries()) {
            const job = baseJob(item.input, item.fingerprint); sourceIds.push(job.id);
            const sourceImage = await repository.saveSourceImage(options.scope, job.id, item.input.image); active(controller);
            prepared.push({ ...job, sourceImage, batch: { id: batchId, index, total: captured.length, sourceCutId: item.sourceCutId, sourceLabel: item.sourceLabel } });
          }
          active(controller);
          if (!isInputCurrent()) throw new Error(t("원본 보관 중 선택한 원고나 설정이 바뀌었어요. 유료 요청은 보내지 않았습니다.", "The selection or settings changed while saving originals. No paid request was sent."));
          await repository.prepareBatch(options.scope, prepared); recorded = true; await reload(); active(controller);
          if (!isInputCurrent()) throw new Error(t("접수 전에 선택이 바뀌어 준비 기록만 보관했어요. 내용을 확인한 뒤 재개해 주세요.", "The selection changed before submission. Prepared records were saved; review them before resuming."));
          authorize(batchId); await pumpLocked(batchId, controller, isInputCurrent);
        });
      } catch (cause) { authorize(null); if (!controller.signal.aborted) error(cause); }
      finally {
        if (!recorded && sourceIds.length) {
          try { await repository.discardUnrecordedSources(options.scope, sourceIds); } catch (cause) { if (!controller.signal.aborted) error(cause); }
        }
        done(controller);
      }
    },
    async resumeBatch(batchId: string, costConfirmed: boolean) {
      const controller = begin(); if (!controller) return;
      try {
        assertGenerativeAiOn();
        if (!costConfirmed) throw new Error(t("남은 컷의 생성 비용을 확인해 주세요.", "Confirm billing for the remaining cuts."));
        await locked(async () => {
          const jobs = await reload(); active(controller);
          if (jobs.some((job) => job.state === "submission-unknown")) throw new Error(unknownMessage());
          const remaining = jobs.filter((job) => job.batch?.id === batchId && job.state === "prepared" && !job.cancellationRequested);
          if (!remaining.length) throw new Error(t("재개할 미접수 컷이 없어요.", "There are no unsubmitted cuts to resume."));
          // 하나라도 원본이 손상되면 정상인 나머지 컷도 새 유료 접수를 시작하지 않는다.
          for (const job of remaining) { await inputFor(job); active(controller); }
          authorize(batchId); await pumpLocked(batchId, controller);
        });
      } catch (cause) { authorize(null); if (!controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async refresh(id: string) {
      const controller = begin(); if (!controller) return;
      try {
        const job = await find(id); active(controller);
        if (!job.providerRequestId) throw new Error(unknownMessage());
        if (job.state === "completed") { await repository.loadArtifact(job); await reload(); return; }
        if (job.state === "failed" || job.state === "cancelled") { await reload(); return; }
        const state = await pollGeneratedVideoProvider(job.engine, job.providerRequestId, options.apiKey, { fetch: options.fetch, signal: controller.signal }); active(controller);
        if (state !== "completed") {
          await store({ ...job, state: state === "cancelled" || state === "failed" ? state : job.state === "cancel-requested" ? "cancel-requested" : state, updatedAt: now() });
          if (state === "failed" || state === "cancelled") {
            authorize(null);
            if (state === "failed") error(new Error(t("공급자가 영상 생성 실패를 확인했어요. 남은 미접수 컷도 멈췄으며, 확인 후 명시적으로 재개할 수 있어요.", "The provider confirmed generation failed. Remaining submissions are paused until you explicitly resume them.")));
          }
          return;
        }
        const blob = await downloadGeneratedVideoProvider(job.engine, job.providerRequestId, options.apiKey, { fetch: options.fetch, signal: controller.signal }); active(controller);
        await (options.probe ?? probeGeneratedVideo)(blob, controller.signal); active(controller);
        const artifact = await repository.saveArtifact(options.scope, job.id, blob); active(controller);
        await store({ ...job, state: "completed", artifact, updatedAt: now() }); active(controller); await pump(controller);
      } catch (cause) { authorize(null); if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async cancel(id: string) {
      const controller = begin(); if (!controller) return; authorize(null);
      try {
        const job = await find(id); active(controller);
        if (!job.providerRequestId) throw new Error(unknownMessage());
        await cancelAccepted(job, controller.signal); await reload();
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async cancelBatch(batchId: string) {
      stop(); const controller = begin(); if (!controller) return;
      try {
        await repository.requestBatchCancellation(options.scope, batchId); const jobs = await reload(); active(controller);
        const failures: string[] = [];
        for (const job of jobs.filter((entry) => entry.batch?.id === batchId && entry.state === "cancel-requested")) {
          active(controller);
          try { await cancelAccepted(job, controller.signal); } catch (cause) { failures.push(cause instanceof Error ? cause.message : t("취소 확인 실패", "Cancellation could not be confirmed")); }
        }
        const remaining = await reload();
        if (remaining.some((job) => job.batch?.id === batchId && job.state === "submission-unknown")) failures.push(unknownMessage());
        if (failures.length) error(new Error(failures.join("\n")));
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async closePrepared(id: string) {
      const controller = begin(); if (!controller) return; authorize(null);
      try {
        await locked(async () => {
          const job = await find(id); active(controller);
          if (job.state !== "prepared" || job.providerRequestId) throw new Error(unknownMessage());
          await store({ ...job, state: "failed", updatedAt: now() });
        });
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async recover(id: string, engine: GeneratedVideoEngineId, providerRequestId: string) {
      const controller = begin(); if (!controller) return;
      try {
        const job = await find(id); active(controller);
        const knownReceipt = pendingGeneratedVideoReceipts(options.scope).find((receipt) => receipt.job.id === id);
        if (knownReceipt && knownReceipt.job.providerRequestId !== providerRequestId) throw new Error(t("현재 탭에 보관된 접수 영수증과 요청 ID가 달라요. 작업 기록 다시 읽기로 저장부터 복구해 주세요.", "This request ID differs from the receipt preserved in this tab. Reload job records to recover its save first."));
        if (job.engine !== engine || job.providerRequestId || !["prepared", "submission-unknown"].includes(job.state)) throw new Error(t("접수 미확정 작업과 선택한 엔진을 확인해 주세요.", "Check the uncertain job and its selected engine."));
        const state = await pollGeneratedVideoProvider(engine, providerRequestId, options.apiKey, { fetch: options.fetch, signal: controller.signal }); active(controller);
        await store({ ...job, providerRequestId, state: state === "completed" ? "queued" : state, updatedAt: now() });
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async original(id: string): Promise<{ blob: Blob; name: string; provenance: StudioMediaProvenance } | null> {
      const controller = begin(); if (!controller) return null;
      try {
        const job = await find(id); const blob = await repository.loadArtifact(job); active(controller);
        const provenance = studioMediaProvenanceSchema.parse({ schemaVersion: 1, origin: "ai-generated", provider: "fal", model: generatedVideoEngine(job.engine).model,
          providerRequestId: job.providerRequestId, inputFingerprint: job.fingerprint, sourceSha256: job.artifact?.hash.slice(7) });
        return { blob, name: job.artifact?.name ?? "generated-video.mp4", provenance };
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); return null; }
      finally { done(controller); }
    },
    stopWaiting() { stop(); emit({ error: t("현재 대기와 남은 접수를 중단했어요. 접수된 공급자 작업은 계속될 수 있으며 작업 목록에서 취소·조회할 수 있어요.", "Stopped waiting and future submissions. Submitted provider jobs may continue; cancel or check them in the job list.") }); },
    dispose() { disposed = true; authorizedBatch = null; operation?.abort(); operation = null; listeners.clear(); },
  };
}
