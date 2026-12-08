import { describe, expect, it } from "vitest";

import {
  evaluatePressureStrokeWidthPx,
  INK_PRESSURE_CURVE_PRESETS,
  processStabilizedInkStroke,
  stabilizationPercentToGraphConfig,
} from "../pressure-stabilization-presets";
import { pathJitterEnergy } from "../stabilizer";

describe("pressure-stabilization-presets", () => {
  it("0~100% 선 보정을 none / ema / spring 그래프 설정으로 결정론적으로 매핑한다", () => {
    expect(stabilizationPercentToGraphConfig(0)).toEqual({
      kind: "none",
      strength: 0,
      predictionMs: 0,
    });
    expect(stabilizationPercentToGraphConfig(35)).toEqual({
      kind: "ema",
      strength: 0.35,
      predictionMs: 0,
    });
    expect(stabilizationPercentToGraphConfig(80)).toEqual({
      kind: "spring",
      strength: 0.8,
      predictionMs: 0,
    });
  });

  it("필압 두께 조절이 꺼지면 고정 두께를 유지하고 켜지면 4종 베지어 곡선별로 단조 증가 두께를 산출한다", () => {
    expect(
      evaluatePressureStrokeWidthPx({
        baseSizePx: 12,
        rawPressure: 0.2,
        pressureAffectsThickness: false,
        curveId: "curve-1",
      }),
    ).toBe(12);

    for (const preset of INK_PRESSURE_CURVE_PRESETS) {
      const light = evaluatePressureStrokeWidthPx({
        baseSizePx: 12,
        rawPressure: 0.2,
        pressureAffectsThickness: true,
        curveId: preset.id,
      });
      const heavy = evaluatePressureStrokeWidthPx({
        baseSizePx: 12,
        rawPressure: 0.85,
        pressureAffectsThickness: true,
        curveId: preset.id,
      });
      expect(heavy).toBeGreaterThan(light);
    }

    // 부드러운 잉크(curve-2)는 약한 필압(0.3)에서 강한 필압 테이퍼(curve-4)보다 더 두꺼운 선을 낸다
    const softMid = evaluatePressureStrokeWidthPx({
      baseSizePx: 16,
      rawPressure: 0.3,
      pressureAffectsThickness: true,
      curveId: "curve-2",
    });
    const heavyTaperMid = evaluatePressureStrokeWidthPx({
      baseSizePx: 16,
      rawPressure: 0.3,
      pressureAffectsThickness: true,
      curveId: "curve-4",
    });
    expect(softMid).toBeGreaterThan(heavyTaperMid);
  });

  it("선 보정 적용 시 손떨림 지터 에너지를 줄이면서도 마지막 펜업 끝점 좌표에 정확히 수렴한다", () => {
    const noisyRaw = Array.from({ length: 16 }, (_, i) => ({
      x: i * 10,
      y: (i % 2 === 0 ? 1 : -1) * (i === 0 || i === 15 ? 0 : 4),
      pressure: 0.4 + (i / 15) * 0.5,
      tMs: i * 16,
    }));

    const unstabilized = processStabilizedInkStroke(noisyRaw, {
      baseSizePx: 12,
      stabilizationPercent: 0,
      pressureAffectsThickness: true,
      curveId: "curve-1",
    });
    const stabilized = processStabilizedInkStroke(noisyRaw, {
      baseSizePx: 12,
      stabilizationPercent: 45,
      pressureAffectsThickness: true,
      curveId: "curve-1",
    });

    const rawEnergy = pathJitterEnergy(
      unstabilized.map((p, idx) => ({
        ...p,
        velocity: 0,
        altitudeDeg: 90,
        azimuthDeg: 0,
        source: "coalesced" as const,
        sourceSampleIndex: idx,
      })),
    );
    const smoothEnergy = pathJitterEnergy(
      stabilized.map((p, idx) => ({
        ...p,
        velocity: 0,
        altitudeDeg: 90,
        azimuthDeg: 0,
        source: "coalesced" as const,
        sourceSampleIndex: idx,
      })),
    );

    expect(smoothEnergy).toBeLessThan(rawEnergy);
    expect(stabilized.at(-1)?.x).toBe(noisyRaw.at(-1)?.x);
    expect(stabilized.at(-1)?.y).toBe(noisyRaw.at(-1)?.y);
  });
});
