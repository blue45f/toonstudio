import { describe, expect, it } from "vitest";

import { mapStudioDirectorMaskPointer } from "./studio-director-mask-geometry";

describe("마스크 편집기 포인터 좌표", () => {
  it("16:9 상자에 들어간 정사각형 후보에서는 띠를 빼고 그림 사각형 기준으로 옮긴다", () => {
    const box = { left: 10, top: 20, width: 320, height: 180 };
    // 그림은 가로 180px로 줄어 가운데 놓이므로 왼쪽 띠가 70px이다.
    expect(mapStudioDirectorMaskPointer(box, 1024, 1024, 80, 20)).toEqual({ x: 0, y: 0 });
    const center = mapStudioDirectorMaskPointer(box, 1024, 1024, 170, 110);
    expect(center.x).toBeCloseTo(512);
    expect(center.y).toBeCloseTo(512);
    const right = mapStudioDirectorMaskPointer(box, 1024, 1024, 260, 200);
    expect(right.x).toBeCloseTo(1024);
    expect(right.y).toBeCloseTo(1024);
  });

  it("띠 위의 포인터는 그림 가장자리로 붙이고, 비율이 같으면 상자 전체에 그대로 옮긴다", () => {
    const box = { left: 0, top: 0, width: 320, height: 180 };
    expect(mapStudioDirectorMaskPointer(box, 1024, 1024, 5, 90).x).toBe(0);
    expect(mapStudioDirectorMaskPointer(box, 1024, 1024, 315, 90).x).toBe(1024);
    const same = mapStudioDirectorMaskPointer(box, 1792, 1008, 160, 90);
    expect(same.x).toBeCloseTo(896);
    expect(same.y).toBeCloseTo(504);
  });

  it("크기를 모르는 상자나 캔버스에서는 원점을 돌려준다", () => {
    expect(mapStudioDirectorMaskPointer({ left: 0, top: 0, width: 0, height: 0 }, 1024, 1024, 5, 5)).toEqual({ x: 0, y: 0 });
    expect(mapStudioDirectorMaskPointer({ left: 0, top: 0, width: 100, height: 100 }, 0, 0, 5, 5)).toEqual({ x: 0, y: 0 });
  });
});
