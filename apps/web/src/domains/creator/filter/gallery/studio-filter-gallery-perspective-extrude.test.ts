/**
 * 필터 갤러리 · 원근 돌출(stylize.perspective-extrude) 시험.
 *
 * - 명세 계약(id·분류·공개 참조 주소·매개변수 격자·작업량)과 결정성, 기존 스타일화 "돌출"과 다른 효과로 함께 등록됨.
 * - 기하: 옆면 덮임을 정의 그대로(같은 반직선 (r, r / (1 − d)] 안에 알파 ½ 이상 모양이 있는가) 촘촘히 훑은 기준 답과 비교한다.
 *   어긋나는 픽셀은 기준 답의 경계 1px 안에만 있어야 한다(극좌표 격자 쌍선형 읽기의 안티에일리어스 폭). 사각형·두께 4 고리뿐 아니라
 *   심이 1px 인 안티에일리어스 고리·원판 장면(리뷰 무작위 시험에서 반직선 띠가 비던 장면)도 본다.
 * - 가는 선: 불투명한 1px 선(가로·세로·계단 사선)의 옆면은 안쪽이 모두 불투명하다(반지름 1px 표본이 선의 심을 건너뛰어 생기던
 *   반직선 줄무늬 회귀 방지).
 * - 알파 규칙: 불투명 그림·깊이 0 은 그대로, 옆면은 원본 뒤(원본 over 옆면), 반투명 모양은 반투명 옆면, 소실점 반대쪽 테두리에는
 *   옆면 색이 번지지 않는다. 숨은 RGB 는 쓰지 않는다.
 * - 색·음영: 음영 0 이면 옆면은 측면 색 그대로, 음영이 있으면 뒤로 갈수록 어둡다. 깊이·소실점의 이웃 칸은 서로 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_PERSPECTIVE_EXTRUDE_EFFECTS } from "./studio-filter-gallery-perspective-extrude";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

function effect(): StudioFilterGalleryEffectDef {
  const found = STUDIO_FILTER_GALLERY_PERSPECTIVE_EXTRUDE_EFFECTS.find((candidate) => candidate.id === "stylize.perspective-extrude");
  if (!found) throw new Error("효과 없음: stylize.perspective-extrude");
  return found;
}

const defaults = (target: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(target.params.map((spec) => [spec.key, spec.default]));

/** 투명 바탕(숨은 RGB = hidden) 위 모양: 사각형 [x0, x1) × [y0, y1) 과, ring 을 주면 고리(중심 x·y, 반지름, 두께)를 더한다. */
function shapes(
  width: number, height: number, rect: readonly [number, number, number, number],
  options: { readonly alpha?: number; readonly hidden?: readonly number[]; readonly ring?: readonly [number, number, number, number] } = {},
): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4), alpha = options.alpha ?? 255, hidden = options.hidden ?? [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inRect = x >= rect[0] && x < rect[1] && y >= rect[2] && y < rect[3];
      const ring = options.ring;
      const inRing = ring !== undefined && Math.abs(Math.hypot(x + 0.5 - ring[0], y + 0.5 - ring[1]) - ring[2]) < ring[3] / 2;
      data.set(inRect ? [220, 60, 40, alpha] : inRing ? [40, 120, 230, alpha] : [...hidden, 0], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** 투명 바탕 위 안티에일리어스 원판·고리. 고리는 반지름에서 ½px 안이 불투명한 심이고 1.5px 에서 투명해진다(폭 3px). */
function aaBlobs(width: number, height: number, blobs: readonly (readonly [number, number, number, "disc" | "ring"])[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let alpha = 0;
      for (const [cx, cy, radius, kind] of blobs) {
        const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        alpha = Math.max(alpha, Math.min(1, Math.max(0, kind === "ring" ? 1.5 - Math.abs(distance - radius) : 0.5 - (distance - radius))));
      }
      data.set(alpha > 0 ? [200, 50, 50, Math.round(alpha * 255)] : [7, 7, 7, 0], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** 투명 바탕 위 불투명한 1px 선: 픽셀에 맞춘 가로선(y 30)·세로선(x 30)과 대각으로만 이어진 계단 사선(x − y = 10). */
function thinLine(width: number, height: number, kind: "horizontal" | "vertical" | "staircase"): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const on = kind === "horizontal" ? y === 30 && x >= 20 && x < width - 20
        : kind === "vertical" ? x === 30 && y >= 15 && y < height - 15
          : x - y === 10 && x >= 25 && x < width - 25;
      data.set(on ? [20, 20, 20, 255] : [0, 0, 0, 0], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function opaquePhoto(width: number, height: number): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set([(x * 37) & 255, (y * 23) & 255, (x * y) & 255, 255], (y * width + x) * 4);
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams = {}): Uint8ClampedArray {
  const target = effect();
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  target.apply(copy, { ...defaults(target), ...params }, { seed: 3, scale: 1 });
  return copy.data;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/** 알파(0~1)의 쌍선형 표본(픽셀 중심 = i + 0.5, 그림 밖 0). */
function alphaAt(image: StudioFilterGalleryImage, x: number, y: number): number {
  const fx = x - 0.5, fy = y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const at = (px: number, py: number): number =>
    px >= 0 && py >= 0 && px < image.width && py < image.height ? image.data[(py * image.width + px) * 4 + 3]! / 255 : 0;
  const upper = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx, lower = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
  return upper + (lower - upper) * ty;
}

/**
 * 정의 그대로의 옆면 덮임: 소실점에서 픽셀로 가는 반직선의 (r, r / (1 − d)] 를 0.05px 간격으로 훑어 알파 ½ 이상을 만나는가.
 * 그림을 사방 pad 픽셀 넓힌 범위(그림 밖 픽셀도 반직선은 그림을 지날 수 있다)를 행 우선(폭 width + 2·pad)으로 낸다.
 */
function referenceSides(image: StudioFilterGalleryImage, vanishX: number, vanishY: number, depth: number, pad = 0): Uint8Array {
  const { width, height } = image, stride = width + 2 * pad, mask = new Uint8Array(stride * (height + 2 * pad));
  const vx = (vanishX / 100) * width, vy = (vanishY / 100) * height, keep = 1 - depth / 100;
  for (let y = -pad; y < height + pad; y += 1) {
    for (let x = -pad; x < width + pad; x += 1) {
      const dx = x + 0.5 - vx, dy = y + 0.5 - vy, radius = Math.hypot(dx, dy);
      if (radius === 0) continue;
      const reach = keep > 0 ? radius / keep : radius + 4 * (width + height);
      for (let along = radius + 0.05; along <= reach; along += 0.05) {
        const scale = along / radius;
        if (alphaAt(image, vx + dx * scale, vy + dy * scale) >= 0.5) {
          mask[(y + pad) * stride + x + pad] = 1;
          break;
        }
      }
    }
  }
  return mask;
}

/**
 * 결과 옆면(알파 ½ 이상)을 기준 답과 견준다. 원본이 투명한 픽셀만 세고, 어긋난 픽셀 가운데 기준 답 경계(3×3 이웃에 다른 값) 밖에 있는
 * 수를 far 로 센다. 그림 가장자리 픽셀의 이웃은 그림 밖 1px 까지 본다(옆면 윤곽이 그림 바로 밖을 지나는 자리도 경계다).
 */
function compareWithReference(
  image: StudioFilterGalleryImage, vanishX: number, vanishY: number, depth: number,
): { readonly compared: number; readonly mismatched: number; readonly far: number } {
  const { width, height } = image, stride = width + 2;
  const out = run(image, { vanishingX: vanishX, vanishingY: vanishY, depth, shading: 0 });
  const reference = referenceSides(image, vanishX, vanishY, depth, 1);
  let compared = 0, mismatched = 0, far = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x, own = reference[(y + 1) * stride + x + 1];
      if (image.data[index * 4 + 3] !== 0) continue;
      compared += 1;
      if ((out[index * 4 + 3]! >= 128 ? 1 : 0) === own) continue;
      mismatched += 1;
      let nearEdge = false;
      for (let ny = y; ny <= y + 2 && !nearEdge; ny += 1) for (let nx = x; nx <= x + 2; nx += 1) nearEdge ||= reference[ny * stride + nx] !== own;
      if (!nearEdge) far += 1;
    }
  }
  return { compared, mismatched, far };
}

describe("원근 돌출 · 명세 계약", () => {
  it("stylize 분류의 안정 id·한글 이름·공개 참조 주소를 갖고, 기존 돌출(stylize.extrude)과 함께 등록된다", () => {
    const target = effect();
    expect(target.id).toBe("stylize.perspective-extrude");
    expect(isStudioFilterGalleryEffectId(target.id)).toBe(true);
    expect(target.category).toBe("stylize");
    expect(target.label).toMatch(/[가-힣]/u);
    expect(target.description).toMatch(/[가-힣]/u);
    expect(target.references).toContain("https://ibispaint.com/lecture/index.jsp?no=136");
    expect(findStudioFilterGalleryEffect(target.id)).toBe(target);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((candidate) => candidate.id);
    expect(ids).toContain("stylize.extrude");
    expect(ids.indexOf("stylize.perspective-extrude")).toBeGreaterThan(ids.indexOf("stylize.extrude"));
    expect(target.params.map((spec) => spec.key)).toEqual(["vanishingX", "vanishingY", "depth", "color", "shading"]);
    for (const spec of target.params) {
      expect(spec.label).toMatch(/[가-힣]/u);
      if (spec.control === "slider") expect(Number.isInteger((spec.default - spec.min) / spec.step)).toBe(true);
    }
    expect(target.cost).toBeGreaterThan(0);
  });

  it("같은 입력·매개변수면 같은 바이트를 내고, 기본값으로 투명 바탕 모양에 옆면을 그린다", () => {
    const image = shapes(64, 48, [20, 36, 10, 22], { ring: [46, 30, 10, 4] });
    expect(sameBytes(run(image), run(image))).toBe(true);
    const out = run(image);
    let added = 0;
    for (let offset = 3; offset < out.length; offset += 4) if (image.data[offset] === 0 && out[offset]! > 0) added += 1;
    expect(added).toBeGreaterThan(40);
  });
});

describe("원근 돌출 · 기하", () => {
  it("옆면 덮임이 정의 그대로 훑은 기준 답과 맞고, 어긋남은 기준 답 경계 1px 안에만 있다", () => {
    const image = shapes(64, 48, [18, 34, 12, 24], { ring: [46, 30, 9, 4] });
    const failures: string[] = [];
    for (const [vanishX, vanishY, depth] of [
      [50, 80, 30], [50, 50, 60], [-60, 120, 45], [180, 20, 70], [30, -80, 100], [0, 0, 50], [100, 100, 85],
    ] as const) {
      const { compared, mismatched, far } = compareWithReference(image, vanishX, vanishY, depth);
      if (far > 0 || mismatched > compared * 0.03) failures.push(`${vanishX},${vanishY},${depth}: 어긋남 ${mismatched}/${compared}, 경계 밖 ${far}`);
    }
    expect(failures).toEqual([]);
  });

  it("심이 1px 인 안티에일리어스 고리·원판도 기준 답과 맞는다(고리 안쪽에 반직선 띠가 비지 않는다)", () => {
    // 리뷰 무작위 시험(150장면)에서 경계 밖 어긋남이 나온 다섯 장면. 43번은 고리 안쪽 반직선 띠 44픽셀이 비었다.
    const scenes = [
      [43, 69, 101, -24, 84, [[40.456, 3.006, 7.078, "disc"], [2.199, 3.47, 2.626, "ring"], [17.176, 18.297, 8.292, "ring"], [34.717, 15.764, 6.321, "disc"]]],
      [45, 34, 36, 27, 51, [[32.435, 10.283, 3.29, "disc"], [20.602, 9.192, 6.303, "ring"], [16.47, 29.188, 5.039, "ring"], [1.234, 6.631, 4.56, "disc"]]],
      [51, 68, 179, -83, 82, [[40.172, 58.636, 9.797, "ring"], [19.222, 48.313, 7.796, "ring"], [22.077, 28.448, 9.518, "disc"], [23.846, 43.191, 5.095, "ring"]]],
      [77, 42, 176, 129, 43, [[8.577, 4.864, 7.769, "disc"], [9.501, 40.488, 9.824, "ring"], [52.854, 6.923, 7.377, "disc"], [55.523, 36.734, 7.123, "disc"]]],
      [76, 40, 3, -46, 56, [[71.349, 13.486, 4.135, "ring"], [27.83, 16.727, 6.019, "disc"], [58.317, 18.286, 4.193, "ring"], [0.514, 19.922, 7.771, "ring"]]],
    ] as const;
    const failures: string[] = [];
    for (const [width, height, vanishX, vanishY, depth, blobs] of scenes) {
      const { compared, mismatched, far } = compareWithReference(aaBlobs(width, height, blobs), vanishX, vanishY, depth);
      if (far > 0 || mismatched > compared * 0.03) failures.push(`${width}×${height} ${vanishX},${vanishY},${depth}: 어긋남 ${mismatched}/${compared}, 경계 밖 ${far}`);
    }
    expect(failures).toEqual([]);
  });

  it("불투명한 1px 선(가로·세로·계단 사선)을 밀어 낸 옆면은 안쪽이 모두 불투명(알파 255)하다", () => {
    const width = 120, height = 90, failures: string[] = [];
    for (const [kind, vanishX, vanishY] of [["horizontal", 50, 200], ["vertical", 200, 50], ["staircase", 129, -61]] as const) {
      const image = thinLine(width, height, kind);
      const out = run(image, { vanishingX: vanishX, vanishingY: vanishY, depth: 60, shading: 0 });
      const reference = referenceSides(image, vanishX, vanishY, 60);
      let inside = 0, translucent = 0, lowest = 255;
      for (let y = 2; y < height - 2; y += 1) {
        for (let x = 2; x < width - 2; x += 1) {
          if (image.data[(y * width + x) * 4 + 3] !== 0) continue;
          // 기준 답 경계에서 2px 넘게 떨어진(5×5 이웃이 모두 덮인) 옆면 안쪽만 본다.
          let interior = true;
          for (let ny = y - 2; ny <= y + 2 && interior; ny += 1) for (let nx = x - 2; nx <= x + 2; nx += 1) interior &&= reference[ny * width + nx] === 1;
          if (!interior) continue;
          inside += 1;
          const alpha = out[(y * width + x) * 4 + 3]!;
          if (alpha < 255) translucent += 1;
          lowest = Math.min(lowest, alpha);
        }
      }
      if (inside < 400 || translucent > 0) failures.push(`${kind}: 옆면 안쪽 ${inside}픽셀 중 반투명 ${translucent}, 최소 알파 ${lowest}`);
    }
    expect(failures).toEqual([]);
  });

  it("옆면은 모양과 소실점 사이에만 생기고 소실점 반대쪽 테두리에는 번지지 않으며, 깊이가 클수록 길어진다", () => {
    const image = shapes(80, 40, [20, 30, 15, 25]);
    // 소실점이 오른쪽(가로 200% = x 160)이라 옆면은 사각형 오른쪽으로만 뻗고, 끝은 x = 160 − 130 × (1 − 깊이)다(깊이 30% 에서 69).
    let previous = 0;
    for (const depth of [5, 10, 20, 30]) {
      const out = run(image, { vanishingX: 200, vanishingY: 50, depth });
      let rightCount = 0;
      for (let y = 0; y < 40; y += 1) {
        for (let x = 0; x < 80; x += 1) {
          const at = (y * 80 + x) * 4;
          if (image.data[at + 3] !== 0) continue;
          if (x < 20) expect(out[at + 3], `깊이 ${depth} 왼쪽 ${x},${y}`).toBe(0);
          else if (out[at + 3]! >= 128) rightCount += 1;
        }
      }
      expect(rightCount, `깊이 ${depth}`).toBeGreaterThan(previous);
      previous = rightCount;
    }
  });
});

describe("원근 돌출 · 알파와 색", () => {
  it("완전히 불투명한 그림과 깊이 0 은 바이트까지 그대로다", () => {
    const photo = opaquePhoto(48, 36);
    expect(sameBytes(run(photo, { depth: 100, vanishingX: 10, vanishingY: 90 }), photo.data)).toBe(true);
    const image = shapes(48, 36, [10, 30, 10, 20], { hidden: [9, 99, 199] });
    expect(sameBytes(run(image, { depth: 0 }), image.data)).toBe(true);
  });

  it("원본 픽셀은 앞면이라 그대로이고, 음영 0 의 옆면은 측면 색 그대로(알파 255)다", () => {
    const image = shapes(80, 40, [20, 30, 15, 25]);
    const out = run(image, { vanishingX: 200, vanishingY: 50, depth: 60, color: "#3366cc", shading: 0 });
    for (let offset = 0; offset < out.length; offset += 4) {
      if (image.data[offset + 3] === 255) expect(Array.from(out.subarray(offset, offset + 4))).toEqual(Array.from(image.data.subarray(offset, offset + 4)));
    }
    // 사각형 바로 오른쪽 가운데 줄은 옆면 한가운데다.
    for (const x of [31, 36, 42]) expect(Array.from(out.subarray((20 * 80 + x) * 4, (20 * 80 + x) * 4 + 4)), `x ${x}`).toEqual([0x33, 0x66, 0xcc, 255]);
  });

  it("음영이 있으면 옆면이 앞에서 뒤로 갈수록 어두워진다", () => {
    const image = shapes(80, 40, [20, 30, 15, 25]);
    const out = run(image, { vanishingX: 200, vanishingY: 50, depth: 60, color: "#f0f0f0", shading: 100 });
    const row = [31, 34, 38, 42, 46].map((x) => out[(20 * 80 + x) * 4]!);
    for (let index = 1; index < row.length; index += 1) expect(row[index]!).toBeLessThan(row[index - 1]!);
    expect(row[0]!).toBeGreaterThan(200);
  });

  it("반투명 모양의 옆면은 같은 정도로 반투명하다(옆면 알파 = 모양 알파)", () => {
    const image = shapes(80, 40, [20, 30, 15, 25], { alpha: 128 });
    const out = run(image, { vanishingX: 200, vanishingY: 50, depth: 60 });
    for (const x of [33, 38]) expect(Math.abs(out[(20 * 80 + x) * 4 + 3]! - 128), `x ${x}`).toBeLessThanOrEqual(2);
    // 앞면(반투명 원본) 뒤에도 옆면이 비쳐 알파가 원본보다 커진다.
    expect(out[(20 * 80 + 25) * 4 + 3]!).toBeGreaterThan(128);
  });

  it("투명 픽셀의 숨은 RGB 만 다른 두 그림은 보이는 결과가 같다", () => {
    const first = shapes(64, 48, [18, 34, 12, 24], { hidden: [0, 255, 0], ring: [46, 30, 9, 4] });
    const second = shapes(64, 48, [18, 34, 12, 24], { hidden: [255, 0, 255], ring: [46, 30, 9, 4] });
    const cases: readonly StudioFilterGalleryParams[] = [{}, { vanishingX: -100, vanishingY: 200, depth: 100 }, { vanishingX: 40, vanishingY: 40, depth: 70 }];
    for (const params of cases) {
      const left = run(first, params), right = run(second, params);
      for (let offset = 0; offset < left.length; offset += 4) {
        expect(left[offset + 3]).toBe(right[offset + 3]);
        if (left[offset + 3] === 0) continue;
        expect(Array.from(left.subarray(offset, offset + 3))).toEqual(Array.from(right.subarray(offset, offset + 3)));
      }
    }
  });

  it("깊이 1~100 과 소실점 X·Y 의 이웃 칸이 모두 다른 그림을 낸다", () => {
    const image = shapes(64, 48, [18, 34, 12, 24], { ring: [46, 30, 9, 4] }), same: string[] = [];
    for (const [key, low, high] of [["depth", 0, 100], ["vanishingX", -100, 200], ["vanishingY", -100, 200]] as const) {
      let previous = run(image, { [key]: low, ...(key === "depth" ? {} : { depth: 60 }) });
      for (let value = low + 1; value <= high; value += 1) {
        const out = run(image, { [key]: value, ...(key === "depth" ? {} : { depth: 60 }) });
        if (sameBytes(previous, out)) same.push(`${key} ${value - 1}=${value}`);
        previous = out;
      }
    }
    expect(same).toEqual([]);
  });

  it("1×1·3×2 그림과 소실점이 그림 안팎·모서리 위에 있어도 던지지 않는다", () => {
    const target = effect();
    for (const [width, height] of [[1, 1], [3, 2], [2, 3]] as const) {
      for (const [vanishingX, vanishingY] of [[50, 50], [0, 0], [100, 100], [-100, -100], [200, 50], [50, 200]] as const) {
        for (const depth of [1, 100]) {
          const image = shapes(width, height, [0, 1, 0, 1], { alpha: 200 });
          expect(() => target.apply(image, { vanishingX, vanishingY, depth }, { seed: 1, scale: 1 })).not.toThrow();
          expect(image.data.every((value) => Number.isFinite(value))).toBe(true);
        }
      }
    }
  });
});
