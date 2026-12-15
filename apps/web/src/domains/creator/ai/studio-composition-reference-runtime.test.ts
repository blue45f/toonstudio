import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadEffectiveStudioAiSettings } from "./studio-ai-settings";
import { generateStudioCompositionReferenceImage, studioCompositionReferenceProviderReady } from "./studio-composition-reference-runtime";

const calls = vi.hoisted(() => ({ byok: vi.fn(), prepare: vi.fn(), server: vi.fn() }));
vi.mock("./studio-ai-client", () => ({ generateImageWithRoleReferences: calls.byok }));
vi.mock("./studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: calls.prepare }));
vi.mock("../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: calls.server }));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const reference = { referenceId: "composition-capture", role: "method" as const, dataUrl: PNG };
const defaults = loadEffectiveStudioAiSettings(null).settings;
const freeImage = { configured: true, model: "reference-model", width: 1024, height: 1024, userDailyLimit: 3, references: { configured: true, model: "reference-model", maxReferences: 1, maxEdge: 1024 } };

describe("기존 참조 이미지 공급자 연결", () => {
  beforeEach(() => vi.clearAllMocks());

  it("개인 키가 있으면 캡처 바이트와 method 역할을 기존 API에 한 번 전달한다", async () => {
    const settings = { ...defaults, apiKey: "fixture-key", baseUrl: "https://images.example/v1" };
    calls.byok.mockResolvedValue({ ok: true, data: { dataUrl: PNG } });
    const signal = new AbortController().signal;
    const provider = { settings, freeImage };
    expect(studioCompositionReferenceProviderReady(provider)).toBe(true);
    const result = await generateStudioCompositionReferenceImage(provider, reference, "scene", signal);
    expect(result).toMatchObject({ ok: true, data: { dataUrl: PNG, aiProvenance: { action: "generated", provider: "images.example", model: settings.imageModel, transport: "byok", promptVersion: 1 } } });
    expect(JSON.stringify(result)).not.toContain("fixture-key");
    expect(calls.byok).toHaveBeenCalledWith(settings, [reference], "scene", { signal });
    expect(calls.prepare).not.toHaveBeenCalled(); expect(calls.server).not.toHaveBeenCalled();
  });

  it("무료 경로는 실제 캡처를 변환한 참조 payload를 필수로 보내며 텍스트만 생성하지 않는다", async () => {
    const payload = { contentType: "image/png", base64: PNG.split(",")[1] };
    calls.prepare.mockResolvedValue(payload);
    calls.server.mockResolvedValue({ ok: true, data: { dataUrl: PNG, width: 1, height: 1, provider: "response-provider", model: "response-model" } });
    const signal = new AbortController().signal;
    const result = await generateStudioCompositionReferenceImage({ settings: defaults, freeImage }, reference, "scene", signal);
    expect(result).toMatchObject({ ok: true, data: { dataUrl: PNG, aiProvenance: { action: "generated", provider: "response-provider", model: "response-model", transport: "server", promptVersion: 1 } } });
    expect(calls.prepare).toHaveBeenCalledWith(PNG, 1024);
    expect(calls.server).toHaveBeenCalledWith({ prompt: expect.stringContaining("Reference image 0: composition reference"), references: [payload] }, signal);
    expect(calls.server).toHaveBeenCalledOnce(); expect(calls.byok).not.toHaveBeenCalled();
  });

  it("참조 변환 실패 또는 연결 미설정에서는 다른 생성 호출로 우회하지 않는다", async () => {
    calls.prepare.mockResolvedValue(null);
    expect((await generateStudioCompositionReferenceImage({ settings: defaults, freeImage }, reference, "scene", new AbortController().signal)).ok).toBe(false);
    expect(calls.server).not.toHaveBeenCalled(); expect(calls.byok).not.toHaveBeenCalled();
    expect(studioCompositionReferenceProviderReady({ settings: defaults, freeImage: null })).toBe(false);
    expect((await generateStudioCompositionReferenceImage({ settings: defaults, freeImage: null }, reference, "scene", new AbortController().signal)).ok).toBe(false);
  });

  it("공급자 실패 후 무료·유료 전환이나 자동 재시도를 하지 않는다", async () => {
    calls.byok.mockResolvedValue({ ok: false, code: "network_error", error: "rejected" });
    const provider = { settings: { ...defaults, apiKey: "fixture-key", baseUrl: "https://images.example/v1" }, freeImage };
    const result = await generateStudioCompositionReferenceImage(provider, reference, "scene", new AbortController().signal);
    expect(result.ok).toBe(false);
    expect(calls.byok).toHaveBeenCalledOnce(); expect(calls.server).not.toHaveBeenCalled();
  });

  it("요청 중 설정이 바뀌어도 생성된 이미지에는 요청 시작 시점의 출처만 남긴다", async () => {
    const settings = { ...defaults, apiKey: "fixture-key", baseUrl: "https://images.example/v1", imageModel: "requested-model" };
    calls.byok.mockImplementation(async () => {
      settings.imageModel = "later-model";
      return { ok: true, data: { dataUrl: PNG } };
    });
    const result = await generateStudioCompositionReferenceImage({ settings, freeImage }, reference, "scene", new AbortController().signal);
    expect(result).toMatchObject({ ok: true, data: { aiProvenance: { model: "requested-model", provider: "images.example" } } });
  });

  it("OpenPose PNG를 무료·개인키의 실제 이미지 참조 인자로 전달한다", async () => {
    const pose = { ...reference, referenceId: "composition-openpose", label: "OpenPose COCO 18 pose reference", guidance: "Use the colored skeleton for pose; do not reproduce its black background." };
    const payload = { contentType: "image/png", base64: PNG.split(",")[1] };
    const signal = new AbortController().signal;
    calls.prepare.mockResolvedValue(payload);
    calls.server.mockResolvedValue({ ok: true, data: { dataUrl: PNG, provider: "response-provider", model: "response-model" } });
    await generateStudioCompositionReferenceImage({ settings: defaults, freeImage }, pose, "scene", signal);
    expect(calls.server).toHaveBeenCalledWith({ references: [payload], prompt: expect.stringContaining("OpenPose COCO 18 pose reference. Use the colored skeleton") }, signal);
    expect(calls.server.mock.calls[0]?.[0].prompt).not.toContain("Replace the mannequin");
    const settings = { ...defaults, apiKey: "fixture-key", baseUrl: "https://images.example/v1" };
    calls.byok.mockResolvedValue({ ok: true, data: { dataUrl: PNG } });
    await generateStudioCompositionReferenceImage({ settings, freeImage }, pose, "scene", signal);
    expect(calls.byok).toHaveBeenCalledWith(settings, [pose], "scene", { signal });
    expect(calls.byok).toHaveBeenCalledOnce();
    expect(calls.server).toHaveBeenCalledOnce();
  });

});

describe("두 장의 구도·손 참조 공급자 요청", () => {
  const hands = { referenceId: "composition-hands", role: "method" as const, dataUrl: PNG, label: "Hands", guidance: "Left and right hand poses" };
  const freeTwo = { ...freeImage, references: { ...freeImage.references, maxReferences: 2 } };
  beforeEach(() => vi.resetAllMocks());

  it("두 장을 지원하는 연결에서만 손 옵션을 활성화한다", () => {
    expect(studioCompositionReferenceProviderReady({ settings: defaults, freeImage }, 2)).toBe(false);
    expect(studioCompositionReferenceProviderReady({ settings: defaults, freeImage: freeTwo }, 2)).toBe(true);
  });

  it("개인 연결도 두 method 참조를 같은 명시 요청에 전달한다", async () => {
    const settings = { ...defaults, apiKey: "fixture-key", baseUrl: "https://images.example/v1" }, signal = new AbortController().signal;
    calls.byok.mockResolvedValue({ ok: true, data: { dataUrl: PNG } });
    expect((await generateStudioCompositionReferenceImage({ settings, freeImage }, reference, "scene", signal, [hands])).ok).toBe(true);
    expect(calls.byok).toHaveBeenCalledWith(settings, [reference, hands], "scene", { signal });
    expect(calls.server).not.toHaveBeenCalled();
  });

  it("무료 경로에서 두 payload와 순서별 안내를 실제 요청으로 보낸다", async () => {
    const first = { contentType: "image/png", base64: "first-pixels" }, second = { contentType: "image/png", base64: "hand-pixels" };
    calls.prepare.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    calls.server.mockResolvedValue({ ok: true, data: { dataUrl: PNG, provider: "fixture", model: "fixture", width: 1, height: 1 } });
    const signal = new AbortController().signal;
    expect((await generateStudioCompositionReferenceImage({ settings: defaults, freeImage: freeTwo }, reference, "scene", signal, [hands])).ok).toBe(true);
    expect(calls.prepare).toHaveBeenCalledTimes(2);
    expect(calls.server).toHaveBeenCalledWith({ references: [first, second], prompt: expect.stringContaining("Reference image 1: Hands. Left and right hand poses") }, signal);
    expect(calls.byok).not.toHaveBeenCalled();
  });

  it("연결 한도가 한 장이거나 두 번째 변환이 실패하면 요청을 줄여 우회하지 않는다", async () => {
    const signal = new AbortController().signal;
    expect((await generateStudioCompositionReferenceImage({ settings: defaults, freeImage }, reference, "scene", signal, [hands])).ok).toBe(false);
    expect(calls.prepare).not.toHaveBeenCalled();
    calls.prepare.mockResolvedValueOnce({ contentType: "image/png", base64: "first" }).mockResolvedValueOnce(null);
    expect((await generateStudioCompositionReferenceImage({ settings: defaults, freeImage: freeTwo }, reference, "scene", signal, [hands])).ok).toBe(false);
    expect(calls.server).not.toHaveBeenCalled(); expect(calls.byok).not.toHaveBeenCalled();
  });

  it("두 번째 참조 변환 뒤 취소된 요청을 제공자로 보내지 않는다", async () => {
    const controller = new AbortController();
    calls.prepare.mockResolvedValueOnce({ contentType: "image/png", base64: "first" }).mockImplementationOnce(async () => {
      controller.abort(); return { contentType: "image/png", base64: "hands" };
    });
    expect((await generateStudioCompositionReferenceImage({ settings: defaults, freeImage: freeTwo }, reference, "scene", controller.signal, [hands])).ok).toBe(false);
    expect(calls.server).not.toHaveBeenCalled(); expect(calls.byok).not.toHaveBeenCalled();
  });
});
