// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";

import {
  hasValidCompositeImageMagicBytes,
  renderLocalizedEpisodeCompositeImages,
  type RenderLocalizedEpisodeCompositeImagesDeps,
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
      beginPath: vi.fn(),
      rect: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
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

    const exportSvg = vi.fn<NonNullable<RenderLocalizedEpisodeCompositeImagesDeps["exportSvg"]>>(() => ({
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

  it("FrameEl(배경색·bg 포함) + ImageEl + BubbleEl 페이지에서 프레임 배경 → ImageEl → 투명 배경 테두리·말풍선 순서로 합성한다", async () => {
    const drawImageSources: string[] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      drawImage: vi.fn((img: { src?: string }) => {
        drawImageSources.push(img.src ?? "");
      }),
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

    class FakeImage {
      crossOrigin = "";
      private currentSrc = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      get src(): string {
        return this.currentSrc;
      }
      set src(value: string) {
        this.currentSrc = value;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const svgUrls = ["blob:svg-frame-bg", "blob:svg-overlay"];
    let urlIndex = 0;
    const createUrl = vi.spyOn(URL, "createObjectURL").mockImplementation(() => svgUrls[urlIndex++] ?? "blob:extra");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    const exportSvg = vi.fn<NonNullable<RenderLocalizedEpisodeCompositeImagesDeps["exportSvg"]>>(() => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1200"></svg>',
      skipped: [],
      fontFamilies: [],
      caveats: [],
      elementCount: 1,
    }));

    const originalFrame = {
      id: "frame-1",
      type: "frame" as const,
      x: 20,
      y: 20,
      width: 680,
      height: 1160,
      bgColor: "#fef3c7",
      bg: "data:image/png;base64,FRAME_BG",
      stroke: "#111111",
      strokeWidth: 4,
    };
    const pageWithFrame: PageState = {
      id: "page-frame",
      canvasW: 720,
      canvasH: 1200,
      bg: "#ffffff",
      bgGrad: null,
      groups: [],
      elements: [
        originalFrame,
        {
          id: "img-main",
          type: "image",
          src: "data:image/png;base64,CLEAN",
          x: 20,
          y: 20,
          width: 680,
          height: 1160,
          rotation: 0,
        },
        {
          id: "b1",
          type: "bubble",
          variant: "speech",
          text: "行こう！",
          x: 80,
          y: 120,
          width: 240,
          height: 100,
          fill: "#ffffff",
          textFill: "#111111",
          rotation: 0,
        },
      ],
    };

    try {
      const rendered = await renderLocalizedEpisodeCompositeImages(
        { pagesByLocale: { ja: [pageWithFrame] }, locales: ["ja"], format: "png" },
        { exportSvg },
      );

      expect(rendered.totalRendered).toBe(1);
      expect(exportSvg).toHaveBeenCalledTimes(2);

      // 첫 번째 exportSvg 호출에는 FrameEl만 전달된다.
      const firstCallInput = exportSvg.mock.calls[0]?.[0];
      expect(firstCallInput?.transparentBg).toBe(true);
      expect(firstCallInput?.elements).toHaveLength(1);
      expect(firstCallInput?.elements[0]?.type).toBe("frame");
      expect((firstCallInput?.elements[0] as { bgColor?: string; bg?: string }).bgColor).toBe("#fef3c7");
      expect((firstCallInput?.elements[0] as { bgColor?: string; bg?: string }).bg).toBe("data:image/png;base64,FRAME_BG");

      // 두 번째 exportSvg 호출의 FrameEl은 bgColor="transparent"이고 bg 키 자체가 제외된다.
      const secondCallInput = exportSvg.mock.calls[1]?.[0];
      expect(secondCallInput?.transparentBg).toBe(true);
      const secondFrame = secondCallInput?.elements.find(
        (el: { type: string }) => el.type === "frame",
      ) as Record<string, unknown> | undefined;
      expect(secondFrame).toBeDefined();
      expect(secondFrame?.bgColor).toBe("transparent");
      expect("bg" in (secondFrame ?? {})).toBe(false);
      expect(secondCallInput?.elements.some((el: { type: string }) => el.type === "bubble")).toBe(true);
      expect(secondCallInput?.elements.every((el: { type: string }) => el.type !== "image")).toBe(true);

      // 원본 페이지 FrameEl은 변형되지 않는다.
      expect(originalFrame.bgColor).toBe("#fef3c7");
      expect(originalFrame.bg).toBe("data:image/png;base64,FRAME_BG");

      // drawImage 호출 순서: 프레임 배경 레이어 → ImageEl → 말풍선·프레임 테두리 오버레이.
      expect(drawImageSources).toEqual([
        "blob:svg-frame-bg",
        "data:image/png;base64,CLEAN",
        "blob:svg-overlay",
      ]);
      expect(createUrl).toHaveBeenCalledTimes(2);
      expect(revokeUrl).toHaveBeenNthCalledWith(1, "blob:svg-frame-bg");
      expect(revokeUrl).toHaveBeenNthCalledWith(2, "blob:svg-overlay");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("패널 안 래스터 이미지에는 문서 좌표계 패널 클리핑(사각형·다각형)을 적용하고 noClip이면 클리핑을 생략한다", async () => {
    const ops: string[] = [];
    const mockCtx = {
      save: vi.fn(() => ops.push("save")),
      restore: vi.fn(() => ops.push("restore")),
      scale: vi.fn(),
      translate: vi.fn((x: number, y: number) => ops.push(`translate:${x},${y}`)),
      rotate: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(() => ops.push("beginPath")),
      rect: vi.fn((x: number, y: number, w: number, h: number) => ops.push(`rect:${x},${y},${w},${h}`)),
      moveTo: vi.fn((x: number, y: number) => ops.push(`moveTo:${x},${y}`)),
      lineTo: vi.fn((x: number, y: number) => ops.push(`lineTo:${x},${y}`)),
      closePath: vi.fn(() => ops.push("closePath")),
      clip: vi.fn(() => ops.push("clip")),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      drawImage: vi.fn((img: { src?: string }) => ops.push(`draw:${img.src ?? ""}`)),
      fillStyle: "" as string | CanvasGradient,
      globalAlpha: 1,
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
      if (tagName === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => mockCtx,
          toBlob: (cb: BlobCallback, mime?: string) => cb(new Blob([VALID_PNG_BYTES], { type: mime ?? "image/png" })),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    }) as typeof document.createElement);
    class FakeImage {
      crossOrigin = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = "";
      get src() { return this._src; }
      set src(value: string) { this._src = value; ops.push(`load:${value}`); queueMicrotask(() => this.onload?.()); }
    }
    vi.stubGlobal("Image", FakeImage);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:svg");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const exportSvg = vi.fn(() => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1200"></svg>',
      skipped: [],
      fontFamilies: [],
      caveats: [],
      elementCount: 1,
    }));

    const page: PageState = {
      id: "page-clip",
      canvasW: 720,
      canvasH: 1200,
      bg: "#ffffff",
      bgGrad: ["#ffffff", "#ffffff"],
      groups: [],
      elements: [
        { id: "f-poly", type: "frame", x: 100, y: 100, width: 400, height: 300, points: [0, 0, 400, 0, 360, 300, 40, 300] },
        { id: "img-clipped", type: "image", src: "data:image/png;base64,CLIP", x: 60, y: 80, width: 480, height: 360, rotation: 0 },
        { id: "img-noclip", type: "image", src: "data:image/png;base64,FREE", x: 60, y: 80, width: 480, height: 360, rotation: 0, noClip: true },
        { id: "f-hidden", type: "frame", x: 100, y: 600, width: 400, height: 300, hidden: true },
        { id: "img-hidden-frame", type: "image", src: "data:image/png;base64,HIDDEN_FRAME", x: 100, y: 600, width: 400, height: 300, rotation: 0, frameClipId: "f-hidden" },
        { id: "img-free-hidden-frame", type: "image", src: "data:image/png;base64,FREE_HIDDEN_FRAME", x: 100, y: 600, width: 400, height: 300, rotation: 0, frameClipId: "f-hidden", noClip: true },
        { id: "img-hidden-layer", type: "image", src: "data:image/png;base64,HIDDEN_LAYER", x: 100, y: 100, width: 400, height: 300, rotation: 0, hidden: true, noClip: true },
      ],
    };

    try {
      await renderLocalizedEpisodeCompositeImages(
        { pagesByLocale: { ko: [page] }, locales: ["ko"], format: "png" },
        { exportSvg },
      );
      // 다각형 패널 좌표가 문서 좌표계로 변환돼 translate/drawImage 전에 clip된다.
      const clipIdx = ops.indexOf("clip");
      const firstDrawIdx = ops.indexOf("draw:data:image/png;base64,CLIP");
      const firstTranslateIdx = ops.indexOf("translate:60,80");
      expect(clipIdx).toBeGreaterThan(-1);
      expect(ops).toContain("moveTo:100,100");
      expect(ops).toContain("lineTo:460,400");
      expect(ops).toContain("closePath");
      expect(clipIdx).toBeLessThan(firstTranslateIdx);
      expect(firstTranslateIdx).toBeLessThan(firstDrawIdx);
      // 숨겨진 컷에 명시 연결한 이미지와 숨긴 이미지 레이어는 로드조차 하지 않는다.
      for (const src of ["HIDDEN_FRAME", "HIDDEN_LAYER"]) {
        expect(ops).not.toContain(`load:data:image/png;base64,${src}`);
        expect(ops).not.toContain(`draw:data:image/png;base64,${src}`);
      }
      // noClip이면 숨겨진 컷에 연결돼 있어도 원본 SVG 계약처럼 그린다.
      expect(ops).toContain("draw:data:image/png;base64,FREE");
      expect(ops).toContain("draw:data:image/png;base64,FREE_HIDDEN_FRAME");
      expect(mockCtx.clip).toHaveBeenCalledTimes(1);

      // 숨긴 컷과 달리 실제로 끊긴 참조는 여전히 실패한다.
      const brokenPage: PageState = { ...page, elements: [
        ...page.elements,
        { id: "img-missing-frame", type: "image", src: "data:image/png;base64,MISSING_FRAME", x: 100, y: 100, width: 400, height: 300, rotation: 0, frameClipId: "missing-frame" },
      ] };
      await expect(renderLocalizedEpisodeCompositeImages(
        { pagesByLocale: { ko: [brokenPage] }, locales: ["ko"], format: "png" },
        { exportSvg },
      )).rejects.toThrow("원고에 연결된 컷을 찾을 수 없어요");
      expect(ops).not.toContain("load:data:image/png;base64,MISSING_FRAME");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
