import { NORMAL_LIGHTING_MAX_PIXELS } from "./studio-normal-lighting";

import type { StudioShadingNormalField } from "../studio-shading-assist";

export interface StudioDepthNormalRefinementOptions {
  readonly calibration: boolean;
  readonly detail: boolean;
}
export interface StudioDepthNormalRefinementField extends StudioShadingNormalField {
  readonly mask?: Uint8Array;
}

function validate(field: StudioDepthNormalRefinementField): void {
  const { width, height, normals, mask } = field;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > 16_384 || height > 16_384 || width * height > NORMAL_LIGHTING_MAX_PIXELS
    || !(normals instanceof Float32Array) || normals.length !== width * height * 3
    || (mask !== undefined && (!(mask instanceof Uint8Array) || mask.length !== width * height))) throw new Error("normal-vector");
  for (let offset = 0; offset < normals.length; offset += 3) {
    const length = Math.hypot(normals[offset] ?? 0, normals[offset + 1] ?? 0, normals[offset + 2] ?? 0);
    if (!Number.isFinite(length) || length < 1e-6) throw new Error("normal-vector");
  }
}
function setUnit(out: Float32Array, offset: number, x: number, y: number, z: number): void {
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length < 1e-6) throw new Error("normal-vector");
  out[offset] = x / length; out[offset + 1] = y / length; out[offset + 2] = z / length;
}
async function yieldRow(y: number, signal: AbortSignal): Promise<void> {
  if (y % 32 === 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    signal.throwIfAborted();
  }
}
const inside = (field: StudioDepthNormalRefinementField, pixel: number) => !field.mask || (field.mask[pixel] ?? 0) !== 0;

/** 읽은 형태의 법선만 보정한다. AI를 다시 부르거나 원본 필드·배경 마스크를 바꾸지 않는다. */
export async function refineStudioDepthNormalField(
  field: StudioDepthNormalRefinementField,
  options: StudioDepthNormalRefinementOptions,
  signal: AbortSignal,
): Promise<StudioDepthNormalRefinementField> {
  signal.throwIfAborted();
  validate(field);
  if (!options.calibration && !options.detail) return field;
  const { width, height } = field;
  let normals = field.normals.slice();
  let sumX = 0, sumY = 0, sumZ = 0, count = 0;
  for (let y = 0; y < height; y += 1) {
    await yieldRow(y, signal);
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x, offset = pixel * 3;
      if (!inside(field, pixel)) continue;
      setUnit(normals, offset, normals[offset] ?? 0, normals[offset + 1] ?? 0, normals[offset + 2] ?? 0);
      sumX += normals[offset] ?? 0; sumY += normals[offset + 1] ?? 0; sumZ += normals[offset + 2] ?? 0;
      count += 1;
    }
  }
  if (count === 0) throw new Error("normal-vector");
  if (options.calibration) {
    const length = Math.hypot(sumX, sumY, sumZ);
    if (!Number.isFinite(length) || length < 1e-6) throw new Error("normal-vector");
    const mx = sumX / length, my = sumY / length, mz = Math.max(-1, Math.min(1, sumZ / length));
    // 평균 방향에서 +Z로 향하는 최소 회전. 정확한 반대 방향에서는 X축 반 바퀴를 쓴다.
    const scale = Math.sqrt(2 * (1 + mz));
    const qx = scale < 1e-6 ? 1 : my / scale;
    const qy = scale < 1e-6 ? 0 : -mx / scale;
    const qw = scale < 1e-6 ? 0 : scale / 2;
    for (let y = 0; y < height; y += 1) {
      await yieldRow(y, signal);
      for (let x = 0; x < width; x += 1) {
        const pixel = y * width + x, offset = pixel * 3;
        if (!inside(field, pixel)) continue;
        const nx = normals[offset] ?? 0, ny = normals[offset + 1] ?? 0, nz = normals[offset + 2] ?? 0;
        const tx = 2 * qy * nz, ty = -2 * qx * nz, tz = 2 * (qx * ny - qy * nx);
        setUnit(normals, offset, nx + qw * tx + qy * tz, ny + qw * ty - qx * tz, nz + qw * tz + qx * ty - qy * tx);
      }
    }
  }
  if (options.detail) {
    const sharpened = normals.slice();
    for (let y = 0; y < height; y += 1) {
      await yieldRow(y, signal);
      for (let x = 0; x < width; x += 1) {
        const pixel = y * width + x, offset = pixel * 3;
        if (!inside(field, pixel)) continue;
        const nx = normals[offset] ?? 0, ny = normals[offset + 1] ?? 0, nz = normals[offset + 2] ?? 0;
        let ax = 0, ay = 0, az = 0, weightSum = 0;
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const sx = Math.max(0, Math.min(width - 1, x + dx)), sy = Math.max(0, Math.min(height - 1, y + dy));
          const neighbor = sy * width + sx, at = neighbor * 3;
          if (!inside(field, neighbor)) continue;
          const vx = normals[at] ?? 0, vy = normals[at + 1] ?? 0, vz = normals[at + 2] ?? 0;
          // 60도를 넘는 방향 경계는 넘지 않는다. 투명 영역의 평면도 평균에서 제외한다.
          if (nx * vx + ny * vy + nz * vz < 0.5) continue;
          const weight = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
          ax += vx * weight; ay += vy * weight; az += vz * weight; weightSum += weight;
        }
        if (weightSum === 0) continue;
        const length = Math.hypot(ax, ay, az);
        if (!Number.isFinite(length) || length < 1e-6) throw new Error("normal-vector");
        ax /= length; ay /= length; az /= length;
        // 전체 입체감 배율과 달리 국소 방향 차이만 강조한다.
        setUnit(sharpened, offset, nx + 0.65 * (nx - ax), ny + 0.65 * (ny - ay), nz + 0.65 * (nz - az));
      }
    }
    normals = sharpened;
  }
  signal.throwIfAborted();
  return { ...field, normals };
}
