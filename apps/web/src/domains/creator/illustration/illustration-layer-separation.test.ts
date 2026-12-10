import { describe, expect, it } from "vitest";

import { upscaleImageNanopixel } from "../export/studio-nanopixel-fractal-upscaler";
import { upscaleStudioAlphaPlane } from "../studio-onnx-realesrgan";

import {
  assertIllustrationSeparationBudget,
  compositeIllustrationPixelLayers,
  separateIllustrationLayers,
  splitIllustrationForeground,
} from "./illustration-layer-separation";
import { assertIllustrationDimensions, assertIllustrationRaster, inspectIllustrationDataUrl, type IllustrationRaster } from "./illustration-raster";
import { shadeIllustrationPixels, type IllustrationLightOptions } from "./illustration-shading";

function fixture(width = 24, height = 18, opaque = false): IllustrationRaster {
  const data = new Uint8ClampedArray(width * height * 4);
  const alphas = [0, 1, 31, 64, 128, 192, 254, 255, 255, 255];
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    data[pixel * 4] = pixel * 37 % 256;
    data[pixel * 4 + 1] = pixel * 61 % 256;
    data[pixel * 4 + 2] = pixel * 83 % 256;
    data[pixel * 4 + 3] = opaque ? 255 : alphas[pixel % alphas.length];
  }
  return { width, height, data };
}

function expectComposite(actual: IllustrationRaster, expected: IllustrationRaster): void {
  expect([actual.width, actual.height]).toEqual([expected.width, expected.height]);
  for (let offset = 0; offset < actual.data.length; offset += 4) {
    expect(Math.abs(actual.data[offset + 3] - expected.data[offset + 3])).toBeLessThanOrEqual(1);
    for (let channel = 0; channel < 3; channel += 1) {
      const actualPremultiplied = actual.data[offset + channel] * actual.data[offset + 3] / 255;
      const expectedPremultiplied = expected.data[offset + channel] * expected.data[offset + 3] / 255;
      expect(Math.abs(actualPremultiplied - expectedPremultiplied)).toBeLessThanOrEqual(1);
    }
  }
}

const light: IllustrationLightOptions = { lightAzimuth: 45, lightElevation: 45, lightStrength: 0.6, shadowStyle: "soft" };

describe("색·명도 레이어 분리", () => {
  it("네 레이어는 원본과 버퍼를 공유하지 않고 재합성 시 색·알파 오차를 1 이내로 유지한다", () => {
    const source = fixture();
    const original = source.data.slice();
    const layers = separateIllustrationLayers(source);
    expect(layers.map((layer) => layer.name)).toEqual(["선화", "하이라이트", "음영", "밑색"]);
    expect(layers.every((layer) => layer.data !== source.data)).toBe(true);
    expect(source.data).toEqual(original);
    expectComposite(compositeIllustrationPixelLayers(layers), source);
  });

  it("어두운 경계와 밝고 어두운 톤을 각각 실제 픽셀 레이어로 옮긴다", () => {
    const source = fixture(32, 12, true);
    for (let pixel = 0; pixel < source.width * source.height; pixel += 1) {
      const value = (pixel % source.width) === 15 ? 0 : 35 + (pixel * 13 % 190);
      source.data.set([value, value, value, 255], pixel * 4);
    }
    const layers = separateIllustrationLayers(source);
    for (const layer of layers) expect(layer.data.some((value, index) => index % 4 === 3 && value > 0)).toBe(true);
    expectComposite(compositeIllustrationPixelLayers(layers), source);
  });

  it("알파 0..255와 과도한 전경 마스크에서도 원래 합성 알파를 보존한다", () => {
    const source = fixture(256, 1);
    const mask = new Uint8ClampedArray(256);
    for (let pixel = 0; pixel < 256; pixel += 1) {
      source.data[pixel * 4 + 3] = pixel;
      mask[pixel] = pixel * 73 % 256;
    }
    const before = source.data.slice();
    const split = splitIllustrationForeground(source, mask);
    const composite = compositeIllustrationPixelLayers([
      { ...split.foreground, name: "전경", blendMode: "normal" },
      { ...split.background, name: "배경", blendMode: "normal" },
    ]);
    expectComposite(composite, source);
    for (let pixel = 0; pixel < 256; pixel += 1) expect(split.foreground.data[pixel * 4 + 3]).toBeLessThanOrEqual(pixel);
    expect(source.data).toEqual(before);
    const layers = separateIllustrationLayers(source, { foregroundAlpha: mask });
    expect(layers).toHaveLength(8);
    expect(layers[0].name).toBe("전경 · 선화");
    expect(layers[4].name).toBe("배경 · 선화");
    expectComposite(compositeIllustrationPixelLayers(layers), source);
  });

  it("랜덤 RGBA와 불투명한 컬러 입력 모두 전경/배경 분해를 거쳐 보존된다", () => {
    for (const opaque of [false, true]) {
      const source = fixture(96, 48, opaque);
      const mask = Uint8ClampedArray.from({ length: source.width * source.height }, (_, index) => index * 29 % 256);
      expectComposite(compositeIllustrationPixelLayers(separateIllustrationLayers(source, { foregroundAlpha: mask })), source);
    }
  });

  it("표준 source-over의 반투명 빨강/파랑 합성과 일치한다", () => {
    const result = compositeIllustrationPixelLayers([
      { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 128]), name: "빨강", blendMode: "normal" },
      { width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 255, 128]), name: "파랑", blendMode: "normal" },
    ]);
    expect([...result.data]).toEqual([170, 0, 85, 192]);
  });

  it("팔 레이어 출력 예산은 출력 할당보다 먼저 검사한다", () => {
    const source = { width: 2048, height: 1025, data: new Uint8ClampedArray(2048 * 1025 * 4) };
    expect(() => assertIllustrationSeparationBudget(source, 4)).not.toThrow();
    expect(() => assertIllustrationSeparationBudget(source, 8)).toThrow("안전 한도");
    expect(() => separateIllustrationLayers(source, { foregroundAlpha: new Uint8ClampedArray(0) })).toThrow("안전 한도");
  });

  it("잘못된 픽셀 길이·마스크·레이어 크기를 거절한다", () => {
    const source = fixture(2, 2);
    expect(() => assertIllustrationRaster({ ...source, data: new Uint8ClampedArray(15) })).toThrow("길이");
    expect(() => splitIllustrationForeground(source, new Uint8ClampedArray(3))).toThrow("마스크");
    expect(() => compositeIllustrationPixelLayers([])).toThrow("없어요");
    expect(() => compositeIllustrationPixelLayers([
      { ...source, name: "큰", blendMode: "normal" },
      { ...fixture(1, 1), name: "작은", blendMode: "normal" },
    ])).toThrow("크기");
  });

  it("취소된 분리·합성은 원본을 바꾸지 않는다", () => {
    const source = fixture();
    const before = source.data.slice();
    const controller = new AbortController(); controller.abort();
    expect(() => separateIllustrationLayers(source, { signal: controller.signal })).toThrowError(expect.objectContaining({ name: "AbortError" }));
    expect(() => compositeIllustrationPixelLayers([{ ...source, name: "원본", blendMode: "normal" }], controller.signal))
      .toThrowError(expect.objectContaining({ name: "AbortError" }));
    expect(source.data).toEqual(before);
  });
});

describe("실루엣 명암과 원본 알파", () => {
  it("방위각·높이·그림자 표현은 실제 결과 픽셀에 반영된다", () => {
    const source = fixture(32, 32, true);
    const first = shadeIllustrationPixels(source, light);
    const opposite = shadeIllustrationPixels(source, { ...light, lightAzimuth: 225 });
    const elevated = shadeIllustrationPixels(source, { ...light, lightElevation: 80 });
    const cel = shadeIllustrationPixels(source, { ...light, shadowStyle: "cel" });
    expect(first.preview.data).not.toEqual(opposite.preview.data);
    expect(first.preview.data).not.toEqual(elevated.preview.data);
    expect(first.preview.data).not.toEqual(cel.preview.data);
    expect(first.layers.map((layer) => layer.blendMode)).toEqual(["screen", "multiply", "normal"]);
    expectComposite(compositeIllustrationPixelLayers(first.layers), first.preview);
  });

  it("반투명 경계는 알파가 진해지지 않고 원본도 그대로다", () => {
    const source = fixture();
    const before = source.data.slice();
    const result = shadeIllustrationPixels(source, light);
    expect(source.data).toEqual(before);
    for (let offset = 0; offset < before.length; offset += 4) {
      expect(result.preview.data[offset + 3]).toBe(before[offset + 3]);
      if (before[offset + 3] < 255) {
        expect(result.layers[0].data[offset + 3]).toBe(0);
        expect(result.layers[1].data[offset + 3]).toBe(0);
      }
    }
    expectComposite(compositeIllustrationPixelLayers(result.layers), result.preview);
  });

  it("광원 세기 0과 완전 투명 원본은 픽셀 그대로의 미리보기를 반환한다", () => {
    const source = fixture();
    expect(shadeIllustrationPixels(source, { ...light, lightStrength: 0 }).preview.data).toEqual(source.data);
    for (let pixel = 0; pixel < source.width * source.height; pixel += 1) source.data[pixel * 4 + 3] = 0;
    expect(shadeIllustrationPixels(source, light).preview.data).toEqual(source.data);
  });

  it("작업용 형태를 줄여도 결과·레이어의 실제 해상도는 보존한다", () => {
    const source = fixture(512, 128, true);
    const result = shadeIllustrationPixels(source, light);
    expect(result.preview.width).toBe(512);
    expect(result.layers.every((layer) => layer.width === 512 && layer.height === 128 && layer.data.length === source.data.length)).toBe(true);
  });

  it("잘못된 광원 수치와 취소를 묵시적으로 고치지 않는다", () => {
    expect(() => shadeIllustrationPixels(fixture(), { ...light, lightElevation: 91 })).toThrow("허용 범위");
    expect(() => shadeIllustrationPixels(fixture(), { ...light, lightStrength: Number.NaN })).toThrow("허용 범위");
    const controller = new AbortController(); controller.abort();
    expect(() => shadeIllustrationPixels(fixture(), light, controller.signal)).toThrowError(expect.objectContaining({ name: "AbortError" }));
  });
});

describe("기존 확대 엔진의 알파 경로", () => {
  it("2배·4배 픽셀 확대가 투명·반투명·불투명 알파와 원본을 보존한다", () => {
    for (const alpha of [0, 1, 64, 128, 254, 255]) for (const scale of [2, 4] as const) {
      const source = fixture(3, 2);
      for (let pixel = 0; pixel < 6; pixel += 1) source.data[pixel * 4 + 3] = alpha;
      const before = source.data.slice();
      const result = upscaleImageNanopixel(source.data, 3, 2, {
        scale, tileSize: 256, edgeSharpenStrength: 0.25, paperReliefStrength: 0, granulationStrength: 0,
      });
      expect([result.width, result.height]).toEqual([3 * scale, 2 * scale]);
      for (let offset = 3; offset < result.rgba.length; offset += 4) expect(result.rgba[offset]).toBe(alpha);
      expect(source.data).toEqual(before);
    }
  });

  it("Real-ESRGAN 알파는 모델 입력 없이 별도 보간되며 RGB를 쓰지 않는다", () => {
    const source = new Uint8ClampedArray([200, 80, 40, 0, 20, 40, 60, 255]);
    const before = source.slice();
    const target = new Uint8ClampedArray(8 * 4 * 4).fill(99);
    upscaleStudioAlphaPlane(source, 2, 1, target, 8);
    expect(Array.from({ length: 8 }, (_, x) => target[x * 4 + 3])).toEqual([0, 0, 32, 96, 159, 223, 255, 255]);
    expect(target[0]).toBe(99);
    expect(source).toEqual(before);
  });
});

describe("보존한 원본 검사 경계", () => {
  it("외부 주소·손상 이미지·과도한 차원을 디코드 전에 거절한다", () => {
    expect(() => inspectIllustrationDataUrl("https://example.com/source.png")).toThrow();
    expect(() => inspectIllustrationDataUrl("data:image/png;base64,YWJjZA==")).toThrow();
    expect(() => assertIllustrationDimensions(2049, 2048)).toThrow("안전 한도");
    expect(() => assertIllustrationDimensions(0, 1)).toThrow("안전 한도");
  });
});
