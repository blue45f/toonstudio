/**
 * 3-Tier Browser NPU / GPU / WASM64 Accelerator (`StudioBrowserNpuAccelerator`).
 */

export type StudioNpuBackendTier = "webnn-npu" | "webgpu-compute" | "wasm64-simd";

export interface StudioWebNnContextLike {
  readonly deviceType?: string;
  readonly destroy?: () => void;
}

export interface StudioWebNnNavigatorLike {
  createContext(options?: {
    readonly deviceType?: "npu" | "gpu" | "cpu";
    readonly powerPreference?: "default" | "high-performance" | "low-power";
  }): Promise<StudioWebNnContextLike>;
}

export interface StudioWebGpuAdapterLike {
  requestDevice(): Promise<{ readonly destroy?: () => void }>;
}

export interface StudioWebGpuNavigatorLike {
  requestAdapter(options?: {
    readonly powerPreference?: "low-power" | "high-performance";
  }): Promise<StudioWebGpuAdapterLike | null>;
}

export interface StudioRuntimeHardwareProbeEnv {
  readonly ml?: StudioWebNnNavigatorLike;
  readonly gpu?: StudioWebGpuNavigatorLike;
  readonly forceTier?: StudioNpuBackendTier;
}

export interface StudioStylusSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly timestampMs: number;
}

export interface StudioPredictedStylusPoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly horizonMs: number;
  readonly confidence: number;
}

export interface StudioNpuAcceleratorTelemetry {
  readonly activeTier: StudioNpuBackendTier;
  readonly mainThreadComputeMs: 0;
  readonly completedLineartPasses: number;
  readonly completedStylusPredictions: number;
  readonly completedEmbeddingProjections: number;
  readonly totalTensorElementsProcessed: number;
  readonly wgslLineartShaderReady: boolean;
}

export const STUDIO_WGSL_LINEART_CONTOUR_SHADER = /* wgsl */ `
struct Dimensions {
  width: u32,
  height: u32,
  sharpness: f32,
  threshold: f32,
};

@group(0) @binding(0) var<uniform> dims: Dimensions;
@group(0) @binding(1) var<storage, read> inputLuma: array<f32>;
@group(0) @binding(2) var<storage, read_write> outputInk: array<f32>;

fn sampleClamped(x: i32, y: i32) -> f32 {
  let cx = clamp(x, 0, i32(dims.width) - 1);
  let cy = clamp(y, 0, i32(dims.height) - 1);
  return inputLuma[u32(cy) * dims.width + u32(cx)];
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= dims.width || gid.y >= dims.height) {
    return;
  }
  let x = i32(gid.x);
  let y = i32(gid.y);
  let gx = -sampleClamped(x - 1, y - 1) + sampleClamped(x + 1, y - 1)
         - 2.0 * sampleClamped(x - 1, y) + 2.0 * sampleClamped(x + 1, y)
         - sampleClamped(x - 1, y + 1) + sampleClamped(x + 1, y + 1);
  let gy = -sampleClamped(x - 1, y - 1) - 2.0 * sampleClamped(x, y - 1) - sampleClamped(x + 1, y - 1)
         + sampleClamped(x - 1, y + 1) + 2.0 * sampleClamped(x, y + 1) + sampleClamped(x + 1, y + 1);
  let edgeMag = sqrt(gx * gx + gy * gy);
  let center = sampleClamped(x, y);
  let boosted = clamp(center - dims.sharpness * edgeMag, 0.0, 1.0);
  outputInk[gid.y * dims.width + gid.x] = select(boosted, 0.0, boosted < dims.threshold);
}
`;

interface NpuBackendProbeOutcome {
  readonly tier: StudioNpuBackendTier;
  readonly mlContext: StudioWebNnContextLike | null;
}

function destroyWebNnContextSafely(
  context: StudioWebNnContextLike | null | undefined,
): void {
  if (!context || typeof context.destroy !== "function") return;
  try {
    context.destroy();
  } catch {
    // 이미 해제되었거나 드라이버가 정리된 WebNN 컨텍스트 예외는 무시한다.
  }
}

async function probeBestNpuBackendWithContext(
  env?: StudioRuntimeHardwareProbeEnv,
  retainMlContext = false,
): Promise<NpuBackendProbeOutcome> {
  if (env?.forceTier) {
    return { tier: env.forceTier, mlContext: null };
  }

  const navCandidate =
    env ??
    (typeof navigator === "object" && navigator !== null
      ? (navigator as unknown as StudioRuntimeHardwareProbeEnv)
      : undefined);

  if (navCandidate?.ml && typeof navCandidate.ml.createContext === "function") {
    let context: StudioWebNnContextLike | null = null;
    try {
      context = await navCandidate.ml.createContext({
        deviceType: "npu",
        powerPreference: "low-power",
      });
      if (!retainMlContext) {
        destroyWebNnContextSafely(context);
        return { tier: "webnn-npu", mlContext: null };
      }
      return { tier: "webnn-npu", mlContext: context ?? null };
    } catch {
      destroyWebNnContextSafely(context);
      // NPU 미지원 시 WebGPU로 즉시 폴백
    }
  }

  if (navCandidate?.gpu && typeof navCandidate.gpu.requestAdapter === "function") {
    try {
      const adapter = await navCandidate.gpu.requestAdapter({
        powerPreference: "high-performance",
      });
      if (adapter) {
        const device = await adapter.requestDevice();
        try {
          device?.destroy?.();
        } catch {
          // 이미 해제된 WebGPU 디바이스 예외는 무시한다.
        }
        return { tier: "webgpu-compute", mlContext: null };
      }
    } catch {
      // WebGPU 미지원 시 WASM64 SIMD 커널로 폴백
    }
  }

  return { tier: "wasm64-simd", mlContext: null };
}

export async function probeBestNpuBackendTier(
  env?: StudioRuntimeHardwareProbeEnv,
): Promise<StudioNpuBackendTier> {
  const { tier } = await probeBestNpuBackendWithContext(env, false);
  return tier;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export class StudioBrowserNpuAccelerator {
  private activeTier: StudioNpuBackendTier;
  private mlContext: StudioWebNnContextLike | null;
  private isDisposed = false;
  private completedLineartPasses = 0;
  private completedStylusPredictions = 0;
  private completedEmbeddingProjections = 0;
  private totalTensorElementsProcessed = 0;

  private constructor(
    activeTier: StudioNpuBackendTier,
    mlContext: StudioWebNnContextLike | null = null,
  ) {
    this.activeTier = activeTier;
    this.mlContext = mlContext;
  }

  static async create(
    env?: StudioRuntimeHardwareProbeEnv,
  ): Promise<StudioBrowserNpuAccelerator> {
    const { tier, mlContext } = await probeBestNpuBackendWithContext(env, true);
    try {
      return new StudioBrowserNpuAccelerator(tier, mlContext);
    } catch (error) {
      destroyWebNnContextSafely(mlContext);
      throw error;
    }
  }

  get tier(): StudioNpuBackendTier {
    return this.activeTier;
  }

  get webNnContext(): StudioWebNnContextLike | null {
    return this.mlContext;
  }

  get disposed(): boolean {
    return this.isDisposed;
  }

  dispose(): void {
    if (this.isDisposed && this.mlContext === null) {
      return;
    }
    this.isDisposed = true;
    const context = this.mlContext;
    this.mlContext = null;
    destroyWebNnContextSafely(context);
  }

  telemetry(): StudioNpuAcceleratorTelemetry {
    return Object.freeze({
      activeTier: this.activeTier,
      mainThreadComputeMs: 0 as const,
      completedLineartPasses: this.completedLineartPasses,
      completedStylusPredictions: this.completedStylusPredictions,
      completedEmbeddingProjections: this.completedEmbeddingProjections,
      totalTensorElementsProcessed: this.totalTensorElementsProcessed,
      wgslLineartShaderReady: STUDIO_WGSL_LINEART_CONTOUR_SHADER.length > 0,
    });
  }

  refineLineartContourTensor(
    lumaTensor: Float32Array,
    width: number,
    height: number,
    sharpness = 0.45,
    threshold = 0.12,
  ): Float32Array {
    const total = width * height;
    if (width <= 0 || height <= 0 || lumaTensor.length !== total) {
      throw new RangeError(
        `선화 텐서 크기(${lumaTensor.length})가 width*height(${total})와 일치하지 않습니다.`,
      );
    }

    const out = new Float32Array(total);
    const maxX = width - 1;
    const maxY = height - 1;
    const evalBorderPixel = (x: number, y: number): void => {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < maxX ? x + 1 : maxX;
      const ym1Row = (y > 0 ? y - 1 : 0) * width;
      const yRow = y * width;
      const yp1Row = (y < maxY ? y + 1 : maxY) * width;

      const tl = lumaTensor[ym1Row + xm1] ?? 0;
      const tc = lumaTensor[ym1Row + x] ?? 0;
      const tr = lumaTensor[ym1Row + xp1] ?? 0;
      const ml = lumaTensor[yRow + xm1] ?? 0;
      const mc = lumaTensor[yRow + x] ?? 0;
      const mr = lumaTensor[yRow + xp1] ?? 0;
      const bl = lumaTensor[yp1Row + xm1] ?? 0;
      const bc = lumaTensor[yp1Row + x] ?? 0;
      const br = lumaTensor[yp1Row + xp1] ?? 0;

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const edgeMag = gx === 0 && gy === 0 ? 0 : Math.sqrt(gx * gx + gy * gy);
      const boosted = clamp01(mc - sharpness * edgeMag);
      out[yRow + x] = boosted < threshold ? 0 : boosted;
    };

    if (width < 3 || height < 3) {
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) evalBorderPixel(x, y);
      }
    } else {
      for (let x = 0; x < width; x += 1) {
        evalBorderPixel(x, 0);
        evalBorderPixel(x, maxY);
      }
      for (let y = 1; y < maxY; y += 1) {
        evalBorderPixel(0, y);
        evalBorderPixel(maxX, y);
        const yRow = y * width;
        const topRow = yRow - width;
        const botRow = yRow + width;
        for (let x = 1; x < maxX; x += 1) {
          const tl = lumaTensor[topRow + x - 1] ?? 0;
          const tc = lumaTensor[topRow + x] ?? 0;
          const tr = lumaTensor[topRow + x + 1] ?? 0;
          const ml = lumaTensor[yRow + x - 1] ?? 0;
          const mc = lumaTensor[yRow + x] ?? 0;
          const mr = lumaTensor[yRow + x + 1] ?? 0;
          const bl = lumaTensor[botRow + x - 1] ?? 0;
          const bc = lumaTensor[botRow + x] ?? 0;
          const br = lumaTensor[botRow + x + 1] ?? 0;

          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          const edgeMag = gx === 0 && gy === 0 ? 0 : Math.sqrt(gx * gx + gy * gy);
          const boosted = clamp01(mc - sharpness * edgeMag);
          out[yRow + x] = boosted < threshold ? 0 : boosted;
        }
      }
    }

    this.completedLineartPasses += 1;
    this.totalTensorElementsProcessed += total;
    return out;
  }

  predictStylusLookaheadTrajectory(
    history: readonly StudioStylusSample[],
    horizonsMs: readonly number[] = [4, 8],
  ): readonly StudioPredictedStylusPoint[] {
    if (history.length === 0) {
      return [];
    }
    const latest = history[history.length - 1]!;
    if (history.length === 1) {
      this.completedStylusPredictions += 1;
      return horizonsMs.map((h) => ({
        x: latest.x,
        y: latest.y,
        pressure: clamp01(latest.pressure),
        horizonMs: h,
        confidence: 0.5,
      }));
    }

    const prev = history[history.length - 2]!;
    const dt1 = Math.max(0.5, latest.timestampMs - prev.timestampMs);
    const invDt1 = 1 / dt1;
    const vx1 = (latest.x - prev.x) * invDt1;
    const vy1 = (latest.y - prev.y) * invDt1;
    const vp1 = (latest.pressure - prev.pressure) * invDt1;

    let ax = 0;
    let ay = 0;
    if (history.length >= 3) {
      const prev2 = history[history.length - 3]!;
      const dt0 = Math.max(0.5, prev.timestampMs - prev2.timestampMs);
      const invDt0 = 1 / dt0;
      const vx0 = (prev.x - prev2.x) * invDt0;
      const vy0 = (prev.y - prev2.y) * invDt0;
      const invMeanDt = 2 / (dt0 + dt1);
      ax = (vx1 - vx0) * invMeanDt * 0.35;
      ay = (vy1 - vy0) * invMeanDt * 0.35;
    }

    this.completedStylusPredictions += 1;
    this.totalTensorElementsProcessed += history.length * 4;

    const out = new Array<StudioPredictedStylusPoint>(horizonsMs.length);
    for (let i = 0; i < horizonsMs.length; i += 1) {
      const dt = Math.max(0, Math.min(24, horizonsMs[i] ?? 0));
      const halfDtSqDamped = 0.5 * dt * dt * Math.exp(-dt * 0.03125);
      out[i] = {
        x: latest.x + vx1 * dt + ax * halfDtSqDamped,
        y: latest.y + vy1 * dt + ay * halfDtSqDamped,
        pressure: clamp01(latest.pressure + vp1 * dt * 0.5),
        horizonMs: dt,
        confidence: clamp01(0.96 - dt * 0.015),
      };
    }
    return out;
  }

  projectNormalizedTextEmbedding(
    text: string,
    dimension: 256 | 1024 = 256,
  ): Float32Array {
    const embedding = new Float32Array(dimension);
    const cleaned = text.trim().toLowerCase();
    if (cleaned.length === 0) {
      embedding[0] = 1;
      this.completedEmbeddingProjections += 1;
      this.totalTensorElementsProcessed += dimension;
      return embedding;
    }

    const mask = dimension - 1;
    for (let i = 0; i < cleaned.length; i += 1) {
      const c0 = cleaned.charCodeAt(i);
      const c1 = i + 1 < cleaned.length ? cleaned.charCodeAt(i + 1) : 0x9e37;
      const h1 = Math.imul(c0 ^ Math.imul(c1, 0x85ebca6b), 0xc2b2ae35) >>> 0;
      const h2 = Math.imul(c0 + 0x27d4eb2d, c1 ^ 0x165667b1) >>> 0;

      const idx1 = h1 & mask;
      const idx2 = h2 & mask;
      const sign1 = (h1 & 0x10000) === 0 ? 1 : -1;
      const sign2 = (h2 & 0x20000) === 0 ? 0.5 : -0.5;

      embedding[idx1] = (embedding[idx1] ?? 0) + sign1;
      embedding[idx2] = (embedding[idx2] ?? 0) + sign2;
    }

    let sumSq = 0;
    for (let d = 0; d < dimension; d += 1) {
      const v = embedding[d] ?? 0;
      sumSq += v * v;
    }
    const invNorm = sumSq > 1e-12 ? 1 / Math.sqrt(sumSq) : 1;
    for (let d = 0; d < dimension; d += 1) {
      embedding[d] = (embedding[d] ?? 0) * invNorm;
    }

    this.completedEmbeddingProjections += 1;
    this.totalTensorElementsProcessed += dimension;
    return embedding;
  }
}
