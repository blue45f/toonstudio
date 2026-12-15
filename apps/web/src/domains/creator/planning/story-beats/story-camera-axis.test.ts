import { describe, expect, it } from "vitest";
import { deriveBlockingToCutSpec } from "./story-atelier-presets-and-blocking";
import { storyCameraSide } from "./story-camera-axis";
import type { StoryThreeDBlockingState } from "./story-beat-types";

const blocking = (angle: number): StoryThreeDBlockingState => ({
  actors: [{ id: "actor-a", labelKo: "A", x: 10, z: 20 }, { id: "actor-b", labelKo: "B", x: 110, z: 20 }],
  cameraAzimuthDeg: angle, cameraElevationDeg: 0, focalLengthMm: 50,
});

describe("동일 배우 축을 기준으로 한 3D 카메라 반구", () => {
  it("첫 컷에는 비교할 이전 구도가 없어 180도 방위각도 교차 경고를 만들지 않는다", () => {
    expect(deriveBlockingToCutSpec(blocking(180)).axisCrossedWarning).toBe(false);
  });
  it("방위각 부호가 달라도 같은 반구이면 카메라 측과 안전 판정이 같다", () => {
    expect(storyCameraSide(blocking(-30))).toBe(storyCameraSide(blocking(30)));
    expect(deriveBlockingToCutSpec(blocking(30), blocking(-30)).axisCrossedWarning).toBe(false);
    expect(storyCameraSide(blocking(-150))).toBe(storyCameraSide(blocking(150)));
  });
  it("실제로 반대 반구로 이동한 경우만 경고하고 축 위·배우 배치 변경은 제외한다", () => {
    expect(deriveBlockingToCutSpec(blocking(150), blocking(30)).axisCrossedWarning).toBe(true);
    expect(storyCameraSide(blocking(90))).toBe("center");
    expect(deriveBlockingToCutSpec(blocking(90), blocking(30)).axisCrossedWarning).toBe(false);
    const shifted: StoryThreeDBlockingState = { ...blocking(150), actors: [{ ...blocking(150).actors[0], x: 25 }, blocking(150).actors[1]] };
    expect(deriveBlockingToCutSpec(shifted, blocking(30)).axisCrossedWarning).toBe(false);
  });
  it("겹친 배우는 중심으로 처리하고 회전한 배우 축에서도 교차를 감지한다", () => {
    const coincident: StoryThreeDBlockingState = { ...blocking(150), actors: [blocking(150).actors[0], { ...blocking(150).actors[1], x: 10 }] };
    expect(storyCameraSide(coincident)).toBe("center");
    expect(deriveBlockingToCutSpec(coincident, { ...coincident, cameraAzimuthDeg: 30 }).axisCrossedWarning).toBe(false);
    const diagonal: StoryThreeDBlockingState = { ...blocking(0), actors: [blocking(0).actors[0], { ...blocking(0).actors[1], z: 120 }] };
    expect(deriveBlockingToCutSpec({ ...diagonal, cameraAzimuthDeg: 90 }, diagonal).axisCrossedWarning).toBe(true);
  });
  it("배우 사이 거리와 무관하게 축에 가까운 카메라의 교차 경고를 숨긴다", () => {
    for (const x of [11, 110, 310]) {
      const state = blocking(90.5);
      const actors: StoryThreeDBlockingState["actors"] = [state.actors[0], { ...state.actors[1], x }];
      const previous = { ...blocking(89.5), actors };
      const current = { ...state, actors };
      expect(storyCameraSide(current)).toBe("center");
      expect(deriveBlockingToCutSpec(current, previous).axisCrossedWarning).toBe(false);
    }
  });
});
