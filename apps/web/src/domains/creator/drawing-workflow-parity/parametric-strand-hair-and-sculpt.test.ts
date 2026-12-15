import { describe, expect, it } from "vitest";

import {
  DEFAULT_HEAD_COLLIDER,
  HAIR_TRIANGLE_BUDGETS,
  generateParametricHairStrands,
  resolveAnatomicalProportionBlendTree,
  type HairCrossSection,
  type HairRegion,
} from "./parametric-strand-hair-and-sculpt";

describe("parametric-strand-hair-and-sculpt", () => {
  it("supports all 5 hair regions and all 3 cross-sections deterministically", () => {
    const regions: readonly HairRegion[] = [
      "bangs",
      "side_lock",
      "back_volume",
      "ponytail",
      "ahoge",
    ];
    const sections: readonly HairCrossSection[] = ["diamond", "ribbon", "capsule"];

    for (const region of regions) {
      for (const crossSection of sections) {
        const first = generateParametricHairStrands({
          region,
          strandCount: 12,
          lengthSegments: 8,
          crossSection,
          seed: 777,
        });
        const second = generateParametricHairStrands({
          region,
          strandCount: 12,
          lengthSegments: 8,
          crossSection,
          seed: 777,
        });
        expect(first).toEqual(second);
        expect(first.emittedStrandCount).toBe(12);
        expect(first.totalTriangles).toBeLessThanOrEqual(first.triangleBudget);
        expect(first.minHeadSurfaceDistanceMeters).toBeGreaterThanOrEqual(
          DEFAULT_HEAD_COLLIDER.clearanceMeters - 1e-6,
        );
      }
    }
  });

  it("enforces strict mobile and desktop triangle budget caps even under adversarial strand counts", () => {
    const mobile = generateParametricHairStrands({
      region: "back_volume",
      strandCount: 4_000,
      lengthSegments: 24,
      crossSection: "capsule",
      profile: "mobile",
    });
    expect(mobile.triangleBudget).toBe(HAIR_TRIANGLE_BUDGETS.mobile);
    expect(mobile.budgetClamped).toBe(true);
    expect(mobile.totalTriangles).toBeLessThanOrEqual(HAIR_TRIANGLE_BUDGETS.mobile);
    expect(mobile.emittedStrandCount).toBeLessThan(mobile.requestedStrandCount);

    const desktop = generateParametricHairStrands({
      region: "ponytail",
      strandCount: 2_500,
      lengthSegments: 20,
      crossSection: "diamond",
      profile: "desktop",
    });
    expect(desktop.budgetClamped).toBe(true);
    expect(desktop.totalTriangles).toBeLessThanOrEqual(HAIR_TRIANGLE_BUDGETS.desktop);
  });

  it("clamps every sample strictly outside head collider radius + clearance under extreme curl & sag", () => {
    const collider = {
      center: [0, 1.56, 0] as const,
      radiusMeters: 0.14,
      clearanceMeters: 0.015,
    };
    const result = generateParametricHairStrands({
      region: "bangs",
      strandCount: 24,
      lengthSegments: 14,
      curlAmplitudeMeters: 0.08,
      curlFrequency: 8,
      gravitySag01: 1,
      headCollider: collider,
    });

    const minAllowed = collider.radiusMeters + collider.clearanceMeters;
    for (const strand of result.strands) {
      for (const sample of strand.samples) {
        const dist = Math.hypot(
          sample.position[0] - collider.center[0],
          sample.position[1] - collider.center[1],
          sample.position[2] - collider.center[2],
        );
        expect(dist).toBeGreaterThanOrEqual(minAllowed - 1e-6);
      }
      // Taper narrows monotonically from root to tip
      const rootW = strand.samples[0]!.widthMeters;
      const tipW = strand.samples[strand.samples.length - 1]!.widthMeters;
      expect(tipW).toBeLessThan(rootW);
    }
    expect(result.clampedPointCount).toBeGreaterThan(0);
  });

  it("rejects non-finite or negative strandCount and invalid collider dimensions", () => {
    expect(() =>
      generateParametricHairStrands({ region: "bangs", strandCount: -3 }),
    ).toThrow(RangeError);
    expect(() =>
      generateParametricHairStrands({ region: "bangs", strandCount: Number.NaN }),
    ).toThrow(RangeError);
    expect(() =>
      generateParametricHairStrands({
        region: "bangs",
        strandCount: 5,
        headCollider: { center: [0, 1.5, 0], radiusMeters: 0, clearanceMeters: 0.01 },
      }),
    ).toThrow(RangeError);

    const zero = generateParametricHairStrands({ region: "ahoge", strandCount: 0 });
    expect(zero.emittedStrandCount).toBe(0);
    expect(zero.totalTriangles).toBe(0);
  });

  it("interpolates anatomical proportion blend-tree monotonically from 5.5 to 8.5 heads with positive segments", () => {
    const ratios = [5.5, 6.2, 7.0, 7.8, 8.5];
    const specs = ratios.map((headToBodyRatio) =>
      resolveAnatomicalProportionBlendTree({ headToBodyRatio }),
    );

    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i]!;
      expect(spec.invariantsValid).toBe(true);
      expect(spec.neckLengthMeters).toBeGreaterThan(0);
      expect(spec.torsoLengthMeters).toBeGreaterThan(0);
      expect(spec.thighLengthMeters).toBeGreaterThan(0);
      expect(spec.shinLengthMeters).toBeGreaterThan(0);
      expect(spec.upperArmLengthMeters).toBeGreaterThan(0);
      expect(spec.shoulderWidthMeters).toBeGreaterThan(spec.waistWidthMeters);
      expect(Math.abs(spec.verticalChainSumMeters - spec.totalHeightMeters)).toBeLessThan(1e-3);
      if (i > 0) {
        expect(spec.totalHeightMeters).toBeGreaterThan(specs[i - 1]!.totalHeightMeters);
        expect(spec.thighLengthMeters).toBeGreaterThan(specs[i - 1]!.thighLengthMeters);
      }
    }

    // Clamps out-of-range ratios safely and rejects NaN
    expect(resolveAnatomicalProportionBlendTree({ headToBodyRatio: 2.0 }).headToBodyRatio).toBe(5.5);
    expect(resolveAnatomicalProportionBlendTree({ headToBodyRatio: 14.0 }).headToBodyRatio).toBe(8.5);
    expect(() =>
      resolveAnatomicalProportionBlendTree({ headToBodyRatio: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);
  });
});
