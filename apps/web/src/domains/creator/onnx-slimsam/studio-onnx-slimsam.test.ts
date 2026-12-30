import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import type { StudioOnnxInferenceProvider, StudioOnnxInferenceResult, StudioOnnxTensorValue } from "../studio-onnx-inference-provider";
import { findStudioOnnxModelDescriptor } from "../wasm64/onnx-model-registry";
import {
  applyStudioSlimSamMaskToPixels,
  createStudioSlimSamModelRegistry,
  createStudioSlimSamPointSegmenter,
  pickStudioSlimSamMask,
  planStudioSlimSamResize,
  preprocessStudioSlimSamPixels,
  STUDIO_SLIMSAM_DECODER_BYTE_LENGTH,
  STUDIO_SLIMSAM_DECODER_DESCRIPTOR,
  STUDIO_SLIMSAM_DECODER_MODEL_ID,
  STUDIO_SLIMSAM_DECODER_SHA256,
  STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH,
  STUDIO_SLIMSAM_ENCODER_DESCRIPTOR,
  STUDIO_SLIMSAM_ENCODER_MODEL_ID,
  STUDIO_SLIMSAM_ENCODER_SHA256,
  STUDIO_SLIMSAM_MODEL_VERSION,
  studioSlimSamInputPoint,
  upsampleStudioSlimSamMask,
} from "./studio-onnx-slimsam";
import { sha256HexPortable } from "../studio-sha256";

const ENCODER_PATH = new URL("../assets/slimsam-77-vision-encoder-q8.onnx", import.meta.url);
const DECODER_PATH = new URL("../assets/slimsam-77-mask-decoder-q8.onnx", import.meta.url);
const MASK = 256;

/** 후보 3장 × 256² 로짓. fill(candidate, x, y)가 값을 정한다. */
function logits(fill: (candidate: number, x: number, y: number) => number): Float32Array {
  const data = new Float32Array(3 * MASK * MASK);
  for (let candidate = 0; candidate < 3; candidate += 1) {
    for (let y = 0; y < MASK; y += 1) {
      for (let x = 0; x < MASK; x += 1) data[candidate * MASK * MASK + y * MASK + x] = fill(candidate, x, y);
    }
  }
  return data;
}

function tensor(name: string, dims: number[], data: Float32Array): StudioOnnxTensorValue {
  return { name, elementType: "float32", dims, data };
}

function fakeProvider(options: { failure?: Error; scores?: number[]; masks?: Float32Array } = {}) {
  const requests: Array<{ modelId: string; inputs: readonly StudioOnnxTensorValue[]; epoch: StudioOnnxInferenceResult["epoch"] }> = [];
  const provider = {
    destroyed: false,
    epoch: Object.freeze({ request: 0, stroke: 0, document: 0 }),
    requests,
    setEpoch: vi.fn(),
    loadModel: vi.fn(),
    infer: vi.fn(async (request: { modelId: string; inputs: readonly StudioOnnxTensorValue[]; epoch: StudioOnnxInferenceResult["epoch"] }) => {
      requests.push(request);
      if (options.failure) throw options.failure;
      const outputs: Record<string, StudioOnnxTensorValue> = request.modelId === STUDIO_SLIMSAM_ENCODER_MODEL_ID
        ? {
          image_embeddings: tensor("image_embeddings", [1, 256, 64, 64], new Float32Array(256 * 64 * 64).fill(0.25)),
          image_positional_embeddings: tensor("image_positional_embeddings", [1, 256, 64, 64], new Float32Array(256 * 64 * 64).fill(-0.5)),
        }
        : {
          iou_scores: tensor("iou_scores", [1, 1, 3], Float32Array.from(options.scores ?? [0.2, 0.9, 0.4])),
          pred_masks: tensor("pred_masks", [1, 1, 3, MASK, MASK], options.masks ?? logits((candidate, x) => (candidate === 1 && x < 128 ? 4 : -4))),
        };
      const descriptor = request.modelId === STUDIO_SLIMSAM_ENCODER_MODEL_ID
        ? STUDIO_SLIMSAM_ENCODER_DESCRIPTOR
        : STUDIO_SLIMSAM_DECODER_DESCRIPTOR;
      return {
        epoch: request.epoch,
        outputs,
        receipt: {
          providerId: "onnxruntime-web",
          runtimeVersion: "1.27.0",
          model: {
            id: descriptor.id,
            version: descriptor.version,
            sha256: descriptor.sha256,
            byteLength: descriptor.byteBudget,
          },
          selectedExecutionProvider: "wasm",
          attemptedExecutionProviders: ["wasm"],
          activeExecutionProvider: "wasm",
          attemptCount: 1,
          failureIsolation: "fail-closed",
        },
      } satisfies StudioOnnxInferenceResult;
    }),
    disposeModel: vi.fn(async () => false),
    dispose: vi.fn(async () => undefined),
  };
  return provider as unknown as StudioOnnxInferenceProvider & typeof provider;
}

describe("SlimSAM 모델 등록", () => {
  it("인코더·디코더를 함께 등록하고 번들한 자산의 크기와 SHA-256을 고정한다", () => {
    const registry = createStudioSlimSamModelRegistry();
    expect(findStudioOnnxModelDescriptor(registry, STUDIO_SLIMSAM_ENCODER_MODEL_ID, STUDIO_SLIMSAM_MODEL_VERSION)).toEqual(STUDIO_SLIMSAM_ENCODER_DESCRIPTOR);
    expect(findStudioOnnxModelDescriptor(registry, STUDIO_SLIMSAM_DECODER_MODEL_ID, STUDIO_SLIMSAM_MODEL_VERSION)).toEqual(STUDIO_SLIMSAM_DECODER_DESCRIPTOR);
    const encoder = readFileSync(ENCODER_PATH);
    const decoder = readFileSync(DECODER_PATH);
    expect(encoder.byteLength).toBe(STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH);
    expect(decoder.byteLength).toBe(STUDIO_SLIMSAM_DECODER_BYTE_LENGTH);
    expect(`sha256:${sha256HexPortable(encoder)}`).toBe(STUDIO_SLIMSAM_ENCODER_SHA256);
    expect(`sha256:${sha256HexPortable(decoder)}`).toBe(STUDIO_SLIMSAM_DECODER_SHA256);
    // 디코더는 int64를 받지 않는 실행 틀에 맞춰 점 라벨을 int32로 받는다.
    expect(STUDIO_SLIMSAM_DECODER_DESCRIPTOR.inputs.find((input) => input.name === "input_labels")?.elementType).toBe("int32");
  });
});

describe("SlimSAM 전처리·후처리", () => {
  it("긴 변을 1024로 맞추고(반올림) 잘못된 크기는 거절한다", () => {
    expect(planStudioSlimSamResize(1024, 1024)).toMatchObject({ resizedWidth: 1024, resizedHeight: 1024 });
    expect(planStudioSlimSamResize(900, 600)).toMatchObject({ resizedWidth: 1024, resizedHeight: 683 });
    expect(planStudioSlimSamResize(480, 840)).toMatchObject({ resizedWidth: 585, resizedHeight: 1024 });
    expect(planStudioSlimSamResize(4096, 1)).toMatchObject({ resizedWidth: 1024, resizedHeight: 1 });
    expect(() => planStudioSlimSamResize(0, 10)).toThrow(RangeError);
    expect(() => planStudioSlimSamResize(10.5, 10)).toThrow(RangeError);
  });

  it("RGBA를 ImageNet 정규화 NCHW로 바꾸고 그림 밖은 0으로 둔다", () => {
    const plan = { width: 2, height: 1, resizedWidth: 2, resizedHeight: 1 };
    const data = preprocessStudioSlimSamPixels(Uint8ClampedArray.from([255, 0, 128, 255, 0, 255, 0, 255]), plan);
    expect(data).toHaveLength(3 * 1024 * 1024);
    const plane = 1024 * 1024;
    expect(data[0]).toBeCloseTo((1 - 0.485) / 0.229, 5);
    expect(data[plane]).toBeCloseTo((0 - 0.456) / 0.224, 5);
    expect(data[2 * plane]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 5);
    expect(data[1 + plane]).toBeCloseTo((1 - 0.456) / 0.224, 5);
    expect(data[2]).toBe(0);
    expect(data[1024]).toBe(0);
    expect(() => preprocessStudioSlimSamPixels(new Uint8ClampedArray(4), plan)).toThrow(RangeError);
  });

  it("점은 크기 조정한 그림 좌표로 옮기고 그림 밖은 안으로 가둔다", () => {
    const plan = planStudioSlimSamResize(900, 600);
    const [x, y] = studioSlimSamInputPoint(plan, 450, 300);
    expect(x).toBeCloseTo(512, 5);
    expect(y).toBeCloseTo(341.5, 5);
    expect(studioSlimSamInputPoint(plan, -10, 9999)).toEqual([0, 683]);
  });

  it("예측 IoU가 가장 높은 유한한 후보를 고른다", () => {
    expect(pickStudioSlimSamMask([0.1, 0.9, 0.5])).toBe(1);
    expect(pickStudioSlimSamMask([Number.NaN, 0.2, 0.3])).toBe(2);
    expect(pickStudioSlimSamMask([Number.NaN, Number.NaN, Number.NaN])).toBe(-1);
  });

  it("256² 로짓을 원본 크기로 표본하고, 패딩을 뺀 그림 영역만 원본에 펼친다", () => {
    // 후보 1: 왼쪽 128열(= 1024 입력의 왼쪽 512px)만 양수.
    const data = logits((candidate, x) => (candidate === 1 && x < 128 ? 4 : -4));
    const square = upsampleStudioSlimSamMask(data, 1, planStudioSlimSamResize(1024, 1024));
    expect(square).toHaveLength(1024 * 1024);
    expect(square[100 * 1024 + 100]).toBe(255);
    expect(square[100 * 1024 + 700]).toBe(0);
    // 900×600은 1024×683으로 들어가므로 왼쪽 512px 입력 = 원본 450px.
    const wide = upsampleStudioSlimSamMask(data, 1, planStudioSlimSamResize(900, 600));
    expect(wide).toHaveLength(900 * 600);
    expect(wide[300 * 900 + 440]).toBe(255);
    expect(wide[300 * 900 + 460]).toBe(0);
    expect(upsampleStudioSlimSamMask(data, 0, planStudioSlimSamResize(900, 600)).some((value) => value !== 0)).toBe(false);
    expect(() => upsampleStudioSlimSamMask(data, 3, planStudioSlimSamResize(900, 600))).toThrow(RangeError);
    expect(() => upsampleStudioSlimSamMask(new Float32Array(10), 0, planStudioSlimSamResize(900, 600))).toThrow(RangeError);
  });

  it("마스크 캔버스에 물체를 더하거나 빼고 바뀐 픽셀 수를 돌려준다", () => {
    const pixels = new Uint8ClampedArray(3 * 4);
    pixels.set([255, 255, 255, 255], 8);
    const mask = Uint8Array.from([255, 0, 255]);
    expect(applyStudioSlimSamMaskToPixels(pixels, mask, "add")).toBe(1);
    expect([...pixels]).toEqual([255, 255, 255, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
    expect(applyStudioSlimSamMaskToPixels(pixels, mask, "erase")).toBe(2);
    expect([...pixels]).toEqual(new Array(12).fill(0));
    expect(() => applyStudioSlimSamMaskToPixels(pixels, Uint8Array.of(255), "add")).toThrow(RangeError);
  });
});

describe("SlimSAM 클릭 분리기", () => {
  const plan = planStudioSlimSamResize(900, 600);
  const rgba = new Uint8ClampedArray(plan.resizedWidth * plan.resizedHeight * 4).fill(200);

  it("인코더 한 번 뒤 클릭마다 디코더만 부르고, 점·라벨을 int32 계약으로 보낸다", async () => {
    const provider = fakeProvider();
    const loadEncoderBytes = vi.fn(async () => Uint8Array.of(1));
    const loadDecoderBytes = vi.fn(async () => Uint8Array.of(2));
    const segmenter = createStudioSlimSamPointSegmenter({ createProvider: () => provider, loadEncoderBytes, loadDecoderBytes });

    const embedding = await segmenter.embed(rgba, plan);
    const first = await segmenter.segment(embedding, { x: 450, y: 300 });
    await segmenter.segment(embedding, { x: 100, y: 100 });

    expect(provider.requests.map((request) => request.modelId)).toEqual([
      STUDIO_SLIMSAM_ENCODER_MODEL_ID,
      STUDIO_SLIMSAM_DECODER_MODEL_ID,
      STUDIO_SLIMSAM_DECODER_MODEL_ID,
    ]);
    expect(loadEncoderBytes).toHaveBeenCalledTimes(1);
    expect(loadDecoderBytes).toHaveBeenCalledTimes(1);
    expect(provider.requests.map((request) => request.epoch.request)).toEqual([1, 2, 3]);
    const decoderInputs = provider.requests[1]!.inputs;
    const points = decoderInputs.find((input) => input.name === "input_points")!;
    expect(points.data[0]).toBeCloseTo(512, 4);
    expect(points.data[1]).toBeCloseTo(341.5, 4);
    const labels = decoderInputs.find((input) => input.name === "input_labels")!;
    expect(labels.elementType).toBe("int32");
    expect(labels.data).toBeInstanceOf(Int32Array);
    expect([...labels.data]).toEqual([1]);
    expect(decoderInputs.find((input) => input.name === "image_embeddings")!.data).toBe(embedding.imageEmbeddings);
    // 가장 높은 IoU(후보 1)의 왼쪽 450px이 물체다.
    expect([first.width, first.height, first.score, first.executionProvider]).toEqual([900, 600, expect.closeTo(0.9, 5), "wasm"]);
    expect(first.mask[300 * 900 + 440]).toBe(255);
    expect(first.mask[300 * 900 + 460]).toBe(0);
  });

  it("실행 경로가 실패하면 공급자를 놓고 오류를 그대로 알린다", async () => {
    const provider = fakeProvider({ failure: new Error("session failed") });
    const segmenter = createStudioSlimSamPointSegmenter({
      createProvider: () => provider,
      loadEncoderBytes: async () => Uint8Array.of(1),
      loadDecoderBytes: async () => Uint8Array.of(2),
    });
    await expect(segmenter.embed(rgba, plan)).rejects.toThrow("session failed");
    expect(provider.dispose).toHaveBeenCalledTimes(1);
    // 같은 분리기는 실패한 경로를 다시 쓰지 않는다.
    await expect(segmenter.embed(rgba, plan)).rejects.toThrow("물체 선택 모델을 실행하지 못했어요.");
  });

  it("취소하면 경로를 버리지 않고 AbortError로 끝낸다", async () => {
    const provider = fakeProvider();
    const segmenter = createStudioSlimSamPointSegmenter({
      createProvider: () => provider,
      loadEncoderBytes: async () => Uint8Array.of(1),
      loadDecoderBytes: async () => Uint8Array.of(2),
    });
    const controller = new AbortController();
    controller.abort();
    await expect(segmenter.embed(rgba, plan, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(provider.infer).not.toHaveBeenCalled();
    await expect(segmenter.embed(rgba, plan)).resolves.toMatchObject({ plan });
  });

  it("한 번의 추론으로 겹치지 않는 범위를 비교하고 선택한 것만 원본 크기로 복원한다", async () => {
    const masks = logits((i, x) => (i === 0 ? x < 64 : x < 128) ? 4 : -4);
    const provider = fakeProvider({ masks });
    const segmenter = createStudioSlimSamPointSegmenter({
      createProvider: () => provider,
      loadEncoderBytes: async () => Uint8Array.of(1),
      loadDecoderBytes: async () => Uint8Array.of(2),
    });
    const embedding = await segmenter.embed(rgba, plan);
    const output = await segmenter.segment(embedding, { x: 100, y: 95 }, { compareContours: true });
    const choices = output.contours;
    if (!choices) throw new Error("윤곽 선택지가 필요합니다.");
    expect(choices.options.map(choice => choice.index)).toEqual([1, 0]);
    expect(choices.width).toBe(96);
    expect(choices.height).toBe(64);
    expect(choices.options[1]?.preview).toHaveLength(96 * 64);
    expect(choices.readMask(1).every((v, i) => output.mask[i] === v)).toBe(true);
    expect(output.mask[300 * 900 + 330]).toBe(255);
    expect(choices.readMask(0)[300 * 900 + 330]).toBe(0);
    expect(choices.readMask(0)[300 * 900 + 70]).toBe(255);
    expect(() => choices.readMask(2)).toThrow("선택할 수 없는");
    expect(provider.requests).toHaveLength(2);
    const compact = await segmenter.segment(embedding, { x: 100, y: 95 });
    expect(compact.contours).toBeUndefined();
  });

  it("점수가 높아도 비어 있는 후보는 건너뛰고 남은 윤곽이 하나면 선택기를 생략한다", async () => {
    const provider = fakeProvider({ scores: [Number.NaN, 0.5, 0.9] });
    const segmenter = createStudioSlimSamPointSegmenter({
      createProvider: () => provider,
      loadEncoderBytes: async () => Uint8Array.of(1),
      loadDecoderBytes: async () => Uint8Array.of(2),
    });
    const embedding = await segmenter.embed(rgba, plan);
    const output = await segmenter.segment(embedding, { x: 10, y: 56 }, { compareContours: true });
    expect(output.score).toBeCloseTo(0.5);
    expect(output.contours).toBeUndefined();
    expect(output.mask[50 * 900 + 70]).toBe(255);
    expect(provider.requests).toHaveLength(2);
  });

  it("쓸 수 있는 마스크 점수가 없으면 마스크를 만들지 않는다", async () => {
    const provider = fakeProvider({ scores: [Number.NaN, Number.NaN, Number.NaN] });
    const segmenter = createStudioSlimSamPointSegmenter({
      createProvider: () => provider,
      loadEncoderBytes: async () => Uint8Array.of(1),
      loadDecoderBytes: async () => Uint8Array.of(2),
    });
    const embedding = await segmenter.embed(rgba, plan);
    await expect(segmenter.segment(embedding, { x: 1, y: 1 })).rejects.toThrow("쓸 수 있는 마스크");
  });
});
