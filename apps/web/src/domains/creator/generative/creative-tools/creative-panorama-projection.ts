import { assertCreativeImageSize, CREATIVE_INPUT_LIMITS } from "./creative-input";

export interface PanoramaPlane {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface PanoramaView {
  readonly yaw: number;
  readonly pitch: number;
  /** 수평 화각과 회전은 도 단위다. */
  readonly fov: number;
}

export const PANORAMA_FACES = ["front", "right", "back", "left", "up", "down"] as const;

type Size = Pick<PanoramaPlane, "width" | "height">;

export function assertPanoramaLayout(planes: readonly Size[]): void {
  const first = planes[0];
  if (!first || (planes.length !== 1 && planes.length !== 6)) {
    throw new Error("2:1 파노라마 한 장 또는 정사각형 사진 여섯 장을 골라 주세요.");
  }
  for (const { width, height } of planes) {
    assertCreativeImageSize(width, height);
    if (planes.length === 1 && width !== 2 * height) throw new Error("전방위 사진의 가로와 세로 비율은 2:1이어야 해요.");
    if (planes.length === 6 && (width !== height || width !== first.width)) throw new Error("여섯 면은 크기가 같은 정사각형이어야 해요.");
  }
  if (first.width * first.height * planes.length > CREATIVE_INPUT_LIMITS.maxPixels) {
    throw new Error("여섯 면의 전체 픽셀 수가 1,677만을 넘어요. 원본을 줄여 주세요.");
  }
}

type Point = { face: number; x: number; y: number };

// 오른쪽이 +X, 위가 +Y, 앞이 +Z다. 위쪽 면의 아래 모서리와 아래쪽 면의 위 모서리가 앞을 향한다.
function locateCube(point: Point, x: number, y: number, z: number, side: number): void {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (az >= ax && az >= ay) {
    point.face = z >= 0 ? 0 : 2;
    point.x = x / z;
    point.y = -y / az;
  } else if (ax >= ay) {
    point.face = x >= 0 ? 1 : 3;
    point.x = -z / x;
    point.y = -y / ax;
  } else {
    point.face = y >= 0 ? 4 : 5;
    point.x = x / ay;
    point.y = z / y;
  }
  point.x = (point.x + 1) * side / 2 - 0.5;
  point.y = (point.y + 1) * side / 2 - 0.5;
}

function adjacentCube(point: Point, face: number, col: number, row: number, side: number): void {
  const u = (2 * col + 1) / side - 1;
  const v = (2 * row + 1) / side - 1;
  switch (face) {
    case 0: return locateCube(point, u, -v, 1, side);
    case 1: return locateCube(point, 1, -v, -u, side);
    case 2: return locateCube(point, -u, -v, -1, side);
    case 3: return locateCube(point, -1, -v, u, side);
    case 4: return locateCube(point, u, 1, v, side);
    default: return locateCube(point, u, -1, -v, side);
  }
}

function createSampler(planes: readonly PanoramaPlane[]) {
  assertPanoramaLayout(planes);
  const source = planes[0];
  if (!source || planes.some(({ width, height, data }) => data.length !== width * height * 4)) {
    throw new Error("파노라마 입력 픽셀을 읽지 못했어요.");
  }
  const first = source;
  const { width, height } = first;
  const cube = planes.length === 6;
  const point: Point = { face: 0, x: 0, y: 0 };
  const neighbor: Point = { face: 0, x: 0, y: 0 };
  const pi = Math.PI;
  let red = 0, green = 0, blue = 0, alpha = 0;
  function accumulate(face: number, col: number, row: number, weight: number): void {
    if (weight === 0) return;
    if (cube) {
      if (col < 0 || col >= width || row < 0 || row >= height) {
        // 면 바깥 보간점도 이웃 면으로 투영해 한쪽 색이 늘어나지 않게 한다.
        adjacentCube(neighbor, face, col, row, width);
        face = neighbor.face;
        col = Math.max(0, Math.min(width - 1, Math.round(neighbor.x)));
        row = Math.max(0, Math.min(height - 1, Math.round(neighbor.y)));
      }
    } else {
      // 극점을 넘으면 경도를 반 바퀴 돌리고, 경도 경계는 좌우 픽셀을 이어 보간한다.
      if (row < 0 || row >= height) {
        row = row < 0 ? 0 : height - 1;
        col += width / 2;
      }
      col = (col + width) % width;
    }
    const rgba = (planes[face] ?? first).data;
    const offset = (row * width + col) * 4;
    const a = weight * (rgba[offset + 3] ?? 0);
    red += a * (rgba[offset] ?? 0);
    green += a * (rgba[offset + 1] ?? 0);
    blue += a * (rgba[offset + 2] ?? 0);
    alpha += a;
  }
  return (x: number, y: number, z: number, data: Uint8ClampedArray, offset: number) => {
    if (cube) locateCube(point, x, y, z, width);
    else {
      point.x = (0.5 + Math.atan2(x, z) / (2 * pi)) * width - 0.5;
      point.y = (0.5 - Math.atan2(y, Math.hypot(x, z)) / pi) * height - 0.5;
    }
    const x0 = Math.floor(point.x), y0 = Math.floor(point.y);
    const fx = point.x - x0, fy = point.y - y0;
    red = green = blue = alpha = 0;
    accumulate(point.face, x0, y0, (1 - fx) * (1 - fy));
    accumulate(point.face, x0 + 1, y0, fx * (1 - fy));
    accumulate(point.face, x0, y0 + 1, (1 - fx) * fy);
    accumulate(point.face, x0 + 1, y0 + 1, fx * fy);
    data[offset] = alpha > 0 ? red / alpha : 0;
    data[offset + 1] = alpha > 0 ? green / alpha : 0;
    data[offset + 2] = alpha > 0 ? blue / alpha : 0;
    data[offset + 3] = alpha;
  };
}

/** 카메라가 없을 때는 전체 구면을 2:1로 펼친다. 호출자는 미리보기와 분할 출력에 같은 투영을 쓴다. */
export function createPanoramaProjection(
  planes: readonly PanoramaPlane[],
  width: number,
  height: number,
  view: PanoramaView | null,
) {
  assertCreativeImageSize(width, height);
  if (view && (![view.yaw, view.pitch, view.fov].every(Number.isFinite) || Math.abs(view.pitch) > 90 || view.fov < 20 || view.fov > 130)) {
    throw new Error("상하 각도는 ±90°, 수평 화각은 20°부터 130°까지 조절할 수 있어요.");
  }
  if (!view && width !== 2 * height) throw new Error("전방위 출력은 가로가 세로의 두 배여야 해요.");
  const sample = createSampler(planes);
  const radians = Math.PI / 180;
  const pitch = (view?.pitch ?? 0) * radians;
  const yaw = ((view?.yaw ?? 0) % 360) * radians;
  const scale = 2 * Math.tan((view?.fov ?? 90) * radians / 2) / width;
  const sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
  const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw);
  const sinLongitude = new Float64Array(width), cosLongitude = new Float64Array(width);
  if (!view) {
    for (let col = 0; col < width; col++) {
      const longitude = ((col + 0.5) / width - 0.5) * 2 * Math.PI;
      sinLongitude[col] = Math.sin(longitude);
      cosLongitude[col] = Math.cos(longitude);
    }
  }
  return (data: Uint8ClampedArray, firstRow = 0) => {
    const rows = data.length / (4 * width);
    if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(firstRow) || firstRow < 0 || rows < 1 || firstRow + rows > height) {
      throw new Error("출력할 픽셀 범위를 다시 확인해 주세요.");
    }
    for (let index = 0; index < rows; index++) {
      const row = index + firstRow;
      let offset = index * width * 4;
      if (view) {
        const up = (height / 2 - row - 0.5) * scale;
        const y = sinPitch + cosPitch * up;
        const z = cosPitch - sinPitch * up;
        for (let col = 0; col < width; col++, offset += 4) {
          const right = (col + 0.5 - width / 2) * scale;
          sample(right * cosYaw + z * sinYaw, y, z * cosYaw - right * sinYaw, data, offset);
        }
      } else {
        const latitude = (0.5 - (row + 0.5) / height) * Math.PI;
        const horizontal = Math.cos(latitude), y = Math.sin(latitude);
        for (let col = 0; col < width; col++, offset += 4) {
          sample(horizontal * (sinLongitude[col] ?? 0), y, horizontal * (cosLongitude[col] ?? 0), data, offset);
        }
      }
    }
  };
}
