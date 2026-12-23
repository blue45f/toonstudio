import { describe, expect, it } from "vitest";

import { CLIP_SINES, clipSineAt } from "../chunked-sqlite-degree-sine";
import { scanClipQuad, type ClipQuad, type ClipQuadSpan } from "../chunked-sqlite-quad-rows";

/** 모서리마다 그림의 자리가 (0, 0), (10, 0), (10, 10), (0, 10)인 사각형. */
const quadOf = (...corners: readonly (readonly [number, number])[]): ClipQuad => ({ x: corners.map(([x]) => x), y: corners.map(([, y]) => y), u: [0, 10, 10, 0], v: [0, 0, 10, 10] });
const ends = (spans: readonly ClipQuadSpan[]): number[][] => spans.map(([left, right]) => [left.x, right.x].map((value) => Math.round(value * 1000) / 1000));

describe("scanClipQuad", () => {
  it("곧은 사각형은 줄마다 구간이 하나이고, 끝 줄도 든다", () => {
    const { spansAt } = scanClipQuad(quadOf([2, 1], [12, 1], [12, 6], [2, 6]));
    expect([0.99, 1, 3, 6, 6.01].map((row) => ends(spansAt(row)))).toEqual([[], [[2, 12]], [[2, 12]], [[2, 12]], []]);
    expect(spansAt(3)[0]!.map(({ edge, u, v }) => [edge, u, v])).toEqual([[3, 0, 4], [1, 10, 4]]);
  });

  it("모서리를 지나는 줄은 겹친 두 변 대신 건너편 변까지를 구간으로 본다", () => {
    // 마름모: 가운데 줄은 양옆의 모서리를 지나 네 변을 만난다.
    const { spansAt } = scanClipQuad(quadOf([10, 0], [20, 10], [10, 20], [0, 10]));
    expect([0, 5, 10, 15, 20].map((row) => ends(spansAt(row)))).toEqual([[[10, 10]], [[5, 15]], [[0, 20]], [[5, 15]], [[10, 10]]]);
    // 기운 사각형: 한 모서리만 지나는 줄은 세 변을 만난다.
    const tilted = scanClipQuad(quadOf([4, 0], [20, 6], [16, 14], [0, 8]));
    expect(ends(tilted.spansAt(6))).toEqual([[1, 20]]);
    expect(ends(tilted.spansAt(8))).toEqual([[0, 19]]);
  });

  it("한쪽에서만 두 변이 만나는 줄은 구간이 둘이다", () => {
    // 왼쪽으로 움푹 들어간 모서리 (0, 5)를 지나는 줄. 오른쪽의 두 변은 떨어져 있다.
    const { spansAt } = scanClipQuad(quadOf([0, 5], [4, 0], [12, 10], [10, 0]));
    expect(ends(spansAt(5))).toEqual([[0, 0], [8, 11]]);
    // 거울로 뒤집은 모양.
    expect(ends(scanClipQuad(quadOf([20, 5], [16, 0], [8, 10], [10, 0])).spansAt(5))).toEqual([[9, 12], [20, 20]]);
  });

  it("꼬인 사각형은 네 변을 만나는 줄에서 구간이 둘이다", () => {
    const { spansAt } = scanClipQuad(quadOf([0, 0], [6, 10], [10, 0], [16, 10]));
    expect(spansAt(5).length).toBe(2);
    expect(ends(spansAt(5))).toEqual([[3, 8], [8, 13]]);
  });

  it("아래 줄에서 끝난 변은 이어지는 변으로 잇고, 이을 변이 없으면 그대로 둔다", () => {
    const { spansAt, spanBelow } = scanClipQuad(quadOf([10, 0], [20, 10], [10, 20], [0, 10]));
    const [span] = spansAt(9.8);
    // 9.8에서 두 옆 변은 10에서 끝나고, 아래쪽 두 변이 이어진다.
    expect(ends([spanBelow(span!, 10.4)])).toEqual([[0.4, 19.6]]);
    expect(ends([spanBelow(spansAt(4)[0]!, 4.5)])).toEqual([[5.5, 14.5]]);
    expect(ends([spanBelow(spansAt(19.8)[0]!, 20.3)])).toEqual([[9.8, 10.2]]);
  });

  it("네 변을 만난 줄에서는 변을 그대로 늘여 아래 줄을 잰다", () => {
    const { spansAt, spanBelow } = scanClipQuad(quadOf([0, 0], [6, 10], [10, 0], [16, 10]));
    // 돌려받은 구간은 다음에 부를 때 다시 쓰이므로 하나씩 읽는다.
    expect(spansAt(9.8).map((span) => ends([spanBelow(span, 10.3)])[0])).toEqual([[6.18, 5.88], [16.48, 16.18]]);
  });
});

describe("도 단위의 사인", () => {
  it("90도의 배수에서 정확히 0과 ±1이고, 유효 숫자 15자리로 맞춘 값이다", () => {
    expect([0, 90, 180, 270, 360, 450].map((degrees) => CLIP_SINES[degrees])).toEqual([0, 1, 0, -1, 0, 1]);
    expect([CLIP_SINES[30], CLIP_SINES[150], CLIP_SINES[210]]).toEqual([0.5, 0.5, -0.5]);
    CLIP_SINES.forEach((value, degrees) => {
      expect(value).toBeCloseTo(Math.sin((degrees * Math.PI) / 180), 14);
      expect(Number(value.toPrecision(15))).toBe(value);
    });
  });

  it("1도 사이는 곧게 잇는다", () => {
    expect(clipSineAt(30)).toBe(0.5);
    expect(clipSineAt(30.25)).toBeCloseTo(0.5 + (CLIP_SINES[31]! - 0.5) / 4, 15);
    expect(clipSineAt(450)).toBe(1);
  });
});
