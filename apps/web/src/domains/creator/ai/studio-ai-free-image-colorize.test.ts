import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import {
  colorizeLineArtWithFreeImage,
  composeStudioFreeColorizePrompt,
  isStudioFreeColorizeSourceColored,
  overlayStudioFreeColorizeLines,
  planStudioFreeColorizePlacement,
  studioFreeColorizeLineFactor,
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

function fakeIo(width: number, height: number, colored = false) {
  const calls: {
    squareEdge?: number;
    placement?: unknown;
    composed?: { result: string; lineArt: string; placement: unknown; lineOverlay: boolean };
  } = {};
  const io: StudioFreeColorizeImageIo = {
    inspect: async () => ({ width, height, colored }),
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

/** 같은 색 픽셀 count개로 된 RGBA. */
function pixels(count: number, rgb: readonly [number, number, number]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(count * 4);
  for (let index = 0; index < count; index += 1) rgba.set([rgb[0], rgb[1], rgb[2], 255], index * 4);
  return rgba;
}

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
  it("회색 선화·스크린톤은 선화로, 색이 조금이라도 넓게 있으면 채색된 그림으로 본다", () => {
    const gray = new Uint8ClampedArray([...pixels(90, [255, 255, 255]), ...pixels(10, [40, 40, 40])]);
    expect(isStudioFreeColorizeSourceColored(gray)).toBe(false);
    const tinted = new Uint8ClampedArray([...pixels(95, [255, 255, 255]), ...pixels(5, [220, 80, 60])]);
    expect(isStudioFreeColorizeSourceColored(tinted)).toBe(true);
    // 색 픽셀이 2% 이하(안티에일리어싱 수준)면 선화다.
    const speck = new Uint8ClampedArray([...pixels(99, [255, 255, 255]), ...pixels(1, [220, 80, 60])]);
    expect(isStudioFreeColorizeSourceColored(speck)).toBe(false);
    expect(isStudioFreeColorizeSourceColored(new Uint8ClampedArray(0))).toBe(false);
  });

  it("종이·밝은 회색은 결과를 어둡게 하지 않고, 선은 원래 어둡기 그대로 곱한다", () => {
    expect(studioFreeColorizeLineFactor(255, 255, 255)).toBe(1); // 종이
    expect(studioFreeColorizeLineFactor(230, 230, 230)).toBe(1); // 밝은 회색·종이결(밝기 0.9)
    expect(studioFreeColorizeLineFactor(0, 0, 0)).toBe(0); // 먹선
    expect(studioFreeColorizeLineFactor(26, 26, 26)).toBeCloseTo(26 / 255, 5); // 짙은 회색 선(밝기 0.1)
    // 중간 회색(밝기 약 0.5)은 선 세기만큼만 어둡게 한다.
    const middle = studioFreeColorizeLineFactor(128, 128, 128);
    expect(middle).toBeGreaterThan(128 / 255);
    expect(middle).toBeLessThan(1);
  });

  it("선화의 선만 결과 색에 곱하고 불투명도는 건드리지 않는다", () => {
    const result = new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 128, 200, 100, 50, 255]);
    const lines = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 230, 230, 230, 255]);
    overlayStudioFreeColorizeLines(result, lines);
    expect([...result]).toEqual([200, 100, 50, 255, 0, 0, 0, 128, 200, 100, 50, 255]);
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
