// @vitest-environment jsdom
/** 생성형 AI를 꺼 두면 기기 안에서 그림을 만드는 모델은 돌지 않고, 그림을 읽기만 하는 모델은 그대로 돈다. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import { createStudioOnnxAnimeStyleService } from "./onnx-anime-style";
import { createStudioOnnxColorizeService } from "./onnx-colorize";
import { createStudioOnnxForegroundService } from "./onnx-foreground";
import { createStudioOnnxLineExtractService } from "./onnx-line-extract";
import { createStudioOnnxUpscaleService } from "./onnx-upscale";

type ModelCall = (input: unknown, ...rest: unknown[]) => Promise<never>;
const loadImage = vi.fn(async () => ({ image: new Image(), width: 8, height: 8 }));
/** 모델까지 갔는지만 본다. 받은 신호는 끄는 순간 멈추는지 보는 데 쓴다. */
const model = vi.fn<ModelCall>();
const dispose = async () => undefined;
const signalOf = (call: unknown[]) => call.map((value) => (value as { signal?: AbortSignal } | undefined)?.signal).find(Boolean);

const GENERATIVE = [
  ["애니풍 변환", (signal?: AbortSignal) => createStudioOnnxAnimeStyleService({ loadImage, converter: { convert: model, dispose } }).convertToAnimeStyleOnDevice("a.png", { kind: "paprika", signal })],
  ["기기 채색", (signal?: AbortSignal) => createStudioOnnxColorizeService({ loadImage, colorizer: { colorize: model, dispose } }).colorizeLineArtOnDevice("a.png", { tags: [], signal })],
  ["채색 레이어", (signal?: AbortSignal) => createStudioOnnxColorizeService({ loadImage, colorizer: { colorize: model, dispose } }).colorizeLineArtOnDeviceWithLayers("a.png", { tags: [], signal })],
  ["4배 확대", (signal?: AbortSignal) => createStudioOnnxUpscaleService({ loadImage, upscaler: { upscaleTile: model, dispose } }).upscaleImageOnDevice("a.png", { signal })],
] as const;
const RECOGNITION = [
  ["배경 제거", () => createStudioOnnxForegroundService({ loadImage, segmenter: { segment: model, dispose } }).getGeneralForegroundConfidenceMask("a.png")],
  ["선화 추출", () => createStudioOnnxLineExtractService({ loadImage, extractor: { extract: model, dispose } }).extractLineArtOnDevice("a.png")],
] as const;

beforeEach(() => {
  loadImage.mockClear(); model.mockReset().mockRejectedValue(new Error("모델까지 갔어요"));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => undefined, putImageData: () => undefined,
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
  } as never);
});
afterEach(() => { setGenerativeAiOn(true); vi.restoreAllMocks(); });

describe("생성형 AI를 꺼 두었을 때의 기기 안 모델", () => {
  it.each(GENERATIVE)("%s: 그림도 읽지 않고 꺼 두었다고 답한다", async (_name, run) => {
    setGenerativeAiOn(false);
    const error = await run().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(GenerativeAiOffError); expect(error).toMatchObject({ message: generativeAiOffMessage() });
    expect(loadImage).not.toHaveBeenCalled(); expect(model).not.toHaveBeenCalled();
  });

  it.each(GENERATIVE)("%s: 하는 중에 끄면 돌던 모델에 멈추라고 알린다", async (_name, run) => {
    const caller = new AbortController();
    model.mockImplementation((...call) => new Promise((_resolve, reject) => {
      signalOf(call)?.addEventListener("abort", () => { reject(new DOMException("멈춤", "AbortError")); });
    }));
    const running = expect(run(caller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(model).toHaveBeenCalledOnce());
    setGenerativeAiOn(false); await running;
    expect(caller.signal.aborted).toBe(false);
  });

  it.each(RECOGNITION)("%s: 꺼도 그대로 돈다", async (_name, run) => {
    setGenerativeAiOn(false);
    await expect(run()).rejects.toThrow("모델까지 갔어요");
    expect(model).toHaveBeenCalledOnce();
  });

  it.each(GENERATIVE)("%s: 켜 두면 전처럼 모델까지 가고 작가가 취소할 수 있다", async (_name, run) => {
    await expect(run()).rejects.toThrow("모델까지 갔어요");
    const cancelled = new AbortController(); cancelled.abort(); model.mockClear();
    await expect(run(cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(model).not.toHaveBeenCalled();
  });
});
