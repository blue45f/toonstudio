// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";

import {
  hasValidCompositeImageMagicBytes,
  renderLocalizedEpisodeCompositeImages,
} from "./studio-episode-localization-composite-render";

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

function sampleLocalizedPages(): Record<string, PageState[]> {
  const makePage = (id: string, text: string): PageState => ({
    id,
    canvasW: 720,
    canvasH: 1200,
    bg: "#ffffff",
    bgGrad: ["#fdfcfb", "#f4f1ea"],
    groups: [],
    elements: [
      {
        id: "img-backup",
        type: "image",
        src: "data:image/png;base64,BACKUP",
        x: 0,
        y: 0,
        width: 720,
        height: 1200,
        rotation: 0,
        hidden: true,
        locked: true,
      },
      {
        id: "img-main",
        type: "image",
        src: "data:image/png;base64,CLEAN",
        x: 0,
        y: 0,
        width: 720,
        height: 1200,
        rotation: 0,
      },
      {
        id: "b1",
        type: "bubble",
        variant: "speech",
        text,
        x: 80,
        y: 120,
        width: 240,
        height: 100,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
    ],
  });

  return {
    en: [makePage("page-1", "Let's go!"), makePage("page-2", "To be continued")],
    ja: [makePage("page-1", "行こう！")],
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hasValidCompositeImageMagicBytes", () => {
  it("PNG와 WebP 매직 바이트를 정확히 판별하고 위조/불일치 헤더를 거부한다", () => {
    expect(hasValidCompositeImageMagicBytes(VALID_PNG_BYTES, "png")).toBe(true);
    expect(hasValidCompositeImageMagicBytes(VALID_WEBP_BYTES, "webp")).toBe(true);
    expect(hasValidCompositeImageMagicBytes(VALID_PNG_BYTES, "webp")).toBe(false);
    expect(hasValidCompositeImageMagicBytes(VALID_WEBP_BYTES, "png")).toBe(false);
    expect(hasValidCompositeImageMagicBytes(new Uint8Array([0xff, 0xd8, 0xff]), "png")).toBe(false);
    expect(hasValidCompositeImageMagicBytes(new Uint8Array(4), "webp")).toBe(false);
  });
});

describe("renderLocalizedEpisodeCompositeImages", () => {
  it("주입된 rasterizePage로 언어별 다중 페이지를 PNG/WebP 바이트로 합성하고 진행률을 보고한다", async () => {
    const progressEvents: { locale: string; pageIndex: number; done: number; total: number }[] = [];
    const rasterizePage = vi.fn(async (req) => ({
      bytes: req.format === "webp" ? VALID_WEBP_BYTES : VALID_PNG_BYTES,
      width: 720 * req.scale,
      height: 1200 * req.scale,
      mimeType: req.mimeType,
    }));

    const pngOut = await renderLocalizedEpisodeCompositeImages(
      {
        pagesByLocale: sampleLocalizedPages(),
        format: "png",
        scale: 2,
        onProgress: (p) => progressEvents.push(p),
      },
      { rasterizePage },
    );

    expect(pngOut.totalRendered).toBe(3);
    expect(pngOut.imagesByLocale.en).toHaveLength(2);
    expect(pngOut.imagesByLocale.ja).toHaveLength(1);
    expect(pngOut.imagesByLocale.en?.[0]?.width).toBe(1440);
    expect(pngOut.imagesByLocale.en?.[0]?.bytes).toEqual(VALID_PNG_BYTES);
    expect(progressEvents.map((e) => `${e.locale}:${e.done}/${e.total}`)).toEqual([
      "en:1/3",
      "en:2/3",
      "ja:3/3",
    ]);

    const webpOut = await renderLocalizedEpisodeCompositeImages(
      {
        pagesByLocale: sampleLocalizedPages(),
        locales: ["ja"],
        format: "webp",
      },
      { rasterizePage },
    );
    expect(webpOut.totalRendered).toBe(1);
    expect(webpOut.imagesByLocale.ja?.[0]?.mimeType).toBe("image/webp");
    expect(webpOut.imagesByLocale.ja?.[0]?.bytes).toEqual(VALID_WEBP_BYTES);
  });

  it("잘못된 매직 바이트나 MIME 불일치를 반환하면 오류를 던져 손상 출력을 차단한다", async () => {
    await expect(
      renderLocalizedEpisodeCompositeImages(
        { pagesByLocale: sampleLocalizedPages(), locales: ["ja"], format: "webp" },
        {
          rasterizePage: async () => ({
            bytes: VALID_PNG_BYTES,
            width: 720,
            height: 1200,
            mimeType: "image/webp",
          }),
        },
      ),
    ).rejects.toThrow(/시그니처/);
  });

  it("기본 2D 캔버스 경로는 배경·보이는 ImageEl만 직접 그리고 비이미지 레이어를 exportPageToSvg 오버레이로 합성한다", async () => {
    const drawCalls: unknown[][] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillRect: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      drawImage: vi.fn((...args: unknown[]) => drawCalls.push(args)),
      fillStyle: "" as string | CanvasGradient,
      globalAlpha: 1,
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
      if (tagName === "canvas") {
        const fakeCanvas = {
          width: 0,
          height: 0,
          getContext: () => mockCtx,
          toBlob: (cb: BlobCallback, mime?: string) => {
            cb(new Blob([VALID_PNG_BYTES], { type: mime ?? "image/png" }));
          },
        };
        return fakeCanvas as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    }) as typeof document.createElement);

    const loadedSrcs: string[] = [];
    class FakeImage {
      crossOrigin = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        loadedSrcs.push(value);
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:svg-overlay");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    const exportSvg = vi.fn(() => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1200"></svg>',
      skipped: [],
      fontFamilies: [],
      caveats: [],
      elementCount: 1,
    }));

    try {
      const rendered = await renderLocalizedEpisodeCompositeImages(
        { pagesByLocale: sampleLocalizedPages(), locales: ["ja"], format: "png" },
        { exportSvg },
      );

      expect(rendered.totalRendered).toBe(1);
      expect(rendered.imagesByLocale.ja?.[0]?.bytes).toEqual(VALID_PNG_BYTES);
      // 숨긴 백업(img-backup)은 로드하지 않고 보이는 img-main과 SVG 오버레이만 로드·합성한다.
      expect(loadedSrcs).toEqual(["data:image/png;base64,CLEAN", "blob:svg-overlay"]);
      expect(exportSvg).toHaveBeenCalledTimes(1);
      const svgInput = exportSvg.mock.calls[0]?.[0];
      expect(svgInput?.transparentBg).toBe(true);
      expect(svgInput?.elements.every((el: { type: string }) => el.type !== "image")).toBe(true);
      expect(drawCalls).toHaveLength(2);
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(revokeUrl).toHaveBeenCalledWith("blob:svg-overlay");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
