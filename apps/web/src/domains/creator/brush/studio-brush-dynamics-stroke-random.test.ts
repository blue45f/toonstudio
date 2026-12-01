import { describe, expect, it } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  resolveStudioBrushDynamics,
  serializeStudioBrushDynamicsSettingsCanonical,
  type StudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import {
  STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_EN,
  STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_KO,
} from "./studio-brush-dynamics-source-i18n";

/**
 * Procreate Shape "Randomized" (rotation drawn when the stroke begins) expressed as Krita's
 * "Fuzzy Stroke" sensor: the `stroke-random` source mapped onto a whole-turn additive angle.
 */
const RANDOMIZED_ROTATION: StudioBrushDynamicsSettings = {
  angle: {
    base: 0,
    mappings: [{ source: "stroke-random", mode: "add", from: -180, to: 180 }],
    jitter: null,
  },
};

function strokeAngle(seed: number, sample?: Parameters<typeof resolveStudioBrushDynamics>[0]): number {
  return resolveStudioBrushDynamics(sample ?? { pressure: 0.5, stampIndex: 0 }, {
    ...RANDOMIZED_ROTATION,
    seed,
  }).angle;
}

const SEEDS = Array.from({ length: 400 }, (_, index) => Math.imul(index + 1, 0x01_00_01_93) >>> 0);

describe("stroke-random dynamics source", () => {
  it("normalizes the source and keeps it through the canonical serialization", () => {
    const normalized = normalizeStudioBrushDynamicsSettings(RANDOMIZED_ROTATION);
    expect(normalized.angle.mappings).toHaveLength(1);
    expect(normalized.angle.mappings[0]).toMatchObject({
      source: "stroke-random",
      mode: "add",
      from: -180,
      to: 180,
      amount: 1,
    });

    const reparsed = normalizeStudioBrushDynamicsSettings(
      JSON.parse(serializeStudioBrushDynamicsSettingsCanonical(normalized)) as StudioBrushDynamicsSettings,
    );
    expect(serializeStudioBrushDynamicsSettingsCanonical(reparsed))
      .toBe(serializeStudioBrushDynamicsSettingsCanonical(normalized));
  });

  it("reads one value for the whole stroke whatever the pen does", () => {
    const reference = strokeAngle(0x5eed);
    for (const sample of [
      { pressure: 0.05, stampIndex: 0 },
      { pressure: 1, speed: 12, stampIndex: 7 },
      { pressure: 0.4, tiltX: 50, tiltY: -20, twist: 200, direction: 135, stampIndex: 4_000 },
    ]) {
      expect(strokeAngle(0x5eed, sample)).toBe(reference);
    }
  });

  it("holds every planned dab of a stroke at that stroke's angle and redraws it for the next stroke", () => {
    const plan = (seed: number) => planStudioDynamicBrush({
      points: [0, 0, 60, 30, 140, -20, 220, 40],
      pressures: [0.1, 0.9, 0.3, 0.7],
      speeds: [0, 4, 9, 2],
      tiltXs: [0, 30, -40, 10],
      tiltYs: [0, 10, 25, -30],
      baseWidth: 12,
      baseOpacity: 1,
      settings: RANDOMIZED_ROTATION,
      seed,
    }).dabs;

    const first = plan(11);
    const second = plan(12);
    expect(first.length).toBeGreaterThan(10);
    const firstAngles = new Set(first.map((dab) => dab.angle));
    const secondAngles = new Set(second.map((dab) => dab.angle));
    expect(firstAngles.size).toBe(1);
    expect(secondAngles.size).toBe(1);
    expect([...firstAngles][0]).not.toBe([...secondAngles][0]);
    expect(plan(11).map((dab) => dab.angle)).toEqual(first.map((dab) => dab.angle));
  });

  it("spreads strokes evenly over the whole turn", () => {
    const angles = SEEDS.map((seed) => strokeAngle(seed));
    const bins = Array.from({ length: 8 }, () => 0);
    for (const angle of angles) {
      expect(angle).toBeGreaterThanOrEqual(-180);
      expect(angle).toBeLessThanOrEqual(180);
      bins[Math.min(7, Math.floor((angle + 180) / 45))]! += 1;
    }
    // 400 strokes over 8 sectors: 50 expected per sector.
    for (const count of bins) {
      expect(count).toBeGreaterThan(30);
      expect(count).toBeLessThan(70);
    }
  });

  it("draws an independent value for each output it drives", () => {
    const settings = (seed: number): StudioBrushDynamicsSettings => ({
      ...RANDOMIZED_ROTATION,
      width: { base: 20, mappings: [{ source: "stroke-random", mode: "multiply", from: 0.5, to: 1.5 }] },
      seed,
    });
    const pairs = SEEDS.map((seed) => {
      const recipe = resolveStudioBrushDynamics({ pressure: 0.5 }, settings(seed));
      return [recipe.width, recipe.angle] as const;
    });
    const meanX = pairs.reduce((sum, [x]) => sum + x, 0) / pairs.length;
    const meanY = pairs.reduce((sum, [, y]) => sum + y, 0) / pairs.length;
    let covariance = 0;
    let varianceX = 0;
    let varianceY = 0;
    for (const [x, y] of pairs) {
      covariance += (x - meanX) * (y - meanY);
      varianceX += (x - meanX) ** 2;
      varianceY += (y - meanY) ** 2;
    }
    expect(varianceX).toBeGreaterThan(0);
    expect(Math.abs(covariance / Math.sqrt(varianceX * varianceY))).toBeLessThan(0.15);
  });

  it("leaves strokes without the source exactly as before", () => {
    const pressureOnly: StudioBrushDynamicsSettings = {
      width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 0.5, to: 1.5 }] },
    };
    const withUnusedSeed = (seed: number) => resolveStudioBrushDynamics(
      { pressure: 0.25, stampIndex: 3 },
      { ...pressureOnly, seed },
    );
    expect(withUnusedSeed(1)).toEqual(withUnusedSeed(987_654));
  });
});

describe("stroke-random source i18n", () => {
  it("registers the same non-empty keys in ko and en", () => {
    expect(Object.keys(STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_EN).sort())
      .toEqual(Object.keys(STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_KO).sort());
    for (const text of [
      ...Object.values(STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_KO),
      ...Object.values(STUDIO_BRUSH_DYNAMICS_SOURCE_I18N_EN),
    ]) {
      expect(text.trim()).not.toBe("");
    }
  });
});
