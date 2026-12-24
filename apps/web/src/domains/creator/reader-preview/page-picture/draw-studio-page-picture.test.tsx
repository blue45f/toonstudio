// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getStudioInkwashWash, resetStudioInkwashWash } from "../../brush/studio-inkwash-wash";
import { planStudioWetInkBrushReplay } from "../../brush/studio-wet-ink-brush-runtime";
import { captureStudioRasterAtExportScale } from "../../render/studio-raster-export-orchestration-runtime";
import { snapshotStudioMountedRasterImagePresentations } from "../../render/studio-raster-image-presentation";

import { drawStudioPagePicture, studioPagePictureScale } from "./draw-studio-page-picture";
import { StudioPagePictureStage } from "./StudioPagePictureStage";

import type { PageState } from "../../project/page-state";
import type { DrawEl, El } from "../../studio-element-model";
import type Konva from "konva";

const pageOf = (elements: readonly Partial<El>[], extra: Partial<PageState> = {}): PageState =>
  ({ id: "page", elements, bg: "#ffffff", bgGrad: null, canvasH: 900, ...extra }) as PageState;
const box = (id: string, [x, y, width, height]: readonly [number, number, number, number], fill: string, extra: Partial<DrawEl> = {}): Partial<El> =>
  ({ id, type: "draw", kind: "rect", mode: "pen", points: [x, y, x + width, y + height], fill, stroke: fill, strokeWidth: 0, ...extra }) as Partial<El>;
const line = (id: string, points: number[], stroke: string, strokeWidth: number, extra: Partial<DrawEl> = {}): Partial<El> =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke, strokeWidth, ...extra }) as Partial<El>;

let drawn: HTMLCanvasElement | null = null;
const keep = (canvas: HTMLCanvasElement) => { drawn = canvas; };
beforeEach(() => {
  drawn = null;
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done) {
    keep(this);
    done(new Blob(["png"], { type: "image/png" }));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetStudioInkwashWash();
});

const live = () => new AbortController().signal;
async function draw(page: PageState, masterElements: readonly Partial<El>[] = []) {
  await drawStudioPagePicture({ page, masterElements: masterElements as El[], theme: "soft" }, live());
  const canvas = drawn!, scale = studioPagePictureScale(page);
  const context = canvas.getContext("2d")!;
  return {
    canvas,
    /** 원고 좌표의 색. */
    at: (x: number, y: number) => [...context.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data].slice(0, 3),
    /** 그 네모 안에서 어두운 화소가 있는 가로줄의 묶음 수. 글 한 줄이 한 묶음이다. */
    lines(x: number, y: number, width: number, height: number) {
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
      const { data } = context.getImageData(Math.round(x * scale), Math.round(y * scale), w, h);
      const inked = Array.from({ length: h }, (_, row) => Array.from({ length: w }, (__, column) => data[(row * w + column) * 4]!).some((red) => red < 128));
      return inked.filter((ink, row) => ink && !inked[row - 1]).length;
    },
  };
}
const WHITE = [255, 255, 255];

describe("drawStudioPagePicture", () => {
  it("말풍선과 글 상자의 저절로 접힌 줄을 캔버스처럼 나눈다", async () => {
    const long = "이 대사는 길어서 저절로 여러 줄로 접혀요";
    const picture = await draw(pageOf([
      { id: "bubble", type: "bubble", variant: "speech", text: long, x: 100, y: 60, width: 320, height: 220, fill: "#ffffff", textFill: "#000000", rotation: 0, fontSize: 30 } as Partial<El>,
      { id: "text", type: "text", text: long, x: 100, y: 400, width: 220, fontSize: 30, lineHeight: 1.6, fill: "#000000", rotation: 0, fontStyle: "normal" } as Partial<El>,
    ]));
    expect(picture.lines(140, 80, 240, 180)).toBeGreaterThanOrEqual(2);
    expect(picture.lines(100, 400, 400, 400)).toBeGreaterThanOrEqual(3);
  });

  it("아래 레이어에 클리핑한 획, 컷 밖으로 나간 획, 지우개를 캔버스처럼 자르고 지운다", async () => {
    const picture = await draw(pageOf([
      { id: "panel", type: "frame", x: 40, y: 40, width: 200, height: 200, bgColor: "#ffffff", strokeWidth: 0 } as Partial<El>,
      line("inside", [100, 140, 360, 140], "#0000ff", 40),
      box("base", [40, 400, 200, 100], "#00ff00"),
      line("clipped", [100, 450, 600, 450], "#ff0000", 40, { clipBelow: true }),
      box("kept", [300, 600, 200, 100], "#000000"),
      line("erase", [300, 650, 500, 650], "#ffffff", 40, { mode: "eraser" }),
    ]));
    expect(picture.at(200, 140)).toEqual([0, 0, 255]);
    expect(picture.at(300, 140)).toEqual(WHITE);
    expect(picture.at(160, 450)).toEqual([255, 0, 0]);
    expect(picture.at(400, 450)).toEqual(WHITE);
    expect(picture.at(400, 610)).toEqual([0, 0, 0]);
    expect(picture.at(400, 650)).toEqual(WHITE);
  });

  it("공통 요소를 페이지 아래에 깔고, 공통 요소를 끈 페이지와 숨긴 레이어는 그리지 않는다", async () => {
    const common = [box("common", [100, 100, 200, 200], "#ff0000")];
    const mine = [box("mine", [200, 200, 200, 200], "#0000ff"), box("hidden", [500, 500, 100, 100], "#000000", { hidden: true })];
    const both = await draw(pageOf(mine), common);
    expect([both.at(150, 150), both.at(250, 250), both.at(550, 550)]).toEqual([[255, 0, 0], [0, 0, 255], WHITE]);
    const alone = await draw(pageOf(mine, { hideMaster: true }), common);
    expect(alone.at(150, 150)).toEqual(WHITE);
  });

  it("내보내기가 같은 무대를 찍은 그림과 화소까지 같다", async () => {
    const page = pageOf([
      { id: "bubble", type: "bubble", variant: "thought", text: "생각", x: 100, y: 60, width: 320, height: 220, fill: "#fff3c4", textFill: "#000000", rotation: 4, fontSize: 40 } as Partial<El>,
      line("ink", [80, 500, 300, 620, 640, 520], "#123456", 18, { opacity: 0.6, blendMode: "multiply" }),
    ], { bg: "", bgGrad: ["#ffffff", "#88aaff"] });
    const { canvas } = await draw(page);
    const scale = studioPagePictureScale(page);
    let stage: Konva.Stage | null = null;
    render(<StudioPagePictureStage source={{ page, masterElements: [], theme: "soft" }} scale={scale} paper={null} onMount={(value) => { stage = value; }} />);
    const exported = captureStudioRasterAtExportScale(stage!, scale, scale);
    expect([canvas.width, canvas.height]).toEqual([exported.width, exported.height]);
    const pixels = (source: HTMLCanvasElement) => source.getContext("2d")!.getImageData(0, 0, source.width, source.height).data;
    const [mine, theirs] = [pixels(canvas), pixels(exported)];
    let different = 0;
    for (let index = 0; index < mine.length; index += 1) if (Math.abs(mine[index]! - theirs[index]!) > 1) different += 1;
    expect(different).toBe(0);
  });

  it("그리는 동안에만 자리를 빌린다. 편집 중인 페이지의 수묵 번짐과 그림 표시 확인은 그대로 돌아온다", async () => {
    const wash = (id: string, y: number) => line(id, [40, y, 120, y, 240, y], "#222222", 12, {
      brush: "inkwash-pen", brushCatalogId: "inkwash-pen", watercolorPipeline: "causal-walker-v2", pressures: [0.6, 0.6, 0.6],
    } as Partial<DrawEl>);
    planStudioWetInkBrushReplay(wash("here", 60) as DrawEl, { phase: "committed" });
    const before = getStudioInkwashWash()!.session;
    await draw(pageOf([wash("there", 200)]));
    expect(getStudioInkwashWash()!.session).toBe(before);
    expect(getStudioInkwashWash()!.journal.map(({ id }) => id)).toEqual(["here"]);

    const missing = pageOf([{ id: "photo", type: "image", src: "studio-work-asset:missing", x: 0, y: 0, width: 100, height: 100, rotation: 0 } as Partial<El>]);
    const stop = new AbortController();
    const waiting = drawStudioPagePicture({ page: missing, masterElements: [], theme: "soft" }, stop.signal);
    stop.abort();
    await expect(waiting).rejects.toThrow();
    expect(getStudioInkwashWash()!.session).toBe(before);
    expect(snapshotStudioMountedRasterImagePresentations()).toEqual([]);
  });

  it("넓은 페이지와 아주 긴 페이지는 한 장의 크기를 넘지 않게 배율을 낮춘다", () => {
    expect(studioPagePictureScale({ canvasH: 1080 })).toBeCloseTo(4 / 3);
    expect(studioPagePictureScale({ canvasW: 1920, canvasH: 1080 })).toBeCloseTo(0.5);
    const long = studioPagePictureScale({ canvasH: 30_000 });
    expect(720 * long * 30_000 * long).toBeLessThanOrEqual(12 * 1024 * 1024 + 1);
    expect(720 * long).toBeGreaterThan(360);
  });
});
