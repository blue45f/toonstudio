// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { readStudioExportedPage } from "../__fixtures__/studio-exported-page-pixels.test-support";

import type { LayerGroup } from "../layer/layers";
import type { ThumbElement } from "../studio-page-thumbs";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

const SIZE = 100;
const stroke = (id: string, groupId: string, color: string, points: number[], mode: "pen" | "eraser" = "pen"): ThumbElement =>
  ({ id, type: "draw", kind: "freehand", mode, groupId, points, stroke: color, strokeWidth: 20, x: 0, y: 0, opacity: 1 }) as ThumbElement;
const color = stroke("채색", "color", "#0000ff", [10, 50, 90, 50]);
const line = stroke("선화", "line", "#ff0000", [10, 50, 90, 50]);
const eraser = stroke("지우개", "line", "#000000", [50, 40, 50, 60], "eraser");

/** 미리보기를 그리고, 자리마다 색을 읽는다. */
async function preview(folder: Omit<StudioCompositeFolder, "id"> | null, elements: ThumbElement[]) {
  const groups: LayerGroup[] = [{ id: "color", name: "채색" }, { id: "line", name: "선화", ...(folder ? { compositePath: [{ id: "folder", ...folder }] } : {}) }];
  const { at } = await readStudioExportedPage({ id: "page", bg: "#ffffff", canvasH: SIZE, elements, groups }, { width: SIZE, height: SIZE });
  return (x: number) => at(x, 50).slice(0, 3);
}

describe("내보내기 창의 미리보기", () => {
  it("지우개를 쓴 레이어는 실제 결과처럼 그 레이어만 지워 보인다", async () => {
    const at = await preview({}, [color, line, eraser]);
    expect(at(50)).toEqual([0, 0, 255]);
    expect(at(25)).toEqual([255, 0, 0]);
  });

  it("폴더로 합치지 않은 레이어의 지우개는 아래까지 지운다", async () => {
    expect((await preview(null, [color, line, eraser]))(50)).toEqual([255, 255, 255]);
  });

  it("폴더의 혼합 모드와 불투명도를 완성한 한 장에 건다", async () => {
    expect((await preview({ blendMode: "multiply" }, [color, line]))(25)).toEqual([0, 0, 0]);
    const [red = 0, , blue = 0] = (await preview({ opacity: 0.5 }, [color, line]))(25);
    expect(Math.abs(red - 128)).toBeLessThanOrEqual(2);
    expect(Math.abs(blue - 128)).toBeLessThanOrEqual(2);
  });
});

describe("내보내기 창의 미리보기에서 글과 컷", () => {
  /** 원고 100×100을 그대로 그려, 네모 안에서 가장 어두운 자리의 테두리를 잰다. */
  const drawn = async (elements: readonly Record<string, unknown>[]) => {
    const page = { id: "page", bg: "#ffffff", canvasH: SIZE, elements: elements as unknown as ThumbElement[] };
    const { data } = await readStudioExportedPage(page, { width: SIZE, height: SIZE });
    let [left, top, right, bottom] = [SIZE, SIZE, -1, -1];
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
      if (data[(y * SIZE + x) * 4]! > 128) continue;
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
    return { left, top, right, bottom };
  };
  const words = { id: "t", type: "text", text: "글글글글", x: 10, y: 10, width: 400, fontSize: 16, fill: "#000000" };

  it("세로쓰기는 열로 세우고, 장평을 준 글자는 좁히고, 돌린 글자는 돌려 그린다", async () => {
    const flat = await drawn([words]);
    expect(flat.right - flat.left).toBeGreaterThan(flat.bottom - flat.top);
    const upright = await drawn([{ ...words, vertical: true, width: 80 }]);
    expect(upright.bottom - upright.top).toBeGreaterThan(upright.right - upright.left);
    const narrow = await drawn([{ ...words, textHorizontalRatio: 50 }]);
    expect((narrow.right - 10) / (flat.right - 10)).toBeCloseTo(0.5, 1);
    const turned = await drawn([{ ...words, x: 60, rotation: 90 }]);
    expect(turned.bottom - turned.top).toBeGreaterThan(turned.right - turned.left);
  });

  it("컷 안의 그림을 컷 모양대로 자른다", async () => {
    const panel = { id: "f", type: "frame", x: 20, y: 20, width: 40, height: 40, strokeWidth: 0 };
    // 캔버스는 획을 1px보다 가늘게 긋지 않는다. 자른 자리만 보도록 테두리를 비운다.
    const ink = { id: "d", type: "draw", kind: "rect", points: [25, 30, 75, 50], fill: "#000000", stroke: "transparent", strokeWidth: 0 };
    expect(await drawn([panel, ink])).toEqual({ left: 25, top: 30, right: 59, bottom: 49 });
  });
});
