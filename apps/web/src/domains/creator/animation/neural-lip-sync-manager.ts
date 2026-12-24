import { assertGenerativeAiOn, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import { probeGeneratedVideo } from "../generative/generated-video-media";
import { readGeneratedVideoSourceAudio } from "../generative/generated-video-source-audio";
import { withStudioMediaSourceHash, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { NEURAL_LIP_SYNC_MODEL, neuralLipSyncText as t, prepareNeuralLipSyncInput, type NeuralLipSyncInput } from "./neural-lip-sync-input";
import { cancelNeuralLipSync, downloadNeuralLipSync, NeuralLipSyncHttpError, pollNeuralLipSync, submitNeuralLipSync } from "./neural-lip-sync-provider";
import { neuralLipSyncRepository, type NeuralLipSyncJob, type NeuralLipSyncRepository } from "./neural-lip-sync-repository";
import { pendingNeuralLipSyncReceipts, releaseNeuralLipSyncReceipt, reserveNeuralLipSyncReceipt, retainNeuralLipSyncReceipt, type NeuralLipSyncReceiptReservation } from "./neural-lip-sync-receipts";

const unknownMessage = () => t("접수를 확인하지 못했어요. 같은 유료 요청은 자동 재접수하지 않습니다. fal 작업 내역의 요청 ID로 복구해 주세요.", "The submission is uncertain. The paid request will not be resubmitted automatically. Recover it with the request ID from your fal history.");
const terminal = (job: NeuralLipSyncJob) => ["completed", "failed", "cancelled"].includes(job.state);
export interface NeuralLipSyncSnapshot {
  readonly jobs: readonly NeuralLipSyncJob[]; readonly busy: boolean; readonly ready: boolean; readonly error: string;
  readonly unsavedReceipts: readonly { id: string; requestId: string }[];
}
export async function lockNeuralLipSyncSubmission<T>(scope: string, task: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) throw new Error(t("중복 접수를 막는 최신 브라우저에서 AI 립싱크를 열어 주세요.", "Open AI lip sync in a browser that supports submission locking."));
  return navigator.locks.request("neural-lip-sync-submit:" + scope, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error(t("다른 탭에서 립싱크를 접수하고 있어요. 작업 목록을 다시 읽어 주세요.", "Another tab is submitting lip sync. Refresh the job list."));
    return task();
  });
}
export function createNeuralLipSyncManager(options: {
  readonly scope: string; readonly apiKey: string; readonly isCurrent: () => boolean;
  readonly repository?: NeuralLipSyncRepository; readonly fetch?: typeof fetch;
  readonly prepare?: typeof prepareNeuralLipSyncInput; readonly probe?: typeof probeGeneratedVideo;
  readonly readAudio?: typeof readGeneratedVideoSourceAudio; readonly lock?: typeof lockNeuralLipSyncSubmission;
}) {
  const repository = options.repository ?? neuralLipSyncRepository;
  let snapshot: NeuralLipSyncSnapshot = { jobs: [], busy: false, ready: false, error: "", unsavedReceipts: [] };
  let operation: AbortController | null = null; let disposed = false;
  const listeners = new Set<() => void>();
  const current = () => !disposed && options.isCurrent();
  const emit = (patch: Partial<NeuralLipSyncSnapshot>) => {
    if (!current()) return;
    snapshot = { ...snapshot, ...patch, unsavedReceipts: pendingNeuralLipSyncReceipts(options.scope).flatMap(({ job }) => job.providerRequestId ? [{ id: job.id, requestId: job.providerRequestId }] : []) };
    for (const listener of listeners) listener();
  };
  const error = (cause: unknown) => emit({ error: cause instanceof Error ? cause.message : t("립싱크 작업을 처리하지 못했어요.", "Could not process the lip sync job.") });
  const active = (controller: AbortController) => { if (!current() || controller.signal.aborted) throw new DOMException("Aborted", "AbortError"); };
  const now = () => new Date().toISOString();
  const reload = async () => { const jobs = await repository.list(options.scope); emit({ jobs, ready: true }); return jobs; };
  const begin = () => { if (!current() || operation) return null; const controller = new AbortController(); operation = controller; emit({ busy: true, error: "" }); return controller; };
  const done = (controller: AbortController) => { if (operation === controller) { operation = null; emit({ busy: false }); } };
  const find = async (id: string) => { const job = (await repository.list(options.scope)).find((entry) => entry.id === id); if (!job) throw new Error(t("이 프로젝트의 립싱크 작업을 찾지 못했어요.", "This project's lip sync job was not found.")); return job; };
  const store = async (job: NeuralLipSyncJob) => { const saved = await repository.upsert(job); await reload(); return saved; };
  async function reconcileReceipts() {
    for (const entry of pendingNeuralLipSyncReceipts(options.scope)) {
      if (!current()) return;
      const saved = await repository.upsert(entry.job);
      if (saved.providerRequestId !== entry.job.providerRequestId) throw new Error(t("접수 ID 저장을 확인하지 못했어요. 이 탭을 닫지 말고 저장을 재시도해 주세요.", "The request ID could not be verified. Keep this tab open and retry saving."));
      releaseNeuralLipSyncReceipt(entry.reservation);
    }
  }
  async function cancelKnown(job: NeuralLipSyncJob, signal: AbortSignal) {
    if (!job.providerRequestId || terminal(job)) return;
    const marked = await store({ ...job, state: "cancel-requested", cancelIntent: true, updatedAt: now() });
    if (terminal(marked)) return;
    const status = await cancelNeuralLipSync(job.providerRequestId, options.apiKey, { fetch: options.fetch, signal });
    await store({ ...marked, state: status, updatedAt: now() });
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async initialize() {
      const controller = begin(); if (!controller) return;
      try { await reconcileReceipts(); active(controller); await reload(); }
      catch (cause) { if (current()) { emit({ ready: false }); error(cause); } }
      finally { done(controller); }
    },
    async start(input: NeuralLipSyncInput, isInputCurrent: () => boolean = () => true) {
      const controller = begin(); if (!controller) return;
      const activeInput = () => { active(controller); assertGenerativeAiOn(); if (!isInputCurrent()) throw new Error(t("그림·음성이 변경되어 접수하지 않았어요. 현재 입력을 확인해 주세요.", "The artwork or audio changed, so no request was submitted. Check the current inputs.")); };
      let job: NeuralLipSyncJob | undefined; let submitted = false; let received = false;
      let reservation: NeuralLipSyncReceiptReservation | undefined;
      try {
        assertGenerativeAiOn();
        const prepared = await (options.prepare ?? prepareNeuralLipSyncInput)(input, controller.signal); activeInput();
        await (options.lock ?? lockNeuralLipSyncSubmission)(options.scope, async () => {
          activeInput(); await reconcileReceipts(); activeInput();
          job = await repository.prepare(options.scope, prepared); await reload(); activeInput();
          reservation = reserveNeuralLipSyncReceipt(options.scope, job.id);
          job = await store({ ...job, state: "submission-unknown", updatedAt: now() }); activeInput();
          submitted = true;
          // UI 대기 중단과 별개로 유효한 접수 응답을 최대30초 동안 원래 범위에 남긴다.
          const providerRequestId = await submitNeuralLipSync(prepared, options.apiKey, { fetch: options.fetch, signal: AbortSignal.timeout(30_000) });
          job = { ...job, providerRequestId, state: "queued", updatedAt: now() };
          retainNeuralLipSyncReceipt(reservation, job); received = true;
          const saved = await repository.upsert(job);
          if (saved.providerRequestId !== providerRequestId) throw new Error(t("접수 ID를 기기에 저장하지 못했어요.", "The request ID could not be saved on this device."));
          releaseNeuralLipSyncReceipt(reservation); reservation = undefined; job = saved;
          await reload();
          if (saved.cancelIntent && !terminal(saved)) await cancelKnown(saved, AbortSignal.timeout(30_000));
        });
      } catch (cause) {
        const refused = isGenerativeAiOffError(cause) || cause instanceof NeuralLipSyncHttpError && cause.status >= 400 && cause.status < 500 && cause.status !== 408;
        if (job && !received && (!submitted || refused)) {
          try { await repository.upsert({ ...job, state: "failed", updatedAt: now() }); await reload(); }
          catch (saveCause) { error(saveCause); }
        }
        if (current()) error(received && reservation ? new Error(t("공급자 접수 ID를 받았지만 기기 저장을 확인하지 못했어요. 이 탭을 닫지 말고 ‘접수 기록 저장 재시도’를 눌러 주세요.", "A provider request ID was received but its device save was not confirmed. Keep this tab open and retry saving the receipt.")) : submitted && !received && !refused ? new Error(unknownMessage()) : cause);
      } finally {
        if (reservation && !received) releaseNeuralLipSyncReceipt(reservation);
        done(controller);
      }
    },
    async refresh(id: string) {
      const controller = begin(); if (!controller) return;
      try {
        await reconcileReceipts(); active(controller);
        const job = await find(id); active(controller);
        if (terminal(job)) { if (job.state === "completed") await repository.original(options.scope, id); await reload(); return; }
        if (!job.providerRequestId) throw new Error(unknownMessage());
        const state = await pollNeuralLipSync(job.providerRequestId, options.apiKey, { fetch: options.fetch, signal: controller.signal }); active(controller);
        if (state !== "completed") { await store({ ...job, state, updatedAt: now() }); return; }
        const blob = await downloadNeuralLipSync(job.providerRequestId, options.apiKey, { fetch: options.fetch, signal: controller.signal }); active(controller);
        const media = await (options.probe ?? probeGeneratedVideo)(blob, controller.signal); active(controller);
        const audio = await (options.readAudio ?? readGeneratedVideoSourceAudio)(blob, controller.signal); active(controller);
        if (Math.abs(media.durationSec - job.durationSec) > 0.5 || Math.abs(audio.durationSec - job.durationSec) > 0.5 || !audio.channels.length) throw new Error(t("완료 영상의 실제 길이·음성이 제출 음성과 맞지 않아요. 작업 기록은 보존했어요.", "The completed video's duration or audio does not match the submitted audio. The job record was retained."));
        await repository.complete(job, blob); await reload();
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async cancel(id: string) {
      const controller = begin(); if (!controller) return;
      try {
        const job = await find(id); active(controller); if (terminal(job)) return;
        if (job.providerRequestId) await cancelKnown(job, controller.signal);
        else if (job.state === "prepared") {
          await (options.lock ?? lockNeuralLipSyncSubmission)(options.scope, async () => {
            const latest = await find(id); active(controller);
            if (latest.state !== "prepared") throw new Error(unknownMessage());
            await store({ ...latest, state: "cancelled", cancelIntent: true, updatedAt: now() });
          });
        } else {
          await store({ ...job, cancelIntent: true, updatedAt: now() });
          emit({ error: t("취소 의사를 기록했어요. 접수 ID가 도착하면 취소를 요청합니다. 응답이 없으면 fal 작업 내역에서 ID를 복구해 주세요.", "Cancellation intent was saved. Cancellation will be requested when the request ID arrives. If it does not arrive, recover the ID from fal history.") });
        }
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async recover(id: string, providerRequestId: string) {
      const controller = begin(); if (!controller) return;
      try {
        const known = pendingNeuralLipSyncReceipts(options.scope).find((entry) => entry.job.id === id);
        if (known && known.job.providerRequestId !== providerRequestId) throw new Error(t("이미 받은 접수 ID와 다릅니다. 접수 기록 저장 재시도를 눌러 주세요.", "This differs from the received request ID. Retry saving the receipt."));
        const job = await find(id); active(controller);
        if (job.providerRequestId || !["prepared", "submission-unknown"].includes(job.state)) throw new Error(t("접수 미확정 작업을 먼저 선택해 주세요.", "Select a job with an uncertain submission."));
        const state = await pollNeuralLipSync(providerRequestId, options.apiKey, { fetch: options.fetch, signal: controller.signal }); active(controller);
        const saved = await store({ ...job, providerRequestId, state: state === "completed" ? "queued" : state, updatedAt: now() }); active(controller);
        if (saved.cancelIntent && !terminal(saved)) await cancelKnown(saved, controller.signal);
      } catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    async original(id: string): Promise<{ blob: Blob; name: string; provenance: StudioMediaProvenance } | null> {
      const controller = begin(); if (!controller) return null;
      try {
        const result = await repository.original(options.scope, id); active(controller);
        const artifact = result.job.artifact;
        if (!artifact) throw new Error(t("검증된 완료 원본이 없습니다.", "There is no verified completed original."));
        const provenance = withStudioMediaSourceHash({ schemaVersion: 1, origin: "ai-generated", provider: "fal", model: NEURAL_LIP_SYNC_MODEL, providerRequestId: result.job.providerRequestId, inputFingerprint: result.job.fingerprint }, artifact.hash.slice(7));
        return { blob: result.blob, name: "lip-sync-" + id + (result.blob.type === "video/mp4" ? ".mp4" : ".webm"), provenance };
      }
      catch (cause) { if (current() && !controller.signal.aborted) error(cause); return null; }
      finally { done(controller); }
    },
    async remove(id: string) {
      const controller = begin(); if (!controller) return;
      try { await repository.remove(options.scope, id); active(controller); await reload(); }
      catch (cause) { if (current() && !controller.signal.aborted) error(cause); }
      finally { done(controller); }
    },
    stopWaiting() { operation?.abort(); operation = null; emit({ busy: false, error: t("대기를 중단했어요. 이미 접수된 작업은 목록에서 조회하거나 취소를 요청해 주세요.", "Stopped waiting. Check or request cancellation of submitted jobs in the list.") }); },
    dispose() { disposed = true; operation?.abort(); operation = null; listeners.clear(); },
  };
}
