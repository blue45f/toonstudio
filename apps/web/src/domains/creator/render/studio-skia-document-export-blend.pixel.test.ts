/** 섞이는 그림이 있는 페이지를 GPU 경로로 내보낸 PNG가 화면과 같은 색인지 본다. GPU 대신 같은 식으로 섞는 2D 캔버스에 그린다. */
import Konva from "konva/napi-backend";
import { describe, expect, it } from "vitest";

import { STUDIO_STANDARD_BLEND_MODES } from "../workspace/standard-blend-modes";
import { captureStudioSkiaDocumentForExport } from "./studio-skia-document-export";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { SkiaDocumentItem, SkiaDocumentRenderer } from "@toonstudio/studio-engine-skia";

const [WIDTH, HEIGHT] = [24, 8];
type Paint = CanvasRenderingContext2D;

const sheet = (): Paint => {
  const canvas = Object.assign(Konva.Util.createCanvasElement(), { width: WIDTH, height: HEIGHT });
  Object.defineProperty(canvas, "dataset", { value: {} });
  return canvas.getContext("2d")!;
};
const css = ({ r, g, b, a }: { r: number; g: number; b: number; a: number }) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;

/** 그림마다 가로로 칠한 색. 왼쪽 반은 진하고 오른쪽 반은 반투명하다. */
const PICTURES = new Map<string, readonly [x: number, width: number, color: string]>([["data:image/png;base64,UNDER", [0, 16, "90,140,200"]], ["data:image/png;base64,OVER=", [4, 20, "200,120,60"]]]);
function paintPicture(onto: Paint, src: string, mode: GlobalCompositeOperation): void {
  const [x, width, color] = PICTURES.get(src)!;
  onto.globalCompositeOperation = mode;
  for (const [offset, alpha] of [[0, 1], [width / 2, 0.4]] as const) {
    onto.fillStyle = `rgba(${color},${alpha})`;
    onto.fillRect(x + offset, 0, width / 2, HEIGHT);
  }
}

function drawItems(onto: Paint, items: readonly SkiaDocumentItem[]): void {
  for (const { panel, image, folder } of items) {
    if (folder) throw new Error("이 시험에는 폴더가 없어요.");
    onto.globalCompositeOperation = "source-over";
    if (panel) {
      onto.fillStyle = css(panel.fill);
      onto.fillRect(panel.x, panel.y, panel.width, panel.height);
    }
    if (image) paintPicture(onto, image.src, image.blendMode);
  }
}

async function exported(elements: readonly El[], bg: string): Promise<Uint8ClampedArray> {
  const surface = sheet();
  const renderer: SkiaDocumentRenderer = {
    present: async ({ items, revision }) => {
      drawItems(surface, items);
      return { status: "presented", revision } as Awaited<ReturnType<SkiaDocumentRenderer["present"]>>;
    },
    snapshotPng: () => Uint8Array.of(1),
    dispose: () => {},
  };
  const page: PageState = { id: "p", elements: [...elements], bg, bgGrad: null, canvasH: HEIGHT };
  const result = await captureStudioSkiaDocumentForExport({ page, documentWidth: WIDTH, exportScale: 1, transparent: false }, {
    createRenderer: async () => renderer, createCanvas: () => surface.canvas, decodePng: async () => surface.canvas,
    prepareSpecialistProjection: async () => ({ sources: new Map(), hasLiveFrames: false, release: () => {} }),
  });
  expect(result.status).toBe("captured");
  return surface.getImageData(0, 0, WIDTH, HEIGHT).data;
}

/** 화면의 종이는 따로 놓인 캔버스다. 원고를 다 섞은 뒤에 종이 위에 얹는다. */
function onScreen(draw: (doc: Paint) => void, bg: string): Uint8ClampedArray {
  const doc = sheet(), page = sheet();
  draw(doc);
  page.fillStyle = bg;
  page.fillRect(0, 0, WIDTH, HEIGHT);
  page.drawImage(doc.canvas, 0, 0);
  return page.getImageData(0, 0, WIDTH, HEIGHT).data;
}
const gap = (actual: Uint8ClampedArray, wanted: Uint8ClampedArray) => wanted.reduce((largest, value, index) => Math.max(largest, Math.abs(value - actual[index]!)), 0);
const [UNDER, OVER] = [...PICTURES.keys()];
const image = (id: string, src: string, blendMode?: string): El => ({ id, type: "image", src, x: 0, y: 0, width: WIDTH, height: HEIGHT, rotation: 0, blendMode }) as El;

describe("GPU로 내보낸 섞이는 그림", () => {
  it.each(STUDIO_STANDARD_BLEND_MODES)("%s: 칠한 곳과 맨 종이 위가 모두 화면과 같다", async (mode) => {
    for (const bg of ["#ffffff", "#f2e6c8", "#20304a"]) {
      const wanted = onScreen((doc) => {
        paintPicture(doc, UNDER!, "source-over");
        paintPicture(doc, OVER!, mode === "normal" ? "source-over" : mode);
      }, bg);
      expect(gap(await exported([image("under", UNDER!), image("over", OVER!, mode)], bg), wanted), bg).toBeLessThanOrEqual(2);
    }
  });

  it("반투명한 컷은 섞이는 그림이 있어도 한 번만 칠한다", async () => {
    const panel = { id: "panel", type: "frame", x: 0, y: 0, width: 12, height: HEIGHT, rotation: 0, bgColor: "rgba(0,0,255,0.5)", strokeWidth: 0 } as El;
    const wanted = onScreen((doc) => {
      doc.fillStyle = "rgba(0,0,255,0.5)";
      doc.fillRect(0, 0, 12, HEIGHT);
      paintPicture(doc, OVER!, "screen");
    }, "#f2e6c8");
    expect(gap(await exported([panel, { ...image("over", OVER!, "screen"), noClip: true }], "#f2e6c8"), wanted)).toBeLessThanOrEqual(2);
  });
});
