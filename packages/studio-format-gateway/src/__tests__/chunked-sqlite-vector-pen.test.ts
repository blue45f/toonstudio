/** 저장된 점의 칸마다 어느 펜 값이 되는지, 그리고 점과 점 사이에서 어떻게 이어지는지 확인한다. */
import { describe, expect, it } from "vitest";

import { clipVectorPointPen, clipVectorSegmentPen, type ClipPenPath } from "../chunked-sqlite-vector-pen";
import { CLIP_VECTOR_POINT_FLAG as FLAG, CLIP_VECTOR_POINT_VALUE as VALUE } from "../chunked-sqlite-vector-types";

type Column = "tilt" | "velocity" | "angle" | "fade" | "width" | "opacity";
type Point = Readonly<Record<Column | "pressure", number>> & { readonly flags?: number };

/** 칸마다 값이 다른 두 점. 이진수로 꼭 떨어지는 수만 쓴다. */
const START: Point = { pressure: 0.125, tilt: 0.25, velocity: 0.375, angle: 40, fade: 0.5, width: 0.625, opacity: 0.75 };
const END: Point = { pressure: 0.625, tilt: 0.75, velocity: 0.875, angle: 80, fade: 1, width: 1.125, opacity: 0.25 };

function pathOf(points: readonly Point[], hasDetails = true): ClipPenPath {
  const values = new Float32Array(points.length * VALUE.stride);
  points.forEach((point, index) => {
    for (const column of ["tilt", "velocity", "angle", "fade", "width", "opacity"] as const) values[index * VALUE.stride + VALUE[column]] = point[column];
  });
  const { length } = points;
  return {
    curve: "polyline",
    closed: false,
    points: {
      count: length,
      x: Float64Array.from(points, (_point, index) => index * 10),
      y: new Float64Array(length),
      flags: Uint32Array.from(points, ({ flags }) => flags ?? 0),
      pressure: Float32Array.from(points, ({ pressure }) => pressure),
      controls: null,
      details: hasDetails ? { values, segmentBounds: new Int32Array(length * 4), randomState: new Uint32Array(length), tipCounter: new Int32Array(length) } : null,
    },
  };
}

describe("점에서의 펜 값", () => {
  it("칸마다 그 점의 값을 쓰고, 선의 방향은 0이다", () => {
    const path = pathOf([START, END]);
    expect(clipVectorPointPen(path, 0)).toEqual({ ...START, direction: 0, directSize: false, directFlow: false });
    expect(clipVectorPointPen(path, 1)).toEqual({ ...END, direction: 0, directSize: false, directFlow: false });
  });

  it("효과가 이미 곱해진 배율인지는 폭과 불투명도의 표지가 따로 정한다", () => {
    const path = pathOf([{ ...START, flags: FLAG.directWidth }, { ...END, flags: FLAG.directOpacity | FLAG.corner }]);
    expect(clipVectorPointPen(path, 0)).toMatchObject({ directSize: true, directFlow: false });
    expect(clipVectorPointPen(path, 1)).toMatchObject({ directSize: false, directFlow: true });
  });

  it("칸을 싣지 않은 획은 배율과 입·출 계수가 1이고 나머지는 0이다", () => {
    expect(clipVectorPointPen(pathOf([START], false), 0)).toEqual({ pressure: 0.125, tilt: 0, velocity: 0, angle: 0, fade: 1, width: 1, opacity: 1, direction: 0, directSize: false, directFlow: false });
  });
});

describe("점 사이의 펜 값", () => {
  it("두 끝에서는 각 점의 값이고, 사이에서는 곧게 이어진다", () => {
    const at = clipVectorSegmentPen(pathOf([START, END]), 0, { width: 1 });
    expect(at(0)).toEqual({ ...START, direction: 0, directSize: false, directFlow: false });
    expect(at(1)).toEqual({ ...END, direction: 0, directSize: false, directFlow: false });
    expect(at(0.5)).toEqual({ pressure: 0.375, tilt: 0.5, velocity: 0.625, angle: 60, fade: 0.75, width: 0.875, opacity: 0.5, direction: 0, directSize: false, directFlow: false });
  });

  it("각도는 가까운 쪽으로 돌며 잇는다", () => {
    const at = clipVectorSegmentPen(pathOf([{ ...START, angle: 350 }, { ...END, angle: 30 }]), 0, { width: 1 });
    expect([at(0.125).angle, at(0.5).angle, at(1).angle]).toEqual([355, 10, 30]);
  });

  it("마지막 구간은 첫 점으로 돌아온다", () => {
    const at = clipVectorSegmentPen(pathOf([START, END]), 1, { width: 1 });
    expect([at(0).tilt, at(1).tilt, at(1).pressure]).toEqual([0.75, 0.25, 0.125]);
  });

  it("뾰족한 끝의 배율은 다른 끝의 배율에 곱해 정하고, 수를 주지 않은 칸은 점의 값을 그대로 쓴다", () => {
    const path = pathOf([{ ...START, flags: FLAG.sharpStart }, { ...END, flags: FLAG.sharpEnd }]);
    const both = clipVectorSegmentPen(path, 0, { width: 0.5, opacity: 0.25 });
    expect([both(0).width, both(1).width, both(0).opacity, both(1).opacity]).toEqual([1.125 * 0.5, 0.625 * 0.5, 0.25 * 0.25, 0.75 * 0.25]);
    const widthOnly = clipVectorSegmentPen(path, 0, { width: 0.5 });
    expect([widthOnly(0).opacity, widthOnly(1).opacity]).toEqual([0.75, 0.25]);
    // 표지가 반대쪽 끝에 있으면 뾰족하지 않다.
    const swapped = clipVectorSegmentPen(pathOf([{ ...START, flags: FLAG.sharpEnd }, { ...END, flags: FLAG.sharpStart }]), 0, { width: 0.5 });
    expect([swapped(0).width, swapped(1).width]).toEqual([0.625, 1.125]);
  });

  it("뾰족한 끝의 불투명도 배율은 이웃한 점의 값에서 구할 수 있다", () => {
    const path = pathOf([{ ...START, flags: FLAG.sharpStart }, { ...END, flags: FLAG.sharpEnd }]);
    // 이웃한 점의 필압만큼으로 줄인다: 처음은 끝 점(0.625)을, 끝은 처음 점(0.125)을 본다.
    const at = clipVectorSegmentPen(path, 0, { width: 1, opacity: ({ pressure }) => pressure });
    expect([at(0).opacity, at(1).opacity]).toEqual([0.625 * 0.25, 0.125 * 0.75]);
    // 뾰족한 끝이 없으면 부르지 않는다.
    const plain = clipVectorSegmentPen(pathOf([START, END]), 0, { width: 1, opacity: () => Number.NaN });
    expect([plain(0).opacity, plain(1).opacity]).toEqual([0.75, 0.25]);
  });

  it("효과가 이미 곱해진 배율이 한 끝에만 있으면 없는 쪽의 배율을 구간 내내 쓴다", () => {
    const segment = (startFlags: number, endFlags: number) => {
      const at = clipVectorSegmentPen(pathOf([{ ...START, flags: startFlags }, { ...END, flags: endFlags }]), 0, { width: 1 });
      return [at(0).width, at(1).width, at(0.5).directSize, at(0).opacity, at(1).opacity, at(0.5).directFlow];
    };
    expect(segment(FLAG.directWidth, 0)).toEqual([1.125, 1.125, false, 0.75, 0.25, false]);
    expect(segment(0, FLAG.directWidth | FLAG.directOpacity)).toEqual([0.625, 0.625, false, 0.75, 0.75, false]);
    expect(segment(FLAG.directWidth | FLAG.directOpacity, FLAG.directWidth | FLAG.directOpacity)).toEqual([0.625, 1.125, true, 0.75, 0.25, true]);
  });
});
