import type { StudioPhysicsParticleBrushReceipt } from "../studio-physics-particle-brush-provider";
import {
  MAX_ARTIFACT_HASH_PLANE_BYTES,
  SHA_PATTERN,
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS,
  assertSnapshotCurrent,
  hashText,
  nonNegativeInteger,
  plainRecord,
  positiveInteger,
  type StudioPhysicsParticleWorkerSnapshotOptions,
} from "./protocol-types-and-primitives";
import {
  copyArtifact,
  copyArtifactCooperatively,
} from "./protocol-artifact-snapshot";

export function copyReceipt(
  value: unknown,
  seen: Set<ArrayBuffer> | null = null,
): StudioPhysicsParticleBrushReceipt | null {
  if (
    !plainRecord(value)
    || value.kind !== "studio-physics-particle-brush-receipt"
    || value.revision !== 1
    || value.status !== "complete"
    || (value.execution !== "rebuild" && value.execution !== "append")
    || value.appendPolicy !== "prefix-validated-fixed-station-exact"
    || (
      value.appendSourceArtifactHash !== null
      && (
        typeof value.appendSourceArtifactHash !== "string"
        || !SHA_PATTERN.test(value.appendSourceArtifactHash)
      )
    )
    || !positiveInteger(value.epoch)
    || !positiveInteger(value.sequence)
    || (
      value.mode !== "orbital"
      && value.mode !== "flow"
      && value.mode !== "spring-net"
    )
    || !nonNegativeInteger(value.seed)
    || !positiveInteger(value.inputSamples)
    || !positiveInteger(value.spawnCount)
    || !nonNegativeInteger(value.appendedSpawnCount)
    || !positiveInteger(value.pathPointCount)
    || !nonNegativeInteger(value.connectorSegmentCount)
    || !positiveInteger(value.workUnits)
    || !positiveInteger(value.outputBytes)
    || !positiveInteger(value.peakResidentBytes)
    || typeof value.recipeFingerprint !== "string"
    || !SHA_PATTERN.test(value.recipeFingerprint)
    || typeof value.strokeFingerprint !== "string"
    || !SHA_PATTERN.test(value.strokeFingerprint)
    || (
      value.flowFieldHash !== null
      && (
        typeof value.flowFieldHash !== "string"
        || !SHA_PATTERN.test(value.flowFieldHash)
      )
    )
    || typeof value.replayFingerprint !== "string"
    || !SHA_PATTERN.test(value.replayFingerprint)
    || typeof value.artifactHash !== "string"
    || !SHA_PATTERN.test(value.artifactHash)
    || value.failureCode !== null
    || typeof value.receiptHash !== "string"
    || !SHA_PATTERN.test(value.receiptHash)
  ) return null;
  const outputSnapshotResidentBytes = value.outputBytes * 2
    + Math.min(value.outputBytes, MAX_ARTIFACT_HASH_PLANE_BYTES);
  if (
    !Number.isSafeInteger(outputSnapshotResidentBytes)
    || outputSnapshotResidentBytes
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
  ) return null;
  const artifact = copyArtifact(value.artifact, value.outputBytes, seen);
  if (!artifact) return null;
  const connectorSegmentCount = artifact.connectors
    ? artifact.connectors.segments.length / 4
    : 0;
  const pathPointCount = artifact.path.positions.length / 2;
  if (
    value.mode !== artifact.mode
    || value.seed !== artifact.seed
    || value.spawnCount !== artifact.spawnCount
    || value.pathPointCount !== pathPointCount
    || value.connectorSegmentCount !== connectorSegmentCount
    || value.workUnits !== pathPointCount + connectorSegmentCount
    || value.outputBytes !== artifact.outputBytes
    || value.outputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
    || value.peakResidentBytes
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
    || value.recipeFingerprint !== artifact.recipeFingerprint
    || value.strokeFingerprint !== artifact.strokeFingerprint
    || value.flowFieldHash !== artifact.flowFieldHash
    || value.replayFingerprint !== artifact.replayFingerprint
    || value.artifactHash !== artifact.artifactHash
  ) return null;
  const record = Object.freeze({
    kind: "studio-physics-particle-brush-receipt" as const,
    revision: 1 as const,
    status: "complete" as const,
    execution: value.execution,
    appendPolicy: "prefix-validated-fixed-station-exact" as const,
    appendSourceArtifactHash:
      value.appendSourceArtifactHash as `sha256:${string}` | null,
    epoch: value.epoch,
    sequence: value.sequence,
    mode: value.mode,
    seed: value.seed,
    inputSamples: value.inputSamples,
    spawnCount: value.spawnCount,
    appendedSpawnCount: value.appendedSpawnCount,
    pathPointCount: value.pathPointCount,
    connectorSegmentCount: value.connectorSegmentCount,
    workUnits: value.workUnits,
    outputBytes: value.outputBytes,
    peakResidentBytes: value.peakResidentBytes,
    recipeFingerprint:
      value.recipeFingerprint as `sha256:${string}`,
    strokeFingerprint:
      value.strokeFingerprint as `sha256:${string}`,
    flowFieldHash:
      value.flowFieldHash as `sha256:${string}` | null,
    replayFingerprint:
      value.replayFingerprint as `sha256:${string}`,
    artifactHash:
      value.artifactHash as `sha256:${string}`,
    failureCode: null,
  });
  if (hashText(JSON.stringify(record)) !== value.receiptHash) return null;
  return Object.freeze({
    ...record,
    receiptHash: value.receiptHash as `sha256:${string}`,
    artifact,
  });
}

export async function copyReceiptCooperatively(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
): Promise<StudioPhysicsParticleBrushReceipt | null> {
  assertSnapshotCurrent(options);
  if (
    !plainRecord(value)
    || value.kind !== "studio-physics-particle-brush-receipt"
    || value.revision !== 1
    || value.status !== "complete"
    || (value.execution !== "rebuild" && value.execution !== "append")
    || value.appendPolicy !== "prefix-validated-fixed-station-exact"
    || (
      value.appendSourceArtifactHash !== null
      && (
        typeof value.appendSourceArtifactHash !== "string"
        || !SHA_PATTERN.test(value.appendSourceArtifactHash)
      )
    )
    || !positiveInteger(value.epoch)
    || !positiveInteger(value.sequence)
    || (
      value.mode !== "orbital"
      && value.mode !== "flow"
      && value.mode !== "spring-net"
    )
    || !nonNegativeInteger(value.seed)
    || !positiveInteger(value.inputSamples)
    || !positiveInteger(value.spawnCount)
    || !nonNegativeInteger(value.appendedSpawnCount)
    || !positiveInteger(value.pathPointCount)
    || !nonNegativeInteger(value.connectorSegmentCount)
    || !positiveInteger(value.workUnits)
    || !positiveInteger(value.outputBytes)
    || !positiveInteger(value.peakResidentBytes)
    || typeof value.recipeFingerprint !== "string"
    || !SHA_PATTERN.test(value.recipeFingerprint)
    || typeof value.strokeFingerprint !== "string"
    || !SHA_PATTERN.test(value.strokeFingerprint)
    || (
      value.flowFieldHash !== null
      && (
        typeof value.flowFieldHash !== "string"
        || !SHA_PATTERN.test(value.flowFieldHash)
      )
    )
    || typeof value.replayFingerprint !== "string"
    || !SHA_PATTERN.test(value.replayFingerprint)
    || typeof value.artifactHash !== "string"
    || !SHA_PATTERN.test(value.artifactHash)
    || value.failureCode !== null
    || typeof value.receiptHash !== "string"
    || !SHA_PATTERN.test(value.receiptHash)
  ) return null;
  const outputSnapshotResidentBytes = value.outputBytes * 2
    + Math.min(value.outputBytes, MAX_ARTIFACT_HASH_PLANE_BYTES);
  if (
    !Number.isSafeInteger(outputSnapshotResidentBytes)
    || outputSnapshotResidentBytes
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
  ) return null;
  const seen = options.assumeExclusiveBufferOwnership ? new Set<ArrayBuffer>() : null;
  const artifact = await copyArtifactCooperatively(
    value.artifact,
    options,
    value.outputBytes,
    seen,
  );
  if (!artifact) return null;
  const connectorSegmentCount = artifact.connectors
    ? artifact.connectors.segments.length / 4
    : 0;
  const pathPointCount = artifact.path.positions.length / 2;
  if (
    value.mode !== artifact.mode
    || value.seed !== artifact.seed
    || value.spawnCount !== artifact.spawnCount
    || value.pathPointCount !== pathPointCount
    || value.connectorSegmentCount !== connectorSegmentCount
    || value.workUnits !== pathPointCount + connectorSegmentCount
    || value.outputBytes !== artifact.outputBytes
    || value.outputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
    || value.peakResidentBytes
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
    || value.recipeFingerprint !== artifact.recipeFingerprint
    || value.strokeFingerprint !== artifact.strokeFingerprint
    || value.flowFieldHash !== artifact.flowFieldHash
    || value.replayFingerprint !== artifact.replayFingerprint
    || value.artifactHash !== artifact.artifactHash
  ) return null;
  const record = Object.freeze({
    kind: "studio-physics-particle-brush-receipt" as const,
    revision: 1 as const,
    status: "complete" as const,
    execution: value.execution,
    appendPolicy: "prefix-validated-fixed-station-exact" as const,
    appendSourceArtifactHash:
      value.appendSourceArtifactHash as `sha256:${string}` | null,
    epoch: value.epoch,
    sequence: value.sequence,
    mode: value.mode,
    seed: value.seed,
    inputSamples: value.inputSamples,
    spawnCount: value.spawnCount,
    appendedSpawnCount: value.appendedSpawnCount,
    pathPointCount: value.pathPointCount,
    connectorSegmentCount: value.connectorSegmentCount,
    workUnits: value.workUnits,
    outputBytes: value.outputBytes,
    peakResidentBytes: value.peakResidentBytes,
    recipeFingerprint: value.recipeFingerprint as `sha256:${string}`,
    strokeFingerprint: value.strokeFingerprint as `sha256:${string}`,
    flowFieldHash: value.flowFieldHash as `sha256:${string}` | null,
    replayFingerprint: value.replayFingerprint as `sha256:${string}`,
    artifactHash: value.artifactHash as `sha256:${string}`,
    failureCode: null,
  });
  if (hashText(JSON.stringify(record)) !== value.receiptHash) return null;
  return Object.freeze({
    ...record,
    receiptHash: value.receiptHash as `sha256:${string}`,
    artifact,
  });
}
