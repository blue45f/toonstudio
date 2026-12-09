// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelPersonalInferenceJob, lookupPersonalInferenceJob, personalInferenceScope, PersonalInferenceError, submitPersonalInferenceJob, validatePersonalInferenceJob } from "./personal-inference-client";
import type { StoryInferenceRequest } from "./personal-story-inference-contract";

const state = vi.hoisted(() => ({ owner: "test-author", settings: { creatorRuntimeBaseUrl: "https://worker.example", creatorRuntimeToken: "fixture-token-not-live", creatorRuntimeOwner: "runtime-owner" } }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => state.owner }));
vi.mock("@/shared/ai/unified-ai-settings", async (load) => ({ ...await load<typeof import("@/shared/ai/unified-ai-settings")>(), getUnifiedAiAuxSettings: () => state.settings }));
const key = "story-admission-test-0001";
const request: StoryInferenceRequest = { mode: "storyboard-images", assets: [], items: [{ id: "cut-one", kind: "cut", prompt: "one panel", width: 256, height: 256, references: [] }], steps: 10, seed: 42, negativePrompt: "" };
const job = { id: "b".repeat(32), mode: "storyboard-images", state: "queued", progress: 0, stage: "queued", artifacts: [], error: null };
beforeEach(() => { state.owner = "test-author"; state.settings.creatorRuntimeToken = "fixture-token-not-live"; });
afterEach(() => vi.unstubAllGlobals());

async function rejection(response: Response) {
  vi.stubGlobal("fetch", vi.fn(async () => response));
  try { await submitPersonalInferenceJob(request, key, new AbortController().signal, personalInferenceScope()); throw new Error("expected rejection"); }
  catch (cause) { expect(cause).toBeInstanceOf(PersonalInferenceError); return cause as PersonalInferenceError; }
}
describe("개인 런타임의 접수 증명과 연결 소속", () => {
  it("일반 프록시503은 접수 실패의 증거로 취급하지 않는다", async () => {
    const error = await rejection(new Response("upstream unavailable", { status: 503 }));
    expect(error.httpStatus).toBe(503); expect(error.admissionRejected).toBe(false);
  });
  it("런타임이 현재 요청 키의 미접수를 증명한 경우만 확정 거절이다", async () => {
    const error = await rejection(new Response(JSON.stringify({ detail: { code: "INFERENCE_NOT_ADMITTED", idempotencyKey: key, reason: "queue full" } }), { status: 429 }));
    expect(error.admissionRejected).toBe(true);
    const unrelated = await rejection(new Response(JSON.stringify({ detail: { code: "INFERENCE_NOT_ADMITTED", idempotencyKey: "another-key" } }), { status: 503 }));
    expect(unrelated.admissionRejected).toBe(false);
  });
  it.each([400, 404])("입력의 확정 미접수 응답 %i도 기록 복구를 막지 않는다", async (status) => {
    const error = await rejection(new Response(JSON.stringify({ detail: { code: "INFERENCE_NOT_ADMITTED", idempotencyKey: key, reason: "input unavailable" } }), { status }));
    expect(error.admissionRejected).toBe(true);
  });
  it("전송 전 계정 변경이면 요청하지 않고 전송 후 키 변경이면 응답을 버린다", async () => {
    const scope = personalInferenceScope(); const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(job))); vi.stubGlobal("fetch", fetcher);
    state.owner = "other"; await expect(submitPersonalInferenceJob(request, key, new AbortController().signal, scope)).rejects.toMatchObject({ code: "runtime_changed" });
    expect(fetcher).not.toHaveBeenCalled(); state.owner = "test-author";
    fetcher.mockImplementationOnce(async () => { state.settings.creatorRuntimeToken = "different-fixture-token"; return new Response(JSON.stringify(job)); });
    await expect(submitPersonalInferenceJob(request, key, new AbortController().signal, scope)).rejects.toMatchObject({ code: "runtime_changed" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("복구는GET만 사용하고 취소 요청에AbortSignal을 전한다", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ job }))); vi.stubGlobal("fetch", fetcher);
    expect((await lookupPersonalInferenceJob(key, new AbortController().signal, personalInferenceScope()))?.id).toBe(job.id);
    expect(fetcher.mock.calls[0][0]).toBe(`https://worker.example/jobs/by-key/${key}`);
    const options = fetcher.mock.calls[0][1] as RequestInit; expect(options.method ?? "GET").toBe("GET");
    const controller = new AbortController(); fetcher.mockResolvedValueOnce(new Response(JSON.stringify(job)));
    await cancelPersonalInferenceJob(job.id, personalInferenceScope(), controller.signal);
    expect((fetcher.mock.calls[1][1] as RequestInit).signal).toBe(controller.signal);
  });
  it("잘못된 진행률·중복 결과를 거절하고48이미지배치의50결과한도만 허용한다", () => {
    expect(() => validatePersonalInferenceJob({ ...job, progress: Number.NaN })).toThrow();
    const artifact = { name: "panel.png", bytes: 10, mime: "image/png", sha256: "c".repeat(64) };
    expect(() => validatePersonalInferenceJob({ ...job, artifacts: [artifact, artifact] })).toThrow();
    expect(() => validatePersonalInferenceJob({ ...job, artifacts: Array.from({ length: 50 }, (_, index) => ({ ...artifact, name: `panel-${index}.png` })) })).not.toThrow();
    expect(() => validatePersonalInferenceJob({ ...job, artifacts: Array.from({ length: 51 }, (_, index) => ({ ...artifact, name: `panel-${index}.png` })) })).toThrow();
  });
});
