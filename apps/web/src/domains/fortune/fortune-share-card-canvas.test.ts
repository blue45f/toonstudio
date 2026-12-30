// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { oklchToRgba, renderFortuneShareCardPng, serializeSvgMotif } from "./fortune-share-card-canvas";

import type { FortuneResult } from "./FortunePage";

vi.mock("@/shared/catalog/catalog-static", () => ({
  resolveAssetUrl: (url: string) => url,
}));

function makeMockContext() {
  const fills: string[] = [];
  const strokes: string[] = [];
  const drawnImages: Array<{ w: number; h: number }> = [];
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textAlign: "left",
    textBaseline: "top",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn((text: string) => fills.push(text)),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    drawImage: vi.fn((_img: unknown, ...args: number[]) => {
      const [w, h] = args.slice(-2);
      drawnImages.push({ w: w!, h: h! });
      strokes.push("drawImage");
    }),
  };
  return { ctx, fills, strokes, drawnImages };
}

const baseResult: FortuneResult = {
  interpretation: "오늘 그린 선이 생각보다 훨씬 단단하게 남을 거예요.",
  panels: [{ scene: null, lines: [{ characterId: "ara", speaker: "아라", text: "오늘 그린 선이 생각보다 훨씬 단단하게 남을 거예요." }] }],
  recommendations: [
    { id: "w1", title: "새벽의 펜촉" } as FortuneResult["recommendations"][number],
    { id: "w2", title: "잉크의 정원" } as FortuneResult["recommendations"][number],
  ],
};

const baseCharacter = {
  id: "ara",
  name: "아라",
  origin: "새벽 작업실",
  avatarUrl: "",
};

let lastMock = makeMockContext();
let mockImageOutcome: "load" | "error" | "hang" = "load";
let lastImageCrossOrigin: string | null = null;
let lastImageSrc = "";
let lastCanvas: HTMLCanvasElement | null = null;
const recordedHeights: number[] = [];

beforeEach(() => {
  lastMock = makeMockContext();
  mockImageOutcome = "load";
  lastImageCrossOrigin = null;
  lastImageSrc = "";
  lastCanvas = null;
  recordedHeights.length = 0;
  const originalCreateElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
    const el = originalCreateElement(tagName, options);
    if (tagName.toLowerCase() === "canvas") {
      lastCanvas = el as HTMLCanvasElement;
    }
    return el;
  }) as typeof document.createElement);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() => lastMock.ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(() => {
    if (lastCanvas) recordedHeights.push(lastCanvas.height);
    return "data:image/png;base64,MOCK";
  });

  class MockImage {
    naturalWidth = 200;
    naturalHeight = 100;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private _crossOrigin: string | null = null;
    set crossOrigin(value: string | null) {
      this._crossOrigin = value;
      lastImageCrossOrigin = value;
    }
    get crossOrigin() {
      return this._crossOrigin;
    }
    set src(value: string) {
      lastImageSrc = value;
      if (mockImageOutcome === "hang" || !value) return;
      queueMicrotask(() => {
        if (mockImageOutcome === "load") this.onload?.();
        else this.onerror?.();
      });
    }
  }
  vi.stubGlobal("Image", MockImage);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("oklchToRgba", () => {
  it("무채색과 알파 값을 sRGB 문자열로 바꾼다", () => {
    expect(oklchToRgba(1, 0, 0)).toBe("rgb(255, 255, 255)");
    expect(oklchToRgba(0, 0, 0)).toBe("rgb(0, 0, 0)");
    expect(oklchToRgba(0.84, 0.13, 162, 0.33)).toMatch(/^rgba\(\d+, \d+, \d+, 0\.33\)$/u);
  });
});

describe("renderFortuneShareCardPng", () => {
  it("오늘의 운세 카드를 3배 해상도 PNG 데이터 URL로 그린다", async () => {
    const dataUrl = await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        today: { score: 92, color: "청록", direction: "동쪽", time: "오후 3시", luckyNumber: 7 },
        iljin: { themeName: "집중의 날" },
      } as FortuneResult,
      character: baseCharacter,
      tab: "today",
      dateLabel: "2026년 12월 30일",
    });

    expect(dataUrl).toBe("data:image/png;base64,MOCK");
    expect(lastMock.ctx.scale).toHaveBeenCalledWith(3, 3);
    expect(lastMock.fills).toContain("✦ TOONSTUDIO");
    expect(lastMock.fills).toContain("92");
    expect(lastMock.fills).toContain("행운 컬러");
    expect(lastMock.fills).toContain("www.toonstudio.cloud/fortune");
  });

  it("가로로 긴 캐릭터 아바타를 DOM cover와 동일하게 중앙 정사각형으로 그린다", async () => {
    await renderFortuneShareCardPng({
      result: baseResult,
      character: { ...baseCharacter, avatarUrl: "https://cdn.example.com/ara.png" },
      tab: "prescription",
      dateLabel: "2026년 12월 30일",
    });

    expect(lastMock.ctx.drawImage).toHaveBeenCalledWith(
      expect.anything(), 50, 0, 100, 100, expect.any(Number), expect.any(Number), 54, 54,
    );
  });

  it("아바타 이미지 로드에 실패해도 예외 없이 이니셜 폴백으로 그린다", async () => {
    mockImageOutcome = "error";
    const dataUrl = await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        today: { score: 80, color: "남색", direction: "북쪽", time: "저녁", luckyNumber: 4 },
      } as FortuneResult,
      character: { ...baseCharacter, avatarUrl: "https://cdn.example.com/ara.png" },
      tab: "today",
      dateLabel: "2026년 12월 30일",
      cacheBust: true,
    });

    expect(dataUrl).toBe("data:image/png;base64,MOCK");
    expect(lastImageCrossOrigin).toBe("anonymous");
    expect(lastImageSrc).toContain("?_cb=");
    expect(lastMock.fills).toContain("아");
  });

  it("사주·궁합·별자리·처방 탭과 긴 대사 말줄임을 처리한다", async () => {
    const longQuote = "가".repeat(90);
    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        panels: [{ lines: [{ characterId: "danwoo", speaker: "단우", text: longQuote }] }],
        recommendations: [],
        saju: {
          dayPillar: { kanKorean: "갑", jiKorean: "자" },
          elementsRatio: { wood: 30, fire: 20, earth: 10, metal: 25, water: 15 },
        },
        analysis: { strength: "신강", usefulElementEn: "water", usefulElement: "수", personality: "결단이 빠른 타입" },
      } as unknown as FortuneResult,
      character: baseCharacter,
      tab: "saju",
      dateLabel: "2026년 12월 30일",
    });
    expect(lastMock.fills).toContain("갑자");
    expect(lastMock.fills.some((text) => text.includes("…"))).toBe(true);

    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        compat: { score: 88, grade: "찰떡", factors: ["서로 속도를 맞춰 줍니다."] },
        mySaju: { dayPillar: { kanKorean: "갑", jiKorean: "자" } },
        partnerSaju: { dayPillar: { kanKorean: "을", jiKorean: "축" } },
      } as FortuneResult,
      character: baseCharacter,
      tab: "compatibility",
      dateLabel: "2026년 12월 30일",
    });
    expect(lastMock.fills).toContain("88");

    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        zodiac: { glyph: "♈", score: 77, ko: "양자리", element: "불", traits: ["도전", "열정"] },
      } as FortuneResult,
      character: baseCharacter,
      tab: "zodiac",
      dateLabel: "2026년 12월 30일",
    });
    expect(lastMock.fills).toContain("양자리 · 불의 별자리");

    await renderFortuneShareCardPng({
      result: { ...baseResult, query: "마감이 코앞인데 콘티가 안 풀려요." },
      character: baseCharacter,
      tab: "prescription",
      dateLabel: "2026년 12월 30일",
    });
    expect(lastMock.fills).toContain("진단된 고민");
  });

  it("타로 카드의 Lucide SVG 모티프를 [data-tarot-motif]에서 우선 조회해 캔버스에 그린다", async () => {
    const cardElement = document.createElement("div");
    cardElement.innerHTML =
      '<svg data-deco="true"><rect width="1" height="1"/></svg>'
      + '<span data-tarot-motif=""><svg viewBox="0 0 24 24" stroke="currentColor"><circle cx="12" cy="12" r="9"/></svg></span>';

    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        card: { id: 1, name: "마법사", nameEn: "The Magician", type: "reversed", keywords: ["집중", "시작"] },
      } as FortuneResult,
      character: baseCharacter,
      tab: "tarot",
      dateLabel: "2026년 12월 30일",
      cardElement,
    });

    expect(lastImageSrc).toContain("data:image/svg+xml;charset=utf-8,");
    const decoded = decodeURIComponent(lastImageSrc);
    expect(decoded).toContain("<circle");
    expect(decoded).not.toContain("data-deco");
    expect(decoded).not.toContain('stroke="currentColor"');
    expect(lastMock.ctx.rotate).toHaveBeenCalledWith(Math.PI);
    expect(lastMock.drawnImages).toContainEqual({ w: 36, h: 36 });
  });

  it("타로 단일 카드 키워드 칩이 3줄로 줄바꿈되면 높이를 확장하고 캔버스 메모리를 정리한다", async () => {
    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        card: {
          id: 2,
          name: "여사제",
          nameEn: "The High Priestess",
          type: "upright",
          keywords: [
            "아주긴키워드첫번째줄을가득채우는문자열",
            "아주긴키워드두번째줄을가득채우는문자열",
            "아주긴키워드세번째줄을가득채우는문자열",
          ],
        },
      } as unknown as FortuneResult,
      character: baseCharacter,
      tab: "tarot",
      dateLabel: "2026년 12월 30일",
      pixelRatio: 9,
    });

    // pixelRatio 상한 4 클램핑 확인 + finally 메모리 해제
    expect(lastMock.ctx.scale).toHaveBeenCalledWith(4, 4);
    expect(lastCanvas?.width).toBe(0);
    expect(lastCanvas?.height).toBe(0);

    const wrappedHeight = recordedHeights[0]!;
    recordedHeights.length = 0;
    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        card: {
          id: 2,
          name: "여사제",
          nameEn: "The High Priestess",
          type: "upright",
          keywords: ["짧음"],
        },
      } as unknown as FortuneResult,
      character: baseCharacter,
      tab: "tarot",
      dateLabel: "2026년 12월 30일",
      pixelRatio: 4,
    });
    expect(wrappedHeight).toBeGreaterThan(recordedHeights[0]!);
  });

  it("이모지 서로게이트 쌍을 자를 때 깨진 대체 문자(\\uFFFD)를 만들지 않고 우측 텍스트를 말줄임한다", async () => {
    await renderFortuneShareCardPng({
      result: {
        ...baseResult,
        panels: [{ lines: [{ characterId: "ara", speaker: "아라", text: "🔮".repeat(80) }] }],
        recommendations: [],
        today: { score: 99, color: "금색", direction: "남쪽", time: "오전", luckyNumber: 9 },
        iljin: { themeName: "매우 긴 일진 테마 이름이 좌측 점수와 절대 겹치지 않도록 오른쪽에서 안전하게 말줄임되어야 합니다" },
      } as unknown as FortuneResult,
      character: { ...baseCharacter, name: "✨아라" },
      tab: "today",
      dateLabel: "2026년 12월 30일",
    });

    expect(lastMock.fills).toContain("✨");
    expect(lastMock.fills.every((text) => !text.includes("\uFFFD"))).toBe(true);
    expect(lastMock.fills.some((text) => text.startsWith("매우 긴 일진") && text.endsWith("…"))).toBe(true);
  });

  it("아바타 이미지 응답이 지연되면 6초 타임아웃 후 null 폴백으로 끝난다", async () => {
    vi.useFakeTimers();
    mockImageOutcome = "hang";
    try {
      const pending = renderFortuneShareCardPng({
        result: {
          ...baseResult,
          today: { score: 75, color: "보라", direction: "서쪽", time: "밤", luckyNumber: 3 },
        } as unknown as FortuneResult,
        character: { ...baseCharacter, avatarUrl: "https://cdn.example.com/slow.png" },
        tab: "today",
        dateLabel: "2026년 12월 30일",
      });
      await vi.advanceTimersByTimeAsync(6000);
      await expect(pending).resolves.toBe("data:image/png;base64,MOCK");
      expect(lastMock.fills).toContain("아");
    } finally {
      vi.useRealTimers();
    }
  });

  it("serializeSvgMotif는 위험 태그·이벤트 속성·외부 링크를 제거하고 속성값 currentColor만 바꾼다", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("onload", "alert(1)");
    svg.setAttribute("href", "https://evil.example/x.svg");
    svg.innerHTML =
      '<script>alert(1)</script>'
      + '<foreignObject><div>bad</div></foreignObject>'
      + '<title>currentColor</title>'
      + '<path d="M0 0h10" stroke="currentColor" fill="currentColor" onclick="evil()" xlink:href="https://evil.example/y"/>';

    const dataUrl = serializeSvgMotif(svg, "rgb(10, 20, 30)", 30);
    expect(dataUrl).not.toBeNull();
    const decoded = decodeURIComponent(dataUrl!);
    expect(decoded).not.toContain("<script");
    expect(decoded).not.toContain("<foreignObject");
    expect(decoded).not.toContain("onload");
    expect(decoded).not.toContain("onclick");
    expect(decoded).not.toContain("https://evil.example");
    expect(decoded).toContain("<title>currentColor</title>");
    expect(decoded).toContain('stroke="rgb(10, 20, 30)"');
    expect(decoded).toContain('fill="rgb(10, 20, 30)"');
  });
});
