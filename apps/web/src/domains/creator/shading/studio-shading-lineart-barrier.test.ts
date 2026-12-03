import { describe, expect, it } from "vitest";

import {
  buildStudioShadingLineBarrier,
  closeStudioShadingLineArt,
  maskStudioShadingLineBarrier,
  studioShadingAlphaMask,
  studioShadingLineInkImage,
} from "./studio-shading-lineart-barrier";

import type { StudioImageDataLike } from "../studio-filters";

function blank(width: number, height: number): StudioImageDataLike {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

function ink(image: StudioImageDataLike, x: number, y: number): void {
  image.data.set([20, 20, 30, 255], (y * image.width + x) * 4);
}

/** 원 두 개가 붙은 칠한 마스크(가로 40, 세로 20). */
function twoDiscMask(width = 40, height = 20): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (Math.hypot(x - 10, y - 9.5) <= 9.5 || Math.hypot(x - 29, y - 9.5) <= 9.5) mask[y * width + x] = 1;
    }
  }
  return mask;
}

/** x = column 세로선(gap 행 구간은 비운다). 배경은 투명(흰 종이로 본다). */
function verticalLine(width: number, height: number, column: number, gap: readonly [number, number] | null = null): StudioImageDataLike {
  const image = blank(width, height);
  for (let y = 0; y < height; y += 1) {
    if (gap && y >= gap[0] && y < gap[1]) continue;
    ink(image, column, y);
  }
  return image;
}

describe("자동 명암 선 벽", () => {
  it("원 두 개를 가르는 선은 벽이 되고 부위 두 곳으로 센다", () => {
    const result = buildStudioShadingLineBarrier({ reference: verticalLine(40, 20, 19), mask: twoDiscMask() });
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.partCount).toBe(2);
    expect(result.barrier[10 * 40 + 19]).toBe(1);
    expect(result.lineRatio).toBeGreaterThan(0);
    expect(result.lineRatio).toBeLessThan(0.4);
  });

  it("2px 틈은 닫히고 5px 틈은 열린다(반경 2 고정)", () => {
    const mask = new Uint8Array(40 * 20).fill(1);
    const narrow = buildStudioShadingLineBarrier({ reference: verticalLine(40, 20, 19, [9, 11]), mask });
    const wide = buildStudioShadingLineBarrier({ reference: verticalLine(40, 20, 19, [7, 12]), mask });
    if (narrow.status !== "ready" || wide.status !== "ready") throw new Error("벽 없음");
    expect(narrow.partCount).toBe(2);
    expect(wide.partCount).toBe(1);
  });

  it("마스크 밖 벽은 0이고, 선이 너무 많으면 선화가 아니며 겹치지 않으면 거절한다", () => {
    const mask = twoDiscMask();
    const result = buildStudioShadingLineBarrier({ reference: verticalLine(40, 20, 0), mask });
    expect(result).toMatchObject({ status: "refused", reason: "noOverlap" });
    const painted = blank(40, 20);
    for (let y = 0; y < 20; y += 1) for (let x = 0; x < 40; x += 1) if (x % 5 !== 0) ink(painted, x, y);
    const refused = buildStudioShadingLineBarrier({ reference: painted, mask });
    expect(refused.status).toBe("refused");
    if (refused.status !== "refused") return;
    expect(refused.reason).toBe("notLineArt");
    expect(refused.lineRatio).toBeGreaterThan(0.41);
    const ready = buildStudioShadingLineBarrier({ reference: verticalLine(40, 20, 19), mask: new Uint8Array(40 * 20).fill(0).map((_, index) => (index % 40 > 10 ? 1 : 0)) });
    if (ready.status !== "ready") throw new Error("벽 없음");
    for (let y = 0; y < 20; y += 1) for (let x = 0; x <= 10; x += 1) expect(ready.barrier[y * 40 + x]).toBe(0);
  });

  it("투명 참조는 흰 종이로 읽어 벽이 생기지 않고, 마스크는 알파로 만든다", () => {
    const mask = twoDiscMask();
    expect(buildStudioShadingLineBarrier({ reference: blank(40, 20), mask })).toMatchObject({ status: "refused", reason: "noOverlap" });
    const target = blank(3, 1);
    target.data[3] = 255;
    target.data[11] = 1;
    expect(Array.from(studioShadingAlphaMask(target))).toEqual([1, 0, 1]);
  });

  it("투명 바탕 선화는 휘도가 아니라 알파로 읽어 옅은 색·낮은 불투명도 선도 벽이 된다", () => {
    const mask = twoDiscMask();
    for (const color of [[230, 230, 235, 255], [20, 20, 30, 60], [250, 200, 210, 140]] as const) {
      const line = blank(40, 20);
      for (let y = 0; y < 20; y += 1) line.data.set(color, (y * 40 + 19) * 4);
      expect(studioShadingLineInkImage(line).mode).toBe("alpha");
      const result = buildStudioShadingLineBarrier({ reference: line, mask });
      expect(result, `선 색 ${color.join(",")}`).toMatchObject({ status: "ready", partCount: 2 });
    }
    // 알파가 아주 낮은(12.5% 미만) 흔적은 선으로 보지 않는다.
    const faint = blank(40, 20);
    for (let y = 0; y < 20; y += 1) faint.data.set([0, 0, 0, 20], (y * 40 + 19) * 4);
    expect(buildStudioShadingLineBarrier({ reference: faint, mask })).toMatchObject({ status: "refused", reason: "noOverlap" });
  });

  it("종이가 칠해진(스캔처럼 불투명한 흰 바탕) 선화는 예전처럼 휘도로 읽는다", () => {
    const scanned = blank(40, 20);
    for (let index = 0; index < 40 * 20; index += 1) scanned.data.set([250, 250, 245, 255], index * 4);
    for (let y = 0; y < 20; y += 1) ink(scanned, 19, y);
    expect(studioShadingLineInkImage(scanned).mode).toBe("luminance");
    expect(buildStudioShadingLineBarrier({ reference: scanned, mask: twoDiscMask() })).toMatchObject({ status: "ready", partCount: 2 });
  });

  it("선화 단계(닫힌 벽)와 마스크 단계를 나눠도 한 번에 만든 결과와 같다", () => {
    const reference = verticalLine(40, 20, 19, [9, 11]);
    const mask = twoDiscMask();
    const closed = closeStudioShadingLineArt(reference);
    expect(maskStudioShadingLineBarrier(closed, mask, 40, 20)).toEqual(buildStudioShadingLineBarrier({ reference, mask }));
  });
});
