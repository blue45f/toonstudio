import { describe, expect, it } from "vitest";
import { createStudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { studioBg3dBackplateUv } from "./studio-bg3d-backplate-transform";

const SETTINGS = createStudioBg3dBackplateSettings({ hash: `sha256:${"a".repeat(64)}`, byteSize: 100, mime: "image/png", width: 400, height: 200 });
function unpad(uv: readonly [number, number]): readonly [number, number] { return [(uv[0] * 402 - 1) / 400, (uv[1] * 202 - 1) / 200]; }
describe("2D 배경 이미지의 실제 출력 좌표", () => {
  it("정사각형 화면에서도 원본 2:1 비율을 유지하고 이미지 밖은 패딩으로 보낸다", () => {
    const frame = { width: 500, height: 500 };
    expect(unpad(studioBg3dBackplateUv(SETTINGS, frame, 0.5, 0.5))).toEqual([0.5, 0.5]);
    expect(unpad(studioBg3dBackplateUv(SETTINGS, frame, 1, 0.75))).toEqual([1, 1]);
    expect(unpad(studioBg3dBackplateUv(SETTINGS, frame, 0, 0))[1]).toBeLessThan(0);
  });
  it("회전·크기·이동·반전을 이미지 중심에서 합성한다", () => {
    const frame = { width: 400, height: 200 };
    expect(unpad(studioBg3dBackplateUv({ ...SETTINGS, flipX: true }, frame, 0.2, 0.7))[0]).toBeCloseTo(0.8, 12);
    expect(unpad(studioBg3dBackplateUv({ ...SETTINGS, flipY: true }, frame, 0.2, 0.7))[1]).toBeCloseTo(0.3, 12);
    const moved = { ...SETTINGS, offsetX: 0.2, offsetY: -0.1, scale: 2, rotationDegrees: 90 };
    const center = unpad(studioBg3dBackplateUv(moved, frame, 0.7, 0.4));
    expect(center[0]).toBeCloseTo(0.5, 12); expect(center[1]).toBeCloseTo(0.5, 12);
  });
  it("해상도만 바뀌면 동일한 UV이며 세로 컷은 늘이지 않고 새 비율로 맞춘다", () => {
    expect(studioBg3dBackplateUv(SETTINGS, { width: 400, height: 200 }, 0.3, 0.7))
      .toEqual(studioBg3dBackplateUv(SETTINGS, { width: 4000, height: 2000 }, 0.3, 0.7));
    const portrait = unpad(studioBg3dBackplateUv(SETTINGS, { width: 200, height: 400 }, 1, 0.625));
    expect(portrait[0]).toBeCloseTo(1, 12); expect(portrait[1]).toBeCloseTo(1, 12);
  });
  it("중앙 crop과 각 분할 타일이 원래 전체 프레임의 같은 픽셀을 샘플한다", () => {
    const settings = { ...SETTINGS, offsetX: 0.13, offsetY: -0.07, rotationDegrees: 37, flipX: true };
    const full = { width: 1600, height: 900 };
    const view = { enabled: true, fullWidth: 1600, fullHeight: 900, offsetX: 400, offsetY: 100, width: 600, height: 700 };
    const crop = studioBg3dBackplateUv(settings, { width: 600, height: 700, view }, 0.3, 0.8);
    const expected = studioBg3dBackplateUv(settings, full, (400 + 0.3 * 600) / 1600, 1 - (100 + 0.2 * 700) / 900);
    expect(crop[0]).toBeCloseTo(expected[0], 12); expect(crop[1]).toBeCloseTo(expected[1], 12);
    const left = studioBg3dBackplateUv(settings, { width: 300, height: 700, view: { ...view, width: 300 } }, 1, 0.8);
    const right = studioBg3dBackplateUv(settings, { width: 300, height: 700, view: { ...view, offsetX: 700, width: 300 } }, 0, 0.8);
    expect(left).toEqual(right);
  });
});
