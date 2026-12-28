import { describe, expect, it, vi } from "vitest";

import {
  parseStudioCrdtRasterDocumentRoots,
  type StudioCrdtRasterRawRoots,
} from "../../../shared/lib/studio-crdt-raster-document-contract";
import {
  hashStudioCanonicalBrushPlan,
  parseStudioCanonicalBrushPlan,
} from "../brush/canonical-brush-plan";
import {
  createStudioEngineVNextBrushWorkerRuntime,
} from "../render/studio-engine-vnext-brush-worker-runtime";
import {
  STUDIO_ENGINE_VNEXT_BRUSH_WORKER_PROTOCOL_REVISION,
  type StudioEngineVNextBrushWorkerHelloMessage,
  type StudioEngineVNextBrushWorkerOutboundMessage,
  type StudioEngineVNextBrushWorkerSubmitMessage,
} from "../render/studio-engine-vnext-brush-worker-protocol";
import {
  createStudioPhysicsParticleBrushProvider,
  type StudioPhysicsParticleBrushRecipe,
  type StudioPhysicsParticleBrushReceipt,
} from "../studio-physics-particle-brush-provider";
import {
  packStudioPhysicsParticleWorkerSamples,
  snapshotStudioPhysicsParticleWorkerInboundMessage,
  snapshotStudioPhysicsParticleWorkerOutboundMessage,
  snapshotStudioPhysicsParticleWorkerOutboundMessageCooperatively,
  snapshotStudioPhysicsParticleWorkerRequest,
  snapshotStudioPhysicsParticleWorkerRequestCooperatively,
  snapshotStudioPhysicsParticleWorkerResult,
  snapshotStudioPhysicsParticleWorkerResultCooperatively,
  STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
  studioPhysicsParticleWorkerRequestTransfers,
  studioPhysicsParticleWorkerResultTransfers,
  type StudioPhysicsParticleWorkerExecuteMessage,
  type StudioPhysicsParticleWorkerResultMessage,
} from "../studio-physics-particle-brush-worker-protocol";

import {
  runStudioCrdtRasterWorker,
  type StudioCrdtRasterWorkerLike,
} from "./studio-crdt-raster-worker-client";

import type {
  StudioCrdtRasterWorkerResponseMessage,
  StudioCrdtRasterWorkerRunMessage,
} from "./studio-crdt-raster-worker-protocol";

function springNetRecipe(): StudioPhysicsParticleBrushRecipe {
  return {
    mode: "spring-net",
    seed: 2026,
    common: {
      count: 3,
      spawnSpacing: 5,
      fixedTimeStepSeconds: 1 / 60,
      globalChaos: 0.2,
      localChaos: 0.1,
      chaosSmoothing: 0.5,
      damping: 0.15,
      dampingJitter: 0.05,
      directionalForce: 0.2,
      forceDirectionRadians: 0,
      baseRadius: 2,
      baseAlpha: 0.8,
      baseWeight: 1,
      baseGlow: 0.1,
    },
    springNet: {
      topology: "chain",
      steps: 3,
      initialRadius: 3,
      stiffness: 0.4,
      springDamping: 0.2,
      restLength: 2,
      restLengthJitter: 0.1,
      emitConnectors: true,
      connectorAlpha: 0.6,
      connectorWeight: 1,
      connectorGlow: 0.1,
    },
  };
}

function particleSamples() {
  return packStudioPhysicsParticleWorkerSamples([
    { x: 0, y: 0, pressure: 0.4, speed: 0.2, tiltX: 0, tiltY: 0 },
    { x: 10, y: 0, pressure: 0.9, speed: 0.6, tiltX: 0.2, tiltY: -0.2 },
  ]);
}

async function springNetReceipt(epoch = 1): Promise<StudioPhysicsParticleBrushReceipt> {
  return createStudioPhysicsParticleBrushProvider({ epoch }).render({
    recipe: springNetRecipe(),
    samples: [
      { x: 0, y: 0, pressure: 0.4, speed: 0.2, tiltX: 0, tiltY: 0 },
      { x: 10, y: 0, pressure: 0.9, speed: 0.6, tiltX: 0.2, tiltY: -0.2 },
    ],
    epoch,
  });
}

describe("Worker transferable safety and zero-copy ownership", () => {
  it("transfers standalone non-empty unique ArrayBuffers and excludes duplicates, subviews, empty views, and SharedArrayBuffer", async () => {
    const receipt = await springNetReceipt();
    const artifact = receipt.artifact!;
    const samples = particleSamples();
    const flowHeights = new Float32Array([0, 1, 2, 3]);

    const fullExecute: StudioPhysicsParticleWorkerExecuteMessage = {
      type: "studio-physics-particle/execute",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      requestId: 1,
      workerSequence: 1,
      request: {
        requestEpoch: 1,
        recipe: springNetRecipe(),
        samples,
        flowField: {
          width: 2,
          height: 2,
          originX: 0,
          originY: 0,
          cellSize: 5,
          heights: flowHeights,
        },
        append: { previous: artifact },
      },
    };
    const fullTransfers = studioPhysicsParticleWorkerRequestTransfers(fullExecute);
    expect(fullTransfers).toHaveLength(18);
    expect(new Set(fullTransfers).size).toBe(18);
    expect(fullTransfers).toContain(samples.buffer);
    expect(fullTransfers).toContain(flowHeights.buffer);
    expect(fullTransfers).toContain(artifact.emitterStations.buffer);
    expect(fullTransfers).toContain(artifact.connectors!.glow.buffer);

    const backing = new Float32Array(24);
    const aliasedSamples = new Float32Array(backing.buffer, 0, 24);
    const subviewHeights = new Float32Array(backing.buffer, 4 * Float32Array.BYTES_PER_ELEMENT, 4);
    const emptySegments = new Float32Array(0);
    const sharedHeights = typeof SharedArrayBuffer === "function"
      ? new Float32Array(new SharedArrayBuffer(4 * Float32Array.BYTES_PER_ELEMENT))
      : null;

    const mixedExecute: StudioPhysicsParticleWorkerExecuteMessage = {
      ...fullExecute,
      request: {
        requestEpoch: 1,
        recipe: springNetRecipe(),
        samples: aliasedSamples,
        flowField: {
          width: 2,
          height: 2,
          originX: 0,
          originY: 0,
          cellSize: 5,
          heights: subviewHeights,
        },
        append: {
          previous: {
            ...artifact,
            emitterStations: artifact.emitterStations,
            path: {
              ...artifact.path,
              positions: artifact.emitterStations as unknown as Float32Array,
            },
            connectors: {
              ...artifact.connectors!,
              segments: emptySegments,
            },
          },
        },
      },
    };
    const mixedTransfers = studioPhysicsParticleWorkerRequestTransfers(mixedExecute);
    expect(mixedTransfers.filter((item) => item === backing.buffer)).toHaveLength(1);
    expect(mixedTransfers.filter((item) => item === artifact.emitterStations.buffer)).toHaveLength(1);
    expect(mixedTransfers).not.toContain(emptySegments.buffer);

    const subviewParent = new Float32Array(artifact.path.positions.length + 2);
    const subviewPositions = subviewParent.subarray(1, 1 + artifact.path.positions.length);
    const resultMsg: StudioPhysicsParticleWorkerResultMessage = {
      type: "studio-physics-particle/result",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      requestId: 1,
      requestEpoch: 1,
      workerSequence: 1,
      result: {
        status: "completed",
        receipt: {
          ...receipt,
          artifact: {
            ...artifact,
            path: { ...artifact.path, positions: subviewPositions },
          },
        },
      },
    };
    const resultTransfers = studioPhysicsParticleWorkerResultTransfers(resultMsg);
    expect(resultTransfers).not.toContain(subviewParent.buffer);
    expect(resultTransfers).toContain(artifact.emitterStations.buffer);
    expect(new Set(resultTransfers).size).toBe(resultTransfers.length);

    if (sharedHeights) {
      const sharedExecute: StudioPhysicsParticleWorkerExecuteMessage = {
        ...fullExecute,
        request: {
          requestEpoch: 1,
          recipe: springNetRecipe(),
          samples: sharedHeights,
          flowField: {
            width: 2,
            height: 2,
            originX: 0,
            originY: 0,
            cellSize: 5,
            heights: flowHeights,
          },
        },
      };
      const sharedTransfers = studioPhysicsParticleWorkerRequestTransfers(sharedExecute);
      expect(sharedTransfers).toEqual([flowHeights.buffer]);
    }
  });

  it("keeps defensive copy by default and adopts standalone unique buffers zero-copy when exclusive ownership is declared", async () => {
    const receipt = await springNetReceipt();
    const artifact = receipt.artifact!;
    const samples = particleSamples();
    const heights = new Float32Array([0, 1, 2, 3]);
    const request = {
      requestEpoch: 1,
      recipe: springNetRecipe(),
      samples,
      flowField: {
        width: 2,
        height: 2,
        originX: 0,
        originY: 0,
        cellSize: 5,
        heights,
      },
      append: { previous: artifact },
    };

    const copied = snapshotStudioPhysicsParticleWorkerRequest(request);
    expect(copied.ok).toBe(true);
    if (!copied.ok) return;
    expect(copied.request.samples.buffer).not.toBe(samples.buffer);
    expect(copied.request.flowField!.heights.buffer).not.toBe(heights.buffer);
    expect(copied.request.append!.previous.path.positions.buffer)
      .not.toBe(artifact.path.positions.buffer);
    expect(copied.request.append!.previous.connectors!.segments.buffer)
      .not.toBe(artifact.connectors!.segments.buffer);

    const adoptedSync = snapshotStudioPhysicsParticleWorkerRequest(request, {
      assumeExclusiveBufferOwnership: true,
    });
    expect(adoptedSync.ok).toBe(true);
    if (!adoptedSync.ok) return;
    expect(adoptedSync.request.samples.buffer).toBe(samples.buffer);
    expect(adoptedSync.request.flowField!.heights.buffer).toBe(heights.buffer);
    expect(adoptedSync.request.append!.previous.emitterStations.buffer)
      .toBe(artifact.emitterStations.buffer);
    expect(adoptedSync.request.append!.previous.path.positions.buffer)
      .toBe(artifact.path.positions.buffer);
    expect(adoptedSync.request.append!.previous.connectors!.glow.buffer)
      .toBe(artifact.connectors!.glow.buffer);
    expect(adoptedSync.request.append!.previous.artifactHash).toBe(artifact.artifactHash);

    const adoptedAsync = await snapshotStudioPhysicsParticleWorkerRequestCooperatively(request, {
      assumeExclusiveBufferOwnership: true,
    });
    expect(adoptedAsync.ok).toBe(true);
    if (!adoptedAsync.ok) return;
    expect(adoptedAsync.request.samples.buffer).toBe(samples.buffer);
    expect(adoptedAsync.request.append!.previous.path.positions.buffer)
      .toBe(artifact.path.positions.buffer);
    expect(adoptedAsync).toEqual(adoptedSync);

    const aliasedFlow = new Float32Array(samples.buffer);
    const aliasedSnapshot = snapshotStudioPhysicsParticleWorkerRequest({
      requestEpoch: 1,
      recipe: springNetRecipe(),
      samples,
      flowField: {
        width: 3,
        height: 4,
        originX: 0,
        originY: 0,
        cellSize: 5,
        heights: aliasedFlow,
      },
    }, { assumeExclusiveBufferOwnership: true });
    expect(aliasedSnapshot.ok).toBe(true);
    if (!aliasedSnapshot.ok) return;
    expect(aliasedSnapshot.request.samples.buffer).toBe(samples.buffer);
    expect(aliasedSnapshot.request.flowField!.heights.buffer).not.toBe(samples.buffer);

    const subviewBacking = new Float32Array(samples.length + 2);
    const subviewSamples = subviewBacking.subarray(1, 1 + samples.length);
    subviewSamples.set(samples);
    const subviewSnapshot = snapshotStudioPhysicsParticleWorkerRequest({
      requestEpoch: 1,
      recipe: springNetRecipe(),
      samples: subviewSamples,
    }, { assumeExclusiveBufferOwnership: true });
    expect(subviewSnapshot.ok).toBe(true);
    if (!subviewSnapshot.ok) return;
    expect(subviewSnapshot.request.samples.buffer).not.toBe(subviewBacking.buffer);

    const inbound = snapshotStudioPhysicsParticleWorkerInboundMessage({
      type: "studio-physics-particle/execute",
      version: 1,
      requestId: 1,
      workerSequence: 1,
      request,
    }, { assumeExclusiveBufferOwnership: true });
    expect(inbound?.type).toBe("studio-physics-particle/execute");
    if (inbound?.type === "studio-physics-particle/execute") {
      expect(inbound.request.samples.buffer).toBe(samples.buffer);
    }

    const result = snapshotStudioPhysicsParticleWorkerResult(
      { status: "completed", receipt },
      { assumeExclusiveBufferOwnership: true },
    );
    expect(result?.status).toBe("completed");
    if (result?.status === "completed") {
      expect(result.receipt.artifact!.path.positions.buffer).toBe(artifact.path.positions.buffer);
    }

    const outbound = snapshotStudioPhysicsParticleWorkerOutboundMessage({
      type: "studio-physics-particle/result",
      version: 1,
      requestId: 1,
      requestEpoch: 1,
      workerSequence: 1,
      result: { status: "completed", receipt },
    }, { assumeExclusiveBufferOwnership: true });
    expect(outbound?.type).toBe("studio-physics-particle/result");
    if (outbound?.type === "studio-physics-particle/result" && outbound.result.status === "completed") {
      expect(outbound.result.receipt.artifact!.path.positions.buffer)
        .toBe(artifact.path.positions.buffer);
    }
  });

  it("digests large emitterStations only once during cooperative outbound validation and rejects mismatched strokeFingerprint", async () => {
    const largeRecipe: StudioPhysicsParticleBrushRecipe = {
      mode: "orbital",
      seed: 9,
      common: {
        count: 1,
        spawnSpacing: 1,
        fixedTimeStepSeconds: 1 / 60,
        globalChaos: 0,
        localChaos: 0,
        chaosSmoothing: 0.5,
        damping: 0.1,
        dampingJitter: 0,
        directionalForce: 0,
        forceDirectionRadians: 0,
        baseRadius: 1,
        baseAlpha: 0.8,
        baseWeight: 1,
        baseGlow: 0,
      },
      orbital: {
        steps: 1,
        velocity: 1,
        acceleration: 0,
        spin: 0,
        orbitRadius: 1,
        orbitRadiusJitter: 0,
      },
    };
    const receipt = await createStudioPhysicsParticleBrushProvider({ epoch: 1 }).render({
      recipe: largeRecipe,
      samples: [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 40_000, y: 0, pressure: 0.5 },
      ],
      epoch: 1,
    });
    const artifact = receipt.artifact!;
    expect(artifact.emitterStations.byteLength).toBeGreaterThan(1_048_576);
    expect(receipt.outputBytes).toBeGreaterThan(1_048_576);

    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest");
    try {
      const outbound = await snapshotStudioPhysicsParticleWorkerOutboundMessageCooperatively({
        type: "studio-physics-particle/result",
        version: 1,
        requestId: 1,
        requestEpoch: 1,
        workerSequence: 1,
        result: { status: "completed", receipt },
      }, { assumeExclusiveBufferOwnership: true });
      expect(outbound?.type).toBe("studio-physics-particle/result");
      if (outbound?.type === "studio-physics-particle/result" && outbound.result.status === "completed") {
        expect(outbound.result.receipt.artifact!.emitterStations.buffer)
          .toBe(artifact.emitterStations.buffer);
      }
      const emitterDigestCalls = digestSpy.mock.calls.filter(
        ([, data]) => (data as ArrayBufferView).byteLength === artifact.emitterStations.byteLength,
      );
      expect(emitterDigestCalls).toHaveLength(1);
    } finally {
      digestSpy.mockRestore();
    }

    const tampered = snapshotStudioPhysicsParticleWorkerResult({
      status: "completed",
      receipt: {
        ...receipt,
        artifact: {
          ...artifact,
          strokeFingerprint: `sha256:${"0".repeat(64)}`,
        },
      },
    });
    expect(tampered).toBeNull();

    const adoptedCoop = await snapshotStudioPhysicsParticleWorkerResultCooperatively(
      { status: "completed", receipt },
      { assumeExclusiveBufferOwnership: true },
    );
    expect(adoptedCoop?.status).toBe("completed");
    if (adoptedCoop?.status === "completed") {
      expect(adoptedCoop.receipt.artifact!.path.positions.buffer)
        .toBe(artifact.path.positions.buffer);
    }

    const subviewSource = new Float32Array(artifact.emitterStations.length + 2);
    const subviewStations = subviewSource.subarray(1, 1 + artifact.emitterStations.length);
    subviewStations.set(artifact.emitterStations);
    const subviewCoop = await snapshotStudioPhysicsParticleWorkerResultCooperatively(
      {
        status: "completed",
        receipt: {
          ...receipt,
          artifact: {
            ...artifact,
            emitterStations: subviewStations,
          },
        },
      },
      { assumeExclusiveBufferOwnership: true },
    );
    expect(subviewCoop?.status).toBe("completed");
    if (subviewCoop?.status === "completed") {
      expect(subviewCoop.receipt.artifact!.emitterStations.buffer)
        .not.toBe(subviewSource.buffer);
    }

    const rejectedCoop = await snapshotStudioPhysicsParticleWorkerResultCooperatively(
      { status: "rejected", reason: "aborted" },
      { assumeExclusiveBufferOwnership: true },
    );
    expect(rejectedCoop).toEqual({ status: "rejected", reason: "aborted" });
  });

  it("never transfers caller-supplied buffers from CRDT raster roots", async () => {
    const callerBuffer = new Uint8Array([1, 2, 3, 4]).buffer;
    const roots: StudioCrdtRasterRawRoots = {
      surfaces: [],
      operations: [["extra", callerBuffer]],
      undoOperations: [],
      undoAcknowledgements: [],
      checkpoints: [],
    };
    const postSpy = vi.fn();
    const worker: StudioCrdtRasterWorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage(message: StudioCrdtRasterWorkerRunMessage, transfer?: Transferable[]) {
        postSpy(message, transfer);
        queueMicrotask(() => {
          this.onmessage?.({
            data: {
              type: "studio-crdt-raster/success",
              version: 1,
              snapshot: parseStudioCrdtRasterDocumentRoots({
                surfaces: [],
                operations: [],
                undoOperations: [],
                undoAcknowledgements: [],
                checkpoints: [],
              }),
            },
          } as MessageEvent<StudioCrdtRasterWorkerResponseMessage>);
        });
      },
      terminate() {},
    };
    const pending = runStudioCrdtRasterWorker(roots, { workerFactory: () => worker });
    worker.onmessage?.({
      data: { type: "studio-crdt-raster/ready", version: 1 },
    } as MessageEvent<StudioCrdtRasterWorkerResponseMessage>);
    await pending;

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0]?.[1]).toBeUndefined();
    expect(callerBuffer.byteLength).toBe(4);
  });

  it("never transfers cached outbound messages from vNext brush worker runtime", async () => {
    const epochs = {
      sessionEpoch: 7,
      commandEpoch: 11,
      deviceEpoch: 5,
      resizeEpoch: 3,
      requestEpoch: 13,
    } as const;
    const plan = {
      kind: "studio-canonical-brush-plan",
      version: 1,
      sessionEpoch: 7,
      strokeEpoch: 11,
      commandSequence: 1,
      strokeId: "transfer-check-1",
      seed: 1,
      coordinateSpace: "document-css-px",
      transform: { encoding: "affine-f64-v1", m11: 1, m12: 0, m21: 0, m22: 1, translateX: 0, translateY: 0 },
      color: { space: "linear-srgb", alphaMode: "straight", components: [0.1, 0.2, 0.3, 1] },
      composite: { porterDuff: "source-over", blendMode: "normal", opacity: 1 },
      recipe: {
        version: 1,
        brushId: "g-pen",
        engine: "dab-v1",
        material: "ink",
        tip: { kind: "analytic", shape: "round", edgeSoftness: 0.1 },
        size: 4,
        flow: 1,
        hardness: 1,
        spacingRatio: 0.2,
        scatter: { radiusRatio: 0, distribution: "uniform-disk" },
        angleRadians: 0,
        roundness: 1,
        pressure: {
          size: { minimum: 1, maximum: 1, exponent: 1 },
          opacity: { minimum: 1, maximum: 1, exponent: 1 },
          flow: { minimum: 1, maximum: 1, exponent: 1 },
        },
        grain: null,
        wetMedia: null,
      },
      source: {
        encoding: "accepted-authoritative-samples-v1",
        firstSequence: 1,
        lastSequence: 2,
        samples: [
          { role: "authoritative", sequence: 1, x: 1, y: 1, pressure: 0.5, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0, timeMilliseconds: 1, pointerId: 1, flags: 0 },
          { role: "authoritative", sequence: 2, x: 4, y: 3, pressure: 1, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0, timeMilliseconds: 2, pointerId: 1, flags: 0 },
        ],
      },
    };
    const parsed = parseStudioCanonicalBrushPlan(plan, {
      sessionEpoch: 7,
      strokeEpoch: 11,
      lastAcceptedCommandSequence: 0,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const posted: Array<{ message: StudioEngineVNextBrushWorkerOutboundMessage; transfer: unknown }> = [];
    const runtime = createStudioEngineVNextBrushWorkerRuntime({
      port: {
        postMessage(message: StudioEngineVNextBrushWorkerOutboundMessage, ...rest: unknown[]) {
          posted.push({ message, transfer: rest[0] });
        },
      },
      controllerFactory: () => ({
        submit: () => ({
          status: "committed",
          receipt: {
            kind: "studio-engine-durable-brush-receipt",
            version: 1,
            canonicalPlanHash: hashStudioCanonicalBrushPlan(parsed.value.plan),
            commandSequence: 1,
            strokeId: "transfer-check-1",
            sessionEpoch: 7,
            strokeEpoch: 11,
            gpu: { state: "submitted", requestSequence: 1, resizeEpoch: 3, deviceEpoch: 5, planFingerprint: "fp-1", mode: "rebuild", loweringVersion: 1, dabCount: 2, batchCount: 1 },
            authority: {
              state: "tile-authority-committed",
              authorityVersion: 1,
              encoding: "linear-rgba16float-le-v1",
              documentId: "doc-1",
              commandIdentity: "command:1",
              commandSequence: 1,
              baseDocumentRevision: 0,
              documentRevision: 1,
              layerId: "ink",
              baseLayerRevision: 0,
              layerRevision: 1,
              tileRevisions: [{ tileId: "0:0", layerId: "ink", column: 0, row: 0, baseTileRevision: 0, tileRevision: 1, contentDigest: "rgba16f-v1:tile-1" }],
              journalSequence: 1,
              journalDigest: "journal-1",
              journalByteLength: 128,
              journalLogicalByteOffset: BigInt(0),
            },
            storage: {
              state: "opfs-v2-atomic-commit-acknowledged",
              protocolVersion: 2,
              disposition: "committed",
              requestSequence: 1,
              sessionEpoch: 7,
              transactionSequence: 1,
              transactionIdentity: "tx:1",
              durableRevision: 1,
              documentId: "doc-1",
              commandIdentity: "command:1",
              commandSequence: 1,
              documentRevision: 1,
              journalLogicalByteOffset: BigInt(0),
              journalByteLength: 128,
              journalPayloadChecksum: "checksum-1",
              tileCount: 1,
              totalPayloadBytes: BigInt(160),
            },
            storageDurability: "opfs-v2-durable",
          },
        }),
        cancel: (commandSequence) => ({ status: "canceled", commandSequence }),
        dispose: async () => undefined,
      }),
    });

    const hello: StudioEngineVNextBrushWorkerHelloMessage = {
      type: "studio-engine-vnext-brush/hello",
      protocolRevision: STUDIO_ENGINE_VNEXT_BRUSH_WORKER_PROTOCOL_REVISION,
      ...epochs,
      clientBuild: "transfer-check-client",
    };
    const submit: StudioEngineVNextBrushWorkerSubmitMessage = {
      type: "studio-engine-vnext-brush/submit",
      protocolRevision: STUDIO_ENGINE_VNEXT_BRUSH_WORKER_PROTOCOL_REVISION,
      ...epochs,
      requestSequence: 1,
      commandSequence: 1,
      requestToken: "token-1",
      submission: {
        mode: "rebuild",
        resizeEpoch: 3,
        deviceEpoch: 5,
        rasterRect: { x: 0, y: 0, width: 8, height: 8 },
        layerId: "ink",
        baseDocumentRevision: 0,
        baseLayerRevision: 0,
        dirtyRects: [{ x: 0, y: 0, width: 4, height: 2 }],
        brushPlan: plan,
      },
    };
    runtime.handleMessage(hello);
    await vi.waitFor(() => expect(posted.some((entry) => entry.message.type === "studio-engine-vnext-brush/ready")).toBe(true));
    runtime.handleMessage(submit);
    await vi.waitFor(() => expect(posted.filter((entry) => entry.message.type === "studio-engine-vnext-brush/result")).toHaveLength(1));
    runtime.handleMessage(submit);
    expect(posted.filter((entry) => entry.message.type === "studio-engine-vnext-brush/result")).toHaveLength(2);
    expect(posted.every((entry) => entry.transfer === undefined)).toBe(true);
  });
});
