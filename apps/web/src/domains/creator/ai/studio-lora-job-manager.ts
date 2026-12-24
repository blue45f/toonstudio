import { assertGenerativeAiOn, generativeAiOffSignal } from "@/shared/ai/generative-ai-switch";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";

import { loraText } from "./studio-lora-copy";
import {
  cancelStudioFalJob, FAL_LORA_TRAINING_MODEL_ID, submitStudioLoraTraining,
  uploadStudioLoraFile, type StudioLoraClientDeps,
} from "./studio-lora-fal";
import { currentStudioLoraAccountScope } from "./studio-lora-job-scope";
import {
  readStudioLoraJobSnapshot, saveStudioLoraJobs, upsertStudioLoraJob,
  type StudioLoraJobStorage,
} from "./studio-lora-job-storage";
import { isStudioLoraRequestId } from "./studio-lora-protocol";
import { isLegacyLocalStudioLoraJob } from "./studio-lora-legacy-presets";
import {
  createStudioLoraArchive, createStudioLoraJobRecord, refreshStudioLoraJob,
  studioLoraArchiveEntryFromDataUrl, validateStudioStyleTrainingDataset,
  type StudioArtistStyleTrait, type StudioLoraJobKind, type StudioLoraTrainingJob,
} from "./studio-lora-training";

export interface StudioLoraTrainingInput {
  readonly characterLabel: string;
  readonly triggerWord: string;
  readonly kind: StudioLoraJobKind;
  readonly images: readonly string[];
  readonly artistOwnershipConfirmed: boolean;
  readonly styleTraits: StudioArtistStyleTrait | null;
}

export interface StudioLoraManagerSnapshot {
  readonly jobs: readonly StudioLoraTrainingJob[];
  readonly busy: boolean;
  readonly error: string | null;
}

function storageFailure(): string {
  return loraText("학습 기록을 기기에 저장할 수 없어 새 요청을 보내지 않았어요. 저장 공간과 브라우저 설정을 확인해 주세요.", "No new training request was sent because its record could not be saved. Check browser storage and available space.");
}

function unknownSubmission(): string {
  return loraText("접수 결과를 확인하지 못했어요. 중복 과금을 막기 위해 다시 접수하지 않았어요. fal 작업 내역의 요청 ID로 불러와 주세요.", "The submission outcome is unknown. It was not resubmitted. Recover it with the request ID from your fal history.");
}

export function isStudioLoraPollingJob(job: StudioLoraTrainingJob): boolean {
  return !isLegacyLocalStudioLoraJob(job) && Boolean(job.providerRequestId) && (job.status === "queued" || job.status === "training")
    && (!job.lifecycle || job.lifecycle === "cancel-requested");
}

async function browserSubmissionLock<T>(name: string, run: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) {
    throw new Error(loraText("중복 학습 접수를 방지할 수 있는 최신 브라우저에서 다시 열어 주세요. 기존 작업 조회는 계속 사용할 수 있어요.", "Use a browser with Web Locks to prevent duplicate training submissions. Existing jobs can still be checked."));
  }
  return navigator.locks.request(name, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error(loraText("다른 창에서 학습을 접수하고 있어요. 접수가 끝나면 작업 목록을 확인해 주세요.", "Another tab is submitting training. Check the job list when it finishes."));
    return run();
  });
}

/** 학습 원장은 공급자/계정별로 저장하고, 접수 응답을 잃으면 재제출 대신 미확정 상태를 남긴다. */
export function createStudioLoraJobManager(options: {
  readonly scope: string;
  readonly apiKey: string;
  readonly storage: StudioLoraJobStorage | null;
  readonly deps?: StudioLoraClientDeps;
  readonly isCurrent?: () => boolean;
  readonly withSubmissionLock?: <T>(name: string, run: () => Promise<T>) => Promise<T>;
}) {
  const { scope, apiKey, storage } = options;
  const deps = options.deps ?? {};
  const listeners = new Set<() => void>();
  const polling = new Map<string, AbortController>();
  let active: { readonly controller: AbortController; jobId?: string } | null = null;
  let disposed = false;
  let snapshot: StudioLoraManagerSnapshot = { jobs: [], busy: false, error: null };
  const current = () => !disposed && (options.isCurrent?.() ?? currentStudioLoraAccountScope() === scope);
  const emit = (patch: Partial<StudioLoraManagerSnapshot>) => {
    snapshot = { ...snapshot, ...patch }; for (const listener of listeners) listener();
  };
  const reload = () => {
    const read = readStudioLoraJobSnapshot(storage, scope);
    emit({ jobs: read.jobs, ...(read.error ? { error: storageFailure() } : {}) });
  };
  const read = () => {
    const stored = readStudioLoraJobSnapshot(storage, scope);
    if (stored.error) throw new Error(storageFailure());
    return stored.jobs;
  };
  const write = (jobs: readonly StudioLoraTrainingJob[]) => {
    if (!saveStudioLoraJobs(storage, jobs, scope)) throw new Error(storageFailure());
    reload();
  };
  const update = (id: string, change: (job: StudioLoraTrainingJob) => StudioLoraTrainingJob) => {
    const jobs = read(); const existing = jobs.find((job) => job.id === id);
    if (!existing) { reload(); return null; }
    const next = change(existing);
    if (next === existing) { reload(); return existing; }
    write(upsertStudioLoraJob(jobs, next)); return next;
  };
  const fail = (error: unknown) => emit({ error: error instanceof Error ? error.message : storageFailure() });
  const now = () => new Date((deps.now ?? Date.now)()).toISOString();
  reload();

  const refresh = async (id: string, verify = false) => {
    if (!current() || polling.has(id)) return;
    let job: StudioLoraTrainingJob | undefined;
    try { job = read().find((item) => item.id === id); }
    catch (error) { fail(error); return; }
    if (!job || isLegacyLocalStudioLoraJob(job) || (!verify && !isStudioLoraPollingJob(job))) return;
    // 조회 중 같은 밀리초에 원장이 갱신되어도 완료·삭제·다른 요청의 상태를 되돌리지 않는다.
    const revision = JSON.stringify(job);
    const controller = new AbortController(); polling.set(id, controller);
    try {
      const result = await refreshStudioLoraJob({ ...deps, signal: controller.signal }, apiKey, job);
      if (!current() || controller.signal.aborted) return;
      if (!result.ok) { emit({ error: result.error }); return; }
      update(id, (latest) => {
        const terminal = latest.lifecycle === "cancelled"
          || (latest.status === "completed" || latest.status === "failed") && latest.lifecycle !== "unverified";
        if (terminal || JSON.stringify(latest) !== revision) return latest;
        const next = result.data.job;
        return latest.lifecycle === "cancel-requested" && next.status !== "completed" && next.status !== "failed"
          ? { ...next, lifecycle: "cancel-requested" } : next;
      });
    } catch (error) { if (current()) fail(error); }
    finally { if (polling.get(id) === controller) polling.delete(id); }
  };

  const start = async (input: StudioLoraTrainingInput): Promise<boolean> => {
    if (!current() || active) return false;
    emit({ error: null, busy: true });
    const operation: { controller: AbortController; jobId?: string } = { controller: new AbortController() };
    active = operation;
    let acceptedRequestId: string | null = null;
    try {
      return await (options.withSubmissionLock ?? browserSubmissionLock)(`toonstudio-lora:${scope}`, async () => {
        if (!current() || operation.controller.signal.aborted) return false;
        assertGenerativeAiOn();
        const validation = validateStudioStyleTrainingDataset(input);
        if (!validation.ready) throw new Error(validation.blockingReason ?? loraText("학습 이미지를 확인해 주세요.", "Check the training images."));
        if (!input.characterLabel.trim() || input.characterLabel.length > 160 || !/^[A-Za-z0-9_-]{2,64}$/u.test(input.triggerWord.trim())) {
          throw new Error(loraText("이름과 2~64자의 영문·숫자 트리거 워드를 입력해 주세요.", "Enter a name and a 2–64 character trigger using letters, numbers, hyphens or underscores."));
        }
        if (input.images.some((image) => image.length > 12 * 1024 * 1024) || input.images.reduce((sum, image) => sum + image.length, 0) > 80 * 1024 * 1024) {
          throw new Error(loraText("학습 이미지 묶음이 너무 커요. 이미지 크기를 줄여 주세요.", "The training dataset is too large. Reduce the image sizes."));
        }
        const fingerprint = sha256HexPortable(new TextEncoder().encode(JSON.stringify([input.characterLabel.trim(), input.triggerWord.trim(), input.kind, input.images, input.artistOwnershipConfirmed, input.styleTraits?.lineWeight, input.styleTraits?.shadingMode, input.styleTraits?.paletteMood, input.styleTraits?.artistAttribution])));
        const previous = read();
        const duplicate = previous.find((job) => job.inputFingerprint === fingerprint && job.status !== "failed");
        if (duplicate) throw new Error(duplicate.providerRequestId
          ? loraText("같은 입력의 학습 작업이 이미 있어요. 기존 작업을 조회하거나 완료 모델을 사용해 주세요.", "A training job already exists for these inputs. Check that job or reuse its completed model.")
          : unknownSubmission());
        const id = `lora-${crypto.randomUUID()}`; operation.jobId = id;
        const job: StudioLoraTrainingJob = {
          ...createStudioLoraJobRecord({ id, characterLabel: input.characterLabel.trim(), triggerWord: input.triggerWord.trim(), kind: input.kind,
            providerRequestId: "", statusUrl: null, responseUrl: null, trainingImageCount: input.images.length,
            artistOwnershipConfirmed: input.artistOwnershipConfirmed, styleTraits: input.styleTraits, nowIso: now() }),
          provider: "fal", accountScope: scope, providerModelId: FAL_LORA_TRAINING_MODEL_ID,
          inputFingerprint: fingerprint, lifecycle: "preparing", cancelUrl: null,
        };
        write(upsertStudioLoraJob(previous, job));
        const entries = input.images.map((source, index) => studioLoraArchiveEntryFromDataUrl(source, index));
        if (entries.some((entry) => !entry)) throw new Error(loraText("학습 이미지 형식을 확인해 주세요.", "Check the training image formats."));
        const archive = createStudioLoraArchive(entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null));
        // 올리기는 아직 접수가 아니므로 끄는 순간 멈춘다. 아래 접수는 보내기 시작했으면 영수증까지 받는다.
        const upload = await uploadStudioLoraFile({ ...deps, signal: AbortSignal.any([operation.controller.signal, generativeAiOffSignal()]) }, apiKey, {
          name: "training-images.zip", contentType: "application/zip", body: new Blob([archive], { type: "application/zip" }),
        });
        if (!upload.ok) throw new Error(upload.error);
        if (!current() || operation.controller.signal.aborted || read().find((item) => item.id === id)?.lifecycle !== "preparing") {
          update(id, (latest) => latest.lifecycle === "preparing" ? { ...latest, status: "failed", lifecycle: "cancelled", updatedAt: now() } : latest);
          return false;
        }
        assertGenerativeAiOn();
        update(id, (latest) => ({ ...latest, lifecycle: "submitting", updatedAt: now() }));
        const submitted = await submitStudioLoraTraining({ ...deps, signal: operation.controller.signal }, apiKey, {
          imagesDataUrl: upload.data.fileUrl, triggerWord: job.triggerWord, isStyle: job.kind === "style", steps: validation.recommendedSteps,
        });
        if (!submitted.ok) {
          const rejected = submitted.code === "turned_off" || submitted.httpStatus !== undefined && submitted.httpStatus >= 400 && submitted.httpStatus < 500 && submitted.httpStatus !== 408;
          update(id, (latest) => ({ ...latest, status: rejected ? "failed" : "queued", lifecycle: rejected ? null : "submission-unknown",
            lastError: rejected ? submitted.error : unknownSubmission(), updatedAt: now() }));
          if (current()) emit({ error: rejected ? submitted.error : unknownSubmission() });
          return false;
        }
        acceptedRequestId = submitted.data.requestId;
        // 화면/키가 바뀌었더라도 이미 받은 작업 ID는 원래 계정 원장에 남긴다.
        update(id, (latest) => ({ ...latest, providerRequestId: submitted.data.requestId, statusUrl: submitted.data.statusUrl,
          responseUrl: submitted.data.responseUrl, cancelUrl: submitted.data.cancelUrl, lifecycle: null, updatedAt: now() }));
        return true;
      });
    } catch (error) {
      if (operation.jobId) {
        try { update(operation.jobId, (job) => job.lifecycle === "preparing"
          ? { ...job, status: "failed", lifecycle: null, lastError: error instanceof Error ? error.message : storageFailure(), updatedAt: now() }
          : job); } catch { emit({ error: storageFailure() }); }
      }
      if (current()) {
        if (acceptedRequestId) emit({ error: `${loraText("학습은 접수됐지만 기기에 작업 ID를 저장하지 못했어요. 이 ID로 기존 작업을 불러와 주세요:", "Training was accepted, but its ID could not be saved. Restore the existing job using this ID:")} ${acceptedRequestId}` });
        else fail(error);
      }
      return false;
    } finally {
      if (active === operation) active = null;
      if (!disposed) emit({ busy: false });
    }
  };

  const cancel = async (id: string) => {
    if (!current()) return;
    try {
      const job = read().find((item) => item.id === id);
      if (!job || isLegacyLocalStudioLoraJob(job)) return;
      if (job.lifecycle === "preparing") {
        if (active?.jobId === id) active.controller.abort();
        update(id, (latest) => latest.lifecycle === "preparing" ? { ...latest, status: "failed", lifecycle: "cancelled", updatedAt: now() } : latest);
        return;
      }
      if (!job.providerRequestId || !isStudioLoraPollingJob(job)) return;
      polling.get(id)?.abort();
      const result = await cancelStudioFalJob(deps, apiKey, { modelId: FAL_LORA_TRAINING_MODEL_ID, requestId: job.providerRequestId, cancelUrl: job.cancelUrl });
      if (!current()) return;
      if (!result.ok) { emit({ error: result.error }); return; }
      if (result.data === "not-found") { emit({ error: loraText("현재 fal 계정에서 이 작업을 찾지 못했어요. 취소 완료로 표시하지 않았어요.", "This job was not found in the current fal account. It was not marked as cancelled.") }); return; }
      update(id, (latest) => latest.status === "completed" ? latest : {
        ...latest, status: result.data === "cancelled" ? "failed" : latest.status,
        lifecycle: result.data === "cancelled" ? "cancelled" : result.data === "requested" ? "cancel-requested" : null,
        updatedAt: now(),
      });
      if (result.data === "completed") { polling.delete(id); await refresh(id); }
    } catch (error) { if (current()) fail(error); }
  };

  const recover = async (id: string, requestId: string) => {
    if (!current() || !isStudioLoraRequestId(requestId) || isLegacyLocalStudioLoraJob({ providerRequestId: requestId })) return;
    try {
      const existing = read().find((job) => job.id === id);
      if (!existing || isLegacyLocalStudioLoraJob(existing)) return;
      const job = update(id, (latest) => !latest.providerRequestId || latest.lifecycle === "unverified" ? { ...latest, providerRequestId: requestId,
        statusUrl: null, responseUrl: null, cancelUrl: null, resultVerifiedAt: null, loraFileUrl: null,
        status: "queued", lifecycle: "unverified", updatedAt: now() } : latest);
      if (job) await refresh(id, true);
    } catch (error) { if (current()) fail(error); }
  };

  const restoreRequest = async (requestId: string, input: Pick<StudioLoraTrainingInput, "characterLabel" | "triggerWord" | "kind" | "styleTraits">) => {
    if (!current() || !isStudioLoraRequestId(requestId) || isLegacyLocalStudioLoraJob({ providerRequestId: requestId }) || !input.characterLabel.trim() || !input.triggerWord.trim()) {
      emit({ error: loraText("이름, 트리거 워드와 fal 요청 ID를 입력해 주세요.", "Enter the name, trigger word and fal request ID.") }); return;
    }
    try {
      const jobs = read(); const existing = jobs.find((job) => job.providerRequestId === requestId);
      if (existing) { await refresh(existing.id, true); return; }
      const job: StudioLoraTrainingJob = {
        ...createStudioLoraJobRecord({ ...input, id: `lora-${crypto.randomUUID()}`, providerRequestId: requestId,
          statusUrl: null, responseUrl: null, trainingImageCount: 0, nowIso: now() }),
        provider: "fal", providerModelId: FAL_LORA_TRAINING_MODEL_ID, accountScope: scope, lifecycle: "unverified",
      };
      write(upsertStudioLoraJob(jobs, job)); await refresh(job.id, true);
    } catch (error) { if (current()) fail(error); }
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    reload, start, refresh, cancel, recover, restoreRequest,
    remove(id: string) {
      if (!current()) return;
      try { const jobs = read(); const job = jobs.find((item) => item.id === id);
        if (job && (job.status === "completed" || job.status === "failed") && job.lifecycle !== "unverified") write(jobs.filter((item) => item.id !== id));
      } catch (error) { fail(error); }
    },
    stopWaiting() { active?.controller.abort(); },
    activate() { disposed = false; reload(); },
    dispose() { disposed = true; active?.controller.abort(); for (const controller of polling.values()) controller.abort(); polling.clear(); listeners.clear(); },
  };
}
