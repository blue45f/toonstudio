import { describe, expect, it } from "vitest";

import { studioFilterComparisonBandSize, studioFilterDocumentClip } from "./studio-filter-comparison-region";

const band = { x: 100, y: 503, width: 600, height: 180 };
const panel = { x: 500, y: 678.390625, width: 300, height: 310 };

describe("상태 안내가 이동한 뒤 문서 픽셀 좌표", () => {
  const stage = { x: 78, y: 163.5, width: 1362, height: 2043 };
  it("원고가 화면에서 사라지면 이전 좌표로 캡처하지 않는다", () => {
    expect(() => studioFilterDocumentClip(band, stage, null)).toThrow("원고의 화면 위치");
  });
  it("13.375px 높이의 안내가 생겨도 원고 안에서 같은 위치와 크기를 유지한다", () => {
    const moved = { ...stage, x: 67, y: 176.875 };
    const result = studioFilterDocumentClip(band, stage, moved);
    expect([result.x - moved.x, result.y - moved.y]).toEqual([band.x - stage.x, band.y - stage.y]);
    expect(result).toMatchObject({ width: band.width, height: band.height });
  });
  it.each([{ width: 1000 }, { height: 1100 }])("원고 배율이 바뀐 비교를 거절한다", (change) => {
    expect(() => studioFilterDocumentClip(band, stage, { ...stage, ...change })).toThrow("원고 배율");
  });
});

describe("필터 비교 띠의 실제 가림 제외", () => {
  it("패널 위보다 왼쪽에 넓은 원고 영역이 남으면 왼쪽의 전체 높이를 보존한다", () => {
    expect(studioFilterComparisonBandSize(band, panel)).toEqual({ width: 310, height: 180 });
  });
  it("실제 1440px 캡처에서 원본 비교 버튼을 눌러도 남는 그림자를 제외한다", () => {
    const clip = { x: 434, y: 351, width: 605, height: 180 };
    const parked = { x: 884, y: 490.5, width: 544, height: 597.5 };
    const size = studioFilterComparisonBandSize(clip, parked);
    expect(size).toEqual({ width: 360, height: 180 });
    expect(clip.x + size.width).toBeLessThan(857); // 실제 그림자의 가장 왼쪽 픽셀
  });
  it("위쪽이 더 넓으면 전체 폭의 원본을 비교한다", () => {
    expect(studioFilterComparisonBandSize(band, { ...panel, x: 200, y: 750 })).toEqual({ width: 600, height: 157 });
  });
  it.each([{ ...panel, y: 800 }, { ...panel, x: 800 }, { ...panel, x: -300 }, { ...panel, y: 50 }])(
    "비교 띠를 가리지 않는 패널 %j는 전체 원본을 유지한다",
    (rect) => { expect(studioFilterComparisonBandSize(band, rect)).toEqual({ width: 600, height: 180 }); },
  );
  it("양쪽 모두 120px 공간이 없으면 비교를 거부한다", () => {
    const parked = { ...panel, x: 300, y: band.y + 90 + 119.9 };
    expect(() => studioFilterComparisonBandSize(band, parked)).toThrow("120px");
    expect(studioFilterComparisonBandSize(band, { ...parked, y: band.y + 90 + 120 })).toEqual({ width: 600, height: 120 });
  });
  it("패널이 옆에 있어도 원본 띠 자체가 120px보다 작으면 거절한다", () => {
    expect(() => studioFilterComparisonBandSize({ ...band, height: 119 }, { ...panel, x: 800 })).toThrow("120px");
  });
  it.each([{ ...panel, y: NaN }, { ...panel, width: 0 }, { ...panel, height: -1 }])(
    "손상된 화면 좌표 %j를 거부한다",
    (rect) => { expect(() => studioFilterComparisonBandSize(band, rect)).toThrow("화면 좌표"); },
  );
});
