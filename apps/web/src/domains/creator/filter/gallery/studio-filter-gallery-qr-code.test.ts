/**
 * 필터 갤러리 QR 코드 그리기(`render.qr-code`, ibisPaint 그리기 필터 QR Code) 시험.
 *
 * 모듈 행렬은 `qrcode` 패키지가 만들므로 여기서는 그리기를 본다: 칸이 픽셀에 딱 맞을 때 행렬과 같은 무늬(파인더 패턴 세 개가
 * 왼쪽 위·오른쪽 위·왼쪽 아래 — 뒤집히거나 옮겨지지 않음), 칸이 픽셀에 안 맞을 때 넓이 보존(상자 적분 안티에일리어싱), 위치·
 * 밝은 칸 칠하기·여백, 빈 글자, 글자 매개변수 정리(제어 문자 빼기·최대 글자 수).
 */
import { create } from "qrcode";
import { describe, expect, it } from "vitest";

import { findStudioFilterGalleryEffect, normalizeStudioFilterGalleryParams } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = findStudioFilterGalleryEffect("render.qr-code") as StudioFilterGalleryEffectDef;
const TEXT = "https://toonstudio.cloud";

function solid(width: number, height: number, rgba: readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) data.set(rgba, index * 4);
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: Partial<Record<string, string | number | boolean>> = {}): StudioFilterGalleryImage {
  const copy = { ...image, data: new Uint8ClampedArray(image.data) };
  effect.apply(copy, normalizeStudioFilterGalleryParams(effect, params) as StudioFilterGalleryParams, { seed: 1, scale: 1 });
  return copy;
}

const pixel = (image: StudioFilterGalleryImage, x: number, y: number) =>
  Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

describe("필터 갤러리 · QR 코드 그리기", () => {
  it("렌더 분류에 등록되고 글자 입력·오류 정정·크기·위치·여백·두 색·밝은 칸 칠하기를 받는다", () => {
    expect(effect.category).toBe("render");
    expect(effect.params.map((spec) => spec.key)).toEqual(
      ["text", "level", "size", "centerX", "centerY", "margin", "dark", "light", "fillLight"],
    );
    expect(effect.params[0]).toMatchObject({ control: "text", default: TEXT, maxLength: 300 });
  });

  it("칸이 픽셀에 딱 맞으면 모듈 행렬과 같은 무늬를 그리고, 파인더 패턴이 세 모서리에 놓인다", () => {
    const modules = create(TEXT, { errorCorrectionLevel: "M" }).modules;
    const count = modules.size, margin = 4, total = count + margin * 2, cell = 3;
    const side = total * cell;
    const result = run(solid(side, side, [200, 30, 30, 255]), { size: 100 });
    for (let row = 0; row < total; row += 1) {
      for (let column = 0; column < total; column += 1) {
        const inside = row >= margin && row < margin + count && column >= margin && column < margin + count;
        const dark = inside && Boolean(modules.get(row - margin, column - margin));
        // 칸 가운데 픽셀 하나가 칸 전체를 대표한다(칸이 3px 라 경계 섞임이 없다).
        expect(pixel(result, column * cell + 1, row * cell + 1)).toEqual(dark ? [0, 0, 0, 255] : [255, 255, 255, 255]);
      }
    }
    // 파인더 패턴: 7×7 검은 테두리 안 흰 테두리 안 3×3 검은 칸. 오른쪽 아래 모서리에는 없다.
    const finderAt = (row: number, column: number) =>
      [0, 6].every((edge) => Boolean(modules.get(row + edge, column + 3)) && Boolean(modules.get(row + 3, column + edge)))
      && !modules.get(row + 1, column + 3) && Boolean(modules.get(row + 3, column + 3));
    expect([finderAt(0, 0), finderAt(0, count - 7), finderAt(count - 7, 0), finderAt(count - 7, count - 7)])
      .toEqual([true, true, true, false]);
  });

  it("칸이 픽셀에 안 맞아도 어두운 칸 넓이를 그대로 덮는다(상자 적분)", () => {
    const modules = create(TEXT, { errorCorrectionLevel: "M" }).modules;
    let darkModules = 0;
    for (let row = 0; row < modules.size; row += 1) {
      for (let column = 0; column < modules.size; column += 1) if (modules.get(row, column)) darkModules += 1;
    }
    const width = 97, height = 83;
    const result = run(solid(width, height, [0, 0, 0, 0]), { size: 80, centerX: 47, centerY: 53, fillLight: false });
    let covered = 0, partial = 0;
    for (let index = 3; index < result.data.length; index += 4) {
      covered += result.data[index]! / 255;
      if (result.data[index]! > 0 && result.data[index]! < 255) partial += 1;
    }
    const cell = (0.8 * Math.min(width, height)) / (modules.size + 8);
    expect(cell % 1).not.toBe(0);
    expect(Math.abs(covered - darkModules * cell * cell)).toBeLessThan(width * height * 0.002);
    expect(partial).toBeGreaterThan(0);
  });

  it("위치를 옮기면 QR 이 그 자리로 가고, 그림 밖으로 나간 부분은 잘린다", () => {
    const base = solid(80, 60, [10, 120, 200, 255]);
    const left = run(base, { size: 50, centerX: 0, centerY: 50 });
    // 짧은 변 60 의 50% = 30px 정사각형이 x = −15..15 에 놓인다. 오른쪽은 그대로다.
    for (let y = 0; y < 60; y += 1) for (let x = 16; x < 80; x += 1) expect(pixel(left, x, y)).toEqual([10, 120, 200, 255]);
    expect(pixel(left, 0, 30)).not.toEqual([10, 120, 200, 255]);
    const right = run(base, { size: 50, centerX: 100, centerY: 50 });
    expect(pixel(right, 79, 30)).not.toEqual([10, 120, 200, 255]);
    expect(pixel(right, 0, 30)).toEqual([10, 120, 200, 255]);
  });

  it("밝은 칸 칠하기를 끄면 밝은 칸·여백 자리는 원래 그림이 남고, 켜면 밝은 칸 색으로 덮인다", () => {
    const base = solid(66, 66, [180, 40, 40, 255]);
    const on = run(base, { size: 100, light: "#00ff00" }), off = run(base, { size: 100, light: "#00ff00", fillLight: false });
    // 여백(왼쪽 위 2px 은 여백 4칸 × 2px 안쪽).
    expect(pixel(on, 1, 1)).toEqual([0, 255, 0, 255]);
    expect(pixel(off, 1, 1)).toEqual([180, 40, 40, 255]);
    // 파인더 패턴 바깥 테두리(어두운 칸)는 두 경우 모두 어두운 칸 색이다(66px = 33칸 × 2px, 여백 4칸 = 8px).
    expect(pixel(on, 9, 9)).toEqual([0, 0, 0, 255]);
    expect(pixel(off, 9, 9)).toEqual([0, 0, 0, 255]);
  });

  it("투명한 바탕에서도 QR 사각형 안은 불투명하게 그리고, 여백을 늘리면 기호가 작아진다", () => {
    const clear = solid(64, 64, [0, 0, 0, 0]);
    const wide = run(clear, { size: 100, margin: 8 }), none = run(clear, { size: 100, margin: 0 });
    for (let index = 3; index < wide.data.length; index += 4) expect(wide.data[index]).toBe(255);
    // 여백 0 이면 왼쪽 위 픽셀이 파인더 패턴(어두운 칸), 여백 8 이면 밝은 여백이다.
    expect(pixel(none, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(wide, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it("오류 정정 단계가 다르면 다른 기호를 그리고, 빈 글자면 그림을 바꾸지 않는다", () => {
    const base = solid(64, 64, [90, 90, 90, 255]);
    const low = run(base, { size: 100, level: "L" }), high = run(base, { size: 100, level: "H" });
    expect(Array.from(low.data)).not.toEqual(Array.from(high.data));
    expect(Array.from(run(base, { text: "" }).data)).toEqual(Array.from(base.data));
  });

  it("작업량은 기본값에서 선언 cost 이고 QR 넓이(크기의 제곱)에 비례해 커진다", () => {
    expect(effect.cost).toBe(0.2);
    expect(effect.costFor?.(normalizeStudioFilterGalleryParams(effect, {}))).toBe(effect.cost);
    expect(effect.costFor?.(normalizeStudioFilterGalleryParams(effect, { size: 100 }))).toBe(1.15);
    expect(effect.costFor?.(normalizeStudioFilterGalleryParams(effect, { size: 70 }))).toBe(0.6);
    expect(effect.costFor?.(normalizeStudioFilterGalleryParams(effect, { size: 5 }))).toBe(0.2);
  });

  it("글자 매개변수는 제어 문자를 빼고 최대 300자(코드 포인트)로 자르며, 글자가 아니면 기본값이다", () => {
    const long = `a\u0000b\nc\u007f${"가".repeat(400)}`;
    const normalized = normalizeStudioFilterGalleryParams(effect, { text: long });
    expect(normalized["text"]).toBe(`abc${"가".repeat(297)}`);
    expect(normalizeStudioFilterGalleryParams(effect, { text: 42 })["text"]).toBe(TEXT);
    // 한 글자가 서로게이트 쌍인 이모지도 반으로 자르지 않는다.
    const emoji = normalizeStudioFilterGalleryParams(effect, { text: "😀".repeat(301) })["text"] as string;
    expect(Array.from(emoji)).toHaveLength(300);
    expect(emoji.endsWith("😀")).toBe(true);
  });
});
