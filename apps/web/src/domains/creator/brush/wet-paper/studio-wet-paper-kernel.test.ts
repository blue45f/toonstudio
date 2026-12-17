/**
 * 젖은 종이 커널의 환경 입력 시험. 중립 환경은 환경 키가 생기기 전 커널과 같아야 저장된 모든 획의 바이트가
 * 그대로이고, 기울기 가속도는 결정적 사인(`detSin`)으로만 구하며, 커널은 패널 저장소를 읽지 않는다.
 */
import { afterEach, describe, expect, it } from "vitest";

import { resetStudioRebelleEnvironmentForTests, setStudioRebelleEnvironment } from "../studio-rebelle-physics-store";

import { createWetPaperKernel, type WetPaperKernel } from "./studio-wet-paper-kernel";
import { clamp01, detSin } from "./studio-wet-paper-math";
import { STUDIO_WET_PAPER_BAKE_PROGRAM_IDS } from "./studio-wet-paper-program-ids";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";

import type { StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";

const NEUTRAL_ENVIRONMENTS: readonly (Partial<StudioWetPaperEnvironment> | undefined)[] = [
  undefined,
  {},
  { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" },
  { tiltXDeg: 40, gravityStrength: 0 },
];

function expectNeutralEnvironmentTerms(kernel: WetPaperKernel, rewet: number): void {
  expect(Object.is(kernel.gravityAx, 0)).toBe(true);
  expect(Object.is(kernel.gravityAy, 0)).toBe(true);
  expect(kernel.evapModeScale).toBe(1);
  expect(kernel.rewet).toBe(clamp01(rewet));
}

afterEach(() => {
  resetStudioRebelleEnvironmentForTests();
});

describe("젖은 종이 커널 · 획의 환경", () => {
  it("중립 환경은 어떻게 써도 환경이 없는 커널과 같다", () => {
    for (const programId of STUDIO_WET_PAPER_BAKE_PROGRAM_IDS) {
      const program = STUDIO_WET_PAPER_BAKE_PROGRAMS[programId];
      const reference = createWetPaperKernel(program);
      expectNeutralEnvironmentTerms(reference, program.rewet);
      for (const environment of NEUTRAL_ENVIRONMENTS) {
        const kernel = createWetPaperKernel(program, environment);
        expect(kernel, `${programId} ${JSON.stringify(environment)}`).toEqual(reference);
        expectNeutralEnvironmentTerms(kernel, program.rewet);
      }
    }
  });

  it.each([
    [30, 0, 0.5],
    [-60, 45, 1],
    [1, -1, 0.25],
  ])("기울기 %d°·%d°, 세기 %d 의 가속도는 결정적 사인으로 구한다", (tiltXDeg, tiltYDeg, gravityStrength) => {
    const program = STUDIO_WET_PAPER_BAKE_PROGRAMS["curtis-watercolor-backrun"];
    const kernel = createWetPaperKernel(program, { tiltXDeg, tiltYDeg, gravityStrength });
    const expected = (tiltDeg: number): number => (tiltDeg === 0 ? 0 : 0.024 * gravityStrength * detSin((tiltDeg * Math.PI) / 180));
    expect(kernel.gravityAx).toBe(expected(tiltXDeg));
    expect(kernel.gravityAy).toBe(expected(tiltYDeg));
    expect(Math.abs(kernel.gravityAx - 0.024 * gravityStrength * Math.sin((tiltXDeg * Math.PI) / 180))).toBeLessThan(1e-9);
    expect(Math.abs(kernel.gravityAy - 0.024 * gravityStrength * Math.sin((tiltYDeg * Math.PI) / 180))).toBeLessThan(1e-9);
    expect(kernel.evapModeScale).toBe(1);
    expect(kernel.rewet).toBe(clamp01(program.rewet));
  });

  it("기울기만 적으면 세기는 기본 0.5이고, 0인 축은 +0이다", () => {
    const program = STUDIO_WET_PAPER_BAKE_PROGRAMS["moxi-sumi-dispersion"];
    const kernel = createWetPaperKernel(program, { tiltYDeg: -30 });
    expect(Object.is(kernel.gravityAx, 0)).toBe(true);
    expect(kernel.gravityAy).toBe(0.024 * 0.5 * detSin((-30 * Math.PI) / 180));
    expect(kernel.gravityAy).toBeLessThan(0);
    expect(kernel).toEqual(createWetPaperKernel(program, { tiltXDeg: 0, tiltYDeg: -30, gravityStrength: 0.5, dryingMode: "auto" }));
  });

  it("말리기는 증발 배율 2.4, 다시 적시기는 0.25와 다시 적심 0.72 이상이다", () => {
    for (const programId of STUDIO_WET_PAPER_BAKE_PROGRAM_IDS) {
      const program = STUDIO_WET_PAPER_BAKE_PROGRAMS[programId];
      const dry = createWetPaperKernel(program, { dryingMode: "dry" });
      expect(dry.evapModeScale).toBe(2.4);
      expect(dry.rewet).toBe(clamp01(program.rewet));
      expect(Object.is(dry.gravityAx, 0) && Object.is(dry.gravityAy, 0)).toBe(true);
      const rewet = createWetPaperKernel(program, { dryingMode: "rewet" });
      expect(rewet.evapModeScale).toBe(0.25);
      expect(rewet.rewet).toBeGreaterThanOrEqual(0.72);
      expect(rewet.rewet).toBe(Math.max(clamp01(program.rewet), 0.72));
    }
  });

  it("패널 저장소의 기울기·건조는 커널에 들어가지 않는다", () => {
    for (const programId of STUDIO_WET_PAPER_BAKE_PROGRAM_IDS) {
      const program = STUDIO_WET_PAPER_BAKE_PROGRAMS[programId];
      const neutral = createWetPaperKernel(program);
      setStudioRebelleEnvironment({ tiltXDeg: 60, dryingMode: "dry" });
      const kernel = createWetPaperKernel(program);
      expect(kernel).toEqual(neutral);
      expectNeutralEnvironmentTerms(kernel, program.rewet);
      resetStudioRebelleEnvironmentForTests();
    }
  });
});
