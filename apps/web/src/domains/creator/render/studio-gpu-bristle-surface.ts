/** 강모 붓을 GPU로 그릴 수 있는 화면 크기인지 가린다. 장치를 시험하는 일은 `studio-gpu-bristle-admission.ts`가 한다. */

/** Product floor. Below this the already-selected GPU lane rejects the stroke. */
export const STUDIO_GPU_BRISTLE_SURFACE_LIMITS = Object.freeze({
  minShortEdgePx: 32,
  maxSurfacePixels: 4_000_000,
  maxEdgePx: 8192,
});

export const UNAVAILABLE_SUFFIX_KO =
  " 현재 획을 다른 엔진으로 자동 전환하지 않아요. 다음 획에서 다른 엔진을 명시적으로 선택해 주세요.";

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export type StudioGpuBristleSurfaceRejection =
  | "surface-too-small"
  | "surface-too-large"
  | "surface-invalid";

export interface StudioGpuBristleSurfaceVerdict {
  readonly accepted: boolean;
  readonly reason: StudioGpuBristleSurfaceRejection | null;
  readonly message: string;
}

const SURFACE_MESSAGES_KO: Readonly<
  Record<StudioGpuBristleSurfaceRejection, string>
> = Object.freeze({
  "surface-too-small": "획 영역이 너무 작아 GPU 강모 레인을 쓰지 않아요.",
  "surface-too-large": "캔버스가 너무 커서 GPU 강모 레인을 쓸 수 없어요.",
  "surface-invalid": "획 영역을 계산하지 못해 GPU 강모 레인을 쓰지 않아요.",
});

/**
 * Per-stroke surface floor and ceiling, mirroring `studio-living-ink-product-policy.ts:44-61`:
 * a refusal is a Korean sentence and a terminal result for this selected stroke. Another
 * vector/ribbon provider may be selected only before a later stroke begins.
 */
export function acceptStudioGpuBristleSurface(
  widthPx: number,
  heightPx: number,
  limits: typeof STUDIO_GPU_BRISTLE_SURFACE_LIMITS = STUDIO_GPU_BRISTLE_SURFACE_LIMITS,
): StudioGpuBristleSurfaceVerdict {
  const valid =
    finite(widthPx) && finite(heightPx) && widthPx > 0 && heightPx > 0;
  if (!valid) {
    return Object.freeze({
      accepted: false,
      reason: "surface-invalid" as const,
      message: `${SURFACE_MESSAGES_KO["surface-invalid"]}${UNAVAILABLE_SUFFIX_KO}`,
    });
  }
  const width = Math.ceil(widthPx);
  const height = Math.ceil(heightPx);
  if (Math.min(width, height) < limits.minShortEdgePx) {
    return Object.freeze({
      accepted: false,
      reason: "surface-too-small" as const,
      message: `${SURFACE_MESSAGES_KO["surface-too-small"]}${UNAVAILABLE_SUFFIX_KO}`,
    });
  }
  if (
    width > limits.maxEdgePx
    || height > limits.maxEdgePx
    || width * height > limits.maxSurfacePixels
  ) {
    return Object.freeze({
      accepted: false,
      reason: "surface-too-large" as const,
      message: `${SURFACE_MESSAGES_KO["surface-too-large"]}${UNAVAILABLE_SUFFIX_KO}`,
    });
  }
  return Object.freeze({ accepted: true, reason: null, message: "" });
}
