import { describe, expect, it } from "vitest";

import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const effect = () => findStudioFilterGalleryEffect("noise.smart-smoothing")!;

/** 작은 그림을 가장 가까운 이웃으로 k 배 키운 그림(계단 칸이 생긴다). */
function enlarged(k: number, size = 8): StudioFilterGalleryImage {
  const width = size * k;
  const data = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // 대각선 아래는 검정, 위는 흰색 — 키우면 계단이 된다.
      const value = Math.floor(x / k) > Math.floor(y / k) ? 255 : 0;
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height: width };
}

/** 대각선을 가로지르는 한 줄의 단계 수(값이 바뀌는 횟수). 계단이면 칸마다 크게 뛴다. */
function largestJump(image: StudioFilterGalleryImage, row: number): number {
  let largest = 0;
  for (let x = 1; x < image.width; x += 1) {
    const a = image.data[(row * image.width + x - 1) * 4]!;
    const b = image.data[(row * image.width + x) * 4]!;
    largest = Math.max(largest, Math.abs(a - b));
  }
  return largest;
}

describe("스마트 스무딩(CSP Smart Smoothing)", () => {
  it("2배로 키운 계단 대각선을 매끄러운 경사로 펴고, 세기는 배율에 맞춘다", () => {
    const image = enlarged(2);
    const before = largestJump(image, 7);
    effect().apply(image, { intensity: "weak" }, { scale: 1, seed: 1 });
    expect(before).toBe(255);
    expect(largestJump(image, 7)).toBeLessThan(200);
    const strong = enlarged(4);
    effect().apply(strong, { intensity: "strong" }, { scale: 1, seed: 1 });
    expect(largestJump(strong, 14)).toBeLessThan(200);
  });

  it("고른 면은 그대로이고 알파를 곱해 계산해 투명 경계에 검은 테가 없다", () => {
    const width = 8;
    const data = new Uint8ClampedArray(width * width * 4);
    for (let index = 0; index < width * width; index += 1) {
      const opaque = index % width < 4;
      data.set(opaque ? [200, 40, 40, 255] : [0, 0, 0, 0], index * 4);
    }
    const image = { data, width, height: width };
    effect().apply(image, { intensity: "weak" }, { scale: 1, seed: 1 });
    for (let index = 0; index < width * width; index += 1) {
      const alpha = image.data[index * 4 + 3]!;
      if (alpha > 32) expect(image.data[index * 4]).toBeGreaterThan(150);
    }
    expect(Array.from(image.data.slice(0, 4))).toEqual([200, 40, 40, 255]);
  });

  it("노이즈 제거는 외딴 점을 걷고, 섞기 0 은 원본 그대로다", () => {
    const width = 8;
    const data = new Uint8ClampedArray(width * width * 4).fill(255);
    data.set([0, 0, 0, 255], (3 * width + 3) * 4);
    const plain = { data: data.slice(), width, height: width };
    const cleaned = { data: data.slice(), width, height: width };
    effect().apply(plain, { intensity: "weak" }, { scale: 1, seed: 1 });
    effect().apply(cleaned, { intensity: "weak", removeNoise: true }, { scale: 1, seed: 1 });
    expect(cleaned.data[(3 * width + 3) * 4]!).toBeGreaterThan(plain.data[(3 * width + 3) * 4]!);
    expect(cleaned.data[(3 * width + 3) * 4]!).toBeGreaterThan(240);
    const untouched = { data: data.slice(), width, height: width };
    effect().apply(untouched, { mix: 0 }, { scale: 1, seed: 1 });
    expect(Array.from(untouched.data)).toEqual(Array.from(data));
  });
});
