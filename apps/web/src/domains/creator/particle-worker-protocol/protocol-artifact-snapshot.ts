import type {
  StudioPhysicsParticleBrushArtifact,
  StudioPhysicsParticleConnectorArtifact,
  StudioPhysicsParticleDepositionArtifact,
  StudioPhysicsParticlePathArtifact,
} from "../studio-physics-particle-brush-provider";
import {
  SHA_PATTERN,
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS,
  StudioPhysicsParticleWorkerSnapshotCancelled,
  addTransferBuffer,
  assertSnapshotCurrent,
  copyFloat32Cooperatively,
  copyUint32Cooperatively,
  finite,
  finiteFloat32,
  hashBytes,
  hashBytesCooperatively,
  hashText,
  nonNegativeInteger,
  outputBytesFor,
  ownFloat32,
  ownUint32,
  ownedUint32,
  plainRecord,
  positiveInteger,
} from "./protocol-types-and-primitives";
import type { StudioPhysicsParticleWorkerSnapshotOptions } from "./protocol-types-and-primitives";

function artifactDataHash(
  artifact: StudioPhysicsParticleBrushArtifact,
  emitterHash: `sha256:${string}` = hashBytes(artifact.emitterStations),
): `sha256:${string}` {
  const hashes: string[] = [
    emitterHash,
    hashBytes(artifact.path.positions),
    hashBytes(artifact.path.particleIndices),
    hashBytes(artifact.path.spawnIndices),
    hashBytes(artifact.path.stepIndices),
    hashBytes(artifact.deposition.positions),
    hashBytes(artifact.deposition.radius),
    hashBytes(artifact.deposition.alpha),
    hashBytes(artifact.deposition.weight),
    hashBytes(artifact.deposition.glow),
  ];
  if (artifact.connectors) {
    hashes.push(
      hashBytes(artifact.connectors.segments),
      hashBytes(artifact.connectors.spawnIndices),
      hashBytes(artifact.connectors.stepIndices),
      hashBytes(artifact.connectors.alpha),
      hashBytes(artifact.connectors.weight),
      hashBytes(artifact.connectors.glow),
    );
  } else hashes.push("connectors:null");
  return hashText(hashes.join("\n"));
}

function computedArtifactHash(
  artifact: StudioPhysicsParticleBrushArtifact,
  emitterHash?: `sha256:${string}`,
): `sha256:${string}` {
  return hashText(
    `${artifact.replayFingerprint}\n${artifactDataHash(artifact, emitterHash)}`,
  );
}

export function copyArtifact(
  value: unknown,
  expectedOutputBytes?: number,
  seen: Set<ArrayBuffer> | null = null,
): StudioPhysicsParticleBrushArtifact | null {
  try {
    if (!plainRecord(value)) return null;
    const kind = value.kind;
    const revision = value.revision;
    const mode = value.mode;
    const appendPolicy = value.appendPolicy;
    const seed = value.seed;
    const count = value.count;
    const fixedTimeStepSeconds = value.fixedTimeStepSeconds;
    const spawnCount = value.spawnCount;
    const stepsPerSpawn = value.stepsPerSpawn;
    const outputBytes = value.outputBytes;
    const recipeFingerprint = value.recipeFingerprint;
    const strokeFingerprint = value.strokeFingerprint;
    const flowFieldHash = value.flowFieldHash;
    const replayFingerprint = value.replayFingerprint;
    const artifactHash = value.artifactHash;
    const compositingInput = value.compositing;
    if (
      kind !== "studio-physics-particle-brush-artifact"
      || revision !== 1
      || (mode !== "orbital" && mode !== "flow" && mode !== "spring-net")
      || appendPolicy !== "prefix-validated-fixed-station-exact"
      || !nonNegativeInteger(seed)
      || !positiveInteger(count)
      || count > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxParticles
      || !finite(fixedTimeStepSeconds)
      || fixedTimeStepSeconds <= 0
      || !positiveInteger(spawnCount)
      || spawnCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSpawnStations
      || !positiveInteger(stepsPerSpawn)
      || stepsPerSpawn
        > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxStepsPerSpawn
      || !nonNegativeInteger(outputBytes)
      || outputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
      || (
        expectedOutputBytes !== undefined
        && outputBytes !== expectedOutputBytes
      )
      || typeof recipeFingerprint !== "string"
      || !SHA_PATTERN.test(recipeFingerprint)
      || typeof strokeFingerprint !== "string"
      || !SHA_PATTERN.test(strokeFingerprint)
      || (
        flowFieldHash !== null
        && (
          typeof flowFieldHash !== "string"
          || !SHA_PATTERN.test(flowFieldHash)
        )
      )
      || typeof replayFingerprint !== "string"
      || !SHA_PATTERN.test(replayFingerprint)
      || typeof artifactHash !== "string"
      || !SHA_PATTERN.test(artifactHash)
      || !plainRecord(compositingInput)
      || compositingInput.alpha !== "straight-unassociated-coverage"
      || compositingInput.weight !== "normalized-path-weight"
      || compositingInput.glow !== "additive-linear-energy"
      || compositingInput.connectorAlpha
        !== "straight-unassociated-coverage"
    ) return null;
    const pointCount = spawnCount * count * stepsPerSpawn;
    if (
      !Number.isSafeInteger(pointCount)
      || pointCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxPathPoints
    ) return null;

    const emitterStations = value.emitterStations;
    const pathInput = value.path;
    const depositionInput = value.deposition;
    const connectorsInput = value.connectors;
    if (!plainRecord(pathInput) || !plainRecord(depositionInput)) return null;
    const pathPositions = pathInput.positions;
    const pathParticleIndices = pathInput.particleIndices;
    const pathSpawnIndices = pathInput.spawnIndices;
    const pathStepIndices = pathInput.stepIndices;
    const depositionPositions = depositionInput.positions;
    const depositionRadius = depositionInput.radius;
    const depositionAlpha = depositionInput.alpha;
    const depositionWeight = depositionInput.weight;
    const depositionGlow = depositionInput.glow;
    if (
      !finiteFloat32(emitterStations)
      || emitterStations.length !== spawnCount * 8
      || !finiteFloat32(pathPositions)
      || !ownedUint32(pathParticleIndices)
      || !ownedUint32(pathSpawnIndices)
      || !ownedUint32(pathStepIndices)
      || !finiteFloat32(depositionPositions)
      || !finiteFloat32(depositionRadius)
      || !finiteFloat32(depositionAlpha)
      || !finiteFloat32(depositionWeight)
      || !finiteFloat32(depositionGlow)
      || pathPositions.length !== pointCount * 2
      || pathParticleIndices.length !== pointCount
      || pathSpawnIndices.length !== pointCount
      || pathStepIndices.length !== pointCount
      || depositionPositions.length !== pointCount * 2
      || depositionRadius.length !== pointCount
      || depositionAlpha.length !== pointCount
      || depositionWeight.length !== pointCount
      || depositionGlow.length !== pointCount
      || depositionAlpha.some((entry) => entry < 0 || entry > 1)
      || depositionRadius.some((entry) => entry < 0)
      || depositionWeight.some((entry) => entry < 0)
      || depositionGlow.some((entry) => entry < 0)
    ) return null;

    let connectorCount = 0;
    let connectorSource: StudioPhysicsParticleConnectorArtifact | null = null;
    if (connectorsInput !== null) {
      if (!plainRecord(connectorsInput)) return null;
      const segments = connectorsInput.segments;
      const spawnIndices = connectorsInput.spawnIndices;
      const stepIndices = connectorsInput.stepIndices;
      const alpha = connectorsInput.alpha;
      const weight = connectorsInput.weight;
      const glow = connectorsInput.glow;
      if (
        !finiteFloat32(segments)
        || !ownedUint32(spawnIndices)
        || !ownedUint32(stepIndices)
        || !finiteFloat32(alpha)
        || !finiteFloat32(weight)
        || !finiteFloat32(glow)
        || segments.length % 4 !== 0
      ) return null;
      connectorCount = segments.length / 4;
      if (
        connectorCount
          > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxConnectorSegments
        || spawnIndices.length !== connectorCount
        || stepIndices.length !== connectorCount
        || alpha.length !== connectorCount
        || weight.length !== connectorCount
        || glow.length !== connectorCount
      ) return null;
      connectorSource = Object.freeze({
        segments,
        spawnIndices,
        stepIndices,
        alpha,
        weight,
        glow,
      });
    }
    const computedOutputBytes = outputBytesFor(
      spawnCount,
      pointCount,
      connectorCount,
    );
    if (computedOutputBytes !== outputBytes) return null;

    const ownedEmitterStations = ownFloat32(emitterStations, seen);
    const emitterHash = hashBytes(ownedEmitterStations);
    if (emitterHash !== strokeFingerprint) return null;
    const connectors = connectorSource
      ? Object.freeze({
        segments: ownFloat32(connectorSource.segments, seen),
        spawnIndices: ownUint32(connectorSource.spawnIndices, seen),
        stepIndices: ownUint32(connectorSource.stepIndices, seen),
        alpha: ownFloat32(connectorSource.alpha, seen),
        weight: ownFloat32(connectorSource.weight, seen),
        glow: ownFloat32(connectorSource.glow, seen),
      })
      : null;
    const path: StudioPhysicsParticlePathArtifact = Object.freeze({
      positions: ownFloat32(pathPositions, seen),
      particleIndices: ownUint32(pathParticleIndices, seen),
      spawnIndices: ownUint32(pathSpawnIndices, seen),
      stepIndices: ownUint32(pathStepIndices, seen),
    });
    const deposition: StudioPhysicsParticleDepositionArtifact = Object.freeze({
      positions: ownFloat32(depositionPositions, seen),
      radius: ownFloat32(depositionRadius, seen),
      alpha: ownFloat32(depositionAlpha, seen),
      weight: ownFloat32(depositionWeight, seen),
      glow: ownFloat32(depositionGlow, seen),
    });
    const artifact = Object.freeze({
      kind,
      revision,
      mode,
      appendPolicy,
      seed,
      count,
      fixedTimeStepSeconds,
      spawnCount,
      stepsPerSpawn,
      emitterStations: ownedEmitterStations,
      path,
      deposition,
      connectors,
      compositing: Object.freeze({
        alpha: "straight-unassociated-coverage" as const,
        weight: "normalized-path-weight" as const,
        glow: "additive-linear-energy" as const,
        connectorAlpha: "straight-unassociated-coverage" as const,
      }),
      recipeFingerprint:
        recipeFingerprint as `sha256:${string}`,
      strokeFingerprint:
        strokeFingerprint as `sha256:${string}`,
      flowFieldHash:
        flowFieldHash as `sha256:${string}` | null,
      replayFingerprint:
        replayFingerprint as `sha256:${string}`,
      artifactHash: artifactHash as `sha256:${string}`,
      outputBytes,
    });
    if (computedArtifactHash(artifact, emitterHash) !== artifact.artifactHash) return null;
    return artifact;
  } catch {
    return null;
  }
}

export async function copyArtifactCooperatively(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
  expectedOutputBytes?: number,
  seen: Set<ArrayBuffer> | null = null,
): Promise<StudioPhysicsParticleBrushArtifact | null> {
  assertSnapshotCurrent(options);
  if (!plainRecord(value)) return null;
  try {
    const kind = value.kind;
    const revision = value.revision;
    const mode = value.mode;
    const appendPolicy = value.appendPolicy;
    const seed = value.seed;
    const count = value.count;
    const fixedTimeStepSeconds = value.fixedTimeStepSeconds;
    const spawnCount = value.spawnCount;
    const stepsPerSpawn = value.stepsPerSpawn;
    const outputBytes = value.outputBytes;
    const recipeFingerprint = value.recipeFingerprint;
    const strokeFingerprint = value.strokeFingerprint;
    const flowFieldHash = value.flowFieldHash;
    const replayFingerprint = value.replayFingerprint;
    const artifactHash = value.artifactHash;
    const compositingInput = value.compositing;
    if (
      kind !== "studio-physics-particle-brush-artifact"
      || revision !== 1
      || (mode !== "orbital" && mode !== "flow" && mode !== "spring-net")
      || appendPolicy !== "prefix-validated-fixed-station-exact"
      || !nonNegativeInteger(seed)
      || !positiveInteger(count)
      || count > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxParticles
      || !finite(fixedTimeStepSeconds)
      || fixedTimeStepSeconds <= 0
      || !positiveInteger(spawnCount)
      || spawnCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSpawnStations
      || !positiveInteger(stepsPerSpawn)
      || stepsPerSpawn > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxStepsPerSpawn
      || !nonNegativeInteger(outputBytes)
      || outputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
      || (
        expectedOutputBytes !== undefined
        && outputBytes !== expectedOutputBytes
      )
      || typeof recipeFingerprint !== "string"
      || !SHA_PATTERN.test(recipeFingerprint)
      || typeof strokeFingerprint !== "string"
      || !SHA_PATTERN.test(strokeFingerprint)
      || (
        flowFieldHash !== null
        && (
          typeof flowFieldHash !== "string"
          || !SHA_PATTERN.test(flowFieldHash)
        )
      )
      || typeof replayFingerprint !== "string"
      || !SHA_PATTERN.test(replayFingerprint)
      || typeof artifactHash !== "string"
      || !SHA_PATTERN.test(artifactHash)
      || !plainRecord(compositingInput)
      || compositingInput.alpha !== "straight-unassociated-coverage"
      || compositingInput.weight !== "normalized-path-weight"
      || compositingInput.glow !== "additive-linear-energy"
      || compositingInput.connectorAlpha
        !== "straight-unassociated-coverage"
    ) return null;
    const pointCount = spawnCount * count * stepsPerSpawn;
    if (
      !Number.isSafeInteger(pointCount)
      || pointCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxPathPoints
    ) return null;
    const emitterSource = value.emitterStations;
    const pathInput = value.path;
    const depositionInput = value.deposition;
    const connectorsInput = value.connectors;
    if (
      !(emitterSource instanceof Float32Array)
      || !(emitterSource.buffer instanceof ArrayBuffer)
      || emitterSource.length !== spawnCount * 8
      || !plainRecord(pathInput)
      || !plainRecord(depositionInput)
    ) return null;
    const pathPositionsSource = pathInput.positions;
    const pathParticleSource = pathInput.particleIndices;
    const pathSpawnSource = pathInput.spawnIndices;
    const pathStepSource = pathInput.stepIndices;
    const depositionPositionsSource = depositionInput.positions;
    const depositionRadiusSource = depositionInput.radius;
    const depositionAlphaSource = depositionInput.alpha;
    const depositionWeightSource = depositionInput.weight;
    const depositionGlowSource = depositionInput.glow;
    if (
      !(pathPositionsSource instanceof Float32Array)
      || !(pathPositionsSource.buffer instanceof ArrayBuffer)
      || pathPositionsSource.length !== pointCount * 2
      || !(pathParticleSource instanceof Uint32Array)
      || !(pathParticleSource.buffer instanceof ArrayBuffer)
      || pathParticleSource.length !== pointCount
      || !(pathSpawnSource instanceof Uint32Array)
      || !(pathSpawnSource.buffer instanceof ArrayBuffer)
      || pathSpawnSource.length !== pointCount
      || !(pathStepSource instanceof Uint32Array)
      || !(pathStepSource.buffer instanceof ArrayBuffer)
      || pathStepSource.length !== pointCount
      || !(depositionPositionsSource instanceof Float32Array)
      || !(depositionPositionsSource.buffer instanceof ArrayBuffer)
      || depositionPositionsSource.length !== pointCount * 2
      || !(depositionRadiusSource instanceof Float32Array)
      || !(depositionRadiusSource.buffer instanceof ArrayBuffer)
      || depositionRadiusSource.length !== pointCount
      || !(depositionAlphaSource instanceof Float32Array)
      || !(depositionAlphaSource.buffer instanceof ArrayBuffer)
      || depositionAlphaSource.length !== pointCount
      || !(depositionWeightSource instanceof Float32Array)
      || !(depositionWeightSource.buffer instanceof ArrayBuffer)
      || depositionWeightSource.length !== pointCount
      || !(depositionGlowSource instanceof Float32Array)
      || !(depositionGlowSource.buffer instanceof ArrayBuffer)
      || depositionGlowSource.length !== pointCount
    ) return null;
    let connectorCount = 0;
    let connectorSources: Readonly<{
      segments: Float32Array;
      spawnIndices: Uint32Array;
      stepIndices: Uint32Array;
      alpha: Float32Array;
      weight: Float32Array;
      glow: Float32Array;
    }> | null = null;
    if (connectorsInput !== null) {
      if (!plainRecord(connectorsInput)) return null;
      const segments = connectorsInput.segments;
      const spawnIndices = connectorsInput.spawnIndices;
      const stepIndices = connectorsInput.stepIndices;
      const alpha = connectorsInput.alpha;
      const weight = connectorsInput.weight;
      const glow = connectorsInput.glow;
      if (
        !(segments instanceof Float32Array)
        || !(segments.buffer instanceof ArrayBuffer)
        || segments.length % 4 !== 0
      ) return null;
      connectorCount = segments.length / 4;
      if (
        connectorCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxConnectorSegments
        || !(spawnIndices instanceof Uint32Array)
        || !(spawnIndices.buffer instanceof ArrayBuffer)
        || spawnIndices.length !== connectorCount
        || !(stepIndices instanceof Uint32Array)
        || !(stepIndices.buffer instanceof ArrayBuffer)
        || stepIndices.length !== connectorCount
        || !(alpha instanceof Float32Array)
        || !(alpha.buffer instanceof ArrayBuffer)
        || alpha.length !== connectorCount
        || !(weight instanceof Float32Array)
        || !(weight.buffer instanceof ArrayBuffer)
        || weight.length !== connectorCount
        || !(glow instanceof Float32Array)
        || !(glow.buffer instanceof ArrayBuffer)
        || glow.length !== connectorCount
      ) return null;
      connectorSources = { segments, spawnIndices, stepIndices, alpha, weight, glow };
    }
    if (
      outputBytesFor(spawnCount, pointCount, connectorCount) !== outputBytes
    ) return null;

    const emitterStations = await copyFloat32Cooperatively(emitterSource, options, undefined, seen);
    if (!emitterStations) return null;
    const emitterHash = await hashBytesCooperatively(emitterStations, options);
    if (emitterHash !== strokeFingerprint) return null;
    const pathPositions = await copyFloat32Cooperatively(pathPositionsSource, options, undefined, seen);
    const depositionPositions = await copyFloat32Cooperatively(depositionPositionsSource, options, undefined, seen);
    const depositionRadius = await copyFloat32Cooperatively(depositionRadiusSource, options, (entry) => Number.isFinite(entry) && entry >= 0, seen);
    const depositionAlpha = await copyFloat32Cooperatively(depositionAlphaSource, options, (entry) => Number.isFinite(entry) && entry >= 0 && entry <= 1, seen);
    const depositionWeight = await copyFloat32Cooperatively(depositionWeightSource, options, (entry) => Number.isFinite(entry) && entry >= 0, seen);
    const depositionGlow = await copyFloat32Cooperatively(depositionGlowSource, options, (entry) => Number.isFinite(entry) && entry >= 0, seen);
    if (
      !pathPositions
      || !depositionPositions
      || !depositionRadius
      || !depositionAlpha
      || !depositionWeight
      || !depositionGlow
    ) return null;
    const path = Object.freeze({
      positions: pathPositions,
      particleIndices: await copyUint32Cooperatively(pathParticleSource, options, seen),
      spawnIndices: await copyUint32Cooperatively(pathSpawnSource, options, seen),
      stepIndices: await copyUint32Cooperatively(pathStepSource, options, seen),
    });
    const deposition = Object.freeze({
      positions: depositionPositions,
      radius: depositionRadius,
      alpha: depositionAlpha,
      weight: depositionWeight,
      glow: depositionGlow,
    });
    let connectors: StudioPhysicsParticleConnectorArtifact | null = null;
    if (connectorSources) {
      const segments = await copyFloat32Cooperatively(connectorSources.segments, options, undefined, seen);
      const alpha = await copyFloat32Cooperatively(connectorSources.alpha, options, undefined, seen);
      const weight = await copyFloat32Cooperatively(connectorSources.weight, options, undefined, seen);
      const glow = await copyFloat32Cooperatively(connectorSources.glow, options, undefined, seen);
      if (!segments || !alpha || !weight || !glow) return null;
      connectors = Object.freeze({
        segments,
        spawnIndices: await copyUint32Cooperatively(connectorSources.spawnIndices, options, seen),
        stepIndices: await copyUint32Cooperatively(connectorSources.stepIndices, options, seen),
        alpha,
        weight,
        glow,
      });
    }
    const artifact = Object.freeze({
      kind,
      revision,
      mode,
      appendPolicy,
      seed,
      count,
      fixedTimeStepSeconds,
      spawnCount,
      stepsPerSpawn,
      emitterStations,
      path,
      deposition,
      connectors,
      compositing: Object.freeze({
        alpha: "straight-unassociated-coverage" as const,
        weight: "normalized-path-weight" as const,
        glow: "additive-linear-energy" as const,
        connectorAlpha: "straight-unassociated-coverage" as const,
      }),
      recipeFingerprint: recipeFingerprint as `sha256:${string}`,
      strokeFingerprint: strokeFingerprint as `sha256:${string}`,
      flowFieldHash: flowFieldHash as `sha256:${string}` | null,
      replayFingerprint: replayFingerprint as `sha256:${string}`,
      artifactHash: artifactHash as `sha256:${string}`,
      outputBytes,
    });
    const hashes: string[] = [emitterHash];
    for (const plane of [
      artifact.path.positions,
      artifact.path.particleIndices,
      artifact.path.spawnIndices,
      artifact.path.stepIndices,
      artifact.deposition.positions,
      artifact.deposition.radius,
      artifact.deposition.alpha,
      artifact.deposition.weight,
      artifact.deposition.glow,
    ]) hashes.push(await hashBytesCooperatively(plane, options));
    if (artifact.connectors) {
      for (const plane of [
        artifact.connectors.segments,
        artifact.connectors.spawnIndices,
        artifact.connectors.stepIndices,
        artifact.connectors.alpha,
        artifact.connectors.weight,
        artifact.connectors.glow,
      ]) hashes.push(await hashBytesCooperatively(plane, options));
    } else hashes.push("connectors:null");
    if (
      hashText(`${artifact.replayFingerprint}\n${hashText(hashes.join("\n"))}`)
        !== artifact.artifactHash
    ) return null;
    return artifact;
  } catch (error) {
    if (error instanceof StudioPhysicsParticleWorkerSnapshotCancelled) {
      throw error;
    }
    return null;
  }
}

export function collectArtifactTransfers(
  artifact: StudioPhysicsParticleBrushArtifact,
  target: Set<ArrayBuffer>,
): void {
  addTransferBuffer(target, artifact.emitterStations);
  addTransferBuffer(target, artifact.path.positions);
  addTransferBuffer(target, artifact.path.particleIndices);
  addTransferBuffer(target, artifact.path.spawnIndices);
  addTransferBuffer(target, artifact.path.stepIndices);
  addTransferBuffer(target, artifact.deposition.positions);
  addTransferBuffer(target, artifact.deposition.radius);
  addTransferBuffer(target, artifact.deposition.alpha);
  addTransferBuffer(target, artifact.deposition.weight);
  addTransferBuffer(target, artifact.deposition.glow);
  if (artifact.connectors) {
    addTransferBuffer(target, artifact.connectors.segments);
    addTransferBuffer(target, artifact.connectors.spawnIndices);
    addTransferBuffer(target, artifact.connectors.stepIndices);
    addTransferBuffer(target, artifact.connectors.alpha);
    addTransferBuffer(target, artifact.connectors.weight);
    addTransferBuffer(target, artifact.connectors.glow);
  }
}

export function artifactTransfers(artifact: StudioPhysicsParticleBrushArtifact): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  collectArtifactTransfers(artifact, buffers);
  return [...buffers];
}
