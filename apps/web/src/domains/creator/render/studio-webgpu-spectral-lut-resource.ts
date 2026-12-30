/**
 * Per-`GPUDevice` lazy upload & caching for ToonStudio's 32³ Kubelka-Munk 4-channel basis 3D LUT.
 *
 * - `shader-f16` supported: uploads `rgba16float` (`262,144 B` = `256 KiB`), core-filterable linear sampler.
 * - Otherwise: uploads `rgba32float` (`524,288 B` = `512 KiB`):
 *   - With `float32-filterable`: linear sampler (`textureSampleLevel` hardware trilinear).
 *   - Without `float32-filterable`: nearest sampler + `filterable: false` so WGSL switches explicitly
 *     to manual 8-corner `textureLoad` trilinear interpolation without WebGPU validation errors.
 * - Hooks both `device.lost` and `onStudioGpuDeviceLost` (when owned by the active fabric epoch)
 *   so GPU textures/samplers are destroyed immediately on loss and recreated cleanly on recovery.
 */

import {
  SPECTRAL_KM_LUT_F16_BYTES,
  SPECTRAL_KM_LUT_F32_BYTES,
  SPECTRAL_KM_LUT_SIZE,
  buildSpectralKmLut32,
  type SpectralKmLut32,
  type SpectralKmLutPrecision,
} from "@toonstudio/studio-brush-platform/spectral-km-lut";

import {
  onStudioGpuDeviceLost,
  type StudioGpuFabricCapabilities,
} from "./studio-gpu-fabric";

const GPU_TEXTURE_COPY_DST = 0x02;
const GPU_TEXTURE_BINDING = 0x04;
const GPU_TEXTURE_DIMENSION_3D = "3d" as const;

export interface StudioWebGpuSpectralKmLutResource {
  readonly device: GPUDevice;
  readonly precision: SpectralKmLutPrecision;
  readonly format: "rgba16float" | "rgba32float";
  readonly size: typeof SPECTRAL_KM_LUT_SIZE;
  readonly byteLength: typeof SPECTRAL_KM_LUT_F16_BYTES | typeof SPECTRAL_KM_LUT_F32_BYTES;
  /** `true` when hardware linear `textureSampleLevel` is guaranteed valid on this `GPUDevice`. */
  readonly filterable: boolean;
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly sampler: GPUSampler;
  readonly uploadCount: number;
  readonly basisLuminanceWeights: readonly [number, number, number, number];
  readonly disposed: boolean;
  dispose(): void;
}

export interface AcquireSpectralKmLutOptions {
  readonly capabilities?: Pick<StudioGpuFabricCapabilities, "shaderF16"> | null;
  readonly deviceEpoch?: number;
}

let cachedCpuLut: SpectralKmLut32 | null = null;
let cumulativeUploads = 0;
let fabricLossUnsubscribe: (() => void) | null = null;

interface CachedEntry {
  readonly resource: StudioWebGpuSpectralKmLutResource;
  readonly deviceEpoch: number | undefined;
  readonly state: { disposed: boolean };
}

const deviceLutCache = new WeakMap<GPUDevice, CachedEntry>();
const fabricTrackedEntries = new Set<CachedEntry>();

function getCpuLut(): SpectralKmLut32 {
  if (cachedCpuLut === null) {
    cachedCpuLut = buildSpectralKmLut32();
  }
  return cachedCpuLut;
}

function deviceHasFeature(device: GPUDevice, feature: string): boolean {
  try {
    const features = (device as { readonly features?: { has?(name: string): boolean } }).features;
    return typeof features?.has === "function" && features.has(feature);
  } catch {
    return false;
  }
}

/** Reads `shader-f16` capability directly from a `GPUDevice` without fabricating support. */
export function probeStudioWebGpuShaderF16Capabilities(
  device: GPUDevice | null | undefined,
): Pick<StudioGpuFabricCapabilities, "shaderF16"> {
  if (!device) return Object.freeze({ shaderF16: false });
  return Object.freeze({ shaderF16: deviceHasFeature(device, "shader-f16") });
}

function safeDestroyTexture(texture: GPUTexture): void {
  try {
    texture.destroy();
  } catch {
    // Lost device may already have reclaimed the texture.
  }
}

function ensureFabricLossSubscription(): void {
  if (fabricLossUnsubscribe !== null) return;
  fabricLossUnsubscribe = onStudioGpuDeviceLost((event) => {
    for (const entry of [...fabricTrackedEntries]) {
      if (entry.deviceEpoch === undefined || entry.deviceEpoch === event.epoch) {
        entry.resource.dispose();
      }
    }
  });
}

function destroyEntry(device: GPUDevice, entry: CachedEntry): void {
  if (entry.state.disposed) return;
  entry.state.disposed = true;
  fabricTrackedEntries.delete(entry);
  if (deviceLutCache.get(device) === entry) {
    deviceLutCache.delete(device);
  }
  safeDestroyTexture(entry.resource.texture);
}

/**
 * Acquires (or lazily creates and uploads once) the 32³ Kubelka-Munk 3D LUT texture and sampler
 * bound to `device`. When `options.capabilities` is provided, `options.capabilities.shaderF16`
 * is trusted directly so LUT precision matches `selectSpectralKm7BrushShader`; otherwise `device.features.has("shader-f16")` is probed.
 */
export function acquireStudioWebGpuSpectralKmLut(
  device: GPUDevice,
  options: AcquireSpectralKmLutOptions = {},
): StudioWebGpuSpectralKmLutResource {
  const existing = deviceLutCache.get(device);
  if (existing && !existing.state.disposed) {
    return existing.resource;
  }

  const hasF16 = options.capabilities !== undefined && options.capabilities !== null
    ? options.capabilities.shaderF16 === true
    : deviceHasFeature(device, "shader-f16");
  const hasFloat32Filterable = deviceHasFeature(device, "float32-filterable");

  const lut = getCpuLut();
  const precision: SpectralKmLutPrecision = hasF16 ? "f16" : "f32";
  const format: "rgba16float" | "rgba32float" = hasF16 ? "rgba16float" : "rgba32float";
  const byteLength = hasF16 ? SPECTRAL_KM_LUT_F16_BYTES : SPECTRAL_KM_LUT_F32_BYTES;
  const bytesPerPixel = hasF16 ? 8 : 16;
  // rgba16float is core-filterable; rgba32float requires optional `float32-filterable`.
  const filterable = format === "rgba16float" || hasFloat32Filterable;

  const texture = device.createTexture({
    label: `Studio 32^3 Spectral KM Basis LUT (${format})`,
    size: {
      width: SPECTRAL_KM_LUT_SIZE,
      height: SPECTRAL_KM_LUT_SIZE,
      depthOrArrayLayers: SPECTRAL_KM_LUT_SIZE,
    },
    dimension: GPU_TEXTURE_DIMENSION_3D,
    format,
    usage: GPU_TEXTURE_BINDING | GPU_TEXTURE_COPY_DST,
  });

  try {
    const source = hasF16 ? lut.f16 : lut.f32;
    device.queue.writeTexture(
      { texture },
      source.buffer as ArrayBuffer,
      {
        offset: source.byteOffset,
        bytesPerRow: SPECTRAL_KM_LUT_SIZE * bytesPerPixel,
        rowsPerImage: SPECTRAL_KM_LUT_SIZE,
      },
      {
        width: SPECTRAL_KM_LUT_SIZE,
        height: SPECTRAL_KM_LUT_SIZE,
        depthOrArrayLayers: SPECTRAL_KM_LUT_SIZE,
      },
    );

    const view = texture.createView({ dimension: GPU_TEXTURE_DIMENSION_3D });
    const sampler = device.createSampler({
      label: `Studio 32^3 Spectral KM LUT Sampler (${filterable ? "linear" : "nearest"})`,
      magFilter: filterable ? "linear" : "nearest",
      minFilter: filterable ? "linear" : "nearest",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      addressModeW: "clamp-to-edge",
    });

    cumulativeUploads += 1;
    const uploadCount = cumulativeUploads;

    const entryState = { disposed: false };
    const resource: StudioWebGpuSpectralKmLutResource = {
      device,
      precision,
      format,
      size: SPECTRAL_KM_LUT_SIZE,
      byteLength,
      filterable,
      texture,
      view,
      sampler,
      uploadCount,
      basisLuminanceWeights: lut.basisLuminanceWeights,
      get disposed() {
        return entryState.disposed;
      },
      dispose() {
        destroyEntry(device, entry);
      },
    };
    const entry: CachedEntry = {
      resource,
      deviceEpoch: options.deviceEpoch,
      state: entryState,
    };
    deviceLutCache.set(device, entry);

    if (options.deviceEpoch !== undefined) {
      fabricTrackedEntries.add(entry);
      ensureFabricLossSubscription();
    }

    const lostPromise = (device as { readonly lost?: Promise<GPUDeviceLostInfo> }).lost;
    if (lostPromise && typeof lostPromise.then === "function") {
      void lostPromise.then(() => {
        destroyEntry(device, entry);
      });
    }

    return resource;
  } catch (error) {
    safeDestroyTexture(texture);
    throw error;
  }
}

/** Releases and destroys any cached 32³ KM LUT texture owned by `device`. */
export function disposeStudioWebGpuSpectralKmLut(device: GPUDevice | null | undefined): void {
  if (!device) return;
  const entry = deviceLutCache.get(device);
  if (entry) destroyEntry(device, entry);
}

/** Builds a WGSL helper that samples the 32³ KM basis LUT safely for both filterable and unfilterable devices. */
export function buildSpectralKmLut32WgslSnippet(options: {
  readonly filterable: boolean;
  readonly textureBinding: number;
  readonly samplerBinding?: number;
}): string {
  const texDecl = `@group(0) @binding(${options.textureBinding}) var km_lut_tex: texture_3d<f32>;`;
  if (options.filterable) {
    const samplerBinding = options.samplerBinding ?? options.textureBinding + 1;
    return /* wgsl */ `
${texDecl}
@group(0) @binding(${samplerBinding}) var km_lut_sampler: sampler;

fn sample_spectral_km_lut32(srgb: vec3<f32>) -> vec4<f32> {
  let uv = clamp(srgb, vec3<f32>(0.0), vec3<f32>(1.0)) * (31.0 / 32.0) + vec3<f32>(0.5 / 32.0);
  return textureSampleLevel(km_lut_tex, km_lut_sampler, uv, 0.0);
}
`;
  }

  // rgba32float without `float32-filterable` uses exact manual 8-corner trilinear textureLoad.
  return /* wgsl */ `
${texDecl}

fn sample_spectral_km_lut32(srgb: vec3<f32>) -> vec4<f32> {
  let f = clamp(srgb, vec3<f32>(0.0), vec3<f32>(1.0)) * 31.0;
  let i0 = min(vec3<i32>(f), vec3<i32>(30));
  let i1 = i0 + vec3<i32>(1);
  let t = f - vec3<f32>(i0);
  let c000 = textureLoad(km_lut_tex, vec3<i32>(i0.x, i0.y, i0.z), 0);
  let c100 = textureLoad(km_lut_tex, vec3<i32>(i1.x, i0.y, i0.z), 0);
  let c010 = textureLoad(km_lut_tex, vec3<i32>(i0.x, i1.y, i0.z), 0);
  let c110 = textureLoad(km_lut_tex, vec3<i32>(i1.x, i1.y, i0.z), 0);
  let c001 = textureLoad(km_lut_tex, vec3<i32>(i0.x, i0.y, i1.z), 0);
  let c101 = textureLoad(km_lut_tex, vec3<i32>(i1.x, i0.y, i1.z), 0);
  let c011 = textureLoad(km_lut_tex, vec3<i32>(i0.x, i1.y, i1.z), 0);
  let c111 = textureLoad(km_lut_tex, vec3<i32>(i1.x, i1.y, i1.z), 0);
  let c0 = mix(mix(c000, c100, t.x), mix(c010, c110, t.x), t.y);
  let c1 = mix(mix(c001, c101, t.x), mix(c011, c111, t.x), t.y);
  return mix(c0, c1, t.z);
}
`;
}

/** Diagnostic hook for tests to clear any active fabric loss subscription cleanly. */
export function resetStudioWebGpuSpectralKmLutStateForTests(): void {
  for (const entry of [...fabricTrackedEntries]) {
    entry.state.disposed = true;
    fabricTrackedEntries.delete(entry);
    safeDestroyTexture(entry.resource.texture);
  }
  fabricLossUnsubscribe?.();
  fabricLossUnsubscribe = null;
  cumulativeUploads = 0;
}
