import { describe, expect, it } from "vitest";

import { characterImageEditFrame } from "./character-image-edit-frame";

describe("캐릭터 AI 결과 프레임 보존", () => {
  it.each([
    [600, 900, 1024, 1024, 0, 150, 600, 600],
    [900, 600, 1024, 1024, 150, 0, 600, 600],
    [200, 300, 400, 200, 0, 100, 200, 100],
    [300, 200, 200, 400, 100, 0, 100, 200],
    [100, 200, 1000, 2000, 0, 0, 100, 200],
  ])("원본 %i×%i에 응답 %i×%i 전체를 비율 유지해 배치한다", (sw, sh, rw, rh, left, top, width, height) => {
    const frame = characterImageEditFrame({ width: sw, height: sh }, { width: rw, height: rh });
    expect(frame).toMatchObject({ width: sw, height: sh, left, top, drawnWidth: width, drawnHeight: height, resize: true });
    expect(frame.drawnWidth / frame.drawnHeight).toBeCloseTo(rw / rh);
    expect(frame.left).toBeGreaterThanOrEqual(0);
    expect(frame.top).toBeGreaterThanOrEqual(0);
    expect(frame.left + frame.drawnWidth).toBeLessThanOrEqual(sw);
    expect(frame.top + frame.drawnHeight).toBeLessThanOrEqual(sh);
    expect(frame.padded).toBe(sw * rh !== sh * rw);
  });

  it("같은 자연 크기는 재인코딩하지 않는다", () => {
    expect(characterImageEditFrame({ width: 800, height: 1200 }, { width: 800, height: 1200 }))
      .toMatchObject({ resize: false, padded: false, left: 0, top: 0 });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 8193])("잘못된 치수 %s는 캔버스를 만들기 전에 거부한다", (width) => {
    expect(() => characterImageEditFrame({ width, height: 200 }, { width: 100, height: 100 })).toThrow();
    expect(() => characterImageEditFrame({ width: 100, height: 100 }, { width, height: 200 })).toThrow();
  });

  it("16M 픽셀을 넘는 프레임은 만들지 않는다", () => {
    expect(() => characterImageEditFrame({ width: 8192, height: 8192 }, { width: 1024, height: 1024 })).toThrow();
  });
});
