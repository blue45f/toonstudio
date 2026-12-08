import { Buffer } from "node:buffer";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildEdSpeechBubbleExportSvg,
  createDefaultEdProceduralBubbleParams,
  exportEdSpeechBubbleAsset,
} from "../studio-smart-editor-magic-suite";

const { verifySvgSafety } = vi.hoisted(() => ({
  verifySvgSafety: vi.fn<(source: string, options?: { readonly useWasm?: boolean }) => { readonly safe: boolean }>(
    () => ({ safe: true }),
  ),
}));
vi.mock("@toonstudio/studio-engine-vello", () => ({ verifySvgSafety }));

const pngBytes = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmBQAAAAASUVORK5CYII=", "base64",
));
const webpBytes = new Uint8Array(Buffer.from(
  "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64",
));
const params = createDefaultEdProceduralBubbleParams();

function browserHarness() {
  const objectUrls = new Map<string, Blob>();
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    if (!(blob instanceof Blob)) throw new TypeError("Expected an SVG Blob");
    const url = `blob:bubble-${objectUrls.size}`;
    objectUrls.set(url, blob);
    return url;
  });
  const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  const context = { drawImage: vi.fn() };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    toBlob: vi.fn((callback: BlobCallback, mimeType: string) => {
      const bytes = mimeType === "image/webp" ? webpBytes : pngBytes;
      queueMicrotask(() => callback(new Blob([bytes], { type: mimeType })));
    }),
  };
  const createElement = vi.fn(() => canvas);
  const loading = { fail: false, throwOnSource: false, zeroSize: false };
  class TestImage {
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(url: string) {
      if (loading.throwOnSource) throw new Error("image source failed");
      const blob = objectUrls.get(url);
      if (!blob) throw new Error("missing SVG object URL");
      void blob.text().then((svg) => {
        this.naturalWidth = loading.zeroSize ? 0 : Number(/width="(\d+)"/.exec(svg)?.[1]);
        this.naturalHeight = loading.zeroSize ? 0 : Number(/height="(\d+)"/.exec(svg)?.[1]);
        if (loading.fail) this.onerror?.();
        else this.onload?.();
      });
    }
  }
  vi.stubGlobal("document", { createElement });
  vi.stubGlobal("Image", TestImage);
  return { canvas, context, createElement, createObjectURL, revokeObjectURL, loading };
}

beforeEach(() => {
  verifySvgSafety.mockReset();
  verifySvgSafety.mockReturnValue({ safe: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("말풍선 내보내기 안전성", () => {
  it.each(["svg", "png", "webp"] as const)("안전하지 않은 SVG의 %s 내보내기를 차단한다", async (format) => {
    const browser = browserHarness();
    verifySvgSafety.mockReturnValue({ safe: false });
    await expect(exportEdSpeechBubbleAsset(params, format)).rejects.toThrow("안전성 검증");
    expect(verifySvgSafety).toHaveBeenCalledWith(expect.any(String), { useWasm: false });
    expect(browser.createObjectURL).not.toHaveBeenCalled();
    expect(browser.createElement).not.toHaveBeenCalled();
  });

  it.each(["svg", "png", "webp"] as const)("검증기 오류를 %s 성공으로 바꾸지 않는다", async (format) => {
    const browser = browserHarness();
    verifySvgSafety.mockImplementation(() => { throw new Error("audit unavailable"); });
    await expect(exportEdSpeechBubbleAsset(params, format)).rejects.toThrow("audit unavailable");
    expect(browser.createObjectURL).not.toHaveBeenCalled();
  });

  it("브라우저 없이도 검증된 SVG는 UTF-8 SVG 데이터로 반환한다", async () => {
    vi.stubGlobal("document", undefined);
    const result = await exportEdSpeechBubbleAsset(params, "svg", { dialogueText: "안녕 <script>" });
    expect(result.mimeType).toBe("image/svg+xml");
    expect(result.blob.type).toBe(result.mimeType);
    expect(result.safeSvgAuditPassed).toBe(true);
    expect(await result.blob.text()).toContain("안녕 &lt;script&gt;");
  });

  it.each(["png", "webp"] as const)("브라우저가 없으면 SVG를 %s로 잘못 표시하지 않는다", async (format) => {
    vi.stubGlobal("document", undefined);
    await expect(exportEdSpeechBubbleAsset(params, format)).rejects.toThrow("이 환경");
  });
});

describe("말풍선 래스터 형식과 크기", () => {
  it.each(["png", "webp"] as const)("요청한 %s MIME과 실제 시그니처를 반환한다", async (format) => {
    const browser = browserHarness();
    const result = await exportEdSpeechBubbleAsset(params, format);
    expect(result.blob.type).toBe(`image/${format}`);
    expect(result.mimeType).toBe(result.blob.type);
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(format === "png" ? pngBytes : webpBytes);
    expect(browser.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:bubble-0");
  });

  it.each([[0.25, 1], [2, 2], [99, 4]])("꼬리와 SVG 여백을 포함한 원래 비율에 배율 %s를 적용한다", async (scale, expectedScale) => {
    const browser = browserHarness();
    const extendedTail = { ...params, tailTipOffset: [-240, 350] as const };
    const svg = buildEdSpeechBubbleExportSvg(extendedTail);
    const width = Number(/width="(\d+)"/.exec(svg)?.[1]);
    const height = Number(/height="(\d+)"/.exec(svg)?.[1]);
    await exportEdSpeechBubbleAsset(extendedTail, "png", { scale });
    expect(browser.canvas.width).toBe(width * expectedScale);
    expect(browser.canvas.height).toBe(height * expectedScale);
    expect(browser.context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, width * expectedScale, height * expectedScale);
  });

  it("브라우저의 WebP 대신 PNG 반환을 성공으로 보고하지 않는다", async () => {
    const browser = browserHarness();
    browser.canvas.toBlob.mockImplementation((callback) => callback(new Blob([pngBytes], { type: "image/png" })));
    await expect(exportEdSpeechBubbleAsset(params, "webp")).rejects.toThrow("형식과 실제");
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it.each(["png", "webp"] as const)("MIME만 %s인 SVG 바이트를 거부한다", async (format) => {
    const browser = browserHarness();
    browser.canvas.toBlob.mockImplementation((callback) => callback(new Blob(["<svg></svg>"], { type: `image/${format}` })));
    await expect(exportEdSpeechBubbleAsset(params, format)).rejects.toThrow("형식과 실제");
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])("유한하지 않은 배율 %s를 거부한다", async (scale) => {
    const browser = browserHarness();
    await expect(exportEdSpeechBubbleAsset(params, "png", { scale })).rejects.toThrow("유한한 숫자");
    expect(browser.createObjectURL).not.toHaveBeenCalled();
  });

  it("잘못된 이미지 크기를 빈 캔버스로 내보내지 않는다", async () => {
    const browser = browserHarness();
    browser.loading.zeroSize = true;
    await expect(exportEdSpeechBubbleAsset(params, "png")).rejects.toThrow("크기");
    expect(browser.createElement).not.toHaveBeenCalled();
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });
});

describe("말풍선 래스터 실패 처리", () => {
  it("이미지 로드 오류를 reject하고 객체 URL을 해제한다", async () => {
    const browser = browserHarness();
    browser.loading.fail = true;
    await expect(exportEdSpeechBubbleAsset(params, "png")).rejects.toThrow("불러오지 못");
    expect(browser.context.drawImage).not.toHaveBeenCalled();
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it("이미지 주소 설정 오류도 reject하고 객체 URL을 해제한다", async () => {
    const browser = browserHarness();
    browser.loading.throwOnSource = true;
    await expect(exportEdSpeechBubbleAsset(params, "png")).rejects.toThrow("image source failed");
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it("drawImage 예외가 내보내기 Promise를 대기 상태로 남기지 않는다", async () => {
    const browser = browserHarness();
    browser.context.drawImage.mockImplementation(() => { throw new Error("draw failed"); });
    await expect(exportEdSpeechBubbleAsset(params, "png")).rejects.toThrow("draw failed");
    expect(browser.canvas.toBlob).not.toHaveBeenCalled();
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it("인코더가 null을 반환하면 실패 처리한다", async () => {
    const browser = browserHarness();
    browser.canvas.toBlob.mockImplementation((callback) => callback(null));
    await expect(exportEdSpeechBubbleAsset(params, "png")).rejects.toThrow("인코딩");
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });

  it("인코더의 동기 예외도 reject하고 객체 URL을 해제한다", async () => {
    const browser = browserHarness();
    browser.canvas.toBlob.mockImplementation(() => { throw new Error("encode failed"); });
    await expect(exportEdSpeechBubbleAsset(params, "png")).rejects.toThrow("encode failed");
    expect(browser.revokeObjectURL).toHaveBeenCalledOnce();
  });
});

describe("실제 SVG 구조 검사와 내보내기 연결", () => {
  it.each([true, false])("투명 배경 %s인 생성 SVG와 이스케이프한 대사가 구조 검사를 통과한다", async (transparentBackground) => {
    const actual = await vi.importActual<typeof import("@toonstudio/studio-engine-vello")>("@toonstudio/studio-engine-vello");
    const dom = new JSDOM();
    vi.stubGlobal("DOMParser", dom.window.DOMParser);
    verifySvgSafety.mockImplementation(actual.verifySvgSafety);
    try {
      const result = await exportEdSpeechBubbleAsset(params, "svg", {
        transparentBackground,
        dialogueText: "안녕 <script> & 하늘빛!",
      });
      expect(result.safeSvgAuditPassed).toBe(true);
      expect(result.blob.type).toBe("image/svg+xml");
      expect(actual.verifySvgSafety(await result.blob.text(), { useWasm: false }).safe).toBe(true);
    } finally {
      dom.window.close();
    }
  });

  it.each(["svg", "png", "webp"] as const)("XML 파서가 없으면 실제 검증기가 %s 내보내기를 차단한다", async (format) => {
    const actual = await vi.importActual<typeof import("@toonstudio/studio-engine-vello")>("@toonstudio/studio-engine-vello");
    vi.stubGlobal("DOMParser", undefined);
    verifySvgSafety.mockImplementation(actual.verifySvgSafety);
    await expect(exportEdSpeechBubbleAsset(params, format)).rejects.toThrow("안전성 검증");
  });
});
