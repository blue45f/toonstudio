import { describe, expect, it } from "vitest";
import { studioCleanPenImagePointer } from "./studio-clean-pen-image-pointer";

const base = { left: 50, top: 80, width: 400, height: 200, nativeWidth: 800, nativeHeight: 200, requireInside: true };

describe("선 정리 native 이미지 포인터 좌표", () => {
  it("가로 이미지의 letterbox를 제외해 원본 픽셀 좌표를 계산한다", () => {
    expect(studioCleanPenImagePointer({ ...base, clientX: 100, clientY: 155 })).toEqual({ x: 100, y: 50 });
    expect(studioCleanPenImagePointer({ ...base, clientX: 100, clientY: 100 })).toBeNull();
    expect(studioCleanPenImagePointer({ ...base, clientX: 450, clientY: 155 })).toBeNull();
  });
  it("세로 이미지도 가운데 정렬된 native 영역만 시작점으로 받는다", () => {
    const portrait = { ...base, nativeWidth: 100, nativeHeight: 400 };
    expect(studioCleanPenImagePointer({ ...portrait, clientX: 250, clientY: 180 })).toEqual({ x: 50, y: 200 });
    expect(studioCleanPenImagePointer({ ...portrait, clientX: 100, clientY: 180 })).toBeNull();
  });
  it("캡처 중 영역을 벗어난 점을 테두리로 강제 이동해 다른 선을 그리지 않는다", () => {
    expect(studioCleanPenImagePointer({ ...base, requireInside: false, clientX: 25, clientY: 155 }))
      .toEqual({ x: -50, y: 50 });
  });
  it("사라진/0 크기 표면과 유효하지 않은 좌표는 거부한다", () => {
    expect(studioCleanPenImagePointer({ ...base, width: 0, clientX: 100, clientY: 155 })).toBeNull();
    expect(studioCleanPenImagePointer({ ...base, clientX: Number.NaN, clientY: 155 })).toBeNull();
  });
});
