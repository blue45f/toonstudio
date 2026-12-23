/** 종이 결을 촉 안에 입히는 브러시가 긴 획의 끝까지 같은 종이 위를 지나는지 본다. */
import { describe, expect, it } from "vitest";

import { studioCatalogStroke, studioCommittedMarks, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { sha256HexPortable } from "../studio-sha256";

import type { StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";
import type { DrawEl } from "../studio-element-model";

const LENGTH = 1_200;

const longStroke = async (brush: string, paperModel: DrawEl["paperModel"], strokeWidth: number): Promise<DrawEl> => ({
  ...await studioCatalogStroke(brush, { points: studioStraightPoints(40, 80, LENGTH), strokeWidth }), paperModel,
});

const alphasOf = (mark: StudioDynamicBrushCoverageMark) => mark.texture!.alphaMap.alphas;

/** 획의 앞 200px과 끝 200px에서 종이 결을 품은 자국의 비율. 결을 품은 자국은 자리마다 그림이 달라 이름이 한 번만 나온다. */
function paperShare(marks: readonly StudioDynamicBrushCoverageMark[]): { start: number; end: number } {
  const uses = new Map<string, number>();
  const nameOf = (mark: StudioDynamicBrushCoverageMark) => String(mark.texture!.alphaMap.revision);
  for (const mark of marks) uses.set(nameOf(mark), (uses.get(nameOf(mark)) ?? 0) + 1);
  const share = (from: number, to: number) => {
    const some = marks.filter(({ x }) => x >= from && x < to);
    return some.filter((mark) => uses.get(nameOf(mark)) === 1).length / some.length;
  };
  return { start: share(40, 240), end: share(LENGTH - 160, LENGTH + 40) };
}

describe("긴 획의 종이 결", () => {
  it.each([["directional-flat", 31], ["wood-knot-rake", 30]])("%s 획은 끝까지 종이 결이 남는다", async (brush, width) => {
    const { start, end } = paperShare(studioCommittedMarks(await longStroke(brush, "contact-tooth-v3", width)));
    expect(start).toBeGreaterThan(0.05);
    expect(end / start).toBeGreaterThan(0.7);
  });

  it("예전 획은 256번째 도장에서 결이 끊기던 그림 그대로다", async () => {
    const marks = studioCommittedMarks(await longStroke("directional-flat", "contact-tooth-v2", 31));
    expect(paperShare(marks).start).toBeGreaterThan(0.5);
    expect(paperShare(marks).end).toBe(0);
    const bytes = marks.flatMap((mark) => [
      new Uint8Array(Float64Array.of(mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, mark.alpha).buffer),
      new Uint8Array(alphasOf(mark).slice().buffer),
    ]);
    // #4011 직전 main(26d0136a9a)의 렌더러에서 동일한 시험을 재실행해 확인한 darwin/arm64 기준값.
    // Node 24.16.0·24.22.1에서 이전/현재 모두 정확히 일치한다. 다른 환경의 기존 해시는 유지한다.
    const expected = process.platform === "darwin" && process.arch === "arm64"
      ? "a2662c8f860f68c17a1a901a405f322a6967c7df1b7deb8d2530437eeb4f32ec"
      : "30430d9f6b1c30126027e8854c8b735f08889e866f5c8cc3fb7d906dcb3bd33c";
    expect(sha256HexPortable(new Uint8Array(await new Blob(bytes).arrayBuffer()))).toBe(expected);
  });
});
