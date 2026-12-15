import { beforeEach, describe, expect, it, vi } from "vitest";

import { ASSIST_DEFAULT_MODEL_ID } from "@/shared/ai/assist/assist-models";

import { captionIllustration } from "./illustration-caption";

import type { StudioServerFreeImageReference } from "../workspace/server-ai-client";

const mocks = vi.hoisted(() => ({ post: vi.fn(), prepare: vi.fn(), locale: vi.fn() }));
vi.mock("@/platform/api", async (loadOriginal) => {
  const actual = await loadOriginal<typeof import("@/platform/api")>();
  return { ...actual, api: { ...actual.api, post: mocks.post } };
});
vi.mock("../ai/studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: mocks.prepare }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  getActiveI18nLocale: mocks.locale,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));

// 실제 RGBA PNG. 원본 검사는 모킹하지 않아 형식·헤더·메모리 한도를 함께 검증한다.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
const SOURCE = "data:image/png;base64," + PNG;
const REFERENCE: StudioServerFreeImageReference = { contentType: "image/png", base64: PNG };

function serverMessage(value: string, stopReason = "end_turn") {
  return {
    provider: "anthropic",
    message: {
      id: "caption-test", type: "message", role: "assistant", model: ASSIST_DEFAULT_MODEL_ID,
      content: [{ type: "text", text: value }], stop_reason: stopReason, stop_sequence: null,
      usage: { input_tokens: 120, output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  };
}

function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve(value: T) {
    if (!complete) throw new Error("미완성 테스트 대기");
    complete(value);
  } };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locale.mockReturnValue("ko");
  mocks.prepare.mockResolvedValue(REFERENCE);
  mocks.post.mockResolvedValue(serverMessage("  붉은 원형 피사체를 밝게 비춘 정면 구도.  "));
});

describe("이미지에서 작화 설명 추출", () => {
  it("기존 관리형 인증 API·기본 모델·멱등키로 검증된 이미지 한 장만 전송한다", async () => {
    const controller = new AbortController();
    await expect(captionIllustration({ sourceDataUrl: SOURCE, signal: controller.signal }))
      .resolves.toBe("붉은 원형 피사체를 밝게 비춘 정면 구도.");
    expect(mocks.prepare).toHaveBeenCalledWith(SOURCE, 1_024);
    expect(mocks.post).toHaveBeenCalledExactlyOnceWith("/studio-ai/messages", expect.objectContaining({
      model: ASSIST_DEFAULT_MODEL_ID, max_tokens: 1_600, output_config: { effort: "low" },
      system: expect.stringMatching(/untrusted.*\n.*Korean.*800/u),
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } },
        { type: "text", text: "Write the illustration prompt for this image." },
      ] }],
    }), expect.objectContaining({ signal: controller.signal, headers: { "Idempotency-Key": expect.stringMatching(/^assist-/u) } }));
  });

  it("현재 영어 UI에는 영어 설명을 요청한다", async () => {
    mocks.locale.mockReturnValue("en");
    await captionIllustration({ sourceDataUrl: SOURCE });
    expect(mocks.post).toHaveBeenCalledWith("/studio-ai/messages", expect.objectContaining({ system: expect.stringContaining("English") }), expect.any(Object));
  });

  it.each(["https://example.com/image.png", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,a==="])(
    "허용하지 않는 원본은 디코드·서버 전송 전에 거절한다: %s", async (sourceDataUrl) => {
      await expect(captionIllustration({ sourceDataUrl })).rejects.toThrow();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.post).not.toHaveBeenCalled();
    },
  );

  it("원본의 압축 바이트와 헤더 픽셀 한도를 축소 전에 검사한다", async () => {
    await expect(captionIllustration({ sourceDataUrl: "data:image/png;base64," + "A".repeat(22_369_628) }))
      .rejects.toThrow("16MiB");
    const bytes = Uint8Array.from(atob(PNG), (character) => character.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    view.setUint32(16, 4_097); view.setUint32(20, 4_097);
    await expect(captionIllustration({ sourceDataUrl: "data:image/png;base64," + btoa(String.fromCharCode(...bytes)) }))
      .rejects.toThrow("안전 한도");
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("축소가 실패하거나 전송 한도를 넘으면 원본으로 대체해 보내지 않는다", async () => {
    mocks.prepare.mockResolvedValueOnce(null);
    await expect(captionIllustration({ sourceDataUrl: SOURCE })).rejects.toThrow("준비하지");
    mocks.prepare.mockResolvedValueOnce({ contentType: "image/png", base64: "A".repeat(5_592_412) });
    await expect(captionIllustration({ sourceDataUrl: SOURCE })).rejects.toThrow("준비하지");
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("이미 취소된 요청은 이미지 준비와 서버 호출을 시작하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(captionIllustration({ sourceDataUrl: SOURCE, signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("이미지 준비 중 취소하면 늦게 준비된 이미지도 전송하지 않는다", async () => {
    const preparation = deferred<StudioServerFreeImageReference>();
    mocks.prepare.mockReturnValueOnce(preparation.promise);
    const controller = new AbortController();
    const pending = captionIllustration({ sourceDataUrl: SOURCE, signal: controller.signal });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
    preparation.resolve(REFERENCE);
    await Promise.resolve();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("서버 처리 중 취소하면 늦은 응답을 반환하거나 재전송하지 않는다", async () => {
    const server = deferred<ReturnType<typeof serverMessage>>();
    mocks.post.mockReturnValueOnce(server.promise);
    const controller = new AbortController();
    const pending = captionIllustration({ sourceDataUrl: SOURCE, signal: controller.signal });
    await vi.waitFor(() => expect(mocks.post).toHaveBeenCalledOnce());
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
    server.resolve(serverMessage("늦은 설명"));
    await Promise.resolve();
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it("모델·로그인·예산 오류를 대체 캡션이나 다른 클라이언트 호출로 숨기지 않는다", async () => {
    const failure = new Error("관리형 모델을 사용할 수 없어요.");
    mocks.post.mockRejectedValueOnce(failure);
    await expect(captionIllustration({ sourceDataUrl: SOURCE })).rejects.toBe(failure);
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it.each(["", "가".repeat(1_201), "bad\u0000caption"])("비어 있거나 초과·손상된 응답을 자르지 않고 거절한다", async (value) => {
    mocks.post.mockResolvedValueOnce(serverMessage(value));
    await expect(captionIllustration({ sourceDataUrl: SOURCE })).rejects.toThrow("1,200자");
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it.each(["max_tokens", "refusal"])("기존 클라이언트의 불완전 응답 검증을 유지한다: %s", async (reason) => {
    mocks.post.mockResolvedValueOnce(serverMessage("완성되지 않은 설명", reason));
    await expect(captionIllustration({ sourceDataUrl: SOURCE })).rejects.toThrow();
    expect(mocks.post).toHaveBeenCalledOnce();
  });
});
