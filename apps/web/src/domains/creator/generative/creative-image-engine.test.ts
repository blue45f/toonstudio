import { Image, encodePng } from "image-js";
import { describe, expect, it, vi } from "vitest";
import type { StudioAiSettings } from "../ai/studio-ai-client";
import { dataUrlToBlob } from "../ai/studio-ai-reference-images";
import { decodeCreativeLayerPng } from "./creative-tools/creative-layer-png";
import { creativeBytesDataUrl } from "./creative-workspace/creative-workspace-model";
import {
  createCreativeImageRunner,
  creativeImageUsesRequestedSize,
  inspectCreativeImagePixels,
  prepareCreativeImagePrompt,
  validateCreativeImageRequest,
  type CreativeImageEngineDependencies,
  type CreativeImageRequest,
  type CreativeImageResult,
} from "./creative-image-engine";

vi.mock("../ai/studio-ai-client", () => ({
  generateBackgroundImage: vi.fn(), colorizeLineArt: vi.fn(), generateImageWithRoleReferences: vi.fn(),
  isStudioAiConfigured: (settings: StudioAiSettings) => Boolean(settings.baseUrl.trim() && settings.apiKey.trim()),
}));
vi.mock("@/shared/ai/user-ai-store", () => ({ getUserAiSnapshot: () => ({ revision: 1 }) }));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yCVgAAAAASUVORK5CYII=";
const settings: StudioAiSettings = {
  baseUrl: "https://example.test/v1", apiKey: "fixture-only", imageModel: "configured-image-model", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
};
const request: CreativeImageRequest = {
  operation: "generate", prompt: "비 오는 골목의 작은 고양이", references: [], size: "1024x1024", batchCount: 1,
};
const imageSuccess = { ok: true as const, data: { dataUrl: PNG, width: 1792, height: 1024, model: "reported-image-model" } };
const editSuccess = { ok: true as const, data: { dataUrl: PNG } };

function fixture(overrides: CreativeImageEngineDependencies = {}) {
  const generate = vi.fn<NonNullable<CreativeImageEngineDependencies["generate"]>>().mockResolvedValue(imageSuccess);
  const edit = vi.fn<NonNullable<CreativeImageEngineDependencies["edit"]>>().mockResolvedValue(editSuccess);
  const references = vi.fn<NonNullable<CreativeImageEngineDependencies["references"]>>().mockResolvedValue(editSuccess);
  const decode = vi.fn<NonNullable<CreativeImageEngineDependencies["decode"]>>().mockResolvedValue({ width: 1, height: 1 });
  let sequence = 0;
  const run = createCreativeImageRunner({
    generate, edit, references, decode, now: () => 1_800_000_000_000,
    id: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`,
    currentRevision: () => 1, ...overrides,
  });
  const controller = new AbortController();
  const results: CreativeImageResult[] = [];
  const onResult = vi.fn(async (result: CreativeImageResult) => { results.push(result); });
  return { run, generate, edit, references, decode, controller, results, onResult };
}

describe("이미지 제작 요청", () => {
  it("편집 원본과 역할 참조가 서로 대체되지 않도록 거부한다", () => {
    const reference = { id: "hero", role: "character" as const, dataUrl: PNG, label: "주인공", guidance: "빨간 외투" };
    expect(() => validateCreativeImageRequest({ ...request, operation: "edit", sourceDataUrl: PNG, references: [reference] })).toThrow();
    expect(() => validateCreativeImageRequest({ ...request, sourceDataUrl: PNG })).toThrow();
    expect(() => validateCreativeImageRequest({ ...request, operation: "lighting" })).toThrow();
  });

  it("크기 제어가 없는 편집·참조 경로를 구분한다", () => {
    expect(creativeImageUsesRequestedSize(request)).toBe(true);
    expect(creativeImageUsesRequestedSize({ ...request, operation: "edit", sourceDataUrl: PNG })).toBe(false);
    expect(creativeImageUsesRequestedSize({ ...request, references: [{ id: "pose", role: "method", dataUrl: PNG, label: "구도", guidance: "" }] })).toBe(false);
  });

  it("브랜드 방향과 작업 지시를 출력 보장 없이 프롬프트에 보존한다", () => {
    const prompt = prepareCreativeImagePrompt({ ...request, operation: "lighting", sourceDataUrl: PNG,
      brand: { name: "달빛", colors: ["#102030", "#AABBCC"], headingFont: "Pretendard", bodyFont: "Noto Sans", rules: "로고는 추가하지 않기" } });
    expect(prompt).toContain("Reinterpret the image's lighting");
    expect(prompt).toContain(request.prompt);
    expect(prompt).toContain("#102030");
    expect(prompt).toContain("not measured output guarantees");
  });

  it.each([0, 5, 1.5, Number.NaN])("상한 밖 배치 %s는 요청 전에 거부한다", async (batchCount) => {
    const test = fixture();
    await expect(test.run(settings, { ...request, batchCount }, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    expect(test.generate).not.toHaveBeenCalled();
  });

  it.each(["", " spaced", "line\nfeed", "x".repeat(161)])("보관할 수 없는 모델 식별자 %j를 유료 요청 전에 거부한다", async (imageModel) => {
    const test = fixture();
    await expect(test.run({ ...settings, imageModel }, request, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.onResult).not.toHaveBeenCalled();
  });
});

describe("픽셀 검증과 비동기 경계", () => {
  it("공급자가 주장한 크기가 아니라 실제 픽셀 크기를 저장한다", async () => {
    const test = fixture();
    await expect(test.run(settings, request, { signal: test.controller.signal, onResult: test.onResult })).resolves.toEqual({ completed: 1, cancelled: false });
    expect(test.results[0]).toMatchObject({ width: 1, height: 1, model: settings.imageModel, operation: "generate", userPrompt: request.prompt });
    expect(test.generate).toHaveBeenCalledWith(settings, expect.any(String), { size: "1024x1024", signal: test.controller.signal });
  });

  it("잘못된 원본 서명은 유료 편집 요청 전에 차단한다", async () => {
    const test = fixture();
    const wrong = "data:image/png;base64," + btoa("This is not an image.");
    await expect(test.run(settings, { ...request, operation: "edit", sourceDataUrl: wrong }, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    expect(test.edit).not.toHaveBeenCalled();
    expect(test.decode).not.toHaveBeenCalled();
  });

  it("원격 URL이나 잘못된 base64 결과를 재시도하거나 게시하지 않는다", async () => {
    for (const dataUrl of ["https://example.test/result.png", "data:image/png;base64,%%%%"]) {
      const generate = vi.fn<NonNullable<CreativeImageEngineDependencies["generate"]>>().mockResolvedValue({ ...imageSuccess, data: { ...imageSuccess.data, dataUrl } });
      const test = fixture({ generate });
      await expect(test.run(settings, { ...request, batchCount: 4 }, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
      expect(generate).toHaveBeenCalledTimes(1);
      expect(test.onResult).not.toHaveBeenCalled();
    }
  });

  it("과대한 헤더 크기를 브라우저 디코딩 전에 차단한다", async () => {
    const bytes = Uint8Array.from(atob(PNG.split(",")[1] ?? ""), (letter) => letter.charCodeAt(0));
    new DataView(bytes.buffer).setUint32(16, 100_000);
    const oversized = "data:image/png;base64," + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
    const decode = vi.fn<NonNullable<CreativeImageEngineDependencies["decode"]>>();
    await expect(inspectCreativeImagePixels(oversized, new AbortController().signal, decode)).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
  });

  it("헤더만 유효하고 디코딩 실패한 결과는 저장하지 않는다", async () => {
    const test = fixture({ decode: async () => { throw new Error("decode failed"); } });
    await expect(test.run(settings, request, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    expect(test.onResult).not.toHaveBeenCalled();
  });

  it("취소를 무시하고 늦게 도착한 공급자 결과를 게시하지 않는다", async () => {
    const controller = new AbortController();
    const generate = vi.fn<NonNullable<CreativeImageEngineDependencies["generate"]>>().mockImplementation(async () => { controller.abort(); return imageSuccess; });
    const test = fixture({ generate });
    await expect(test.run(settings, { ...request, batchCount: 4 }, { signal: controller.signal, onResult: test.onResult })).resolves.toEqual({ completed: 0, cancelled: true });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(test.onResult).not.toHaveBeenCalled();
    expect(test.decode).not.toHaveBeenCalled();
  });

  it("AI 설정이 바뀌면 이전 결과와 다음 요청을 차단한다", async () => {
    let revision = 1;
    const generate = vi.fn<NonNullable<CreativeImageEngineDependencies["generate"]>>().mockImplementation(async () => { revision += 1; return imageSuccess; });
    const test = fixture({ generate, currentRevision: () => revision });
    await expect(test.run(settings, { ...request, batchCount: 4 }, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(test.onResult).not.toHaveBeenCalled();
  });
});

describe("순차 생성과 부분 결과 보존", () => {
  it("앞 결과 저장 ACK 전에는 다음 요청을 제출하지 않는다", async () => {
    const test = fixture();
    let acknowledge: () => void = () => undefined;
    const saved = new Promise<void>((resolve) => { acknowledge = resolve; });
    let entered: () => void = () => undefined;
    const enteredSaving = new Promise<void>((resolve) => { entered = resolve; });
    const onResult = vi.fn(async (result: CreativeImageResult) => {
      if (test.results.length === 0) { entered(); await saved; }
      test.results.push(result);
    });
    const pending = test.run(settings, { ...request, batchCount: 2 }, { signal: test.controller.signal, onResult });
    await enteredSaving;
    expect(test.generate).toHaveBeenCalledTimes(1);
    acknowledge();
    await expect(pending).resolves.toEqual({ completed: 2, cancelled: false });
    expect(test.results).toHaveLength(2);
    expect(new Set(test.results.map((result) => result.id)).size).toBe(2);
  });

  it("두 번째 공급자 실패가 첫 저장 결과를 지우거나 자동 재시도하지 않는다", async () => {
    const generate = vi.fn<NonNullable<CreativeImageEngineDependencies["generate"]>>()
      .mockResolvedValueOnce(imageSuccess).mockResolvedValueOnce({ ok: false, code: "http_error", error: "quota" });
    const test = fixture({ generate });
    await expect(test.run(settings, { ...request, batchCount: 4 }, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 1 });
    expect(test.results).toHaveLength(1);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("저장 실패 시 다음 유료 요청을 보내지 않는다", async () => {
    const test = fixture();
    await expect(test.run(settings, { ...request, batchCount: 4 }, { signal: test.controller.signal,
      onResult: async () => { throw new Error("storage unavailable"); } })).rejects.toMatchObject({ completed: 0 });
    expect(test.generate).toHaveBeenCalledTimes(1);
  });

  it("첫 결과 뒤 취소하면 저장한 결과 수만 보고한다", async () => {
    const test = fixture();
    await expect(test.run(settings, { ...request, batchCount: 4 }, { signal: test.controller.signal,
      onResult: async (result) => { test.results.push(result); test.controller.abort(); } })).resolves.toEqual({ completed: 1, cancelled: true });
    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.results).toHaveLength(1);
  });

  it("역할 참조를 그대로 전달하고 편집 원본을 덮어쓰지 않는다", async () => {
    const test = fixture();
    const reference = { id: "hero", role: "character" as const, dataUrl: PNG, label: "주인공", guidance: "외투 색 유지" };
    await test.run(settings, { ...request, references: [reference] }, { signal: test.controller.signal, onResult: test.onResult });
    expect(test.references).toHaveBeenCalledWith(settings, [{ referenceId: "hero", role: "character", dataUrl: PNG, label: "주인공", guidance: "외투 색 유지" }], expect.any(String), { signal: test.controller.signal });
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.edit).not.toHaveBeenCalled();
    const editRequest = { ...request, operation: "background" as const, sourceDataUrl: PNG };
    await test.run(settings, editRequest, { signal: test.controller.signal, onResult: test.onResult });
    expect(editRequest.sourceDataUrl).toBe(PNG);
    expect(test.edit).toHaveBeenCalledWith(settings, PNG, expect.any(String), { signal: test.controller.signal });
  });
});

describe("선택 영역 편집의 요청 및 보관 경계", () => {
  const pair = (rgba: number[]) => creativeBytesDataUrl(encodePng(new Image(2, 1, {
    colorModel: "RGBA", data: Uint8Array.from(rgba),
  })), "image/png");
  const original = pair([10, 55, 0, 0, 10, 11, 12, 255]);
  const mask = pair([0, 0, 0, 255, 255, 255, 255, 255]);
  const regionRequest = { ...request, operation: "edit" as const, sourceDataUrl: original, regionMaskDataUrl: mask };
  const decode = async () => ({ width: 2, height: 1 });

  it("편집 범위와 원본을 한 번 보내고 보호한 영역을 복원한 결과만 보관한다", async () => {
    const edit = vi.fn<NonNullable<CreativeImageEngineDependencies["edit"]>>().mockResolvedValue({
      ok: true, data: { dataUrl: pair([123, 0, 1, 255, 55, 66, 77, 128]) },
    });
    const test = fixture({ edit, decode });
    const signal = test.controller.signal;
    await expect(test.run(settings, regionRequest, { signal, onResult: test.onResult })).resolves.toEqual({ completed: 1, cancelled: false });
    expect(edit).toHaveBeenCalledExactlyOnceWith(settings, original, expect.stringContaining("(1, 0) to (1, 0)"), { signal });
    expect(edit.mock.calls[0]?.[2]).not.toContain(mask);
    const result = test.results[0];
    if (!result) throw new Error("편집 결과가 없어요.");
    expect(result.userPrompt).toEqual(request.prompt);
    const pixels = await decodeCreativeLayerPng(dataUrlToBlob(result.dataUrl), result, signal);
    expect(Array.from(pixels)).toEqual([10, 55, 0, 0, 55, 66, 77, 128]);
  });

  it("빈 선택·손상된 마스크·다른 크기·새 이미지 요청의 마스크는 생성 전에 막는다", async () => {
    const test = fixture({ decode });
    const inputs = [
      { ...regionRequest, regionMaskDataUrl: "" },
      { ...regionRequest, regionMaskDataUrl: PNG },
      { ...regionRequest, regionMaskDataUrl: "data:image/png;base64,eHl6" },
      { ...regionRequest, regionMaskDataUrl: pair([0, 0, 0, 255, 0, 0, 0, 255]) },
      { ...request, regionMaskDataUrl: mask },
    ];
    for (const input of inputs) {
      await expect(test.run(settings, input, { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    }
    expect(test.edit).not.toHaveBeenCalled();
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.onResult).not.toHaveBeenCalled();
  });

  it("JSON 변환으로 보관 한도를 초과한 프롬프트는 생성 전에 막는다", async () => {
    const test = fixture({ decode });
    await expect(test.run(settings, { ...regionRequest, prompt: "장면" + String.fromCharCode(1).repeat(2000) },
      { signal: test.controller.signal, onResult: test.onResult })).rejects.toMatchObject({ completed: 0 });
    expect(test.edit).not.toHaveBeenCalled();
    expect(test.onResult).not.toHaveBeenCalled();
  });
});
