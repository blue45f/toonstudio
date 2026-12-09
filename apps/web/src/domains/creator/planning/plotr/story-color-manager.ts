import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { createLayeredStageApiClient, type LayeredStageApiClient } from "../../generative/layered-stage-api";
import type { LayeredStageStatus } from "@toonstudio/contracts/layered-stage-pipeline";
import { prepareStoryColorAi, assertStoryColorAiStatus, storyColorAiArtifact, validateStoryColorAiResponse } from "./story-color-ai";
import { assertStoryColorResultSource, STORY_COLOR_LIMITS, storyColorSourcesBytes, storyColorJobInputSources, storyColorResultReservation, validateStoryColorInput, type StoryColorScope, type StoryColorInput, type StoryColorJob } from "./story-color-model";
import { storyColorStorage, storyColorScopeKey, type StoryColorStorage } from "./story-color-storage";
import { runStoryColorTask } from "./story-color-worker-client";
import { storyColorResultSchema, storyColorSnapshotSchema, storyColorSourceSchema } from "./story-color-worker-protocol";
import { studioMediaProvenanceSchema } from "../../media-provenance/studio-media-provenance";
import { storyColorHash } from "./story-color-source";
import { readStoryColorRecovery, reserveStoryColorRecovery, retainStoryColorRecovery, savedStoryColorRecovery, releaseStoryColorRecovery, discardStoryColorRecovery, forgetVerifiedStoryColorRecovery } from "./story-color-recovery";

export interface StoryColorManagerState { readonly loading: boolean; readonly busy: string | null; readonly jobs: readonly StoryColorJob[]; readonly status: LayeredStageStatus | null; readonly error: string | null }
interface Options {
  readonly storage?: StoryColorStorage; readonly api?: LayeredStageApiClient; readonly worker?: typeof runStoryColorTask;
  readonly prepare?: typeof prepareStoryColorAi; readonly artifact?: typeof storyColorAiArtifact;
  readonly actor?: () => string | null; readonly authRevision?: () => number; readonly expectedAuthRevision?: number; readonly pause?: (signal: AbortSignal) => Promise<void>;
}
function message(cause: unknown): string { return (cause instanceof Error ? cause.message : "채색 작업을 완료하지 못했어요.").slice(0, 2000); }
async function recoveryAlreadyStored(stored: StoryColorJob, recovery: StoryColorJob): Promise<boolean> {
  if (stored.revision < recovery.revision || stored.snapshot.source.sha256 !== recovery.snapshot.source.sha256) return false;
  if (recovery.artifact && (stored.artifact?.sha256 !== recovery.artifact.sha256 || JSON.stringify(stored.artifact.receipt) !== JSON.stringify(recovery.artifact.receipt))) return false;
  if (!recovery.result) return Boolean(stored.artifact);
  const completed = stored.result; if (!completed || JSON.stringify({ ...completed, composite: null, layers: completed.layers.map(layer => ({ ...layer, png: null })) }) !== JSON.stringify({ ...recovery.result, composite: null, layers: recovery.result.layers.map(layer => ({ ...layer, png: null })) })) return false;
  const pairs = [[completed.composite, recovery.result.composite], ...completed.layers.map((layer, index) => [layer.png, recovery.result?.layers[index]?.png])];
  for (const [left, right] of pairs) { if (!left || !right || left.size !== right.size || storyColorHash(new Uint8Array(await left.arrayBuffer())) !== storyColorHash(new Uint8Array(await right.arrayBuffer()))) return false; }
  return true;
}
function wait(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => { const abort = () => { clearTimeout(timer); reject(new DOMException("채색 조회를 중단했어요.", "AbortError")); }; const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 2000); signal.addEventListener("abort", abort, { once: true }); if (signal.aborted) abort(); });
}
export function createStoryColorManager(scope: StoryColorScope, options: Options = {}) {
  storyColorScopeKey(scope);
  const storage = options.storage ?? storyColorStorage, api = options.api ?? createLayeredStageApiClient(), worker = options.worker ?? runStoryColorTask;
  const prepare = options.prepare ?? prepareStoryColorAi, artifact = options.artifact ?? storyColorAiArtifact;
  const actor = options.actor ?? getAuthUserId, revision = options.authRevision ?? getAuthSessionRevision;
  const expectedAuthRevision = options.expectedAuthRevision ?? revision();
  const listeners = new Set<() => void>(); let disposed = false; let operation: AbortController | null = null;
  let state: StoryColorManagerState = { loading: true, busy: null, jobs: [], status: null, error: null };
  const publish = (patch: Partial<StoryColorManagerState>) => { state = { ...state, ...patch }; for (const listener of listeners) listener(); };
  const sameSession = () => !disposed && actor() === scope.ownerId && revision() === expectedAuthRevision;
  const update = (job: StoryColorJob) => { if (sameSession()) publish({ jobs: state.jobs.some(value => value.snapshot.id === job.snapshot.id) ? state.jobs.map(value => value.snapshot.id === job.snapshot.id ? job : value) : [...state.jobs, job] }); };
  const boundary = (controller: AbortController, auth: number) => !disposed && operation === controller && !controller.signal.aborted && actor() === scope.ownerId && revision() === auth && auth === expectedAuthRevision;
  const active = (controller: AbortController, auth: number) => { if (!boundary(controller, auth)) throw new DOMException("계정·작품 또는 작업 세대가 바뀌었어요.", "AbortError"); };
  const retainedBytes = () => storyColorSourcesBytes(state.jobs.flatMap(job => storyColorJobInputSources(job.snapshot))) + state.jobs.reduce((sum, job) => sum + (job.result?.bytes ?? 0) + (job.artifact?.blob.size ?? 0), 0);
  function capacity(inputs: readonly StoryColorInput[]) {
    if (state.jobs.length + inputs.length > STORY_COLOR_LIMITS.maxJobs) throw new Error("기기 채색 작업은 작품당 24개까지 보관해요. 다운로드한 완료 기록을 먼저 정리해 주세요.");
    const sources = [...state.jobs.flatMap(job => storyColorJobInputSources(job.snapshot)), ...inputs.flatMap(input => [input.source, ...input.palettes.flatMap(palette => palette.reference ? [palette.reference] : [])])];
    if (storyColorSourcesBytes(sources) > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new Error("채색 원본과 A–F 참조의 합계가 128MiB를 넘어요.");
    if (inputs.filter(input => input.settings.mode === "ai").length > 1 && inputs.some(input => input.settings.carryFirstAi) && storyColorSourcesBytes(sources) + STORY_COLOR_LIMITS.maxSourceBytes > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new Error("첫 AI 완성 참조의 최대 12MiB까지 보관할 여유가 필요해요. 원본을 줄여 주세요.");
  }
  function beforeRun(job: StoryColorJob) {
    if (job.result) return;
    if ((job.snapshot.settings.mode === "ai" || job.snapshot.source.provenance?.origin === "ai-generated") && (job.snapshot.source.width < 160 || job.snapshot.source.height < 48)) throw new Error("AI 포함 표기를 읽을 수 있도록 160×48px 이상의 원본이 필요해요. 자동 확대나 새 AI 요청은 하지 않았어요.");
    const held = state.jobs.filter(value => value.snapshot.id !== job.snapshot.id).reduce((sum, value) => sum + (value.result?.bytes ?? 0) + (value.artifact?.blob.size ?? 0), 0);
    if (held + storyColorResultReservation(job.snapshot.source, job.snapshot.settings.mode) + (job.snapshot.settings.mode === "ai" ? STORY_COLOR_LIMITS.maxSourceBytes : 0) > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("완료 결과의 128MiB 보관 한도를 예약할 수 없어요. 기존 결과를 내보내고 정리해 주세요.");
    if (retainedBytes() + job.snapshot.source.width * job.snapshot.source.height * (job.snapshot.settings.mode === "local" ? 96 : 40) > STORY_COLOR_LIMITS.maxWorkingBytes) throw new Error("채색 예상 메모리가 512MiB를 넘어요. 작업 수를 줄여 주세요.");
  }
  async function persist(job: StoryColorJob, controller: AbortController, auth: number, token?: symbol) {
    active(controller, auth); const saved = await storage.save(scope, job, job.revision || null, controller.signal, () => boundary(controller, auth));
    if (token) savedStoryColorRecovery(job, token); active(controller, auth); update(saved); return saved;
  }
  async function prepareStoredRequest(initial: StoryColorJob, controller: AbortController, auth: number): Promise<StoryColorJob> {
    if (initial.request || initial.artifact || initial.result || initial.snapshot.settings.mode !== "ai") return initial;
    let snapshot = initial.snapshot;
    if (snapshot.firstAiJobId && !snapshot.firstAiReference) {
      const stored = await storage.load(scope, controller.signal); active(controller, auth);
      const first = stored.find(value => value.snapshot.id === snapshot.firstAiJobId);
      if (!first || first.phase !== "complete" || !first.persisted || !first.result || !first.artifact) throw new Error("첫 AI 채색의 실제 완료 결과와 기기 저장을 먼저 확인해 주세요. 이 후속 원고는 아직 보내지 않았어요.");
      const artifact = first.artifact;
      const parsed = studioMediaProvenanceSchema.safeParse({ schemaVersion: 1, origin: "ai-generated", sourceSha256: artifact.sha256, provider: artifact.receipt.provider, model: artifact.receipt.model, providerRequestId: artifact.receipt.requestId, generatedAtIso: first.snapshot.createdAtIso });
      const reference = storyColorSourceSchema.parse({ id: crypto.randomUUID(), name: "first-ai-completed-reference", blob: artifact.blob, sha256: artifact.sha256, width: artifact.width, height: artifact.height, mime: artifact.blob.type, provenance: parsed.success ? parsed.data : { schemaVersion: 1, origin: "ai-generated", sourceSha256: artifact.sha256 } });
      snapshot = storyColorSnapshotSchema.parse({ ...snapshot, firstAiReference: reference });
      const retained = [...state.jobs.filter(value => value.snapshot.id !== snapshot.id).flatMap(value => storyColorJobInputSources(value.snapshot)), ...storyColorJobInputSources(snapshot)];
      if (storyColorSourcesBytes(retained) > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new Error("첫 AI 완성 참조를 포함한 원본 합계가 128MiB를 넘어요. 이 후속 요청은 보내지 않았어요.");
    }
    let status = state.status;
    if (!status) { status = await api.status(AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])); active(controller, auth); assertStoryColorAiStatus(status); publish({ status }); }
    const request = await prepare(snapshot, status, controller.signal); active(controller, auth);
    // 실제 네 번째 참조와 정확한 body를 원장에 함께 쓰고 읽은 후에만 POST가 가능하다.
    return persist({ ...initial, snapshot, request, phase: "prepared", error: null, persisted: false }, controller, auth);
  }
  async function perform(initial: StoryColorJob, controller: AbortController, auth: number): Promise<void> {
    let job = initial; let token: symbol | undefined;
    try {
      active(controller, auth); beforeRun(job); job = await prepareStoredRequest(job, controller, auth); active(controller, auth); beforeRun(job); token = reserveStoryColorRecovery(job);
      if (job.result) { await persist(job, controller, auth, token); return; }
      if (job.snapshot.settings.mode === "ai" && !job.artifact) {
        if (!job.request || !scope.ownerId) throw new Error("보관된 AI 요청이나 계정이 없어요. 새로운 유료 요청은 보내지 않았어요.");
        const prepared = job.request;
        if (!job.remoteJobId) {
          job = await persist({ ...job, phase: "uncertain", error: null, persisted: false }, controller, auth, token);
        }
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10 * 60_000)]);
        let response = validateStoryColorAiResponse(job.remoteJobId ? await api.job(job.remoteJobId, signal) : await api.region(prepared.body, signal), prepared, job.remoteJobId);
        active(controller, auth);
        job = await persist({ ...job, remoteJobId: response.jobId, phase: "paused", error: null, persisted: false }, controller, auth, token);
        while (response.status === "processing") {
          await (options.pause ?? wait)(signal); active(controller, auth);
          response = validateStoryColorAiResponse(await api.job(response.jobId, signal), prepared, job.remoteJobId); active(controller, auth);
        }
        if (response.status === "failed" || response.status === "partial") {
          job = await persist({ ...job, phase: "failed", error: response.failures.map(item => item.message).join(" · ").slice(0, 1600) || "AI 채색이 완전한 결과로 끝나지 않았어요.", persisted: false }, controller, auth, token); return;
        }
        const received = await artifact(response, prepared, controller.signal); active(controller, auth);
        job = { ...job, artifact: received, phase: "working", error: null, persisted: false }; retainStoryColorRecovery(job, token); update(job);
        job = await persist(job, controller, auth, token);
      }
      active(controller, auth); publish({ busy: job.snapshot.id });
      job = { ...job, phase: "working", error: null }; update(job);
      const result = job.snapshot.settings.mode === "local"
        ? await worker({ type: "local", snapshot: job.snapshot, retainedBytes: retainedBytes() }, controller.signal)
        : job.artifact && job.request ? await worker({ type: "ai-result", snapshot: job.snapshot, artifact: job.artifact, prepared: job.request, retainedBytes: retainedBytes() }, controller.signal) : null;
      active(controller, auth);
      if (!result || result.type !== "result") throw new Error("실제 채색 이미지 결과를 받지 못했어요.");
      const verified = storyColorResultSchema.parse(result.result); assertStoryColorResultSource(verified, job.snapshot, job.artifact?.sha256);
      job = { ...job, result: verified, phase: "complete", error: null, persisted: false }; retainStoryColorRecovery(job, token); update(job);
      job = await persist(job, controller, auth, token);
    } catch (cause) {
      if (!token) { if (boundary(controller, auth)) publish({ error: message(cause) }); return; }
      const phase = job.result ? "complete" : job.artifact ? "failed" : job.snapshot.settings.mode === "ai" && job.request ? job.remoteJobId ? "paused" : "uncertain" : controller.signal.aborted ? "paused" : "failed";
      job = { ...job, phase, error: message(cause), persisted: false };
      if (token && (job.artifact || job.result)) retainStoryColorRecovery(job, token);
      update(job);
      if (boundary(controller, auth)) {
        try { job = await persist(job, controller, auth, token); }
        catch (saveCause) { job = { ...job, persisted: false, error: message(cause) + " · 기기 보관 확인 실패: " + message(saveCause) }; update(job); if (token && (job.artifact || job.result)) retainStoryColorRecovery(job, token); }
      }
    } finally { if (token) releaseStoryColorRecovery(job.snapshot.id, token); }
  }
  async function run(kind: string, action: (controller: AbortController, auth: number) => Promise<void>) {
    if (disposed || operation || state.loading || actor() !== scope.ownerId || revision() !== expectedAuthRevision) return;
    const controller = new AbortController(); const auth = revision(); operation = controller; publish({ busy: kind, error: null });
    try { await action(controller, auth); }
    catch (cause) { if (boundary(controller, auth)) publish({ error: message(cause) }); }
    finally { if (operation === controller) { operation = null; publish({ busy: null }); } }
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async load() {
      if (disposed || operation) return; const controller = new AbortController(); const auth = revision(); operation = controller; publish({ loading: true, error: null });
      try {
        active(controller, auth); const stored = await storage.load(scope, controller.signal); active(controller, auth); const recovered = readStoryColorRecovery(scope); const merged = new Map(stored.map(job => [job.snapshot.id, job]));
        for (const job of recovered) { const saved = merged.get(job.snapshot.id); if (saved && await recoveryAlreadyStored(saved, job)) forgetVerifiedStoryColorRecovery(scope, job); else merged.set(job.snapshot.id, job); active(controller, auth); }
        publish({ jobs: [...merged.values()], loading: false });
      } catch (cause) { if (!disposed) publish({ loading: false, error: sameSession() ? message(cause) : null, jobs: sameSession() ? readStoryColorRecovery(scope) : [] }); }
      finally { if (operation === controller) operation = null; }
    },
    refreshStatus: () => run("status", async (controller, auth) => { const status = await api.status(AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])); active(controller, auth); assertStoryColorAiStatus(status); publish({ status }); }),
    start: (inputs: readonly StoryColorInput[], aiConsent: boolean) => run("prepare", async (controller, auth) => {
      if (!inputs.length || inputs.length > STORY_COLOR_LIMITS.maxSources) throw new Error("채색할 원본 1~24개를 선택해 주세요.");
      capacity(inputs); for (const input of inputs) validateStoryColorInput(input);
      if (inputs.some(input => input.settings.mode === "ai") && (!aiConsent || !state.status || !scope.ownerId)) throw new Error("AI 연결과 세 참조 전송 동의를 확인해 주세요.");
      if (inputs.filter(input => input.settings.mode === "ai").length > 1 && inputs.some(input => input.settings.carryFirstAi) && (state.status?.references.maxReferences ?? 0) < 4) throw new Error("첫 AI 완성 참조를 함께 보내려면 실제 참조 네 장을 받는 서버가 필요해요.");
      const queued: StoryColorJob[] = []; let firstAiJobId: string | undefined;
      for (const input of inputs) {
        active(controller, auth);
        if (input.settings.mode === "ai" && state.jobs.some(job => job.snapshot.settings.mode === "ai" && job.snapshot.source.sha256 === input.source.sha256 && !["failed", "complete"].includes(job.phase))) throw new Error("이 원본의 미확인 AI 요청이 있어요. 기존 요청 확인·재시도를 사용해 주세요.");
        const id = crypto.randomUUID();
        const snapshot = storyColorSnapshotSchema.parse({ source: input.source, marks: input.marks, palettes: input.palettes, settings: input.settings, id, scope, createdAtIso: new Date().toISOString(), firstAiJobId: input.settings.mode === "ai" && input.settings.carryFirstAi ? firstAiJobId : undefined });
        if (input.settings.mode === "ai" && !firstAiJobId) firstAiJobId = id;
        let job: StoryColorJob = { snapshot, phase: "prepared", error: null, request: null, remoteJobId: null, artifact: null, result: null, revision: 0, persisted: false };
        beforeRun(job);
        active(controller, auth); job = await persist(job, controller, auth); queued.push(job);
      }
      for (const job of queued) { active(controller, auth); publish({ busy: job.snapshot.id }); await perform(job, controller, auth); }
    }),
    retry: (id: string, aiConsent: boolean) => run(id, async (controller, auth) => {
      const job = state.jobs.find(value => value.snapshot.id === id); if (!job) throw new Error("재시도할 채색 작업이 없어요.");
      if (job.snapshot.settings.mode === "ai" && !job.artifact && !aiConsent) throw new Error("같은 요청 확인·재전송 조건을 확인해 주세요. 새 요청 ID는 만들지 않아요.");
      await perform(job, controller, auth);
    }),
    remove: (id: string, confirmed: boolean) => run("remove", async (controller, auth) => {
      const job = state.jobs.find(value => value.snapshot.id === id); if (!job || !confirmed) throw new Error("다운로드를 확인한 완료 작업만 정리할 수 있어요.");
      await storage.remove(scope, id, job.revision, confirmed, controller.signal, () => boundary(controller, auth)); active(controller, auth); discardStoryColorRecovery(scope, id, confirmed); publish({ jobs: state.jobs.filter(value => value.snapshot.id !== id) });
    }),
    confirmDownloadedRecovery: (id: string, confirmed: boolean) => run("recover-download", async (controller, auth) => {
      const job = state.jobs.find(value => value.snapshot.id === id); if (!confirmed || !job || job.persisted || !job.result && !job.artifact) throw new Error("미저장 완료 파일을 내려받았는지 먼저 확인해 주세요.");
      const stored = await storage.load(scope, controller.signal); active(controller, auth);
      discardStoryColorRecovery(scope, id, true); const saved = stored.find(value => value.snapshot.id === id);
      publish({ jobs: saved ? state.jobs.map(value => value.snapshot.id === id ? saved : value) : state.jobs.filter(value => value.snapshot.id !== id) });
    }),
    cancel() { operation?.abort(); },
    dispose() { disposed = true; operation?.abort(); operation = null; listeners.clear(); },
  };
}
