/**
 * WebGPU 해석적 브러시 WGSL 렌더 파이프라인 및 정규 브러시 플랜 어댑터·검증·레거시 오라클 모듈.
 * `studio-engine-webgpu-brush-runtime.ts` 파일 크기 래칫(< 800줄)과 단일 책임 분리를 위해 추출됨.
 */

import { studioHighBitSrgbToLinear } from "../workspace/highbit-transfer";
import {
  fingerprintWebGpuBrushPlanZeroAlloc,
  mapDisplayP3BatchToWorkingLinearSrgb,
  mapDisplayP3DabToWorkingLinearSrgb,
} from "./studio-webgpu-brush-zero-alloc-pack";

import type {
  StudioCanonicalBrushWebGpuLoweringResult,
  StudioCanonicalWebGpuAnalyticBatch,
  StudioCanonicalWebGpuAnalyticDab,
  StudioCanonicalWebGpuAnalyticShape,
  StudioCanonicalWebGpuLinearColorSpace,
  StudioCanonicalWebGpuPorterDuff,
} from "../brush/canonical-brush-webgpu-lowering";
import type {
  AdaptLoweredWebGpuDabsOptions,
  StudioEngineWebGpuBrushFrame,
  StudioEngineWebGpuBrushPlan,
  StudioEngineWebGpuBrushPlanAdaptationResult,
  StudioEngineWebGpuBrushRasterRect,
  StudioEngineWebGpuLegacyDiagnosticOracle,
} from "./studio-engine-webgpu-brush-runtime";
import type {
  StudioGpuDab,
  StudioGpuDabRenderUpdate,
} from "./studio-webgpu-dab-plan-contract";

export const WEBGP_RUNTIME_TEXTURE_FORMAT = "rgba16float" as const;
export const WEBGP_RUNTIME_WORKING_COLOR_SPACE = "linear-srgb" as const;
export const WEBGP_RUNTIME_INSTANCE_FLOATS = 16;
export const WEBGP_RUNTIME_INSTANCE_BYTES =
  WEBGP_RUNTIME_INSTANCE_FLOATS * Float32Array.BYTES_PER_ELEMENT;
export const WEBGP_RUNTIME_DEFAULT_MAX_DABS = 65_536;

const INSTANCE_SHAPE_ROUND = 0;
const INSTANCE_SHAPE_ELLIPSE = 1;
const INSTANCE_SHAPE_SQUARE = 2;

export const STUDIO_WEBGPU_ANALYTIC_BRUSH_SHADER = /* wgsl */ `
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) color: vec4f,
  @location(2) @interpolate(flat) tip: vec4f,
  @location(3) @interpolate(flat) diagnostics: vec2f,
};

@vertex
fn vs_main(
  @builtin(vertex_index) vertex_index: u32,
  @location(0) center: vec2f,
  @location(1) basis_x: vec2f,
  @location(2) basis_y: vec2f,
  @location(3) color: vec4f,
  @location(4) tip: vec4f,
  @location(5) diagnostics: vec2f,
) -> VertexOutput {
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0),
    vec2f( 1.0, -1.0),
    vec2f(-1.0,  1.0),
    vec2f(-1.0,  1.0),
    vec2f( 1.0, -1.0),
    vec2f( 1.0,  1.0),
  );
  let local = corners[vertex_index] * tip.w;
  var output: VertexOutput;
  output.position = vec4f(center + basis_x * local.x + basis_y * local.y, 0.0, 1.0);
  output.local = local;
  output.color = color;
  output.tip = tip;
  output.diagnostics = diagnostics;
  return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let radial_metric = length(input.local);
  let square_metric = max(abs(input.local.x), abs(input.local.y));
  let metric = select(radial_metric, square_metric, input.tip.x > 1.5);
  let hardness = clamp(input.tip.y, 0.0, 1.0);
  let edge_softness = clamp(input.tip.z, 0.0, 1.0);
  let feather = clamp((1.0 - hardness) + edge_softness, 0.0, 1.0);
  let inner_edge = 1.0 - feather;
  let antialias = max(fwidth(metric) * 0.5, 0.00025);
  let coverage = 1.0 - smoothstep(inner_edge - antialias, 1.0 + antialias, metric);
  return input.color * coverage;
}
`;

export const STUDIO_WEBGPU_PRESENTATION_SHADER = /* wgsl */ `
@group(0) @binding(0) var linear_surface: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
};

fn linear_to_srgb_channel(value: f32) -> f32 {
  let safe = clamp(value, 0.0, 1.0);
  return select(
    1.055 * pow(safe, 1.0 / 2.4) - 0.055,
    12.92 * safe,
    safe <= 0.0031308,
  );
}

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> VertexOutput {
  let positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f( 3.0, -1.0),
    vec2f(-1.0,  3.0),
  );
  var output: VertexOutput;
  output.position = vec4f(positions[vertex_index], 0.0, 1.0);
  return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let pixel = textureLoad(linear_surface, vec2i(input.position.xy), 0);
  let alpha = clamp(pixel.a, 0.0, 1.0);
  let straight_linear = select(
    vec3f(0.0),
    pixel.rgb / max(alpha, 0.000001),
    alpha > 0.0,
  );
  let encoded = vec3f(
    linear_to_srgb_channel(straight_linear.r),
    linear_to_srgb_channel(straight_linear.g),
    linear_to_srgb_channel(straight_linear.b),
  );
  return vec4f(encoded * alpha, alpha);
}
`;

export interface WebGpuBrushRuntimeResources {
  readonly normalPipeline: GPURenderPipeline;
  readonly erasePipeline: GPURenderPipeline;
  readonly presentationPipeline: GPURenderPipeline;
  readonly presentationBindGroupLayout: GPUBindGroupLayout;
}

export interface ValidatedWebGpuBrushPlan {
  readonly loweringVersion: number;
  readonly strokeId: string;
  readonly dabs: readonly StudioCanonicalWebGpuAnalyticDab[];
  readonly batches: readonly StudioCanonicalWebGpuAnalyticBatch[];
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isFinite(Math.fround(value));
}

function unit(value: unknown): value is number {
  return finite(value) && value >= 0 && value <= 1;
}

export function positiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function nonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function validShape(value: unknown): value is StudioCanonicalWebGpuAnalyticShape {
  return value === "round" || value === "ellipse" || value === "square";
}

function validPorterDuff(value: unknown): value is StudioCanonicalWebGpuPorterDuff {
  return value === "source-over" || value === "destination-out";
}

function validColorSpace(value: unknown): value is StudioCanonicalWebGpuLinearColorSpace {
  return value === "linear-srgb" || value === "linear-display-p3";
}

function nonSingularGpuBasis(basis: readonly number[]): boolean {
  const [xx, xy, yx, yy] = basis.map(Math.fround);
  return (
    [xx, xy, yx, yy].every((value) => Number.isFinite(value)) &&
    Math.fround(xx! * yy! - xy! * yx!) !== 0
  );
}

function validDab(dab: StudioCanonicalWebGpuAnalyticDab, expectedIndex: number): boolean {
  const components = dab.color.components;
  const basis = dab.tip.localToDocument;
  return (
    nonNegativeSafeInteger(dab.index) &&
    dab.index === expectedIndex &&
    finite(dab.stationX) &&
    finite(dab.stationY) &&
    finite(dab.x) &&
    finite(dab.y) &&
    unit(dab.pressure) &&
    finite(dab.diameter) &&
    dab.diameter > 0 &&
    finite(dab.opacity) &&
    finite(dab.flow) &&
    dab.color.alphaMode === "straight" &&
    validColorSpace(dab.color.space) &&
    Array.isArray(components) &&
    components.length === 4 &&
    components.every(unit) &&
    validPorterDuff(dab.composite.porterDuff) &&
    typeof dab.composite.blendMode === "string" &&
    validShape(dab.tip.shape) &&
    unit(dab.tip.hardness) &&
    unit(dab.tip.edgeSoftness) &&
    unit(dab.tip.roundness) &&
    dab.tip.roundness > 0 &&
    finite(dab.tip.angleRadians) &&
    Array.isArray(basis) &&
    basis.length === 4 &&
    basis.every(finite) &&
    nonSingularGpuBasis(basis)
  );
}

function sameComposite(
  left: StudioCanonicalWebGpuAnalyticDab["composite"],
  right: StudioCanonicalWebGpuAnalyticBatch["composite"],
): boolean {
  return left.porterDuff === right.porterDuff && left.blendMode === right.blendMode;
}

export function validateStudioEngineWebGpuBrushPlan(
  update: StudioEngineWebGpuBrushPlan,
  maxDabs: number,
): ValidatedWebGpuBrushPlan | null {
  try {
    if (
      update.kind !== "studio-engine-webgpu-canonical-plan" ||
      (update.mode !== "append" && update.mode !== "rebuild") ||
      !positiveSafeInteger(update.loweringVersion) ||
      typeof update.strokeId !== "string" ||
      update.strokeId.length === 0 ||
      !Array.isArray(update.dabs) ||
      !Array.isArray(update.batches) ||
      update.dabs.length > maxDabs ||
      !update.dabs.every(validDab)
    )
      return null;

    let nextInstance = 0;
    for (const batch of update.batches) {
      if (
        !batch ||
        !validPorterDuff(batch.composite?.porterDuff) ||
        typeof batch.composite?.blendMode !== "string" ||
        !validColorSpace(batch.colorSpace) ||
        !nonNegativeSafeInteger(batch.firstInstance) ||
        !positiveSafeInteger(batch.instanceCount) ||
        batch.firstInstance !== nextInstance ||
        batch.firstInstance + batch.instanceCount > update.dabs.length
      )
        return null;
      const end = batch.firstInstance + batch.instanceCount;
      for (let index = batch.firstInstance; index < end; index += 1) {
        const dab = update.dabs[index];
        if (
          !dab ||
          !sameComposite(dab.composite, batch.composite) ||
          dab.color.space !== batch.colorSpace
        )
          return null;
      }
      nextInstance = end;
    }
    if (nextInstance !== update.dabs.length) return null;
    return {
      loweringVersion: update.loweringVersion,
      strokeId: update.strokeId,
      dabs: update.dabs,
      batches: update.batches,
    };
  } catch {
    return null;
  }
}

function copyDab(dab: StudioCanonicalWebGpuAnalyticDab): StudioCanonicalWebGpuAnalyticDab {
  return {
    index: dab.index,
    stationX: dab.stationX,
    stationY: dab.stationY,
    x: dab.x,
    y: dab.y,
    pressure: dab.pressure,
    diameter: dab.diameter,
    opacity: dab.opacity,
    flow: dab.flow,
    color: {
      space: dab.color.space,
      alphaMode: dab.color.alphaMode,
      components: [...dab.color.components],
    },
    composite: { ...dab.composite },
    tip: {
      shape: dab.tip.shape,
      hardness: dab.tip.hardness,
      edgeSoftness: dab.tip.edgeSoftness,
      roundness: dab.tip.roundness,
      angleRadians: dab.tip.angleRadians,
      localToDocument: [...dab.tip.localToDocument],
    },
  };
}

function copyBatch(batch: StudioCanonicalWebGpuAnalyticBatch): StudioCanonicalWebGpuAnalyticBatch {
  return {
    composite: { ...batch.composite },
    colorSpace: batch.colorSpace,
    firstInstance: batch.firstInstance,
    instanceCount: batch.instanceCount,
  };
}

function freezePlan(plan: StudioEngineWebGpuBrushPlan): StudioEngineWebGpuBrushPlan {
  for (const dab of plan.dabs) {
    Object.freeze(dab.color.components);
    Object.freeze(dab.color);
    Object.freeze(dab.composite);
    Object.freeze(dab.tip.localToDocument);
    Object.freeze(dab.tip);
    Object.freeze(dab);
  }
  for (const batch of plan.batches) {
    Object.freeze(batch.composite);
    Object.freeze(batch);
  }
  Object.freeze(plan.dabs);
  Object.freeze(plan.batches);
  return Object.freeze(plan);
}

export function adaptLoweredStudioCanonicalBrushWebGpuDabs(
  mode: "append" | "rebuild",
  lowering: StudioCanonicalBrushWebGpuLoweringResult,
  maxDabs = WEBGP_RUNTIME_DEFAULT_MAX_DABS,
  options?: AdaptLoweredWebGpuDabsOptions,
): StudioEngineWebGpuBrushPlanAdaptationResult {
  try {
    if ((mode !== "append" && mode !== "rebuild") || !positiveSafeInteger(maxDabs) || !lowering) {
      return { status: "rejected", reason: "invalid-lowered-plan" };
    }
    if (lowering.status === "lowering-required") {
      return Object.freeze({
        status: "lowering-required",
        strokeId: lowering.strokeId,
        requirements: Object.freeze([...lowering.requirements]),
      });
    }
    if (lowering.status === "rejected") {
      return {
        status: "rejected",
        reason: "canonical-lowering-rejected",
        loweringReason: lowering.reason,
      };
    }
    if (lowering.status !== "lowered") {
      return { status: "rejected", reason: "invalid-lowered-plan" };
    }
    if (lowering.dabs.length > maxDabs) {
      return { status: "rejected", reason: "dab-limit-exceeded" };
    }
    const mapP3 = options?.allowDisplayP3GamutMapping === true;
    const knee = options?.displayP3KneeRatio ?? 0.88;
    const dabs = lowering.dabs.map((dab) => {
      const copied = copyDab(dab);
      return mapP3 ? mapDisplayP3DabToWorkingLinearSrgb(copied, knee) : copied;
    });
    const batches = lowering.batches.map((batch) => {
      const copied = copyBatch(batch);
      return mapP3 ? mapDisplayP3BatchToWorkingLinearSrgb(copied) : copied;
    });
    const plan: StudioEngineWebGpuBrushPlan = {
      kind: "studio-engine-webgpu-canonical-plan",
      mode,
      loweringVersion: lowering.version,
      strokeId: lowering.strokeId,
      dabs,
      batches,
    };
    if (!validateStudioEngineWebGpuBrushPlan(plan, maxDabs)) {
      return { status: "rejected", reason: "invalid-lowered-plan" };
    }
    const unsupportedColorSpace =
      dabs.find((dab) => dab.color.space !== WEBGP_RUNTIME_WORKING_COLOR_SPACE)?.color.space ??
      batches.find((batch) => batch.colorSpace !== WEBGP_RUNTIME_WORKING_COLOR_SPACE)?.colorSpace;
    if (unsupportedColorSpace) {
      return {
        status: "unsupported",
        reason: "unsupported-color-space",
        colorSpace: unsupportedColorSpace,
      };
    }
    const unsupportedBlend =
      dabs.find((dab) => dab.composite.blendMode !== "normal")?.composite.blendMode ??
      batches.find((batch) => batch.composite.blendMode !== "normal")?.composite.blendMode;
    if (unsupportedBlend) {
      return {
        status: "unsupported",
        reason: "unsupported-blend-mode",
        blendMode: unsupportedBlend,
      };
    }
    return { status: "ready", plan: freezePlan(plan) };
  } catch {
    return { status: "rejected", reason: "invalid-lowered-plan" };
  }
}

export function fingerprintStudioEngineWebGpuBrushPlan(
  frame: StudioEngineWebGpuBrushFrame,
): string {
  return fingerprintWebGpuBrushPlanZeroAlloc(frame);
}

function shapeCode(shape: StudioCanonicalWebGpuAnalyticShape): number {
  if (shape === "ellipse") return INSTANCE_SHAPE_ELLIPSE;
  if (shape === "square") return INSTANCE_SHAPE_SQUARE;
  return INSTANCE_SHAPE_ROUND;
}

function smallestSingularValue(basis: readonly [number, number, number, number]): number {
  const [xx, xy, yx, yy] = basis;
  const a = xx * xx + xy * xy;
  const b = xx * yx + xy * yy;
  const d = yx * yx + yy * yy;
  const discriminant = Math.hypot(a - d, 2 * b);
  return Math.sqrt(Math.max(0, (a + d - discriminant) / 2));
}

export function packStudioEngineWebGpuBrushDabs(
  dabs: readonly StudioCanonicalWebGpuAnalyticDab[],
  rasterRect: StudioEngineWebGpuBrushRasterRect,
  physicalWidth: number,
  physicalHeight: number,
  scratch?: Float32Array,
): Float32Array {
  const required = dabs.length * WEBGP_RUNTIME_INSTANCE_FLOATS;
  const packed =
    scratch && scratch.length >= required
      ? scratch.subarray(0, required)
      : new Float32Array(required);
  const logicalPixel = Math.max(
    rasterRect.width / physicalWidth,
    rasterRect.height / physicalHeight,
  );

  for (let index = 0; index < dabs.length; index += 1) {
    const dab = dabs[index]!;
    const offset = index * WEBGP_RUNTIME_INSTANCE_FLOATS;
    const [xx, xy, yx, yy] = dab.tip.localToDocument;
    const minimumScale = smallestSingularValue(dab.tip.localToDocument);
    const quadScale = 1 + Math.min(4, logicalPixel / Math.max(minimumScale, 0.000001));
    const [red, green, blue, alpha] = dab.color.components;
    packed[offset] = ((dab.x - rasterRect.x) / rasterRect.width) * 2 - 1;
    packed[offset + 1] = 1 - ((dab.y - rasterRect.y) / rasterRect.height) * 2;
    packed[offset + 2] = (xx / rasterRect.width) * 2;
    packed[offset + 3] = (-xy / rasterRect.height) * 2;
    packed[offset + 4] = (yx / rasterRect.width) * 2;
    packed[offset + 5] = (-yy / rasterRect.height) * 2;
    packed[offset + 6] = red * alpha;
    packed[offset + 7] = green * alpha;
    packed[offset + 8] = blue * alpha;
    packed[offset + 9] = alpha;
    packed[offset + 10] = shapeCode(dab.tip.shape);
    packed[offset + 11] = dab.tip.hardness;
    packed[offset + 12] = dab.tip.edgeSoftness;
    packed[offset + 13] = quadScale;
    packed[offset + 14] = dab.tip.roundness;
    packed[offset + 15] = dab.tip.angleRadians;
  }
  return packed;
}

export function convertLegacyStudioGpuDabPlanToWebGpuDiagnosticOracle(
  legacy: StudioGpuDabRenderUpdate,
): StudioEngineWebGpuLegacyDiagnosticOracle {
  const dabs: StudioCanonicalWebGpuAnalyticDab[] = legacy.dabs.map(
    (dab: StudioGpuDab, index): StudioCanonicalWebGpuAnalyticDab => ({
      index,
      stationX: dab.x,
      stationY: dab.y,
      x: dab.x,
      y: dab.y,
      pressure: 1,
      diameter: dab.radius * 2,
      opacity: dab.alpha,
      flow: 1,
      color: {
        space: "linear-srgb",
        alphaMode: "straight",
        components: [
          studioHighBitSrgbToLinear(dab.red),
          studioHighBitSrgbToLinear(dab.green),
          studioHighBitSrgbToLinear(dab.blue),
          dab.alpha,
        ],
      },
      composite: {
        porterDuff: dab.composite === "erase" ? "destination-out" : "source-over",
        blendMode: "normal",
      },
      tip: {
        shape: "round",
        hardness: 1,
        edgeSoftness: 0,
        roundness: 1,
        angleRadians: 0,
        localToDocument: [dab.radius, 0, 0, dab.radius],
      },
    }),
  );
  const batches: StudioCanonicalWebGpuAnalyticBatch[] = legacy.batches.map((batch) => ({
    composite: {
      porterDuff: batch.composite === "erase" ? "destination-out" : "source-over",
      blendMode: "normal",
    },
    colorSpace: "linear-srgb",
    firstInstance: batch.firstInstance,
    instanceCount: batch.instanceCount,
  }));
  return Object.freeze({
    kind: "studio-engine-webgpu-legacy-diagnostic-oracle",
    plan: freezePlan({
      kind: "studio-engine-webgpu-canonical-plan",
      mode: legacy.mode,
      loweringVersion: 1,
      strokeId: "legacy-diagnostic-oracle",
      dabs,
      batches,
    }),
  });
}

export function createWebGpuBrushRuntimeResources(
  device: GPUDevice,
  canvasFormat: GPUTextureFormat,
): WebGpuBrushRuntimeResources {
  const brushModule = device.createShaderModule({
    label: "Studio Engine Worker rich analytic dab shader",
    code: STUDIO_WEBGPU_ANALYTIC_BRUSH_SHADER,
  });
  const vertex: GPUVertexState = {
    module: brushModule,
    entryPoint: "vs_main",
    buffers: [
      {
        arrayStride: WEBGP_RUNTIME_INSTANCE_BYTES,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x2" },
          { shaderLocation: 1, offset: 8, format: "float32x2" },
          { shaderLocation: 2, offset: 16, format: "float32x2" },
          { shaderLocation: 3, offset: 24, format: "float32x4" },
          { shaderLocation: 4, offset: 40, format: "float32x4" },
          { shaderLocation: 5, offset: 56, format: "float32x2" },
        ],
      },
    ],
  };
  const normalPipeline = device.createRenderPipeline({
    label: "Studio Engine Worker source-over rich analytic dab pipeline",
    layout: "auto",
    vertex,
    fragment: {
      module: brushModule,
      entryPoint: "fs_main",
      targets: [
        {
          format: WEBGP_RUNTIME_TEXTURE_FORMAT,
          blend: {
            color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        },
      ],
    },
    primitive: { topology: "triangle-list" },
  });
  const erasePipeline = device.createRenderPipeline({
    label: "Studio Engine Worker destination-out rich analytic dab pipeline",
    layout: "auto",
    vertex,
    fragment: {
      module: brushModule,
      entryPoint: "fs_main",
      targets: [
        {
          format: WEBGP_RUNTIME_TEXTURE_FORMAT,
          blend: {
            color: { srcFactor: "zero", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "zero", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        },
      ],
    },
    primitive: { topology: "triangle-list" },
  });
  const presentationBindGroupLayout = device.createBindGroupLayout({
    label: "Studio Engine Worker brush presentation bindings",
    entries: [
      {
        binding: 0,
        visibility: 0x02,
        texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
      },
    ],
  });
  const presentationModule = device.createShaderModule({
    label: "Studio Engine Worker linear-sRGB presentation shader",
    code: STUDIO_WEBGPU_PRESENTATION_SHADER,
  });
  const presentationPipeline = device.createRenderPipeline({
    label: "Studio Engine Worker brush presentation pipeline",
    layout: device.createPipelineLayout({
      label: "Studio Engine Worker brush presentation layout",
      bindGroupLayouts: [presentationBindGroupLayout],
    }),
    vertex: { module: presentationModule, entryPoint: "vs_main" },
    fragment: {
      module: presentationModule,
      entryPoint: "fs_main",
      targets: [{ format: canvasFormat }],
    },
    primitive: { topology: "triangle-list" },
  });
  return {
    normalPipeline,
    erasePipeline,
    presentationPipeline,
    presentationBindGroupLayout,
  };
}
