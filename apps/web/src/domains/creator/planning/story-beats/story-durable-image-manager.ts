import { assertGenerativeAiOn, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import { cancelPersonalInferenceJob, lookupPersonalInferenceJob, personalInferenceCapabilities, PersonalInferenceError, submitPersonalInferenceJob, uploadPersonalInferenceAsset } from "../../ai/personal-inference-client";
import type { PlotrDocumentState } from "./story-beat-types";
import { buildStoryDurablePlan, storyDurableInputKey } from "./story-durable-image-plan";
import { applyStoryDurableResults, archiveStoryDurableResults, readStoryDurableResults, storyDurableResultsPresent } from "./story-durable-image-results";
import { storyImageReceiptActive, type StoryDurableReceipt, type StoryDurableStorage } from "./story-durable-image-storage";

export const storyDurableClient = { capabilities: personalInferenceCapabilities, upload: uploadPersonalInferenceAsset, submit: submitPersonalInferenceJob, lookup: lookupPersonalInferenceJob, cancel: cancelPersonalInferenceJob, results: readStoryDurableResults };
export interface StoryDurableSnapshot { receipts: readonly StoryDurableReceipt[]; busy: boolean; ready: boolean; message: string; error: string | null }
export function createStoryDurableImageManager(options: { scope: string; projectId: string; storage: StoryDurableStorage; current: () => boolean; read: () => PlotrDocumentState; apply: (document: PlotrDocumentState, guard?: () => boolean) => boolean | void | Promise<boolean | void>; client?: typeof storyDurableClient }) {
  const client = options.client ?? storyDurableClient;
  let active = true; let controller: AbortController | null = null;
  let snapshot: StoryDurableSnapshot = { receipts: [], busy: false, ready: false, message: "", error: null };
  const listeners = new Set<() => void>();
  const valid = () => active && options.current();
  const assert = () => { if (!valid()) throw new DOMException("계정 또는 프로젝트가 바뀌었어요.", "AbortError"); };
  function publish(patch: Partial<StoryDurableSnapshot>) { if (valid()) { snapshot = { ...snapshot, ...patch }; listeners.forEach((listener) => listener()); } }
  async function run<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    if (!valid() || snapshot.busy) return null;
    controller = new AbortController(); const own = controller;
    publish({ busy: true, error: null });
    try { const result = await work(own.signal); own.signal.throwIfAborted(); assert(); return result; }
    catch (cause) { if (valid() && !own.signal.aborted) publish({ error: cause instanceof Error ? cause.message : "생성 작업을 확인하지 못했어요." }); return null; }
    finally { if (controller === own) { controller = null; publish({ busy: false }); } }
  }
  async function save(receipt: StoryDurableReceipt, signal: AbortSignal) { signal.throwIfAborted(); assert(); const receipts = await options.storage.write(receipt); signal.throwIfAborted(); assert(); publish({ receipts }); }
  function find(id: string) { const receipt = snapshot.receipts.find((entry) => entry.id === id); if (!receipt) throw new Error("생성 작업 기록을 찾지 못했어요."); return receipt; }
  async function transmit(receipt: StoryDurableReceipt, signal: AbortSignal) {
    assertGenerativeAiOn();
    await save({ ...receipt, submission: "prepared" }, signal); // Durable receipt must exist before the only POST that starts GPU work.
    try {
      assertGenerativeAiOn();
      const job = await client.submit(receipt.request, receipt.id, signal, options.scope); signal.throwIfAborted(); assert();
      if (job.mode !== "storyboard-images") throw new Error("다른 종류의 작업 응답을 받았어요.");
      await save({ ...receipt, job, submission: "accepted" }, signal);
      publish({ message: "생성 작업을 서버에 맡겼어요. 이 탭을 닫아도 켜진 Creator Runtime에서 계속 진행해요." });
    } catch (cause) {
      if (valid() && (isGenerativeAiOffError(cause) || cause instanceof PersonalInferenceError && cause.admissionRejected)) await save({ ...receipt, submission: "rejected" }, signal);
      throw cause;
    }
  }
  const manager = {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot,
    activate() { active = true; },
    dispose() { active = false; controller?.abort(); controller = null; snapshot = { ...snapshot, busy: false }; listeners.clear(); },
    stopTransfer() { const pending = controller; controller = null; pending?.abort(); publish({ busy: false, message: "현재 연결 작업을 중지했어요. 접수된 서버 작업은 기록 확인·취소로 관리하세요." }); },
    load: () => run(async (signal) => { const receipts = await options.storage.read(); signal.throwIfAborted(); assert(); publish({ receipts, ready: true }); }),
    submit: () => run(async (signal) => {
      assertGenerativeAiOn();
      const existing = await options.storage.read(); signal.throwIfAborted(); assert(); publish({ receipts: existing, ready: true });
      if (existing.some(storyImageReceiptActive)) throw new Error("이 프로젝트의 기존 생성 작업을 먼저 확인해 주세요.");
      if (existing.length >= 20) throw new Error("완료된 작업 기록을 지운 뒤 새 작업을 시작해 주세요.");
      const document = options.read();
      if (document.projectId !== options.projectId) throw new Error("프로젝트가 바뀌었어요.");
      const plan = buildStoryDurablePlan(document);
      const capabilities = await client.capabilities(signal, options.scope); signal.throwIfAborted(); assert();
      if (!capabilities.enabled || !capabilities.engines["storyboard-images"]?.configured) throw new Error("Creator Runtime에서 SDXL·IP-Adapter 모델을 설치하고 이미지 생성을 켜 주세요. 설정 → 통합 AI에서 런타임을 연결할 수 있어요.");
      const uploads = new Map<string, string>();
      for (const [index, upload] of plan.uploads.entries()) {
        signal.throwIfAborted(); assert(); assertGenerativeAiOn(); publish({ message: `참조 원본 전송 ${index + 1}/${plan.uploads.length}` });
        uploads.set(upload.key, await client.upload(upload.file, signal, () => {}, options.scope));
      }
      signal.throwIfAborted(); assert();
      if (storyDurableInputKey(options.read()) !== plan.inputKey) throw new Error("원고가 바뀌어 서버 생성을 시작하지 않았어요. 최신 내용으로 다시 눌러 주세요.");
      const request = { ...plan.request, assets: [...uploads.values()], items: plan.request.items.map((item) => ({ ...item, references: item.references.map((ref) => ref.source === "upload" ? { ...ref, id: uploads.get(ref.id)! } : ref) })) };
      const receipt: StoryDurableReceipt = { version: 1, id: crypto.randomUUID(), scope: options.scope, projectId: options.projectId, createdAtIso: new Date().toISOString(), inputKey: plan.inputKey, targets: plan.targets, request, submission: "prepared", job: null, applied: false };
      await transmit(receipt, signal);
    }),
    refresh: (id: string) => run(async (signal) => {
      const receipt = find(id); const job = await client.lookup(receipt.id, signal, options.scope); signal.throwIfAborted(); assert();
      if (!job) { publish({ message: "서버 기록을 아직 찾지 못했어요. 필요하면 ‘같은 요청 다시 전송’을 누르세요. 조회만으로 생성하지 않아요." }); return; }
      if (job.mode !== "storyboard-images" || receipt.job && receipt.job.id !== job.id) throw new Error("작업 식별자가 이전 기록과 달라요.");
      await save({ ...receipt, job, submission: "accepted" }, signal);
    }),
    retrySubmission: (id: string) => run(async (signal) => {
      const receipt = find(id); if (receipt.job) throw new Error("접수된 작업은 다시 제출하지 않아요.");
      const existing = await client.lookup(receipt.id, signal, options.scope); signal.throwIfAborted(); assert();
      if (existing) { if (existing.mode !== "storyboard-images") throw new Error("작업 종류가 달라요."); await save({ ...receipt, job: existing, submission: "accepted" }, signal); return; }
      await transmit(receipt, signal); // Explicit button, same persisted payload and idempotency key.
    }),
    cancel: (id: string) => run(async (signal) => {
      const receipt = find(id); const found = await client.lookup(receipt.id, signal, options.scope); signal.throwIfAborted(); assert();
      if (!found) throw new Error("서버에서 작업을 찾지 못해 취소 완료로 표시하지 않았어요. 기록 확인을 다시 눌러 주세요.");
      if (found.mode !== "storyboard-images" || receipt.job && receipt.job.id !== found.id) throw new Error("취소 대상 작업이 달라요.");
      const job = await client.cancel(found.id, options.scope, signal); signal.throwIfAborted(); assert();
      await save({ ...receipt, job, submission: "accepted" }, signal);
    }),
    apply: (id: string) => run(async (signal) => {
      const receipt = find(id); if (storyDurableResultsPresent(options.read(), receipt)) throw new Error("현재 원고에 이미 반영한 작업이에요.");
      const results = await client.results(receipt, signal); signal.throwIfAborted(); assert();
      const next = applyStoryDurableResults(options.read(), receipt, results);
      if (await options.apply(next, () => valid() && !signal.aborted) === false) throw new Error("원고 편집이 잠겼거나 원본을 보관하지 못해 결과를 적용하지 못했어요.");
      signal.throwIfAborted(); assert();
      await save({ ...receipt, applied: true }, signal); publish({ message: "검증한 원본 이미지를 원고에 반영했어요. 원고 저장 상태를 확인해 주세요." });
    }),
    download: (id: string) => run(async (signal) => { const results = await client.results(find(id), signal); signal.throwIfAborted(); assert(); return archiveStoryDurableResults(results); }),
    forget: (id: string) => run(async (signal) => {
      if (storyImageReceiptActive(find(id))) throw new Error("진행 중이거나 미확인인 작업은 기록을 유지해요.");
      const receipts = await options.storage.remove(id); signal.throwIfAborted(); assert(); publish({ receipts, message: "이 기기의 작업 기록을 지웠어요. 서버 원본은 Creator Runtime 작업 목록에서 관리할 수 있어요." });
    }),
  };
  return manager;
}
