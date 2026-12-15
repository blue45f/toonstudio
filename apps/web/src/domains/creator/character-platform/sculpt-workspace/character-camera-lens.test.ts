import { PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";

import { backplateFovToLensMm, backplateLensToFovDeg } from "./backplate-perspective";
import {
  applyCharacterLensFocalToCamera,
  CHARACTER_LENS_DEFAULT_MM,
  CHARACTER_LENS_MAX_MM,
  CHARACTER_LENS_MIN_MM,
  CHARACTER_LENS_SLIDER_STEPS,
  CHARACTER_LENS_STANDARD_MM,
  characterLensFocalAtSliderPosition,
  characterLensFocalToFovDeg,
  characterLensFovToFocalMm,
  characterLensSliderPosition,
  clampCharacterLensFocal,
  formatCharacterLensFocal,
  formatCharacterLensFov,
  normalizeCharacterLensFocal,
  snapCharacterLensFocal,
  stepCharacterLensFocal,
} from "./character-camera-lens";

describe("35mm 환산 렌즈 계산(세로 24mm 센서)", () => {
  it("표준 초점거리의 세로 화각이 핀홀 공식과 맞는다", () => {
    expect(characterLensFocalToFovDeg(50)).toBeCloseTo(26.9915, 3);
    expect(characterLensFocalToFovDeg(24)).toBeCloseTo(53.1301, 3);
    expect(characterLensFocalToFovDeg(12)).toBeCloseTo(90, 9);
    expect(characterLensFovToFocalMm(90)).toBeCloseTo(12, 9);
  });

  it("mm → 화각 → mm, 화각 → mm → 화각 왕복이 보존된다", () => {
    for (const mm of [12, 14, 18.5, 24, 35, 50, 85, 135, 200, 0.5, 800]) {
      expect(characterLensFovToFocalMm(characterLensFocalToFovDeg(mm))).toBeCloseTo(mm, 9);
    }
    for (const fov of [1, 6.87, 27, 45, 90, 120, 179]) {
      expect(characterLensFocalToFovDeg(characterLensFovToFocalMm(fov))).toBeCloseTo(fov, 9);
    }
  });

  it("원고 배경 맞춤의 렌즈 환산과 같은 기준을 쓴다", () => {
    for (const mm of [14, 35, 50, 135]) {
      expect(characterLensFocalToFovDeg(mm)).toBeCloseTo(backplateLensToFovDeg(mm), 9);
      expect(characterLensFovToFocalMm(characterLensFocalToFovDeg(mm))).toBeCloseTo(backplateFovToLensMm(backplateLensToFovDeg(mm)), 9);
    }
  });

  it("뷰포트 종횡비와 상관없이 같은 mm는 같은 세로 화각이다", () => {
    const wide = new PerspectiveCamera(30, 16 / 9);
    const tall = new PerspectiveCamera(30, 9 / 16);
    applyCharacterLensFocalToCamera(wide, 85);
    applyCharacterLensFocalToCamera(tall, 85);
    expect(wide.fov).toBeCloseTo(tall.fov, 12);
  });

  it("잘못된 값은 거절한다", () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => characterLensFocalToFovDeg(bad)).toThrow(RangeError);
    for (const bad of [0, 180, 200, -1, Number.NaN]) expect(() => characterLensFovToFocalMm(bad)).toThrow(RangeError);
  });

  it("범위(12~200mm) 안으로 맞추고, 이전에 저장된 값도 읽는다", () => {
    expect(clampCharacterLensFocal(5)).toBe(CHARACTER_LENS_MIN_MM);
    expect(clampCharacterLensFocal(900)).toBe(CHARACTER_LENS_MAX_MM);
    expect(clampCharacterLensFocal(Number.NaN)).toBe(CHARACTER_LENS_DEFAULT_MM);
    expect(clampCharacterLensFocal(Number.POSITIVE_INFINITY)).toBe(CHARACTER_LENS_MAX_MM);
    // 이전 초점거리 선택 상자는 "35" 같은 숫자 문자열을 썼다.
    expect(normalizeCharacterLensFocal("35")).toBe(35);
    expect(normalizeCharacterLensFocal(" 85mm ")).toBe(85);
    expect(normalizeCharacterLensFocal(24)).toBe(24);
    expect(normalizeCharacterLensFocal(44.84)).toBe(44.8);
    expect(normalizeCharacterLensFocal(300)).toBe(200);
    expect(normalizeCharacterLensFocal("8")).toBe(12);
    for (const bad of [undefined, null, "", "wide", Number.NaN, -3, 0, {}]) {
      expect(normalizeCharacterLensFocal(bad)).toBe(CHARACTER_LENS_DEFAULT_MM);
    }
    expect(normalizeCharacterLensFocal("abc", 35)).toBe(35);
  });

  it("로그 슬라이더 위치와 mm가 서로 바뀌고 양 끝이 범위 끝이다", () => {
    expect(characterLensSliderPosition(CHARACTER_LENS_MIN_MM)).toBeCloseTo(0, 9);
    expect(characterLensSliderPosition(CHARACTER_LENS_MAX_MM)).toBeCloseTo(CHARACTER_LENS_SLIDER_STEPS, 9);
    for (const mm of [12, 14, 24, 35, 50, 85, 135, 200, 63.3]) {
      expect(characterLensFocalAtSliderPosition(characterLensSliderPosition(mm))).toBeCloseTo(mm, 9);
    }
    // 같은 비율(2배)은 슬라이더에서 같은 거리다.
    const span = (a: number, b: number) => characterLensSliderPosition(b) - characterLensSliderPosition(a);
    expect(span(12, 24)).toBeCloseTo(span(50, 100), 9);
    expect(characterLensFocalAtSliderPosition(-50)).toBe(CHARACTER_LENS_MIN_MM);
    expect(characterLensFocalAtSliderPosition(5000)).toBe(CHARACTER_LENS_MAX_MM);
    expect(characterLensFocalAtSliderPosition(Number.NaN)).toBe(CHARACTER_LENS_DEFAULT_MM);
  });

  it("끌어서 고른 값은 가까운 표준 눈금에만 붙는다", () => {
    expect(CHARACTER_LENS_STANDARD_MM).toEqual([14, 24, 35, 50, 85, 135, 200]);
    expect(snapCharacterLensFocal(49)).toBe(50);
    expect(snapCharacterLensFocal(51.5)).toBe(50);
    expect(snapCharacterLensFocal(36)).toBe(35);
    expect(snapCharacterLensFocal(196)).toBe(200);
    expect(snapCharacterLensFocal(42)).toBe(42);
    expect(snapCharacterLensFocal(65)).toBe(65);
    // 눈금 사이 거리의 절반보다 훨씬 작은 범위만 붙으므로 모든 눈금이 서로 겹치지 않는다.
    const positions = CHARACTER_LENS_STANDARD_MM.map(characterLensSliderPosition);
    for (let index = 1; index < positions.length; index += 1) {
      expect((positions[index] ?? 0) - (positions[index - 1] ?? 0)).toBeGreaterThan(0.012 * CHARACTER_LENS_SLIDER_STEPS * 2);
    }
  });

  it("키보드 걸음: 화살표는 1mm, 큰 걸음은 다음 표준 초점거리", () => {
    expect(stepCharacterLensFocal(50, 1)).toBe(51);
    expect(stepCharacterLensFocal(50, -1)).toBe(49);
    expect(stepCharacterLensFocal(44.8, 1)).toBe(45);
    expect(stepCharacterLensFocal(44.8, -1)).toBe(44);
    expect(stepCharacterLensFocal(12, -1)).toBe(12);
    expect(stepCharacterLensFocal(200, 1)).toBe(200);
    expect(stepCharacterLensFocal(50, 1, "standard")).toBe(85);
    expect(stepCharacterLensFocal(50, -1, "standard")).toBe(35);
    expect(stepCharacterLensFocal(40, 1, "standard")).toBe(50);
    expect(stepCharacterLensFocal(40, -1, "standard")).toBe(35);
    expect(stepCharacterLensFocal(13, -1, "standard")).toBe(CHARACTER_LENS_MIN_MM);
    expect(stepCharacterLensFocal(200, 1, "standard")).toBe(CHARACTER_LENS_MAX_MM);
    expect(stepCharacterLensFocal(5, 1, "standard")).toBe(14);
  });

  it("표시는 mm는 0.1 단위, 화각은 소수 한 자리다", () => {
    expect(formatCharacterLensFocal(50)).toBe("50mm");
    expect(formatCharacterLensFocal(44.84)).toBe("44.8mm");
    expect(formatCharacterLensFov(characterLensFocalToFovDeg(50))).toBe("27.0°");
  });

  it("원근 카메라에만 화각을 적용하고 투영 행렬을 다시 만든다", () => {
    const camera = { fov: 35, updateProjectionMatrix: vi.fn() };
    expect(applyCharacterLensFocalToCamera(camera, 24)).toBe(true);
    expect(camera.fov).toBeCloseTo(characterLensFocalToFovDeg(24), 12);
    expect(camera.updateProjectionMatrix).toHaveBeenCalledTimes(1);
    expect(applyCharacterLensFocalToCamera(camera, 5)).toBe(true);
    expect(camera.fov).toBeCloseTo(90, 9);
    expect(applyCharacterLensFocalToCamera(null, 50)).toBe(false);
    expect(applyCharacterLensFocalToCamera({ zoom: 1 }, 50)).toBe(false);
    expect(applyCharacterLensFocalToCamera({ fov: "wide", updateProjectionMatrix: () => undefined }, 50)).toBe(false);
  });
});
