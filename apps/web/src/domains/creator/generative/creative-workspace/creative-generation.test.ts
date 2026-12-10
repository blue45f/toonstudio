import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import type { StudioAiResolvedImageReference } from "../../ai/studio-ai-reference-images";
import * as referenceImages from "../../ai/studio-ai-reference-images";

import {
  CREATIVE_PROMPT_LIMIT, compareCreativeCandidates, creativeCandidateFitsBoard, creativeImageCapabilities, decodeCreativeImage, generateCreativeCandidates, readCreativeReferenceFile,
  type CreativeComparisonRequest, type CreativeComparisonRoute, type CreativeGenerationCandidate, type CreativeGenerationRequest,
} from "./creative-generation";
import { addCreativeAsset, CREATIVE_GENERATION_METADATA_LIMITS, CREATIVE_LIMITS, emptyCreativeWorkspace, parseCreativeWorkspace } from "./creative-workspace-model";

const state = vi.hoisted(() => ({
  json: vi.fn(),
  routes: [] as UserAiResolvedConnection[],
  current: true,
  authListeners: new Set<() => void>(),
  settingsListeners: new Set<() => void>(),
  imageWidth: 640,
  imageHeight: 480,
  imageLoads: [] as string[],
  snapshot: {
    revision: 7,
    configuration: { version: 1 as const, connections: [], assignments: { text: null, image: null, inference: null, "three-d": null } },
  },
}));
vi.mock("@/shared/ai/user-ai-transport", () => ({ userAiJson: state.json }));
vi.mock("@/shared/ai/user-ai-store", () => ({
  getUserAiSnapshot: () => state.snapshot,
  subscribeUserAi: (listener: () => void) => { state.settingsListeners.add(listener); return () => state.settingsListeners.delete(listener); },
}));
vi.mock("../../ai/studio-ai-personal-image-route", () => ({ studioPersonalImageRoutes: () => state.routes }));
vi.mock("../../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ userId: "owner-a", authGeneration: 1, sessionToken: null }),
  studioComicAuthScopeIsCurrent: () => state.current,
  abortOnStudioComicAuthScopeChange: (_scope: unknown, controller: AbortController) => {
    const check = () => { if (!state.current) controller.abort(); };
    state.authListeners.add(check); check();
    return () => state.authListeners.delete(check);
  },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("../../ai/studio-ai-error-i18n", () => ({
  aiErrorText: (_key: string, value: unknown, fallback?: string) => fallback ?? String(value),
}));

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6xkAAAAASUVORK5CYII=";
const DATA_URL = "data:image/png;base64," + PNG;
const route: UserAiResolvedConnection = {
  id: "image-connection", routeId: "image-route", label: "이미지 연결",
  apiKeyProfileId: "test-key-id", modelProfileId: "test-model-id",
  baseUrl: "https://images.example.test/v1", apiKey: "fixture-only", imageModel: "gpt-image-1", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
  costPolicy: "user-funded-byok", enabled: true, paidAutoUse: true,
};
const request: CreativeGenerationRequest = { routeId: route.routeId, prompt: "비가 갠 골목", count: 1, aspect: "square", references: [] };
const response = () => ({ data: [{ b64_json: PNG }], model: "returned-image-model" });
function reference(id: string, role: StudioAiResolvedImageReference["role"]): StudioAiResolvedImageReference {
  return { referenceId: id, role, dataUrl: DATA_URL, label: id };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("not initialized"); };
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
class DecodableImage {
  naturalWidth = state.imageWidth;
  naturalHeight = state.imageHeight;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(value: string) { if (value) { state.imageLoads.push(value); queueMicrotask(() => this.onload?.()); } }
}

beforeEach(() => {
  state.json.mockReset().mockResolvedValue(response());
  state.routes = [{ ...route }];
  state.current = true;
  state.imageWidth = 640; state.imageHeight = 480;
  state.imageLoads = [];
  state.snapshot = { ...state.snapshot, revision: 7 };
  state.authListeners.clear(); state.settingsListeners.clear();
  vi.stubGlobal("Image", DecodableImage);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("생성 후보의 실제 전송 경계", () => {
  it("보관함과 같은 24,000자 경계를 사용하고 초과 지시문은 전송하지 않는다", async () => {
    expect(CREATIVE_PROMPT_LIMIT).toBe(CREATIVE_LIMITS.promptCharacters);
    const prompt = "가".repeat(CREATIVE_PROMPT_LIMIT);
    expect((await generateCreativeCandidates({ ...request, prompt })).status).toBe("completed");
    expect(state.json.mock.calls[0]?.[2]).toMatchObject({ prompt });
    expect((await generateCreativeCandidates({ ...request, prompt: prompt + "나" })).status).toBe("failed");
    expect(state.json).toHaveBeenCalledTimes(1);
  });

  it("과금 후 도착한 큰 원본은 보존하고 보관함 저장 한도만 별도로 판정한다", async () => {
    state.imageWidth = 4096; state.imageHeight = 2048;
    const outcome = await generateCreativeCandidates(request);
    expect(outcome.status).toBe("completed");
    expect(outcome.candidates[0]).toMatchObject({ width: 4096, height: 2048, dataUrl: DATA_URL });
    expect(creativeCandidateFitsBoard(outcome.candidates[0]!)).toBe(false);
    expect(state.json).toHaveBeenCalledTimes(1);
    expect(creativeCandidateFitsBoard({ width: 2048, height: 2048 })).toBe(true);
    expect(creativeCandidateFitsBoard({ width: CREATIVE_LIMITS.imageEdge + 1, height: 1 })).toBe(false);
    expect(creativeCandidateFitsBoard({ width: 0, height: 1 })).toBe(false);
  });

  it("현재 허용된 경로와 revision을 고정하고 실제 디코딩 크기를 반환한다", async () => {
    const outcome = await generateCreativeCandidates(request);
    expect(outcome.status).toBe("completed");
    expect(state.json).toHaveBeenCalledTimes(1);
    expect(state.json).toHaveBeenCalledWith("image", "/images/generations",
      { model: "gpt-image-1", prompt: request.prompt, n: 1, size: "1024x1024" },
      expect.objectContaining({ connection: route, connectionId: route.id, revision: 7, signal: expect.any(AbortSignal) }));
    expect(outcome.candidates[0]).toMatchObject({
      width: 640, height: 480, provider: "images.example.test", model: "returned-image-model", dataUrl: DATA_URL,
    });
    expect(JSON.stringify(outcome)).not.toContain("fixture-only");
    expect(state.authListeners.size).toBe(0);
    expect(state.settingsListeners.size).toBe(0);
  });

  it("후보를 순서대로 한 개씩 생성하고 앞 요청이 끝나기 전에 다음 요청을 보내지 않는다", async () => {
    const first = deferred<ReturnType<typeof response>>();
    state.json.mockReset().mockReturnValueOnce(first.promise).mockResolvedValue(response());
    const received: number[] = [];
    const pending = generateCreativeCandidates({ ...request, count: 3 }, { onCandidate: candidate => received.push(candidate.ordinal) });
    await vi.waitFor(() => expect(state.json).toHaveBeenCalledTimes(1));
    expect(received).toEqual([]);
    first.resolve(response());
    const outcome = await pending;
    expect(state.json).toHaveBeenCalledTimes(3);
    expect(received).toEqual([1, 2, 3]);
    expect(new Set(outcome.candidates.map(item => item.id)).size).toBe(3);
  });

  it("중간 실패 때 이미 완성한 후보를 남기고 남은 후보나 다른 경로를 호출하지 않는다", async () => {
    state.routes.push({ ...route, id: "second", routeId: "second-route" });
    state.json.mockReset().mockResolvedValueOnce(response()).mockRejectedValueOnce(new Error("provider timeout"));
    const outcome = await generateCreativeCandidates({ ...request, count: 4 });
    expect(outcome).toMatchObject({ status: "failed", error: "provider timeout" });
    expect(outcome.candidates).toHaveLength(1);
    expect(state.json).toHaveBeenCalledTimes(2);
    expect(state.json.mock.calls.every(call => call[3].connection.routeId === route.routeId)).toBe(true);
  });

  it("개인정보·비용 가드 오류를 그대로 유지하고 재시도하지 않는다", async () => {
    state.json.mockRejectedValue(new Error("privacy-blocked"));
    const outcome = await generateCreativeCandidates({ ...request, count: 4 });
    expect(outcome).toMatchObject({ status: "failed", error: "privacy-blocked", candidates: [] });
    expect(state.json).toHaveBeenCalledTimes(1);
  });

  it.each([0, 5, 1.5])("후보 수 %s를 전송 전에 거절한다", async count => {
    expect((await generateCreativeCandidates({ ...request, count })).status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
  });

  it("없는 경로·빈 프롬프트·미지원 시드를 전송 전에 거절한다", async () => {
    for (const invalid of [{ ...request, routeId: "missing" }, { ...request, prompt: " " }, { ...request, seed: 42 }]) {
      expect((await generateCreativeCandidates(invalid)).status).toBe("failed");
    }
    expect(state.json).not.toHaveBeenCalled();
  });

  it("확인하지 않은 모델에 크기·시드·참조 지원을 만들지 않는다", async () => {
    expect(creativeImageCapabilities("custom-image")).toEqual({ referenceLimit: 0, sizes: {}, seed: false });
    state.routes = [{ ...route, imageModel: "custom-image" }];
    expect((await generateCreativeCandidates(request)).status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
    expect((await generateCreativeCandidates({ ...request, aspect: "auto" })).status).toBe("completed");
    expect(state.json.mock.calls[0]?.[2]).not.toHaveProperty("size");
    expect(state.json.mock.calls[0]?.[2]).not.toHaveProperty("seed");
  });

  it("GPT 이미지의 실제 세로 크기를 보내고 DALL-E 비율과 구분한다", async () => {
    await generateCreativeCandidates({ ...request, aspect: "portrait" });
    expect(state.json.mock.calls[0]?.[2]).toMatchObject({ size: "1024x1536" });
    expect(creativeImageCapabilities("dall-e-3").sizes.portrait).toBe("1024x1792");
    expect(creativeImageCapabilities("dall-e-2").sizes.portrait).toBeUndefined();
  });
});

describe("참조 이미지 보존과 검증", () => {
  it("역할과 첨부 순서를 일치시키고 원본을 바꾸지 않는다", async () => {
    const references = [reference("style", "style"), reference("method", "method"), reference("character", "character")];
    const original = structuredClone(references);
    const outcome = await generateCreativeCandidates({ ...request, references });
    expect(outcome.status).toBe("completed");
    expect(state.json.mock.calls[0]?.[1]).toBe("/images/edits");
    const form = state.json.mock.calls[0]?.[2];
    expect(form).toBeInstanceOf(FormData);
    expect(form.getAll("image[]")).toHaveLength(3);
    const prompt = String(form.get("prompt"));
    const bindings = JSON.parse(prompt.split("\n\n")[2] ?? "{}").bindings;
    expect(bindings.map((item: { role: string }) => item.role)).toEqual(["character", "method", "style"]);
    expect(form.get("size")).toBe("1024x1024");
    expect(form.has("response_format")).toBe(false);
    expect(references).toEqual(original);
  });

  it("중복 참조를 조용히 누락하거나 무참조 생성으로 바꾸지 않는다", async () => {
    const duplicate = reference("one", "style");
    const outcome = await generateCreativeCandidates({ ...request, references: [duplicate, { ...duplicate, referenceId: "two" }] });
    expect(outcome.status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
  });

  it("참조의 실제 형식 오류를 유료 요청 전에 차단한다", async () => {
    const outcome = await generateCreativeCandidates({
      ...request, references: [{ ...reference("invalid", "style"), dataUrl: "data:image/png;base64,PHN2Zz48L3N2Zz4=" }],
    });
    expect(outcome.status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
  });

  it("모델이 다중 참조를 지원하지 않으면 무참조 요청으로 후퇴하지 않는다", async () => {
    state.routes = [{ ...route, imageModel: "dall-e-3" }];
    const outcome = await generateCreativeCandidates({ ...request, references: [reference("style", "style")] });
    expect(outcome.status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
  });

  it("SVG 업로드와 깨진 응답을 이미지처럼 처리하지 않는다", async () => {
    await expect(readCreativeReferenceFile(new File(["<svg/>"], "image.svg", { type: "image/svg+xml" }))).rejects.toThrow();
    await expect(decodeCreativeImage("data:image/png;base64,PHN2Zz48L3N2Zz4=")).rejects.toThrow();
    state.json.mockResolvedValue({ data: [{ b64_json: "PHN2Zz48L3N2Zz4=" }] });
    const outcome = await generateCreativeCandidates(request);
    expect(outcome.status).toBe("failed");
    expect(outcome.candidates).toEqual([]);
  });
});

describe("취소와 계정 경계", () => {
  it("첫 후보 이후 취소하면 결과는 보존하고 두 번째 요청은 보내지 않는다", async () => {
    const controller = new AbortController();
    const outcome = await generateCreativeCandidates({ ...request, count: 4 }, {
      signal: controller.signal, onCandidate: () => controller.abort(),
    });
    expect(outcome.status).toBe("cancelled");
    expect(outcome.candidates).toHaveLength(1);
    expect(state.json).toHaveBeenCalledTimes(1);
  });

  it("취소한 요청의 늦은 응답은 후보에 넣지 않는다", async () => {
    const waiting = deferred<ReturnType<typeof response>>();
    state.json.mockReturnValue(waiting.promise);
    const controller = new AbortController();
    const onCandidate = vi.fn();
    const pending = generateCreativeCandidates(request, { signal: controller.signal, onCandidate });
    await vi.waitFor(() => expect(state.json).toHaveBeenCalledTimes(1));
    controller.abort(); waiting.resolve(response());
    expect(await pending).toMatchObject({ status: "cancelled", candidates: [] });
    expect(onCandidate).not.toHaveBeenCalled();
  });

  it.each(["account", "settings"])("%s 변경 시 이전 요청을 취소하고 늦은 결과를 폐기한다", async changed => {
    const waiting = deferred<ReturnType<typeof response>>();
    state.json.mockReturnValue(waiting.promise);
    const onCandidate = vi.fn();
    const pending = generateCreativeCandidates(request, { onCandidate });
    await vi.waitFor(() => expect(state.json).toHaveBeenCalledTimes(1));
    if (changed === "account") { state.current = false; state.authListeners.forEach(listener => listener()); }
    else { state.snapshot = { ...state.snapshot, revision: 8 }; state.settingsListeners.forEach(listener => listener()); }
    expect(state.json.mock.calls[0]?.[3].signal.aborted).toBe(true);
    waiting.resolve(response());
    expect(await pending).toMatchObject({ status: "cancelled", candidates: [] });
    expect(onCandidate).not.toHaveBeenCalled();
  });

  it("처음부터 취소됐으면 전송하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    expect(await generateCreativeCandidates(request, { signal: controller.signal })).toMatchObject({ status: "cancelled", candidates: [] });
    expect(state.json).not.toHaveBeenCalled();
  });
});

function comparisonRequest(count = 3): CreativeComparisonRequest {
  state.routes = Array.from({ length: count }, (_, index) => ({
    ...route, id: `connection-${index + 1}`, routeId: `route-${index + 1}`, label: `비교 모델 ${index + 1}`,
    baseUrl: `https://model-${index + 1}.example.test/v1`,
  }));
  return { routeIds: state.routes.map(item => item.routeId), prompt: request.prompt, aspect: request.aspect, references: [] };
}

describe("명시적으로 선택한 모델 비교", () => {
  it("선택한 순서대로 모델당 한 번만 전송하고 실제 후보와 경로별 상태를 반환한다", async () => {
    const input = comparisonRequest();
    const first = deferred<ReturnType<typeof response>>();
    state.json.mockReset().mockReturnValueOnce(first.promise).mockResolvedValue(response());
    const progress: (readonly CreativeComparisonRoute[])[] = [];
    const selected = { ...input, routeIds: ["route-3", "route-1"] };
    const pending = compareCreativeCandidates(selected, { onProgress: routes => progress.push(routes) });
    await vi.waitFor(() => expect(state.json).toHaveBeenCalledTimes(1));
    expect(progress.at(-1)?.map(item => item.status)).toEqual(["running", "pending"]);
    first.resolve(response());
    const outcome = await pending;
    expect(outcome.status).toBe("completed");
    expect(state.json.mock.calls.map(call => call[3].connection.routeId)).toEqual(["route-3", "route-1"]);
    expect(state.json.mock.calls.map(call => call[2].n)).toEqual([1, 1]);
    expect(state.json.mock.calls.map(call => call[3].revision)).toEqual([7, 7]);
    expect(outcome.candidates.map(item => item.ordinal)).toEqual([1, 2]);
    expect(outcome.candidates[0]).toMatchObject({
      width: 640, height: 480, provider: "model-3.example.test", model: "returned-image-model", dataUrl: DATA_URL,
      comparison: { routeId: "route-3", routeLabel: "비교 모델 3", requestedModel: "gpt-image-1" },
    });
    expect(outcome.routes.map(item => item.status)).toEqual(["completed", "completed"]);
    expect(outcome.routes.map(item => item.candidateId)).toEqual(outcome.candidates.map(item => item.id));
    expect(progress[0]?.map(item => item.status)).toEqual(["pending", "pending"]);
    expect(JSON.stringify(outcome)).not.toContain("fixture-only");
    expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });

  it.each(["size", "references", "path", "url", "cost"])("마지막 모델의 %s 검증이 실패해도 첫 모델부터 전송하지 않는다", async issue => {
    const original = comparisonRequest();
    const input = { ...original, aspect: "portrait" as const,
      references: issue === "references" ? [reference("style", "style")] : [] };
    state.routes = state.routes.map((item, index) => index !== 2 ? item : {
      ...item,
      ...(issue === "size" ? { imageModel: "dall-e-2" } : {}),
      ...(issue === "references" ? { imageModel: "dall-e-3" } : {}),
      ...(issue === "path" ? { imageGenerationPath: "/images/../generate" } : {}),
      ...(issue === "url" ? { baseUrl: "http://images.example.test" } : {}),
      ...(issue === "cost" ? { costPolicy: "unverified" as const } : {}),
    });
    const outcome = await compareCreativeCandidates(input);
    expect(outcome.status).toBe("failed");
    expect(outcome.candidates).toEqual([]);
    expect(outcome.routes.map(item => item.status)).toEqual(["not-run", "not-run", "failed"]);
    expect(outcome.routes[2]?.error).toBeTruthy();
    expect(state.json).not.toHaveBeenCalled();
  });

  it("경로의 최소·최대 개수와 중복·없는 경로를 검증하며 다른 모델로 대체하지 않는다", async () => {
    const input = comparisonRequest(5);
    for (const routeIds of [[], ["route-1"], input.routeIds, ["route-1", "route-1"], ["route-1", "missing"]]) {
      expect((await compareCreativeCandidates({ ...input, routeIds })).status).toBe("failed");
    }
    expect(state.json).not.toHaveBeenCalled();
    const outcome = await compareCreativeCandidates({ ...input, routeIds: input.routeIds.slice(0, 4) });
    expect(outcome.status).toBe("completed");
    expect(state.json).toHaveBeenCalledTimes(4);
  });

  it("잘못된 참조 바이트나 시드는 비교에서도 전송 전에 거절한다", async () => {
    const input = comparisonRequest();
    expect((await compareCreativeCandidates({ ...input, seed: 42 })).status).toBe("failed");
    expect((await compareCreativeCandidates({ ...input, references: [
      { ...reference("bad", "style"), dataUrl: "data:image/png;base64,PHN2Zz48L3N2Zz4=" },
    ] })).status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
  });

  it("모든 참조 요청 본문과 연결을 첫 호출 전에 고정하고 원본 요청을 바꾸지 않는다", async () => {
    const configured = comparisonRequest(2);
    const references = [reference("style", "style")];
    const input = { ...configured, routeIds: [...configured.routeIds], references };
    const original = structuredClone(input);
    const outcome = await compareCreativeCandidates(input, { onCandidate: candidate => {
      if (candidate.ordinal !== 1) return;
      input.prompt = "바뀐 설명"; input.routeIds.reverse(); references[0] = reference("replacement", "character");
      state.routes = state.routes.map(item => ({ ...item, label: "바뀐 모델", imageModel: "dall-e-3", baseUrl: "https://replacement.example.test/v1" }));
    } });
    expect(outcome.status).toBe("completed");
    expect(outcome.candidates.map(item => item.prompt)).toEqual([original.prompt, original.prompt]);
    expect(state.json.mock.calls.map(call => call[3].connection.routeId)).toEqual(original.routeIds);
    for (const call of state.json.mock.calls) {
      expect(call[1]).toBe("/images/edits");
      expect(call[2]).toBeInstanceOf(FormData);
      expect(call[2].get("model")).toBe("gpt-image-1");
      expect(call[2].getAll("image[]")).toHaveLength(1);
      expect(String(call[2].get("prompt"))).toContain(original.prompt);
      expect(String(call[2].get("prompt"))).not.toContain("바뀐 설명");
    }
    expect(outcome.candidates[1]?.comparison?.routeLabel).toBe("비교 모델 2");
    expect(outcome.candidates[1]?.provider).toBe("model-2.example.test");
  });

  it.each(["transport", "image"])("두 번째 모델의 %s 실패는 기존 후보를 보존하고 나머지를 호출하지 않는다", async failure => {
    const input = comparisonRequest();
    state.json.mockReset().mockResolvedValueOnce(response());
    if (failure === "transport") state.json.mockRejectedValueOnce(new Error("privacy-blocked"));
    else state.json.mockResolvedValueOnce({ data: [{ b64_json: "PHN2Zz48L3N2Zz4=" }] });
    const outcome = await compareCreativeCandidates(input);
    expect(outcome.status).toBe("failed");
    expect(outcome.candidates).toHaveLength(1);
    expect(outcome.routes.map(item => item.status)).toEqual(["completed", "failed", "not-run"]);
    expect(state.json).toHaveBeenCalledTimes(2);
    expect(outcome.routes[1]?.error).toBeTruthy();
  });

  it.each(["cancel", "account", "settings"])("두 번째 전송 중 %s 변경은 늦은 결과와 남은 전송을 차단한다", async changed => {
    const input = comparisonRequest();
    const waiting = deferred<ReturnType<typeof response>>();
    const controller = new AbortController();
    const onCandidate = vi.fn();
    state.json.mockReset().mockResolvedValueOnce(response()).mockReturnValueOnce(waiting.promise);
    const pending = compareCreativeCandidates(input, { signal: controller.signal, onCandidate });
    await vi.waitFor(() => expect(state.json).toHaveBeenCalledTimes(2));
    if (changed === "cancel") controller.abort();
    else if (changed === "account") { state.current = false; state.authListeners.forEach(listener => listener()); }
    else { state.snapshot = { ...state.snapshot, revision: 8 }; state.settingsListeners.forEach(listener => listener()); }
    expect(state.json.mock.calls[1]?.[3].signal.aborted).toBe(true);
    waiting.resolve(response());
    const outcome = await pending;
    expect(outcome.status).toBe("cancelled");
    expect(outcome.candidates).toHaveLength(1);
    expect(outcome.routes.map(item => item.status)).toEqual(["completed", "cancelled", "not-run"]);
    expect(onCandidate).toHaveBeenCalledTimes(1);
    expect(state.json).toHaveBeenCalledTimes(2);
    expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });

  it.each(["cancel", "account", "settings"])("완료 후보와 다음 요청 사이 %s 변경도 전체 비교를 중단한다", async changed => {
    const input = comparisonRequest();
    const controller = new AbortController();
    const outcome = await compareCreativeCandidates(input, { signal: controller.signal, onCandidate: () => {
      if (changed === "cancel") controller.abort();
      else if (changed === "account") state.current = false;
      else state.snapshot = { ...state.snapshot, revision: 8 };
    } });
    expect(outcome.status).toBe("cancelled");
    expect(outcome.candidates).toHaveLength(1);
    expect(outcome.routes.map(item => item.status)).toEqual(["completed", "not-run", "not-run"]);
    expect(state.json).toHaveBeenCalledTimes(1);
  });

  it("처음부터 취소된 비교의 모든 모델은 미실행 상태로 남긴다", async () => {
    const input = comparisonRequest();
    const controller = new AbortController(); controller.abort();
    const outcome = await compareCreativeCandidates(input, { signal: controller.signal });
    expect(outcome.status).toBe("cancelled");
    expect(outcome.routes.map(item => item.status)).toEqual(["not-run", "not-run", "not-run"]);
    expect(state.json).not.toHaveBeenCalled();
  });

  it.each([
    { phase: "초기", failedCall: 1, requests: 0, statuses: ["not-run", "not-run", "not-run"] },
    { phase: "첫 전송 직전", failedCall: 2, requests: 0, statuses: ["failed", "not-run", "not-run"] },
    { phase: "첫 후보 수신 직후", failedCall: 3, requests: 1, statuses: ["completed", "not-run", "not-run"] },
    { phase: "두 번째 전송 직전", failedCall: 4, requests: 1, statuses: ["completed", "failed", "not-run"] },
    { phase: "모든 후보 수신 직후", failedCall: 7, requests: 3, statuses: ["completed", "completed", "completed"] },
  ])("$phase 진행 콜백 오류는 재호출 없이 후보를 담은 실패 결과로 반환한다", async ({ failedCall, requests, statuses }) => {
    const input = comparisonRequest(); const onCandidate = vi.fn();
    let notifications = 0;
    const onProgress = vi.fn(() => {
      notifications += 1; if (notifications === failedCall) throw new Error("observer failed");
    });
    const outcome = await compareCreativeCandidates(input, { onProgress, onCandidate });
    expect(outcome.status).toBe("failed"); expect(outcome.error).toBe("observer failed");
    expect(outcome.candidates).toHaveLength(requests);
    expect(outcome.routes.map(item => item.status)).toEqual(statuses);
    expect(onProgress).toHaveBeenCalledTimes(failedCall);
    expect(onCandidate).toHaveBeenCalledTimes(requests);
    expect(state.json).toHaveBeenCalledTimes(requests);
    expect(state.authListeners.size).toBe(0); expect(state.settingsListeners.size).toBe(0);
  });

  it("공급자 실패를 알리는 콜백도 실패하면 이미 받은 후보와 경로 오류를 그대로 반환한다", async () => {
    const input = comparisonRequest();
    state.json.mockReset().mockResolvedValueOnce(response()).mockRejectedValueOnce(new Error("provider failed"));
    const onProgress = vi.fn((routes: readonly CreativeComparisonRoute[]) => {
      if (routes.some(item => item.status === "failed")) throw new Error("terminal observer failed");
    });
    const outcome = await compareCreativeCandidates(input, { onProgress });
    expect(outcome).toMatchObject({ status: "failed", error: "terminal observer failed" });
    expect(outcome.candidates).toHaveLength(1);
    expect(outcome.routes.map(item => item.status)).toEqual(["completed", "failed", "not-run"]);
    expect(outcome.routes[1]?.error).toBe("provider failed");
    expect(onProgress).toHaveBeenCalledTimes(5); expect(state.json).toHaveBeenCalledTimes(2);
  });

  it("두 모델의 참조는 한 번만 검증·디코딩하고 각 FormData가 같은 Blob을 공유한다", async () => {
    const configured = comparisonRequest(2);
    state.routes = state.routes.map((item, index) => index === 1 ? { ...item, imageModel: "gpt-image-1.5" } : item);
    const input = { ...configured, aspect: "portrait" as const, references: [reference("style", "style"), reference("person", "character")] };
    const original = structuredClone(input);
    const allocations = vi.spyOn(referenceImages, "dataUrlToBlob");
    const append = vi.spyOn(FormData.prototype, "append");
    const outcome = await compareCreativeCandidates(input);
    expect(outcome.status).toBe("completed"); expect(input).toEqual(original);
    // 참조 두 장과 실제 결과 두 장을 각각 한 번 처리한다. 모델 수만큼 참조를 다시 만들지 않는다.
    expect(allocations).toHaveBeenCalledTimes(4); expect(state.imageLoads).toHaveLength(4);
    const attachments = append.mock.calls.filter(call => call[0] === "image[]");
    expect(attachments).toHaveLength(4);
    expect(attachments[0]?.[1]).toBe(attachments[2]?.[1]);
    expect(attachments[1]?.[1]).toBe(attachments[3]?.[1]);
    expect(attachments.map(call => call[2])).toEqual(["1-character.png", "2-style.png", "1-character.png", "2-style.png"]);
    expect(state.json.mock.calls.map(call => call[2].get("model"))).toEqual(["gpt-image-1", "gpt-image-1.5"]);
    for (const call of state.json.mock.calls) {
      expect(call[2].get("size")).toBe("1024x1536");
      expect(call[2].has("response_format")).toBe(false);
    }
  });

  it("공유 참조가 준비돼도 뒤 모델의 참조 지원을 먼저 검사하고 전체 전송을 막는다", async () => {
    const configured = comparisonRequest(2);
    state.routes = state.routes.map((item, index) => index === 1 ? { ...item, imageModel: "dall-e-3" } : item);
    const allocations = vi.spyOn(referenceImages, "dataUrlToBlob");
    const outcome = await compareCreativeCandidates({ ...configured, references: [reference("style", "style")] });
    expect(outcome.status).toBe("failed");
    expect(outcome.routes.map(item => item.status)).toEqual(["not-run", "failed"]);
    expect(allocations).toHaveBeenCalledTimes(1); expect(state.imageLoads).toHaveLength(1);
    expect(state.json).not.toHaveBeenCalled();
  });
});

function saveCandidate(candidate: CreativeGenerationCandidate) {
  return parseCreativeWorkspace(addCreativeAsset(emptyCreativeWorkspace(), {
    dataUrl: candidate.dataUrl, name: candidate.name, width: candidate.width, height: candidate.height,
    prompt: candidate.prompt, provider: candidate.provider, model: candidate.model,
  }));
}

describe("생성 후보와 보드의 모델 메타데이터 경계", () => {
  it.each([181, 200, 300])("%s자 응답 모델과 121자 호스트를 자르지 않고 보드까지 왕복한다", async length => {
    state.imageWidth = 1; state.imageHeight = 1;
    const model = "m".repeat(length); const provider = "a".repeat(60) + "." + "b".repeat(55) + ".test";
    expect(provider).toHaveLength(121);
    state.routes = [{ ...route, baseUrl: `https://${provider}/v1` }];
    state.json.mockResolvedValue({ ...response(), model });
    const outcome = await generateCreativeCandidates(request);
    expect(outcome.status).toBe("completed");
    const candidate = outcome.candidates[0]; if (!candidate) throw new Error("생성 후보가 없습니다.");
    expect(candidate).toMatchObject({ model, provider, dataUrl: DATA_URL });
    expect(candidate.modelMetadataOmitted).toBeUndefined();
    expect(saveCandidate(candidate).assets[0]).toMatchObject({ model, provider, dataUrl: DATA_URL });
  });

  it("응답에 모델이 없으면 설정에서 허용하는 300자 요청 모델을 보존한다", async () => {
    state.imageWidth = 1; state.imageHeight = 1;
    const model = "custom-" + "m".repeat(293);
    state.routes = [{ ...route, imageModel: model }];
    state.json.mockResolvedValue({ data: [{ b64_json: PNG }] });
    const outcome = await generateCreativeCandidates({ ...request, aspect: "auto" });
    const candidate = outcome.candidates[0]; if (!candidate) throw new Error("생성 후보가 없습니다.");
    expect(candidate.model).toBe(model);
    expect(saveCandidate(candidate).assets[0]?.model).toBe(model);
  });

  it("한도를 넘은 응답 모델은 출처처럼 자르지 않고 제외하며 이미지와 보드 저장은 보존한다", async () => {
    state.imageWidth = 1; state.imageHeight = 1;
    state.json.mockResolvedValue({ ...response(), model: "m".repeat(CREATIVE_GENERATION_METADATA_LIMITS.model + 1) });
    const outcome = await generateCreativeCandidates(request);
    expect(outcome.status).toBe("completed");
    const candidate = outcome.candidates[0]; if (!candidate) throw new Error("생성 후보가 없습니다.");
    expect(candidate).toMatchObject({ model: "", modelMetadataOmitted: true, dataUrl: DATA_URL });
    expect(saveCandidate(candidate).assets[0]).toMatchObject({ model: "", dataUrl: DATA_URL });
  });

  it.each(["model", "provider"])("요청의 %s 메타데이터가 상한을 넘으면 전송 전에 거절한다", async field => {
    const hostname = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(62)].join(".");
    state.routes = [{ ...route, ...(field === "model"
      ? { imageModel: "m".repeat(CREATIVE_GENERATION_METADATA_LIMITS.model + 1) }
      : { baseUrl: `https://${hostname}/v1` }) }];
    expect((await generateCreativeCandidates({ ...request, aspect: "auto" })).status).toBe("failed");
    expect(state.json).not.toHaveBeenCalled();
  });
});

