// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getStudioInkwashWash, resetStudioInkwashWash } from "../../brush/studio-inkwash-wash";
import { planStudioWetInkBrushReplay } from "../../brush/studio-wet-ink-brush-runtime";
import { exportWithStudioDraftChoice, setStudioDraftExportChoice, STUDIO_DRAFT_EXPORT_DISMISSED } from "../../export/studio-draft-export";
import { setStudioColoredLayers } from "../../layer/studio-layer-view-color";
import { studioKonvaRuntime as KonvaRuntime } from "../../render/studio-konva-runtime";
import { captureStudioRasterAtExportScale } from "../../render/studio-raster-export-orchestration-runtime";
import { snapshotStudioMountedRasterImagePresentations } from "../../render/studio-raster-image-presentation";

import { drawStudioPagePicture, studioPagePictureScale } from "./draw-studio-page-picture";
import { StudioPagePictureStage } from "./StudioPagePictureStage";

import type { PageState } from "../../project/page-state";
import type { BubbleEl, DrawEl, El } from "../../studio-element-model";
import type { StudioCaptureMissingImages } from "../../workspace/capture-missing-images";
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setStudioDraftExportChoice("ask");
  resetStudioInkwashWash();
  setStudioColoredLayers(new Set());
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
    // 글꼴 fallback의 실제 폭에 따라 같은 짧은 문장이 두 줄일 수 있다. 글 상자는 어느 환경에서도 여러 줄을 강제할 길이로 둔다.
    const longText = `${long} ${long}`;
    const picture = await draw(pageOf([
      { id: "bubble", type: "bubble", variant: "speech", text: long, x: 100, y: 60, width: 320, height: 220, fill: "#ffffff", textFill: "#000000", rotation: 0, fontSize: 30 } as Partial<El>,
      { id: "text", type: "text", text: longText, x: 100, y: 400, width: 220, fontSize: 30, lineHeight: 1.6, fill: "#000000", rotation: 0, fontStyle: "normal" } as Partial<El>,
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

  it("직접 다듬은 말풍선은 그 윤곽으로 그리고, 고른 그림자·그라데이션·점선·뾰족한 끝의 수를 지킨다", async () => {
    const balloon = (id: string, x: number, y: number, extra: Partial<BubbleEl>): Partial<El> => ({
      id, type: "bubble", variant: "speech", text: "", x, y, width: 200, height: 200, fill: "#ffffff", textFill: "#000000", rotation: 0, stroke: "#000000", strokeWidth: 4, tail: "none", ...extra,
    });
    const GREEN = [0, 255, 0], BLUE = [0, 0, 255], RED = [255, 0, 0];
    const picture = await draw(pageOf([
      balloon("cut", 40, 40, { customShapePoints: [0, 0, 200, 0, 0, 200], fill: "#ff0000" }),
      balloon("shade", 300, 40, { shadowColor: "#0000ff", shadowBlur: 0, shadowOffsetX: 60, shadowOffsetY: 0, shadowOpacity: 1 }),
      balloon("fade", 40, 300, { gradient: { type: "linear", angleDeg: 180, stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#0000ff" }] } }),
      balloon("dots", 300, 300, { variant: "box", strokeStyle: { dash: "longDash", lineCap: "butt", arrowStart: "none", arrowEnd: "none" } }),
      balloon("star", 40, 560, { variant: "shout", starPoints: 8, fill: "#000000" }),
    ], { bg: "#00ff00" }));
    // 기본 상자로 그렸다면 오른쪽 아래도 말풍선 안이다.
    expect([picture.at(80, 80), picture.at(200, 200)]).toEqual([RED, GREEN]);
    expect([picture.at(400, 140), picture.at(540, 140)]).toEqual([WHITE, BLUE]);
    const [top, bottom] = [picture.at(140, 320), picture.at(140, 480)];
    expect(top[0]).toBeGreaterThan(200);
    expect(bottom[2]).toBeGreaterThan(200);
    const runs = (inks: readonly boolean[]) => inks.filter((ink, index) => ink && !inks.at(index - 1)).length;
    const isInk = (x: number, y: number) => picture.at(x, y)[1]! < 128;
    expect(runs(Array.from({ length: 160 }, (_, step) => isInk(320 + step, 300)))).toBeGreaterThanOrEqual(3);
    expect(runs(Array.from({ length: 720 }, (_, step) => isInk(140 + Math.cos(step * Math.PI / 360) * 85, 660 + Math.sin(step * Math.PI / 360) * 85)))).toBe(8);
  });

  it("컷 안을 지우면 그림만 지워지고 컷의 종이는 남는다. 다른 컷에는 닿지 않는다", async () => {
    const picture = await draw(pageOf([
      { id: "left", type: "frame", x: 40, y: 40, width: 200, height: 200, bgColor: "#ffeeaa", strokeWidth: 0 } as Partial<El>,
      { id: "right", type: "frame", x: 260, y: 40, width: 200, height: 200, bgColor: "#ffeeaa", strokeWidth: 0 } as Partial<El>,
      box("a", [60, 100, 160, 80], "#000000"), box("b", [280, 100, 160, 80], "#000000"),
      line("erase", [60, 140, 300, 140], "#ffffff", 30, { mode: "eraser" }),
    ]));
    expect([picture.at(140, 140), picture.at(140, 110), picture.at(290, 140)]).toEqual([[255, 238, 170], [0, 0, 0], [0, 0, 0]]);
  });

  it("투명하게 그리면 페이지의 배경과 종이 결만 빠지고, 컷의 종이는 지운 자리에도 남는다", async () => {
    const page = pageOf([
      { id: "panel", type: "frame", x: 40, y: 40, width: 200, height: 200, bgColor: "#ffeeaa", strokeWidth: 0 } as Partial<El>,
      box("ink", [60, 100, 400, 80], "#000000", { noClip: true } as Partial<DrawEl>), line("erase", [60, 140, 420, 140], "#ffffff", 30, { mode: "eraser", noClip: true } as Partial<DrawEl>),
    ], { bg: "#0000ff", bgGrad: ["#00ff00", "#ff0000"], paperGrainVisible: true });
    await drawStudioPagePicture({ page, masterElements: [], theme: "soft", isTransparent: true }, live());
    const scale = studioPagePictureScale(page);
    const at = (x: number, y: number) => [...drawn!.getContext("2d")!.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data];
    // 왼쪽부터 컷 안의 잉크, 컷 안을 지운 자리, 컷 밖을 지운 자리, 아무것도 없는 자리.
    expect([at(140, 110), at(140, 140), at(400, 140), at(600, 700)]).toEqual([[0, 0, 0, 255], [255, 238, 170, 255], [0, 0, 0, 0], [0, 0, 0, 0]]);
  });

  it("작은 자리에 놓을 그림은 그 자리에 맞춰 작게 그린다", async () => {
    const page = pageOf([box("mine", [200, 200, 200, 200], "#0000ff")]);
    await drawStudioPagePicture({ page, masterElements: [], theme: "soft", frameWidth: 160 }, live());
    const widest = studioPagePictureScale(page) * 720;
    expect([drawn!.width, drawn!.height]).toEqual([Math.round(widest / 3), Math.round((widest / 3 / 720) * 900)]);
    expect([...drawn!.getContext("2d")!.getImageData(Math.round(drawn!.width * (300 / 720)), Math.round(drawn!.height / 3), 1, 1).data]).toEqual([0, 0, 255, 255]);
  });

  it("공통 요소를 페이지 아래에 깔고, 공통 요소를 끈 페이지와 숨긴 레이어는 그리지 않는다", async () => {
    const common = [box("common", [100, 100, 200, 200], "#ff0000")];
    const mine = [box("mine", [200, 200, 200, 200], "#0000ff"), box("hidden", [500, 500, 100, 100], "#000000", { hidden: true })];
    const both = await draw(pageOf(mine), common);
    expect([both.at(150, 150), both.at(250, 250), both.at(550, 550)]).toEqual([[255, 0, 0], [0, 0, 255], WHITE]);
    const alone = await draw(pageOf(mine, { hideMaster: true }), common);
    expect(alone.at(150, 150)).toEqual(WHITE);
  });

  it("작가의 화면에서만 파랗게 보기로 한 레이어도 원래 색으로 그린다", async () => {
    setStudioColoredLayers(new Set(["alone", "folder"]));
    const picture = await draw(pageOf([
      line("alone", [100, 100, 400, 100], "#aa0000", 40), line("inside", [100, 300, 400, 300], "#007700", 40, { groupId: "folder" }),
    ], { groups: [{ id: "folder", name: "선화" }] }));
    expect([picture.at(250, 100), picture.at(250, 300)]).toEqual([[170, 0, 0], [0, 119, 0]]);
  });

  it("내보내기가 같은 무대를 찍은 그림과 화소까지 같다", async () => {
    const page = pageOf([
      { id: "bubble", type: "bubble", variant: "thought", text: "생각", x: 100, y: 60, width: 320, height: 220, fill: "#fff3c4", textFill: "#000000", rotation: 4, fontSize: 40 } as Partial<El>,
      line("ink", [80, 500, 300, 620, 640, 520], "#123456", 18, { opacity: 0.6, blendMode: "multiply" }),
    ], { bg: "", bgGrad: ["#ffffff", "#88aaff"] });
    const { canvas } = await draw(page);
    const scale = studioPagePictureScale(page);
    let stage: Konva.Stage | null = null;
    render(<StudioPagePictureStage surface="exported" source={{ page, masterElements: [], theme: "soft" }} scale={scale} paper={null} onMount={(value) => { stage = value; }} />);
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

  it("같은 페이지가 편집 캔버스에 떠 있어도 제 무대의 사진만 기다려 그린다", async () => {
    vi.stubGlobal("Image", function LoadedImage() {
      const picture = document.createElement("canvas");
      [picture.width, picture.height] = [60, 40];
      const context = picture.getContext("2d")!;
      context.fillStyle = "#0000ff";
      context.fillRect(0, 0, 60, 40);
      let source = "";
      return Object.defineProperties(picture, {
        naturalWidth: { value: 60 }, naturalHeight: { value: 40 }, complete: { value: true }, onload: { value: null, writable: true }, onerror: { value: null, writable: true },
        src: { get: () => source, set(this: HTMLImageElement, next: string) { source = next; queueMicrotask(() => this.onload?.(new Event("load"))); } },
      });
    });
    const page = pageOf([{ id: "photo", type: "image", src: "data:image/png;base64,cGhvdG8=", x: 100, y: 100, width: 300, height: 200, rotation: 0 } as Partial<El>]);
    let canvas: Konva.Stage | null = null;
    render(<StudioPagePictureStage surface={undefined} source={{ page, masterElements: [], theme: "soft" }} scale={1} paper={null} onMount={(value) => { canvas = value; }} />);
    await vi.waitFor(() => expect(canvas!.find("Image")).toHaveLength(1));
    const [mounted] = snapshotStudioMountedRasterImagePresentations();
    // 숨긴 무대는 편집 캔버스의 사진을 기다리지 않고, 그리는 동안의 저장도 숨긴 무대의 사진을 기다리지 않는다.
    const drawing = draw(page);
    await vi.waitFor(() => expect(KonvaRuntime.stages).toHaveLength(2));
    expect(snapshotStudioMountedRasterImagePresentations()).toEqual([mounted]);
    expect((await drawing).at(250, 200)).toEqual([0, 0, 255]);
    expect(snapshotStudioMountedRasterImagePresentations()).toEqual([mounted]);
  }, 30_000);

  it("편집 캔버스를 쓰지 않으므로 다른 내보내기가 돌아도 그린다. 그 내보내기가 뺀 밑그림도 그대로 보인다", async () => {
    const page = pageOf([box("sketch", [200, 200, 200, 200], "#0000ff", { layerRole: "rough" } as Partial<DrawEl>)]);
    setStudioDraftExportChoice("exclude");
    const picture = await exportWithStudioDraftChoice(1, () => draw(page));
    if (picture === STUDIO_DRAFT_EXPORT_DISMISSED) throw new Error("내보내지 않았다");
    expect(picture.at(300, 300)).toEqual([0, 0, 255]);
  });

  it("받지 못한 그림이 있어도 나머지는 그리고, 이 페이지에서 빠진 수를 센다", async () => {
    vi.stubGlobal("Image", function BrokenImage() {
      const image = document.createElement("img");
      return Object.defineProperty(image, "src", { set: () => { setTimeout(() => image.onerror?.(new Event("error"))); } });
    });
    const photo = (id: string, extra: object = {}) => ({ id, type: "image", src: `data:image/png;base64,${id}`, x: 0, y: 0, width: 100, height: 100, rotation: 0, ...extra }) as Partial<El>;
    const page = pageOf([
      photo("AA"), photo("BB", { hidden: true }), box("kept", [200, 200, 200, 200], "#0000ff"),
      { id: "panel", type: "frame", x: 40, y: 500, width: 200, height: 200, bg: "data:image/png;base64,CC", bgColor: "#ffeeaa", strokeWidth: 0 } as Partial<El>,
    ]);
    // 같은 페이지가 편집 캔버스에도 떠 있다. 거기서도 받지 못한 그림을 두 번 세지 않는다.
    render(<StudioPagePictureStage surface={undefined} source={{ page, masterElements: [photo("DD") as El], theme: "soft" }} scale={1} paper={null} onMount={() => undefined} />);
    const missing: StudioCaptureMissingImages = new Map([["다른 페이지의 그림", true]]);
    const result = await drawStudioPagePicture({ page, masterElements: [photo("DD") as El], theme: "soft" }, live(), missing);
    // 보이는 사진, 컷의 배경, 공통 요소의 그림이다. 숨긴 그림과 다른 페이지의 그림은 세지 않는다.
    expect(result.missingImages).toBe(3);
    expect(result.picture.size).toBeGreaterThan(0);
    const at = (x: number, y: number) => [...drawn!.getContext("2d")!.getImageData(x, y, 1, 1).data].slice(0, 3);
    const scale = studioPagePictureScale(page);
    expect([at(300 * scale, 300 * scale), at(140 * scale, 600 * scale)]).toEqual([[0, 0, 255], [255, 238, 170]]);
    const whole = await drawStudioPagePicture({ page: { ...page, hideMaster: true, elements: page.elements.slice(1, 3) }, masterElements: [photo("DD") as El], theme: "soft" }, live());
    expect(whole.missingImages).toBe(0);
  });

  it("늦게 오는 컷 배경, 무늬 타일, 손그림 도형을 기다려 처음부터 다 그린다", async () => {
    vi.stubGlobal("Image", function LateImage() {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [20, 20];
      const context = canvas.getContext("2d")!;
      let source = "";
      return Object.defineProperties(canvas, {
        naturalWidth: { value: 20 }, naturalHeight: { value: 20 }, complete: { value: false }, onload: { value: null, writable: true }, onerror: { value: null, writable: true },
        src: {
          get: () => source,
          set(this: HTMLImageElement, next: string) {
            source = next;
            context.fillStyle = next.startsWith("data:image/svg") ? "#ff0000" : "#0000ff";
            context.fillRect(0, 0, 20, 20);
            setTimeout(() => this.onload?.(new Event("load")), 200);
          },
        },
      });
    });
    const page = pageOf([
      { id: "panel", type: "frame", x: 40, y: 40, width: 200, height: 200, bg: "data:image/png;base64,AA", strokeWidth: 0 } as Partial<El>,
      box("tone", [300, 40, 200, 200], "#ffffff", { pattern: { patternId: "dots", fg: "#000000", bg: "#ffffff", scale: 1 } } as Partial<DrawEl>),
      box("rough", [40, 400, 300, 200], "#ffffff", { stroke: "#000000", strokeWidth: 4, sketch: { enabled: true, roughness: 2.5 } } as unknown as Partial<DrawEl>),
    ]);
    const first = await draw(page);
    expect([first.at(140, 140), first.at(400, 140)]).toEqual([[0, 0, 255], [255, 0, 0]]);
    const pixels = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    const [before, after] = [pixels(first.canvas), pixels((await draw(page)).canvas)];
    expect(before.reduce((sum, value, index) => sum + (Math.abs(value - after[index]!) > 1 ? 1 : 0), 0)).toBe(0);
  });

  it("인쇄 크기의 그림이 많은 원고는 원본을 푸는 대신, 캔버스가 쓰는 줄인 그림이 준비되기를 기다려 그린다", async () => {
    const pngUrl = (width: number, height: number) => {
      const number = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
      const bytes = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...number(width), ...number(height)];
      return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
    };
    const filled = (color: string) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [60, 40];
      const context = canvas.getContext("2d")!;
      context.fillStyle = color;
      context.fillRect(0, 0, 60, 40);
      return canvas;
    };
    // 원본은 빨강, 줄인 그림은 파랑이다. 크기만 큰 원본을 정말 만들면 시험이 무거워진다.
    vi.stubGlobal("Image", function LoadedImage() {
      let source = "";
      return Object.defineProperties(filled("#ff0000"), {
        naturalWidth: { value: 6000 }, naturalHeight: { value: 4000 }, complete: { value: true }, onload: { value: null, writable: true }, onerror: { value: null, writable: true },
        src: { get: () => source, set(this: HTMLImageElement, next: string) { source = next; queueMicrotask(() => this.onload?.(new Event("load"))); } },
      });
    });
    const decoded: (() => void)[] = [];
    vi.stubGlobal("createImageBitmap", () => new Promise((resolve) => {
      decoded.push(() => resolve(Object.assign(filled("#0000ff"), { close: () => undefined })));
    }));
    const photo = (id: string, y: number, src: string) => ({ id, type: "image", src, x: 100, y, width: 300, height: 200, rotation: 0 }) as Partial<El>;
    const drawing = draw(pageOf([photo("a", 100, pngUrl(6000, 4000)), photo("b", 400, pngUrl(6000, 4001))]));
    await vi.waitFor(() => expect(decoded).toHaveLength(2));
    await new Promise((resolve) => { setTimeout(resolve, 80); });
    expect(drawn).toBeNull();
    for (const finish of decoded) finish();
    const picture = await drawing;
    expect([picture.at(250, 200), picture.at(250, 500), picture.at(250, 350)]).toEqual([[0, 0, 255], [0, 0, 255], WHITE]);
  });

  it("화면의 화소 밀도에 맞춰 뜨고, 넓은 페이지와 아주 긴 페이지는 한 장의 크기를 넘지 않게 배율을 낮춘다", () => {
    const scaleAt = (density: number, page: { canvasW?: number; canvasH: number }) => {
      vi.stubGlobal("devicePixelRatio", density);
      return studioPagePictureScale(page);
    };
    expect([1, 1.5, 2, 3].map((density) => scaleAt(density, { canvasH: 1080 }) * 720)).toEqual([720, 720, 960, 960]);
    expect(scaleAt(2, { canvasW: 1920, canvasH: 1080 })).toBeCloseTo(0.5);
    const long = scaleAt(2, { canvasH: 30_000 });
    expect(720 * long * 30_000 * long).toBeLessThanOrEqual(12 * 1024 * 1024 + 1);
    expect(720 * long).toBeGreaterThan(360);
  });
});
