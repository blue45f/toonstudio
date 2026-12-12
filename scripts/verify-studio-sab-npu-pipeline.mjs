#!/usr/bin/env node
/**
 * Multi-threaded `worker_threads` verification suite for Layer A:
 * `StudioSabAtomicRingBuffer`, `StudioZeroCopyTransportChannel`, and `StudioBrowserNpuAccelerator`.
 */

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

import {
  StudioBrowserNpuAccelerator,
} from "../apps/web/src/domains/creator/sab-npu-pipeline/studio-browser-npu-accelerator.ts";
import {
  StudioSabAtomicRingBuffer,
  StudioZeroCopyTransportChannel,
} from "../apps/web/src/domains/creator/sab-npu-pipeline/studio-sab-atomic-ring-buffer.ts";

function mixRollingDigest(digest, seq, checksum) {
  let acc = (digest ^ Math.imul(seq + 1, 0x9e3779b1)) >>> 0;
  acc = Math.imul(acc ^ checksum, 0x85ebca6b) >>> 0;
  return acc;
}

async function runConsumerWorker(sharedSab, expectedFrames) {
  const ring = StudioSabAtomicRingBuffer.attach(sharedSab);
  let consumed = 0;
  let rollingDigest = 0x12345678;

  while (consumed < expectedFrames) {
    let drainedInSpin = 0;
    while (consumed < expectedFrames) {
      const hit = ring.tryConsumeNextFrame((frame) => {
        assert.equal(frame.zeroCopyShared, true);
        assert.equal(frame.sequenceId, consumed);
        const expectedLen = (consumed % 61) + 8;
        assert.equal(frame.payload.byteLength, expectedLen);
        assert.equal(frame.payload[0], consumed & 0xff);
        assert.equal(frame.payload[expectedLen - 1], (consumed * 7 + 3) & 0xff);
        rollingDigest = mixRollingDigest(rollingDigest, frame.sequenceId, frame.checksumFnv1a);
        return true;
      });
      if (!hit) break;
      consumed += 1;
      drainedInSpin += 1;
    }
    if (consumed < expectedFrames && drainedInSpin === 0) {
      await ring.waitForFrameAsync(2);
    }
  }

  parentPort.postMessage({
    consumed,
    rollingDigest: rollingDigest >>> 0,
  });
}

async function runMainVerification() {
  const totalFrames = 60_000;
  const ringCapacityBytes = 262_144;
  const ring = StudioSabAtomicRingBuffer.create(ringCapacityBytes);

  const workerPromise = new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: {
        sharedSab: ring.sharedBuffer,
        expectedFrames: totalFrames,
      },
      execArgv: ["--import", "tsx"],
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code !== 0) {
        reject(new Error(`SAB consumer worker exited with code ${code}`));
      }
    });
  });

  const kinds = [
    "stylus-stroke",
    "canvas-dirty-tile",
    "crdt-delta",
    "npu-tensor",
    "story-embedding",
  ];

  let producerDigest = 0x12345678;
  let totalPayloadBytes = 0;
  const scratchPayloads = Array.from({ length: 61 }, (_, idx) => new Uint8Array(idx + 8));

  const t0 = performance.now();
  for (let seq = 0; seq < totalFrames; seq += 1) {
    const lenIdx = seq % 61;
    const payload = scratchPayloads[lenIdx];
    payload[0] = seq & 0xff;
    payload[payload.byteLength - 1] = (seq * 7 + 3) & 0xff;
    const kind = kinds[seq % kinds.length];

    while (!ring.tryWriteFrame(kind, payload, seq, 1, false)) {
      await new Promise((r) => setImmediate(r));
    }

    let fnv = 0x811c9dc5;
    for (let i = 0; i < payload.byteLength; i += 1) {
      fnv ^= payload[i];
      fnv = Math.imul(fnv, 0x01000193) >>> 0;
    }
    producerDigest = mixRollingDigest(producerDigest, seq, fnv >>> 0);
    totalPayloadBytes += payload.byteLength;
  }

  const consumerResult = await workerPromise;
  const sabElapsedMs = performance.now() - t0;

  assert.equal(consumerResult.consumed, totalFrames);
  assert.equal(consumerResult.rollingDigest, producerDigest >>> 0);
  assert.equal(ring.telemetry().usedBytes, 0);
  assert.equal(ring.telemetry().droppedFrames, 0);

  const transferredEnvelopes = [];
  const mockPort = {
    onmessage: null,
    postMessage(envelope, transferList) {
      assert.equal(transferList.length, 1);
      transferredEnvelopes.push(envelope);
      if (this.onmessage) {
        this.onmessage({ data: envelope });
      }
    },
  };

  const fallbackChannel = new StudioZeroCopyTransportChannel({
    crossOriginIsolated: false,
    fallbackPort: mockPort,
  });
  assert.equal(fallbackChannel.mode, "transferable-array-buffer");
  assert.equal(fallbackChannel.sharedRingBuffer, null);

  const rawSample = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
  assert.equal(fallbackChannel.sendFrame("stylus-stroke", rawSample, 77, 2), true);
  assert.equal(transferredEnvelopes.length, 1);
  assert.equal(transferredEnvelopes[0].detachedBuffer, rawSample.buffer);

  const fallbackRead = fallbackChannel.consumeNextFrame((frame) => ({
    zeroCopyShared: frame.zeroCopyShared,
    seq: frame.sequenceId,
    sum: frame.payload.reduce((a, b) => a + b, 0),
  }));
  assert.deepEqual(fallbackRead, {
    zeroCopyShared: false,
    seq: 77,
    sum: 360,
  });

  const webnnAccel = await StudioBrowserNpuAccelerator.create({
    ml: {
      async createContext(opts) {
        assert.equal(opts?.deviceType, "npu");
        return { deviceType: "npu" };
      },
    },
  });
  assert.equal(webnnAccel.tier, "webnn-npu");

  const webgpuAccel = await StudioBrowserNpuAccelerator.create({
    ml: {
      async createContext() {
        throw new Error("NPU unavailable");
      },
    },
    gpu: {
      async requestAdapter() {
        return {
          async requestDevice() {
            return { destroy() {} };
          },
        };
      },
    },
  });
  assert.equal(webgpuAccel.tier, "webgpu-compute");

  const wasmAccel = await StudioBrowserNpuAccelerator.create({});
  assert.equal(wasmAccel.tier, "wasm64-simd");

  const width = 16;
  const height = 16;
  const syntheticTile = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      syntheticTile[y * width + x] = x >= 7 && x <= 9 ? 0.15 : 0.92;
    }
  }

  const outWebnn = webnnAccel.refineLineartContourTensor(syntheticTile, width, height);
  const outWebgpu = webgpuAccel.refineLineartContourTensor(syntheticTile, width, height);
  const outWasm = wasmAccel.refineLineartContourTensor(syntheticTile, width, height);
  assert.deepEqual(Array.from(outWebnn), Array.from(outWebgpu));
  assert.deepEqual(Array.from(outWebgpu), Array.from(outWasm));

  const trajectory = webnnAccel.predictStylusLookaheadTrajectory(
    [
      { x: 100, y: 100, pressure: 0.4, timestampMs: 0 },
      { x: 112, y: 108, pressure: 0.5, timestampMs: 8 },
      { x: 126, y: 118, pressure: 0.6, timestampMs: 16 },
    ],
    [4, 8],
  );
  assert.equal(trajectory.length, 2);
  assert.ok(trajectory[0].x > 126 && trajectory[1].x > trajectory[0].x);

  const emb256 = webnnAccel.projectNormalizedTextEmbedding(
    "주인공 검술 각성 씬 잉크 선화 보정",
    256,
  );
  const emb1024 = webnnAccel.projectNormalizedTextEmbedding(
    "주인공 검술 각성 씬 잉크 선화 보정",
    1024,
  );
  const l2Norm256 = Math.hypot(...emb256);
  const l2Norm1024 = Math.hypot(...emb1024);
  assert.ok(Math.abs(l2Norm256 - 1) < 1e-5, `256-d L2 norm must be 1, got ${l2Norm256}`);
  assert.ok(Math.abs(l2Norm1024 - 1) < 1e-5, `1024-d L2 norm must be 1, got ${l2Norm1024}`);
  assert.equal(webnnAccel.telemetry().mainThreadComputeMs, 0);

  console.log(
    JSON.stringify({
      suite: "verify-studio-sab-npu-pipeline",
      status: "passed",
      sabFramesStreamed: totalFrames,
      sabPayloadBytes: totalPayloadBytes,
      sabRingCapacityBytes: ringCapacityBytes,
      sabElapsedMs: Number(sabElapsedMs.toFixed(2)),
      sabFramesPerSec: Math.round((totalFrames / sabElapsedMs) * 1000),
      rollingDigestHex: `0x${(producerDigest >>> 0).toString(16)}`,
      fallbackModeVerified: fallbackChannel.mode,
      npuTiersVerified: [webnnAccel.tier, webgpuAccel.tier, wasmAccel.tier],
      mainThreadComputeMs: webnnAccel.telemetry().mainThreadComputeMs,
    }),
  );
}

const entryPromise =
  !isMainThread && workerData?.sharedSab
    ? runConsumerWorker(workerData.sharedSab, workerData.expectedFrames)
    : runMainVerification();

entryPromise.catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
