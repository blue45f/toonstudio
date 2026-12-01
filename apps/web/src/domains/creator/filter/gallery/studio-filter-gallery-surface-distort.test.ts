/**
 * 필터 갤러리 · CSP 왜곡 세 가지(곡면·파노라마 변환·기하 왜곡) 시험.
 *
 * CSP 사용 설명서 Distort 의 공개 설명을 기능으로 보고: 곡면 양수는 가운데가 볼록하게 커지고 음수는 오목하게 줄며 원통은 축에
 * 수직인 방향만 휘고 지정 범위 밖은 그대로인지, 파노라마는 중심축과 나란한 직선을 곧게 두고 가장자리에 빈틈이 생기며 확대 배율로
 * 가려지는지, 기하 왜곡은 양수(볼록)에서 모서리가 안쪽 원본을, 음수(오목)에서 빈틈을 보이는지 본다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS } from "./studio-filter-gallery-surface-distort";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const [curved, panorama, geometric] = STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS as [
  StudioFilterGalleryEffectDef, StudioFilterGalleryEffectDef, StudioFilterGalleryEffectDef,
];
const S = 96;

/** R = 가로 위치, G = 세로 위치 기울기(불투명). */
function ramp(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) data.set([(x * 255) / (S - 1), (y * 255) / (S - 1), 128, 255], (y * S + x) * 4);
  }
  return { width: S, height: S, data };
}

function run(effect: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams, source = ramp()): StudioFilterGalleryImage {
  const defaults = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...defaults, ...params }, { seed: 1, scale: 1 });
  return image;
}

const channel = (image: StudioFilterGalleryImage, x: number, y: number, c: number): number => image.data[(y * S + x) * 4 + c]!;
/** 가운데 줄에서 ±10 px 의 R 차이(원본은 약 53.7). */
const redSpan = (image: StudioFilterGalleryImage): number => channel(image, S / 2 + 10, S / 2, 0) - channel(image, S / 2 - 10, S / 2, 0);
/** 가운데 열에서 ±10 px 의 G 차이. */
const greenSpan = (image: StudioFilterGalleryImage): number => channel(image, S / 2, S / 2 + 10, 1) - channel(image, S / 2, S / 2 - 10, 1);

describe("필터 갤러리 · CSP 왜곡 계약", () => {
  it("정해진 id·분류·매개변수로 극좌표 바로 뒤에 온다", () => {
    expect(STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS.map((effect) => effect.id)).toEqual([
      "distort.curved-surface", "distort.panorama", "distort.geometric",
    ]);
    for (const effect of STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS) {
      expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
      expect(effect.category).toBe("distort");
    }
    expect(curved.params.map((spec) => spec.key)).toEqual(["strength", "method", "angle", "area", "radius", "shape", "centerX", "centerY"]);
    expect(panorama.params.map((spec) => spec.key)).toEqual(["distortion", "angle", "scale", "centerX", "centerY"]);
    expect(geometric.params.map((spec) => spec.key)).toEqual(["distortion", "scale", "centerX", "centerY"]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("distort.curved-surface")).toBe(ids.indexOf("distort.polar-coordinates") + 1);
    expect(ids.indexOf("distort.geometric")).toBe(ids.indexOf("distort.panorama") + 1);
  });
});

describe("필터 갤러리 · 곡면", () => {
  it("세기 0 은 그대로, 구면 양수는 가운데가 커지고 음수는 줄며 그림 전체 범위의 모서리는 그대로다", () => {
    const source = ramp();
    expect(Array.from(run(curved, { strength: 0 }).data)).toEqual(Array.from(source.data));
    const sourceSpan = redSpan(source);
    const convex = run(curved, { strength: 100 });
    const concave = run(curved, { strength: -100 });
    expect(redSpan(convex) / sourceSpan).toBeLessThan(0.7);
    expect(redSpan(concave) / sourceSpan).toBeGreaterThan(1.4);
    for (const image of [convex, concave]) {
      expect(channel(image, 1, 1, 0)).toBe(channel(source, 1, 1, 0));
      expect(channel(image, S - 2, S - 2, 1)).toBe(channel(source, S - 2, S - 2, 1));
    }
  });

  it("원통은 축에 수직인 방향만 휘고, 각도 90° 면 휘는 방향이 세로로 바뀐다", () => {
    const source = ramp();
    const upright = run(curved, { strength: 100, method: "cylinder", angle: 0 });
    expect(redSpan(upright) / redSpan(source)).toBeLessThan(0.7);
    expect(greenSpan(upright)).toBe(greenSpan(source));
    const turned = run(curved, { strength: 100, method: "cylinder", angle: 90 });
    expect(greenSpan(turned) / greenSpan(source)).toBeLessThan(0.7);
    expect(Math.abs(redSpan(turned) - redSpan(source))).toBeLessThanOrEqual(1);
  });

  it("반지름·모양으로 범위를 정하면 그 밖은 그대로이고, 모양 양수는 범위를 가로로 좁힌다", () => {
    const source = ramp();
    const area = { strength: 100, area: "radius", radius: 30 } as const;
    const round = run(curved, area);
    // 반지름 30% = 28.8 px. 가운데에서 가로 35 px 떨어진 곳은 범위 밖이다.
    expect(channel(round, S / 2 + 35, S / 2, 0)).toBe(channel(source, S / 2 + 35, S / 2, 0));
    expect(channel(round, S / 2 + 20, S / 2, 0)).not.toBe(channel(source, S / 2 + 20, S / 2, 0));
    // 모양 +50% 면 가로 반지름이 절반(14.4 px)이라 가로 20 px 은 범위 밖, 세로 20 px 은 안이다.
    const narrow = run(curved, { ...area, shape: 50 });
    expect(channel(narrow, S / 2 + 20, S / 2, 0)).toBe(channel(source, S / 2 + 20, S / 2, 0));
    expect(channel(narrow, S / 2, S / 2 + 20, 1)).not.toBe(channel(source, S / 2, S / 2 + 20, 1));
  });
});

describe("필터 갤러리 · 파노라마 변환", () => {
  it("왜곡 0·배율 100% 는 그대로이고, 왜곡을 주면 가운데 세로줄은 그대로·모서리는 빈틈이며 배율을 키우면 빈틈이 메워진다", () => {
    const source = ramp();
    expect(Array.from(run(panorama, { distortion: 0, scale: 100 }).data)).toEqual(Array.from(source.data));
    const bent = run(panorama, { distortion: 80 });
    for (const y of [5, 30, 60, 90]) expect(channel(bent, S / 2, y, 0)).toBe(channel(source, S / 2, y, 0));
    expect(channel(bent, 0, 0, 3)).toBe(0);
    const filled = run(panorama, { distortion: 80, scale: 250 });
    expect(channel(filled, 0, 0, 3)).toBe(255);
  });

  it("중심축과 나란한 직선(세로줄)은 휘지 않고 곧게 남는다", () => {
    const data = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y += 1) for (let x = 0; x < S; x += 1) data.set(x === 70 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * S + x) * 4);
    const bent = run(panorama, { distortion: 60 }, { width: S, height: S, data });
    const brightest = (y: number): number => {
      let best = 0, bestX = -1;
      for (let x = 0; x < S; x += 1) if (channel(bent, x, y, 3) === 255 && channel(bent, x, y, 0) > best) { best = channel(bent, x, y, 0); bestX = x; }
      return bestX;
    };
    const column = brightest(S / 2);
    expect(column).toBeGreaterThan(S / 2);
    expect(column).toBeLessThan(70);
    for (const y of [30, 40, 56, 66]) expect(brightest(y)).toBe(column);
  });
});

describe("필터 갤러리 · 기하 왜곡", () => {
  it("왜곡 0·배율 100% 는 그대로, 양수(볼록)는 모서리가 안쪽 원본을, 음수(오목)는 모서리 빈틈을 보이고 배율로 메워진다", () => {
    const source = ramp();
    expect(Array.from(run(geometric, { distortion: 0, scale: 100 }).data)).toEqual(Array.from(source.data));
    const barrel = run(geometric, { distortion: 100 });
    // 모서리(0,0)는 반대각선 거리 약 1 이라 원본 반지름이 절반인 (약 24, 24) 을 가져온다.
    expect(channel(barrel, 0, 0, 0)).toBeGreaterThan(55);
    expect(channel(barrel, 0, 0, 0)).toBeLessThan(75);
    expect(channel(barrel, 0, 0, 3)).toBe(255);
    const pincushion = run(geometric, { distortion: -100 });
    expect(channel(pincushion, 0, 0, 3)).toBe(0);
    expect(channel(run(geometric, { distortion: -100, scale: 200 }), 0, 0, 3)).toBe(255);
    // 가운데 픽셀은 어느 쪽이든 제자리다.
    for (const image of [barrel, pincushion]) expect(channel(image, S / 2, S / 2, 0)).toBe(channel(source, S / 2, S / 2, 0));
  });
});
