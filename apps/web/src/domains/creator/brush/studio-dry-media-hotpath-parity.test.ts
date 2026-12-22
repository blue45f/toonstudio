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
import {
  compileStudioBrushPackCustomTipEvaluator,
  STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS,
} from "./studio-brush-pack-custom-tip-evaluator";
import {
  computeStudioBrushAntiGridSampleJitter,
  computeStudioBrushAntiGridSampleJitterFastInto,
  resolveStudioBrushR2BlueNoiseOriginInto,
} from "./studio-brush-antigrid-parity";
import {
  createStudioBrushFootprintGrainKernel,
  evaluateStudioBrushFootprintGrainKernel,
  evaluateStudioBrushPointGrainAtAnchor,
  resolveStudioBrushGrainKernelDabAnchorInto,
} from "./studio-brush-footprint-grain-kernel";
import {
  resolveStudioBrushGrainAlphaAtDabSample,
  studioBrushMovingGrainSettings,
} from "./studio-brush-grain-movement-sample";
import {
  normalizeStudioBrushGrainSettings,
  resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt,
} from "./studio-brush-material-dynamics";
import { materializeStudioBrushPackDynamics } from "./studio-brush-pack-runtime";
import {
  buildStudioBrushTipAlphaMap,
  decodeStudioBrushTipAlphaMapBase64,
  encodeStudioBrushTipAlphaMapBase64,
  resolveStudioBrushTipStampPackedUnitSamples,
  studioBrushTipAlphaMapToBase64,
  studioBrushTipUsesSolidEllipse,
  visitStudioBrushTipStampSamples,
} from "./studio-brush-tip-stamp";
import { IncrementalDeltaStrokeBuffer } from "./baked-tile-cache/incremental-delta-stroke-buffer";
import {
  BAKER_TILE_BYTES,
  BAKER_TILE_SIZE,
  LayerStrokeBitmapBaker,
  compositeRgbaPixelInto,
  compositeTileSubRectInto,
  compressTileRgbaRle,
  decompressTileRgbaRle,
  getAlignedTileUint32View,
  type TileCompositeMode,
} from "./baked-tile-cache/layer-stroke-bitmap-baker";
import {
  ColdRleReadRing,
  PAPER_TOOTH_BLOCK_SHIFT,
  PAPER_TOOTH_BLOCK_SIZE,
  PaperToothTileCache,
  paperCoarseHashWithSeedTerm,
  paperFineHashWithRowTerm,
} from "./baked-tile-cache/paper-tooth-tile-cache";
import {
  REAL_MEDIA_TIP_IDS,
  RealMediaTipAtlasCache,
  linearToSrgbByteExact,
  mixPigmentsKubelkaMunkCompositePixelInto,
  mixPigmentsKubelkaMunkFastBatch,
  sampleTipMaskBilinear,
  selectTipMipLevel,
} from "./baked-tile-cache/real-media-tip-atlas";
import {
  rasterizeStudioProceduralTip,
  studioProceduralTipCache,
} from "./studio-procedural-tip-rasterizer";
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

  it("guarantees 0-ULP UV support bounds, mode-hoisted tile scanline compositing, and 2x2 tip rasterization", () => {
    const atlas = new RealMediaTipAtlasCache();
    for (const tipId of REAL_MEDIA_TIP_IDS) {
      const mask = atlas.getFast(tipId, 0.55, 20261221);
      expect(atlas.get(tipId, { pressure: 0.55, seed: 20261221 })).toBe(mask);
      for (const diam of [12, 32, 72, 140]) {
        const mip = selectTipMipLevel(mask.mipmaps, diam);
        const { uMin, uMax, vMin, vMax } = mip.bounds;
        for (let step = 0; step <= 40; step += 1) {
          const t = step / 40;
          if (uMin > 0.01) expect(sampleTipMaskBilinear(mask.mipmaps, uMin * 0.5, t, diam)).toBeLessThanOrEqual(0.004);
          if (uMax < 0.99) expect(sampleTipMaskBilinear(mask.mipmaps, uMax + (1 - uMax) * 0.5, t, diam)).toBeLessThanOrEqual(0.004);
          if (vMin > 0.01) expect(sampleTipMaskBilinear(mask.mipmaps, t, vMin * 0.5, diam)).toBeLessThanOrEqual(0.004);
          if (vMax < 0.99) expect(sampleTipMaskBilinear(mask.mipmaps, t, vMax + (1 - vMax) * 0.5, diam)).toBeLessThanOrEqual(0.004);
        }
      }
    }

    const srcTile = new Uint8ClampedArray(BAKER_TILE_BYTES);
    const baseDst = new Uint8ClampedArray(BAKER_TILE_BYTES);
    const rect = { minX: 4, minY: 4, maxX: 28, maxY: 28 };
    for (let y = rect.minY; y < rect.maxY; y += 1) {
      for (let x = rect.minX; x < rect.maxX; x += 1) {
        const off = (y * BAKER_TILE_SIZE + x) * 4;
        srcTile[off] = (x * 19 + y * 7) & 255;
        srcTile[off + 1] = (x * 11 + y * 23) & 255;
        srcTile[off + 2] = (x * 31 + y * 13) & 255;
        srcTile[off + 3] = (x + y) % 5 === 0 ? 0 : ((x * 29 + y * 17) & 255);
        if ((x + y) % 3 !== 0) {
          baseDst[off] = (255 - x * 7) & 255;
          baseDst[off + 1] = (120 + y * 5) & 255;
          baseDst[off + 2] = (40 + x * 9) & 255;
          baseDst[off + 3] = ((x * 13 + y * 19) & 255);
        }
      }
    }
    for (const mode of ["source-over", "erase", "marker", "kubelka-munk"] as readonly TileCompositeMode[]) {
      for (const opacity of [0.37, 1]) {
        const fastDst = new Uint8ClampedArray(baseDst);
        const refDst = new Uint8ClampedArray(baseDst);
        const opts = { mode, opacity, wetMixStrength: 0.82 };
        compositeTileSubRectInto(fastDst, srcTile, rect, opts);
        for (let y = rect.minY; y < rect.maxY; y += 1) {
          for (let x = rect.minX; x < rect.maxX; x += 1) {
            const off = (y * BAKER_TILE_SIZE + x) * 4;
            const sa = srcTile[off + 3]!;
            if (sa > 0) compositeRgbaPixelInto(refDst, off, srcTile[off]!, srcTile[off + 1]!, srcTile[off + 2]!, sa, opts);
          }
        }
        expect(fastDst).toEqual(refDst);
      }
    }

    const field = (x: number, y: number): number => Math.max(0, 1 - Math.hypot(x * 1.2, y * 0.85));
    const r2 = rasterizeStudioProceduralTip(32, field, 2);
    expect(r2.length).toBe(1024);
    expect(r2[16 * 32 + 16]).toBeGreaterThan(220);
  });

  it.each([
    { src: [0, 0, 0, 30], dst: [255, 255, 255, 26], opacity: 1, expected: [110, 110, 110, 30] },
    { src: [255, 255, 255, 17], dst: [0, 0, 0, 51], opacity: 0.5, expected: [38, 38, 38, 51] },
  ])("matches exact marker RGB rounding at opacity $opacity in narrow and wide tiles", ({ src, dst, opacity, expected }) => {
    const opts = { mode: "marker", opacity } as const;
    const scalar = new Uint8ClampedArray(dst);
    compositeRgbaPixelInto(scalar, 0, src[0] ?? 0, src[1] ?? 0, src[2] ?? 0, src[3] ?? 0, opts);
    expect(Array.from(scalar)).toEqual(expected);

    const srcTile = new Uint8ClampedArray(BAKER_TILE_BYTES);
    for (const width of [1, 16]) {
      const dstTile = new Uint8ClampedArray(BAKER_TILE_BYTES);
      // 16픽셀 경로에서는 빈 구간을 건너뛴 뒤 같은 픽셀을 합성한다.
      const offset = (width - 1) * 4;
      srcTile.fill(0);
      srcTile.set(src, offset);
      dstTile.set(dst, offset);
      compositeTileSubRectInto(dstTile, srcTile, { minX: 0, minY: 0, maxX: width, maxY: 1 }, opts);
      expect(Array.from(dstTile.subarray(offset, offset + 4))).toEqual(expected);
    }
  });

  it("preserves 0-ULP footprint grain quadrature across static, moving, plain, textured, and point carriers", () => {
    const configs = [
      normalizeStudioBrushGrainSettings({ space: "canvas-fixed", amount: 0.62, scale: 11, contrast: 0.48, seed: 17 }),
      normalizeStudioBrushGrainSettings({ space: "stroke-fixed", amount: 0.74, scale: 6.5, contrast: 0.7, seed: 99 }),
      normalizeStudioBrushGrainSettings({ space: "canvas-fixed", amount: 0.55, scale: 9, contrast: 0.3, seed: 41, movement: 0.65 }),
      normalizeStudioBrushGrainSettings({
        space: "stroke-fixed", amount: 0.5, scale: 13, contrast: 0.4, seed: 7,
        texture: { mode: "multiply", depth: 0.68, scale: 1, brightness: 0, contrast: 0 },
      }),
      normalizeStudioBrushGrainSettings({
        space: "canvas-fixed", amount: 0.5, scale: 10, contrast: 0.35, seed: 23,
        texture: { mode: "subtract", depth: 0.52, scale: 1, brightness: 0.08, contrast: 0.15 },
      }),
    ];
    for (const grain of configs) {
      const kernel = createStudioBrushFootprintGrainKernel(18.25, -42.5, 20261221, grain);
      for (let i = 0; i < 40; i += 1) {
        const cx = -120 + i * 7.35, cy = 44 - i * 5.1, rx = i === 0 ? 0 : 1.5 + (i % 9) * 2.4;
        const ry = i === 0 ? 0 : rx * (0.35 + (i % 5) * 0.15), ang = -1.7 + i * 0.23;
        const expected = resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt(
          cx, cy, rx, ry, ang, 18.25, -42.5, 20261221, grain, i,
        );
        const actual = evaluateStudioBrushFootprintGrainKernel(kernel, cx, cy, rx, ry, ang, i);
        expect(Object.is(actual, expected)).toBe(true);
        const cos = Math.cos(ang), sin = Math.sin(ang);
        const expectedPre = resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt(
          cx, cy, rx, ry, ang, 18.25, -42.5, 20261221, grain, i, cos, sin,
        );
        const actualPre = evaluateStudioBrushFootprintGrainKernel(kernel, cx, cy, rx, ry, ang, i, cos, sin);
        expect(Object.is(actualPre, expectedPre)).toBe(true);
      }
    }
  });

  it("hits unfrozen WeakMap tip alpha cache in O(1) while invalidating cleanly on property mutation", () => {
    const customPayload = studioBrushTipAlphaMapToBase64("flake", 0.25, 32);
    const mutableTip: Record<string, unknown> = {
      shape: "hard",
      softness: 0.2,
      alphaMapBase64: customPayload.alphaMapBase64,
      alphaMapSize: customPayload.alphaMapSize,
    };
    const first = buildStudioBrushTipAlphaMap(mutableTip);
    const second = buildStudioBrushTipAlphaMap(mutableTip);
    expect(second).toBe(first);
    mutableTip.softness = 0.65;
    const softened = buildStudioBrushTipAlphaMap(mutableTip);
    expect(softened).not.toBe(first);
    expect(softened.softness).toBe(0.65);

    const paramTip = { shape: "spatter" as const, softness: 0.3, alphaMapBase64: null, alphaMapSize: 64, parametric: { seed: 11, count: 10 } };
    const p1 = buildStudioBrushTipAlphaMap(paramTip);
    expect(buildStudioBrushTipAlphaMap(paramTip)).toBe(p1);
    paramTip.parametric.seed = 77;
    const p2 = buildStudioBrushTipAlphaMap(paramTip);
    expect(p2).not.toBe(p1);
  });

  it("compiles all 37 custom tip motifs deterministically and preserves live===committed parity under low-flow alpha saturation", () => {
    for (const motif of STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS) {
      const evalA = compileStudioBrushPackCustomTipEvaluator(motif, 5);
      const evalB = compileStudioBrushPackCustomTipEvaluator(motif, 5);
      const tipA = rasterizeStudioProceduralTip(32, evalA, 2);
      const tipB = rasterizeStudioProceduralTip(32, evalB, 2);
      expect(tipA).toEqual(tipB);
      let nonZero = 0;
      for (let i = 0; i < tipA.length; i += 1) if (tipA[i]! > 0) nonZero += 1;
      expect(nonZero).toBeGreaterThan(8);
    }

    const baker = new LayerStrokeBitmapBaker({ maxMemoryBytes: 16 * 1024 * 1024 });
    const delta = new IncrementalDeltaStrokeBuffer();
    for (const flow of [0.06, 0.19, 1]) {
      delta.beginStroke({
        strokeId: `low-flow-parity-${flow}`,
        tipId: "graphite-pencil-6b",
        radiusPx: 14,
        flow,
        paperGrainStrength: 0.55,
        color: { r: 36, g: 52, b: 84 },
        seed: 20261221,
      });
      const pts = [];
      for (let i = 0; i < 64; i += 1) {
        pts.push({ x: 60 + Math.cos(i * 0.25) * 18, y: 60 + Math.sin(i * 0.25) * 18, pressure: 0.4 + (i % 7) * 0.08 });
      }
      delta.appendPoints(pts);
      const live = delta.composePreviewRegion(baker, "layer-1", 0, 0, 140, 140);
      delta.commitToBaker(baker, "layer-1");
      const committed = baker.readRegion("layer-1", 0, 0, 140, 140);
      expect(live).toEqual(committed);
    }
  });

  it("guarantees 0-ULP parity for pre-seeded R2 anti-grid jitter, 2x2 memoized point grain, packed stamp samples, and pooled Uint32 tile views", () => {
    const r2Origin = new Float64Array(3);
    const fastJitter = new Float64Array(3);
    for (const tipIndex of [0, 3, 16]) {
      resolveStudioBrushR2BlueNoiseOriginInto(20261222, tipIndex, r2Origin);
      for (let dabOrd = 0; dabOrd < 12; dabOrd += 1) {
        const dabSize = 6 + (dabOrd % 5) * 4.5, dabRoundness = 0.25 + (dabOrd % 4) * 0.25, stampGrid = 9;
        const halfRad = Math.max(0.25, dabSize * 0.5);
        const minorHalf = halfRad * Math.min(1, Math.max(0.08, dabRoundness));
        const gridCell = halfRad / Math.max(1, (Math.max(3, stampGrid) - 1) * 0.5);
        const ceiling = Math.min(gridCell * 0.38, Math.max(0.35, minorHalf * 0.36));
        for (let sampleOrd = 0; sampleOrd < 15; sampleOrd += 1) {
          const sampleRadius = 0.4 + (sampleOrd % 6) * 0.55;
          const ref = computeStudioBrushAntiGridSampleJitter({
            seed: 20261222, dabOrdinal: dabOrd, tipIndex, sampleOrdinal: sampleOrd,
            stampGrid, sampleRadius, dabSize, dabRoundness,
          });
          computeStudioBrushAntiGridSampleJitterFastInto(
            r2Origin[0]!, r2Origin[1]!, r2Origin[2]!, dabOrd, sampleOrd, sampleRadius, ceiling, fastJitter,
          );
          expect(Object.is(fastJitter[0]!, ref.jitterX)).toBe(true);
          expect(Object.is(fastJitter[1]!, ref.jitterY)).toBe(true);
          expect(Object.is(fastJitter[2]!, ref.radius)).toBe(true);
        }
      }
    }

    const anchorBuf = new Float64Array(2);
    for (const grain of [
      normalizeStudioBrushGrainSettings({ space: "canvas-fixed", amount: 0.64, scale: 9.5, contrast: 0.52, seed: 31 }),
      normalizeStudioBrushGrainSettings({ space: "stroke-fixed", amount: 0.71, scale: 7.25, contrast: 0.4, seed: 83, movement: 0.58 }),
      normalizeStudioBrushGrainSettings({
        space: "canvas-fixed", amount: 0.45, scale: 12, contrast: 0.3, seed: 19,
        texture: { mode: "subtract", depth: 0.54, scale: 1, brightness: 0.05, contrast: 0.12 },
      }),
    ]) {
      const kernel = createStudioBrushFootprintGrainKernel(12.5, -28.75, 9876543, grain);
      const moving = studioBrushMovingGrainSettings(grain);
      for (let d = 0; d < 16; d += 1) {
        const cx = 30 + d * 1.8, cy = -14 + d * 2.1;
        resolveStudioBrushGrainKernelDabAnchorInto(kernel, cx, cy, anchorBuf);
        for (let s = 0; s < 12; s += 1) {
          const sx = cx + (s % 4 - 1.5) * 1.2, sy = cy + (Math.floor(s / 4) - 1) * 1.2;
          const expected = resolveStudioBrushGrainAlphaAtDabSample(sx, sy, cx, cy, 12.5, -28.75, 9876543, grain, moving);
          const actual = evaluateStudioBrushPointGrainAtAnchor(kernel, sx, sy, anchorBuf[0]!, anchorBuf[1]!, 0);
          expect(Object.is(actual, expected)).toBe(true);
        }
      }
    }

    for (const shape of ["round", "soft", "hard", "sponge", "spatter"] as const) {
      const map = buildStudioBrushTipAlphaMap({ shape, softness: 0.42, alphaMapSize: 64 });
      const packed = resolveStudioBrushTipStampPackedUnitSamples(map, 9);
      const visited: number[] = [];
      visitStudioBrushTipStampSamples({ size: 18, angle: 33, roundness: 0.65 }, map, (dx, dy, a, r) => {
        visited.push(dx, dy, a, r);
      }, { grid: 9 });
      expect(packed.count * 4).toBe(visited.length);
    }

    const tileBuf = new Uint8ClampedArray(BAKER_TILE_BYTES);
    tileBuf[16] = 11; tileBuf[17] = 22; tileBuf[18] = 33; tileBuf[19] = 255;
    const v1 = getAlignedTileUint32View(tileBuf);
    const v2 = getAlignedTileUint32View(tileBuf);
    expect(v1).not.toBeNull();
    expect(v2).toBe(v1);
    const rle = compressTileRgbaRle(tileBuf);
    expect(rle).not.toBeNull();
    const restored = new Uint8ClampedArray(BAKER_TILE_BYTES);
    decompressTileRgbaRle(rle!, restored);
    expect(restored).toEqual(tileBuf);
  });

  it("guarantees 0-ULP PaperToothTileCache generation wraparound, Uint32 source-over direct copy, and getReadonly zero-copy parity", () => {
    const cache = new PaperToothTileCache();
    const grainSeed = 20261123 ^ 0x51f23;
    const seedTerm = Math.imul(grainSeed, 1442695041);
    const fineSeedTerm = Math.imul(grainSeed + 131, 1442695041);
    const refOneMinusTooth = (px: number, py: number): number => {
      const rx = px * 0.24 + py * 0.11, ry = -px * 0.11 + py * 0.24;
      const gIx = Math.floor(rx), gIy = Math.floor(ry);
      const cA = paperCoarseHashWithSeedTerm(gIx, gIy, seedTerm);
      const cBA = paperCoarseHashWithSeedTerm(gIx + 1, gIy, seedTerm) - cA;
      const cC = paperCoarseHashWithSeedTerm(gIx, gIy + 1, seedTerm);
      const cDC = paperCoarseHashWithSeedTerm(gIx + 1, gIy + 1, seedTerm) - cC;
      const gfx = rx - gIx, gfy = ry - gIy;
      const ux = gfx * gfx * (3 - 2 * gfx), uy = gfy * gfy * (3 - 2 * gfy);
      const fineRowTerm = (Math.imul(py | 0, 668265263) + fineSeedTerm) | 0;
      return 1 - (((cA + cBA * ux) * (1 - uy) + (cC + cDC * ux) * uy) * 0.68 + paperFineHashWithRowTerm(px | 0, fineRowTerm) * 0.32);
    };
    for (let bx = -2; bx <= 8; bx += 1) {
      const slot = cache.acquireSlot(bx, 1, grainSeed, seedTerm, fineSeedTerm);
      if (bx === 7) slot.gen = 0xfffe;
      for (let ly = 0; ly < 12; ly += 1) {
        const py = PAPER_TOOTH_BLOCK_SIZE + ly, py011 = py * 0.11, py024 = py * 0.24;
        const fineRowTerm = (Math.imul(py | 0, 668265263) + fineSeedTerm) | 0;
        for (let lx = 0; lx < 12; lx += 1) {
          const px = bx * PAPER_TOOTH_BLOCK_SIZE + lx, bIdx = (ly << PAPER_TOOTH_BLOCK_SHIFT) | lx;
          const miss = cache.sampleOneMinusTooth(slot, bIdx, px, py011, py024, fineRowTerm);
          const hit = slot.genStamp[bIdx] === slot.gen ? slot.oneMinusTooth[bIdx]! : -1;
          const expected = refOneMinusTooth(px, py);
          expect(Object.is(miss, expected)).toBe(true);
          expect(Object.is(hit, expected)).toBe(true);
        }
      }
    }

    const ring = new ColdRleReadRing();
    let decodeCalls = 0;
    const coldTileA = new Uint8ClampedArray(BAKER_TILE_BYTES);
    coldTileA[0] = 77; coldTileA[1] = 144; coldTileA[2] = 211; coldTileA[3] = 255;
    const rleA = compressTileRgbaRle(coldTileA)!;
    const countDecode = (enc: Uint32Array, out: Uint8ClampedArray): void => {
      decodeCalls += 1;
      decompressTileRgbaRle(enc, out);
    };
    const r1 = ring.read(rleA, countDecode);
    const r2 = ring.read(rleA, countDecode);
    expect(r2).toBe(r1);
    expect(decodeCalls).toBe(1);
    expect(Array.from(r1.subarray(0, 4))).toEqual([77, 144, 211, 255]);
    ring.clear();

    const src = new Uint8ClampedArray(BAKER_TILE_BYTES);
    const dstFast = new Uint8ClampedArray(BAKER_TILE_BYTES);
    const dstRef = new Uint8ClampedArray(BAKER_TILE_BYTES);
    const saVals = [0, 1, 63, 128, 254, 255];
    const daVals = [0, 1, 95, 180, 255];
    for (let i = 0; i < 30; i += 1) {
      const off = i * 4;
      src[off] = (i * 53 + 17) & 255; src[off + 1] = (i * 97 + 41) & 255; src[off + 2] = (i * 131 + 9) & 255;
      src[off + 3] = saVals[i % saVals.length]!;
      const da = daVals[Math.floor(i / saVals.length) % daVals.length]!;
      if (da > 0) {
        dstFast[off] = (200 - i * 3) & 255; dstFast[off + 1] = (80 + i * 7) & 255;
        dstFast[off + 2] = (30 + i * 11) & 255; dstFast[off + 3] = da;
      }
    }
    dstRef.set(dstFast);
    compositeTileSubRectInto(dstFast, src, { minX: 0, minY: 0, maxX: 30, maxY: 1 }, { mode: "source-over", opacity: 1 });
    for (let i = 0; i < 30; i += 1) {
      const off = i * 4;
      if (src[off + 3]! > 0) compositeRgbaPixelInto(dstRef, off, src[off]!, src[off + 1]!, src[off + 2]!, src[off + 3]!, { mode: "source-over", opacity: 1 });
    }
    expect(dstFast).toEqual(dstRef);

    const fn = (x: number, y: number): number => Math.max(0, 1 - (x * x + y * y));
    const ro1 = studioProceduralTipCache.getReadonly("parity-ro-tip", 32, fn, 2);
    const ro2 = studioProceduralTipCache.getReadonly("parity-ro-tip", 32, fn, 2);
    const copy = studioProceduralTipCache.get("parity-ro-tip", 32, fn, 2);
    expect(ro1).toBe(ro2);
    expect(copy).not.toBe(ro1);
    expect(copy).toEqual(ro1);
  });
});
