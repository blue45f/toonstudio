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
  type StudioDynamicBrushDab,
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
  bridgeStudioDynamicDabVariationToDryMediaV1,
  createStudioDryMediaMutableDabScratch,
  resolveStudioDynamicBrushMaterialIdentity,
  streamStudioDryMediaVariationDabsV1,
} from "./studio-dry-media-dynamic-bridge";
import { materializeStudioBrushPackDynamics } from "./studio-brush-pack-runtime";
import {
  decodeStudioBrushTipAlphaMapBase64,
  encodeStudioBrushTipAlphaMapBase64,
  studioBrushTipUsesSolidEllipse,
} from "./studio-brush-tip-stamp";
import {
  linearToSrgbByteExact,
  mixPigmentsKubelkaMunkCompositePixelInto,
  mixPigmentsKubelkaMunkFastBatch,
} from "./baked-tile-cache/real-media-tip-atlas";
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

  it("streams dry-media anisotropic lane dabs bit-for-bit identically to materialized bridge arrays", () => {
    const baseDabs: StudioDynamicBrushDab[] = [];
    for (let i = 0; i < 18; i += 1) {
      baseDabs.push({
        index: i,
        progress: i / 17,
        sourceX: i * 5.25,
        sourceY: Math.sin(i * 0.4) * 14,
        x: i * 5.25,
        y: Math.sin(i * 0.4) * 14,
        size: 14 + (i % 5),
        opacity: 0.85,
        flow: 0.62,
        spacing: 2.1,
        scatter: 0,
        angle: (i * 19) % 360,
        roundness: 0.72,
      });
    }
    const scratch = createStudioDryMediaMutableDabScratch();
    for (const brushId of ["crayon", "chalk", "charcoal", "pastel", "oil-pastel"] as const) {
      const identity = resolveStudioDynamicBrushMaterialIdentity(brushId, brushId);
      expect(identity).not.toBeNull();
      const materialized = bridgeStudioDynamicDabVariationToDryMediaV1({
        materialIdentity: identity!,
        seed: 0x51c7_2026,
        variation: baseDabs,
      });
      expect(materialized.ok).toBe(true);
      if (!materialized.ok) continue;
      const expectedDabs = Array.isArray(materialized.variation)
        ? materialized.variation
        : (materialized.variation as { readonly segments: readonly (readonly StudioDynamicBrushDab[])[] }).segments.flat();

      const streamed: StudioDynamicBrushDab[] = [];
      const streamRes = streamStudioDryMediaVariationDabsV1(identity!, 0x51c7_2026, baseDabs, scratch, (dab) => {
        streamed.push({ ...dab });
        return "ok";
      });
      expect(streamRes).toEqual({ ok: true, stop: "ok" });
      expect(streamed).toEqual(expectedDabs);
    }
  });

  it("preserves table-driven Base64 tip codec parity and detached pack-dynamics template isolation", () => {
    const raw = new Uint8Array(4096);
    for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 73 + 19) & 0xff;
    const encoded = encodeStudioBrushTipAlphaMapBase64(raw);
    const wrapped = `  ${encoded.slice(0, 120)}\n\t${encoded.slice(120)}  `;
    expect(decodeStudioBrushTipAlphaMapBase64(encoded)).toEqual(raw);
    expect(decodeStudioBrushTipAlphaMapBase64(wrapped)).toEqual(raw);
    expect(decodeStudioBrushTipAlphaMapBase64("not-valid-base64$$$")).toBeNull();
    expect(studioBrushTipUsesSolidEllipse({ shape: "hard", softness: 0, alphaMapBase64: encoded, alphaMapSize: 64 })).toBe(false);
    expect(studioBrushTipUsesSolidEllipse({ shape: "round", softness: 0, alphaMapBase64: null, alphaMapSize: 128 })).toBe(true);

    const first = materializeStudioBrushPackDynamics("pixel-square");
    const second = materializeStudioBrushPackDynamics("pixel-square");
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second!.tip).not.toBe(first!.tip);
    first!.width.base = 999;
    first!.tip.softness = 0.99;
    const third = materializeStudioBrushPackDynamics("pixel-square");
    expect(third!.width.base).toBe(second!.width.base);
    expect(third!.tip.softness).toBe(second!.tip.softness);
  });

  it("guarantees 0-ULP linearToSrgbByteExact parity and bit-identical single-pass KM pixel composite", () => {
    const refLinearToSrgbByte = (u: number): number => {
      if (Number.isNaN(u)) return NaN;
      const c = u <= 0 ? 0 : u >= 1 ? 1 : u;
      const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
      const v = s * 255;
      return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
    };
    expect(Number.isNaN(linearToSrgbByteExact(Number.NaN))).toBe(true);
    expect(linearToSrgbByteExact(-0.5)).toBe(0);
    expect(linearToSrgbByteExact(0)).toBe(0);
    expect(linearToSrgbByteExact(1)).toBe(255);
    expect(linearToSrgbByteExact(1.5)).toBe(255);

    for (let i = 0; i <= 65536; i += 1) {
      const u = i / 65536;
      expect(linearToSrgbByteExact(u)).toBe(refLinearToSrgbByte(u));
    }
    // Check exact IEEE-754 ±8 ULP neighborhoods around all 255 byte transition regions
    const dv = new DataView(new ArrayBuffer(8));
    for (let b = 1; b < 256; b += 1) {
      const approxS = (b - 0.5) / 255;
      const approxU = approxS <= 0.04045 ? approxS / 12.92 : Math.pow((approxS + 0.055) / 1.055, 2.4);
      dv.setFloat64(0, Math.max(0, Math.min(1, approxU)), false);
      const centerH = dv.getUint32(0, false);
      const centerL = dv.getUint32(4, false);
      for (let delta = -8; delta <= 8; delta += 1) {
        let nextH = centerH;
        let nextL = centerL + delta;
        if (nextL < 0) { nextH -= 1; nextL += 0x1_0000_0000; }
        else if (nextL > 0xffffffff) { nextH += 1; nextL -= 0x1_0000_0000; }
        if (nextH < 0) continue;
        dv.setUint32(0, nextH >>> 0, false);
        dv.setUint32(4, nextL >>> 0, false);
        const candidate = dv.getFloat64(0, false);
        if (candidate >= 0 && candidate <= 1) {
          expect(linearToSrgbByteExact(candidate)).toBe(refLinearToSrgbByte(candidate));
        }
      }
    }

    const dstSingle = new Uint8ClampedArray([218, 174, 52, 180]);
    const dstBatch = new Uint8ClampedArray(dstSingle);
    const sr = 34, sg = 92, sb = 214, sa = 0.62, da = 180 / 255;
    const outA = sa + da * (1 - sa), wet = 0.85;
    mixPigmentsKubelkaMunkCompositePixelInto(dstSingle, 0, sr, sg, sb, sa, da, outA, wet);

    const in7 = Float64Array.of(dstBatch[0]!, dstBatch[1]!, dstBatch[2]!, sr, sg, sb, sa / outA);
    const out3 = new Float64Array(3);
    mixPigmentsKubelkaMunkFastBatch(in7, out3);
    const invOutA = 1 / outA, wDst = da * (1 - sa);
    const pdR = (sr * sa + dstBatch[0]! * wDst) * invOutA;
    const pdG = (sg * sa + dstBatch[1]! * wDst) * invOutA;
    const pdB = (sb * sa + dstBatch[2]! * wDst) * invOutA;
    dstBatch[0] = Math.round(pdR + (out3[0]! - pdR) * wet);
    dstBatch[1] = Math.round(pdG + (out3[1]! - pdG) * wet);
    dstBatch[2] = Math.round(pdB + (out3[2]! - pdB) * wet);
    dstBatch[3] = Math.round(outA * 255);
    expect(Array.from(dstSingle)).toEqual(Array.from(dstBatch));
  });
});
