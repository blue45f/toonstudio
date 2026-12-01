/**
 * 의상 무늬 생성기(G09) — 자체 절차 무늬를 RGBA 타일로 만든다. three · DOM 을 가져오지 않는다.
 *
 * 모든 무늬는 타일 한 장이 정확히 한 주기다(줄 · 칸 · 실 개수를 정수로 맞춘다). 그래서 타일을 반복하면 이음매가
 * 없고, 같은 입력은 언제나 같은 픽셀을 낸다(난수 없음).
 *
 *  - 줄무늬: 타일 높이를 두 띠로 나눈다(굵기 비 `density`).
 *  - 체크: 가로 · 세로 띠가 겹치는 칸은 두 무늬 색(또는 바탕과 무늬 색)을 반씩 섞는다. 2색 · 3색.
 *  - 타탄: 실 배열(sett)을 날실 · 씨실에 똑같이 쓰고 2/2 능직 규칙으로 위에 오는 실을 고른다.
 *  - 하운드투스: 4올-4올 두 색 배열의 2/2 능직이다. 타탄과 같은 직조기에 다른 배열을 넣는다.
 *  - 도트: 반 칸씩 엇갈린 원, 4×4 고정 표본으로 가장자리를 부드럽게 한다.
 *
 * 사용자 이미지는 `composeGarmentImagePattern` 이 타일(그대로 반복) 또는 데칼(바탕 위 한 번)로 합친다.
 */
import { hexToRgb } from "./studio-vrm-costume";

import type { GarmentPart } from "./studio-vrm-wardrobe";
import type { GarmentPattern, GarmentPatternProjection } from "../contracts/character-document-v3/character-garment-look";

export const GARMENT_PATTERN_TILE_SIZE = 64;
/** 배율 1 에서 타일 한 장이 덮는 실제 길이(미터). */
export const GARMENT_PATTERN_TILE_METERS = 0.12;

export interface GarmentPatternRaster {
  readonly width: number;
  readonly height: number;
  /** 직선 알파 RGBA8(sRGB), 왼쪽 위 원점. */
  readonly rgba: Uint8ClampedArray;
}

type Rgb8 = readonly [number, number, number];

function rgb8(hex: string): Rgb8 {
  const { r, g, b } = hexToRgb(hex);
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function mix(a: Rgb8, b: Rgb8, t: number): Rgb8 {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

function fill(size: number, pick: (x: number, y: number) => Rgb8): GarmentPatternRaster {
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = pick(x, y);
      const i = (y * size + x) * 4;
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }
  return { width: size, height: size, rgba };
}

/** 굵기 비를 타일 안의 정수 픽셀 수로 바꾼다(최소 1, 최대 size-1). */
function bandPixels(size: number, density: number): number {
  return Math.min(size - 1, Math.max(1, Math.round(size * density)));
}

/** 실 배열을 타일 크기에 맞춰 늘린 색 번호 띠. 타일 = 배열 한 주기라 이음매가 없다. */
function settStripe(size: number, sett: readonly (readonly [number, number])[]): Uint8Array {
  const total = sett.reduce((sum, [, count]) => sum + count, 0);
  const stripe = new Uint8Array(size);
  for (let x = 0; x < size; x += 1) {
    let thread = Math.floor((x * total) / size);
    for (const [color, count] of sett) {
      if (thread < count) { stripe[x] = color; break; }
      thread -= count;
    }
  }
  return stripe;
}

/** 2/2 능직: (x + y) mod 4 가 0·1 이면 날실, 2·3 이면 씨실이 위에 온다. 실 한 올 = `thread` 픽셀. */
function twill(size: number, palette: readonly Rgb8[], sett: readonly (readonly [number, number])[], thread: number): GarmentPatternRaster {
  const stripe = settStripe(size, sett);
  return fill(size, (x, y) => {
    const warpOnTop = (Math.floor(x / thread) + Math.floor(y / thread)) % 4 < 2;
    return palette[warpOnTop ? stripe[x]! : stripe[y]!]!;
  });
}

/**
 * 타탄 실 배열 생성기: 바탕 · 색1 · 색2 를 대칭(반사) 배열로 놓는다. 굵기 비로 바탕 띠 굵기를 정한다.
 * 실 수 합은 64 의 약수 배수가 되게 맞춘다(타일 = 한 주기).
 */
export function garmentTartanSett(colorCount: 2 | 3, density: number): readonly (readonly [number, number])[] {
  const ground = Math.max(2, Math.round(16 * (1 - density)));
  // 두 배열 모두 실 수 합이 바탕 굵기와 상관없이 일정하다(2색 28올, 3색 32올).
  if (colorCount === 2) return [[0, ground], [1, 20 - ground], [0, 4], [1, 4]];
  return [[0, ground], [1, 8], [2, 2], [1, 4], [0, 2], [2, 16 - ground]];
}

/** 무늬 한 타일(바탕 = 영역 색). 이미지 무늬는 `composeGarmentImagePattern` 을 쓴다. */
export function generateGarmentPatternTile(
  pattern: Pick<GarmentPattern, "kind" | "colors" | "density">,
  baseColor: string,
  size = GARMENT_PATTERN_TILE_SIZE,
): GarmentPatternRaster {
  const base = rgb8(baseColor);
  const first = rgb8(pattern.colors[0] ?? baseColor);
  const second = pattern.colors[1] ? rgb8(pattern.colors[1]) : null;
  switch (pattern.kind) {
    case "stripes": {
      const band = bandPixels(size, pattern.density);
      return fill(size, (_x, y) => (y < band ? first : base));
    }
    case "check": {
      const band = bandPixels(size, pattern.density);
      // 2색(깅엄): 띠 하나는 바탕과 무늬 색의 반반, 겹친 칸은 무늬 색. 3색: 띠는 첫 색, 겹친 칸은 둘째 색.
      const single = second ? first : mix(base, first, 0.5);
      const overlap = second ?? first;
      return fill(size, (x, y) => {
        const vertical = x < band;
        const horizontal = y < band;
        if (vertical && horizontal) return overlap;
        return vertical || horizontal ? single : base;
      });
    }
    case "tartan": {
      const palette = second ? [base, first, second] : [base, first];
      const sett = garmentTartanSett(second ? 3 : 2, pattern.density);
      return twill(size, palette, sett, 1);
    }
    case "houndstooth":
      // 4올-4올 배열에서 실 한 올 = 타일의 1/8. 능직 주기(4올)가 타일을 정확히 나눈다.
      return twill(size, [base, first], [[0, 4], [1, 4]], size / 8);
    case "dots": {
      const cell = size / 2;
      const radius = cell * (0.18 + 0.3 * pattern.density);
      return fill(size, (x, y) => {
        let covered = 0;
        for (let sy = 0; sy < 4; sy += 1) {
          for (let sx = 0; sx < 4; sx += 1) {
            const px = x + (sx + 0.5) / 4;
            const py = y + (sy + 0.5) / 4;
            // 반 칸 엇갈린 두 격자: 칸 중심의 원과 칸 모서리의 원.
            const cx = ((px % cell) + cell) % cell - cell / 2;
            const cy = ((py % cell) + cell) % cell - cell / 2;
            const ex = ((px + cell / 2) % cell) - cell / 2;
            const ey = ((py + cell / 2) % cell) - cell / 2;
            if (cx * cx + cy * cy <= radius * radius || ex * ex + ey * ey <= radius * radius) covered += 1;
          }
        }
        return covered === 0 ? base : covered === 16 ? first : mix(base, first, covered / 16);
      });
    }
    default:
      return fill(size, () => base);
  }
}

/**
 * 사용자 이미지 무늬를 합친다. `tile` 은 이미지를 타일 크기로 그대로 쓰고(반복), `decal` 은 바탕색 타일 가운데에
 * 이미지를 한 번 얹는다(알파 합성, 가장자리 1px 은 바탕이라 클램프 반복해도 번지지 않는다).
 */
export function composeGarmentImagePattern(
  image: GarmentPatternRaster,
  mode: "tile" | "decal",
  baseColor: string,
  size = 256,
): GarmentPatternRaster {
  const base = rgb8(baseColor);
  const sample = (u: number, v: number): readonly [number, number, number, number] => {
    const x = Math.min(image.width - 1, Math.max(0, Math.floor(u * image.width)));
    const y = Math.min(image.height - 1, Math.max(0, Math.floor(v * image.height)));
    const i = (y * image.width + x) * 4;
    return [image.rgba[i]!, image.rgba[i + 1]!, image.rgba[i + 2]!, image.rgba[i + 3]!];
  };
  const decalSpan = size * 0.6;
  const decalStart = (size - decalSpan) / 2;
  return fill(size, (x, y) => {
    let u: number;
    let v: number;
    if (mode === "tile") {
      u = (x + 0.5) / size; v = (y + 0.5) / size;
    } else {
      u = (x + 0.5 - decalStart) / decalSpan; v = (y + 0.5 - decalStart) / decalSpan;
      if (u < 0 || u >= 1 || v < 0 || v >= 1 || x === 0 || y === 0 || x === size - 1 || y === size - 1) return base;
    }
    const [r, g, b, a] = sample(u, v);
    return mix(base, [r, g, b], a / 255);
  });
}

/* ── 투영 선택 ───────────────────────────────────────────────────────── */

/** 프로파일 반경 최대/최소 비가 이보다 크면 UV 가 둘레 방향으로 크게 늘어난다고 본다. */
export const GARMENT_UV_STRETCH_LIMIT = 1.8;

/**
 * 조각마다 UV 로 입힐지, 의상 로컬 공간 삼평면(박스) 투영으로 입힐지 고른다.
 *  - 구: 극점에서 UV 가 한 점으로 모인다 → 삼평면.
 *  - 상자: 면마다 0~1 UV 라 면 크기가 다르면 무늬 크기가 달라진다 → 삼평면.
 *  - 원통 · 회전체: 둘레(u) × 높이(v) UV 가 고르다 → UV. 단, 밑단이 허리보다 1.8배 넘게 퍼지면 넓은 쪽에서
 *    무늬가 늘어나므로 삼평면.
 *  - 도넛: 큰 원 × 작은 원 UV 가 고르다 → UV.
 *  - 천 물리 치마(조각 없음): 천 격자 UV → UV.
 */
export function chooseGarmentPatternProjection(
  part: Pick<GarmentPart, "shape"> | null,
  requested: GarmentPatternProjection = "auto",
): "uv" | "triplanar" {
  if (requested !== "auto") return requested;
  if (!part) return "uv";
  const shape = part.shape;
  switch (shape.kind) {
    case "sphere":
    case "box":
      return "triplanar";
    case "cylinder": {
      const ratio = Math.max(shape.rTop, shape.rBottom) / Math.max(1e-6, Math.min(shape.rTop, shape.rBottom));
      return ratio > GARMENT_UV_STRETCH_LIMIT ? "triplanar" : "uv";
    }
    case "lathe": {
      const radii = shape.profile.map((ring) => ring.radius).filter((radius) => radius > 1e-6);
      if (radii.length === 0) return "triplanar";
      return Math.max(...radii) / Math.min(...radii) > GARMENT_UV_STRETCH_LIMIT ? "triplanar" : "uv";
    }
    default:
      return "uv";
  }
}

/**
 * UV 투영에서 타일 반복 횟수: 조각의 둘레 × 높이(미터)를 타일 길이로 나눈다. 그래서 몸판과 소매에서 같은 크기의
 * 무늬가 보인다. 삼평면 투영은 UV 가 미터 단위이므로 1/타일 길이다.
 */
export function garmentPatternRepeat(
  part: Pick<GarmentPart, "shape" | "squash"> | null,
  projection: "uv" | "triplanar",
  scale: number,
): readonly [number, number] {
  const tile = GARMENT_PATTERN_TILE_METERS * Math.max(0.05, scale);
  if (projection === "triplanar" || !part) {
    // 천 물리 치마는 UV 가 천 격자 0~1 이다. 평균 치마 둘레(약 1.6 m) × 기장(약 0.5 m)으로 근사한다.
    return part ? [1 / tile, 1 / tile] : [1.6 / tile, 0.5 / tile];
  }
  const shape = part.shape;
  const squash = part.squash ?? [1, 1, 1];
  const ellipse = (radius: number, depth = 1) => {
    // 라마누잔 근사 — 단면이 눌린 타원이어도 둘레가 크게 어긋나지 않는다.
    const a = radius * squash[0];
    const b = radius * depth * squash[2];
    return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  };
  let around = 1;
  let along = 1;
  switch (shape.kind) {
    case "cylinder":
      around = ellipse((shape.rTop + shape.rBottom) / 2); along = shape.h * squash[1]; break;
    case "lathe": {
      const rings = shape.profile;
      around = rings.reduce((sum, ring) => sum + ellipse(ring.radius, ring.depth ?? 1), 0) / Math.max(1, rings.length);
      along = Math.abs(rings[rings.length - 1]!.y - rings[0]!.y) * squash[1];
      break;
    }
    case "torus":
      around = 2 * Math.PI * shape.r * ((shape.arc ?? Math.PI * 2) / (Math.PI * 2)); along = 2 * Math.PI * shape.tube; break;
    case "sphere":
      around = 2 * Math.PI * shape.r; along = Math.PI * shape.r; break;
    case "box":
      around = Math.max(shape.w, shape.d); along = shape.h; break;
  }
  return [Math.max(0.25, around / tile), Math.max(0.25, along / tile)];
}
