import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  STYLUS_SPSC_DATA_BYTE_OFFSET,
  STYLUS_SPSC_READ_BYTE_OFFSET,
  STYLUS_SPSC_WRITE_BYTE_OFFSET,
  StudioHlcStrokeSyncArena,
  StudioSpscStylusRing,
  StudioStrokeWashCowTileArena,
  applyStabilizer,
  compressDisplayP3ToLinearSrgbOklabSoftKnee,
  createNormalizedBrushDepositionState,
  createOneEuroCentripetalConfig,
  createStudioBrushWorkflowWasm64FromBytes,
  decodeHlcStrokeLeb128SoA,
  discreteCurvatureVariationEnergy,
  displayP3LinearToLinearSrgbUnclamped,
  encodeHlcStrokeLeb128SoA,
  evaluateFiniteLayerKmReflectance,
  filter1EuroCentripetalSplineSoA,
  filter1EuroCentripetalSplineTs,
  integrateNormalizedBrushDepositionSoA,
  linearSrgbToOklab,
  mixSpectral38BandKubelkaMunk,
  oklabDeltaE,
  oklabHueDifferenceDeg,
  packHlc64,
  registerStudioBrushWorkflowWasm64,
  sampleWetPigmentPickupSafe,
  spectralSrgbToLinear01,
} from "../index";
import { selectStabilizerBackend } from "../stabilizer-provider";

const WASM64_PATH = resolve(
  __dirname,
  "../../../../apps/web/public/wasm/studio-wasm64-workflow-kernels-memory64.wasm",
);

afterEach(() => {
  registerStudioBrushWorkflowWasm64(null);
});

describe("AC-002: 240Hz SPSC Stylus Ring, WASM64 1-Euro + C2 Centripetal Spline & T11 Deposition", () => {
  it("isolates producer/consumer cursors on 64-byte cache lines and drains 240Hz samples losslessly", () => {
    expect(STYLUS_SPSC_WRITE_BYTE_OFFSET).toBe(0);
    expect(STYLUS_SPSC_READ_BYTE_OFFSET).toBe(64);
    expect(STYLUS_SPSC_DATA_BYTE_OFFSET).toBe(128);

    const ring = new StudioSpscStylusRing(256);
    for (let i = 0; i < 180; i += 1) {
      expect(ring.pushSample(10 + i * 1.5, 20 + Math.sin(i * 0.2), i * (1000 / 240), 0.72)).toBe(
        true,
      );
    }
    expect(ring.availableCount()).toBe(180);

    const out = new Float64Array(180 * 4);
    const drained = ring.drainToInterleavedXytp(out);
    expect(drained).toBe(180);
    expect(ring.availableCount()).toBe(0);
    expect(out[0]).toBeCloseTo(10, 10);
    expect(out[179 * 4]).toBeCloseTo(10 + 179 * 1.5, 10);
  });

  it("achieves >= 25x G2 CVE reduction, >= 0.92 90-deg comic corner retention, and zero steady-state WASM64 allocs", async () => {
    const wasmBytes = readFileSync(WASM64_PATH);
    const bridge = await createStudioBrushWorkflowWasm64FromBytes(wasmBytes, {
      autoRegister: true,
    });
    expect(bridge.memory64Active).toBe(true);
    expect(bridge.addressBits).toBe(64);

    // 1) Jittery 240Hz arc -> >= 25x CVE reduction
    const n = 96;
    const rawArc = new Float64Array(n * 4);
    for (let i = 0; i < n; i += 1) {
      const th = (i / (n - 1)) * (Math.PI * 0.75);
      const jitter = (i % 2 === 0 ? 1 : -1) * 0.85;
      rawArc[i * 4] = 240 * Math.cos(th) + jitter;
      rawArc[i * 4 + 1] = 240 * Math.sin(th) - jitter;
      rawArc[i * 4 + 2] = i * (1000 / 240);
      rawArc[i * 4 + 3] = 0.65;
    }
    const cfg = createOneEuroCentripetalConfig(0.75);
    const outWasm = new Float64Array(n * 16 * 4);
    const outTs = new Float64Array(n * 16 * 4);

    const wasmCount = filter1EuroCentripetalSplineSoA(rawArc, n, cfg, outWasm);
    const tsCount = filter1EuroCentripetalSplineTs(rawArc, n, cfg, outTs);
    expect(wasmCount).toBe(tsCount);
    for (let i = 0; i < wasmCount * 4; i += 1) {
      expect(outWasm[i]).toBeCloseTo(outTs[i]!, 8);
    }

    const rawCve = discreteCurvatureVariationEnergy(rawArc, n);
    const smoothCve = discreteCurvatureVariationEnergy(outWasm, wasmCount);
    expect(rawCve / Math.max(1e-12, smoothCve)).toBeGreaterThanOrEqual(25);

    // Steady-state zero allocation check across 50 consecutive strokes
    const allocsAfterWarmup = bridge.getStats().allocCount;
    for (let k = 0; k < 50; k += 1) {
      filter1EuroCentripetalSplineSoA(rawArc, n, cfg, outWasm);
    }
    expect(bridge.getStats().allocCount).toBe(allocsAfterWarmup);
    expect(bridge.getStats().reuseHits).toBeGreaterThanOrEqual(50);

    // 2) Sharp 90-degree comic ink hook -> >= 0.92 corner retention
    const cornerPts = 41;
    const cornerIn = new Float64Array(cornerPts * 4);
    for (let i = 0; i < cornerPts; i += 1) {
      const x = i <= 20 ? i * 4 : 80;
      const y = i <= 20 ? 0 : (i - 20) * 4;
      cornerIn[i * 4] = x;
      cornerIn[i * 4 + 1] = y;
      cornerIn[i * 4 + 2] = i * 4.1667;
      cornerIn[i * 4 + 3] = 0.8;
    }
    const cornerOut = new Float64Array(cornerPts * 16 * 4);
    const cornerOutCount = filter1EuroCentripetalSplineSoA(cornerIn, cornerPts, cfg, cornerOut);
    let minDistToVertex = Infinity;
    for (let i = 0; i < cornerOutCount; i += 1) {
      const d = Math.hypot(cornerOut[i * 4]! - 80, cornerOut[i * 4 + 1]! - 0);
      if (d < minDistToVertex) minDistToVertex = d;
    }
    const retention = 1 - minDistToVertex / 80;
    expect(retention).toBeGreaterThanOrEqual(0.95);

    // 3) applyStabilizer + selectStabilizerBackend("one-euro") integration
    const irSamples = Array.from({ length: 24 }, (_, idx) => ({
      x: idx * 6,
      y: (idx % 2 === 0 ? 1 : -1) * 1.1,
      tMs: idx * 4.16,
      pressure: 0.5,
      velocity: 100,
      altitudeDeg: 65,
      azimuthDeg: 30,
    }));
    const viaStabilizer = applyStabilizer(irSamples, {
      kind: "one-euro",
      strength: 0.6,
      predictionMs: 0,
    });
    const viaProvider = selectStabilizerBackend("one-euro").process(irSamples, { strength: 0.6 });
    expect(viaProvider).toStrictEqual(viaStabilizer);
    expect(viaStabilizer[0]?.x).toBe(irSamples[0]?.x);
    expect(viaStabilizer.at(-1)?.x).toBe(irSamples.at(-1)?.x);

    bridge.dispose();
  });

  it("preserves varying tilt and crosses the azimuth seam along the short arc", () => {
    const input = Array.from({ length: 9 }, (_, index) => ({
      x: index * 7,
      y: 0,
      tMs: index * 8,
      pressure: 0.65,
      velocity: 100,
      altitudeDeg: 20 + index * 5,
      azimuthDeg: (350 + index * 2.5) % 360,
    }));
    const output = applyStabilizer(input, { kind: "one-euro", strength: 0.6, predictionMs: 0 });
    expect(output[0]).toMatchObject({ altitudeDeg: 20, azimuthDeg: 350 });
    expect(output.at(-1)).toMatchObject({ altitudeDeg: 60, azimuthDeg: 10 });
    expect(output.slice(1, -1).some((sample) => sample.altitudeDeg > 20 && sample.altitudeDeg < 60)).toBe(true);
    expect(output.every((sample) => sample.azimuthDeg >= 350 || sample.azimuthDeg <= 10)).toBe(true);
  });

  it("maintains T11 batch-size invariance (< 1e-12) across chunk sizes 1, 7, and 64", () => {
    const totalSamples = 192;
    const stream = new Float64Array(totalSamples * 4);
    for (let i = 0; i < totalSamples; i += 1) {
      stream[i * 4] = i * 2.35 + Math.sin(i * 0.13) * 4;
      stream[i * 4 + 1] = Math.cos(i * 0.09) * 18;
      stream[i * 4 + 2] = i * 4.1666666667;
      stream[i * 4 + 3] = 0.4 + 0.5 * Math.sin(i * 0.05) ** 2;
    }

    const runChunked = (chunkSize: number) => {
      const state = createNormalizedBrushDepositionState();
      const dabs = new Float64Array(4096 * 4);
      let totalDabs = 0;
      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        const count = Math.min(chunkSize, totalSamples - offset);
        totalDabs += integrateNormalizedBrushDepositionSoA(
          state,
          stream.subarray(offset * 4, (offset + count) * 4),
          count,
          { depositPerPx: 0.045, depositPerMs: 0.002, dabSpacingPx: 1.8 },
          dabs.subarray(totalDabs * 4),
        );
      }
      return { state, totalDabs };
    };

    const r1 = runChunked(1);
    const r7 = runChunked(7);
    const r64 = runChunked(64);
    expect(Math.abs(r1.state.totalDepositedMass - r7.state.totalDepositedMass)).toBeLessThan(1e-12);
    expect(Math.abs(r1.state.totalDepositedMass - r64.state.totalDepositedMass)).toBeLessThan(1e-12);
    expect(r1.totalDabs).toBe(r7.totalDabs);
    expect(r1.totalDabs).toBe(r64.totalDabs);
  });
});

describe("AC-003: Finite-Layer 2-Flux K-M, T19 Zero-Soot Pickup & OKLab Display-P3 Soft Knee", () => {
  it("eliminates mid-gray darkening (0.000 error), yields > 3.0x blue+yellow chroma gain, and blocks T19 black soot", () => {
    // 1) Exact fixed-point identity when pigment == substrate across any thickness
    for (const sd of [0, 0.25, 0.8, 2.0, 6.0]) {
      expect(evaluateFiniteLayerKmReflectance(0.5, 0.5, sd)).toBeCloseTo(0.5, 12);
    }

    // 2) Blue + Yellow K-M spectral chroma > 3.0x naive RGB average
    const cobaltBlue = { r: 0.0, g: 0.21, b: 0.82 };
    const cadmiumYellow = { r: 0.98, g: 0.84, b: 0.0 };
    const kmMix = mixSpectral38BandKubelkaMunk({
      colorASrgb01: cobaltBlue,
      colorBSrgb01: cadmiumYellow,
      factorA: 0.5,
      factorB: 0.5,
    });
    const naiveLin = {
      r: spectralSrgbToLinear01(0.5 * (cobaltBlue.r + cadmiumYellow.r)),
      g: spectralSrgbToLinear01(0.5 * (cobaltBlue.g + cadmiumYellow.g)),
      b: spectralSrgbToLinear01(0.5 * (cobaltBlue.b + cadmiumYellow.b)),
    };
    const naiveOk = linearSrgbToOklab(naiveLin);
    const naiveChroma = Math.hypot(naiveOk.a, naiveOk.b);
    expect(kmMix.oklabLCh.C / Math.max(1e-6, naiveChroma)).toBeGreaterThan(3.0);

    // 3) T19: picking up from transparent black rgba(0,0,0,0) produces ZERO soot contamination
    const brightYellowLin = { r: 0.95, g: 0.82, b: 0.04 };
    const pickup = sampleWetPigmentPickupSafe({
      brushLinearRgb01: brightYellowLin,
      canvasRgb: { r: 0, g: 0, b: 0 },
      canvasAlpha01: 0,
      canvasOpticalThickness: 0,
      pickupStrength01: 1.0,
    });
    expect(pickup.effectivePickupWeight01).toBe(0);
    expect(pickup.loadedLinearRgb01).toStrictEqual(brightYellowLin);
  });

  it("maps Display-P3 super-gamut primaries into sRGB with |Delta h| < 0.01 deg and core DeltaE_OK == 0", () => {
    const p3Samples = [
      { r: 1, g: 0, b: 0 },
      { r: 0, g: 1, b: 0 },
      { r: 0, g: 0, b: 1 },
      { r: 1, g: 0.85, b: 0 },
      { r: 0, g: 0.92, b: 0.95 },
      { r: 0.95, g: 0.1, b: 0.82 },
    ];
    for (const p3 of p3Samples) {
      const rawSrgb = displayP3LinearToLinearSrgbUnclamped(p3);
      const mapped = compressDisplayP3ToLinearSrgbOklabSoftKnee(p3, 0.88);
      expect(mapped.r).toBeGreaterThanOrEqual(0);
      expect(mapped.r).toBeLessThanOrEqual(1);
      expect(mapped.g).toBeGreaterThanOrEqual(0);
      expect(mapped.g).toBeLessThanOrEqual(1);
      expect(mapped.b).toBeGreaterThanOrEqual(0);
      expect(mapped.b).toBeLessThanOrEqual(1);

      const labBefore = linearSrgbToOklab(rawSrgb);
      const labAfter = linearSrgbToOklab(mapped);
      expect(oklabHueDifferenceDeg(labBefore, labAfter)).toBeLessThan(0.01);
    }

    // Core pastel/mid-chroma pigment stays at exact DeltaE_OK === 0
    const coreP3 = { r: 0.45, g: 0.38, b: 0.32 };
    const coreExact = displayP3LinearToLinearSrgbUnclamped(coreP3);
    const coreMapped = compressDisplayP3ToLinearSrgbOklabSoftKnee(coreP3, 0.88);
    expect(oklabDeltaE(linearSrgbToOklab(coreExact), linearSrgbToOklab(coreMapped))).toBeLessThanOrEqual(
      1e-7,
    );
  });
});

describe("AC-003 & AC-004: 64KB CoW Wash Arena, T14 Scratch Isolation & 64-bit HLC ZigZag-LEB128", () => {
  it("prevents self-intersection alpha buildup (D05), preserves T14 canonical digest on predicted discard, and undoes O(1)", () => {
    const arena = new StudioStrokeWashCowTileArena([255, 255, 255, 255]);
    arena.beginStroke({
      pigmentLinearRgb01: { r: 0.1, g: 0.45, b: 0.85 },
      strokeOpacity01: 0.5,
      filmThickness: 1.4,
    });
    // Stamp 1 vs Stamp 12 times on the exact same self-intersecting center
    arena.stampWashDab(64, 64, 18, 0.6);
    const afterFirstPass = arena.readCanonicalPixelRgba8(64, 64);
    for (let repeat = 0; repeat < 12; repeat += 1) {
      arena.stampWashDab(64, 64, 18, 0.6);
    }
    const afterSelfIntersection = arena.readCanonicalPixelRgba8(64, 64);
    expect(afterSelfIntersection).toStrictEqual(afterFirstPass);

    // T14: Predicted scratch overlay must never mutate canonical digest
    const digestBeforePredict = arena.computeCanonicalDigestFnv1a64();
    arena.stampPredictedScratchDab(72, 72, 14, 0.9);
    expect(arena.hasPredictedScratch()).toBe(true);
    expect(arena.computeCanonicalDigestFnv1a64()).toBe(digestBeforePredict);
    arena.discardPredictedScratch();
    expect(arena.hasPredictedScratch()).toBe(false);
    expect(arena.computeCanonicalDigestFnv1a64()).toBe(digestBeforePredict);

    arena.commitStroke();
    const paintedDigest = arena.computeCanonicalDigestFnv1a64();
    expect(arena.undo()).toBe(true);
    expect(arena.readCanonicalPixelRgba8(64, 64)).toStrictEqual([255, 255, 255, 255]);
    expect(arena.redo()).toBe(true);
    expect(arena.computeCanonicalDigestFnv1a64()).toBe(paintedDigest);
  });

  it("achieves >= 10x HLC ZigZag-LEB128 wire compression vs JSON and WASM64/TS byte-exact parity", async () => {
    const n = 240;
    const stroke = new Float64Array(n * 4);
    for (let i = 0; i < n; i += 1) {
      stroke[i * 4] = 300 + i * 1.25;
      stroke[i * 4 + 1] = 180 + i * 0.75;
      stroke[i * 4 + 2] = 1000 + i * 4.1875;
      stroke[i * 4 + 3] = 0.65;
    }
    const jsonString = JSON.stringify(
      Array.from({ length: n }, (_, i) => ({
        hlc: "111411200012345",
        actorId: 7,
        x: stroke[i * 4],
        y: stroke[i * 4 + 1],
        tMs: stroke[i * 4 + 2],
        pressure: stroke[i * 4 + 3],
        tiltX: 0,
        tiltY: 0,
      })),
    );

    const hlc = packHlc64(1_700_000_123_456, 9);
    const tsBuf = new Uint8Array(8192);
    const tsLen = encodeHlcStrokeLeb128SoA(hlc, 7, 3, stroke, n, tsBuf);

    const wasmBytes = readFileSync(WASM64_PATH);
    const bridge = await createStudioBrushWorkflowWasm64FromBytes(wasmBytes, {
      autoRegister: true,
    });
    const wasmBuf = new Uint8Array(8192);
    const wasmLen = encodeHlcStrokeLeb128SoA(hlc, 7, 3, stroke, n, wasmBuf);

    expect(wasmLen).toBe(tsLen);
    expect(wasmBuf.subarray(0, wasmLen)).toStrictEqual(tsBuf.subarray(0, tsLen));
    expect(jsonString.length / wasmLen).toBeGreaterThanOrEqual(10);

    const decoded = new Float64Array(n * 4);
    const meta = decodeHlcStrokeLeb128SoA(wasmBuf.subarray(0, wasmLen), decoded);
    expect(meta.hlcPacked).toBe(hlc);
    expect(meta.actorId).toBe(7);
    expect(meta.flags).toBe(3);
    expect(meta.sampleCount).toBe(n);
    for (let i = 0; i < n; i += 1) {
      expect(Math.abs(decoded[i * 4]! - stroke[i * 4]!)).toBeLessThanOrEqual(1 / 32 + 1e-9);
      expect(Math.abs(decoded[i * 4 + 1]! - stroke[i * 4 + 1]!)).toBeLessThanOrEqual(1 / 32 + 1e-9);
    }

    // Multi-peer MaterialDomain out-of-order convergence
    const peerA = new StudioHlcStrokeSyncArena();
    const peerB = new StudioHlcStrokeSyncArena();
    const ops = [
      {
        strokeId: BigInt(101),
        actorId: 1,
        materialDomainId: 4,
        fencingEpoch: BigInt(2),
        creationHlc: packHlc64(1000, 2),
        tombstoneHlc: null,
        payloadDigest64: BigInt(0x1111),
      },
      {
        strokeId: BigInt(102),
        actorId: 2,
        materialDomainId: 4,
        fencingEpoch: BigInt(1),
        creationHlc: packHlc64(1005, 0),
        tombstoneHlc: null,
        payloadDigest64: BigInt(0x2222),
      },
    ];
    peerA.applyStrokeOp(ops[0]!);
    peerA.applyStrokeOp(ops[1]!);
    peerB.applyStrokeOp(ops[1]!);
    peerB.applyStrokeOp(ops[0]!);
    peerB.applyStrokeOp(ops[1]!); // duplicate replay
    expect(peerA.canonicalDigestFnv1a64()).toBe(peerB.canonicalDigestFnv1a64());
    // Lower fencingEpoch replays first regardless of wall clock (D07/T26)
    expect(peerA.orderedActiveStrokes(4).map((o) => o.strokeId)).toStrictEqual([
      BigInt(102),
      BigInt(101),
    ]);

    bridge.dispose();
  });
});
