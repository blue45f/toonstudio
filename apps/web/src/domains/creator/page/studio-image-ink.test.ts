import { describe, expect, it } from "vitest";

import { studioImageInkOf } from "./studio-image-ink";

/** 너비 4, 높이 10인 그림에 주어진 칸만 칠한다. */
function painted(cells: readonly (readonly [x: number, y: number, alpha: number])[]) {
  const data = new Uint8ClampedArray(4 * 10 * 4);
  for (const [x, y, alpha] of cells) data[(y * 4 + x) * 4 + 3] = alpha;
  return { data, width: 4, height: 10 };
}

describe("그림에서 색이 있는 칸", () => {
  it("페이지만 한 그림에서도 칠해진 곳의 위아래와 좌우만 잰다", () => {
    expect(studioImageInkOf(painted([[1, 6, 255], [2, 7, 40]]))).toEqual({ left: 0.25, top: 0.6, right: 0.75, bottom: 0.8 });
  });

  it("가득 찬 그림은 전체이고, 빈 그림과 거의 보이지 않는 색은 자리가 없다", () => {
    const full = painted([]);
    expect(studioImageInkOf({ ...full, data: full.data.fill(255) })).toEqual({ left: 0, top: 0, right: 1, bottom: 1 });
    expect(studioImageInkOf(painted([[3, 9, 2]]))).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });
});
