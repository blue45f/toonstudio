import { isNormalLightingCelSettings } from "@toonstudio/contracts/studio-normal-lighting";
import type { NormalLightingCelSettings } from "@toonstudio/contracts/studio-normal-lighting";

import { validateNormalLightingRaster } from "./studio-normal-lighting";
import type { StudioImageDataLike } from "../filter/filters";
import type { StudioMultiLightSurfaceImage } from "../workspace/multi-light-surface-provider";

function active(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
}
const CEL_PIXELS_PER_YIELD = 16_384;
async function checkpoint(signal: AbortSignal): Promise<void> {
  active(signal);
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  active(signal);
}
function linear(srgb: number): number {
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}
function tint(value: string): readonly [number, number, number] {
  return [parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255];
}
function smoothstep(low: number, high: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}
function matchingNeighbors(labels: Uint8Array, source: StudioImageDataLike, x: number, y: number, label: number): number {
  let count = 0;
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
    if (dx === 0 && dy === 0) continue;
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= source.width || yy >= source.height) continue;
    const at = yy * source.width + xx;
    if (source.data[at * 4 + 3] > 0 && labels[at] === label) count += 1;
  }
  return count;
}

/** 기존 워커의 연속 조명을 셀 톤으로 바꾼다. 알파·RGB 입력과 워커 영수증은 수정하지 않는다. */
export async function applyNormalLightingCelTone(
  source: StudioImageDataLike, output: StudioMultiLightSurfaceImage, cel: NormalLightingCelSettings, signal: AbortSignal,
): Promise<StudioMultiLightSurfaceImage> {
  active(signal);
  validateNormalLightingRaster(source);
  if (!isNormalLightingCelSettings(cel)) throw new Error("invalid-settings");
  if (output.width !== source.width || output.height !== source.height || !(output.data instanceof Float32Array)
    || output.data.length !== source.data.length || output.colorContract !== "scene-linear-straight-rgba-f32") throw new Error("invalid-output");
  if (!cel.enabled || cel.mix === 0) return output;

  const pixels = source.width * source.height;
  const labels = new Uint8Array(pixels), weights = new Uint8Array(pixels);
  const halfBand = Math.min(cel.smoothness, cel.highlightThreshold - cel.shadowThreshold) / 2;
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const index = y * source.width + x, at = index * 4;
      if (index % CEL_PIXELS_PER_YIELD === 0) await checkpoint(signal);
      const alpha = source.data[at + 3] / 255;
      if (!Number.isFinite(output.data[at + 3]) || Math.abs(output.data[at + 3] - alpha) > 1e-6) throw new Error("invalid-output");
      for (let c = 0; c < 3; c += 1) if (!Number.isFinite(output.data[at + c]) || output.data[at + c] < 0) throw new Error("invalid-output");
      if (alpha === 0) continue;
      const base = 0.2126 * linear(source.data[at] / 255) + 0.7152 * linear(source.data[at + 1] / 255) + 0.0722 * linear(source.data[at + 2] / 255);
      // 검정 잉크에는 밝기 비율을 추정할 신호가 없다. 중립으로 두어 임의로 밝히지 않는다.
      if (base <= 1e-8) continue;
      const lit = 0.2126 * output.data[at] + 0.7152 * output.data[at + 1] + 0.0722 * output.data[at + 2];
      const level = Math.pow(Math.min(1, Math.max(0, cel.gain * lit / base / 2)), 1 / cel.gamma);
      const shadow = halfBand === 0 ? Number(level < cel.shadowThreshold)
        : 1 - smoothstep(cel.shadowThreshold - halfBand, cel.shadowThreshold + halfBand, level);
      const light = halfBand === 0 ? Number(level > cel.highlightThreshold)
        : smoothstep(cel.highlightThreshold - halfBand, cel.highlightThreshold + halfBand, level);
      labels[index] = shadow > 0 ? 1 : light > 0 ? 2 : 0;
      weights[index] = Math.round(255 * (shadow > 0 ? shadow : light));
    }
  }

  active(signal);
  const data = new Float32Array(output.data);
  const shadowTint = tint(cel.shadowColor), lightTint = tint(cel.highlightColor);
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const index = y * source.width + x, at = index * 4;
      if (index % CEL_PIXELS_PER_YIELD === 0) await checkpoint(signal);
      if (source.data[at + 3] === 0) continue;
      const label = labels[index];
      // 원래 분류만 읽는 한 번의 정리다. 지운 픽셀이 다음 픽셀의 이웃 수를 바꾸지 않는다.
      const retained = label !== 0 && (cel.cleanup === 0 || matchingNeighbors(labels, source, x, y, label) >= cel.cleanup);
      const weight = retained ? weights[index] / 255 : 0;
      for (let c = 0; c < 3; c += 1) {
        const base = source.data[at + c] / 255;
        const colored = label === 1 ? base * shadowTint[c] : 1 - (1 - base) * (1 - lightTint[c]);
        const target = linear(base + (colored - base) * weight);
        data[at + c] = output.data[at + c] + (target - output.data[at + c]) * cel.mix;
      }
    }
  }
  active(signal);
  return { ...output, data };
}
