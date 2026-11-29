import { describe, expect, it, vi } from "vitest";

import { planStudioSlimSamResize, type StudioSlimSamImageEmbedding, type StudioSlimSamPointSegmenter } from "./studio-onnx-slimsam";
import { createStudioSlimSamClickSession } from "./studio-onnx-slimsam-runtime";

const SOURCE = "data:image/png;base64,YQ==";
const OTHER = "data:image/png;base64,Yg==";
const plan = planStudioSlimSamResize(4, 3);
const embedding: StudioSlimSamImageEmbedding = { plan, imageEmbeddings: new Float32Array(1), positionalEmbeddings: new Float32Array(1) };
const pointMask = { width: 4, height: 3, mask: new Uint8Array(12), score: 0.9, executionProvider: "wasm" as const };

function fakeSegmenter(embed: StudioSlimSamPointSegmenter["embed"]) {
  const segmenter = {
    embed: vi.fn(embed),
    segment: vi.fn(async () => pointMask),
    dispose: vi.fn(async () => undefined),
  };
  return segmenter as StudioSlimSamPointSegmenter & typeof segmenter;
}

function session(segmenter: StudioSlimSamPointSegmenter) {
  const readPixels = vi.fn(async () => ({ plan, rgba: new Uint8ClampedArray(plan.resizedWidth * plan.resizedHeight * 4) }));
  return { readPixels, session: createStudioSlimSamClickSession({ segmenter: () => segmenter, readPixels }) };
}

describe("클릭 세션의 인코딩 공유와 취소", () => {
  it("첫 클릭을 취소해도 공유 인코딩은 끝까지 돌아, 같은 그림의 다음 클릭이 그대로 쓴다", async () => {
    const encoded = Promise.withResolvers<StudioSlimSamImageEmbedding>();
    // 실제 분리기처럼 받은 취소 신호가 있으면 따른다(공유 인코딩이 첫 호출의 신호에 묶이면 다음 클릭도 실패한다).
    const segmenter = fakeSegmenter((_rgba, _plan, options) => new Promise((resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
      encoded.promise.then(resolve, reject);
    }));
    const { session: click } = session(segmenter);
    const first = new AbortController();

    const cancelled = click.segment(SOURCE, { x: 1, y: 1 }, first.signal);
    first.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });

    const live = click.segment(SOURCE, { x: 2, y: 2 }, new AbortController().signal);
    encoded.resolve(embedding);
    await expect(live).resolves.toEqual(pointMask);
    // 인코딩은 한 번만 했고, 어느 호출의 취소 신호에도 묶이지 않았다.
    expect(segmenter.embed).toHaveBeenCalledTimes(1);
    expect(segmenter.embed.mock.calls[0]).toHaveLength(2);
    expect(segmenter.segment).toHaveBeenCalledTimes(1);
  });

  it("이미 취소된 호출은 다른 그림의 인코딩을 밀어내지 않는다", async () => {
    const segmenter = fakeSegmenter(async () => embedding);
    const { session: click, readPixels } = session(segmenter);
    await click.segment(SOURCE, { x: 1, y: 1 });
    const aborted = new AbortController();
    aborted.abort();

    await expect(click.segment(OTHER, { x: 1, y: 1 }, aborted.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(readPixels).toHaveBeenCalledTimes(1);
    expect(click.isPrepared(SOURCE)).toBe(true);
  });

  it("실패한 인코딩은 기억하지 않아 다음 클릭에서 다시 시도한다", async () => {
    const segmenter = fakeSegmenter(vi.fn()
      .mockRejectedValueOnce(new Error("encoder failed"))
      .mockResolvedValueOnce(embedding));
    const { session: click } = session(segmenter);

    await expect(click.segment(SOURCE, { x: 1, y: 1 })).rejects.toThrow("encoder failed");
    expect(click.isPrepared(SOURCE)).toBe(false);
    await expect(click.segment(SOURCE, { x: 1, y: 1 })).resolves.toEqual(pointMask);
    expect(segmenter.embed).toHaveBeenCalledTimes(2);
  });

  it("그림을 읽지 못하면 알려 주고 기억하지 않는다", async () => {
    const segmenter = fakeSegmenter(async () => embedding);
    const click = createStudioSlimSamClickSession({ segmenter: () => segmenter, readPixels: async () => null });
    await expect(click.segment(SOURCE, { x: 1, y: 1 })).rejects.toThrow("물체 선택에 쓸 그림을 읽지 못했습니다.");
    expect(click.isPrepared(SOURCE)).toBe(false);
    expect(segmenter.embed).not.toHaveBeenCalled();
  });
});
