import { describe, expect, it } from "vitest";

import { studioBg3dCameraForSave } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const stored: StudioBg3dCameraSettings = {
  position: [-0.06208677674246653, 0.8772541811305421, 2.9271835301586497],
  target: [-0.062279898737484324, 0.8772541811305419, 0],
  projection: "perspective", fovDegrees: 40, up: [0, 1, 0], nearClip: 0.1, zoom: 1,
};

describe("카메라를 조작하지 않은 컷 저장", () => {
  it("인물을 다시 연출해도 궤도 좌표와 시선에 쌓이는 오차를 원고에 복사하지 않는다", () => {
    const [x, y] = stored.position;
    let next = stored;
    for (let index = 0; index < 100; index++) {
      const [tx, ty, tz] = next.target;
      next = studioBg3dCameraForSave(next, {
        ...next, position: [x, y, 2.9271835301586626], target: [tx, ty + 1e-11, tz],
      });
    }
    expect(next).toEqual(stored);
    expect(studioBg3dCameraForSave(stored, undefined)).toBe(stored);
  });

  it("작가가 선택한 렌즈, 원근, 회전, 작은 카메라 이동은 그대로 남긴다", () => {
    const edits: Partial<StudioBg3dCameraSettings>[] = [
      { projection: "orthographic", orthographicHeight: 3 }, { nearClip: 0.10000000001 },
      { zoom: 1 + 1e-12 }, { fovDegrees: 40 + 1e-10 }, { up: [1e-11, 1, 0] },
      { lensShift: [1e-11, 0] }, { twoPointLocked: true },
      { target: [stored.target[0], stored.target[1], 1e-8] },
    ];
    for (const edit of edits) {
      const live = { ...stored, ...edit };
      expect(studioBg3dCameraForSave(stored, live)).toBe(live);
    }
  });
});
