/**
 * Pure R8 tip resampling & Photopea ABR descriptor → BrushProgramIR helpers.
 *
 * Kept under `brush/` (not `creator/` root) so `studio-abr-import.ts` stays well
 * under the 800-line source-size ratchet while sharing zero eager-graph edges.
 */

import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  type StudioBrushTextureCombineModeV1,
} from "./studio-brush-texture-combine";

import type { StudioBrushDynamicsSource } from "./studio-brush-dynamics-types";
import type { BrushProgramIR, DynamicMappingIR } from "@toonstudio/studio-project-model";
import type { Brush, BrushDynamics } from "ag-psd";

export interface StudioAbrDescriptorSummary {
  readonly hasDualBrush: boolean;
  readonly hasTexture: boolean;
  readonly hasColorDynamics: boolean;
  readonly wetEdges: boolean;
  readonly hasScatter: boolean;
  readonly hasBrushPose: boolean;
  readonly hasTransfer: boolean;
  readonly brushPose?: {
    readonly overrideAngle: boolean;
    readonly overrideTiltX: boolean;
    readonly overrideTiltY: boolean;
    readonly overridePressure: boolean;
    readonly tiltX: number;
    readonly tiltY: number;
    readonly angle: number;
    readonly pressure: number;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

/** 파일 안의 id는 끝에 0이 붙거나 대소문자가 섞여 있다. */
export function normalizedAbrId(value: string): string {
  return value.replaceAll("\0", "").trim().toLowerCase();
}

export function normalizedAbrUnitFraction(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return clamp(value > 1 ? value / 100 : value, 0, 1);
}

/**
 * 파일에 적힌 최솟값(0..1). 옛 Photoshop 파일에는 없고, ag-psd 31은 없는 백분율을 1로 돌려준다. 함께 적힌 제어의 최솟값까지 모두 1이면
 * 적히지 않은 것으로 보고 null을 돌려준다. 1을 그대로 쓰면 펜을 눌러도 아무것도 바뀌지 않는다.
 */
export function recordedAbrMinimum(minimum: number | undefined, together: readonly BrushDynamics[] = []): number | null {
  if (minimum === undefined || (minimum >= 1 && together.every((dynamics) => dynamics.minimum >= 1))) return null;
  return clamp(minimum, 0, 1);
}

/** 제어 밖에 따로 적힌 최소 지름과 최소 원형도. */
export function recordedAbrShapeMinimum(shape: Brush["shapeDynamics"], key: "minimumDiameter" | "minimumRoundness"): number | null {
  return shape ? recordedAbrMinimum(shape[key], [shape.sizeDynamics, shape.angleDynamics, shape.roundnessDynamics]) : null;
}

/** 브러시 포즈가 고정한 펜 입력(0..1). 그 입력을 읽는 제어는 펜과 상관없이 늘 같은 값이고, 읽는 제어가 없으면 포즈는 아무것도 바꾸지 않는다. */
export type PosedAbrInputs = Partial<Record<StudioBrushDynamicsSource, number>>;

export function posedAbrInputs(pose: Brush["brushPose"]): PosedAbrInputs {
  if (!pose) return {};
  const turn = (degrees: number) => clamp(((degrees % 360) + 360) % 360, 0, 360) / 360;
  // 기울기는 축마다 −100~100이다. 한 축만 0으로 고정한 포즈는 다른 축을 펜에 맡긴 것이라 고정으로 보지 않는다.
  const tiltX = pose.overrideTiltX ? pose.tiltX : 0, tiltY = pose.overrideTiltY ? pose.tiltY : 0;
  return {
    ...(pose.overridePressure ? { pressure: normalizedAbrUnitFraction(pose.pressure, 1) } : {}),
    ...(pose.overrideAngle ? { twist: turn(pose.angle) } : {}),
    ...(tiltX !== 0 || tiltY !== 0 || (pose.overrideTiltX && pose.overrideTiltY)
      ? { "tilt-magnitude": clamp(Math.hypot(tiltX, tiltY) / 100, 0, 1), "tilt-azimuth": turn(Math.atan2(tiltY, tiltX) * 180 / Math.PI) }
      : {}),
  };
}

export function mapAbrTextureBlendMode(blendMode: string | undefined): StudioBrushTextureCombineModeV1 {
  const normalized = (blendMode ?? "multiply").toLowerCase().replace(/\s+/gu, "-");
  if ((STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1 as readonly string[]).includes(normalized)) {
    return normalized as StudioBrushTextureCombineModeV1;
  }
  if (normalized === "subtraction") return "subtract";
  if (normalized === "linear-height") return "linear-height";
  if (normalized === "linear-burn") return "linear-burn";
  if (normalized === "color-dodge") return "color-dodge";
  if (normalized === "color-burn") return "color-burn";
  if (normalized === "hard-mix") return "hard-mix";
  return "multiply";
}

/** Area-averaged (box-filter) R8 downsample when shrinking; bilinear when upscaling. */
export function resampleStudioAbrR8Alpha(
  source: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): Uint8Array {
  const output = new Uint8Array(dstWidth * dstHeight);
  if (srcWidth === dstWidth && srcHeight === dstHeight) {
    output.set(source.subarray(0, output.length));
    return output;
  }
  const scaleX = srcWidth / dstWidth;
  const scaleY = srcHeight / dstHeight;
  if (scaleX > 1 || scaleY > 1) {
    for (let dy = 0; dy < dstHeight; dy++) {
      const sy0 = dy * scaleY;
      const sy1 = Math.min(srcHeight, (dy + 1) * scaleY);
      const yStart = Math.floor(sy0);
      const yEnd = Math.min(srcHeight - 1, Math.ceil(sy1) - 1);
      for (let dx = 0; dx < dstWidth; dx++) {
        const sx0 = dx * scaleX;
        const sx1 = Math.min(srcWidth, (dx + 1) * scaleX);
        const xStart = Math.floor(sx0);
        const xEnd = Math.min(srcWidth - 1, Math.ceil(sx1) - 1);
        let sum = 0;
        let weight = 0;
        for (let sy = yStart; sy <= yEnd; sy++) {
          const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
          if (wy <= 0) continue;
          const rowOffset = sy * srcWidth;
          for (let sx = xStart; sx <= xEnd; sx++) {
            const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
            if (wx <= 0) continue;
            const w = wx * wy;
            sum += (source[rowOffset + sx] ?? 0) * w;
            weight += w;
          }
        }
        output[dy * dstWidth + dx] = weight > 0 ? Math.round(sum / weight) : 0;
      }
    }
    return output;
  }

  for (let dy = 0; dy < dstHeight; dy++) {
    const sy = ((dy + 0.5) / dstHeight) * srcHeight - 0.5;
    const top = Math.max(0, Math.min(srcHeight - 1, Math.floor(sy)));
    const bottom = Math.min(srcHeight - 1, top + 1);
    const ty = Math.max(0, Math.min(1, sy - top));
    for (let dx = 0; dx < dstWidth; dx++) {
      const sx = ((dx + 0.5) / dstWidth) * srcWidth - 0.5;
      const left = Math.max(0, Math.min(srcWidth - 1, Math.floor(sx)));
      const right = Math.min(srcWidth - 1, left + 1);
      const tx = Math.max(0, Math.min(1, sx - left));
      const topVal = source[top * srcWidth + left]! * (1 - tx) + source[top * srcWidth + right]! * tx;
      const botVal = source[bottom * srcWidth + left]! * (1 - tx) + source[bottom * srcWidth + right]! * tx;
      output[dy * dstWidth + dx] = Math.round(topVal * (1 - ty) + botVal * ty);
    }
  }
  return output;
}

/** 정사각형 촉 그림을 가로·세로로 거울처럼 뒤집는다. */
export function mirrorStudioAbrR8Alpha(alpha: Uint8Array, size: number, { flipX, flipY }: { readonly flipX: boolean; readonly flipY: boolean }): Uint8Array {
  if (!flipX && !flipY) return alpha;
  return alpha.map((_, index) => {
    const x = index % size, y = (index - x) / size;
    return alpha[(flipY ? size - 1 - y : y) * size + (flipX ? size - 1 - x : x)] ?? 0;
  });
}

export function buildAbrProgramIr(
  brush: Brush,
  name: string,
  index: number,
  seed: number,
  size: number,
  opacity: number,
  spacingRatio: number,
  sampleId: string | null,
): BrushProgramIR {
  const sizeDynamics: DynamicMappingIR[] = [
    { input: "constant", curve: [Math.min(1, size / 1000), Math.min(1, size / 1000)], min: 0, max: 1 },
  ];
  const szDyn = brush.shapeDynamics?.sizeDynamics;
  const minimumDiameter = recordedAbrShapeMinimum(brush.shapeDynamics, "minimumDiameter");
  if (szDyn && szDyn.control === "pen pressure") {
    sizeDynamics.push({ input: "pressure", curve: [minimumDiameter ?? 0, 1], min: 0, max: 1 });
  } else if (szDyn && szDyn.control === "pen tilt") {
    sizeDynamics.push({ input: "tiltAltitude", curve: [minimumDiameter ?? 1, 1], min: 0, max: 1 });
  }

  const flowDynamics: DynamicMappingIR[] = [
    { input: "constant", curve: [opacity, opacity], min: 0, max: 1 },
  ];
  const opDyn = brush.transfer?.opacityDynamics ?? brush.toolOptions?.opacityDynamics;
  if (opDyn && opDyn.control === "pen pressure") {
    flowDynamics.push({ input: "pressure", curve: [recordedAbrMinimum(opDyn.minimum, brush.transfer && Object.values(brush.transfer)) ?? 0, 1], min: 0, max: 1 });
  }

  const isSmudge = brush.toolOptions?.type === "smudge brush";
  const isWet = brush.wetEdges || brush.toolOptions?.type === "mixer brush" || (brush.toolOptions?.wetness ?? 0) > 0;
  const mixingKind: "none" | "smudge" | "wet" = isSmudge ? "smudge" : isWet ? "wet" : "none";
  const mixingStrength = isSmudge
    ? normalizedAbrUnitFraction(brush.toolOptions?.strength, 0.5)
    : isWet
      ? normalizedAbrUnitFraction(brush.toolOptions?.wetness ?? brush.toolOptions?.mix, 0.55)
      : 0;
  const hardness = brush.shape.type === "computed"
    ? clamp(brush.shape.hardness, 0, 1)
    : brush.shape.type === "tips"
      ? clamp(brush.shape.tipsHardness, 0, 1)
      : 1;

  const providerPreference = ["hokusai-natural-media"];
  if (brush.dualBrush) providerPreference.push("abr:dual-brush");
  if (brush.texture) providerPreference.push("abr:texture");
  if (brush.colorDynamics) providerPreference.push("abr:color-dynamics");
  if (brush.wetEdges) providerPreference.push("abr:wet-edges");
  if (brush.brushPose) providerPreference.push("abr:brush-pose");

  return {
    id: `abr:${index}:${seed.toString(16)}`,
    name,
    stabilizer: {
      kind: "ema",
      strength: clamp((brush.toolOptions?.smoothingValue ?? 0) / 100, 0, 1),
      predictionMs: 0,
    },
    sizeDynamics,
    flowDynamics,
    geometry: {
      kind: "perfect-freehand",
      thinning: 0.5,
      smoothing: 0.5,
      streamline: clamp((brush.toolOptions?.smoothingValue ?? 0) / 100, 0, 1),
      capStart: true,
      capEnd: true,
    },
    tip: {
      kind: sampleId ? "image" : brush.dualBrush || brush.texture ? "stamp" : "round",
      hardness,
      spacingPct: clamp(Math.round(spacingRatio * 1000) / 10, 1, 1000),
      angleJitterDeg: clamp((brush.shapeDynamics?.angleDynamics.jitter ?? 0) * 360, 0, 180),
      ...(sampleId ? { imageAssetId: sampleId } : {}),
    },
    mixing: { kind: mixingKind, strength: mixingStrength },
    output: { target: "raster-tiles", bake: "flatten" },
    providerPreference,
  };
}
