import { describe, expect, it, vi } from "vitest";
import { maskOffsetAt, moveMaskAt, validateMaskPositions } from "./creative-video-mask-motion";
import { maskPattern, matchMask } from "./creative-video-mask-tracking";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));

function fixture(shiftX = 0, shiftY = 0, kind: "mask" | "scene" | "flat" = "scene"): ImageData {
  const width = 64; const height = 40;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const localX = x - shiftX - 26; const localY = y - shiftY - 15;
    const inside = localX >= 0 && localX < 10 && localY >= 0 && localY < 10;
    const gray = !inside || kind === "flat" ? 0 : kind === "mask" ? 255 : 30 + (localX ** 2 * 13 + localY ** 2 * 17 + localX * localY) % 225;
    const i = (y * width + x) * 4;
    data.set([gray, gray, gray, 255], i);
  }
  return { data, width, height, colorSpace: "srgb" };
}

describe("영상 선택 영역의 움직임 추정과 수동 보정", () => {
  it("양방향 이동을 찾고 직전 위치 주변에서 다시 찾을 때도 최초 기준 좌표를 반환한다", () => {
    const pattern = maskPattern(fixture(), fixture(0, 0, "mask"));
    const previous = matchMask(pattern, fixture(11, 3), { x: 0, y: 0 });
    expect(previous).toMatchObject({ x: 11, y: 3 });
    expect(matchMask(pattern, fixture(19, -2), previous)).toMatchObject({ x: 19, y: -2 });
    expect(matchMask(pattern, fixture(-7, 4), { x: 0, y: 0 })).toMatchObject({ x: -7, y: 4 });
  });
  it("무늬 없는 영역, 가려진 대상과 똑같은 후보가 두 곳인 화면에서는 위치를 단정하지 않는다", () => {
    const empty = fixture(0, 0, "flat");
    expect(() => maskPattern(empty, fixture(0, 0, "mask"))).toThrow("직접 맞추거나");
    const pattern = maskPattern(fixture(), fixture(0, 0, "mask"));
    expect(() => matchMask(pattern, empty, { x: 0, y: 0 })).toThrow("직접 맞추거나");
    const repeated = fixture(-8, 0); const second = fixture(8, 0);
    repeated.data.forEach((value, index) => { repeated.data[index] = Math.max(value, second.data[index] ?? 0); });
    expect(() => matchMask(pattern, repeated, { x: 0, y: 0 })).toThrow("직접 맞추거나");
  });
  it("동일 시각 보정은 교체하고 앞뒤 위치를 유지하며 선형 보간한다", () => {
    const a = { timeUs: 1000, x: -8, y: 3 }; const b = { timeUs: 6000, x: 12, y: 13 };
    const positions = moveMaskAt([a, { ...b, x: 0 }], b);
    expect(positions).toEqual([a, b]);
    expect(maskOffsetAt(positions, 0)).toEqual({ x: -8, y: 3 });
    expect(maskOffsetAt(positions, 3500)).toEqual({ x: 2, y: 8 });
    expect(maskOffsetAt(positions, 8000)).toEqual({ x: 12, y: 13 });
  });
  it("위치 한도·중복·역순·구간 밖·비정상 입력은 내보내기 전에 거절한다", () => {
    const a = { timeUs: 1000, x: 1, y: 0 }; const b = { ...a, timeUs: 2000 };
    for (const invalid of [[a, a], [b, a], [{ ...a, timeUs: 999 }], [{ ...b, timeUs: 3000 }], [{ ...a, x: NaN }], [{ ...b, y: 2.5 }]]) {
      expect(() => validateMaskPositions(invalid, 1000, 3000)).toThrow("구간");
    }
    expect(() => validateMaskPositions(Array.from({ length: 257 }, (_, timeUs) => ({ ...a, timeUs })), 0, 1000)).toThrow("256");
  });
});
