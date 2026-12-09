import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import type { StudioAiResolvedImageReference } from "../../ai/studio-ai-reference-images";

import {
  CREATIVE_PROMPT_LIMIT, creativeCandidateFitsBoard, creativeImageCapabilities, decodeCreativeImage, generateCreativeCandidates, readCreativeReferenceFile,
  type CreativeGenerationRequest,
} from "./creative-generation";
import { CREATIVE_LIMITS } from "./creative-workspace-model";

const state = vi.hoisted(() => ({
  json: vi.fn(),
  routes: [] as UserAiResolvedConnection[],
  current: true,
  authListeners: new Set<() => void>(),
  settingsListeners: new Set<() => void>(),
  imageWidth: 640,
  imageHeight: 480,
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
  set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
}

beforeEach(() => {
  state.json.mockReset().mockResolvedValue(response());
  state.routes = [{ ...route }];
  state.current = true;
  state.imageWidth = 640; state.imageHeight = 480;
  state.snapshot = { ...state.snapshot, revision: 7 };
  state.authListeners.clear(); state.settingsListeners.clear();
  vi.stubGlobal("Image", DecodableImage);
});
afterEach(() => { vi.unstubAllGlobals(); });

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

