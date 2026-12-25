import { afterEach, describe, expect, it } from "vitest";
import { Image, encodePng } from "image-js";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { createStudioLoraJobManager, isStudioLoraPollingJob, type StudioLoraTrainingInput } from "./studio-lora-job-manager";
import { createStudioLoraJobRecord } from "./studio-lora-training";
import { studioLoraAccountScope } from "./studio-lora-job-scope";
import { readStudioLoraJobSnapshot, saveStudioLoraJobs, studioLoraJobsStorageKey, type StudioLoraJobStorage } from "./studio-lora-job-storage";
import { FAL_LORA_TRAINING_MODEL_ID, FAL_QUEUE_BASE_URL, type StudioLoraFetch } from "./studio-lora-fal";

const apiKey = "fixture-fal-key-not-a-credential";
const queueUrl = `${FAL_QUEUE_BASE_URL}/${FAL_LORA_TRAINING_MODEL_ID}`;
const requestUrl = `${queueUrl}/requests/req-1`;
const now = () => Date.parse("2026-12-09T00:00:00.000Z");
const input: StudioLoraTrainingInput = {
  characterLabel: "검증 인물", triggerWord: "TESTCHAR", kind: "character", artistOwnershipConfirmed: true, styleTraits: null,
  images: Array.from({ length: 4 }, (_, index) => `data:image/png;base64,${Buffer.from(encodePng(new Image(1, 1, { colorModel: "RGBA", data: Uint8Array.of(30 + index * 40, 80, 120, 255) }))).toString("base64")}`),
};

class MemoryStorage implements StudioLoraJobStorage {
  readonly data = new Map<string, string>();
  readonly writes: { readonly key: string; readonly value: string }[] = [];
  failWrites = false;
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("fixture quota");
    this.data.set(key, value); this.writes.push({ key, value });
  }
}

function scope(key = apiKey, user = "fixture-user"): string {
  const value = studioLoraAccountScope(key, user);
  if (!value) throw new Error("검증용 계정 범위가 없어요.");
  return value;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, resolve(value: T) { if (!finish) throw new Error("대기값이 초기화되지 않았어요."); finish(value); } };
}

interface ProviderOptions {
  readonly submit?: (init?: RequestInit) => Promise<Response>;
  readonly upload?: () => Promise<Response>;
  readonly status?: () => Promise<Response>;
  readonly result?: () => Promise<Response>;
  readonly cancel?: () => Promise<Response>;
}

function provider(options: ProviderOptions = {}) {
  const calls: { url: string; method: string }[] = [];
  const fetchImpl: StudioLoraFetch = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET" });
    if (url.endsWith("/storage/upload/initiate")) return json({ file_url: "https://v3b.fal.media/files/fixture.zip", upload_url: "https://v3b.fal.media/upload/fixture" });
    if (url === "https://v3b.fal.media/upload/fixture") return options.upload?.() ?? new Response(null, { status: 200 });
    if (url === queueUrl) return options.submit?.(init) ?? json({ request_id: "req-1", status_url: `${requestUrl}/status`, response_url: requestUrl, cancel_url: `${requestUrl}/cancel` });
    if (url === `${requestUrl}/status`) return options.status?.() ?? json({ status: "IN_QUEUE" });
    if (url === `${requestUrl}/cancel`) return options.cancel?.() ?? json({ status: "CANCELLATION_REQUESTED" }, 202);
    if (url === requestUrl) return options.result?.() ?? json({ diffusers_lora_file: { url: "https://cdn.example/model.safetensors", file_name: "model.safetensors", file_size: 1024 } });
    throw new Error(`정의하지 않은 검증 요청: ${url}`);
  };
  return { fetchImpl, calls, submissions: () => calls.filter((call) => call.url === queueUrl && call.method === "POST") };
}

function manager(storage: MemoryStorage, fixture: ReturnType<typeof provider>, options: { scope?: string; isCurrent?: () => boolean } = {}) {
  return createStudioLoraJobManager({
    scope: options.scope ?? scope(), apiKey, storage, deps: { fetchImpl: fixture.fetchImpl, now },
    isCurrent: options.isCurrent ?? (() => true), withSubmissionLock: async (_name, run) => run(),
  });
}

async function waitUntil(condition: () => boolean): Promise<void> {
  for (let index = 0; index < 100; index += 1) { if (condition()) return; await new Promise((resolve) => setTimeout(resolve, 0)); }
  throw new Error("기대하던 비동기 학습 상태에 도달하지 못했어요.");
}

function firstJobId(instance: ReturnType<typeof manager>): string {
  const id = instance.getSnapshot().jobs[0]?.id;
  if (!id) throw new Error("검증할 작업이 없어요.");
  return id;
}

afterEach(() => { setGenerativeAiOn(true); });

describe("학습 작업 원장과 비동기 경계", () => {
  it("계정별로 복구하고 새 관리자에서 제출을 반복하지 않으며 키 원문을 저장하지 않는다", async () => {
    const storage = new MemoryStorage(); const fixture = provider();
    const first = manager(storage, fixture);
    expect(await first.start(input)).toBe(true);
    expect(fixture.submissions()).toHaveLength(1);
    const id = firstJobId(first); first.dispose();
    const restored = manager(storage, fixture);
    expect(restored.getSnapshot().jobs[0]?.id).toBe(id);
    await restored.refresh(id);
    expect(await restored.start(input)).toBe(false);
    expect(fixture.submissions()).toHaveLength(1);
    expect(fixture.calls.at(-1)).toEqual({ url: `${requestUrl}/status`, method: "GET" });
    const otherAccount = manager(storage, fixture, { scope: scope("other-fixture-key") });
    expect(otherAccount.getSnapshot().jobs).toEqual([]);
    expect([...storage.data.values()].join("")).not.toContain(apiKey);
    restored.dispose(); otherAccount.dispose();
  });

  it("원장을 저장하지 못하면 업로드와 유료 접수를 시작하지 않는다", async () => {
    const storage = new MemoryStorage(); storage.failWrites = true;
    const fixture = provider(); const instance = manager(storage, fixture);
    expect(await instance.start(input)).toBe(false);
    expect(fixture.calls).toHaveLength(0);
    expect(instance.getSnapshot().error).toContain("저장");
    instance.dispose();
  });

  it("손상된 원장은 보존하고 새로운 학습으로 덮어쓰지 않는다", async () => {
    const storage = new MemoryStorage(); const key = studioLoraJobsStorageKey(scope());
    storage.setItem(key, "{broken-ledger");
    const fixture = provider(); const instance = manager(storage, fixture);
    expect(await instance.start(input)).toBe(false);
    expect(fixture.calls).toHaveLength(0);
    expect(storage.getItem(key)).toBe("{broken-ledger");
    instance.dispose();
  });

  it("접수 결과가 모호하면 새 접수를 막고 요청 ID로 기존 결과만 복구한다", async () => {
    const storage = new MemoryStorage();
    const fixture = provider({ submit: async () => json({ error: "fixture transient" }, 503), status: async () => json({ status: "COMPLETED" }) });
    const first = manager(storage, fixture);
    expect(await first.start(input)).toBe(false);
    expect(first.getSnapshot().jobs[0]?.lifecycle).toBe("submission-unknown");
    const id = firstJobId(first); first.dispose();
    const restored = manager(storage, fixture);
    expect(await restored.start(input)).toBe(false);
    expect(fixture.submissions()).toHaveLength(1);
    await restored.recover(id, "req-1");
    expect(restored.getSnapshot().jobs[0]).toMatchObject({ status: "completed", lifecycle: null, loraFileUrl: "https://cdn.example/model.safetensors" });
    expect(fixture.submissions()).toHaveLength(1);
    restored.dispose();
  });

  it("업로드 준비 중 취소하면 늦은 업로드 응답 뒤에도 접수 POST가 없다", async () => {
    const storage = new MemoryStorage(); const upload = deferred<Response>();
    const fixture = provider({ upload: () => upload.promise }); const instance = manager(storage, fixture);
    const pending = instance.start(input);
    await waitUntil(() => fixture.calls.some((call) => call.url.endsWith("/upload/fixture")));
    await instance.cancel(firstJobId(instance));
    upload.resolve(new Response(null, { status: 200 }));
    expect(await pending).toBe(false);
    expect(fixture.submissions()).toHaveLength(0);
    expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "failed", lifecycle: "cancelled" });
    instance.dispose();
  });

  it("접수 응답 대기 중 멈춤은 미확정 상태로 보존하며 재접수하지 않는다", async () => {
    const storage = new MemoryStorage();
    const fixture = provider({ submit: (init) => new Promise((_resolve, reject) => { init?.signal?.addEventListener("abort", () => reject(new DOMException("fixture abort", "AbortError")), { once: true }); }) });
    const instance = manager(storage, fixture); const pending = instance.start(input);
    await waitUntil(() => fixture.submissions().length === 1);
    instance.stopWaiting();
    expect(await pending).toBe(false);
    expect(instance.getSnapshot().jobs[0]?.lifecycle).toBe("submission-unknown");
    expect(await instance.start(input)).toBe(false);
    expect(fixture.submissions()).toHaveLength(1);
    instance.dispose();
  });

  it("취소 요청 202 이후에도 실제 완료된 가중치는 조회하여 보존한다", async () => {
    const storage = new MemoryStorage(); const fixture = provider({ status: async () => json({ status: "COMPLETED" }) });
    const instance = manager(storage, fixture); await instance.start(input);
    const id = firstJobId(instance); await instance.cancel(id);
    expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "queued", lifecycle: "cancel-requested" });
    await instance.refresh(id);
    expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "completed", lifecycle: null, resultVerifiedAt: new Date(now()).toISOString() });
    expect(fixture.submissions()).toHaveLength(1);
    instance.dispose();
  });

  it("취소 완료 200을 늦은 상태 조회가 완료 모델로 되돌리지 않는다", async () => {
    const storage = new MemoryStorage(); const status = deferred<Response>();
    const fixture = provider({ status: () => status.promise, cancel: async () => json({ status: "OK" }) });
    const instance = manager(storage, fixture); await instance.start(input);
    const id = firstJobId(instance); const pending = instance.refresh(id);
    await waitUntil(() => fixture.calls.some((call) => call.url.endsWith("/status")));
    await instance.cancel(id); status.resolve(json({ status: "COMPLETED" })); await pending;
    expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "failed", lifecycle: "cancelled", loraFileUrl: null });
    instance.dispose();
  });

  it("계정 변경 뒤 도착한 조회 결과는 원장과 새 계정 화면에 반영하지 않는다", async () => {
    const storage = new MemoryStorage(); const status = deferred<Response>(); let current = true;
    const fixture = provider({ status: () => status.promise }); const instance = manager(storage, fixture, { isCurrent: () => current });
    await instance.start(input); const id = firstJobId(instance); const pending = instance.refresh(id);
    await waitUntil(() => fixture.calls.some((call) => call.url.endsWith("/status")));
    current = false; status.resolve(json({ status: "COMPLETED" })); await pending;
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs[0]?.status).toBe("queued");
    const other = manager(storage, fixture, { scope: scope("other-fixture-key") });
    expect(other.getSnapshot().jobs).toEqual([]);
    expect(await instance.start(input)).toBe(false);
    instance.dispose(); other.dispose();
  });

  it("두 관리자의 늦은 진행 응답이 공유 원장의 완료 가중치와 검증 시각을 되돌리지 않는다", async () => {
    const storage = new MemoryStorage(); const status = deferred<Response>();
    const olderProvider = provider({ status: () => status.promise });
    const older = manager(storage, olderProvider); await older.start(input);
    const id = firstJobId(older); const pending = older.refresh(id);
    await waitUntil(() => olderProvider.calls.some((call) => call.url.endsWith("/status")));
    const newerProvider = provider({ status: async () => json({ status: "COMPLETED" }) });
    const newer = manager(storage, newerProvider); await newer.refresh(id);
    const completed = readStudioLoraJobSnapshot(storage, scope()).jobs;
    expect(completed[0]).toMatchObject({ status: "completed", lifecycle: null,
      loraFileUrl: "https://cdn.example/model.safetensors", resultVerifiedAt: new Date(now()).toISOString() });
    const writes = storage.writes.length;
    status.resolve(json({ status: "IN_PROGRESS" })); await pending;
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs).toEqual(completed);
    expect(older.getSnapshot().jobs).toEqual(completed);
    expect(storage.writes).toHaveLength(writes);
    expect(olderProvider.submissions()).toHaveLength(1); expect(newerProvider.submissions()).toHaveLength(0);
    older.dispose(); newer.dispose();
  });

  it("공유 원장에서 완료 후 삭제한 작업은 이전 완료 응답이 도착해도 부활하지 않는다", async () => {
    const storage = new MemoryStorage(); const status = deferred<Response>();
    const olderProvider = provider({ status: () => status.promise });
    const older = manager(storage, olderProvider); await older.start(input);
    const id = firstJobId(older); const pending = older.refresh(id);
    await waitUntil(() => olderProvider.calls.some((call) => call.url.endsWith("/status")));
    const newerProvider = provider({ status: async () => json({ status: "COMPLETED" }) });
    const newer = manager(storage, newerProvider); await newer.refresh(id);
    expect(newer.getSnapshot().jobs[0]?.status).toBe("completed");
    newer.remove(id);
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs).toEqual([]);
    const writes = storage.writes.length;
    status.resolve(json({ status: "COMPLETED" })); await pending;
    expect(olderProvider.calls.at(-1)).toEqual({ url: requestUrl, method: "GET" });
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs).toEqual([]);
    expect(older.getSnapshot().jobs).toEqual([]);
    expect(storage.getItem(studioLoraJobsStorageKey(scope()))).toBe("[]");
    expect(storage.writes).toHaveLength(writes);
    expect(olderProvider.submissions()).toHaveLength(1); expect(newerProvider.submissions()).toHaveLength(0);
    older.dispose(); newer.dispose();
  });

  it("갱신 시각이 같아도 새 진행 상태를 오래된 대기 응답으로 덮어쓰지 않는다", async () => {
    const storage = new MemoryStorage(); const status = deferred<Response>();
    const olderProvider = provider({ status: () => status.promise });
    const older = manager(storage, olderProvider); await older.start(input);
    const id = firstJobId(older); const pending = older.refresh(id);
    await waitUntil(() => olderProvider.calls.some((call) => call.url.endsWith("/status")));
    const newer = manager(storage, provider({ status: async () => json({ status: "IN_PROGRESS" }) }));
    await newer.refresh(id);
    const currentJob = readStudioLoraJobSnapshot(storage, scope()).jobs;
    expect(currentJob[0]).toMatchObject({ status: "training", updatedAt: new Date(now()).toISOString() });
    const writes = storage.writes.length;
    status.resolve(json({ status: "IN_QUEUE" })); await pending;
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs).toEqual(currentJob);
    expect(storage.writes).toHaveLength(writes);
    older.dispose(); newer.dispose();
  });

  it("종료 뒤 받은 접수 ID는 원래 계정에 보존하고 새 계정에 노출하지 않는다", async () => {
    const storage = new MemoryStorage(); const submission = deferred<Response>();
    const fixture = provider({ submit: () => submission.promise }); const instance = manager(storage, fixture);
    const pending = instance.start(input); await waitUntil(() => fixture.submissions().length === 1);
    instance.dispose(); submission.resolve(json({ request_id: "req-1", status_url: `${requestUrl}/status`, response_url: requestUrl }));
    expect(await pending).toBe(true);
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs[0]?.providerRequestId).toBe("req-1");
    expect(readStudioLoraJobSnapshot(storage, scope("other-fixture-key")).jobs).toEqual([]);
    expect(fixture.submissions()).toHaveLength(1);
  });

  it("계정 전환 또는 해제된 관리자의 기록 삭제 요청을 무시한다", async () => {
    const storage = new MemoryStorage();
    let current = true;
    const fixture = provider({ status: async () => json({ status: "COMPLETED" }) });
    const instance = manager(storage, fixture, { isCurrent: () => current });
    expect(await instance.start(input)).toBe(true);
    const id = firstJobId(instance);
    await instance.refresh(id);
    expect(instance.getSnapshot().jobs[0]?.status).toBe("completed");
    current = false;
    instance.remove(id);
    current = true;
    instance.dispose();
    instance.remove(id);
    expect(readStudioLoraJobSnapshot(storage, scope()).jobs.map((job) => job.id)).toEqual([id]);
  });

  it("공급자가 완료를 반환해도 실제 가중치 필드가 잘못되면 완료 모델로 쓰지 않는다", async () => {
    const storage = new MemoryStorage();
    const fixture = provider({ status: async () => json({ status: "COMPLETED" }), result: async () => json({ diffusers_lora_file: { url: "https://cdn.example/preview.png" } }) });
    const instance = manager(storage, fixture); await instance.start(input); await instance.refresh(firstJobId(instance));
    expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "failed", loraFileUrl: null, resultVerifiedAt: null });
    instance.dispose();
  });

  it("이미 접수된 ID 저장 실패를 사용자에게 표시하고 다시 제출하지 않는다", async () => {
    const storage = new MemoryStorage();
    const fixture = provider({ submit: async () => { storage.failWrites = true; return json({ request_id: "req-1" }); } });
    const instance = manager(storage, fixture);
    expect(await instance.start(input)).toBe(false);
    expect(instance.getSnapshot().error).toContain("req-1");
    storage.failWrites = false;
    const restored = manager(storage, fixture);
    expect(await restored.start(input)).toBe(false);
    expect(fixture.submissions()).toHaveLength(1);
    instance.dispose(); restored.dispose();
  });
  it("과거 프리셋은 조회·취소·복구하지 않고 로컬 요청 ID를 공급자에 보내지 않는다", async () => {
    const storage = new MemoryStorage();
    const fixture = provider();
    const base = createStudioLoraJobRecord({
      id: "legacy-local", characterLabel: "이전 그림체", triggerWord: "PRESET",
      kind: "style", providerRequestId: "local-old", statusUrl: null, responseUrl: null,
      trainingImageCount: 4, nowIso: new Date(now()).toISOString(),
    });
    saveStudioLoraJobs(storage, [
      base,
      { ...base, id: "legacy-virtual", providerRequestId: "request-old", status: "completed", loraFileUrl: "lora://builtin-style/old.safetensors" },
      { ...base, id: "unknown-submit", providerRequestId: "", lifecycle: "submission-unknown" },
    ], scope());
    const before = storage.getItem(studioLoraJobsStorageKey(scope()));
    const instance = manager(storage, fixture);
    for (const id of ["legacy-local", "legacy-virtual"]) {
      const job = instance.getSnapshot().jobs.find((item) => item.id === id);
      expect(job && isStudioLoraPollingJob(job)).toBe(false);
      await instance.refresh(id);
      await instance.refresh(id, true);
      await instance.cancel(id);
      await instance.recover(id, "req-1");
    }
    await instance.recover("unknown-submit", "local-old");
    await instance.restoreRequest("local-old", input);
    expect(fixture.calls).toEqual([]);
    expect(storage.getItem(studioLoraJobsStorageKey(scope()))).toBe(before);
    expect(instance.getSnapshot().jobs).toHaveLength(3);
    instance.dispose();
  });

});

describe("생성형 AI를 꺼 두었을 때의 학습", () => {
  it("기록도 업로드도 하지 않고 접수하지 않으며, 다시 켜면 같은 입력으로 시작한다", async () => {
    const storage = new MemoryStorage(); const fixture = provider(); const instance = manager(storage, fixture);
    setGenerativeAiOn(false); expect(await instance.start(input)).toBe(false);
    expect(fixture.calls).toHaveLength(0); expect(storage.writes).toHaveLength(0);
    expect(instance.getSnapshot()).toMatchObject({ jobs: [], error: generativeAiOffMessage() });
    setGenerativeAiOn(true); expect(await instance.start(input)).toBe(true); expect(fixture.submissions()).toHaveLength(1);
  });

  it("올리는 도중에 끄면 업로드를 멈추고 학습을 접수하지 않는다", async () => {
    const storage = new MemoryStorage(); let uploadSignal: AbortSignal | null | undefined;
    const fixture = provider(); const fetchImpl: StudioLoraFetch = async (url, init) => {
      if (url !== "https://v3b.fal.media/upload/fixture") return fixture.fetchImpl(url, init);
      uploadSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener("abort", () => { reject(init.signal?.reason); }); });
    };
    const instance = createStudioLoraJobManager({ scope: scope(), apiKey, storage, deps: { fetchImpl, now }, isCurrent: () => true, withSubmissionLock: async (_name, run) => run() });
    const running = instance.start(input); await waitUntil(() => uploadSignal !== undefined);
    setGenerativeAiOn(false); expect(await running).toBe(false);
    expect(uploadSignal?.aborted).toBe(true); expect(fixture.submissions()).toHaveLength(0);
    expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "failed", lastError: generativeAiOffMessage() });
    setGenerativeAiOn(true); expect(await manager(storage, fixture).start(input)).toBe(true);
  });

  it("다 올린 뒤에 끄거나 보내는 길에서 막히면 «미확정»으로 남기지 않는다", async () => {
    const storage = new MemoryStorage();
    const fixture = provider({ upload: async () => { setGenerativeAiOn(false); return new Response(null, { status: 200 }); } });
    const instance = manager(storage, fixture); expect(await instance.start(input)).toBe(false);
    expect(fixture.submissions()).toHaveLength(0); expect(instance.getSnapshot().jobs[0]).toMatchObject({ status: "failed", lastError: generativeAiOffMessage() });
    setGenerativeAiOn(true);
    const blocked = manager(new MemoryStorage(), provider({ submit: async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); } }));
    expect(await blocked.start(input)).toBe(false);
    expect(blocked.getSnapshot().jobs[0]).toMatchObject({ status: "failed", lifecycle: null, lastError: generativeAiOffMessage() });
  });

  it("보내기 시작한 접수는 꺼도 끝까지 가서 요청 ID를 남기고, 접수한 학습의 조회와 취소도 된다", async () => {
    const storage = new MemoryStorage(); const answer = deferred<Response>(); let submitSignal: AbortSignal | null | undefined;
    const fixture = provider({ submit: async (init) => { submitSignal = init?.signal; return answer.promise; } }); const instance = manager(storage, fixture);
    const running = instance.start(input); await waitUntil(() => fixture.submissions().length === 1);
    setGenerativeAiOn(false); expect(submitSignal?.aborted).toBe(false);
    answer.resolve(json({ request_id: "req-1", status_url: `${requestUrl}/status`, response_url: requestUrl, cancel_url: `${requestUrl}/cancel` }));
    expect(await running).toBe(true); const id = firstJobId(instance);
    expect(instance.getSnapshot().jobs[0]?.providerRequestId).toBe("req-1");
    await instance.refresh(id); await instance.cancel(id);
    expect(fixture.calls.slice(-2)).toEqual([{ url: `${requestUrl}/status`, method: "GET" }, { url: `${requestUrl}/cancel`, method: "PUT" }]);
    expect(instance.getSnapshot().jobs[0]?.lifecycle).toBe("cancel-requested");
  });
});
