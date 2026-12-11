import { describe, expect, it } from "vitest";
import { projectStudioBg3dAtmosphereSun, readStudioBg3dAtmosphereCompass, studioBg3dAtmosphereSunsEqual } from "./studio-bg3d-atmosphere-compass";

describe("태양 컴퍼스의 표시·입력 좌표", () => {
  it.each([-90, -45, 0, 30, 89, 90])("고도 %s°의 표시점을 다시 누르면 같은 방향이다", (elevationDeg) => {
    for (const azimuthDeg of [0, 35, 90, 180, 270, 359]) {
      const sun = { azimuthDeg, elevationDeg };
      const read = readStudioBg3dAtmosphereCompass(projectStudioBg3dAtmosphereSun(sun), azimuthDeg);
      expect(read).not.toBeNull();
      if (!read) throw new Error("컴퍼스 역변환 실패");
      expect(studioBg3dAtmosphereSunsEqual(sun, read)).toBe(true);
    }
  });
  it("수평·아래쪽 고도는 서로 다른 반경이고 중심의 방위는 유지한다", () => {
    expect(projectStudioBg3dAtmosphereSun({ azimuthDeg: 0, elevationDeg: 0 })).toEqual({ x: 52, y: 33 });
    expect(projectStudioBg3dAtmosphereSun({ azimuthDeg: 0, elevationDeg: -90 })).toEqual({ x: 52, y: 14 });
    expect(readStudioBg3dAtmosphereCompass({ x: 52, y: 52 }, 227)).toEqual({ azimuthDeg: 227, elevationDeg: 90 });
    expect(readStudioBg3dAtmosphereCompass({ x: 52, y: -100 }, 227)).toEqual({ azimuthDeg: 0, elevationDeg: -90 });
  });
  it("비정상 입력을 거절하고 0°와 360°는 같은 방향으로 읽는다", () => {
    expect(readStudioBg3dAtmosphereCompass({ x: Number.NaN, y: 52 }, 0)).toBeNull();
    expect(readStudioBg3dAtmosphereCompass({ x: 52, y: 52 }, Number.POSITIVE_INFINITY)).toBeNull();
    expect(studioBg3dAtmosphereSunsEqual({ azimuthDeg: 0, elevationDeg: 14 }, { azimuthDeg: 360, elevationDeg: 14 })).toBe(true);
    expect(studioBg3dAtmosphereSunsEqual({ azimuthDeg: 0, elevationDeg: 14 }, { azimuthDeg: 0, elevationDeg: 15 })).toBe(false);
  });
});
