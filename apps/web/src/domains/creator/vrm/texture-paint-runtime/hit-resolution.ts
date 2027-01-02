import type * as THREE from "three";

import {
  failure,
  success,
  type StudioVrmTexturePaintRuntimeResult,
} from "../studio-vrm-texture-paint-history-snapshot";
import { studioVrmMaterialSupportsPaintChannel } from "../studio-vrm-texture-paint-material";
import {
  buildSurfaceProjectionFromHit,
  collectGeometryPrewarmJobs,
  finiteUv,
  finiteWorld,
  isUsableFaceIndex,
  materialAtHit,
  objectBelongsToScene,
  paintWrapOptions,
  resolveHitIslandAndDensity,
  sameResolvedBaseColorHit,
  sampleResolvedTextureColor,
  textureSamplingSignature,
  textureWrapMode,
  type GeometryPrewarmJob,
  type StudioVrmTexturePaintColorSample,
  type StudioVrmTexturePaintSurfaceProjection,
  type TextureSamplingSignature,
} from "../studio-vrm-texture-paint-projection";
import type {
  ResolvedBaseColorHit,
  ResolvedPaintHit,
  RuntimeState,
  StudioVrmTexturePaintColorSampleInput,
  StudioVrmTexturePaintRayHit,
} from "./runtime-contracts";
import {
  failRuntime,
  publishRuntimeState,
  readSourceTexture,
} from "./target-lifecycle";

export async function prewarmSceneGeometry(state: RuntimeState): Promise<void> {
  // Construction stays deterministic and cheap; geometry snapshotting starts after the runtime
  // is returned. Jobs are deliberately sequential to cap transferable copies and Worker memory.
  await Promise.resolve();
  const signal = state.geometryPrewarmController.signal;
  if (state.disposed || signal.aborted) return;
  let jobs: readonly GeometryPrewarmJob[];
  try {
    jobs = collectGeometryPrewarmJobs(
      state.scene,
      state.options.maxGeometryIndexTriangles,
    );
  } catch {
    return;
  }
  for (const job of jobs) {
    if (state.disposed || signal.aborted) return;
    try {
      await state.options.precomputeGeometryIndex(job.geometry, {
        uvAttribute: job.uvAttribute,
        maxTriangles: state.options.maxGeometryIndexTriangles,
        signal,
        executionBackend: "worker",
      });
    } catch {
      // Worker availability, abort, timeout, stale geometry, and malformed custom geometry all
      // fail closed. Pointer input keeps face-local identity without rebuilding topology.
    }
  }
}

export function resolveBaseColorHit(
  state: RuntimeState,
  hit: StudioVrmTexturePaintRayHit,
  captureSamplingSignature = false,
): StudioVrmTexturePaintRuntimeResult<ResolvedBaseColorHit> {
  const object = hit.object as THREE.Object3D & { readonly isMesh?: unknown };
  if (object?.isMesh !== true) return failure("mesh-missing");
  if (!objectBelongsToScene(object, state.scene)) return failure("hit-outside-scene");
  const material = materialAtHit(object as THREE.Mesh, hit);
  if (!material) return failure("material-missing");
  if (!state.materialView.accepts(material)) return failure("target-mismatch");

  let map: THREE.Texture | null;
  try {
    if (!studioVrmMaterialSupportsPaintChannel(material, state.selectedChannel)) return failure("channel-unsupported");
    map = state.presentation?.peek(material, state.selectedChannel)?.texture ?? state.materialChannels.get(material, state.selectedChannel);
  } catch {
    return failure("material-missing");
  }
  if (!map?.isTexture) return failure("map-missing");
  const target = state.targetsByPainted.get(map) ?? state.targetsByOriginal.get(map) ?? null;
  if (target && !target.valid) return failure("target-invalid");
  const sourceTexture = target?.originalTexture ?? map;
  const effectiveTexture = target?.paintedTexture ?? map;
  let textureChannel: number;
  try {
    textureChannel = effectiveTexture.channel;
  } catch {
    return failure("source-unreadable");
  }
  if (textureChannel !== 0 && textureChannel !== 1) {
    return failure("uv-missing");
  }
  const uv = finiteUv(textureChannel === 1 ? hit.uv1 : hit.uv);
  if (!uv) return failure("uv-missing");
  try {
    if (effectiveTexture.matrixAutoUpdate) effectiveTexture.updateMatrix();
    uv.applyMatrix3(effectiveTexture.matrix);
  } catch {
    return failure("uv-missing");
  }
  if (!Number.isFinite(uv.x) || !Number.isFinite(uv.y)) return failure("uv-missing");
  let samplingSignature: TextureSamplingSignature | null = null;
  let wrapS: THREE.Wrapping;
  let wrapT: THREE.Wrapping;
  try {
    if (captureSamplingSignature) {
      samplingSignature = textureSamplingSignature(effectiveTexture);
      wrapS = samplingSignature.wrapS;
      wrapT = samplingSignature.wrapT;
    } else {
      // A matrix-array signature is necessary only across an async sample read. Avoid allocating
      // it for every high-frequency brush pointermove.
      wrapS = effectiveTexture.wrapS;
      wrapT = effectiveTexture.wrapT;
    }
  } catch {
    return failure("source-unreadable");
  }
  return success({
    material,
    sourceTexture,
    effectiveTexture,
    target,
    uv: Object.freeze({ u: uv.x, v: uv.y }),
    wrapU: textureWrapMode(wrapS),
    wrapV: textureWrapMode(wrapT),
    samplingSignature,
  });
}

export function resolvePaintHit(
  state: RuntimeState,
  hit: StudioVrmTexturePaintRayHit,
  pressure: number | undefined,
): StudioVrmTexturePaintRuntimeResult<ResolvedPaintHit> {
  const baseResult = resolveBaseColorHit(state, hit);
  if (!baseResult.ok) return baseResult;
  const base = baseResult.value;
  const object = hit.object as THREE.Mesh;
  const {
    effectiveTexture,
    material,
    sourceTexture,
    target,
    uv,
  } = base;
  const uvAttribute = effectiveTexture.channel === 1 ? "uv1" : "uv";

  const world = finiteWorld(hit.point);
  const faceIndexProvided = hit.faceIndex !== undefined && hit.faceIndex !== null;
  if (faceIndexProvided && !isUsableFaceIndex(hit.faceIndex)) {
    return failure("uv-missing");
  }
  const { islandId, texelsPerWorldUnit, guidance } = resolveHitIslandAndDensity({
    object,
    material,
    sourceTexture,
    effectiveTexture,
    targetSize: target?.size ?? null,
    faceIndex: hit.faceIndex,
    uvAttribute,
    maxGeometryIndexTriangles: state.options.maxGeometryIndexTriangles,
  });
  if (guidance) state.lastGuidance = guidance;
  return success({
    ...base,
    sample: {
      uv,
      ...(pressure === undefined ? {} : { pressure }),
      islandId,
      ...(world ? { world } : {}),
      ...(texelsPerWorldUnit === undefined ? {} : { texelsPerWorldUnit }),
    },
    paintWrap: paintWrapOptions(effectiveTexture),
  });
}

export function surfaceProjectionFromResolved(
  resolved: ResolvedPaintHit,
  hit: StudioVrmTexturePaintRayHit,
): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintSurfaceProjection> {
  const target = resolved.target;
  if (!target) return failure("target-invalid");
  return buildSurfaceProjectionFromHit({
    targetSize: target.size,
    sample: resolved.sample,
    wrapU: resolved.wrapU,
    wrapV: resolved.wrapV,
    material: resolved.material,
    hit,
  });
}

export async function sampleBaseColorInState(
  state: RuntimeState,
  input: StudioVrmTexturePaintColorSampleInput,
): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintColorSample>> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  if (input.signal?.aborted) return failRuntime(state, "source-read-aborted");

  state.lastGuidance = null;
  const hitResult = resolveBaseColorHit(state, input.hit, true);
  if (!hitResult.ok) return failRuntime(state, hitResult.error.code);
  const resolved = hitResult.value;
  const displayed = state.presentation?.peek(resolved.material, state.selectedChannel);
  if (resolved.target || displayed) {
    const sampled = sampleResolvedTextureColor(
      resolved,
      resolved.target?.imageData.data ?? displayed!.image.data,
      resolved.target?.size ?? displayed!.image,
    );
    if (!sampled.ok) return failRuntime(state, sampled.error.code);
    state.lastError = null;
    state.lastGuidance = null;
    publishRuntimeState(state);
    return sampled;
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  input.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const request = Object.freeze({ controller });
  state.sampling = request;
  publishRuntimeState(state);
  try {
    const readable = await readSourceTexture(state, resolved.sourceTexture, controller);
    if (state.sampling !== request || state.disposed) {
      return failure(state.disposed ? "disposed" : "stale-completion");
    }
    if (!readable.ok) {
      state.sampling = null;
      return failRuntime(state, readable.error.code);
    }
    const currentHit = resolveBaseColorHit(state, input.hit, true);
    if (!currentHit.ok || !sameResolvedBaseColorHit(resolved, currentHit.value)) {
      state.sampling = null;
      return failRuntime(state, "source-changed");
    }
    const sampled = sampleResolvedTextureColor(
      resolved,
      readable.value.data,
      readable.value,
    );
    state.sampling = null;
    if (!sampled.ok) return failRuntime(state, sampled.error.code);
    state.lastError = null;
    state.lastGuidance = null;
    publishRuntimeState(state);
    return sampled;
  } finally {
    input.signal?.removeEventListener("abort", abortFromCaller);
    if (state.sampling === request) {
      state.sampling = null;
      publishRuntimeState(state);
    }
  }
}
