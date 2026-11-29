import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import {
  colorizeLineArtWithFreeImage,
  composeStudioFreeColorizePrompt,
  isStudioFreeColorizeSourcePainted,
  overlayStudioFreeColorizeLines,
  planStudioFreeColorizePlacement,
  studioFreeColorizeLineFactor,
  studioFreeColorizePaperColor,
  studioFreeColorizePaperLuminance,
  studioFreeColorizeResultCrop,
  type StudioFreeColorizeImageIo,
} from "./studio-ai-free-image-colorize";

const LINE_ART = "data:image/png;base64,bGluZS1hcnQ=";
const FREE_RESULT = {
  image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/png", width: 1024, height: 1024 },
  provider: "cloudflare",
  model: "@cf/black-forest-labs/flux-2-klein-4b",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function fakeIo(width: number, height: number, painted = false) {
  const calls: {
    squareEdge?: number;
    placement?: unknown;
    composed?: { result: string; lineArt: string; placement: unknown; lineOverlay: boolean };
  } = {};
  const io: StudioFreeColorizeImageIo = {
    inspect: async () => ({ width, height, painted }),
    squareReference: async (_dataUrl, placement, edge) => {
      calls.squareEdge = edge;
      calls.placement = placement;
      return "c3F1YXJl";
    },
    compose: async (result, lineArt, placement, lineOverlay) => {
      calls.composed = { result, lineArt, placement, lineOverlay };
      return "data:image/png;base64,Y29sb3JlZA==";
    },
  };
  return { io, calls };
}

type Rgb = readonly [number, number, number];

/** 같은 색 픽셀 count개로 된 RGBA. */
function pixels(count: number, rgb: Rgb): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(count * 4);
  for (let index = 0; index < count; index += 1) rgba.set([rgb[0], rgb[1], rgb[2], 255], index * 4);
  return rgba;
}

/** width×height 표본: paper 바탕에 paint(x, y)가 돌려준 색을 칠한다. */
function sample(width: number, height: number, paper: Rgb, paint: (x: number, y: number) => Rgb | null) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const rgb = paint(x, y) ?? paper;
      rgba.set([rgb[0], rgb[1], rgb[2], 255], (y * width + x) * 4);
    }
  }
  return { rgba, width, height };
}

/** 8px 간격의 1px 가로·세로 선(선화). */
const gridLines = (color: Rgb) => (x: number, y: number) => (x % 8 === 0 || y % 8 === 0 ? color : null);

describe("무료 자동 채색 — 배치와 프롬프트", () => {
  it("선화를 긴 변 크기 정사각형 가운데 둔다", () => {
    expect(planStudioFreeColorizePlacement(800, 600)).toEqual({ side: 800, x: 0, y: 100, width: 800, height: 600 });
    expect(planStudioFreeColorizePlacement(601, 1000)).toEqual({ side: 1000, x: 199, y: 0, width: 601, height: 1000 });
    expect(planStudioFreeColorizePlacement(0, 10)).toBeNull();
  });

  it("유지 지시를 앞에 두고 긴 채색 지시는 서버 상한 안으로 자른다", () => {
    const prompt = composeStudioFreeColorizePrompt("silver hair, navy school uniform");
    expect(prompt.indexOf("Keep every line")).toBeLessThan(prompt.indexOf("Coloring: silver hair"));
    expect(prompt).toContain("black-and-white line art");
    expect(composeStudioFreeColorizePrompt("x".repeat(5_000)).length).toBeLessThanOrEqual(2_000);
  });

  it("이미 채색된 그림이면 다시 칠하는 문장으로 쓴다", () => {
    const prompt = composeStudioFreeColorizePrompt("sunset palette", true);
    expect(prompt).toContain("colored webtoon panel");
    expect(prompt).toContain("Recolor the drawing");
    expect(prompt).not.toContain("black-and-white line art");
  });
});

describe("무료 자동 채색 — 선 고르기와 색 판별", () => {
  it("선화·누런 종이 스캔·색 선 선화·회색 톤 선화는 선화로 본다", () => {
    const painted = (fixture: { rgba: Uint8ClampedArray; width: number; height: number }) =>
      isStudioFreeColorizeSourcePainted(fixture.rgba, fixture.width, fixture.height);
    expect(painted(sample(64, 64, [255, 255, 255], gridLines([20, 20, 20])))).toBe(false);
    // 누런 종이(236,222,190)·오래된 만화 원고(232,214,178): 종이 색에 맞추면 흰 종이와 같다.
    expect(painted(sample(64, 64, [236, 222, 190], gridLines([55, 45, 35])))).toBe(false);
    expect(painted(sample(64, 64, [232, 214, 178], gridLines([45, 38, 30])))).toBe(false);
    // 갈색·남색 선(웹툰에서 흔한 선 색): 1px 선은 칠한 면이 아니다.
    expect(painted(sample(64, 64, [255, 255, 255], gridLines([90, 60, 40])))).toBe(false);
    expect(painted(sample(64, 64, [255, 255, 255], gridLines([35, 40, 85])))).toBe(false);
    // 회색 스크린톤이 절반을 덮어도 종이가 40% 넘게 남으면 선화다.
    expect(painted(sample(64, 64, [255, 255, 255], (x) => (x < 30 ? [150, 150, 150] : null)))).toBe(false);
    expect(isStudioFreeColorizeSourcePainted(new Uint8ClampedArray(0), 0, 0)).toBe(false);
  });

  it("채색 그림과 밤 장면·채도 낮은 회상 장면 같은 어두운 그림은 이미 칠한 그림으로 본다", () => {
    const painted = (fixture: { rgba: Uint8ClampedArray; width: number; height: number }) =>
      isStudioFreeColorizeSourcePainted(fixture.rgba, fixture.width, fixture.height);
    // 흰 칸에 캐릭터를 4%만 칠해도 칠한 면이다.
    expect(painted(sample(50, 50, [255, 255, 255], (x, y) => (x >= 20 && x < 30 && y >= 20 && y < 30 ? [220, 80, 60] : null)))).toBe(true);
    expect(painted(sample(64, 64, [90, 140, 210], (x) => (x < 20 ? [240, 200, 170] : null)))).toBe(true);
    // 채도가 0.12를 넘지 않는 어두운 남색 밤 장면: 종이가 거의 없다.
    expect(painted(sample(64, 64, [20, 24, 46], (x, y) => ((x + y) % 9 === 0 ? [150, 130, 125] : null)))).toBe(true);
    // 채도 낮은 회상 장면(회갈색 톤).
    expect(painted(sample(64, 64, [150, 140, 128], (x) => (x < 16 ? [196, 186, 172] : null)))).toBe(true);
  });

  it("종이 색은 밝은 픽셀이 절반을 넘을 때만 그 중앙값으로 잡는다", () => {
    expect(studioFreeColorizePaperColor(sample(10, 10, [236, 222, 190], (x) => (x === 0 ? [40, 40, 40] : null)).rgba)).toEqual([236, 222, 190]);
    expect(studioFreeColorizePaperColor(sample(10, 10, [20, 24, 46], () => null).rgba)).toEqual([255, 255, 255]);
  });

  it("선은 종이 대비 원래 어둡기 그대로 곱하고, 종이결은 버린다", () => {
    expect(studioFreeColorizeLineFactor(255, 255, 255)).toBe(1); // 종이
    expect(studioFreeColorizeLineFactor(248, 248, 248)).toBe(1); // 종이결(종이보다 0.04 안쪽)
    expect(studioFreeColorizeLineFactor(0, 0, 0)).toBe(0); // 먹선
    // 연필 선(밝기 0.45)·옅은 연필(0.6)도 원래 어둡기 그대로 돌아온다.
    expect(studioFreeColorizeLineFactor(115, 115, 115)).toBeCloseTo(115 / 255, 5);
    expect(studioFreeColorizeLineFactor(153, 153, 153)).toBeCloseTo(153 / 255, 5);
    // 안티에일리어싱 가장자리(밝기 0.9)는 섞는다.
    const edge = studioFreeColorizeLineFactor(230, 230, 230);
    expect(edge).toBeGreaterThan(230 / 255);
    expect(edge).toBeLessThan(1);
    // 누런 종이(밝기 0.88)에서는 종이가 결과를 물들이지 않고, 선은 종이 대비 어둡기로 곱한다.
    expect(studioFreeColorizeLineFactor(224, 224, 224, 224 / 255)).toBe(1);
    expect(studioFreeColorizeLineFactor(51, 51, 51, 224 / 255)).toBeCloseTo(51 / 224, 5);
  });

  it("종이 밝기는 선화 밝기 분포의 90번째 백분위로 잰다", () => {
    expect(studioFreeColorizePaperLuminance(sample(10, 10, [255, 255, 255], (x) => (x === 0 ? [0, 0, 0] : null)).rgba)).toBe(1);
    expect(studioFreeColorizePaperLuminance(sample(10, 10, [224, 224, 224], (x) => (x === 0 ? [0, 0, 0] : null)).rgba)).toBeCloseTo(224 / 255, 5);
  });

  it("선화의 선만 결과 색에 곱하고 불투명도는 건드리지 않는다", () => {
    const result = new Uint8ClampedArray([...pixels(8, [200, 100, 50]), 200, 100, 50, 128]);
    const lines = new Uint8ClampedArray([...pixels(8, [255, 255, 255]), 0, 0, 0, 255]);
    overlayStudioFreeColorizeLines(result, lines);
    expect([...result.subarray(0, 4)]).toEqual([200, 100, 50, 255]);
    expect([...result.subarray(32, 36)]).toEqual([0, 0, 0, 128]);
  });

  it("결과에서 떼어 낼 자리는 결과 픽셀 경계 안쪽으로 반올림해 여백을 섞지 않는다", () => {
    // 800×600은 1024 결과에서 y 128~896에 정확히 맞는다.
    expect(studioFreeColorizeResultCrop({ side: 800, x: 0, y: 100, width: 800, height: 600 }, 1024)).toEqual({ x: 0, y: 128, width: 1024, height: 768 });
    // 301×200: 경계가 픽셀 중간에 걸리면 안쪽으로 줄인다(y 170.1→171, 850.5→850).
    expect(studioFreeColorizeResultCrop({ side: 301, x: 0, y: 50, width: 301, height: 200 }, 1024)).toEqual({ x: 0, y: 171, width: 1024, height: 679 });
    // 아주 작은 그림도 1픽셀은 남긴다.
    expect(studioFreeColorizeResultCrop({ side: 3, x: 1, y: 0, width: 1, height: 3 }, 2)).toEqual({ x: 1, y: 0, width: 1, height: 2 });
  });
});

describe("무료 자동 채색 — 요청과 합성", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
  });

  function stubFreeImage() {
    const bodies: Array<{ prompt: string; references: unknown[] }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      bodies.push(JSON.parse(await request.clone().text()) as { prompt: string; references: unknown[] });
      return json(FREE_RESULT);
    }));
    return bodies;
  }

  it("선화를 정사각형 참조 한 장으로 보내고, 결과를 선화 자리만 잘라 원래 선을 얹어 돌려준다", async () => {
    const bodies = stubFreeImage();
    const { io, calls } = fakeIo(800, 600);

    const result = await colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io });

    expect(result).toEqual({ ok: true, data: { dataUrl: "data:image/png;base64,Y29sb3JlZA==" } });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.references).toEqual([{ contentType: "image/jpeg", base64: "c3F1YXJl" }]);
    expect(bodies[0]!.prompt).toContain("Coloring: silver hair");
    expect(bodies[0]!.prompt).toContain("black-and-white line art");
    expect(calls.squareEdge).toBe(504);
    expect(calls.placement).toEqual({ side: 800, x: 0, y: 100, width: 800, height: 600 });
    expect(calls.composed?.lineArt).toBe(LINE_ART);
    // 결과에서 잘라 낼 자리는 참조에 둔 자리와 같아야 색이 원래 선과 맞는다.
    expect(calls.composed?.placement).toEqual({ side: 800, x: 0, y: 100, width: 800, height: 600 });
    expect(calls.composed?.lineOverlay).toBe(true);
    expect(calls.composed?.result).toMatch(/^data:image\/png;base64,/u);
  });

  it("이미 채색된 그림은 선을 곱하지 않고 다시 칠하기 프롬프트로 보낸다(이전 색이 검게 겹치지 않게)", async () => {
    const bodies = stubFreeImage();
    const { io, calls } = fakeIo(640, 480, true);

    const result = await colorizeLineArtWithFreeImage(LINE_ART, "sunset palette", { referenceMaxEdge: 512, io });

    expect(result.ok).toBe(true);
    expect(bodies[0]!.prompt).toContain("Recolor the drawing");
    expect(calls.composed?.lineOverlay).toBe(false);
  });

  it("data URL이 아니거나 지시가 비었으면 요청하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    await expect(colorizeLineArtWithFreeImage("https://example.invalid/line.png", "silver hair", { referenceMaxEdge: 512, io: fakeIo(10, 10).io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: "채색할 이미지가 없습니다." });
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "   ", { referenceMaxEdge: 512, io: fakeIo(10, 10).io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: "채색 지시 프롬프트를 입력하세요." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("너무 크거나 아주 길쭉한 그림은 무료 장수를 쓰기 전에 전용 문구로 막는다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: fakeIo(5000, 5000).io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: expect.stringContaining("4096×4096") });
    // 세로 스크롤 한 화(800×6000)는 정사각형 안에서 폭이 67px가 돼 뭉개지므로 막는다.
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: fakeIo(800, 6000).io }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: expect.stringContaining("컷 하나씩") });
    expect(fetchMock).not.toHaveBeenCalled();
    // 1:4는 아직 허용한다.
    stubFreeImage();
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: fakeIo(500, 2000).io }))
      .resolves.toMatchObject({ ok: true });
  });

  it("선화를 읽지 못하면 요청하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    const { io } = fakeIo(64, 64);
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: { ...io, inspect: async () => null } }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: "이미지를 읽지 못했습니다." });
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: { ...io, squareReference: async () => { throw new Error("tainted"); } } }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: "이미지를 읽지 못했습니다." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("합성에 실패하면 결과를 쓰지 않고 결과 읽기 실패로 알린다", async () => {
    stubFreeImage();
    const { io } = fakeIo(64, 64);
    const failing: StudioFreeColorizeImageIo = { ...io, compose: async () => null };
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: failing }))
      .resolves.toMatchObject({ ok: false, code: "parse_error", error: "채색 결과를 읽지 못했어요. 다시 시도해 주세요." });
  });

  it("그림을 받은 뒤 취소되면 전체 크기 합성을 하지 않고 취소로 알린다", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", vi.fn(async () => {
      controller.abort();
      return json(FREE_RESULT);
    }));
    const { io } = fakeIo(64, 64);
    const compose = vi.fn(io.compose);
    const result = await colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: { ...io, compose }, signal: controller.signal });
    expect(result).toMatchObject({ ok: false });
    expect(compose).not.toHaveBeenCalled();
  });

  it("보내기 전에 취소되면 요청하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json(FREE_RESULT));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const { io } = fakeIo(64, 64);
    const cancelling: StudioFreeColorizeImageIo = {
      ...io,
      squareReference: async (...args) => {
        controller.abort();
        return io.squareReference(...args);
      },
    };
    await expect(colorizeLineArtWithFreeImage(LINE_ART, "silver hair", { referenceMaxEdge: 512, io: cancelling, signal: controller.signal }))
      .resolves.toMatchObject({ ok: false, code: "network_error", error: "요청이 취소되었습니다." });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
