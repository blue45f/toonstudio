export interface PanoramaViewpoint {
  yaw: number;
  pitch: number;
  fov: number;
}
interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
const RAD = Math.PI / 180;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
const wrap = (n: number, period: number) => n - Math.floor(n / period) * period;

export const DEFAULT_VIEW: PanoramaViewpoint = { yaw: 0, pitch: 0, fov: 90 };

export function dragPanorama(start: PanoramaViewpoint, dx: number, dy: number, displayWidth: number): PanoramaViewpoint {
  if (![dx, dy, displayWidth].every(Number.isFinite) || displayWidth <= 0) return start;
  // 화각을 좁힐수록 같은 손짓으로 더 작은 각도만 움직인다.
  const angle = (delta: number) => Math.atan(2 * delta / displayWidth * Math.tan(start.fov * RAD / 2)) / RAD;
  return {
    yaw: Math.round(wrap(start.yaw - angle(dx) + 180, 360) - 180),
    pitch: Math.round(clamp(start.pitch + angle(dy), -90, 90)),
    fov: start.fov,
  };
}

function isRaster(r: Raster, max: number) {
  return [r.width, r.height].every(n => Number.isSafeInteger(n) && n > 0 && n <= max)
    && r.data instanceof Uint8ClampedArray && r.data.length === r.width * r.height * 4;
}

// 구면의 좌우 이음선은 이어 붙이고 극점은 마지막 화소를 유지한다.
// 투명한 화소의 색이 번지지 않도록 알파를 곱한 뒤 네 이웃을 보간한다.
function sample(source: Raster, u: number, v: number, output: Uint8ClampedArray, offset: number) {
  const { data, width, height } = source;
  const x = wrap(u, width);
  const y = clamp(v, 0, height - 1);
  const left = Math.floor(x);
  const right = (left + 1) % width;
  const top = Math.floor(y);
  const bottom = Math.min(top + 1, height - 1);
  const fx = x - left;
  const fy = y - top;
  const a = (top * width + left) * 4;
  const b = (top * width + right) * 4;
  const c = (bottom * width + left) * 4;
  const d = (bottom * width + right) * 4;
  const wa = data[a + 3] * (1 - fx) * (1 - fy);
  const wb = data[b + 3] * fx * (1 - fy);
  const wc = data[c + 3] * (1 - fx) * fy;
  const wd = data[d + 3] * fx * fy;
  const alpha = wa + wb + wc + wd;
  output[offset + 3] = alpha;
  for (let channel = 0; channel < 3; channel++) {
    output[offset + channel] = alpha < 0.5 ? 0 :
      (data[a + channel] * wa + data[b + channel] * wb + data[c + channel] * wc + data[d + channel] * wd) / alpha;
  }
}

/** 각 출력 화소의 중심을 카메라 평면에서 구면으로 역투영한다. 화각은 가로 기준이다. */
export function projectPanorama(source: Raster, output: Raster, view: PanoramaViewpoint): void {
  if (!isRaster(source, 2048) || source.width !== source.height * 2 || !isRaster(output, 1024)
      || source.data.buffer === output.data.buffer) throw new RangeError("파노라마 크기와 출력 영역을 확인해 주세요.");
  if (![view.yaw, view.pitch, view.fov].every(Number.isFinite)
      || Math.abs(view.yaw) > 180 || Math.abs(view.pitch) > 90 || view.fov < 30 || view.fov > 120) {
    throw new RangeError("파노라마 시야 각도를 확인해 주세요.");
  }
  const yaw = view.yaw * RAD;
  const sin = Math.sin(view.pitch * RAD);
  const cos = Math.cos(view.pitch * RAD);
  const scale = 2 * Math.tan(view.fov * RAD / 2) / output.width;
  for (let row = 0; row < output.height; row++) {
    const y = (output.height / 2 - row - 0.5) * scale;
    const vertical = sin + y * cos;
    const depth = cos - y * sin;
    for (let col = 0; col < output.width; col++) {
      const x = (col + 0.5 - output.width / 2) * scale;
      const longitude = yaw + Math.atan2(x, depth);
      const latitude = Math.atan2(vertical, Math.sqrt(x * x + depth * depth));
      sample(source, (0.5 + longitude / (2 * Math.PI)) * source.width - 0.5,
        (0.5 - latitude / Math.PI) * source.height - 0.5, output.data, (row * output.width + col) * 4);
    }
  }
}
