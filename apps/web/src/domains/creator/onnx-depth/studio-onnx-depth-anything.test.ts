import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { findStudioOnnxModelDescriptor, validateStudioOnnxModelDescriptor } from "../studio-onnx-model-registry";
import { sha256HexPortable } from "../studio-sha256";

import {
  createStudioDepthAnythingModelRegistry,
  isStudioDepthInputSize,
  planStudioDepthInput,
  preprocessStudioDepthPixels,
  STUDIO_DEPTH_ANYTHING_BYTE_LENGTH,
  STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR,
  STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID,
  STUDIO_DEPTH_ANYTHING_DESCRIPTOR,
  STUDIO_DEPTH_ANYTHING_MODEL_ID,
  STUDIO_DEPTH_ANYTHING_MODEL_VERSION,
  STUDIO_DEPTH_ANYTHING_SHA256,
  studioDepthAnythingModelIdForSize,
} from "./studio-onnx-depth-anything";

const MODEL_PATH = new URL("../assets/depth-anything-v2-small-q4f16.onnx", import.meta.url);

function shapeOf(schemas: readonly { readonly name: string; readonly elementType: string; readonly shape: readonly number[] }[]) {
  return schemas.map((schema) => [schema.name, schema.elementType, [...schema.shape]]);
}

describe("깊이 추정 모델 등록", () => {
  it("518²·392² 서술자가 레지스트리 검증을 통과하고 텐서 계약을 고정한다", () => {
    expect(() => validateStudioOnnxModelDescriptor(STUDIO_DEPTH_ANYTHING_DESCRIPTOR)).not.toThrow();
    expect(() => validateStudioOnnxModelDescriptor(STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR)).not.toThrow();
    expect([STUDIO_DEPTH_ANYTHING_MODEL_ID, STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID, STUDIO_DEPTH_ANYTHING_MODEL_VERSION]).toEqual([
      "depth-anything-v2-small-q4f16",
      "depth-anything-v2-small-q4f16-392",
      "1",
    ]);
    expect(shapeOf(STUDIO_DEPTH_ANYTHING_DESCRIPTOR.inputs)).toEqual([["pixel_values", "float32", [1, 3, 518, 518]]]);
    expect(shapeOf(STUDIO_DEPTH_ANYTHING_DESCRIPTOR.outputs)).toEqual([["predicted_depth", "float32", [1, 518, 518]]]);
    expect(shapeOf(STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR.inputs)).toEqual([["pixel_values", "float32", [1, 3, 392, 392]]]);
    expect(shapeOf(STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR.outputs)).toEqual([["predicted_depth", "float32", [1, 392, 392]]]);
    // 두 서술자는 같은 파일이다.
    expect(STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR.sha256).toBe(STUDIO_DEPTH_ANYTHING_DESCRIPTOR.sha256);
    expect(STUDIO_DEPTH_ANYTHING_DESCRIPTOR.byteBudget).toBe(STUDIO_DEPTH_ANYTHING_BYTE_LENGTH);
  });

  it("레지스트리에 두 서술자를 올리고 입력 크기로 id를 고른다", () => {
    const registry = createStudioDepthAnythingModelRegistry();
    expect(registry.models).toHaveLength(2);
    expect(findStudioOnnxModelDescriptor(registry, studioDepthAnythingModelIdForSize(518), "1")).toEqual(STUDIO_DEPTH_ANYTHING_DESCRIPTOR);
    expect(findStudioOnnxModelDescriptor(registry, studioDepthAnythingModelIdForSize(392), "1")).toEqual(STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR);
    expect([isStudioDepthInputSize(518), isStudioDepthInputSize(392), isStudioDepthInputSize(512)]).toEqual([true, true, false]);
  });

  it("번들한 자산의 바이트 길이와 SHA-256이 등록 정보와 같다", () => {
    const bytes = readFileSync(MODEL_PATH);
    expect(bytes.byteLength).toBe(19_126_267);
    expect(bytes.byteLength).toBe(STUDIO_DEPTH_ANYTHING_BYTE_LENGTH);
    expect(`sha256:${sha256HexPortable(bytes)}`).toBe(STUDIO_DEPTH_ANYTHING_SHA256);
    expect(STUDIO_DEPTH_ANYTHING_SHA256).toBe("sha256:eca72971aea64216d767c70c534160de53b5435b588d362bac6dbd5a73f9bf1e");
  }, 60_000);
});

describe("깊이 입력 계획", () => {
  const LIMIT = 16_777_216;

  it("1:1·2:3·2:1 경계는 받고 작업 해상도는 비율을 지켜 긴 변 1024(휴대 768) 안으로 줄인다", () => {
    expect(planStudioDepthInput(1000, 1000, "standard", LIMIT)).toEqual({ ok: true, size: 518, stretch: true, workWidth: 1000, workHeight: 1000 });
    expect(planStudioDepthInput(2000, 3000, "standard", LIMIT)).toEqual({ ok: true, size: 518, stretch: true, workWidth: 683, workHeight: 1024 });
    expect(planStudioDepthInput(4000, 2000, "constrained", LIMIT)).toEqual({ ok: true, size: 392, stretch: true, workWidth: 768, workHeight: 384 });
    // 작은 그림은 키우지 않는다.
    expect(planStudioDepthInput(300, 200, "standard", LIMIT)).toMatchObject({ ok: true, workWidth: 300, workHeight: 200 });
  });

  it("2:1을 넘으면 tooElongated, 픽셀 상한을 넘으면 tooLarge, 빈 크기는 empty다", () => {
    expect(planStudioDepthInput(2010, 1000, "standard", LIMIT)).toEqual({ ok: false, reason: "tooElongated" });
    expect(planStudioDepthInput(1000, 2010, "standard", LIMIT)).toEqual({ ok: false, reason: "tooElongated" });
    expect(planStudioDepthInput(4097, 4096, "standard", LIMIT)).toEqual({ ok: false, reason: "tooLarge" });
    expect(planStudioDepthInput(3000, 3000, "constrained", 8_388_608)).toEqual({ ok: false, reason: "tooLarge" });
    expect(planStudioDepthInput(0, 100, "standard", LIMIT)).toEqual({ ok: false, reason: "empty" });
    expect(planStudioDepthInput(Number.NaN, 100, "standard", LIMIT)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("깊이 입력 전처리", () => {
  it("흰 바탕에 합성하고 ImageNet 평균·표준편차로 정규화한 NCHW를 만든다", () => {
    // 2×2: 불투명 빨강, 투명(→ 흰색), 반투명 검정(→ 회색 127.5), 불투명 파랑.
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255,
      12, 34, 56, 0,
      0, 0, 0, 128,
      0, 0, 255, 255,
    ]);
    const before = rgba.slice();
    const out = preprocessStudioDepthPixels(rgba, 2);
    expect(out).toHaveLength(12);
    expect(rgba).toEqual(before);
    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    const norm = (value: number, channel: number) => (value / 255 - mean[channel]) / std[channel];
    // 채널 평면 순서: R 평면 4개, G 평면 4개, B 평면 4개.
    expect(out[0]).toBeCloseTo(norm(255, 0), 5);
    expect(out[4]).toBeCloseTo(norm(0, 1), 5);
    expect(out[8]).toBeCloseTo(norm(0, 2), 5);
    for (let channel = 0; channel < 3; channel += 1) expect(out[channel * 4 + 1]).toBeCloseTo(norm(255, channel), 5);
    const grey = 255 * (1 - 128 / 255);
    for (let channel = 0; channel < 3; channel += 1) expect(out[channel * 4 + 2]).toBeCloseTo(norm(grey, channel), 4);
    expect(out[8 + 3]).toBeCloseTo(norm(255, 2), 5);
  });

  it("크기가 맞지 않으면 거절한다", () => {
    expect(() => preprocessStudioDepthPixels(new Uint8ClampedArray(12), 2)).toThrow(RangeError);
    expect(() => preprocessStudioDepthPixels(new Uint8ClampedArray(16), 0)).toThrow(RangeError);
  });
});
