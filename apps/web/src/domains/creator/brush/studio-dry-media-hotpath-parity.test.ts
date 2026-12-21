/**
 * Bit-exactness, LRU boundary, and zero-drift parity tests for dry-media, causal dynamics,
 * and paper contact-tooth hot-path accelerators.
 */

import { describe, expect, it } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  resolveStudioBrushDynamicsForCausalSampleInto,
  resolveStudioBrushDynamicsForNormalizedSettings,
  studioBrushDynamicsSettingsForBrushId,
  type MutableStudioBrushDynamicsRecipe,
} from "./studio-brush-dynamics";
import {
  STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1,
  resolveStudioDryMediaAnisotropicBridgeGeometryIntoV1,
  resolveStudioDryMediaAnisotropicDabResponseV1,
} from "./studio-dry-media-anisotropic-grain";
import {
  STUDIO_DRY_MEDIA_CORE_IDS,
  resetStudioDryMediaKernelTipCacheForTests,
  resolveStudioDryMediaKernelTipAlphaMap,
  studioDryMediaKernelStrokeToothMultiplier,
  studioDryMediaKernelStrokeToothMultiplierAt,
  studioDryMediaKernelTipCacheSizeForTests,
} from "./studio-dry-media-kernel-tip";
import {
  acquireStudioPaperGranulationTile,
  createStudioPaperContactToothDabKernel,
  prepareStudioPaperContactToothDabKernel,
  resolveStudioPaperContactToothAlphaMultiplierAt,
  sampleStudioPaperContactToothDabKernelAt,
} from "./studio-paper-granulation-runtime";
import { STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V2 } from "./studio-paper-substrate-model";
import { composeStudioPaperTipAlphaMap } from "./studio-paper-tip-composition";

import type { StudioPaperMediumV1 } from "./studio-paper-media-profile";

describe("dry-media, dynamics, and paper contact-tooth hot-path parity", () => {
  it("matches resolveStudioDryMediaAnisotropicDabResponseV1 bit-for-bit across all presets and edge tangents", () => {
    const scratch = {
      majorAxisScale: 0,
      roundness: 0,
      angleRadians: 0,
      longitudinalOffsetRatio: 0,
      lateralOffsetRatio: 0,
      coverageScale: 0,
    };
    const angles = [-Math.PI, -1.234567, -0, 0, 0.4321, Math.PI / 2, Math.PI];
    for (const presetId of ["crayon", "charcoal", "chalk", "pastel"] as const) {
      const preset = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[presetId];
      for (const tangentRadians of angles) {
        const baseMixed = Math.atan2(Math.sin(tangentRadians), Math.cos(tangentRadians));
        for (let stationIndex = 0; stationIndex < 35; stationIndex += 1) {
          const reference = resolveStudioDryMediaAnisotropicDabResponseV1({
            presetId,
            seed: 0x51c7_0066,
            stationIndex,
            pressure: 0.5,
            tangentRadians,
            tiltX: 0,
            tiltY: 0,
            twist: 0,
          });
          expect(reference).not.toBeNull();
          resolveStudioDryMediaAnisotropicBridgeGeometryIntoV1(
            preset,
            0x51c7_0066,
            stationIndex,
            baseMixed,
            scratch,
          );
          expect(Object.is(scratch.majorAxisScale, reference!.majorAxisScale)).toBe(true);
          expect(Object.is(scratch.roundness, reference!.roundness)).toBe(true);
          expect(Object.is(scratch.angleRadians, reference!.angleRadians)).toBe(true);
          expect(Object.is(scratch.longitudinalOffsetRatio, reference!.longitudinalOffsetRatio)).toBe(true);
          expect(Object.is(scratch.lateralOffsetRatio, reference!.lateralOffsetRatio)).toBe(true);
          expect(Object.is(scratch.coverageScale, reference!.coverageScale)).toBe(true);
        }
      }
    }
  });

  it("matches resolveStudioPaperContactToothAlphaMultiplierAt bit-for-bit across all 4 interaction modes", () => {
    const tile = acquireStudioPaperGranulationTile(
      { kind: "cold-press", seed: 41 },
      { granulation: 0.82, staining: 0.14, scale: 1.5 },
      STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V2,
    );
    expect(tile).not.toBeNull();
    const kernel = createStudioPaperContactToothDabKernel();
    const media: readonly StudioPaperMediumV1[] = [
      "crayon",
      "pastel",
      "watercolor",
      "oil",
      "marker",
    ];
    for (const medium of media) {
      for (const pressure of [0, 0.18, 0.53, 0.91, 1]) {
        const ready = prepareStudioPaperContactToothDabKernel(
          tile,
          1.5,
          medium,
          pressure,
          kernel,
        );
        expect(ready).toBe(true);
        for (let step = -19; step <= 19; step += 1) {
          const x = step * 13.375 - 40.25;
          const y = step * -9.625 + 112.5;
          const fast = sampleStudioPaperContactToothDabKernelAt(kernel, x, y);
          const reference = resolveStudioPaperContactToothAlphaMultiplierAt(
            tile,
            x,
            y,
            1.5,
            medium,
            pressure,
          );
          expect(Object.is(fast, reference)).toBe(true);
        }
      }
    }

    const tipSettings = studioBrushDynamicsSettingsForBrushId("crayon")!.tip;
    const tipMap = resolveStudioDryMediaKernelTipAlphaMap("crayon", tipSettings, 7, 0.64, 0.22);
    const composed = composeStudioPaperTipAlphaMap({
      tip: tipMap,
      tile: tile!,
      scale: 1.5,
      centerX: 128.4,
      centerY: -64.2,
      radiusX: 18.5,
      radiusY: 4.8,
      angleRadians: 0.61,
      medium: "crayon",
      pressure: 0.64,
      gainFloor: 0.35,
    });
    expect(composed).not.toBeNull();
    expect(composed!.alphas.length).toBe(tipMap.size * tipMap.size);
  });

  it("enforces exact 128-slot LRU eviction and MRU promotion in the integer-slot kernel tip cache", () => {
    resetStudioDryMediaKernelTipCacheForTests();
    expect(studioDryMediaKernelTipCacheSizeForTests()).toBe(0);

    // Promote crayon variant 0 at softness 0.5 so we can test MRU retention across > 128 distinct bakes
    const promotedTip = resolveStudioDryMediaKernelTipAlphaMap(
      "crayon",
      { shape: "hard", softness: 0.5, alphaMapBase64: null, alphaMapSize: 64 },
      0,
      0.25,
    );
    expect(studioDryMediaKernelTipCacheSizeForTests()).toBe(1);

    let generated = 1;
    for (const materialId of STUDIO_DRY_MEDIA_CORE_IDS) {
      for (let h = 0; h <= 8; h += 1) {
        for (let dabIdx = 0; dabIdx < 4; dabIdx += 1) {
          // Re-touch promotedTip midway so true LRU keeps it alive past 128 insertions
          if (generated === 90) {
            const hit = resolveStudioDryMediaKernelTipAlphaMap(
              "crayon",
              { shape: "hard", softness: 0.5, alphaMapBase64: null, alphaMapSize: 64 },
              0,
              0.25,
            );
            expect(hit).toBe(promotedTip);
          }
          resolveStudioDryMediaKernelTipAlphaMap(
            materialId,
            { shape: "hard", softness: h / 20, alphaMapBase64: null, alphaMapSize: 64 },
            dabIdx,
            (dabIdx + 1) / 5,
            0.18 + dabIdx * 0.12,
          );
          generated += 1;
        }
      }
    }
    expect(generated).toBeGreaterThan(140);
    expect(studioDryMediaKernelTipCacheSizeForTests()).toBe(128);

    // Promoted tip was touched at #90 (fewer than 128 new insertions ago), so it must still hit by reference!
    const retained = resolveStudioDryMediaKernelTipAlphaMap(
      "crayon",
      { shape: "hard", softness: 0.5, alphaMapBase64: null, alphaMapSize: 64 },
      0,
      0.25,
    );
    expect(retained).toBe(promotedTip);

    resetStudioDryMediaKernelTipCacheForTests();
    expect(studioDryMediaKernelTipCacheSizeForTests()).toBe(0);
  });

  it("matches scalar stroke-tooth and zero-alloc causal dynamics evaluation bit-for-bit", () => {
    for (const materialId of STUDIO_DRY_MEDIA_CORE_IDS) {
      for (let idx = 0; idx < 25; idx += 1) {
        const x = 24 + idx * 3.7;
        const y = -18 + Math.sin(idx) * 11;
        const dist = idx * 2.9;
        const scalar = studioDryMediaKernelStrokeToothMultiplierAt(
          materialId,
          idx,
          x,
          y,
          dist,
          24,
          -18,
          0x1234_5678,
          41,
          0.62,
        );
        const boxed = studioDryMediaKernelStrokeToothMultiplier(
          materialId,
          { index: idx, x, y, distanceFromStrokeStart: dist },
          24,
          -18,
          0x1234_5678,
          41,
          0.62,
        );
        expect(Object.is(scalar, boxed)).toBe(true);
      }
    }

    const settings = normalizeStudioBrushDynamicsSettings({
      ...studioBrushDynamicsSettingsForBrushId("charcoal"),
      seed: 0x99aa_bbcc,
      scatterRatio: 0.18,
    });
    const scratch: MutableStudioBrushDynamicsRecipe = {
      size: 0,
      width: 0,
      opacity: 0,
      flow: 0,
      spacing: 0,
      scatter: 0,
      scatterOffsetX: 0,
      scatterOffsetY: 0,
      scatterAngle: 0,
      angle: 0,
      roundness: 0,
    };
    for (const [idx, tiltX, tiltY] of [
      [0, 0, 0],
      [1, 14, -22],
      [17, -45, 30],
    ] as const) {
      const fast = resolveStudioBrushDynamicsForCausalSampleInto(
        0.67,
        -0.2,
        0.95,
        tiltX,
        tiltY,
        125,
        -37.5,
        idx,
        settings,
        scratch,
      );
      const reference = resolveStudioBrushDynamicsForNormalizedSettings(
        {
          pressure: 0.67,
          tangentialPressure: -0.2,
          speed: 0.95,
          tiltX,
          tiltY,
          twist: 125,
          direction: -37.5,
          stampIndex: idx,
        },
        settings,
      );
      expect(fast).toEqual(reference);
    }
  });
});
