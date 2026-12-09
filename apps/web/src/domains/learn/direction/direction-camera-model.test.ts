import { describe, expect, it } from "vitest";
import {
  CAMERA_SHOT_BOXES, cameraAngleFromPoint, cameraBoxString, cameraClamp, cameraMovementBox,
  cameraPosition, cameraScreenPositions, cameraSide, normalizeCameraAngle,
} from "./direction-camera-model";

describe("연출 카메라의 공간 모델", () => {
  it("축의 같은 쪽에서는 좌우를 유지하고 반대편에서는 뒤집는다", () => {
    for (const angle of [225, 270, 315]) {
      const projected = cameraScreenPositions(angle);
      expect(projected.a).toBeLessThan(projected.b);
      expect(cameraSide(angle)).toBe("same");
    }
    for (const angle of [45, 90, 135]) {
      const projected = cameraScreenPositions(angle);
      expect(projected.a).toBeGreaterThan(projected.b);
      expect(cameraSide(angle)).toBe("opposite");
    }
    expect(cameraSide(0)).toBe("aligned");
    expect(cameraSide(180)).toBe("aligned");
    expect(cameraScreenPositions(0).a).toBe(cameraScreenPositions(0).b);
  });

  it.each([0, 45, 90, 180, 225, 270, 315, 359])("카메라 %i°를 드래그 좌표에서 같은 방향으로 복원한다", (angle) => {
    const { x, y } = cameraPosition(angle);
    expect(cameraAngleFromPoint(x, y)).toBe(angle);
  });

  it("비정상 입력과 한 바퀴를 넘는 각도를 유한한 범위로 다룬다", () => {
    expect(normalizeCameraAngle(-90)).toBe(270);
    expect(normalizeCameraAngle(720)).toBe(0);
    expect(normalizeCameraAngle(Number.NaN)).toBe(270);
    expect(cameraClamp(Number.POSITIVE_INFINITY, 0, 100)).toBe(0);
    expect(cameraClamp(-10, 0, 100)).toBe(0);
    expect(cameraClamp(110, 0, 100)).toBe(100);
  });

  it("거리 단계가 가까워질수록 같은 종횡비로 범위를 좁힌다", () => {
    const widths = Object.values(CAMERA_SHOT_BOXES).map((box) => box[2]);
    expect(widths).toEqual([...widths].sort((left, right) => right - left));
    for (const box of Object.values(CAMERA_SHOT_BOXES)) expect(box[2] / box[3]).toBeCloseTo(1.6);
    expect(cameraBoxString(CAMERA_SHOT_BOXES.close)).toBe("261 150 118 73.75");
  });

  it("팬과 틸트는 크기를 유지하고 줌은 크기를 바꾸며 끝점을 넘지 않는다", () => {
    for (const kind of ["pan", "tilt"] as const) {
      const start = cameraMovementBox(kind, 0), end = cameraMovementBox(kind, 100);
      expect(start.slice(2)).toEqual(end.slice(2));
      expect(start[kind === "pan" ? 0 : 1]).not.toBe(end[kind === "pan" ? 0 : 1]);
    }
    expect(cameraMovementBox("zoom-in", 100)[2]).toBeLessThan(cameraMovementBox("zoom-in", 0)[2]);
    expect(cameraMovementBox("zoom-out", 100)).toEqual(cameraMovementBox("zoom-in", 0));
    expect(cameraMovementBox("zoom-in", 400)).toEqual(cameraMovementBox("zoom-in", 100));
    expect(cameraMovementBox("pan", -20)).toEqual(cameraMovementBox("pan", 0));
  });
});
