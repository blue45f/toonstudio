import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStudioBg3dSolarSettings } from "../contracts/studio-bg3d-scenery-settings";
import { applyStudioBg3dGeographicSun, computeStudioBg3dGeographicSun, DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS as DEFAULT } from "./studio-bg3d-geographic-sun";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

afterEach(() => vi.unstubAllEnvs());
describe("날짜·위치 태양 모델", () => {
  it("NREL SPA 보고서 표 A5.1의 독립 수치와 NOAA 근사의 허용 오차 안에서 일치한다", () => {
    // https://docs.nlr.gov/docs/fy08osti/34302.pdf pp. A-15~A-16.
    // SPA의 고도1830.14m·820mbar·11°C 보정과 달리 이 모델은 NOAA 표준 굴절을 사용한다.
    const result = computeStudioBg3dGeographicSun({ date: "2003-10-17", time: "12:30:30", utcOffsetMinutes: -420,
      latitudeDegrees: 39.742476, longitudeDegrees: -105.1786, northRotationDegrees: 0 });
    expect(result.julianDay).toBeCloseTo(2452930.312847, 5);
    expect(Math.abs(result.azimuthDegrees - 194.34024)).toBeLessThan(0.03);
    expect(Math.abs(90 - result.apparentElevationDegrees - 50.11162)).toBeLessThan(0.03);
    expect(Math.hypot(...result.direction)).toBeCloseTo(1, 12);
  });
  it("서로 다른 UTC 오프셋과 날짜로 표현한 같은 시각은 같은 태양이다", () => {
    const a = computeStudioBg3dGeographicSun({ ...DEFAULT, date: "2026-12-09", time: "00:30:00", utcOffsetMinutes: 540 });
    const b = computeStudioBg3dGeographicSun({ ...DEFAULT, date: "2026-12-08", time: "15:30:00", utcOffsetMinutes: 0 });
    expect(a).toEqual(b);
  });
  it("실행 호스트의 시간대가 달라도 결과가 바뀌지 않는다", () => {
    vi.stubEnv("TZ", "America/Los_Angeles"); const west = computeStudioBg3dGeographicSun(DEFAULT);
    vi.stubEnv("TZ", "Asia/Seoul"); expect(computeStudioBg3dGeographicSun(DEFAULT)).toEqual(west);
  });
  it("북쪽 회전만 바꾸면 물리 태양 방위각은 유지하며 장면 방향만 회전한다", () => {
    const a = computeStudioBg3dGeographicSun(DEFAULT), b = computeStudioBg3dGeographicSun({ ...DEFAULT, northRotationDegrees: 90 });
    expect(b.azimuthDegrees).toBe(a.azimuthDegrees);
    expect(b.direction[0]).toBeCloseTo(a.direction[2], 12);
    expect(b.direction[1]).toBe(a.direction[1]);
    expect(b.direction[2]).toBeCloseTo(-a.direction[0], 12);
  });
  it.each([-90, 90])("극지방 위도 %s에서도 유한하며 계절의 백야·극야를 구분한다", (latitudeDegrees) => {
    const summer = computeStudioBg3dGeographicSun({ ...DEFAULT, latitudeDegrees, date: "2024-06-21" });
    const winter = computeStudioBg3dGeographicSun({ ...DEFAULT, latitudeDegrees, date: "2024-12-21" });
    expect([...summer.direction, ...winter.direction, summer.azimuthDegrees, winter.azimuthDegrees].every(Number.isFinite)).toBe(true);
    expect(summer.aboveHorizon).toBe(latitudeDegrees > 0); expect(winter.aboveHorizon).toBe(latitudeDegrees < 0);
  });
  it("실제 key 라이트에 방향·세기를 굽고 밤에는 끄며 환경광·fill을 보존한다", () => {
    const original = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.lighting;
    const day = applyStudioBg3dGeographicSun(original, DEFAULT);
    const night = applyStudioBg3dGeographicSun(original, { ...DEFAULT, time: "00:00:00" });
    expect(day.key.direction).toEqual(computeStudioBg3dGeographicSun(DEFAULT).direction);
    expect(day.key.intensity).toBeGreaterThan(1); expect(night.key.intensity).toBe(0);
    expect(day.solar).toEqual(DEFAULT); expect(day.environment).toBe(original.environment); expect(day.fill).toBe(original.fill);
  });
  it.each(["2025-02-29", "2024-04-31", "1799-12-31", "2101-01-01", "2026-1-01"])("존재하지 않거나 범위 밖 날짜 %s를 거부한다", (date) => {
    expect(() => parseStudioBg3dSolarSettings({ ...DEFAULT, date })).toThrow(TypeError);
  });
  it("윤일·분 단위 시차를 보존하고 모호한 시각·NaN·빠진 값을 거부한다", () => {
    expect(parseStudioBg3dSolarSettings({ ...DEFAULT, date: "2024-02-29", utcOffsetMinutes: 345 })?.utcOffsetMinutes).toBe(345);
    for (const patch of [{ time: "24:00:00" }, { time: "12:30" }, { latitudeDegrees: NaN }, { utcOffsetMinutes: 345.5 }, { longitudeDegrees: 181 }]) {
      expect(() => parseStudioBg3dSolarSettings({ ...DEFAULT, ...patch })).toThrow(TypeError);
    }
  });
});
