#!/usr/bin/env node
/**
 * ToonStudio 브러시 커널의 합성 마이크로벤치와 참조 검증.
 * 브라우저에서 그리거나 GPU에 제출하지 않는다. 제품 장시간 검증은 verify-studio-long-session.mts 참고.
 *
 * 실행:
 *   node --expose-gc --import tsx/esm scripts/verify-studio-extreme-brush-quality.mjs
 *
 * 검증 게이트:
 *   1. NFR-PERF : 가상 타임스탬프가 붙은 7,200회 커널 실행 p99 <= 8.33 ms, 메인 스레드 JS p99 <= 1.50 ms, Jank(>16.67ms) == 0
 *   2. NFR-MEM  : 정상 상태 WASM64 재할당 == 0, 이벤트당 힙 잔존 < 1.0 B/event, GC 후 메모리 기울기 <= 0.50 MiB/합성 입력 1시간
 *   3. NFR-COLOR: OKLab P3 색역 압축 |Delta h| < 0.01 deg, 코어/고정점 DeltaE_OK <= 0.002, K-M 청+황 채도 이득 > 3.0x, T19 그을음 == 0
 *   4. NFR-GEOM : C2 구심 스플라인 현 오차 < 0.05 px, 90° 만화 잉크 코너 유지율 >= 0.92, G2 CVE 감쇠 >= 25x, T11 배치(1/7/64) 편차 < 1e-12
 *   5. NFR-SYNC : 10,000 시드 3-피어 HLC 다이제스트 수렴 100%, JSON 대비 >= 10x 압축, T14 예측 스크래치 폐기 후 정본 해시 100% 보존
 */

import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { dirname, resolve } from "node:path";
import v8 from "node:v8";
import { fileURLToPath } from "node:url";

import {
  StudioHlcStrokeSyncArena,
  StudioSpscStylusRing,
  StudioStrokeWashCowTileArena,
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
  integrateNormalizedBrushDepositionSoA,
  linearSrgbToOklab,
  mixSpectral38BandKubelkaMunk,
  oklabDeltaE,
  oklabHueDifferenceDeg,
  packHlc64,
  registerStudioBrushWorkflowWasm64,
  resetNormalizedBrushDepositionState,
  sampleWetPigmentPickupSafe,
  spectralSrgbToLinear01,
} from "../packages/studio-brush-platform/src/index.ts";
import {
  createWebGpuZeroAllocHotpathScratch,
  validatePackAndFingerprintWebGpuFrameZeroAlloc,
} from "../apps/web/src/domains/creator/render/studio-webgpu-brush-zero-alloc-pack.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WASM64_WORKFLOW_PATH = resolve(
  ROOT,
  "apps/web/public/wasm/studio-wasm64-workflow-kernels-memory64.wasm",
);

function percentile(sortedAsc, q01) {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil(sortedAsc.length * q01) - 1),
  );
  return sortedAsc[idx];
}

function samplePostGcHeapUsed() {
  if (typeof globalThis.gc === "function") {
    globalThis.gc();
    globalThis.gc();
    globalThis.gc();
  }
  return v8.getHeapStatistics().used_heap_size;
}

function splitmix64(stateObj) {
  stateObj.seed = (stateObj.seed + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
  let z = stateObj.seed;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
  return (z ^ (z >> 31n)) & 0xffffffffffffffffn;
}

function buildReusableFrameFixture(dabCount) {
  const dabs = Array.from({ length: dabCount }, (_, index) => ({
    index,
    stationX: 16 + index * 1.5,
    stationY: 24 + (index % 5),
    x: 16 + index * 1.5,
    y: 24 + (index % 5),
    pressure: 0.72,
    diameter: 8,
    opacity: 0.85,
    flow: 0.55,
    color: {
      space: "linear-srgb",
      alphaMode: "straight",
      components: [0.22, 0.48, 0.91, 0.65],
    },
    composite: { porterDuff: "source-over", blendMode: "normal" },
    tip: {
      shape: "ellipse",
      hardness: 0.68,
      edgeSoftness: 0.22,
      roundness: 0.65,
      angleRadians: 0.35,
      localToDocument: [4, 0.3, -0.3, 2.6],
    },
  }));
  return {
    requestSequence: 1,
    resizeEpoch: 1,
    rasterRect: { x: 0, y: 0, width: 2048, height: 2048 },
    update: {
      kind: "studio-engine-webgpu-canonical-plan",
      mode: "append",
      loweringVersion: 1,
      strokeId: "bench-stroke-120hz",
      dabs,
      batches: [
        {
          composite: { porterDuff: "source-over", blendMode: "normal" },
          colorSpace: "linear-srgb",
          firstInstance: 0,
          instanceCount: dabCount,
        },
      ],
    },
  };
}

async function main() {
  const wasmBytes = readFileSync(WASM64_WORKFLOW_PATH);
  const bridge = await createStudioBrushWorkflowWasm64FromBytes(wasmBytes, {
    autoRegister: true,
  });

  if (!bridge.memory64Active || bridge.addressBits !== 64) {
    throw new Error(`WASM64 memory64 비활성 상태예요 (bits=${bridge.addressBits})`);
  }

  const TOTAL_FRAMES = 7200; // 14,400 input records with simulated 240 Hz timestamps
  const ring = new StudioSpscStylusRing(4096);
  const rawStroke = new Float64Array(64 * 4);
  const subdivOut = new Float64Array(64 * 16 * 4);
  const dabsOut = new Float64Array(2048 * 4);
  const oneEuroCfg = createOneEuroCentripetalConfig(0.72);
  const webgpuScratch = createWebGpuZeroAllocHotpathScratch();
  const frameFixture = buildReusableFrameFixture(48);
  const depState = createNormalizedBrushDepositionState();
  const frameTimesMs = new Float64Array(TOTAL_FRAMES);
  const mainThreadJsTimesMs = new Float64Array(TOTAL_FRAMES);
  const heapCheckpoints = new Float64Array(7);

  for (let i = 0; i < 64; i += 1) {
    const th = (i / 63) * (Math.PI * 0.7);
    const jitter = (i % 2 === 0 ? 1 : -1) * 0.85;
    rawStroke[i * 4] = 300 * Math.cos(th) + jitter;
    rawStroke[i * 4 + 1] = 300 * Math.sin(th) - jitter;
    rawStroke[i * 4 + 2] = i * (1000 / 240);
    rawStroke[i * 4 + 3] = 0.68;
  }

  const runSingleHotFrame = (seq) => {
    for (let ev = 0; ev < 2; ev += 1) {
      const idx = (seq * 2 + ev) & 63;
      ring.pushSample(
        rawStroke[idx * 4],
        rawStroke[idx * 4 + 1],
        (seq * 2 + ev) * (1000 / 240),
        0.72,
      );
    }
    ring.drainToInterleavedXytp(subdivOut, 2);
    const tMainDone = performance.now();

    const outPts = filter1EuroCentripetalSplineSoA(rawStroke, 64, oneEuroCfg, subdivOut);
    resetNormalizedBrushDepositionState(depState);
    integrateNormalizedBrushDepositionSoA(
      depState,
      subdivOut,
      outPts,
      { depositPerPx: 0.05, depositPerMs: 0.001, dabSpacingPx: 2.0 },
      dabsOut,
    );
    frameFixture.requestSequence = seq;
    const packed = validatePackAndFingerprintWebGpuFrameZeroAlloc(
      frameFixture,
      65536,
      2048,
      2048,
      webgpuScratch,
    );
    if (packed.status !== "ready") {
      throw new Error(`프레임 패킹 실패: ${packed.reason}`);
    }
    return tMainDone;
  };

  const runTimedBatch = (frames, record) => {
    let jank = 0;
    for (let f = 0; f < frames; f += 1) {
      const t0 = performance.now();
      const tMainDone = runSingleHotFrame(f + 1);
      const t1 = performance.now();
      if (record) {
        const frameDt = t1 - t0;
        frameTimesMs[f] = frameDt;
        mainThreadJsTimesMs[f] = tMainDone - t0;
        if (frameDt > 16.67) jank += 1;
        if ((f + 1) % 1200 === 0) {
          heapCheckpoints[cpIdx++] = samplePostGcHeapUsed();
        }
      }
    }
    return jank;
  };

  let cpIdx = 0;
  runTimedBatch(2500, false);
  void samplePostGcHeapUsed();

  // 2) Kernel-only timings across 7,200 loop iterations. This is not a timed drawing session.
  const baselineHeapBytes = samplePostGcHeapUsed();
  heapCheckpoints[0] = baselineHeapBytes;
  const wasmAllocsBefore = bridge.getStats().allocCount;
  cpIdx = 1;
  const totalEventsProcessed = TOTAL_FRAMES * 2;

  const benchWallStartMs = performance.now();
  const jankFramesOver1667 = runTimedBatch(TOTAL_FRAMES, true);
  const benchElapsedS = Math.max(0.001, (performance.now() - benchWallStartMs) / 1000);
  const finalHeapBytes = heapCheckpoints[6];
  const wasmAllocsDelta = bridge.getStats().allocCount - wasmAllocsBefore;

  const sortedFrameMs = Array.from(frameTimesMs).sort((a, b) => a - b);
  const sortedMainJsMs = Array.from(mainThreadJsTimesMs).sort((a, b) => a - b);
  const frameP50Ms = percentile(sortedFrameMs, 0.5);
  const frameP99Ms = percentile(sortedFrameMs, 0.99);
  const mainJsP99Ms = percentile(sortedMainJsMs, 0.99);

  const retainedDeltaBytes = Math.max(0, finalHeapBytes - baselineHeapBytes);
  const bytesPerEvent = retainedDeltaBytes / totalEventsProcessed;

  // Model post-GC heap growth against synthetic input time, not elapsed wall time.
  let sumT = 0;
  let sumH = 0;
  for (let k = 1; k <= 6; k += 1) {
    sumT += k * 10;
    sumH += heapCheckpoints[k];
  }
  const meanT = sumT / 6;
  const meanH = sumH / 6;
  let covTH = 0;
  let varT = 0;
  for (let k = 1; k <= 6; k += 1) {
    const dt = k * 10 - meanT;
    covTH += dt * (heapCheckpoints[k] - meanH);
    varT += dt * dt;
  }
  const slopeBytesPerSec = Math.max(0, covTH / Math.max(1e-9, varT));
  const floorSlopeMiBPerActiveHour = (slopeBytesPerSec * 3600) / (1024 * 1024);

  // 3) NFR-GEOM: Chord Error, 90-deg Comic Ink Corner Retention, G2 CVE Reduction, T11 Batch Invariance
  const outCountGeom = filter1EuroCentripetalSplineSoA(rawStroke, 64, oneEuroCfg, subdivOut);
  const rawCve = discreteCurvatureVariationEnergy(rawStroke, 64);
  const smoothCve = discreteCurvatureVariationEnergy(subdivOut, outCountGeom);
  const cveReductionRatio = rawCve / Math.max(1e-12, smoothCve);

  const circleIn = new Float64Array(32 * 4);
  for (let i = 0; i < 32; i += 1) {
    const th = (i / 31) * (Math.PI * 0.5);
    circleIn[i * 4] = 300 * Math.cos(th);
    circleIn[i * 4 + 1] = 300 * Math.sin(th);
    circleIn[i * 4 + 2] = i * 4.1667;
    circleIn[i * 4 + 3] = 0.7;
  }
  const circleCfg = createOneEuroCentripetalConfig(0.0);
  const circlePts = filter1EuroCentripetalSplineSoA(circleIn, 32, circleCfg, subdivOut);
  let maxMidChordErrPx = 0;
  for (let i = 0; i < circlePts - 1; i += 1) {
    const mx = 0.5 * (subdivOut[i * 4] + subdivOut[(i + 1) * 4]);
    const my = 0.5 * (subdivOut[i * 4 + 1] + subdivOut[(i + 1) * 4 + 1]);
    const radialSagitta = Math.abs(300 - Math.hypot(mx, my));
    if (radialSagitta > maxMidChordErrPx) maxMidChordErrPx = radialSagitta;
  }

  const cornerIn = new Float64Array(41 * 4);
  for (let i = 0; i < 41; i += 1) {
    cornerIn[i * 4] = i <= 20 ? i * 4 : 80;
    cornerIn[i * 4 + 1] = i <= 20 ? 0 : (i - 20) * 4;
    cornerIn[i * 4 + 2] = i * 4.1667;
    cornerIn[i * 4 + 3] = 0.8;
  }
  const cornerOutPts = filter1EuroCentripetalSplineSoA(cornerIn, 41, oneEuroCfg, subdivOut);
  let minCornerVertexDist = Infinity;
  for (let i = 0; i < cornerOutPts; i += 1) {
    const d = Math.hypot(subdivOut[i * 4] - 80, subdivOut[i * 4 + 1] - 0);
    if (d < minCornerVertexDist) minCornerVertexDist = d;
  }
  const cornerRetention = 1 - minCornerVertexDist / 80;

  const runBatchDeposition = (chunk) => {
    const st = createNormalizedBrushDepositionState();
    for (let off = 0; off < 64; off += chunk) {
      const len = Math.min(chunk, 64 - off);
      integrateNormalizedBrushDepositionSoA(
        st,
        rawStroke.subarray(off * 4, (off + len) * 4),
        len,
        { depositPerPx: 0.045, depositPerMs: 0.002, dabSpacingPx: 1.8 },
      );
    }
    return st.totalDepositedMass;
  };
  const m1 = runBatchDeposition(1);
  const m7 = runBatchDeposition(7);
  const m64 = runBatchDeposition(64);
  const t11MaxBatchDiff = Math.max(Math.abs(m1 - m7), Math.abs(m1 - m64));

  // 4) NFR-COLOR: OKLab P3 Soft Knee, K-M Blue+Yellow Chroma Gain, T19 Zero Soot
  const p3Suite = [
    { r: 1, g: 0, b: 0 },
    { r: 0, g: 1, b: 0 },
    { r: 0, g: 0, b: 1 },
    { r: 1, g: 0.85, b: 0 },
    { r: 0, g: 0.9, b: 0.95 },
    { r: 0.92, g: 0.08, b: 0.84 },
  ];
  let maxHueDriftDeg = 0;
  for (const p3 of p3Suite) {
    const unmapped = linearSrgbToOklab(displayP3LinearToLinearSrgbUnclamped(p3));
    const mapped = linearSrgbToOklab(compressDisplayP3ToLinearSrgbOklabSoftKnee(p3, 0.88));
    const dh = oklabHueDifferenceDeg(unmapped, mapped);
    if (dh > maxHueDriftDeg) maxHueDriftDeg = dh;
  }
  let maxCoreDeltaEOk = 0;
  for (const core of [
    { r: 0.5, g: 0.5, b: 0.5 },
    { r: 0.42, g: 0.35, b: 0.28 },
    { r: 0.25, g: 0.38, b: 0.44 },
    { r: 0.62, g: 0.58, b: 0.45 },
  ]) {
    const exact = linearSrgbToOklab(displayP3LinearToLinearSrgbUnclamped(core));
    const soft = linearSrgbToOklab(compressDisplayP3ToLinearSrgbOklabSoftKnee(core, 0.88));
    const de = oklabDeltaE(exact, soft);
    if (de > maxCoreDeltaEOk) maxCoreDeltaEOk = de;
  }
  const midGrayGlazeErr = Math.abs(evaluateFiniteLayerKmReflectance(0.5, 0.5, 1.8) - 0.5);

  const cobaltBlue = { r: 0.0, g: 0.21, b: 0.82 };
  const cadmiumYellow = { r: 0.98, g: 0.84, b: 0.0 };
  const kmBlueYellow = mixSpectral38BandKubelkaMunk({
    colorASrgb01: cobaltBlue,
    colorBSrgb01: cadmiumYellow,
    factorA: 0.5,
    factorB: 0.5,
  });
  const naiveByOk = linearSrgbToOklab({
    r: spectralSrgbToLinear01(0.5 * (cobaltBlue.r + cadmiumYellow.r)),
    g: spectralSrgbToLinear01(0.5 * (cobaltBlue.g + cadmiumYellow.g)),
    b: spectralSrgbToLinear01(0.5 * (cobaltBlue.b + cadmiumYellow.b)),
  });
  const kmChromaGainRatio = kmBlueYellow.oklabLCh.C / Math.max(1e-6, Math.hypot(naiveByOk.a, naiveByOk.b));

  const sootCheck = sampleWetPigmentPickupSafe({
    brushLinearRgb01: { r: 0.95, g: 0.82, b: 0.04 },
    canvasRgb: { r: 0, g: 0, b: 0 },
    canvasAlpha01: 0,
    canvasOpticalThickness: 0,
    pickupStrength01: 1.0,
  });
  const t19SootContamination =
    Math.abs(sootCheck.loadedLinearRgb01.r - 0.95) +
    Math.abs(sootCheck.loadedLinearRgb01.g - 0.82) +
    Math.abs(sootCheck.loadedLinearRgb01.b - 0.04);

  // 5) NFR-SYNC: 10,000-seed 3-peer HLC Convergence + >= 10x Wire Compression + T14 Scratch Isolation
  const stroke240 = new Float64Array(240 * 4);
  for (let i = 0; i < 240; i += 1) {
    stroke240[i * 4] = 320 + i * 1.25;
    stroke240[i * 4 + 1] = 180 + i * 0.75;
    stroke240[i * 4 + 2] = 1000 + i * 4.1875;
    stroke240[i * 4 + 3] = 0.65;
  }
  const jsonBytes = Buffer.byteLength(
    JSON.stringify(
      Array.from({ length: 240 }, (_, i) => ({
        hlc: "111411200012345",
        actorId: 7,
        x: stroke240[i * 4],
        y: stroke240[i * 4 + 1],
        tMs: stroke240[i * 4 + 2],
        pressure: stroke240[i * 4 + 3],
        tiltX: 0,
        tiltY: 0,
      })),
    ),
  );
  const wireBuf = new Uint8Array(8192);
  const wireBytes = encodeHlcStrokeLeb128SoA(packHlc64(1_700_000_000_000, 3), 7, 1, stroke240, 240, wireBuf);
  const decodedCheck = new Float64Array(240 * 4);
  decodeHlcStrokeLeb128SoA(wireBuf.subarray(0, wireBytes), decodedCheck);
  const wireCompressionRatio = jsonBytes / wireBytes;

  let convergedSeeds = 0;
  const TOTAL_SEEDS = 10_000;
  for (let seed = 1; seed <= TOTAL_SEEDS; seed += 1) {
    const rng = { seed: BigInt(seed) };
    const opCount = 6;
    const ops = [];
    for (let k = 0; k < opCount; k += 1) {
      const r = splitmix64(rng);
      const hasTomb = (r & 3n) === 0n;
      const cHlc = packHlc64(1_700_000_000_000 + Number(r & 0xfffn), Number((r >> 12n) & 0xfn));
      ops.push({
        strokeId: BigInt(seed * 16 + k),
        actorId: (k % 3) + 1,
        materialDomainId: Number(r & 1n),
        fencingEpoch: (r >> 16n) & 3n,
        creationHlc: cHlc,
        tombstoneHlc: hasTomb ? cHlc + 5n : null,
        payloadDigest64: r,
      });
    }
    const p1 = new StudioHlcStrokeSyncArena();
    const p2 = new StudioHlcStrokeSyncArena();
    const p3 = new StudioHlcStrokeSyncArena();

    for (let i = 0; i < opCount; i += 1) p1.applyStrokeOp(ops[i]);
    for (let i = opCount - 1; i >= 0; i -= 1) p2.applyStrokeOp(ops[i]);
    for (let i = 0; i < opCount; i += 1) {
      const idx = (i * 5 + 1) % opCount;
      p3.applyStrokeOp(ops[idx]);
    }
    p3.applyStrokeOp(ops[0]);

    const d1 = p1.canonicalDigestFnv1a64();
    if (d1 === p2.canonicalDigestFnv1a64() && d1 === p3.canonicalDigestFnv1a64()) {
      convergedSeeds += 1;
    }
  }

  const cowArena = new StudioStrokeWashCowTileArena([255, 255, 255, 255]);
  cowArena.beginStroke({
    pigmentLinearRgb01: { r: 0.15, g: 0.45, b: 0.85 },
    strokeOpacity01: 0.65,
    filmThickness: 1.5,
  });
  cowArena.stampWashDab(128, 128, 24, 0.7);
  const prePredictDigest = cowArena.computeCanonicalDigestFnv1a64();
  for (let p = 0; p < 16; p += 1) {
    cowArena.stampPredictedScratchDab(132 + p * 2, 132 + p, 16, 0.9);
  }
  cowArena.discardPredictedScratch();
  const postDiscardDigest = cowArena.computeCanonicalDigestFnv1a64();
  const t14ScratchParity = prePredictDigest === postDiscardDigest;
  cowArena.commitStroke();

  bridge.dispose();
  registerStudioBrushWorkflowWasm64(null);

  const report = {
    wasm64: {
      binaryBytes: wasmBytes.byteLength,
      memory64Active: true,
      addressBits: 64,
    },
    productBrowserSoakVerified: false,
    nfrPerf: {
      scope: "node-kernel-microbenchmark",
      iterations: TOTAL_FRAMES,
      syntheticStylusEvents: totalEventsProcessed,
      elapsedSeconds: +benchElapsedS.toFixed(4),
      frameP50Ms: +frameP50Ms.toFixed(4),
      frameP99Ms: +frameP99Ms.toFixed(4),
      mainThreadJsP99Ms: +mainJsP99Ms.toFixed(4),
      jankFramesOver1667Ms: jankFramesOver1667,
      pass: frameP99Ms <= 8.33 && mainJsP99Ms <= 1.5 && jankFramesOver1667 === 0,
    },
    nfrMem: {
      steadyStateWasmAllocs: wasmAllocsDelta,
      bytesPerStylusEvent: +bytesPerEvent.toFixed(4),
      liveFloorSlopeMiBPerSyntheticInputHour: +floorSlopeMiBPerActiveHour.toFixed(4),
      gcExposed: typeof globalThis.gc === "function",
      pass:
        wasmAllocsDelta === 0 &&
        bytesPerEvent < 1.0 &&
        floorSlopeMiBPerActiveHour <= 0.5,
    },
    nfrColor: {
      maxDisplayP3HueDriftDeg: +maxHueDriftDeg.toFixed(6),
      maxCoreDeltaEOk: +maxCoreDeltaEOk.toFixed(6),
      midGrayFiniteLayerGlazeError: +midGrayGlazeErr.toFixed(8),
      kmBlueYellowChromaGainRatio: +kmChromaGainRatio.toFixed(3),
      t19TransparentSootError: +t19SootContamination.toFixed(8),
      pass:
        maxHueDriftDeg < 0.01 &&
        maxCoreDeltaEOk <= 0.002 &&
        midGrayGlazeErr <= 1e-6 &&
        kmChromaGainRatio > 3.0 &&
        t19SootContamination === 0,
    },
    nfrGeom: {
      maxSplineChordErrorPx: +maxMidChordErrPx.toFixed(5),
      comic90DegCornerRetention: +cornerRetention.toFixed(4),
      g2CveReductionRatio: +cveReductionRatio.toFixed(2),
      t11Batch1_7_64MaxDiff: t11MaxBatchDiff,
      pass:
        maxMidChordErrPx < 0.05 &&
        cornerRetention >= 0.92 &&
        cveReductionRatio >= 25 &&
        t11MaxBatchDiff < 1e-12,
    },
    nfrSync: {
      convergedSeeds,
      totalSeeds: TOTAL_SEEDS,
      wireBytes240Pts: wireBytes,
      jsonBytes240Pts: jsonBytes,
      wireCompressionRatio: +wireCompressionRatio.toFixed(2),
      t14PredictedScratchParity: t14ScratchParity,
      pass:
        convergedSeeds === TOTAL_SEEDS &&
        wireCompressionRatio >= 10 &&
        t14ScratchParity === true,
    },
  };

  console.log(JSON.stringify(report, null, 2));

  const allPass =
    report.nfrPerf.pass &&
    report.nfrMem.pass &&
    report.nfrColor.pass &&
    report.nfrGeom.pass &&
    report.nfrSync.pass;

  if (!allPass) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
