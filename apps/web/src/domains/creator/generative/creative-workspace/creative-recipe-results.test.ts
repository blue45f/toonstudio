import { describe, expect, it, vi } from "vitest";
import { CREATIVE_RECIPE_RESULT_LIMITS, createCreativeRecipeResultBuffer, type CreativeRecipeResultScope } from "./creative-recipe-results";
import { CREATIVE_RECIPE_LIMITS, createCreativeRecipe, preflightCreativeRecipe, runCreativeRecipe, type CreativeRecipe, type CreativeRecipeAsset, type CreativeRecipeStep } from "./creative-recipes";
import type { CreativeGenerationCandidate } from "./creative-generation";

// 픽셀 할당·디코드를 하지 않는 보존/실행 계약 fixture다. 실제 이미지 검증은 생성 어댑터 통합에서 검사한다.
const url = (id: number) => "data:image/png;base64," + btoa("bounded-memory-fixture-" + id);
const scope = (id = "a", projectId = "project"): CreativeRecipeResultScope => ({ owner: { kind: "account", id }, projectId });
const source: CreativeRecipeAsset = { id: "source", name: "source.png", dataUrl: url(0), width: 1, height: 1 };
const candidate = (id = 1, width = 1024, height = 1024): CreativeGenerationCandidate => ({
  id: "candidate-" + id, ordinal: 1, dataUrl: url(id), width, height, name: "original.png", prompt: "fixture prompt", provider: "images.example.test", model: "observed-model",
});
const originalStep = (value = candidate()): CreativeRecipeStep => ({ assetId: "source", nodeId: "ai", nodeKind: "ai-image", status: "completed", image: value, candidate: value });
const cancelled: CreativeRecipeStep = { assetId: "source", nodeId: "cancelled", nodeKind: "output", status: "cancelled" };
const graph: CreativeRecipe = { version: 1, name: "보존 예산", nodes: [
  { id: "source", kind: "input" }, { id: "ai", kind: "ai-image", input: "source", routeId: "route", prompt: "fixture prompt" }, { id: "out", kind: "output", input: "ai" },
] };
function buffer() { return createCreativeRecipeResultBuffer({ listenBeforeUnload: () => () => undefined }); }

describe("화면 수명과 분리한 그래프 결과 보존", () => {
  it("토큰 없는 계정·프로젝트 범위에서 원본·출처를 보존하고 다른 범위와 분리한다", () => {
    const store = buffer(); const lease = store.begin(scope(), "fixture recipe", 1); const received = candidate();
    lease.remember(originalStep(received)); lease.release();
    expect(store.read(scope())[0]).toMatchObject({ candidate: received, owner: { kind: "account", id: "a" }, projectId: "project" });
    expect(Object.keys(store.read(scope())[0]?.owner ?? {})).toEqual(["kind", "id"]);
    expect(store.read(scope("b"))).toEqual([]); expect(store.read(scope("a", "other"))).toEqual([]);
    expect(store.read({ owner: { kind: "account", id: "a" }, projectId: "project" })).toHaveLength(1);
    store.clearInactive(scope("b")); expect(store.read(scope())).toHaveLength(1);
    store.clearInactive(scope()); expect(store.read(scope())).toEqual([]);
  });

  it("화면 정리로 진행 중인 예약을 해제하지 않고 늦은 원본까지 원래 범위에 보관한다", () => {
    const store = buffer(); const lease = store.begin(scope(), "pending", 1);
    store.clearInactive();
    expect(() => store.begin(scope("b"), "other", 1)).toThrow(expect.objectContaining({ code: "run-active" }));
    lease.remember({ ...originalStep(), status: "cancelled" });
    expect(store.read(scope("b"))).toEqual([]); expect(store.isRunning()).toBe(true);
    lease.release(); expect(store.isRunning()).toBe(false);
    expect(store.read(scope())[0]?.candidate?.model).toBe("observed-model");
    expect(() => store.begin(scope("b"), "other", 1).release()).not.toThrow();
  });

  it("후보·출력 별칭·재실행의 같은 이미지 바이트는 한 번만 세고 최대 픽셀을 사용한다", () => {
    const store = buffer(); const received = candidate(1, 1024, 1024);
    const first = store.begin(scope(), "first", 3);
    first.remember(originalStep(received));
    first.remember({ ...cancelled, status: "completed", image: received });
    first.remember(originalStep({ ...received, width: 2048 })); first.release();
    const second = store.begin(scope(), "second", 1); second.remember(originalStep(received)); second.release();
    const capacity = store.capacity(scope(), 1);
    expect(capacity.retainedImages).toHaveLength(1); expect(capacity.retainedCharacters).toBe(received.dataUrl.length);
    expect(capacity.retainedPixels).toBe(2048 * 1024);
  });

  it("문자·단계 상한보다 작은 1024² 후보를 재실행해도 누적 픽셀이 다음 유료 요청을 막는다", async () => {
    const store = buffer(); let sequence = 0; const generate = vi.fn(async () => {
      const result = candidate(++sequence); return { status: "completed" as const, candidates: [result] };
    });
    const execute = async () => {
      const lease = store.begin(scope(), graph.name, graph.nodes.length);
      try { return await runCreativeRecipe(graph, [source], { ...lease.retention, transform: async (image) => image, generate, onProgress: (step) => lease.remember(step) }); }
      finally { lease.release(); }
    };
    for (let index = 0; index < 15; index += 1) expect((await execute()).failed).toBe(false);
    await expect(execute()).rejects.toMatchObject({ code: "budget" });
    expect(generate).toHaveBeenCalledTimes(15);
    expect(store.read(scope()).filter((step) => step.candidate)).toHaveLength(15);
    const capacity = store.capacity(scope(), 3);
    expect(capacity.retainedPixels).toBe(15 * 1024 * 1024 + 1);
    expect(capacity.retainedCharacters).toBeLessThan(2048); expect(store.read(scope()).length).toBeLessThan(CREATIVE_RECIPE_RESULT_LIMITS.steps);
    store.clearInactive(scope()); expect((await execute()).failed).toBe(false); expect(generate).toHaveBeenCalledTimes(16);
  });

  it("이미 받은 과대 원본을 보존한 뒤에는 자기 범위와 전역 예산 모두 새 요청을 차단한다", async () => {
    const store = buffer(); const received = candidate(1, 8192, 4096); const lease = store.begin(scope(), graph.name, 3);
    const report = await runCreativeRecipe(graph, [source], { ...lease.retention, transform: async (image) => image,
      generate: async (_image, _node, retain) => { retain(received); return { status: "completed", candidates: [received] }; },
      onProgress: (step) => lease.remember(step),
    }); lease.release();
    expect(report.failed).toBe(true); expect(store.read(scope()).find((step) => step.candidate)?.candidate).toEqual(received);
    expect(() => store.capacity(scope(), 3)).toThrow(expect.objectContaining({ code: "budget" }));
    expect(() => store.capacity(scope("b"), 3)).toThrow(expect.objectContaining({ code: "budget" }));
    store.clearInactive(scope()); expect(() => preflightCreativeRecipe(graph, [source], store.capacity(scope("b"), 3))).not.toThrow();
  });

  it("전역 고유 이미지 예산이 여러 프로젝트에 걸쳐 누적되고 해당 범위 정리로 회복된다", () => {
    const store = buffer();
    for (let index = 1; index <= 2; index += 1) {
      const lease = store.begin(scope("a", "project-" + index), "received", 1);
      lease.remember(originalStep(candidate(index, 4096, 4096))); lease.release();
    }
    const limited = store.capacity(scope("b"), 2);
    expect(limited.retainedLimits?.pixels).toBe(0);
    expect(() => preflightCreativeRecipe(createCreativeRecipe(), [source], limited)).toThrow(expect.objectContaining({ code: "budget" }));
    store.clearInactive(scope("a", "project-1"));
    expect(() => preflightCreativeRecipe(graph, [source], store.capacity(scope("b"), 3))).not.toThrow();
    expect(store.read(scope("a", "project-2"))).toHaveLength(1);
  });

  it("전역·개별 단계 수와 범위 수를 시작 전에 제한하고 빈 범위를 정리한다", () => {
    const store = buffer();
    for (const id of ["a", "b"]) {
      const lease = store.begin(scope(id), "many outputs", 256);
      for (let index = 0; index < 256; index += 1) lease.remember({ ...cancelled, nodeId: "out-" + index });
      lease.release();
    }
    expect(() => store.capacity(scope(), 1)).toThrow(expect.objectContaining({ code: "budget" }));
    expect(() => store.capacity(scope("c"), 1)).toThrow(expect.objectContaining({ code: "budget" }));
    store.clearInactive(scope()); expect(() => store.capacity(scope("c"), 1)).not.toThrow();
    store.clearInactive();
    for (let index = 0; index < 8; index += 1) { const lease = store.begin(scope(String(index)), "small", 1); lease.remember(cancelled); lease.release(); }
    expect(() => store.capacity(scope("ninth"), 1)).toThrow(expect.objectContaining({ code: "budget" }));
    store.clearInactive(scope("0")); expect(() => store.begin(scope("ninth"), "empty", 1).release()).not.toThrow();
    expect(() => store.begin(scope("tenth"), "empty", 1).release()).not.toThrow();
  });

  it("종료된 게스트 세대의 늦은 응답은 새 게스트에게 넘기거나 정리 뒤 다시 남기지 않는다", () => {
    const store = buffer(); const guest: CreativeRecipeResultScope = { owner: { kind: "guest", epoch: 1 }, projectId: "local" };
    const lease = store.begin(guest, "guest", 1); store.expireGuests({ kind: "guest", epoch: 2 });
    lease.remember(originalStep()); lease.release();
    expect(store.read(guest)).toEqual([]); expect(store.isRunning()).toBe(false);
    const account = store.begin(scope(), "account", 1); account.remember(originalStep()); account.release();
    store.expireGuests({ kind: "guest", epoch: 3 }); expect(store.read(scope())).toHaveLength(1);
  });

  it("원본이 남은 동안 화면과 별개로 종료 보호를 유지하고 마지막 정리에서 해제한다", () => {
    const stop = vi.fn(); const listen = vi.fn(() => stop); const store = createCreativeRecipeResultBuffer({ listenBeforeUnload: listen });
    const lease = store.begin(scope(), "first", 1); expect(listen).not.toHaveBeenCalled();
    lease.remember(originalStep()); lease.release(); expect(listen).toHaveBeenCalledOnce(); expect(stop).not.toHaveBeenCalled();
    store.clearInactive(scope("other")); expect(stop).not.toHaveBeenCalled();
    store.clearInactive(scope()); expect(stop).toHaveBeenCalledOnce();
    expect(CREATIVE_RECIPE_RESULT_LIMITS.globalCharacters).toBeGreaterThan(CREATIVE_RECIPE_LIMITS.retainedCharacters);
  });
});
