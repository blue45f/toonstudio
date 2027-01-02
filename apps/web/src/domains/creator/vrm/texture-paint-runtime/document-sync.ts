import type * as THREE from "three";

import {
  isCanonicalStudioVrmTexturePaintBindingDescriptor as isCanonicalBindingDescriptor,
  type StudioVrmTexturePaintBindingDescriptor,
} from "../studio-vrm-texture-paint-binding";
import {
  RGBA_CHANNELS,
  success,
  type StudioVrmTexturePaintRuntimeResult,
  type StudioVrmTexturePaintRuntimeSnapshot,
} from "../studio-vrm-texture-paint-history-snapshot";
import {
  collectSceneMaterialBindings,
  type BaseColorMaterial,
} from "../studio-vrm-texture-paint-material-bindings";
import {
  copyPaintedTexels,
  pixelsEqual,
  type StudioVrmTexturePaintReadableImage,
} from "../studio-vrm-texture-paint-projection";
import { isStudioVrmTextureSize } from "../studio-vrm-texture-uv";
import type {
  PaintTarget,
  RuntimeState,
  StudioVrmTexturePaintExportTarget,
  StudioVrmTexturePaintRehydrateTarget,
} from "./runtime-contracts";
import {
  createPaintTarget,
  failRuntime,
  invalidatePaintTarget,
  publishRuntimeState,
  readSourceTexture,
  syncPaintTarget,
} from "./target-lifecycle";

export function exportPaintedTargetsFromState(
  state: RuntimeState,
  mode: "full" | "paint-only" = "full",
): StudioVrmTexturePaintRuntimeResult<readonly StudioVrmTexturePaintExportTarget[]> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  const exported: StudioVrmTexturePaintExportTarget[] = [];
  const bindingOwners = new Map<string, string>();
  for (const target of state.targets) {
    if (!target.valid) return failRuntime(state, "target-invalid");
    if (pixelsEqual(target.imageData.data, target.originalPixels)) continue;
    const bindingsByIdentity = new Map<string, StudioVrmTexturePaintBindingDescriptor>();
    for (const { descriptor } of target.bindings.values()) {
      const identity = `${descriptor.materialLocator}\u0000${descriptor.textureSlot}`;
      const owner = bindingOwners.get(identity);
      if (owner !== undefined && owner !== target.id) return failRuntime(state, "binding-conflict");
      bindingOwners.set(identity, target.id);
      bindingsByIdentity.set(identity, descriptor);
    }
    const bindings = [...bindingsByIdentity.values()]
      .sort((left, right) => left.bindingKey.localeCompare(right.bindingKey));
    if (bindings.length === 0) return failRuntime(state, "binding-missing");
    exported.push(Object.freeze({
      id: target.id,
      width: target.size.width,
      height: target.size.height,
      pixels: mode === "paint-only" ? copyPaintedTexels(target.imageData.data, target.originalPixels) : target.imageData.data.slice(),
      bindings: Object.freeze(bindings),
    }));
  }
  exported.sort((left, right) =>
    (left.bindings[0]?.bindingKey ?? "").localeCompare(
      right.bindings[0]?.bindingKey ?? "",
    ));
  return success(Object.freeze(exported));
}

/** V3 문서의 전체 표면 버전을 교체한다. 모든 비동기 읽기가 끝난 뒤 한 번에 반영한다. */
export async function replaceDocumentTargetsInState(
  state: RuntimeState,
  inputs: readonly StudioVrmTexturePaintRehydrateTarget[],
  signal?: AbortSignal,
): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot>> {
  const unavailable = () => state.disposed || state.sampling || state.filling || state.pending || state.active || state.surfaceSession;
  if (unavailable()) return failRuntime(state, state.disposed ? "disposed" : "pointer-active");
  if (signal?.aborted) return failRuntime(state, "source-read-aborted");
  const revision = state.contentRevision;
  const prepared: {
    material: BaseColorMaterial;
    source: THREE.Texture;
    image: StudioVrmTexturePaintReadableImage;
    original: StudioVrmTexturePaintReadableImage;
    binding: StudioVrmTexturePaintBindingDescriptor;
  }[] = [];
  const originals = new Map<THREE.Texture, StudioVrmTexturePaintReadableImage>();
  const slotBindings = new Map<StudioVrmTexturePaintBindingDescriptor["textureSlot"], ReturnType<typeof collectSceneMaterialBindings>>();
  const preparedBySource = new Map<THREE.Texture, (typeof prepared)[number]>();
  let transientBytes = state.targets.reduce((total, target) => total + target.rgbaBytes, 0);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    for (const input of inputs) {
      if (!isCanonicalBindingDescriptor(input.binding)) return failRuntime(state, "binding-missing");
      const image = input.image;
      if (!isStudioVrmTextureSize(image) || !(image.data instanceof Uint8ClampedArray) || image.data.byteLength !== image.width * image.height * RGBA_CHANNELS) {
        return failRuntime(state, "invalid-dimensions");
      }
      if ((transientBytes += image.data.byteLength, state.snapshot.residentBytes + transientBytes > state.options.maxAggregateResidentBytes)) {
        return failRuntime(state, "aggregate-rgba-budget");
      }
      const slotMap = slotBindings.get(input.binding.textureSlot) ?? collectSceneMaterialBindings(state.scene, input.binding.textureSlot);
      slotBindings.set(input.binding.textureSlot, slotMap);
      let material: BaseColorMaterial | null = null, matches = 0;
      for (const [candidate, binding] of slotMap) {
        if (binding.materialLocator !== input.binding.materialLocator || binding.textureSlot !== input.binding.textureSlot) continue;
        material = candidate;
        if ((matches += 1) > 1) break;
      }
      if (matches !== 1 || !material) return failRuntime(state, matches ? "binding-conflict" : "binding-missing");
      const current = state.materialChannels.get(material, input.binding.textureSlot);
      if (!current?.isTexture) return failRuntime(state, "map-missing");
      const existing = state.targetsByPainted.get(current) ?? state.targetsByOriginal.get(current);
      const source = existing?.originalTexture ?? current;
      let original = originals.get(source);
      if (!original) {
        if (existing) original = { ...existing.size, data: existing.originalPixels };
        else {
          const result = await readSourceTexture(state, source, controller);
          if (!result.ok) return failRuntime(state, result.error.code);
          original = result.value;
        }
        originals.set(source, original);
      }
      if (state.contentRevision !== revision || unavailable() || signal?.aborted) {
        return failRuntime(state, state.disposed ? "disposed" : "stale-completion");
      }
      if (original.width !== image.width || original.height !== image.height) return failRuntime(state, "binding-conflict");
      const duplicate = preparedBySource.get(source);
      if (duplicate && !pixelsEqual(duplicate.image.data, image.data)) return failRuntime(state, "binding-conflict");
      const entry = { material, source, original, image: { ...image, data: duplicate ? duplicate.image.data : image.data.slice() }, binding: input.binding };
      prepared.push(entry);
      if (!duplicate) preparedBySource.set(source, entry);
    }
    if (state.contentRevision !== revision || unavailable() || signal?.aborted) {
      return failRuntime(state, state.disposed ? "disposed" : "stale-completion");
    }
    for (const entry of prepared) {
      const current = state.materialChannels.get(entry.material, entry.binding.textureSlot);
      const existing = current ? state.targetsByPainted.get(current) ?? state.targetsByOriginal.get(current) : null;
      if ((existing?.originalTexture ?? current) !== entry.source) return failRuntime(state, "source-changed");
    }
    const previousTargets = new Set(state.targets);
    const before = new Map<PaintTarget, Uint8ClampedArray>(), requested = new Map<PaintTarget, Uint8ClampedArray>();
    const rollback = () => {
      for (const target of state.targets.slice()) {
        if (!previousTargets.has(target)) { invalidatePaintTarget(state, target); continue; }
        const pixels = before.get(target);
        if (pixels) {
          target.imageData.data.set(pixels);
          if (!syncPaintTarget(state, target)) invalidatePaintTarget(state, target);
        }
      }
    };
    try {
      for (const entry of prepared) {
        const created = createPaintTarget(state, entry.source, entry.original);
        if (!created.ok) { rollback(); return failRuntime(state, created.error.code); }
        const target = created.value;
        const descriptor = target.bindings.get(entry.material)?.descriptor;
        if (descriptor?.materialLocator !== entry.binding.materialLocator || descriptor.textureSlot !== entry.binding.textureSlot) {
          rollback();
          return failRuntime(state, "binding-conflict");
        }
        requested.set(target, entry.image.data);
      }
      for (const target of state.targets) {
        const desired = requested.get(target) ?? target.originalPixels;
        if (pixelsEqual(target.imageData.data, desired)) continue;
        if (previousTargets.has(target)) before.set(target, target.imageData.data.slice());
        target.imageData.data.set(desired);
        if (!syncPaintTarget(state, target)) { rollback(); return failRuntime(state, "canvas-unavailable"); }
      }
      // 표면 버전 이동의 이력은 V3가 소유한다. 과거 픽셀 patch를 새 버전에 다시 적용하지 않는다.
      state.history.past = [];
      state.history.future = [];
      state.history.bytes = 0;
      state.lastError = null;
      publishRuntimeState(state);
      return success(state.snapshot);
    } catch {
      rollback();
      return failRuntime(state, "source-changed");
    }
  } catch {
    return failRuntime(state, signal?.aborted ? "source-read-aborted" : "source-unreadable");
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

export async function rehydrateTargetInState(
  state: RuntimeState,
  input: StudioVrmTexturePaintRehydrateTarget,
): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot>> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  if (!isCanonicalBindingDescriptor(input.binding)) return failRuntime(state, "binding-missing");
  if (input.signal?.aborted) return failRuntime(state, "source-read-aborted");
  const size = {
    width: input.image?.width,
    height: input.image?.height,
  };
  if (!isStudioVrmTextureSize(size) || !(input.image?.data instanceof Uint8ClampedArray) || input.image.data.byteLength !== size.width * size.height * RGBA_CHANNELS) {
    return failRuntime(state, "invalid-dimensions");
  }
  let material: BaseColorMaterial | undefined, matchCount = 0;
  for (const [candidate, descriptor] of collectSceneMaterialBindings(state.scene, input.binding.textureSlot)) {
    if (descriptor.materialLocator !== input.binding.materialLocator || descriptor.textureSlot !== input.binding.textureSlot) continue;
    material = candidate;
    if ((matchCount += 1) > 1) break;
  }
  if (matchCount > 1) return failRuntime(state, "binding-conflict");
  if (!material) return failRuntime(state, "binding-missing");
  let currentMap: THREE.Texture | null;
  try {
    currentMap = state.materialChannels.get(material, input.binding.textureSlot);
  } catch {
    return failRuntime(state, "binding-missing");
  }
  if (!currentMap?.isTexture) return failRuntime(state, "map-missing");

  const existing =
    state.targetsByPainted.get(currentMap)
    ?? state.targetsByOriginal.get(currentMap)
    ?? null;
  if (existing) {
    const boundDescriptor = existing.bindings.get(material)?.descriptor;
    const ownsBinding =
      boundDescriptor?.materialLocator === input.binding.materialLocator
      && boundDescriptor.textureSlot === input.binding.textureSlot;
    if (
      !ownsBinding
      || existing.size.width !== size.width
      || existing.size.height !== size.height
      || !pixelsEqual(existing.imageData.data, input.image.data)
    ) {
      return failRuntime(state, "binding-conflict");
    }
    state.selectedTarget = existing;
    state.lastError = null;
    publishRuntimeState(state);
    return success(state.snapshot);
  }

  const controller = new AbortController();
  const handleAbort = () => controller.abort();
  input.signal?.addEventListener("abort", handleAbort, { once: true });
  try {
    const original = await readSourceTexture(state, currentMap, controller);
    if (!original.ok) return failRuntime(state, original.error.code);
    if (input.signal?.aborted || state.disposed) {
      return failRuntime(state, state.disposed ? "disposed" : "source-read-aborted");
    }
    if (
      original.value.width !== size.width
      || original.value.height !== size.height
    ) {
      return failRuntime(state, "binding-conflict");
    }
    const targetResult = createPaintTarget(state, currentMap, original.value);
    if (!targetResult.ok) return failRuntime(state, targetResult.error.code);
    const created = targetResult.value;
    const createdDescriptor = created.bindings.get(material)?.descriptor;
    if (
      createdDescriptor?.materialLocator !== input.binding.materialLocator
      || createdDescriptor.textureSlot !== input.binding.textureSlot
    ) {
      invalidatePaintTarget(state, created);
      return failRuntime(state, "binding-missing");
    }
    if (input.signal?.aborted || state.disposed) {
      invalidatePaintTarget(state, created);
      return failRuntime(state, state.disposed ? "disposed" : "source-read-aborted");
    }
    created.imageData.data.set(input.image.data);
    if (!syncPaintTarget(state, created)) {
      invalidatePaintTarget(state, created);
      return failRuntime(state, "canvas-unavailable");
    }
    state.selectedTarget = created;
    state.lastError = null;
    publishRuntimeState(state);
    return success(state.snapshot);
  } finally {
    input.signal?.removeEventListener("abort", handleAbort);
  }
}
