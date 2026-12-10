import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import { runCreativeRecipeWithGeneration, creativeRecipeImageRoutes } from "./creative-recipe-generation";
import { CREATIVE_RECIPE_LIMITS, type CreativeRecipe, type CreativeRecipeAsset, type CreativeRecipeExecutor } from "./creative-recipes";
import { addCreativeAsset, emptyCreativeWorkspace, parseCreativeWorkspace } from "./creative-workspace-model";

const state = vi.hoisted(() => ({
  json: vi.fn(), routes: [] as UserAiResolvedConnection[], current: true,
  width: 1, height: 1,
  authListeners: new Set<() => void>(), settingsListeners: new Set<() => void>(),
  snapshot: { revision: 7, configuration: { version: 1 as const, connections: [], assignments: { text: null, image: null, inference: null, "three-d": null } } },
}));
vi.mock("@/shared/ai/user-ai-transport", () => ({ userAiJson: state.json }));
vi.mock("@/shared/ai/user-ai-store", () => ({
  getUserAiSnapshot: () => state.snapshot,
  subscribeUserAi: (listener: () => void) => { state.settingsListeners.add(listener); return () => state.settingsListeners.delete(listener); },
}));
vi.mock("../../ai/studio-ai-personal-image-route", () => ({ studioPersonalImageRoutes: () => state.routes }));
vi.mock("../../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ userId: "owner", authGeneration: 1, sessionToken: null }),
  studioComicAuthScopeIsCurrent: () => state.current,
  abortOnStudioComicAuthScopeChange: (_owner: unknown, controller: AbortController) => {
    const check = () => { if (!state.current) controller.abort(); }; state.authListeners.add(check); check();
    return () => state.authListeners.delete(check);
  },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("../../ai/studio-ai-error-i18n", () => ({ aiErrorText: (_key: string, value: unknown, fallback?: string) => fallback ?? String(value) }));

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6xkAAAAASUVORK5CYII=";
const DATA = "data:image/png;base64," + PNG;
const route: UserAiResolvedConnection = {
  id: "connection", routeId: "image-route", label: "이미지 연결", apiKeyProfileId: "fixture-key", modelProfileId: "image-model",
  baseUrl: "https://images.example.test/v1", apiKey: "fixture-only", imageModel: "gpt-image-1", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
  costPolicy: "user-funded-byok", enabled: true, paidAutoUse: true,
};
const source = (id = "source"): CreativeRecipeAsset => ({ id, name: id + ".png", width: 1, height: 1, dataUrl: DATA });
const ai = (id = "ai", input = "in", routeId = route.routeId) => ({ id, kind: "ai-image" as const, input, routeId, prompt: "입력 구도를 참고해 비 갠 골목을 그려 주세요" });
const graph = (nodes: CreativeRecipe["nodes"] = [{ id: "in", kind: "input" }, ai(), { id: "out", kind: "output", input: "ai" }]): CreativeRecipe => ({ version: 1, name: "AI 그래프 fixture", nodes });
const transform: CreativeRecipeExecutor["transform"] = async (image) => ({ ...image });
class FixtureImage {
  naturalWidth = state.width; naturalHeight = state.height;
  onload: (() => void) | null = null; onerror: (() => void) | null = null;
  set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
}
beforeEach(() => {
  state.json.mockReset().mockResolvedValue({ data: [{ b64_json: PNG }], model: "observed-model" });
  state.routes = [{ ...route }]; state.current = true; state.width = 1; state.height = 1;
  state.snapshot = { ...state.snapshot, revision: 7 }; state.authListeners.clear(); state.settingsListeners.clear();
  vi.stubGlobal("Image", FixtureImage);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("그래프의 기존 생성·전송 경계 재사용", () => {
  it("공유 AI 조상은 실제 생성 경로로 한 번만 요청하며 이미지·출처가 보드 계약으로 왕복한다", async () => {
    const value = graph([{ id: "in", kind: "input" }, ai(), { id: "first", kind: "output", input: "ai" }, { id: "second", kind: "output", input: "ai" }]);
    const report = await runCreativeRecipeWithGeneration(value, [source()], { transform });
    expect(report).toMatchObject({ failed: false, cancelled: false }); expect(state.json).toHaveBeenCalledOnce();
    const call = state.json.mock.calls[0]; const form: unknown = call?.[2];
    expect(call?.slice(0, 2)).toEqual(["image", "/images/edits"]); expect(call?.[3]).toMatchObject({ revision: 7, connectionId: route.id });
    expect(form).toBeInstanceOf(FormData);
    if (!(form instanceof FormData)) throw new Error("참조 폼 누락");
    expect(form.get("model")).toBe("gpt-image-1"); expect(form.get("n")).toBe("1"); expect(form.get("size")).toBe("1024x1024");
    expect(form.getAll("image[]")).toHaveLength(1); expect(String(form.get("prompt"))).toContain(ai().prompt);
    const step = report.steps.find((item) => item.nodeId === "ai");
    expect(step?.candidate).toMatchObject({ dataUrl: DATA, provider: "images.example.test", model: "observed-model", comparison: { routeId: route.routeId, requestedModel: "gpt-image-1", routeLabel: route.label } });
    if (!step?.image) throw new Error("생성 이미지 누락");
    const board = addCreativeAsset(emptyCreativeWorkspace(), step.image);
    expect(parseCreativeWorkspace(board).assets[0]).toMatchObject({ dataUrl: DATA, prompt: ai().prompt, provider: "images.example.test", model: "observed-model" });
    expect(report.steps.filter((item) => item.nodeKind === "output")).toHaveLength(2);
    expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });

  it("연결되지 않은 AI는 모델 설정을 요구하거나 요청하지 않는다", async () => {
    state.routes = [];
    const report = await runCreativeRecipeWithGeneration(graph([{ id: "in", kind: "input" }, ai(), { id: "out", kind: "output", input: "in" }]), [source()], { transform });
    expect(report.failed).toBe(false); expect(state.json).not.toHaveBeenCalled(); expect(report.steps.map((step) => step.nodeId)).toEqual(["in", "out"]);
  });

  it("실행 전에 중단된 요청은 모든 단계를 취소로 보고하고 설정 검사·전송을 시작하지 않는다", async () => {
    const controller = new AbortController(); controller.abort(); state.routes = [];
    const report = await runCreativeRecipeWithGeneration(graph(), [source()], { transform, signal: controller.signal });
    expect(report.cancelled).toBe(true); expect(report.steps.every((step) => step.status === "cancelled")).toBe(true);
    expect(state.json).not.toHaveBeenCalled(); expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });

  it("뒤쪽 노드의 경로가 잘못되면 앞 노드도 유료 요청하지 않는다", async () => {
    state.routes.push({ ...route, routeId: "bad-route", imageEditPath: "https://other.example.test/images" });
    const value = graph([{ id: "in", kind: "input" }, ai(), ai("later", "ai", "bad-route"), { id: "out", kind: "output", input: "later" }]);
    await expect(runCreativeRecipeWithGeneration(value, [source()], { transform })).rejects.toThrow();
    expect(state.json).not.toHaveBeenCalled(); expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });

  it.each(["dall-e-3", "unverified-image-model"])("참조 지원이 확인되지 않은 %s는 다른 모델로 우회하지 않는다", async (model) => {
    state.routes = [{ ...route, imageModel: model }];
    expect(creativeRecipeImageRoutes()).toEqual([]);
    await expect(runCreativeRecipeWithGeneration(graph(), [source()], { transform })).rejects.toMatchObject({ code: "ai-unavailable" });
    expect(state.json).not.toHaveBeenCalled();
  });

  it("OpenRouter 이미지 전송 보호를 첫 요청 전에 그대로 적용한다", async () => {
    state.routes = [{ ...route, baseUrl: "https://openrouter.ai/api/v1" }];
    await expect(runCreativeRecipeWithGeneration(graph(), [source()], { transform })).rejects.toThrow();
    expect(state.json).not.toHaveBeenCalled();
  });

  it.each(["settings", "auth", "auth-without-event"])("선행 비동기 로컬 변환 중 %s 변경은 새 유료 요청을 막는다", async (change) => {
    const value = graph([{ id: "in", kind: "input" }, { id: "local", kind: "transform", input: "in", operation: { kind: "flip", axis: "horizontal" } }, ai("ai", "local"), { id: "out", kind: "output", input: "ai" }]);
    const report = await runCreativeRecipeWithGeneration(value, [source()], { transform: async (image) => {
      await Promise.resolve();
      if (change === "settings") { state.snapshot = { ...state.snapshot, revision: 8 }; for (const notify of [...state.settingsListeners]) notify(); }
      else { state.current = false; if (change === "auth") for (const notify of [...state.authListeners]) notify(); }
      return { ...image };
    } });
    expect(report.cancelled).toBe(true); expect(state.json).not.toHaveBeenCalled();
    expect(report.steps.find((step) => step.nodeId === "local")?.status).toBe("cancelled");
    expect(report.steps.find((step) => step.nodeId === "ai")?.status).toBe("cancelled");
  });

  it.each(["settings", "auth", "stop"])("첫 후보 수신 뒤 %s 변경은 후보를 보존하고 다음 유료 노드를 중단한다", async (change) => {
    const controller = new AbortController();
    const value = graph([{ id: "in", kind: "input" }, ai(), ai("later", "ai"), { id: "out", kind: "output", input: "later" }]);
    const report = await runCreativeRecipeWithGeneration(value, [source()], { transform, signal: controller.signal, onProgress: (step) => {
      if (step.nodeId !== "ai" || !step.candidate) return;
      if (change === "settings") { state.snapshot = { ...state.snapshot, revision: 8 }; for (const notify of [...state.settingsListeners]) notify(); }
      if (change === "auth") { state.current = false; for (const notify of [...state.authListeners]) notify(); }
      if (change === "stop") controller.abort();
    } });
    expect(report.cancelled).toBe(true); expect(state.json).toHaveBeenCalledOnce();
    expect(report.steps.find((step) => step.nodeId === "ai")?.candidate).toMatchObject({ dataUrl: DATA, model: "observed-model" });
    expect(report.steps.find((step) => step.nodeId === "later")?.status).toBe("cancelled");
  });

  it("서버 오류에는 재시도나 다음 노드 요청 없이 실패를 보고한다", async () => {
    state.json.mockRejectedValue(new Error("provider unavailable"));
    const value = graph([{ id: "in", kind: "input" }, ai(), { id: "first", kind: "output", input: "ai" }, ai("other"), { id: "out", kind: "output", input: "other" }]);
    const report = await runCreativeRecipeWithGeneration(value, [source()], { transform });
    expect(state.json).toHaveBeenCalledOnce(); expect(report.failed).toBe(true);
    expect(report.steps.find((step) => step.nodeId === "other")?.status).toBe("blocked");
  });

  it("생성 원본이 그래프 한도를 넘으면 요청 모델·응답 모델을 유지한 다운로드 후보로 남는다", async () => {
    let decoded = 0;
    vi.stubGlobal("Image", class extends FixtureImage {
      constructor() { super(); if (++decoded > 1) { this.naturalWidth = 4096; this.naturalHeight = 2048; } }
    });
    const report = await runCreativeRecipeWithGeneration(graph(), [source()], { transform });
    expect(state.json).toHaveBeenCalledOnce();
    expect(report.steps.find((step) => step.nodeId === "ai")).toMatchObject({ status: "failed", error: "invalid-result", candidate: { width: 4096, height: 2048, dataUrl: DATA, model: "observed-model", comparison: { requestedModel: "gpt-image-1" } } });
    expect(report.steps.find((step) => step.nodeId === "out")?.status).toBe("blocked");
  });

  it("이미 보존한 결과 때문에 다음 원본의 최대 용량을 확보하지 못하면 전송하지 않는다", async () => {
    await expect(runCreativeRecipeWithGeneration(graph(), [source()], { transform,
      retainedCharacters: CREATIVE_RECIPE_LIMITS.retainedCharacters - CREATIVE_RECIPE_LIMITS.generatedCharacters,
    })).rejects.toMatchObject({ code: "budget" });
    expect(state.json).not.toHaveBeenCalled();
  });

  it("이전 실행의 픽셀과 전역 잔여 한도가 어댑터를 지나 실제 전송 전 검사에 반영된다", async () => {
    await expect(runCreativeRecipeWithGeneration(graph(), [source()], { transform,
      retainedPixels: CREATIVE_RECIPE_LIMITS.retainedPixels,
    })).rejects.toMatchObject({ code: "budget" });
    await expect(runCreativeRecipeWithGeneration(graph(), [source()], { transform,
      retainedLimits: { characters: CREATIVE_RECIPE_LIMITS.retainedCharacters, pixels: 1024 * 1024 },
    })).rejects.toMatchObject({ code: "budget" });
    expect(state.json).not.toHaveBeenCalled();
    expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });
});
