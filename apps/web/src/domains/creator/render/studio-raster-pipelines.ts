import type { ShaderPipelinePrewarmer } from "@/shared/runtime/shader-pipeline-prewarmer";
import {
  BUILTIN_STUDIO_BRUSH_SHADERS,
  WebGpuShaderPsoPrewarmer,
  type PsoShaderDescriptor,
} from "../wasm64/native-gpu-npu-bridge/webgpu-shader-pipeline-prewarmer";
import composite from "./studio-tile-composite.wgsl?raw";
import wand from "./studio-wand.wgsl?raw";

const sources = { composite, initPixels: wand, connectPixels: wand, emitSelection: wand };
export type RasterKernel = keyof typeof sources;
const descriptors = new Map<string, PsoShaderDescriptor>();
for (const brush of BUILTIN_STUDIO_BRUSH_SHADERS) {
  if (brush.shaderId.startsWith("brush-")) {
    descriptors.set(brush.shaderId, brush);
  }
}
for (const [entryPoint, wgslSource] of Object.entries(sources)) {
  descriptors.set(entryPoint, {
    shaderId: entryPoint, pipelineKind: "compute", entryPoint, wgslSource,
    priority: entryPoint === "composite" ? "critical" : "high",
    brushCategory: "raster", estimatedColdCompileMs: 4,
  });
}

function descriptor(id: string) {
  const spec = descriptors.get(id);
  if (!spec) throw new Error("unknown-raster-kernel");
  return spec;
}

const devices = new WeakMap<GPUDevice, {
  cache: WebGpuShaderPsoPrewarmer;
  idle: ShaderPipelinePrewarmer;
}>();
const lost = new WeakSet<GPUDevice>();

/** 실제 GPUDevice별로 유휴 예열과 즉시 요청이 동일한 컴파일 Promise·PSO를 쓴다. */
export function scheduleRasterPrewarm(device: GPUDevice) {
  const current = devices.get(device);
  if (current) return current;
  if (lost.has(device)) throw new Error("engine-lost");
  const cache = new WebGpuShaderPsoPrewarmer({
    device: {
      createShaderModule: (spec) => device.createShaderModule(spec),
      createRenderPipelineAsync: ({ label, vertex, fragment }) => device.createRenderPipelineAsync({
        label, layout: "auto",
        vertex: { module: vertex.module as GPUShaderModule, entryPoint: vertex.entryPoint },
        fragment: {
          module: fragment.module as GPUShaderModule, entryPoint: fragment.entryPoint,
          targets: fragment.targets.map(({ format }) => ({ format: format as GPUTextureFormat })),
        },
      }),
      createComputePipelineAsync: ({ label, compute }) => device.createComputePipelineAsync({
        layout: "auto", label,
        compute: { module: compute.module as GPUShaderModule, entryPoint: compute.entryPoint },
      }),
    },
  });
  const idle = cache.scheduleIdle(descriptors);
  const state = { cache, idle };
  devices.set(device, state);
  const invalidate = () => {
    lost.add(device);
    devices.delete(device);
    idle.dispose();
  };
  void device.lost?.then(invalidate, invalidate);
  return state;
}

export async function rasterPipeline(device: GPUDevice, id: RasterKernel) {
  const { cache } = scheduleRasterPrewarm(device);
  const { entry } = await cache.acquirePipeline(descriptor(id));
  if (lost.has(device)) throw new Error("engine-lost");
  return entry.pipeline as GPUComputePipeline;
}
