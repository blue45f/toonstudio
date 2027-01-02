import type {
  StudioPhysicsParticleBrushRequest,
  StudioPhysicsParticleFlowField,
  StudioPhysicsParticleStrokeSample,
} from "../studio-physics-particle-brush-provider";
import {
  COOPERATIVE_COPY_BYTES,
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS,
  STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE,
  StudioPhysicsParticleWorkerSnapshotCancelled,
  assertSnapshotCurrent,
  copyFloat32Cooperatively,
  finite,
  onlyKeys,
  ownFloat32,
  plainRecord,
  positiveInteger,
  yieldToEventLoop,
  type StudioPhysicsParticleWorkerSnapshotOptions,
  type StudioPhysicsParticleWorkerWireFlowField,
  type StudioPhysicsParticleWorkerWireRequest,
} from "./protocol-types-and-primitives";

export function canonicalWireStations(
  samples: Float32Array,
  spawnSpacing: number,
): Float32Array {
  const stride = STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
  const retainedOffsets: number[] = [];
  for (let offset = 0; offset < samples.length; offset += stride) {
    const previousOffset = retainedOffsets.at(-1);
    if (
      previousOffset !== undefined
      && Math.hypot(
        samples[offset] - samples[previousOffset],
        samples[offset + 1] - samples[previousOffset + 1],
      ) <= 1e-7
    ) {
      retainedOffsets[retainedOffsets.length - 1] = offset;
    } else {
      retainedOffsets.push(offset);
    }
  }
  if (retainedOffsets.length < 2) return new Float32Array();
  const cumulative = new Float64Array(retainedOffsets.length);
  let totalLength = 0;
  for (let index = 1; index < retainedOffsets.length; index += 1) {
    const previous = retainedOffsets[index - 1];
    const current = retainedOffsets[index];
    totalLength += Math.hypot(
      samples[current] - samples[previous],
      samples[current + 1] - samples[previous + 1],
    );
    cumulative[index] = totalLength;
  }
  const spawnCount = Math.floor(
    (totalLength + spawnSpacing * 1e-9) / spawnSpacing,
  ) + 1;
  const stations = new Float32Array(spawnCount * 8);
  let segment = 0;
  for (let spawn = 0; spawn < spawnCount; spawn += 1) {
    const distance = Math.min(totalLength, spawn * spawnSpacing);
    while (
      segment + 1 < cumulative.length - 1
      && cumulative[segment + 1] < distance
    ) segment += 1;
    const start = retainedOffsets[segment];
    const end = retainedOffsets[segment + 1];
    const segmentLength = cumulative[segment + 1] - cumulative[segment];
    const amount = segmentLength <= 1e-7
      ? 0
      : Math.min(
        1,
        Math.max(0, (distance - cumulative[segment]) / segmentLength),
      );
    const dx = samples[end] - samples[start];
    const dy = samples[end + 1] - samples[start + 1];
    const inverseLength = 1 / Math.max(1e-7, Math.hypot(dx, dy));
    const stationOffset = spawn * 8;
    stations[stationOffset] = Math.fround(samples[start] + dx * amount);
    stations[stationOffset + 1] =
      Math.fround(samples[start + 1] + dy * amount);
    stations[stationOffset + 2] = Math.fround(dx * inverseLength);
    stations[stationOffset + 3] = Math.fround(dy * inverseLength);
    for (let channel = 2; channel < stride; channel += 1) {
      stations[stationOffset + channel + 2] = Math.fround(
        samples[start + channel]
          + (samples[end + channel] - samples[start + channel]) * amount,
      );
    }
  }
  return stations;
}

export async function canonicalWireStationsCooperatively(
  samples: Float32Array,
  spawnSpacing: number,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
): Promise<
  | Readonly<{ ok: true; stations: Float32Array; totalLength: number }>
  | Readonly<{ ok: false; reason: "invalid-request" | "budget-exceeded" }>
> {
  const stride = STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
  const sampleCount = samples.length / stride;
  const sampleChunk = Math.max(
    1,
    Math.floor(COOPERATIVE_COPY_BYTES / (stride * Float32Array.BYTES_PER_ELEMENT)),
  );
  const retainedOffsets = new Uint32Array(sampleCount);
  let retainedCount = 0;
  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
    const offset = sampleIndex * stride;
    const previousOffset = retainedCount > 0
      ? retainedOffsets[retainedCount - 1]
      : undefined;
    if (
      previousOffset !== undefined
      && Math.hypot(
        samples[offset] - samples[previousOffset],
        samples[offset + 1] - samples[previousOffset + 1],
      ) <= 1e-7
    ) {
      retainedOffsets[retainedCount - 1] = offset;
    } else {
      retainedOffsets[retainedCount] = offset;
      retainedCount += 1;
    }
    if (
      sampleIndex + 1 < sampleCount
      && (sampleIndex + 1) % sampleChunk === 0
    ) {
      await yieldToEventLoop(options);
      assertSnapshotCurrent(options);
    }
  }
  if (retainedCount < 2) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }

  const cumulative = new Float64Array(retainedCount);
  let totalLength = 0;
  for (let index = 1; index < retainedCount; index += 1) {
    const previous = retainedOffsets[index - 1];
    const current = retainedOffsets[index];
    totalLength += Math.hypot(
      samples[current] - samples[previous],
      samples[current + 1] - samples[previous + 1],
    );
    cumulative[index] = totalLength;
    if (index + 1 < retainedCount && (index + 1) % sampleChunk === 0) {
      await yieldToEventLoop(options);
      assertSnapshotCurrent(options);
    }
  }
  if (!Number.isFinite(totalLength) || totalLength <= 0) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  const spawnCount = Math.floor(
    (totalLength + spawnSpacing * 1e-9) / spawnSpacing,
  ) + 1;
  if (
    !positiveInteger(spawnCount)
    || spawnCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSpawnStations
  ) return Object.freeze({ ok: false, reason: "budget-exceeded" });

  const stations = new Float32Array(spawnCount * 8);
  const stationChunk = Math.max(
    1,
    Math.floor(COOPERATIVE_COPY_BYTES / (8 * Float32Array.BYTES_PER_ELEMENT)),
  );
  let segment = 0;
  for (let spawn = 0; spawn < spawnCount; spawn += 1) {
    const distance = Math.min(totalLength, spawn * spawnSpacing);
    while (
      segment + 1 < retainedCount - 1
      && cumulative[segment + 1] < distance
    ) segment += 1;
    const start = retainedOffsets[segment];
    const end = retainedOffsets[segment + 1];
    const segmentLength = cumulative[segment + 1] - cumulative[segment];
    const amount = segmentLength <= 1e-7
      ? 0
      : Math.min(
        1,
        Math.max(0, (distance - cumulative[segment]) / segmentLength),
      );
    const dx = samples[end] - samples[start];
    const dy = samples[end + 1] - samples[start + 1];
    const inverseLength = 1 / Math.max(1e-7, Math.hypot(dx, dy));
    const stationOffset = spawn * 8;
    stations[stationOffset] = Math.fround(samples[start] + dx * amount);
    stations[stationOffset + 1] =
      Math.fround(samples[start + 1] + dy * amount);
    stations[stationOffset + 2] = Math.fround(dx * inverseLength);
    stations[stationOffset + 3] = Math.fround(dy * inverseLength);
    for (let channel = 2; channel < stride; channel += 1) {
      stations[stationOffset + channel + 2] = Math.fround(
        samples[start + channel]
          + (samples[end + channel] - samples[start + channel]) * amount,
      );
    }
    if (spawn + 1 < spawnCount && (spawn + 1) % stationChunk === 0) {
      await yieldToEventLoop(options);
      assertSnapshotCurrent(options);
    }
  }
  assertSnapshotCurrent(options);
  return Object.freeze({ ok: true, stations, totalLength });
}

export function packedStrokeLength(samples: Float32Array): number {
  let length = 0;
  for (
    let offset = STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE;
    offset < samples.length;
    offset += STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE
  ) {
    length += Math.hypot(
      samples[offset] - samples[offset - STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE],
      samples[offset + 1]
        - samples[offset + 1 - STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE],
    );
  }
  return length;
}

export function packStudioPhysicsParticleWorkerSamples(
  samples: readonly StudioPhysicsParticleStrokeSample[],
): Float32Array {
  if (
    !Array.isArray(samples)
    || samples.length < 2
    || samples.length > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSamples
  ) {
    throw new TypeError("Particle Worker samples are outside their budget");
  }
  const packed = new Float32Array(
    samples.length * STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE,
  );
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    const values = [
      sample?.x,
      sample?.y,
      sample?.pressure ?? 1,
      sample?.speed ?? 0,
      sample?.tiltX ?? 0,
      sample?.tiltY ?? 0,
    ];
    if (
      !values.every(finite)
      || values[2] < 0
      || values[2] > 1
      || values[3] < 0
      || values[3] > 1
      || values[4] < -1
      || values[4] > 1
      || values[5] < -1
      || values[5] > 1
    ) throw new TypeError("Particle Worker sample values are invalid");
    packed.set(values, index * STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE);
  }
  return packed;
}

export function copyFlowField(
  value: unknown,
  seen: Set<ArrayBuffer> | null = null,
): StudioPhysicsParticleWorkerWireFlowField | null {
  try {
    if (
      !plainRecord(value)
      || !onlyKeys(
        value,
        ["width", "height", "originX", "originY", "cellSize", "heights"],
      )
    ) return null;
    const width = value.width;
    const height = value.height;
    const originX = value.originX;
    const originY = value.originY;
    const cellSize = value.cellSize;
    if (
      !positiveInteger(width)
      || !positiveInteger(height)
      || width < 2
      || height < 2
      || !finite(originX)
      || !finite(originY)
      || !finite(cellSize)
      || cellSize <= 0
    ) return null;
    const cellCount = width * height;
    if (
      !Number.isSafeInteger(cellCount)
      || cellCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxFlowCells
    ) return null;
    const heights = value.heights;
    if (
      !(heights instanceof Float32Array)
      || !(heights.buffer instanceof ArrayBuffer)
      || heights.length !== cellCount
      || heights.byteLength
        !== cellCount * Float32Array.BYTES_PER_ELEMENT
      || !heights.every(Number.isFinite)
    ) return null;
    return Object.freeze({
      width,
      height,
      originX,
      originY,
      cellSize,
      heights: ownFloat32(heights, seen),
    });
  } catch {
    return null;
  }
}

export async function copyFlowFieldCooperatively(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
  seen: Set<ArrayBuffer> | null = null,
): Promise<StudioPhysicsParticleWorkerWireFlowField | null> {
  assertSnapshotCurrent(options);
  try {
    if (
      !plainRecord(value)
      || !onlyKeys(
        value,
        ["width", "height", "originX", "originY", "cellSize", "heights"],
      )
    ) return null;
    const width = value.width;
    const height = value.height;
    const originX = value.originX;
    const originY = value.originY;
    const cellSize = value.cellSize;
    if (
      !positiveInteger(width)
      || !positiveInteger(height)
      || width < 2
      || height < 2
      || !finite(originX)
      || !finite(originY)
      || !finite(cellSize)
      || cellSize <= 0
    ) return null;
    const cellCount = width * height;
    if (
      !Number.isSafeInteger(cellCount)
      || cellCount > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxFlowCells
    ) return null;
    const source = value.heights;
    if (
      !(source instanceof Float32Array)
      || !(source.buffer instanceof ArrayBuffer)
      || source.length !== cellCount
      || source.byteLength !== cellCount * Float32Array.BYTES_PER_ELEMENT
    ) return null;
    const heights = await copyFloat32Cooperatively(source, options, undefined, seen);
    if (!heights) return null;
    assertSnapshotCurrent(options);
    return Object.freeze({
      width,
      height,
      originX,
      originY,
      cellSize,
      heights,
    });
  } catch (error) {
    if (error instanceof StudioPhysicsParticleWorkerSnapshotCancelled) {
      throw error;
    }
    return null;
  }
}

export function studioPhysicsParticleWireRequestToProviderRequest(
  request: StudioPhysicsParticleWorkerWireRequest,
  signal: AbortSignal,
): StudioPhysicsParticleBrushRequest {
  const samples: StudioPhysicsParticleStrokeSample[] = [];
  for (
    let offset = 0;
    offset < request.samples.length;
    offset += STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE
  ) {
    samples.push(Object.freeze({
      x: request.samples[offset],
      y: request.samples[offset + 1],
      pressure: request.samples[offset + 2],
      speed: request.samples[offset + 3],
      tiltX: request.samples[offset + 4],
      tiltY: request.samples[offset + 5],
    }));
  }
  let flowField: StudioPhysicsParticleFlowField | undefined;
  if (request.flowField) {
    flowField = Object.freeze({
      ...request.flowField,
      heights: request.flowField.heights,
    });
  }
  return Object.freeze({
    recipe: request.recipe,
    samples: Object.freeze(samples),
    ...(flowField ? { flowField } : {}),
    ...(request.append ? { append: request.append } : {}),
    epoch: request.requestEpoch,
    signal,
  });
}
