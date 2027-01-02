import type { StudioPhysicsParticleBrushArtifact } from "../studio-physics-particle-brush-provider";
import {
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS,
  STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE,
  addTransferBuffer,
  assertSnapshotCurrent,
  copyFloat32Cooperatively,
  flowFieldFingerprint,
  hashBytes,
  hashBytesCooperatively,
  hashText,
  maximumArtifactPlaneBytes,
  nonNegativeInteger,
  normalizedRecipeFingerprint,
  onlyKeys,
  outputBytesFor,
  ownFloat32,
  plainRecord,
  positiveInteger,
  replayFingerprintFor,
  snapshotRecipe,
  springEdgeCount,
  type StudioPhysicsParticleWorkerExecuteMessage,
  type StudioPhysicsParticleWorkerRequestSnapshot,
  type StudioPhysicsParticleWorkerSnapshotOptions,
  type StudioPhysicsParticleWorkerWireFlowField,
} from "./protocol-types-and-primitives";
import {
  canonicalWireStations,
  canonicalWireStationsCooperatively,
  copyFlowField,
  copyFlowFieldCooperatively,
  packedStrokeLength,
} from "./protocol-stations-and-flow-field";
import {
  collectArtifactTransfers,
  copyArtifact,
  copyArtifactCooperatively,
} from "./protocol-artifact-snapshot";

export function snapshotStudioPhysicsParticleWorkerRequest(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): StudioPhysicsParticleWorkerRequestSnapshot {
  const seen = options.assumeExclusiveBufferOwnership ? new Set<ArrayBuffer>() : null;
  if (!plainRecord(value)) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  let requestEpoch: unknown;
  let recipeInput: unknown;
  let samplesInput: unknown;
  let flowFieldInput: unknown;
  let appendValue: unknown;
  try {
    if (!onlyKeys(
      value,
      ["requestEpoch", "recipe", "samples"],
      ["flowField", "append"],
    )) return Object.freeze({ ok: false, reason: "invalid-request" });
    requestEpoch = value.requestEpoch;
    recipeInput = value.recipe;
    samplesInput = value.samples;
    flowFieldInput = value.flowField;
    appendValue = value.append;
  } catch {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  if (
    !positiveInteger(requestEpoch)
    || !(samplesInput instanceof Float32Array)
    || !(samplesInput.buffer instanceof ArrayBuffer)
    || samplesInput.length
      % STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE !== 0
  ) return Object.freeze({ ok: false, reason: "invalid-request" });
  const sampleCount = samplesInput.length
    / STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
  if (
    sampleCount < 2
    || sampleCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSamples
  ) {
    return Object.freeze({
      ok: false,
      reason: sampleCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSamples
        ? "budget-exceeded"
        : "invalid-request",
    });
  }
  if (!samplesInput.every(Number.isFinite)) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  const samples = ownFloat32(samplesInput, seen);
  for (
    let offset = 0;
    offset < samples.length;
    offset += STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE
  ) {
    if (
      samples[offset + 2] < 0
      || samples[offset + 2] > 1
      || samples[offset + 3] < 0
      || samples[offset + 3] > 1
      || samples[offset + 4] < -1
      || samples[offset + 4] > 1
      || samples[offset + 5] < -1
      || samples[offset + 5] > 1
    ) return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  const recipe = snapshotRecipe(recipeInput);
  if (!recipe) return Object.freeze({ ok: false, reason: "invalid-request" });
  let flowField: StudioPhysicsParticleWorkerWireFlowField | undefined;
  if (flowFieldInput !== undefined) {
    const copied = copyFlowField(flowFieldInput, seen);
    if (!copied) return Object.freeze({ ok: false, reason: "invalid-request" });
    flowField = copied;
  }
  let appendInput: Readonly<Record<string, unknown>> | undefined;
  let previousInput: unknown;
  let previousOutputBytes = 0;
  if (appendValue !== undefined) {
    if (
      !plainRecord(appendValue)
      || !onlyKeys(appendValue, ["previous"])
    ) return Object.freeze({ ok: false, reason: "invalid-request" });
    appendInput = appendValue;
    previousInput = appendInput.previous;
    if (!plainRecord(previousInput)) {
      return Object.freeze({ ok: false, reason: "invalid-request" });
    }
    try {
      const declaredBytes = previousInput.outputBytes;
      if (
        !nonNegativeInteger(declaredBytes)
        || declaredBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
      ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
      previousOutputBytes = declaredBytes;
    } catch {
      return Object.freeze({ ok: false, reason: "invalid-request" });
    }
  }
  const strokeLength = packedStrokeLength(samples);
  if (!Number.isFinite(strokeLength) || strokeLength <= 0) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  const spawnCount = Math.floor(
    (strokeLength + recipe.common.spawnSpacing * 1e-9)
      / recipe.common.spawnSpacing,
  ) + 1;
  const steps = recipe.mode === "flow"
    ? recipe.flow?.lifetimeSteps ?? 0
    : recipe.mode === "orbital"
      ? recipe.orbital?.steps ?? 0
      : recipe.springNet?.steps ?? 0;
  if (
    !positiveInteger(spawnCount)
    || spawnCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSpawnStations
    || !positiveInteger(steps)
    || steps > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxStepsPerSpawn
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
  const pathPointCount = spawnCount * recipe.common.count * steps;
  const edgeCount = springEdgeCount(recipe.common.count, recipe);
  const connectorSegmentCount = spawnCount * edgeCount * steps;
  const workUnits = pathPointCount + connectorSegmentCount;
  const maximumOutputBytes = outputBytesFor(
    spawnCount,
    pathPointCount,
    connectorSegmentCount,
  );
  if (
    !Number.isSafeInteger(pathPointCount)
    || pathPointCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxPathPoints
    || !Number.isSafeInteger(connectorSegmentCount)
    || connectorSegmentCount
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxConnectorSegments
    || !Number.isSafeInteger(workUnits)
    || workUnits > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxWorkUnits
    || !Number.isSafeInteger(maximumOutputBytes)
    || maximumOutputBytes
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
  const inputBytes = samples.byteLength
    + (flowField?.heights.byteLength ?? 0)
    + previousOutputBytes;
  const flowBytes = flowField?.heights.byteLength ?? 0;
  const stationScratchBytes = spawnCount * 8 * Float32Array.BYTES_PER_ELEMENT;
  const sampleScratchBytes = sampleCount * 7 * Float64Array.BYTES_PER_ELEMENT;
  const stateScratchBytes = recipe.common.count
      * 9
      * Float64Array.BYTES_PER_ELEMENT
    + edgeCount * Float64Array.BYTES_PER_ELEMENT;
  const hashScratchBytes = Math.max(
    flowBytes,
    previousOutputBytes,
    maximumArtifactPlaneBytes(
      spawnCount,
      pathPointCount,
      connectorSegmentCount,
    ),
  );
  const residentBytes = inputBytes * 2
    + previousOutputBytes
    + flowBytes
    + maximumOutputBytes * 2
    + stationScratchBytes
    + sampleScratchBytes
    + stateScratchBytes
    + hashScratchBytes;
  if (
    !Number.isSafeInteger(inputBytes)
    || inputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxInputBytes
    || !Number.isSafeInteger(residentBytes)
    || residentBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
  let append:
    Readonly<{ previous: StudioPhysicsParticleBrushArtifact }>
    | undefined;
  if (appendInput) {
    const previous = copyArtifact(previousInput, previousOutputBytes, seen);
    if (!previous) return Object.freeze({ ok: false, reason: "invalid-request" });
    if (
      previous.mode !== recipe.mode
      || previous.seed !== recipe.seed
      || previous.count !== recipe.common.count
      || previous.stepsPerSpawn !== steps
      || previous.spawnCount > spawnCount
    ) return Object.freeze({ ok: false, reason: "invalid-request" });
    append = Object.freeze({ previous });
  }
  const canonicalStations = canonicalWireStations(
    samples,
    recipe.common.spawnSpacing,
  );
  if (canonicalStations.length !== spawnCount * 8) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  const recipeFingerprint = normalizedRecipeFingerprint(recipe);
  const strokeFingerprint = hashBytes(canonicalStations);
  const flowFieldHash = flowFieldFingerprint(flowField);
  const replayFingerprint = replayFingerprintFor(
    recipeFingerprint,
    strokeFingerprint,
    flowFieldHash,
  );
  return Object.freeze({
    ok: true,
    request: Object.freeze({
      requestEpoch,
      recipe,
      samples,
      ...(flowField ? { flowField } : {}),
      ...(append ? { append } : {}),
    }),
    inputBytes,
    maximumOutputBytes,
    residentBytes,
    workUnits,
    spawnCount,
    pathPointCount,
    connectorSegmentCount,
    recipeFingerprint,
    strokeFingerprint,
    flowFieldHash,
    replayFingerprint,
  });
}

async function snapshotStudioPhysicsParticleWorkerBaseCooperatively(
  input: Readonly<{
    requestEpoch: unknown;
    recipe: unknown;
    samples: unknown;
    flowField: unknown;
  }>,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
  seen: Set<ArrayBuffer> | null = null,
): Promise<StudioPhysicsParticleWorkerRequestSnapshot> {
  assertSnapshotCurrent(options);
  const { requestEpoch, recipe: recipeInput, samples: samplesInput } = input;
  if (
    !positiveInteger(requestEpoch)
    || !(samplesInput instanceof Float32Array)
    || !(samplesInput.buffer instanceof ArrayBuffer)
    || samplesInput.length
      % STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE !== 0
  ) return Object.freeze({ ok: false, reason: "invalid-request" });
  const sampleCount = samplesInput.length
    / STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
  if (
    sampleCount < 2
    || sampleCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSamples
  ) {
    return Object.freeze({
      ok: false,
      reason: sampleCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSamples
        ? "budget-exceeded"
        : "invalid-request",
    });
  }

  const recipe = snapshotRecipe(recipeInput);
  if (!recipe) return Object.freeze({ ok: false, reason: "invalid-request" });
  const samples = await copyFloat32Cooperatively(
    samplesInput,
    options,
    (entry, index) => {
      if (!Number.isFinite(entry)) return false;
      const channel = index % STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
      if (channel === 2 || channel === 3) return entry >= 0 && entry <= 1;
      if (channel === 4 || channel === 5) return entry >= -1 && entry <= 1;
      return true;
    },
    seen,
  );
  if (!samples) return Object.freeze({ ok: false, reason: "invalid-request" });
  assertSnapshotCurrent(options);

  let flowField: StudioPhysicsParticleWorkerWireFlowField | undefined;
  if (input.flowField !== undefined) {
    const copied = await copyFlowFieldCooperatively(input.flowField, options, seen);
    if (!copied) return Object.freeze({ ok: false, reason: "invalid-request" });
    flowField = copied;
  }
  const stationSnapshot = await canonicalWireStationsCooperatively(
    samples,
    recipe.common.spawnSpacing,
    options,
  );
  if (!stationSnapshot.ok) return stationSnapshot;
  const { stations: canonicalStations } = stationSnapshot;
  const spawnCount = canonicalStations.length / 8;
  const steps = recipe.mode === "flow"
    ? recipe.flow?.lifetimeSteps ?? 0
    : recipe.mode === "orbital"
      ? recipe.orbital?.steps ?? 0
      : recipe.springNet?.steps ?? 0;
  if (
    !positiveInteger(steps)
    || steps > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxStepsPerSpawn
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
  const pathPointCount = spawnCount * recipe.common.count * steps;
  const edgeCount = springEdgeCount(recipe.common.count, recipe);
  const connectorSegmentCount = spawnCount * edgeCount * steps;
  const workUnits = pathPointCount + connectorSegmentCount;
  const maximumOutputBytes = outputBytesFor(
    spawnCount,
    pathPointCount,
    connectorSegmentCount,
  );
  if (
    !Number.isSafeInteger(pathPointCount)
    || pathPointCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxPathPoints
    || !Number.isSafeInteger(connectorSegmentCount)
    || connectorSegmentCount
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxConnectorSegments
    || !Number.isSafeInteger(workUnits)
    || workUnits > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxWorkUnits
    || !Number.isSafeInteger(maximumOutputBytes)
    || maximumOutputBytes
      > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });

  const flowBytes = flowField?.heights.byteLength ?? 0;
  const inputBytes = samples.byteLength + flowBytes;
  const stationScratchBytes =
    spawnCount * 8 * Float32Array.BYTES_PER_ELEMENT;
  const sampleScratchBytes =
    sampleCount * 7 * Float64Array.BYTES_PER_ELEMENT;
  const stateScratchBytes = recipe.common.count
      * 9
      * Float64Array.BYTES_PER_ELEMENT
    + edgeCount * Float64Array.BYTES_PER_ELEMENT;
  const hashScratchBytes = Math.max(
    flowBytes,
    maximumArtifactPlaneBytes(
      spawnCount,
      pathPointCount,
      connectorSegmentCount,
    ),
  );
  const residentBytes = inputBytes * 2
    + flowBytes
    + maximumOutputBytes * 2
    + stationScratchBytes
    + sampleScratchBytes
    + stateScratchBytes
    + hashScratchBytes;
  if (
    !Number.isSafeInteger(inputBytes)
    || inputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxInputBytes
    || !Number.isSafeInteger(residentBytes)
    || residentBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });

  const recipeFingerprint = normalizedRecipeFingerprint(recipe);
  const strokeFingerprint = await hashBytesCooperatively(
    canonicalStations,
    options,
  );
  let flowFieldHash: `sha256:${string}` | null = null;
  if (flowField) {
    const heightsHash = await hashBytesCooperatively(flowField.heights, options);
    flowFieldHash = hashText(JSON.stringify({
      width: flowField.width,
      height: flowField.height,
      originX: flowField.originX,
      originY: flowField.originY,
      cellSize: flowField.cellSize,
      heightsHash,
    }));
  }
  assertSnapshotCurrent(options);
  const replayFingerprint = replayFingerprintFor(
    recipeFingerprint,
    strokeFingerprint,
    flowFieldHash,
  );
  return Object.freeze({
    ok: true,
    request: Object.freeze({
      requestEpoch,
      recipe,
      samples,
      ...(flowField ? { flowField } : {}),
    }),
    inputBytes,
    maximumOutputBytes,
    residentBytes,
    workUnits,
    spawnCount,
    pathPointCount,
    connectorSegmentCount,
    recipeFingerprint,
    strokeFingerprint,
    flowFieldHash,
    replayFingerprint,
  });
}

export async function snapshotStudioPhysicsParticleWorkerRequestCooperatively(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): Promise<StudioPhysicsParticleWorkerRequestSnapshot> {
  assertSnapshotCurrent(options);
  if (!plainRecord(value)) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  let requestEpoch: unknown;
  let recipe: unknown;
  let samples: unknown;
  let flowField: unknown;
  let append: unknown;
  try {
    if (!onlyKeys(
      value,
      ["requestEpoch", "recipe", "samples"],
      ["flowField", "append"],
    )) return Object.freeze({ ok: false, reason: "invalid-request" });
    requestEpoch = value.requestEpoch;
    recipe = value.recipe;
    samples = value.samples;
    flowField = value.flowField;
    append = value.append;
  } catch {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  assertSnapshotCurrent(options);
  const seen = options.assumeExclusiveBufferOwnership ? new Set<ArrayBuffer>() : null;
  const base = await snapshotStudioPhysicsParticleWorkerBaseCooperatively({
    requestEpoch,
    recipe,
    samples,
    flowField,
  }, options, seen);
  assertSnapshotCurrent(options);
  if (!base.ok || append === undefined) return base;
  if (!plainRecord(append) || !onlyKeys(append, ["previous"])) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  const previousInput = append.previous;
  if (!plainRecord(previousInput)) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  let previousOutputBytes: unknown;
  try {
    previousOutputBytes = previousInput.outputBytes;
  } catch {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  if (
    !nonNegativeInteger(previousOutputBytes)
    || previousOutputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxOutputBytes
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
  const flowBytes = base.request.flowField?.heights.byteLength ?? 0;
  const stationScratchBytes =
    base.spawnCount * 8 * Float32Array.BYTES_PER_ELEMENT;
  const sampleCount =
    base.request.samples.length / STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
  const sampleScratchBytes =
    sampleCount * 7 * Float64Array.BYTES_PER_ELEMENT;
  const edgeCount = springEdgeCount(
    base.request.recipe.common.count,
    base.request.recipe,
  );
  const stateScratchBytes = base.request.recipe.common.count
      * 9
      * Float64Array.BYTES_PER_ELEMENT
    + edgeCount * Float64Array.BYTES_PER_ELEMENT;
  const inputBytes = base.inputBytes + previousOutputBytes;
  const hashScratchBytes = Math.max(
    flowBytes,
    previousOutputBytes,
    maximumArtifactPlaneBytes(
      base.spawnCount,
      base.pathPointCount,
      base.connectorSegmentCount,
    ),
  );
  const residentBytes = inputBytes * 2
    + previousOutputBytes
    + flowBytes
    + base.maximumOutputBytes * 2
    + stationScratchBytes
    + sampleScratchBytes
    + stateScratchBytes
    + hashScratchBytes;
  if (
    !Number.isSafeInteger(inputBytes)
    || inputBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxInputBytes
    || !Number.isSafeInteger(residentBytes)
    || residentBytes > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxResidentBytes
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });
  const previous = await copyArtifactCooperatively(
    previousInput,
    options,
    previousOutputBytes,
    seen,
  );
  if (
    !previous
    || previous.mode !== base.request.recipe.mode
    || previous.seed !== base.request.recipe.seed
    || previous.count !== base.request.recipe.common.count
    || previous.stepsPerSpawn !== (
      base.request.recipe.mode === "flow"
        ? base.request.recipe.flow?.lifetimeSteps
        : base.request.recipe.mode === "orbital"
          ? base.request.recipe.orbital?.steps
          : base.request.recipe.springNet?.steps
    )
    || previous.spawnCount > base.spawnCount
  ) return Object.freeze({ ok: false, reason: "invalid-request" });
  return Object.freeze({
    ...base,
    request: Object.freeze({
      ...base.request,
      append: Object.freeze({ previous }),
    }),
    inputBytes,
    residentBytes,
  });
}

export function studioPhysicsParticleWorkerRequestTransfers(
  message: StudioPhysicsParticleWorkerExecuteMessage,
): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  addTransferBuffer(buffers, message.request.samples);
  if (message.request.flowField) {
    addTransferBuffer(buffers, message.request.flowField.heights);
  }
  if (message.request.append) {
    collectArtifactTransfers(message.request.append.previous, buffers);
  }
  return [...buffers];
}
