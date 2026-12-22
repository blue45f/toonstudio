import { beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioAiSettings } from "../../ai/studio-ai-settings";
import { createCreativeImageRunner, type CreativeImageEngineDependencies } from "../../generative/creative-image-engine";
import { runCharacterImageEdit } from "./character-image-edit-runtime";
import { RESULT_PNG, SOURCE_PNG } from "./character-image-edit.test-fixture";

const frameIo = vi.hoisted(() => ({
  loadImage: vi.fn(async () => ({ naturalWidth: 1, naturalHeight: 1 })),
  createCanvas: vi.fn((width: number, height: number) => ({
    canvas: { width, height }, ctx: { clearRect: vi.fn(), drawImage: vi.fn() },
  })),
  encodePng: vi.fn<() => Promise<string>>(),
}));

vi.mock("../../ai/studio-ai-client", () => ({
  generateBackgroundImage: vi.fn(), colorizeLineArt: vi.fn(), generateImageWithRoleReferences: vi.fn(),
  isStudioAiConfigured: (settings: StudioAiSettings) => Boolean(settings.baseUrl.trim() && settings.apiKey.trim()),
}));
vi.mock("@/shared/ai/user-ai-store", () => ({ getUserAiSnapshot: () => ({ revision: 1 }) }));
vi.mock("../../ai/studio-free-image-layer-edit", () => ({ snapshotStudioFreeLayerSource: vi.fn(), STUDIO_FREE_LAYER_EDIT_BROWSER_IO: frameIo }));

const SETTINGS: StudioAiSettings = {
  baseUrl: "https://images.example.test/v1", apiKey: "test-only-api-key", imageModel: "fixture-image-model", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
};
const SOURCE = { dataUrl: SOURCE_PNG, width: 1, height: 1 };

beforeEach(() => { vi.clearAllMocks(); frameIo.encodePng.mockResolvedValue(RESULT_PNG); });

function runtimeFixture(dataUrl = RESULT_PNG) {
  const edit = vi.fn<NonNullable<CreativeImageEngineDependencies["edit"]>>()
    .mockResolvedValue({ ok: true, data: { dataUrl } });
  const generate = vi.fn<NonNullable<CreativeImageEngineDependencies["generate"]>>();
  const run = createCreativeImageRunner({
    edit, generate, currentRevision: () => 1,
    decode: async () => ({ width: 1, height: 1 }),
    id: () => "00000000-0000-4000-8000-000000000001", now: () => 1_800_000_000_000,
  });
  return { edit, generate, run, signal: new AbortController().signal };
}

describe("캐릭터 이미지 편집 엔진 연결", () => {
  it("메타데이터 대체 없이 기존 실제 Images Edits 경로에 원본과 선택한 지시를 한 번 보낸다", async () => {
    const test = runtimeFixture();
    const result = await runCharacterImageEdit(SETTINGS, SOURCE, { expressionId: "happy" }, test.signal, test.run);
    expect(test.edit).toHaveBeenCalledTimes(1);
    expect(test.edit).toHaveBeenCalledWith(SETTINGS, SOURCE_PNG, expect.stringContaining("happy"), { signal: test.signal });
    expect(test.generate).not.toHaveBeenCalled();
    expect(result).toMatchObject({ dataUrl: RESULT_PNG, width: 1, height: 1,
      provenance: { provider: "images.example.test", model: "fixture-image-model", transport: "byok", action: "edited" } });
    expect(JSON.stringify(result)).not.toContain(SETTINGS.apiKey);
  });

  it("원본과 같은 바이트가 돌아오면 적용할 결과로 표시하지 않는다", async () => {
    const test = runtimeFixture(SOURCE_PNG);
    await expect(runCharacterImageEdit(SETTINGS, SOURCE, { poseId: "running" }, test.signal, test.run)).rejects.toThrow();
  });

  it.each(["https://images.example.test/result.png", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,bm90LXBuZw=="])(
    "검증되지 않은 이미지 응답 %s는 실제 엔진이 거부한다", async (dataUrl) => {
      const test = runtimeFixture(dataUrl);
      await expect(runCharacterImageEdit(SETTINGS, SOURCE, { outfitId: "school-summer" }, test.signal, test.run)).rejects.toThrow();
      expect(test.generate).not.toHaveBeenCalled();
    },
  );

  it("취소한 요청은 제공자에 보내지 않는다", async () => {
    const test = runtimeFixture();
    const controller = new AbortController(); controller.abort();
    await expect(runCharacterImageEdit(SETTINGS, SOURCE, { poseId: "wave" }, controller.signal, test.run)).rejects.toThrow();
    expect(test.edit).not.toHaveBeenCalled();
  });

  it("응답 대기 중 취소하면 늦게 받은 그림을 결과로 반환하지 않는다", async () => {
    const test = runtimeFixture();
    const controller = new AbortController();
    test.edit.mockImplementation(async () => {
      controller.abort();
      return { ok: true, data: { dataUrl: RESULT_PNG } };
    });
    await expect(runCharacterImageEdit(SETTINGS, SOURCE, { poseId: "wave" }, controller.signal, test.run)).rejects.toThrow();
  });

  it("API 실패를 숨기거나 다른 생성 경로로 전환하지 않는다", async () => {
    const test = runtimeFixture();
    test.edit.mockRejectedValue(new Error("이미지 편집을 지원하지 않는 연결이에요."));
    await expect(runCharacterImageEdit(SETTINGS, SOURCE, { outfitId: "winter-coat" }, test.signal, test.run)).rejects.toThrow();
    expect(test.edit).toHaveBeenCalledTimes(1);
    expect(test.generate).not.toHaveBeenCalled();
  });

  it("다른 비율의 응답 전체를 원본 프레임에 맞추고 투명 여백을 포함한 결과를 반환한다", async () => {
    const test = runtimeFixture();
    const result = await runCharacterImageEdit(SETTINGS, { ...SOURCE, width: 200, height: 300 }, { poseId: "wave" }, test.signal, test.run);
    expect(frameIo.createCanvas).toHaveBeenCalledWith(200, 300);
    const surface = frameIo.createCanvas.mock.results[0]?.value;
    expect(surface?.ctx.clearRect).toHaveBeenCalledWith(0, 0, 200, 300);
    expect(surface?.ctx.drawImage).toHaveBeenCalledWith({ naturalWidth: 1, naturalHeight: 1 }, 0, 50, 200, 200);
    expect(result).toMatchObject({ dataUrl: RESULT_PNG, width: 200, height: 300, fittedFrom: { width: 1, height: 1 } });
    // 인코딩에 성공한 캔버스는 래스터 편집 표면 캐시가 이어서 그리므로 비우지 않는다.
    expect(surface?.canvas).toEqual({ width: 200, height: 300 });
  });

  it("프레임 맞춤 PNG 인코딩에 실패하면 캔버스를 비운다", async () => {
    const test = runtimeFixture();
    frameIo.encodePng.mockRejectedValueOnce(new Error("encode"));
    await expect(runCharacterImageEdit(SETTINGS, { ...SOURCE, width: 200, height: 300 }, { poseId: "wave" }, test.signal, test.run)).rejects.toThrow("encode");
    expect(frameIo.createCanvas.mock.results[0]?.value?.canvas).toEqual({ width: 0, height: 0 });
  });

  it("프레임 맞춤 PNG 인코딩 중 취소해도 미리보기를 반환하지 않고 캔버스를 해제한다", async () => {
    const test = runtimeFixture(); const controller = new AbortController();
    frameIo.encodePng.mockImplementationOnce(async () => { controller.abort(); return RESULT_PNG; });
    await expect(runCharacterImageEdit(SETTINGS, { ...SOURCE, width: 200, height: 300 }, { poseId: "wave" }, controller.signal, test.run)).rejects.toThrow();
    expect(frameIo.createCanvas.mock.results[0]?.value?.canvas).toEqual({ width: 0, height: 0 });
  });
});
