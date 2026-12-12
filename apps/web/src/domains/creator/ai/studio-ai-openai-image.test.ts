import { Buffer } from "node:buffer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { creativeReferenceBlob } from "../generative/creative-tools/creative-input";
import { colorizeLineArt, generateBackgroundImage, generateImageWithRoleReferences } from "./studio-ai-client";
import { repairStudioAiComicImageRegion } from "./studio-ai-comic-director-media";
import { studioImageResponseDataUrl } from "./studio-ai-image-format";
import { loadStudioAiSettings, STUDIO_AI_DEFAULT_SETTINGS } from "./studio-ai-settings";

// 1024×1024 단색 PNG. 공급자 응답 대신 같은 바이트를 매번 돌려준다.
const png = "iVBORw0KGgoAAAANSUhEUgAABAAAAAQAAQAAAABXZhYuAAAAlklEQVR42u3BAQEAAACCIP+vbkhAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADvBgQeAAEN3jhkAAAAAElFTkSuQmCC";
const dataUrl = `data:image/png;base64,${png}`;
// 1×1 검은색 픽셀을 각각 저장했다. 원고 도구의 실제 파일 서명과 크기 검사도 통과해야 한다.
const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP7//2Q==";
const webp = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=";
const reference = { id: "sample", name: "sample", kind: "image", role: "source" } as const;
const prompt = "흰 바탕 한가운데 검은 원 하나를 그려 주세요.";
const settings = { ...STUDIO_AI_DEFAULT_SETTINGS, apiKey: "unit-test" };

function mockImageApi(bytes = png) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () =>
    Response.json({ created: 1, data: [{ b64_json: bytes }] }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("Studio OpenAI 이미지 BYOK", () => {
  it.each([["image/jpeg", jpeg], ["image/webp", webp]])("생성과 참조 편집의 %s 결과를 같은 바이트로 원고에 넘긴다", async (mime, bytes) => {
    const fetch = mockImageApi(bytes);
    const provider = { ...settings, baseUrl: "https://image-provider.test/v1" };
    const results = await Promise.all([
      generateBackgroundImage(provider, prompt),
      generateImageWithRoleReferences(provider, [{ referenceId: "original", role: "method", dataUrl }], prompt),
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const result of results) {
      if (!result.ok) throw new Error(result.error);
      expect(result.data.dataUrl).toBe(`data:${mime};base64,${bytes}`);
      const blob = creativeReferenceBlob({ ...reference, dataUrl: result.data.dataUrl });
      expect(blob.type).toBe(mime);
      expect(Buffer.from(await blob.arrayBuffer())).toEqual(Buffer.from(bytes, "base64"));
    }
  });

  it("깨진 응답과 파일 형식을 잘못 표시한 원본은 원고 도구에서 거부한다", () => {
    for (const broken of ["%%%!", jpeg.slice(0, 16), webp.slice(0, 16), btoa("RIFF1234WAVE")]) {
      const invalid = studioImageResponseDataUrl(broken);
      expect(() => creativeReferenceBlob({ ...reference, dataUrl: invalid })).toThrow();
    }
    expect(() => creativeReferenceBlob({ ...reference, dataUrl: `data:image/png;base64,${jpeg}` })).toThrow();
  });

  it.each(["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"])("%s 정사각 PNG 한 장의 요청과 응답", async (model) => {
    const fetch = mockImageApi();
    const result = await generateBackgroundImage({ ...settings, imageModel: model }, prompt, {
      size: "1024x1024", quality: "low",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://api.openai.com/v1/images/generations");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual({
      model, prompt, n: 1, quality: "low", size: "1024x1024", output_format: "png",
    });
    expect(result).toEqual({ ok: true, data: { dataUrl, width: 1024, height: 1024, model } });
    if (result.ok) {
      const bytes = Buffer.from(result.data.dataUrl.slice("data:image/png;base64,".length), "base64");
      expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1024, 1024]);
    }
  });

  it.each(["dall-e-3", "gpt-image-1.5", "gpt-image-1.5-2025-12-16", "custom-image"])("저장된 모델 %s 유지", (model) => {
    const storage = { getItem: () => JSON.stringify({ imageModel: model }), setItem: vi.fn() };
    expect(loadStudioAiSettings(storage).imageModel).toBe(model);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("모델 설정이 비어 있을 때 Flare 선택", () => {
    expect(loadStudioAiSettings(null).imageModel).toBe("gpt-image-2.6-flare");
    expect(loadStudioAiSettings({ getItem: () => "{}", setItem: vi.fn() }).imageModel).toBe("gpt-image-2.6-flare");
  });

  it("호환 게이트웨이로 GPT Image 생성 요청을 보낼 때 두 형식 필드를 생략한다", async () => {
    const fetch = mockImageApi();
    const baseUrl = "https://image-provider.test/v1";
    const imageModel = "openai/gpt-image-2.6-flare";
    const result = await generateBackgroundImage({ ...settings, baseUrl, imageModel }, prompt, {
      size: "1024x1792", quality: "low",
    });
    expect(result.ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${baseUrl}/images/generations`);
    expect(JSON.parse(String(init?.body))).toEqual({
      model: imageModel, prompt, n: 1, quality: "low", size: "1024x1536",
    });
  });

  it("타사 자체 이미지 모델의 기존 응답 형식과 출력 크기를 유지한다", async () => {
    const fetch = mockImageApi();
    const baseUrl = "https://image-provider.test/v1";
    const imageModel = "provider-native-image";
    const result = await generateBackgroundImage({ ...settings, baseUrl, imageModel }, prompt, {
      size: "1024x1792", quality: "low",
    });
    expect(result.ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(baseUrl + "/images/generations");
    expect(JSON.parse(String(init?.body))).toEqual({
      model: imageModel, prompt, n: 1, quality: "low", size: "1024x1792", response_format: "b64_json",
    });
  });

  it("모델을 찾을 수 없으면 재시도 없이 404 오류를 반환", async () => {
    const fetch = mockImageApi().mockResolvedValue(Response.json({
      error: { message: "model_not_found" },
    }, { status: 404 }));
    const result = await generateBackgroundImage(settings, prompt, { quality: "low" });
    expect(result).toMatchObject({ ok: false, code: "http_error", error: expect.stringContaining("model_not_found") });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  describe.each([
    {
      provider: "공식 OpenAI",
      baseUrl: settings.baseUrl,
      imageModel: settings.imageModel,
      outputFormat: "png",
      responseFormat: null,
    },
    {
      provider: "GPT Image 호환 게이트웨이",
      baseUrl: "https://image-provider.test/v1",
      imageModel: "chatgpt-image-latest",
      outputFormat: null,
      responseFormat: null,
    },
    {
      provider: "타사 자체 이미지 모델",
      baseUrl: "https://image-provider.test/v1",
      imageModel: "provider-native-image",
      outputFormat: null,
      responseFormat: "b64_json",
    },
  ])("$provider", ({ baseUrl, imageModel, outputFormat, responseFormat }) => {
    it.each(["colorize", "repair"])("%s 편집에 제공자별 multipart 형식을 적용한다", async (operation) => {
      const fetch = mockImageApi();
      const providerSettings = { ...settings, baseUrl, imageModel };
      const result = operation === "colorize"
        ? await colorizeLineArt(providerSettings, dataUrl, prompt)
        : await repairStudioAiComicImageRegion({
          settings: providerSettings, sourceImageDataUrl: dataUrl, maskDataUrl: dataUrl, prompt, target: "hands", parentCandidateId: "panel",
          // 캔버스가 없는 시험 환경이라 마스크 뒤집기·결과 합성은 전부 칠한 2×2 픽셀로 바꿔 끼운다.
          io: {
            read: async (_dataUrl, size) => ({
              width: size?.width ?? 2,
              height: size?.height ?? 2,
              pixels: new Uint8ClampedArray((size?.width ?? 2) * (size?.height ?? 2) * 4).fill(255),
            }),
            write: () => dataUrl,
          },
        });
      expect(result.ok).toBe(true);
      expect(fetch).toHaveBeenCalledTimes(1);
      const [url, init] = fetch.mock.calls[0] ?? [];
      expect(url).toBe(baseUrl + "/images/edits");
      const form = init?.body;
      expect(form).toBeInstanceOf(FormData);
      if (form instanceof FormData) {
        expect(form.get("model")).toBe(imageModel);
        expect(form.get("output_format")).toBe(outputFormat);
        expect(form.get("response_format")).toBe(responseFormat);
        expect(form.has("quality")).toBe(false);
      }
    });
  });
});
