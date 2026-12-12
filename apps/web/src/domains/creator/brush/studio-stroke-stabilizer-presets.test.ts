import { describe, expect, it } from "vitest";

import { STABILIZER_MAX } from "../studio-brush";
import {
  createStudioStrokeStabilizerState,
  isStudioStabilizerMode,
  stabilizeStudioStrokeSample,
} from "./studio-stroke-stabilizer";
import {
  findActiveStudioStabilizerPreset,
  isStudioStabilizerPresetId,
  normalizeStudioStabilizerPresetId,
  resolveStudioStabilizerOptionsForState,
  resolveStudioStabilizerPreset,
  resolveStudioStabilizerPresetOptions,
  STUDIO_STABILIZER_PRESETS,
} from "./studio-stroke-stabilizer-presets";

describe("studio stroke stabilizer presets", () => {
  it("ships the nine purpose presets with checklist labels", () => {
    expect(STUDIO_STABILIZER_PRESETS.map((preset) => preset.label)).toEqual([
      "은은하게",
      "긴 선화",
      "큰 획",
      "무게 추",
      "느릴 때만",
      "빠를 때만",
      "고정 + 빠를 때",
      "펜 정밀",
      "느리면 세게",
    ]);
    expect(STUDIO_STABILIZER_PRESETS.map((preset) => preset.id)).toEqual([
      "subtle",
      "pulled-string",
      "massive",
      "weighted",
      "speed-smooth",
      "fast-strokes",
      "steady-fast",
      "precision-ink",
      "speed-range",
    ]);
  });

  it("keeps every preset inside the engine strength scale and a valid mode", () => {
    for (const preset of STUDIO_STABILIZER_PRESETS) {
      expect(preset.strength).toBeGreaterThan(0);
      expect(preset.strength).toBeLessThanOrEqual(STABILIZER_MAX);
      expect(isStudioStabilizerMode(preset.mode)).toBe(true);
    }
    // Preset identity is the (mode, strength) pair, so pairs must be unique.
    const pairs = STUDIO_STABILIZER_PRESETS.map((preset) => `${preset.mode}:${preset.strength}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("normalizes preset ids without accepting arbitrary persisted values", () => {
    expect(isStudioStabilizerPresetId("weighted")).toBe(true);
    expect(isStudioStabilizerPresetId("heavy")).toBe(false);
    expect(normalizeStudioStabilizerPresetId("speed-smooth")).toBe("speed-smooth");
    expect(normalizeStudioStabilizerPresetId("bogus")).toBe("subtle");
    expect(resolveStudioStabilizerPreset("massive").strength).toBe(9);
  });

  it("resolves preset options, attaching the speed gate only to the speed presets", () => {
    const speedSmooth = resolveStudioStabilizerPresetOptions(
      resolveStudioStabilizerPreset("speed-smooth"),
      2
    );
    expect(speedSmooth).toEqual({
      mode: "adaptive",
      strength: 5.5,
      coordinateScale: 2,
      speedGate: { minSpeed: 0, maxSpeed: 0.6 },
    });

    const weighted = resolveStudioStabilizerPresetOptions(
      resolveStudioStabilizerPreset("weighted")
    );
    expect(weighted.mode).toBe("weighted");
    expect(weighted).not.toHaveProperty("speedGate");

    expect(resolveStudioStabilizerPresetOptions(resolveStudioStabilizerPreset("fast-strokes"))).toEqual({
      mode: "standard",
      strength: 6,
      speedGate: { minSpeed: 0, maxSpeed: 0.6, invert: true },
    });
    expect(findActiveStudioStabilizerPreset("standard", 6)?.id).toBe("fast-strokes");
    expect(resolveStudioStabilizerPresetOptions(resolveStudioStabilizerPreset("steady-fast"))).toEqual({
      mode: "standard",
      strength: 7.5,
      speedGate: { minSpeed: 0, maxSpeed: 0.3, invert: true, ramp: 1.2, floor: 0.5 },
    });
    expect(findActiveStudioStabilizerPreset("standard", 7.5)?.id).toBe("steady-fast");
    // 세기 슬라이더는 1 단위라 수동 설정(standard 7·8)은 고정 + 빠를 때 게이트를 받지 않는다.
    expect(findActiveStudioStabilizerPreset("standard", 7)).toBeNull();
    expect(findActiveStudioStabilizerPreset("standard", 8)).toBeNull();
    expect(resolveStudioStabilizerPresetOptions(resolveStudioStabilizerPreset("speed-range"))).toEqual({
      mode: "standard",
      strength: 4.5,
      speedSamples: { slow: 8, fast: 2 },
    });
    expect(findActiveStudioStabilizerPreset("standard", 4.5)?.id).toBe("speed-range");
    expect(resolveStudioStabilizerOptionsForState("standard", 4).speedSamples).toBeUndefined();
    expect(resolveStudioStabilizerOptionsForState("standard", 5).speedSamples).toBeUndefined();
  });

  it("steady-fast always keeps half its strength and grows toward full strength as the pen speeds up", () => {
    const lagAt = (pxPerMs: number, options: Parameters<typeof stabilizeStudioStrokeSample>[2]) => {
      let state = createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
      let lag = 0;
      for (let timeStamp = 8; timeStamp <= 160; timeStamp += 8) {
        const result = stabilizeStudioStrokeSample(state, { x: timeStamp * pxPerMs, y: 0, timeStamp }, options);
        state = result.state;
        lag = timeStamp * pxPerMs - result.point[0];
      }
      return lag;
    };
    const steady = resolveStudioStabilizerPresetOptions(resolveStudioStabilizerPreset("steady-fast"));
    // 느린 선(0.2 CSS px/ms)은 게이트가 닫혀 강도 7.5 × 0.5 = 3.75 고정 보정과 같고, 빠른 선(2 px/ms)은 강도 7.5 전체와 같다.
    expect(lagAt(0.2, steady)).toBeCloseTo(lagAt(0.2, { mode: "standard", strength: 3.75 }), 9);
    expect(lagAt(0.2, steady)).toBeGreaterThan(0);
    expect(lagAt(2, steady)).toBeCloseTo(lagAt(2, { mode: "standard", strength: 7.5 }), 9);
    expect(lagAt(2, steady)).toBeGreaterThan(lagAt(2, { mode: "standard", strength: 3.75 }));
  });

  it("fast-strokes corrects only fast movement: a slow line follows the pen, a fast flick lags", () => {
    const options = resolveStudioStabilizerPresetOptions(resolveStudioStabilizerPreset("fast-strokes"));
    const lagAt = (pxPerMs: number) => {
      let state = createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
      let lag = 0;
      for (let timeStamp = 8; timeStamp <= 160; timeStamp += 8) {
        const result = stabilizeStudioStrokeSample(state, { x: timeStamp * pxPerMs, y: 0, timeStamp }, options);
        state = result.state;
        lag = timeStamp * pxPerMs - result.point[0];
      }
      return lag;
    };
    // 0.6 CSS px/ms 문턱 아래(0.3)는 보정이 없어 펜 그대로, 위(2)는 표준 강도 6 의 뒤처짐이 있다.
    expect(lagAt(0.3)).toBeCloseTo(0, 6);
    expect(lagAt(2)).toBeGreaterThan(5);
  });

  it("finds the active preset from persisted (mode, strength) state only", () => {
    expect(findActiveStudioStabilizerPreset("adaptive", 5.5)?.id).toBe("speed-smooth");
    expect(findActiveStudioStabilizerPreset("weighted", 6)?.id).toBe("weighted");
    expect(findActiveStudioStabilizerPreset("precision", 8.5)?.id).toBe("precision-ink");
    expect(findActiveStudioStabilizerPreset("adaptive", 3)).toBeNull();
    expect(findActiveStudioStabilizerPreset("bogus", 6)).toBeNull();
    expect(findActiveStudioStabilizerPreset("weighted", Number.NaN)).toBeNull();
  });

  it("restores the speed gate from state without extra persisted fields", () => {
    const gated = resolveStudioStabilizerOptionsForState("adaptive", 5.5, 1);
    expect(gated.speedGate).toEqual({ minSpeed: 0, maxSpeed: 0.6 });

    const manual = resolveStudioStabilizerOptionsForState("adaptive", 3, 1);
    expect(manual).not.toHaveProperty("speedGate");
    expect(manual).toMatchObject({ mode: "adaptive", strength: 3, coordinateScale: 1 });
  });

  it("changes the felt correction per preset against the same raw stroke", () => {
    const runStroke = (presetId: Parameters<typeof resolveStudioStabilizerPreset>[0]) => {
      const options = resolveStudioStabilizerPresetOptions(
        resolveStudioStabilizerPreset(presetId)
      );
      let state = createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
      let lagAtEnd = 0;
      for (let timeStamp = 16; timeStamp <= 160; timeStamp += 16) {
        const result = stabilizeStudioStrokeSample(
          state,
          { x: timeStamp, y: 0, timeStamp },
          options
        );
        state = result.state;
        lagAtEnd = timeStamp - result.point[0];
      }
      return lagAtEnd;
    };
    const subtleLag = runStroke("subtle");
    const massiveLag = runStroke("massive");
    expect(subtleLag).toBeGreaterThanOrEqual(0);
    expect(massiveLag).toBeGreaterThan(subtleLag);
  });

  it("runs the weighted preset through the engine with derived pressure", () => {
    const options = resolveStudioStabilizerPresetOptions(
      resolveStudioStabilizerPreset("weighted")
    );
    let state = createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
    let pressure = 1;
    for (let timeStamp = 16; timeStamp <= 192; timeStamp += 16) {
      const result = stabilizeStudioStrokeSample(
        state,
        { x: timeStamp * 2, y: 0, timeStamp },
        options
      );
      state = result.state;
      pressure = result.derivedPressure ?? 1;
    }
    expect(pressure).toBeLessThan(0.6);
    expect(pressure).toBeGreaterThanOrEqual(0.25);
  });
});
