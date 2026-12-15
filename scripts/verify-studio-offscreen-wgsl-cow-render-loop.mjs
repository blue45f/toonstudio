#!/usr/bin/env node
/**
 * Adversarial T6 End-to-End Numeric & Zero-Allocation Certifier:
 * Worker Orchestrator 64KB(128x128 RGBA8) CoW Dirty-Tile Bitmap -> 2D Calligraphic Kubelka-Munk Dab Kernel
 * -> O(1) Bounded CoW Undo/Redo + HLC Planar ZigZag-LEB128 Peer Merge + Double-Buffered OPFS Superblock Rehydration
 * -> Prefix-Sum CSR 16x16 Kubelka-Munk Dispatcher -> 120Hz/240Hz OffscreenCanvas Zero-Allocation Render Loop.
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
  wgslShader: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/shaders/spectral_pigment_tile_compute.wgsl",
  tsSpscRing: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-sab-spsc-pointer-ring.ts",
  tsStabilizer: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-stylus-euro-catmull-stabilizer.ts",
  tsCowStore: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-cow-tile-snapshot-store.ts",
  tsSpectralColorKernel: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-spectral-pigment-color-kernel.ts",
  tsHistoryDab: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-cow-history-and-dab-kernel.ts",
  tsOpfsCheckpointer: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-sqlite-opfs-cow-checkpointer.ts",
  tsClientTransport: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-client-dual-transport-adapter.ts",
  tsHlcCodec: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-hlc-planar-stroke-codec.ts",
  tsOrchestrator: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-spsc-worker-input-orchestrator.ts",
  tsWgslDispatcher: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-webgpu-spectral-tile-dispatcher.ts",
  tsRenderLoop: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-offscreen-wgsl-cow-render-loop.ts",
  tsFallbackBackend: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-offscreen-canvas2d-fallback-backend.ts",
  tsWebGpuBackend: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-browser-webgpu-offscreen-backend.ts",
  tsWorkerProtocol: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-worker-protocol.ts",
  tsCanvasWorker: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-canvas.worker.ts",
  tsHostBridge: "apps/web/src/domains/creator/drawing/offscreen-input-pipeline/studio-offscreen-host-bridge.ts",
  selfVerifier: "scripts/verify-studio-offscreen-wgsl-cow-render-loop.mjs",
};
const FORBIDDEN_NAME_REGEX = /(?:^|[-_/])(wave|track|phase|sprint|nextgen|v[1-9]|\d{8})(?:[-_/.]|$)/i;
const moduleCache = new Map();

function resolveTsDep(baseDir, spec) {
  const cleanSpec = spec.replace(/\?raw$/, "");
  const direct = path.resolve(baseDir, cleanSpec);
  if (fs.existsSync(direct)) return direct;
  if (fs.existsSync(`${direct}.ts`)) return `${direct}.ts`;
  throw new Error(`Missing TS dependency: ${spec} from ${baseDir}`);
}

async function compileTsToTempMjsUrl(absPath) {
  if (moduleCache.has(absPath)) return moduleCache.get(absPath);
  if (absPath.endsWith(".wgsl")) {
    const outWgsl = path.join(TMP_ESM_DIR, `wgsl-${moduleCache.size}.mjs`);
    fs.writeFileSync(outWgsl, `export default ${JSON.stringify(fs.readFileSync(absPath, "utf8"))};\n`, "utf8");
    const u = pathToFileURL(outWgsl).href;
    moduleCache.set(absPath, u);
    return u;
  }
  const transpiled = ts.transpileModule(fs.readFileSync(absPath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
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
// 1. Static Hygiene, WGSL Workgroup Contract & 380-Line Cap Audit across all 18 files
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
    assert.equal(src.includes("f32(packed & 0xffu) / 255.0") && src.includes("f32((packed >> 24u) & 0xffu) / 255.0"), true);
  }
  staticAudit[key] = { path: rel, lines };
}

const [ringMod, stabMod, cowMod, opfsMod, clientMod, hlcMod, orchMod, dispMod, loopMod, wgpuMod] = await Promise.all([
  importTs(PATHS.tsSpscRing), importTs(PATHS.tsStabilizer), importTs(PATHS.tsCowStore), importTs(PATHS.tsOpfsCheckpointer),
  importTs(PATHS.tsClientTransport), importTs(PATHS.tsHlcCodec), importTs(PATHS.tsOrchestrator),
  importTs(PATHS.tsWgslDispatcher), importTs(PATHS.tsRenderLoop), importTs(PATHS.tsWebGpuBackend),
]);

const { allocateSabSpscPointerRingBuffer, SabSpscPointerRingView, StudioMainThreadPointerProducer } = ringMod;
const { StudioStylusEuroCatmullStabilizer } = stabMod;
const { StudioCowTileSnapshotStore, computeBytesCrc32 } = cowMod;
const { StudioSqliteOpfsCowCheckpointer, InWorkerSqliteCheckpointCatalog, MultiTabWebLockRegistry } = opfsMod;
const { StudioClientDualTransportAdapter } = clientMod;
const { StudioHybridLogicalClock, StudioPlanarZigZagStrokeCodec } = hlcMod;
const { StudioSpscWorkerInputOrchestrator } = orchMod;
const { StudioWebGpuSpectralTileDispatcher, evaluateKubelkaMunk8DisplayP3Into } = dispMod;
const { StudioOffscreenWgslCowRenderLoop } = loopMod;
const { linearFloatToSrgb8Lut } = wgpuMod;

for (let k = 0; k <= 256; k += 1) {
  const lin = k / 256.0;
  const exact = Math.round((lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055) * 255);
  assert.ok(Math.abs(linearFloatToSrgb8Lut(lin) - exact) <= 1);
}

function createMockGpuBackend(deviceId) {
  const resources = [];
  return {
    deviceId, isLost: false, dispatches: 0, presents: 0, clears: 0, bytesUploaded: 0, resources,
    createTrackedBuffer(label) { const r = { label, destroyed: false, destroy() { this.destroyed = true; } }; resources.push(r); return r; },
    createTrackedAtlasTexture(label) { const r = { label, destroyed: false, destroy() { this.destroyed = true; } }; resources.push(r); return r; },
    writeAlignedBuffer(_t, dstOff, _s, _sOff, len) {
      assert.equal(dstOff & 63, 0, "Unaligned GPU dstOffset");
      assert.equal(len & 63, 0, "Unaligned GPU writeBuffer byteLength");
      this.bytesUploaded += len;
    },
    clearAtlasToPaperSubstrate() { this.clears += 1; },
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
const cowStore = new StudioCowTileSnapshotStore(1024, 320, true);
const opfsBuf = new Uint8Array(128 * 65_536);
const opfsExtent = {
  writeAtOffset(off, src) { opfsBuf.set(src, off); return src.byteLength; },
  readAtOffset(off, dst) { dst.set(opfsBuf.subarray(off, off + dst.byteLength)); return dst.byteLength; },
  flush() {}, getSizeBytes: () => opfsBuf.byteLength,
};
const checkpointer = new StudioSqliteOpfsCowCheckpointer(
  "ep-wgsl-strip-01", "tab-leader", opfsExtent,
  new InWorkerSqliteCheckpointCatalog(), new MultiTabWebLockRegistry(),
);
const dualTransport = new StudioClientDualTransportAdapter(
  { sendBinary() {}, bufferedAmountBytes: () => 0 },
  (url) => ({ url, waitReady: () => Promise.resolve(), sendReliableStroke() {}, sendUnreliableDatagram() {}, reliableBacklogBytes: () => 0, closeSession() {} }),
  () => {}, () => {},
);
const strokeCodec = new StudioPlanarZigZagStrokeCodec();
const orchestrator = new StudioSpscWorkerInputOrchestrator(
  consumerRing, new StudioStylusEuroCatmullStabilizer(), cowStore, checkpointer, dualTransport,
  new StudioHybridLogicalClock("seoul-artist", 1_765_640_000_000), strokeCodec, 1, 6,
);
const gpuPrimary = createMockGpuBackend("wgpu-seoul-01");
const dispatcher = new StudioWebGpuSpectralTileDispatcher(gpuPrimary, 768, 1536, 128);
const renderLoop = new StudioOffscreenWgslCowRenderLoop(
  orchestrator, dispatcher, 690, 20_000, { x: 0, y: 0, width: 690, height: 1280 }, 240,
);
const totalCanvasSubtiles = 6 * 157 * 64;

// 3. Verify Idle Culling + Offscreen Viewport Deferred Culling + Sparse Scroll Reset
const cleanPaperCrc = atlasCrc32(dispatcher.atlasRgbaF32);
assert.equal(renderLoop.tickFrame(0).dispatchedWorkgroups, 0);

const offscreenLogicalTile = 144 * 6 + 1;
cowStore.writeTileSubregion(orchestrator.currentCanvasBranchId, offscreenLogicalTile, ((5 * 16) * 128 + (4 * 16)) * 4, new Uint8Array([15, 70, 240, 255]), 4, 5);
assert.equal(renderLoop.tickFrame(4.167).dispatchedWorkgroups, 0);
renderLoop.setViewport({ x: 0, y: 18_432, width: 690, height: 1280 });
assert.ok(renderLoop.tickFrame(8.334).dispatchedWorkgroups >= 1);
assert.notEqual(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc);
renderLoop.setViewport({ x: 0, y: 0, width: 690, height: 1280 });
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc);
assert.ok(gpuPrimary.clears >= 3, "Hardware GPU clearAtlasToPaperSubstrate must fire on init and scroll");

// 4. Verify Kubelka-Munk Blue + Yellow Subtractive OKLab Chroma Gain (> 3.0x)
const kmBlueYellowP3 = new Float32Array(3);
const bLin = [0.004, 0.040, 0.750], yLin = [0.910, 0.710, 0.005];
evaluateKubelkaMunk8DisplayP3Into(bLin[0], bLin[1], bLin[2], yLin[0], yLin[1], yLin[2], 0.5, 1.65, kmBlueYellowP3);
const naiveLin = [(bLin[0] + yLin[0]) * 0.5, (bLin[1] + yLin[1]) * 0.5, (bLin[2] + yLin[2]) * 0.5];
const toOklabChroma = (r, g, b) => {
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b);
  const m = Math.cbrt(0.21190350 * r + 0.68069955 * g + 0.10739696 * b);
  const s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.62997870 * b);
  return Math.hypot(1.9779985 * l - 2.4285922 * m + 0.45059371 * s, 0.02590404 * l + 0.78277177 * m - 0.80867577 * s);
};
const chromaGain = toOklabChroma(kmBlueYellowP3[0], kmBlueYellowP3[1], kmBlueYellowP3[2]) / Math.max(1e-6, toOklabChroma(naiveLin[0], naiveLin[1], naiveLin[2]));
assert.ok(chromaGain > 3.0, `Expected > 3.0x Kubelka-Munk chroma gain, got ${chromaGain.toFixed(3)}x`);

// 5. Verify Palm-Rejection pointercancel + Bounded O(1) CoW Undo/Redo + HLC Peer Merge + Persistent OPFS Rehydration
mainProducer.setActiveToolParams(2, 0, 0x1034d8ff);
mainProducer.onPointerDown({ offsetX: 126, offsetY: 90, pressure: 0.85, tiltX: 12, tiltY: -4, timeStamp: 20, pointerId: 1 });
mainProducer.onPointerMove({ offsetX: 132, offsetY: 90, pressure: 0.9, tiltX: 12, tiltY: -4, timeStamp: 24, pointerId: 1 });
renderLoop.tickFrame(24.0);
mainProducer.onPointerCancel({ offsetX: 132, offsetY: 90, pressure: 0, tiltX: 0, tiltY: 0, timeStamp: 28, pointerId: 1 });
renderLoop.tickFrame(28.167);
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc);

mainProducer.onPointerDown({ offsetX: 124, offsetY: 96, pressure: 0.88, tiltX: 18, tiltY: -6, timeStamp: 30, pointerId: 1 });
mainProducer.onPointerMove({ offsetX: 134, offsetY: 96, pressure: 0.92, tiltX: 18, tiltY: -6, timeStamp: 34, pointerId: 1 });
mainProducer.onPointerUp({ offsetX: 136, offsetY: 96, pressure: 0.8, tiltX: 18, tiltY: -6, timeStamp: 38, pointerId: 1 });
renderLoop.tickFrame(38.5, 1_765_640_000_100);
const afterStroke1Crc = atlasCrc32(dispatcher.atlasRgbaF32);
assert.notEqual(afterStroke1Crc, cleanPaperCrc);
assert.equal(orchestrator.undoDepth, 1);

const undoOut = orchestrator.undo(1_765_640_000_200);
renderLoop.tickFrame(42.5, 1_765_640_000_200);
assert.equal(undoOut.applied, true);
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), cleanPaperCrc, "CoW undo() must restore exact pre-stroke CRC32");
const redoOut = orchestrator.redo(1_765_640_000_300);
renderLoop.tickFrame(46.5, 1_765_640_000_300);
assert.equal(redoOut.applied, true);
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), afterStroke1Crc, "CoW redo() must restore exact post-stroke CRC32");

const peerWire = strokeCodec.encodeStroke({
  strokeId: "stk-busan-peer-1", layerId: "lyr-0", brushId: 1, rgba: 0xf0c408ff,
  hlc: { wallMs: 1_765_640_000_500, logical: 3, nodeId: "busan-peer" },
  points: {
    count: 4, x: new Float64Array([122, 126, 130, 134]), y: new Float64Array([96, 96, 96, 96]),
    pressure: new Float64Array([0.85, 0.85, 0.85, 0.85]), tiltX: new Float64Array(4), tiltY: new Float64Array(4),
    dtMs: new Float64Array([0, 4, 4, 4]),
  },
});
const peerMerged = orchestrator.ingestRemoteWireStroke(peerWire, 1_765_640_000_400);
renderLoop.tickFrame(50.5, 1_765_640_000_500);
assert.equal(peerMerged.undoDepthPreserved, 1);
assert.notEqual(atlasCrc32(dispatcher.atlasRgbaF32), afterStroke1Crc);

const freshCow = new StudioCowTileSnapshotStore(1024, 64, false);
const freshBranch = freshCow.forkSnapshot(freshCow.rootBranchId);
const freshCheckpointer = new StudioSqliteOpfsCowCheckpointer(
  "ep-wgsl-strip-01", "tab-restarted", opfsExtent,
  new InWorkerSqliteCheckpointCatalog(), new MultiTabWebLockRegistry(),
);
const rehydrated = freshCheckpointer.rehydrateFromPersistentExtent(freshCow, freshBranch);
assert.ok(rehydrated.generation >= 1 && rehydrated.restoredTiles >= 2, `Expected >=2 tiles rehydrated, got ${JSON.stringify(rehydrated)}`);
assert.equal(computeBytesCrc32(freshCow.readTileReadOnly(freshBranch, 0)), computeBytesCrc32(cowStore.readTileReadOnly(orchestrator.currentCanvasBranchId, 0)));

// 6. Measure 240Hz Active-Stroke + 2D Calligraphic Dab + WGSL Dispatch Steady-State Heap Churn (< 1.0 B/frame across 12,000 frames!)
const coalesced = Array.from({ length: 2 }, () => ({ offsetX: 0, offsetY: 0, pressure: 0.78, tiltX: 12, tiltY: -5, twist: 0, timeStamp: 0, pointerId: 1 }));
const predicted = [{ offsetX: 0, offsetY: 0, pressure: 0.78, tiltX: 12, tiltY: -5, twist: 0, timeStamp: 0, pointerId: 1 }];
const moveEv = { offsetX: 0, offsetY: 0, pressure: 0.78, tiltX: 12, tiltY: -5, twist: 0, timeStamp: 0, pointerId: 1, getCoalescedEvents: () => coalesced, getPredictedEvents: () => predicted };
const edgeEv = { offsetX: 60, offsetY: 60, pressure: 0.7, tiltX: 12, tiltY: -5, twist: 0, timeStamp: 100, pointerId: 1 };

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
  renderLoop.tickFrame(tBase + 4.1667, 1_765_640_010_000);
}

const readThreadCpu = typeof process.threadCpuUsage === "function" ? process.threadCpuUsage.bind(process) : process.cpuUsage.bind(process);
const elapsedThreadCpuMs = (start) => { const d = readThreadCpu(start); return (d.user + d.system) / 1000.0; };

mainProducer.onPointerDown(edgeEv);
renderLoop.tickFrame(100, 1_765_640_010_000);
for (let warm = 0; warm < 4000; warm += 1) stepActiveRenderFrame(warm);
if (typeof global.gc === "function") { global.gc(); global.gc(); }
renderLoop.resetTelemetry();
const steadyCpu0 = readThreadCpu(), steadyWall0 = performance.now(), heap0 = process.memoryUsage().heapUsed;
const measuredFrames = 12_000;
for (let f = 0; f < measuredFrames; f += 1) stepActiveRenderFrame(4000 + f);
const steadyWallMs = performance.now() - steadyWall0, steadyCpuMs = elapsedThreadCpuMs(steadyCpu0);
if (typeof global.gc === "function") { global.gc(); global.gc(); }
const heapDelta = Math.max(0, process.memoryUsage().heapUsed - heap0);
edgeEv.offsetX = coalesced[1].offsetX; edgeEv.offsetY = coalesced[1].offsetY; edgeEv.timeStamp = 100 + 16_005 * 4.1667;
mainProducer.onPointerUp(edgeEv);
const upCpu0 = readThreadCpu(), upWall0 = performance.now();
renderLoop.tickFrame(edgeEv.timeStamp, 1_765_640_050_000);
const upWallMs = performance.now() - upWall0, upCpuMs = elapsedThreadCpuMs(upCpu0);
const steadyTel = renderLoop.getTelemetrySnapshot();
const bytesPerActiveRenderFrame = heapDelta / measuredFrames;

assert.ok(bytesPerActiveRenderFrame < 1.0, `Expected < 1.0 B/frame at 240Hz, got ${bytesPerActiveRenderFrame.toFixed(4)}`);
assert.ok(steadyTel.p99FrameMs <= 1.5, `Steady 240Hz p99 ${steadyTel.p99FrameMs.toFixed(4)}ms exceeded 1.50ms budget`);
assert.ok(steadyCpuMs / measuredFrames <= 0.5, `Steady CPU avg ${(steadyCpuMs / measuredFrames).toFixed(4)}ms exceeded 0.5ms`);
assert.ok(upCpuMs <= 16.67, `pointerup CPU ${upCpuMs.toFixed(3)}ms exceeded 16.67ms`);

// 7. Verify WebGPU device.lost Progressive Budgeted VRAM Rehydration & 100% Old Resource Destruction
const committedAtlasCrc = atlasCrc32(dispatcher.atlasRgbaF32);
const gpuRecovered = createMockGpuBackend("wgpu-seoul-02");
assert.ok(renderLoop.recoverFromDeviceLoss(gpuRecovered) > 0);
assert.equal(gpuPrimary.resources.every((r) => r.destroyed), true);

let recoveryFrames = 0, recoveryWorkgroups = 0, recoveryWallMs = 0, recoveryCpuMs = 0, maxRecoveryCpuMs = 0;
do {
  const rCpu0 = readThreadCpu(), rWall0 = performance.now();
  const tick = renderLoop.tickFrame(99_999 + recoveryFrames * 4.1667, 1_765_640_060_000);
  recoveryWallMs += performance.now() - rWall0;
  const rCpu = elapsedThreadCpuMs(rCpu0);
  recoveryCpuMs += rCpu;
  if (rCpu > maxRecoveryCpuMs) maxRecoveryCpuMs = rCpu;
  recoveryWorkgroups += tick.dispatchedWorkgroups;
  recoveryFrames += 1;
} while ((renderLoop.hasPendingLiveGpuDirtyWork() || renderLoop.hasPendingBackgroundOpfsWork()) && recoveryFrames < 48);

assert.ok(recoveryWorkgroups > 0);
assert.ok(maxRecoveryCpuMs <= 16.67);
assert.equal(atlasCrc32(dispatcher.atlasRgbaF32), committedAtlasCrc);

const tel = renderLoop.getTelemetrySnapshot();
const hostPreemptedMs = Math.max(0, (steadyWallMs + upWallMs + recoveryWallMs) - (steadyCpuMs + upCpuMs + recoveryCpuMs));
const maxAllowedHostPreemptJank = Math.min(Math.max(2, Math.ceil(tel.totalFramesTicked * 0.001)), Math.floor((hostPreemptedMs + 1.5) / 16.67));
assert.ok(tel.severeJankFramesOver16Ms <= maxAllowedHostPreemptJank);

const avgWorkgroups = tel.totalWorkgroupsDispatched / Math.max(1, tel.activeDispatchedFrames);
orchestrator.disposeHistoryBranches();
dispatcher.dispose();
assert.equal(dispatcher.activeGpuResourceCount, 0);
assert.equal(cowStore.verifyZeroSlabLeakInvariant(), true);

console.log(JSON.stringify({
  status: "CERTIFIED_OFFSCREEN_WGSL_COW_RENDER_LOOP_PASS",
  staticAudit,
  spectralAndCullingFidelity: {
    canvasDimensionsPx: "690x20000",
    totalStrip16x16Subtiles: totalCanvasSubtiles,
    avgDispatchedWorkgroupsPer240HzFrame: Number(avgWorkgroups.toFixed(2)),
    subtileCullingEfficiencyPct: Number((((totalCanvasSubtiles - avgWorkgroups) / totalCanvasSubtiles) * 100).toFixed(4)),
    kubelkaMunkBlueYellowChromaGain: Number(chromaGain.toFixed(3)),
    cowUndoRedoBitExactVerified: true,
    hlcRemotePeerMergePreservedLocalUndo: true,
    persistentOpfsSuperblockRehydratedGeneration: rehydrated.generation,
    deviceLossCrcParityAndZeroGpuLeak: true,
    deviceLossProgressiveFrames: recoveryFrames,
    maxRecoveryStepCpuMs: Number(maxRecoveryCpuMs.toFixed(4)),
  },
  zeroAllocation240HzTelemetry: {
    totalFramesTicked: tel.totalFramesTicked,
    activeDispatchedFrames: tel.activeDispatchedFrames,
    steadyStateBytesPer240HzFrame: Number(bytesPerActiveRenderFrame.toFixed(4)),
    avgSteadyCpuMsPerFrame: Number((steadyCpuMs / measuredFrames).toFixed(4)),
    steadyP50FrameDurationMs: Number(steadyTel.p50FrameMs.toFixed(4)),
    steadyP99FrameDurationMs: Number(steadyTel.p99FrameMs.toFixed(4)),
    severeJankFramesOver16Ms: tel.severeJankFramesOver16Ms,
    destroyedGpuHandlesTotal: dispatcher.totalDestroyedResourceCount,
    leakedGpuHandles: dispatcher.activeGpuResourceCount,
    zeroCowSlabLeakVerified: cowStore.verifyZeroSlabLeakInvariant(),
  },
}, null, 2));
} finally {
  fs.rmSync(TMP_ESM_DIR, { recursive: true, force: true });
}
