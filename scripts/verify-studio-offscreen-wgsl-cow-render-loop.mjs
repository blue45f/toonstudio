#!/usr/bin/env node
/**
 * Adversarial T6 End-to-End Numeric & Zero-Allocation Certifier:
 * Worker Orchestrator 64KB(128x128 RGBA8) CoW Dirty-Tile Bitmap -> Prefix-Sum CSR 16x16 Kubelka-Munk Dispatcher
 * -> 120Hz/240Hz OffscreenCanvas Zero-Allocation Render Loop.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP_ESM_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ts-wgsl-cow-loop-"));

const PATHS = {
  wgslShader: "apps/web/src/domains/creator/extreme-input-pipeline/shaders/spectral_pigment_tile_compute.wgsl",
  tsSpscRing: "apps/web/src/domains/creator/extreme-input-pipeline/studio-sab-spsc-pointer-ring.ts",
  tsStabilizer: "apps/web/src/domains/creator/extreme-input-pipeline/studio-stylus-euro-catmull-stabilizer.ts",
  tsCowStore: "apps/web/src/domains/creator/extreme-input-pipeline/studio-cow-tile-snapshot-store.ts",
  tsOpfsCheckpointer: "apps/web/src/domains/creator/extreme-input-pipeline/studio-sqlite-opfs-cow-checkpointer.ts",
  tsClientTransport: "apps/web/src/domains/creator/extreme-input-pipeline/studio-client-dual-transport-adapter.ts",
  tsHlcCodec: "apps/web/src/domains/creator/extreme-input-pipeline/studio-hlc-planar-stroke-codec.ts",
  tsOrchestrator: "apps/web/src/domains/creator/extreme-input-pipeline/studio-spsc-worker-input-orchestrator.ts",
  tsWgslDispatcher: "apps/web/src/domains/creator/extreme-input-pipeline/studio-webgpu-spectral-tile-dispatcher.ts",
  tsRenderLoop: "apps/web/src/domains/creator/extreme-input-pipeline/studio-offscreen-wgsl-cow-render-loop.ts",
  tsFallbackBackend: "apps/web/src/domains/creator/extreme-input-pipeline/studio-offscreen-canvas2d-fallback-backend.ts",
  tsWebGpuBackend: "apps/web/src/domains/creator/extreme-input-pipeline/studio-browser-webgpu-offscreen-backend.ts",
  tsCanvasWorker: "apps/web/src/domains/creator/extreme-input-pipeline/studio-extreme-canvas.worker.ts",
  tsHostBridge: "apps/web/src/domains/creator/extreme-input-pipeline/studio-extreme-offscreen-host-bridge.ts",
  selfVerifier: "scripts/verify-studio-offscreen-wgsl-cow-render-loop.mjs",
};
const FORBIDDEN_NAME_REGEX = /(?:^|[-_/])(wave|track|phase|sprint|nextgen|v[1-9]|\d{8})(?:[-_/.]|$)/i;
const moduleCache = new Map();

function resolveTsDep(baseDir, spec) {
  const direct = path.resolve(baseDir, spec);
  if (fs.existsSync(direct)) return direct;
  if (fs.existsSync(`${direct}.ts`)) return `${direct}.ts`;
  throw new Error(`Missing TS dependency: ${spec} from ${baseDir}`);
}

async function compileTsToTempMjsUrl(absPath) {
  if (moduleCache.has(absPath)) return moduleCache.get(absPath);
  const transpiled = ts.transpileModule(fs.readFileSync(absPath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: false,
    },
  });
  let js = transpiled.outputText;
  for (const m of [...js.matchAll(/from\s+["'](\.[^"']+)["']/g)]) {
    const depUrl = await compileTsToTempMjsUrl(resolveTsDep(path.dirname(absPath), m[1]));
    js = js.replace(m[0], `from "${depUrl}"`);
  }
  const outFile = path.join(TMP_ESM_DIR, `${path.basename(absPath, ".ts")}-${moduleCache.size}.mjs`);
  fs.writeFileSync(outFile, js, "utf8");
  const fileUrl = pathToFileURL(outFile).href;
  moduleCache.set(absPath, fileUrl);
  return fileUrl;
}

const importTs = async (relPath) => import(await compileTsToTempMjsUrl(path.join(ROOT_DIR, relPath)));

try {
// 1. Static Hygiene, WGSL Workgroup Contract & 380-Line Cap Audit across all 10 files
const staticAudit = {};
for (const [key, rel] of Object.entries(PATHS)) {
  assert.equal(FORBIDDEN_NAME_REGEX.test(rel), false, `Forbidden naming token in ${rel}`);
  const src = fs.readFileSync(path.join(ROOT_DIR, rel), "utf8");
  const lines = src.trimEnd().split("\n").length;
  assert.ok(lines <= 380, `${rel} exceeded 380-line cap (${lines})`);
  if (rel.endsWith(".ts")) {
    const stripped = src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(/\bany\b/.test(stripped), false, `Forbidden 'any' in ${rel}`);
    assert.equal(src.includes("@ts-nocheck"), false);
    assert.equal(/from\s+["'](?:react|zustand)["']/.test(src), false);
  }
  if (rel.endsWith(".wgsl")) {
    assert.equal(src.includes("@compute @workgroup_size(16, 16, 1)"), true);
    assert.equal(src.includes("rgba16float"), true);
    assert.equal(src.includes("f32(packed & 0xffu) / 255.0") && src.includes("f32((packed >> 24u) & 0xffu) / 255.0"), true, "WGSL unpack_rgba8 must be little-endian [R,G,B,A]");
  }
  staticAudit[key] = { path: rel, lines };
}

const [ringMod, stabMod, cowMod, opfsMod, clientMod, orchMod, dispMod, loopMod] = await Promise.all([
  importTs(PATHS.tsSpscRing), importTs(PATHS.tsStabilizer), importTs(PATHS.tsCowStore), importTs(PATHS.tsOpfsCheckpointer),
  importTs(PATHS.tsClientTransport), importTs(PATHS.tsOrchestrator), importTs(PATHS.tsWgslDispatcher), importTs(PATHS.tsRenderLoop),
]);

const { allocateSabSpscPointerRingBuffer, SabSpscPointerRingView, StudioMainThreadPointerProducer } = ringMod;
const { StudioStylusEuroCatmullStabilizer } = stabMod;
const { StudioCowTileSnapshotStore, computeBytesCrc32 } = cowMod;
const { StudioSqliteOpfsCowCheckpointer, InWorkerSqliteCheckpointCatalog, MultiTabWebLockRegistry } = opfsMod;
const { StudioClientDualTransportAdapter } = clientMod;
const { StudioSpscWorkerInputOrchestrator } = orchMod;
const { StudioWebGpuSpectralTileDispatcher, evaluateKubelkaMunk8DisplayP3Into } = dispMod;
const { StudioOffscreenWgslCowRenderLoop } = loopMod;

function createMockGpuBackend(deviceId) {
  const resources = [];
  return {
    deviceId, isLost: false, dispatches: 0, presents: 0, bytesUploaded: 0, resources,
    createTrackedBuffer(label) { const r = { label, destroyed: false, destroy() { this.destroyed = true; } }; resources.push(r); return r; },
    createTrackedAtlasTexture(label) { const r = { label, destroyed: false, destroy() { this.destroyed = true; } }; resources.push(r); return r; },
    writeAlignedBuffer(_t, dstOff, _s, _sOff, len) {
      assert.equal(dstOff & 63, 0, "Unaligned GPU dstOffset");
      assert.equal(len & 63, 0, "Unaligned GPU writeBuffer byteLength");
      this.bytesUploaded += len;
    },
    dispatchComputeWorkgroups(n) { this.dispatches += n; },
    presentOffscreenSwapchain() { this.presents += 1; },
  };
}

const atlasCrc32 = (f32) => computeBytesCrc32(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));

// 2. Wire 690x20000px Long Vertical Webtoon Strip (6 x 157 = 942 CoW 64KB 128x128 pages = 60,288 16x16 WGSL subtiles!)
const sab = allocateSabSpscPointerRingBuffer(4096, false);
const producerRing = new SabSpscPointerRingView(sab);
const consumerRing = new SabSpscPointerRingView(sab);
const mainProducer = new StudioMainThreadPointerProducer(producerRing, 2);
const cowStore = new StudioCowTileSnapshotStore(1024, 256, true);
const opfsBuf = new Uint8Array(128 * 65_536);
const checkpointer = new StudioSqliteOpfsCowCheckpointer(
  "ep-wgsl-strip-01", "tab-leader",
  {
    writeAtOffset(off, src) { opfsBuf.set(src, off); return src.byteLength; },
    readAtOffset(off, dst) { dst.set(opfsBuf.subarray(off, off + dst.byteLength)); return dst.byteLength; },
    flush() {}, getSizeBytes: () => opfsBuf.byteLength,
  },
  new InWorkerSqliteCheckpointCatalog(), new MultiTabWebLockRegistry(),
);
const dualTransport = new StudioClientDualTransportAdapter(
  { sendBinary() {}, bufferedAmountBytes: () => 0 },
  (url) => ({ url, waitReady: () => Promise.resolve(), sendReliableStroke() {}, sendUnreliableDatagram() {}, reliableBacklogBytes: () => 0, closeSession() {} }),
  () => {}, () => {},
);
let hlcCounter = 0;
const stubWire = new Uint8Array([0x54, 0x53, 0x01, 0x01]);
const orchestrator = new StudioSpscWorkerInputOrchestrator(
  consumerRing, new StudioStylusEuroCatmullStabilizer(), cowStore, checkpointer, dualTransport,
  { nodeId: "seoul-artist", tick: (wallMs) => ({ wallMs, logical: ++hlcCounter, nodeId: "seoul-artist" }) },
  { encodeStroke: () => stubWire }, 1, 6,
);
const gpuPrimary = createMockGpuBackend("wgpu-seoul-01");
const dispatcher = new StudioWebGpuSpectralTileDispatcher(gpuPrimary, 768, 1536, 128);
const renderLoop = new StudioOffscreenWgslCowRenderLoop(
  orchestrator, dispatcher, 690, 20_000, { x: 0, y: 0, width: 690, height: 1280 }, 240,
);
const totalCanvasSubtiles = 6 * 157 * 64; // 60,288 16x16 WGSL subtiles

// 3. Verify 100% Idle Culling + Offscreen Viewport Deferred Culling + Scroll Flush
const cleanPaperCrc = atlasCrc32(dispatcher.atlasRgbaF32);
assert.equal(renderLoop.tickFrame(0).dispatchedWorkgroups, 0);

const offscreenLogicalTile = 144 * 6 + 1; // y = 18,432..18,560 px
const subtile45ByteOffset = ((5 * 16) * 128 + (4 * 16)) * 4;
cowStore.writeTileSubregion(orchestrator.currentCanvasBranchId, offscreenLogicalTile, subtile45ByteOffset, new Uint8Array([15, 70, 240, 255]), 4, 5);
const offscreenTick = renderLoop.tickFrame(4.167);
assert.equal(offscreenTick.dispatchedWorkgroups, 0);
assert.equal(offscreenTick.culledOffscreenTiles, 1);

renderLoop.setViewport({ x: 0, y: 18_432, width: 690, height: 1280 });
const scrollFlushTick = renderLoop.tickFrame(8.334);
assert.ok(scrollFlushTick.dispatchedWorkgroups >= 1);
assert.notEqual(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc);
renderLoop.setViewport({ x: 0, y: 0, width: 690, height: 1280 });
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc);

// 4. Verify Kubelka-Munk Blue + Yellow Subtractive OKLab Chroma Gain (> 3.0x over naive linear RGB average!)
const kmBlueYellowP3 = new Float32Array(3);
const bLin = [0.004, 0.040, 0.750];
const yLin = [0.910, 0.710, 0.005];
evaluateKubelkaMunk8DisplayP3Into(bLin[0], bLin[1], bLin[2], yLin[0], yLin[1], yLin[2], 0.5, 1.65, kmBlueYellowP3);
const naiveLin = [(bLin[0] + yLin[0]) * 0.5, (bLin[1] + yLin[1]) * 0.5, (bLin[2] + yLin[2]) * 0.5];
const toOklabChroma = (r, g, b) => {
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b);
  const m = Math.cbrt(0.21190350 * r + 0.68069955 * g + 0.10739696 * b);
  const s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.62997870 * b);
  return Math.hypot(1.9779985 * l - 2.4285922 * m + 0.45059371 * s, 0.02590404 * l + 0.78277177 * m - 0.80867577 * s);
};
const kmChroma = toOklabChroma(kmBlueYellowP3[0], kmBlueYellowP3[1], kmBlueYellowP3[2]);
const naiveChroma = toOklabChroma(naiveLin[0], naiveLin[1], naiveLin[2]);
const chromaGain = kmChroma / Math.max(1e-6, naiveChroma);
assert.ok(chromaGain > 3.0, `Expected > 3.0x Kubelka-Munk chroma gain, got ${chromaGain.toFixed(3)}x`);

// 5. Verify Palm-Rejection pointercancel Bit-Exact OffscreenCanvas Atlas VRAM Rollback in 1 Frame
mainProducer.setActiveToolParams(2, 0, 0x1034d8ff);
mainProducer.onPointerDown({ offsetX: 80, offsetY: 90, pressure: 0.85, tiltX: 6, tiltY: -4, timeStamp: 20, pointerId: 1 });
mainProducer.onPointerMove({ offsetX: 112, offsetY: 118, pressure: 0.9, tiltX: 6, tiltY: -4, timeStamp: 24, pointerId: 1 });
const midCancelTick = renderLoop.tickFrame(24.0);
assert.ok(midCancelTick.dispatchedWorkgroups > 0);
assert.notEqual(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc);

mainProducer.onPointerCancel({ offsetX: 112, offsetY: 118, pressure: 0, tiltX: 0, tiltY: 0, timeStamp: 28, pointerId: 1 });
const postCancelTick = renderLoop.tickFrame(28.167);
assert.ok(postCancelTick.dispatchedWorkgroups > 0);
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc, "OffscreenCanvas atlas must revert bit-identically on pointercancel");
assert.equal(cowStore.verifyZeroSlabLeakInvariant(), true);

// 6. Measure 240Hz Active-Stroke + WGSL Dispatch Steady-State Heap Churn (< 1.0 B/frame across 12,000 frames!)
const coalesced = Array.from({ length: 2 }, () => ({ offsetX: 0, offsetY: 0, pressure: 0.78, tiltX: 5, tiltY: -3, twist: 0, timeStamp: 0, pointerId: 1 }));
const predicted = [{ offsetX: 0, offsetY: 0, pressure: 0.78, tiltX: 5, tiltY: -3, twist: 0, timeStamp: 0, pointerId: 1 }];
const moveEv = { offsetX: 0, offsetY: 0, pressure: 0.78, tiltX: 5, tiltY: -3, twist: 0, timeStamp: 0, pointerId: 1, getCoalescedEvents: () => coalesced, getPredictedEvents: () => predicted };
const edgeEv = { offsetX: 60, offsetY: 60, pressure: 0.7, tiltX: 5, tiltY: -3, twist: 0, timeStamp: 100, pointerId: 1 };

function stepActiveRenderFrame(frameIdx) {
  const tBase = 100 + frameIdx * 4.1667;
  for (let c = 0; c < 2; c += 1) {
    coalesced[c].offsetX = 48 + ((frameIdx * 2 + c) % 580);
    coalesced[c].offsetY = 48 + (((frameIdx * 2 + c) * 3) % 1120);
    coalesced[c].timeStamp = tBase + c * 2.0833;
  }
  predicted[0].offsetX = coalesced[1].offsetX + 1.0;
  predicted[0].offsetY = coalesced[1].offsetY + 1.0;
  predicted[0].timeStamp = tBase + 4.1667;
  mainProducer.onPointerMove(moveEv);
  renderLoop.tickFrame(tBase + 4.1667, 1_765_640_000_000);
}

const readThreadCpu = typeof process.threadCpuUsage === "function"
  ? process.threadCpuUsage.bind(process)
  : process.cpuUsage.bind(process);
const elapsedThreadCpuMs = (start) => {
  const delta = readThreadCpu(start);
  return (delta.user + delta.system) / 1000.0;
};

function measure240HzRenderLoopHeapChurn() {
  mainProducer.onPointerDown(edgeEv);
  renderLoop.tickFrame(100, 1_765_640_000_000);
  for (let warm = 0; warm < 4000; warm += 1) stepActiveRenderFrame(warm);
  if (typeof global.gc === "function") { global.gc(); global.gc(); }
  renderLoop.resetTelemetry();
  const steadyCpu0 = readThreadCpu();
  const steadyWall0 = performance.now();
  const heap0 = process.memoryUsage().heapUsed;
  const measuredFrames = 12_000;
  for (let f = 0; f < measuredFrames; f += 1) stepActiveRenderFrame(4000 + f);
  const steadyWallMs = performance.now() - steadyWall0;
  const steadyCpuMs = elapsedThreadCpuMs(steadyCpu0);
  if (typeof global.gc === "function") { global.gc(); global.gc(); }
  const heapDelta = Math.max(0, process.memoryUsage().heapUsed - heap0);
  edgeEv.offsetX = coalesced[1].offsetX;
  edgeEv.offsetY = coalesced[1].offsetY;
  edgeEv.timeStamp = 100 + 16_005 * 4.1667;
  mainProducer.onPointerUp(edgeEv);
  const upCpu0 = readThreadCpu();
  const upWall0 = performance.now();
  renderLoop.tickFrame(edgeEv.timeStamp, 1_765_640_050_000);
  const upWallMs = performance.now() - upWall0;
  const upCpuMs = elapsedThreadCpuMs(upCpu0);
  return {
    bytesPerFrame: heapDelta / measuredFrames,
    measuredFrames, steadyWallMs, steadyCpuMs, upWallMs, upCpuMs,
    steadyTel: renderLoop.getTelemetrySnapshot(),
  };
}

const steadyMetrics = measure240HzRenderLoopHeapChurn();
const bytesPerActiveRenderFrame = steadyMetrics.bytesPerFrame;
assert.ok(bytesPerActiveRenderFrame < 1.0, `Expected < 1.0 B/frame at 240Hz, got ${bytesPerActiveRenderFrame.toFixed(4)}`);
assert.ok(steadyMetrics.steadyTel.p99FrameMs <= 1.5, `Steady 240Hz p99 ${steadyMetrics.steadyTel.p99FrameMs.toFixed(4)}ms exceeded 1.50ms budget`);
assert.ok(steadyMetrics.steadyCpuMs / steadyMetrics.measuredFrames <= 0.5, `Steady CPU avg ${(steadyMetrics.steadyCpuMs / steadyMetrics.measuredFrames).toFixed(4)}ms exceeded 0.5ms`);
assert.ok(steadyMetrics.upCpuMs <= 16.67, `pointerup CPU ${steadyMetrics.upCpuMs.toFixed(3)}ms exceeded 16.67ms`);

// 7. Verify WebGPU device.lost Progressive Budgeted VRAM Rehydration & 100% Old Resource Destruction
const committedAtlasCrc = atlasCrc32(dispatcher.atlasRgbaF32);
const gpuRecovered = createMockGpuBackend("wgpu-seoul-02");
const rehydratedCount = renderLoop.recoverFromDeviceLoss(gpuRecovered);
assert.ok(rehydratedCount > 0);
assert.equal(gpuPrimary.resources.every((r) => r.destroyed), true, "All lost-device GPU handles must be destroyed");

let recoveryFrames = 0;
let recoveryWorkgroups = 0;
let recoveryWallMs = 0;
let recoveryCpuMs = 0;
let maxRecoveryCpuMs = 0;
do {
  const rCpu0 = readThreadCpu();
  const rWall0 = performance.now();
  const tick = renderLoop.tickFrame(99_999 + recoveryFrames * 4.1667, 1_765_640_060_000);
  recoveryWallMs += performance.now() - rWall0;
  const rCpu = elapsedThreadCpuMs(rCpu0);
  recoveryCpuMs += rCpu;
  if (rCpu > maxRecoveryCpuMs) maxRecoveryCpuMs = rCpu;
  recoveryWorkgroups += tick.dispatchedWorkgroups;
  recoveryFrames += 1;
} while ((renderLoop.hasPendingLiveGpuDirtyWork() || renderLoop.hasPendingBackgroundOpfsWork()) && recoveryFrames < 48);

assert.ok(recoveryWorkgroups > 0);
assert.ok(maxRecoveryCpuMs <= 16.67, `Recovery step CPU ${maxRecoveryCpuMs.toFixed(3)}ms exceeded 16.67ms`);
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), committedAtlasCrc, "Recovered GPU atlas must match pre-loss CoW CRC32");

const hudSnap = {
  signalSeq: 0, cursorX: 0, cursorY: 0, pressure: 0, tiltAzimuthRad: 0,
  activeLod: 0, transportModeCode: 0, saveStatusCode: 0,
  gpuDispatchedWorkgroups: 0, gpuCulledOffscreenTiles: 0, gpuFrameDurationMicros: 0,
};
assert.equal(producerRing.pullZeroVdomHudIfChanged(0, hudSnap), true);
assert.ok(hudSnap.gpuDispatchedWorkgroups > 0);

const tel = renderLoop.getTelemetrySnapshot();
const postWarmupWallMs = steadyMetrics.steadyWallMs + steadyMetrics.upWallMs + recoveryWallMs;
const postWarmupCpuMs = steadyMetrics.steadyCpuMs + steadyMetrics.upCpuMs + recoveryCpuMs;
const hostPreemptedMs = Math.max(0, postWarmupWallMs - postWarmupCpuMs);
const maxAllowedHostPreemptJank = Math.min(
  Math.max(2, Math.ceil(tel.totalFramesTicked * 0.001)),
  Math.floor((hostPreemptedMs + 1.5) / 16.67),
);
assert.ok(
  tel.severeJankFramesOver16Ms <= maxAllowedHostPreemptJank,
  `Post-warmup severe jank ${tel.severeJankFramesOver16Ms} exceeded host-preemption bound ${maxAllowedHostPreemptJank} (wall=${postWarmupWallMs.toFixed(1)}ms, threadCpu=${postWarmupCpuMs.toFixed(1)}ms)`,
);

const avgWorkgroupsPerActiveFrame = tel.totalWorkgroupsDispatched / Math.max(1, tel.activeDispatchedFrames);
const stripSubtileCullingRatioPct = ((totalCanvasSubtiles - avgWorkgroupsPerActiveFrame) / totalCanvasSubtiles) * 100.0;

dispatcher.dispose();
assert.equal(dispatcher.activeGpuResourceCount, 0);
assert.equal(cowStore.verifyZeroSlabLeakInvariant(), true);

console.log(JSON.stringify({
  status: "CERTIFIED_OFFSCREEN_WGSL_COW_RENDER_LOOP_PASS",
  staticAudit,
  spectralAndCullingFidelity: {
    canvasDimensionsPx: "690x20000",
    totalStrip16x16Subtiles: totalCanvasSubtiles,
    avgDispatchedWorkgroupsPer240HzFrame: Number(avgWorkgroupsPerActiveFrame.toFixed(2)),
    subtileCullingEfficiencyPct: Number(stripSubtileCullingRatioPct.toFixed(4)),
    kubelkaMunkBlueYellowChromaGain: Number(chromaGain.toFixed(3)),
    offscreenScrollDeferredFlushVerified: true,
    palmRejectionGpuVramBitExactRollback: true,
    deviceLossCrcParityAndZeroGpuLeak: true,
    deviceLossProgressiveFrames: recoveryFrames,
    maxRecoveryStepCpuMs: Number(maxRecoveryCpuMs.toFixed(4)),
  },
  zeroAllocation240HzTelemetry: {
    totalFramesTicked: tel.totalFramesTicked,
    activeDispatchedFrames: tel.activeDispatchedFrames,
    steadyStateBytesPer240HzFrame: Number(bytesPerActiveRenderFrame.toFixed(4)),
    avgSteadyCpuMsPerFrame: Number((steadyMetrics.steadyCpuMs / steadyMetrics.measuredFrames).toFixed(4)),
    steadyP50FrameDurationMs: Number(steadyMetrics.steadyTel.p50FrameMs.toFixed(4)),
    steadyP99FrameDurationMs: Number(steadyMetrics.steadyTel.p99FrameMs.toFixed(4)),
    p50FrameDurationMs: Number(tel.p50FrameMs.toFixed(4)),
    p99FrameDurationMs: Number(tel.p99FrameMs.toFixed(4)),
    severeJankFramesOver16Ms: tel.severeJankFramesOver16Ms,
    hostPreemptedMs: Number(hostPreemptedMs.toFixed(2)),
    destroyedGpuHandlesTotal: dispatcher.totalDestroyedResourceCount,
    leakedGpuHandles: dispatcher.activeGpuResourceCount,
    zeroCowSlabLeakVerified: cowStore.verifyZeroSlabLeakInvariant(),
  },
}, null, 2));
} finally {
  fs.rmSync(TMP_ESM_DIR, { recursive: true, force: true });
}
