import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_NORMAL_MAP_EFFECTS } from "../filter/gallery/studio-filter-gallery-normal-map";

import {
  buildStudioShadingGeometry,
  computeStudioShadingSobelNormals,
  encodeStudioShadingDepthPreview,
  encodeStudioShadingNormalPreview,
  normalizeStudioShadingShape,
  prepareStudioShadingGeometry,
  resampleStudioShadingDepth,
  resampleStudioShadingImage,
  sampleStudioShadingNormal,
  smoothStudioShadingHeightsWithWalls,
  STUDIO_SHADING_SHAPE_DEFAULTS,
  studioShadingLightVector,
  type StudioShadingDepthMap,
} from "./studio-shading-depth-geometry";

import type { StudioImageDataLike } from "../studio-filters";

/** 가운데 원판만 불투명한 그림(배경 투명). */
function disc(size: number, radius: number): StudioImageDataLike {
  const data = new Uint8ClampedArray(size * size * 4);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (Math.hypot(x - center, y - center) <= radius) data.set([200, 170, 150, 255], (y * size + x) * 4);
    }
  }
  return { data, width: size, height: size };
}

const GEOMETRY_REGRESSION_HASHES = ["e629f148", "23577030", "862b453c", "858d8e60"];

function depthMap(size: number, value: (x: number, y: number) => number): StudioShadingDepthMap {
  const data = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) data[y * size + x] = value(x / (size - 1), y / (size - 1));
  return { data, size };
}

describe("형태 필드 — 앞 단계", () => {
  it("마스크 안에서만 정규화해 배경이 훨씬 가까워도 그림 안 대비가 남는다", () => {
    const image = disc(40, 15);
    // 배경은 아주 가깝고(20), 그림 안은 왼쪽 1 → 오른쪽 2로 약하게 기운다(깊이 원판이 그림 원판보다 조금 크다).
    const depth = depthMap(64, (u, v) => (Math.hypot(u - 0.5, v - 0.5) <= 0.45 ? 1 + u : 20));
    const base = prepareStudioShadingGeometry(image, depth);
    const left = base.depth?.[20 * 40 + 8] ?? -1;
    const right = base.depth?.[20 * 40 + 31] ?? -1;
    expect(left).toBeLessThan(0.15);
    expect(right).toBeGreaterThan(0.85);
    expect(base.depth?.[0]).toBe(0);
  });

  it("원판의 실루엣 팽창은 중심이 1에 가깝고 가장자리는 0에 가깝다", () => {
    const base = prepareStudioShadingGeometry(disc(41, 18), null);
    expect(base.depth).toBeNull();
    expect(base.inflation[20 * 41 + 20]).toBeGreaterThan(0.95);
    expect(base.inflation[20 * 41 + 2]).toBeLessThan(0.45);
    expect(base.inflation[0]).toBe(0);
  });

  it("깊이는 픽셀 중심에서 쌍선형으로 되돌린다", () => {
    const depth = { data: new Float32Array([0, 1, 0, 1]), size: 2 };
    const out = resampleStudioShadingDepth(depth, 4, 1);
    expect(Array.from(out).map((value) => Math.round(value * 100) / 100)).toEqual([0, 0.25, 0.75, 1]);
  });
});

describe("형태 필드 — 슬라이더 단계", () => {
  it("둥글기 1이면 깊이를 무시하고, 깊이가 없으면 둥글기와 상관없이 실루엣 입체다", () => {
    const image = disc(32, 12);
    const a = buildStudioShadingGeometry(image, depthMap(32, (u) => u), { roundness: 1 });
    const b = buildStudioShadingGeometry(image, depthMap(32, (u) => 1 - u), { roundness: 1 });
    expect(Array.from(a.normals)).toEqual(Array.from(b.normals));
    const none = buildStudioShadingGeometry(image, null, { roundness: 0 });
    expect(Array.from(none.normals)).toEqual(Array.from(a.normals));
    const tilted = buildStudioShadingGeometry(image, depthMap(32, (u) => u), { roundness: 0 });
    expect(Array.from(tilted.normals)).not.toEqual(Array.from(a.normals));
  });

  it("매끄럽게 해도 마스크 밖으로 번지지 않고 마스크 밖 법선은 (0, 0, 1)이다", () => {
    // 깊이가 고르면 정규화 깊이는 0이고, 둥글기 1이면 실루엣 입체만 남는다.
    const field = buildStudioShadingGeometry(disc(30, 9), depthMap(30, () => 3), { smoothing: 4, roundness: 1 });
    expect(field.heights[0]).toBe(0);
    expect(Array.from(field.normals.slice(0, 3))).toEqual([0, 0, 1]);
    expect(field.heights[15 * 30 + 15]).toBeGreaterThan(0.5);
  });

  it("원판 법선은 바깥을 향한다(Y 위: 화면 위쪽 가장자리는 +y)", () => {
    const field = buildStudioShadingGeometry(disc(48, 20), null, STUDIO_SHADING_SHAPE_DEFAULTS);
    const right = sampleStudioShadingNormal(field, 41, 23.5);
    const top = sampleStudioShadingNormal(field, 23.5, 6);
    expect(right[0]).toBeGreaterThan(0.2);
    expect(top[1]).toBeGreaterThan(0.2);
    expect(Math.hypot(right[0], right[1], right[2])).toBeCloseTo(1, 5);
  });

  it("슬라이더 값은 범위 안으로 자르고 숫자가 아니면 기본값이다", () => {
    expect(normalizeStudioShadingShape({ roundness: 2, relief: 0, smoothing: Number.NaN })).toEqual({ roundness: 1, relief: 0.25, smoothing: 2 });
    expect(normalizeStudioShadingShape(null)).toEqual(STUDIO_SHADING_SHAPE_DEFAULTS);
  });

  it("깊이 보기는 마스크 안만 회색으로 그린다", () => {
    const preview = encodeStudioShadingDepthPreview(buildStudioShadingGeometry(disc(20, 7), null, {}));
    expect(preview.data[3]).toBe(0);
    expect(preview.data[(10 * 20 + 10) * 4 + 3]).toBe(255);
    expect(preview.data[(10 * 20 + 10) * 4]).toBeGreaterThan(200);
  });
});

describe("노멀 맵 필터 규약과의 대조", () => {
  it("정수 회색 언덕에서 map.normal-map(Y 위, 강도 20)과 법선 색이 바이트까지 같다", () => {
    const size = 24;
    const image = { width: size, height: size, data: new Uint8ClampedArray(size * size * 4) };
    const heights = new Float32Array(size * size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const d = Math.hypot(x - 11.5, y - 9.5);
        const level = d >= 10 ? 0 : Math.round(255 * Math.cos((d / 10) * (Math.PI / 2)));
        const alpha = x < 3 ? 128 : 255;
        image.data.set([level, level, level, alpha], (y * size + x) * 4);
        // 필터와 같은 높이: 휘도 × 알파(Float32에 담는다).
        heights[y * size + x] = ((0.299 * level + 0.587 * level + 0.114 * level) / 255) * (alpha / 255);
      }
    }
    const normalMap = STUDIO_FILTER_GALLERY_NORMAL_MAP_EFFECTS[0];
    if (!normalMap) throw new Error("노멀 맵 효과가 없어요.");
    const filtered = { width: size, height: size, data: new Uint8ClampedArray(image.data) };
    normalMap.apply(filtered, { strength: 20, yOrientation: "up" }, { seed: 1, scale: 1 });
    const ours = encodeStudioShadingNormalPreview({
      width: size,
      height: size,
      normals: computeStudioShadingSobelNormals(heights, size, size, 2, new Float64Array(size * size * 3)),
    });
    for (let index = 0; index < size * size; index += 1) {
      expect(Array.from(ours.data.slice(index * 4, index * 4 + 3)), `픽셀 ${index}`).toEqual(Array.from(filtered.data.slice(index * 4, index * 4 + 3)));
    }
  });
});

describe("광원 벡터와 표본", () => {
  it("방위 0/90/180/270은 위/오른쪽/아래/왼쪽이고 고도는 z다(Y 위)", () => {
    const close = (vector: readonly number[]) => vector.map((value) => Math.round(value * 1000) / 1000 + 0);
    expect(close(studioShadingLightVector(0, 0))).toEqual([0, 1, 0]);
    expect(close(studioShadingLightVector(90, 0))).toEqual([1, 0, 0]);
    expect(close(studioShadingLightVector(180, 0))).toEqual([0, -1, 0]);
    expect(close(studioShadingLightVector(270, 0))).toEqual([-1, 0, 0]);
    expect(close(studioShadingLightVector(0, 90))).toEqual([0, 0, 1]);
  });

  it("법선은 쌍선형으로 섞은 뒤 정규화한다", () => {
    const field = { width: 2, height: 1, normals: new Float32Array([1, 0, 0, 0, 1, 0]) };
    const mid = sampleStudioShadingNormal(field, 0.5, 0);
    expect(mid[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(mid[1]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(Array.from(sampleStudioShadingNormal(field, -3, 0))).toEqual([1, 0, 0]);
  });
});

describe("다시 표본", () => {
  it("줄일 때 면적 평균이고 알파를 곱해 섞어 투명한 픽셀의 색이 번지지 않는다", () => {
    const source = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]),
    };
    const out = resampleStudioShadingImage(source, 1, 1);
    expect(Array.from(out.data)).toEqual([255, 0, 0, 128]);
  });

  it("키울 때는 선형 보간이고 같은 크기면 그대로다", () => {
    const source = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 200, 100, 40, 255]) };
    expect(Array.from(resampleStudioShadingImage(source, 2, 1).data)).toEqual(Array.from(source.data));
    const wide = resampleStudioShadingImage(source, 4, 1);
    expect(Array.from(wide.data.slice(4, 8))).toEqual([50, 25, 10, 255]);
  });
});

/** 같은 색 겹침: 몸통 위를 같은 색 팔뚝이 가로지르고, 선화만 둘을 나눈다(REA 10 probe와 같은 모양). */
function sameColorScene(size: number): { image: StudioImageDataLike; barrier: Uint8Array; upper: number[]; lower: number[] } {
  const data = new Uint8ClampedArray(size * size * 4);
  const s = size / 192;
  const inTorso = (x: number, y: number) => x >= 55 * s && x <= 140 * s && y >= 75 * s && y <= 185 * s;
  const inArm = (x: number, y: number) => x >= 30 * s && x <= 150 * s && y >= 100 * s && y <= 125 * s;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (inTorso(x, y) || inArm(x, y)) data.set([90, 110, 170, 255], (y * size + x) * 4);
  // 선: 팔 테두리 두 줄(2px) 중 몸통 안에 든 부분만 그림 안에 있다.
  const barrier = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const onEdge = inArm(x, y) && (!inArm(x - 2, y) || !inArm(x + 2, y) || !inArm(x, y - 2) || !inArm(x, y + 2));
      if (onEdge) barrier[y * size + x] = 1;
    }
  }
  const upper: number[] = [];
  const lower: number[] = [];
  const mid = 112.5 * s;
  for (let y = Math.ceil(103 * s); y <= 122 * s; y += 1) {
    for (let x = Math.ceil(60 * s); x <= 135 * s; x += 1) {
      if (barrier[y * size + x]) continue;
      (y < mid ? upper : lower).push(y * size + x);
    }
  }
  return { image: { data, width: size, height: size }, barrier, upper, lower };
}

function meanNormalY(field: { readonly normals: Float32Array }, indices: readonly number[]): number {
  return indices.reduce((sum, index) => sum + (field.normals[index * 3 + 1] ?? 0), 0) / indices.length;
}

function fnvFloat(values: Float32Array): string {
  let hash = 0x811c9dc5;
  for (const byte of new Uint8Array(values.buffer, values.byteOffset, values.byteLength)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

describe("형태 필드 — 선 벽(REA 10회차)", () => {
  it("선 벽이 없으면 예전 형태 필드와 바이트까지 같다(회귀)", () => {
    // 기대 해시는 선 벽을 더하기 전 형태 필드(origin/main 96f5406d)로 같은 입력을 돌려 얻었다.
    const { image } = sameColorScene(96);
    const none = buildStudioShadingGeometry(image, depthMap(24, (u, v) => u + 0.3 * v), { roundness: 0.6, smoothing: 1.5 });
    const silhouette = buildStudioShadingGeometry(image, null, STUDIO_SHADING_SHAPE_DEFAULTS);
    expect([fnvFloat(none.normals), fnvFloat(none.heights), fnvFloat(silhouette.normals), fnvFloat(silhouette.heights)]).toEqual(GEOMETRY_REGRESSION_HASHES);
    // 마스크 안 선 픽셀이 없는 벽, β = 0은 벽이 없는 것과 같다.
    const empty = buildStudioShadingGeometry(image, null, STUDIO_SHADING_SHAPE_DEFAULTS, new Uint8Array(96 * 96));
    expect(fnvFloat(empty.normals)).toBe(fnvFloat(silhouette.normals));
    const zero = buildStudioShadingGeometry(image, null, { ...STUDIO_SHADING_SHAPE_DEFAULTS, partStrength: 0 }, sameColorScene(96).barrier);
    expect(fnvFloat(zero.normals)).toBe(fnvFloat(silhouette.normals));
  });

  it("같은 색으로 겹친 팔을 선으로 나누면 팔 위아래 법선 차가 1.5배 이상 커진다", () => {
    const { image, barrier, upper, lower } = sameColorScene(192);
    const plain = buildStudioShadingGeometry(image, null, STUDIO_SHADING_SHAPE_DEFAULTS);
    const parts = buildStudioShadingGeometry(image, null, STUDIO_SHADING_SHAPE_DEFAULTS, barrier);
    const plainGap = meanNormalY(plain, upper) - meanNormalY(plain, lower);
    const partGap = meanNormalY(parts, upper) - meanNormalY(parts, lower);
    expect(meanNormalY(parts, upper)).toBeGreaterThan(0);
    expect(meanNormalY(parts, lower)).toBeLessThan(0);
    expect(partGap).toBeGreaterThanOrEqual(1.5 * plainGap);
  });

  it("앞 단계는 마스크 밖 벽을 버리고 부위 팽창을 만든다", () => {
    const { image, barrier } = sameColorScene(96);
    const outside = new Uint8Array(barrier);
    outside[0] = 1;
    const base = prepareStudioShadingGeometry(image, null, outside);
    expect(base.barrier?.[0]).toBe(0);
    expect(base.partInflation).not.toBeNull();
    // 팔 가운데가 선 가까이보다 높고(부위마다 볼록), 선 위는 0이다.
    const center = base.partInflation?.[56 * 96 + 47] ?? 0;
    expect(center).toBeGreaterThan(0.5);
    expect(center).toBeGreaterThan(base.partInflation?.[53 * 96 + 47] ?? 1);
    expect(base.partInflation?.[50 * 96 + 47]).toBe(0);
    expect(prepareStudioShadingGeometry(image, null).barrier).toBeNull();
  });

  it("벽 매끄럽게는 벽 너머로 높이를 번지게 하지 않는다", () => {
    const width = 24;
    const height = 6;
    const walls = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) walls[y * width + 12] = 1;
    const flat = new Float32Array(width * height).fill(0.5);
    const stepped = new Float32Array(flat);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < 12; x += 1) stepped[y * width + x] = x % 2 ? 1 : 0;
    const a = smoothStudioShadingHeightsWithWalls(flat, walls, width, height, 4);
    const b = smoothStudioShadingHeightsWithWalls(stepped, walls, width, height, 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 13; x < width; x += 1) expect(Math.abs((a[y * width + x] ?? 0) - (b[y * width + x] ?? 0))).toBeLessThan(1e-6);
    }
    // 벽 이쪽은 실제로 매끄러워진다.
    expect(Math.abs((b[2 * width + 5] ?? 0) - (b[2 * width + 6] ?? 0))).toBeLessThan(0.5);
  });

  it("부위 나누기 세기 β가 0에서 첫 칸(0.01)으로 움직여도 높이·법선이 뛰지 않는다(β에 연속)", () => {
    const { image, barrier } = sameColorScene(96);
    const at = (beta: number) => buildStudioShadingGeometry(image, null, { ...STUDIO_SHADING_SHAPE_DEFAULTS, partStrength: beta }, barrier);
    const [zero, first, second, full] = [at(0), at(0.01), at(0.02), at(1)];
    const maxDiff = (a: Float32Array, b: Float32Array) => a.reduce((max, value, index) => Math.max(max, Math.abs(value - (b[index] ?? 0))), 0);
    // 첫 칸의 변화가 다음 칸의 변화와 같은 크기다(예전에는 가우스 → 벽 매끄럽게로 통째로 바뀌어 첫 칸만 약 18배 컸다).
    expect(maxDiff(first.heights, zero.heights)).toBeLessThan(0.02);
    expect(maxDiff(first.heights, zero.heights)).toBeLessThanOrEqual(1.5 * maxDiff(second.heights, first.heights));
    expect(maxDiff(first.normals, zero.normals)).toBeLessThanOrEqual(1.5 * maxDiff(second.normals, first.normals));
    expect(maxDiff(full.heights, zero.heights)).toBeGreaterThan(0.05);
  });
});
