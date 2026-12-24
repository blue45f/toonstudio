// @vitest-environment jsdom

/** 마술봉의 «선 틈 닫기»와 «참조 선화 레이어 기준»이 화면 글자만 바꾸지 않고 실제로 고르는 영역을 바꾸는지 지킨다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioMagicWandSelectOnTarget } from "../cuttoon-edit/studio-host-pixel-selection-helpers";
import { showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { magicWandScanFromImage } from "../studio-magic-wand-browser";
import { pointInSelection, type SelPoint } from "../studio-selection-tools";

import { changeMagicWandOptions, readMagicWandOptions } from "./magic-wand-options";
import { drawMagicWandReference } from "./magic-wand-reference";
import { scanMagicWandRequest } from "./magic-wand-scan";
import { StudioMagicWandPanel } from "./StudioMagicWandPanel";

import type { El, ImageEl } from "../studio-element-model";

const scan = vi.hoisted(() => vi.fn());
vi.mock("../project/page-editor-runtime-loaders", async (original) => ({
  ...await original<object>(),
  loadStudioPixelEditBrushRuntime: async () => ({ magicWandScanFromImage: scan }),
}));
const loadImage = vi.hoisted(() => vi.fn());
vi.mock("../workspace/flood-fill", async (original) => ({ ...await original<object>(), loadFloodFillSourceImage: loadImage }));

const runWorker = vi.hoisted(() => vi.fn());
vi.mock("./magic-wand-worker-client", () => ({ runStudioMagicWandWorker: runWorker }));

const SIZE = 60;
const INK = [0, 0, 0, 255];
/** 투명한 바탕의 네모 윤곽. 오른쪽 변에 `gap`픽셀 틈이 있다. */
function boxWithGap(gap: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const ink = (x: number, y: number) => data.set(INK, (y * SIZE + x) * 4);
  for (let at = 10; at < 50; at += 1) for (const edge of [0, 1]) {
    ink(at, 10 + edge); ink(at, 48 + edge); ink(10 + edge, at);
    if (at < 28 || at >= 28 + gap) ink(48 + edge, at);
  }
  return data;
}
const pick = (picture: number | Uint8ClampedArray, closeGapRadius?: number) => {
  const data = typeof picture === "number" ? boxWithGap(picture) : picture;
  const { outer, holes } = scanMagicWandRequest({ data, w: SIZE, h: SIZE, startX: 30, startY: 30, tolerance: 32, closeGapRadius });
  const inside = (point: SelPoint) => pointInSelection({ subpaths: [{ mode: "add", points: outer }, ...holes.map((points) => ({ mode: "subtract" as const, points }))], featherPx: 0, invert: false }, point);
  return (x: number, y: number) => inside({ x: (x + 0.5) / SIZE, y: (y + 0.5) / SIZE });
};

const imageEl = (patch: Partial<ImageEl>) => ({ id: "paint", type: "image", src: "paint.png", x: 0, y: 0, width: 200, height: 100, rotation: 0, ...patch }) as ImageEl & El;
const ref = <T,>(current: T) => ({ current });
const tap = async (pointNotFoundMessage = "없음") => {
  const setError = vi.fn();
  const drawReference = vi.fn();
  await runStudioMagicWandSelectOnTarget({
    target: imageEl({}), pos: { x: 10, y: 10 }, frame: { x: 0, y: 0, width: 200, height: 100 }, activeSurfaceReviewLockedRef: ref(false), groups: [], wandTolerance: 16,
    pixelCombine: "replace", pixelWandRunIdRef: ref(0), pixelWandActiveRunIdRef: ref(null), captureStudioMutationTicket: vi.fn(), canApplyStudioMutation: () => true,
    activePixelSelectionElementId: () => "paint", commitPixelSelectionState: vi.fn(), setPixelBusy: vi.fn(), setError, pointNotFoundMessage, drawReference,
  });
  return { setError, drawReference, options: scan.mock.lastCall?.[4] as Parameters<typeof magicWandScanFromImage>[4] };
};

afterEach(() => {
  cleanup();
  changeMagicWandOptions({ closeGapPx: 0, referenceOnly: false });
  scan.mockReset();
  loadImage.mockReset();
  vi.restoreAllMocks();
  showStudioIn("ko");
});

describe("마술봉 선 틈 닫기", () => {
  it("틈을 막지 않으면 바깥까지 새고, 막으면 윤곽 안만 구석까지 고른다", () => {
    expect(pick(3)(55, 30)).toBe(true);
    const closed = pick(3, 2);
    expect(closed(30, 30)).toBe(true);
    expect(closed(55, 30)).toBe(false);
    expect([closed(12, 12), closed(47, 12), closed(12, 47), closed(47, 47)]).toEqual([true, true, true, true]);
    expect(pick(12, 2)(55, 30)).toBe(true);
  });

  it("틈을 막느라 뾰족한 구석을 빠뜨리지 않는다", () => {
    const data = new Uint8ClampedArray(SIZE * SIZE * 4);
    const ink = (x: number, y: number) => data.set(INK, (y * SIZE + x) * 4);
    // 위가 뾰족한 세모. 밑변 가운데에 2픽셀 틈이 있다.
    for (let y = 10; y <= 50; y += 1) for (const side of [-1, 1]) for (const thick of [0, 1]) ink(30 + side * (Math.floor((y - 10) / 2) + thick), y);
    for (let x = 10; x <= 50; x += 1) if (x < 29 || x > 30) for (const thick of [0, 1]) ink(x, 50 + thick);
    const closed = pick(data, 4);
    expect(closed(30, 56)).toBe(false);
    expect([closed(30, 14), closed(13, 48), closed(47, 48)]).toEqual([true, true, true]);
  });

  it("좁은 곳을 찍으면 막는 폭을 줄여서라도 그 틈을 막는다", () => {
    const data = boxWithGap(0);
    for (let y = 10; y < 50; y += 1) for (const x of [28, 32]) if (x === 28 || y !== 30) data.set(INK, (y * SIZE + x) * 4);
    const narrow = pick(data, 8);
    expect(narrow(30, 40)).toBe(true);
    expect(narrow(40, 30)).toBe(false);
  });
});

describe("마술봉 설정이 고르기까지 이어진다", () => {
  it("패널에서 바꾼 값이 캔버스를 눌렀을 때 쓰인다", async () => {
    scan.mockResolvedValue({ outer: [], holes: [] });
    expect((await tap()).options).toMatchObject({ closeGapPx: 0, drawBoundary: undefined });
    const { container } = render(<StudioMagicWandPanel active tolerance={16} onToggleActive={vi.fn()} onToleranceChange={vi.fn()} />);
    container.querySelector("details")!.open = true;
    fireEvent.change(screen.getByRole("slider", { name: /^선 틈 닫기/u }), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "참조 선화 레이어 기준" }));
    expect(readMagicWandOptions()).toEqual({ closeGapPx: 6, referenceOnly: true });
    expect(screen.getByRole("button", { name: "참조 선화 레이어 기준" }).getAttribute("aria-pressed")).toBe("true");
    const { options, drawReference } = await tap();
    expect(options?.closeGapPx).toBe(6);
    await options?.drawBoundary?.({ width: 20, height: 10, naturalWidth: 200, naturalHeight: 100 });
    expect(drawReference).toHaveBeenCalledWith(expect.objectContaining({ id: "paint" }), { width: 20, height: 10, naturalWidth: 200, naturalHeight: 100 });
  });

  it("줄여서 훑어도 약속한 폭은 막고, 참조를 켜면 고른 그림 대신 참조 선화를 훑는다", async () => {
    loadImage.mockResolvedValue({ naturalWidth: 1280, naturalHeight: 640 });
    runWorker.mockResolvedValue({ region: { outer: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], holes: [] } });
    const lines = new Uint8ClampedArray(4);
    const drawBoundary = vi.fn(async () => lines);
    await magicWandScanFromImage("paint.png", 0.5, 0.5, 20, { closeGapPx: 5, drawBoundary });
    expect(drawBoundary).toHaveBeenCalledWith({ width: 640, height: 320, naturalWidth: 1280, naturalHeight: 640 });
    expect(runWorker.mock.lastCall?.[0]).toMatchObject({ data: lines, w: 640, h: 320, closeGapRadius: 2 });
  });

  it("할 수 없는 «축소 선택»은 보이지 않고, 참조할 선화가 없으면 미리 알린다", () => {
    changeMagicWandOptions({ referenceOnly: true });
    const { rerender } = render(<StudioMagicWandPanel active tolerance={16} hasReference onToggleActive={vi.fn()} onToleranceChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "축소 선택" })).toBeNull();
    expect(screen.queryByText(/참조할 선화가 없어요/u)).toBeNull();
    rerender(<StudioMagicWandPanel active tolerance={16} hasReference={false} onToggleActive={vi.fn()} onToleranceChange={vi.fn()} />);
    expect(screen.getByText(/참조할 선화가 없어요/u)).toBeTruthy();
  });

  it("영어 화면에서는 실패한 까닭도 영어로 알린다", async () => {
    showStudioIn("en");
    scan.mockRejectedValue(new Error("이 지점에서 선택할 영역을 찾지 못했어요."));
    expect((await tap("Nothing here.")).setError).toHaveBeenCalledWith("Nothing here.");
  });
});

describe("참조 선화 그리기", () => {
  const page = { id: "page", width: 400, height: 300, theme: undefined };
  const size = { width: 100, height: 50, naturalWidth: 400, naturalHeight: 200 };
  const context = () => {
    const calls: unknown[][] = [];
    const ctx = {
      globalAlpha: 1, imageSmoothingEnabled: false, imageSmoothingQuality: "low",
      setTransform: (...at: number[]) => calls.push(["at", ...at]), drawImage: (image: { src: string }) => calls.push(["draw", image.src, ctx.globalAlpha]),
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as ReturnType<typeof HTMLCanvasElement.prototype.getContext>);
    return calls;
  };

  it("참조로 지정한 그림만 대상 그림의 자리에 맞춰 겹치고, 숨긴 그림과 대상은 넣지 않는다", async () => {
    const calls = context();
    loadImage.mockImplementation(async (src: string) => ({ src, naturalWidth: 50, naturalHeight: 50 }));
    const elements = [
      imageEl({}), imageEl({ id: "ink", src: "ink.png", fillReference: true, x: 100, y: 0, width: 50, height: 50, opacity: 0.5 }),
      imageEl({ id: "hidden", src: "hidden.png", fillReference: true, hidden: true }), imageEl({ id: "other", src: "other.png" }),
    ];
    await drawMagicWandReference({ target: elements[0]!, size, elements, groups: [], page });
    // 대상은 200×100 자리에 400×200 픽셀이고 100×50으로 훑으므로, 페이지 100은 훑는 자리 50이다.
    expect(calls).toEqual([["at", 0.5, 0, 0, 0.5, 50, 0], ["draw", "ink.png", 0.5]]);
  });

  it("참조할 것이 하나도 없으면 까닭과 할 일을 말한다", async () => {
    context();
    await expect(drawMagicWandReference({ target: imageEl({}), size, elements: [imageEl({})], groups: [], page })).rejects.toThrow("참조할 선화가 없어요");
  });
});
