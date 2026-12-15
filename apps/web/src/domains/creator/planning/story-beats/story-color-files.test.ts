import { describe, expect, it } from "vitest";
import { initializeCanvas, readPsd } from "ag-psd";
import { unzipSync } from "fflate";
import { decode } from "image-js";
import { encodeStoryColorPsd } from "./story-color-psd";
import { runStoryColorWorker } from "./story-color-worker-runtime";
import { colorStoryRgba } from "./story-color-local";
import { colorTestInput, colorTestLineart, colorTestPng } from "./story-color-test-fixtures";
import { STORY_COLOR_LIMITS, type StoryColorLayer } from "./story-color-model";

initializeCanvas(() => { throw new Error("실제 PSD 픽셀 왕복은 DOM Canvas를 쓰지 않아요."); }, (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: "srgb" }));
describe("채색 실제 PNG·PSD·ZIP 산출물", () => {
  it("실제 채색 RGBA를 8BPS로 기록하고 네 레이어 픽셀·혼합·잠금을 다시 읽는다", async () => {
    const source = colorTestLineart(), input = await colorTestInput("local", source), result = colorStoryRgba(source, input);
    const layers = result.layers.map(layer => {
      if (layer.role === "flattened") throw new Error("분리 레이어 fixture 누락");
      return { ...layer, role: layer.role, name: layer.label };
    });
    const blob = await encodeStoryColorPsd(result.composite, layers), bytes = new Uint8Array(await blob.arrayBuffer());
    expect(blob.type).toBe("image/vnd.adobe.photoshop"); expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("8BPS");
    const psd = readPsd(bytes, { useImageData: true }); expect([psd.width, psd.height]).toEqual([160, 80]); expect(psd.imageData?.data).toEqual(result.composite.data);
    expect(psd.children).toHaveLength(4);
    for (const [index, layer] of [...layers].reverse().entries()) {
      expect(psd.children?.[index]?.imageData?.data).toEqual(layer.imageData.data); expect(psd.children?.[index]?.blendMode).toBe(layer.blendMode); expect(psd.children?.[index]?.clipping).toBe(layer.clipping);
    }
    expect(psd.children?.at(-1)?.protected?.composite).toBe(true);
    expect(decode(new Uint8Array(await colorTestPng(result.composite).arrayBuffer())).width).toBe(160);
  });
  it("AI 경로의 완성 채색 한 층과 원본 선화는 실제 두 레이어이며 밑색·음영을 발명하지 않는다", async () => {
    const rgba = colorTestLineart(4, 4); const layers: (Omit<StoryColorLayer, "png"> & { imageData: typeof rgba })[] = [
      { role: "lineart", name: "원본 선화", blendMode: "multiply", opacity: 1, locked: true, clipping: false, imageData: rgba },
      { role: "ai-color", name: "AI 완성 채색 · 미분리", blendMode: "normal", opacity: 1, locked: false, clipping: false, imageData: rgba },
    ];
    const psd = readPsd(new Uint8Array(await (await encodeStoryColorPsd(rgba, layers)).arrayBuffer()), { useImageData: true });
    expect(psd.children?.map(layer => layer.name)).toEqual(["AI 완성 채색 · 미분리", "원본 선화"]);
  });
  it("ZIP은 실제 파일 바이트를 그대로 담고 signature와 CRC를 왕복한다", async () => {
    const original = colorTestPng(), originalBytes = new Uint8Array(await original.arrayBuffer());
    const reply = await runStoryColorWorker({ id: crypto.randomUUID(), task: { type: "zip", retainedBytes: 0, files: [{ name: "원본/source.png", blob: original }, { name: "manifest.json", blob: new Blob(['{"originalBytesPreserved":true}'], { type: "application/json" }) }] } });
    if (reply.type !== "file") throw new Error("ZIP 응답 누락"); const bytes = new Uint8Array(await reply.blob.arrayBuffer()); expect(Array.from(bytes.subarray(0, 4))).toEqual([80, 75, 3, 4]);
    const files = unzipSync(bytes); expect(files["원본/source.png"]).toEqual(originalBytes); expect(JSON.parse(new TextDecoder().decode(files["manifest.json"]))).toEqual({ originalBytesPreserved: true });
  });
  it.each(["../source.png", "/source.png", "a/../../source.png"])("위험한 ZIP 경로 %s를 거절한다", async name => {
    await expect(runStoryColorWorker({ id: crypto.randomUUID(), task: { type: "zip", retainedBytes: 0, files: [{ name, blob: colorTestPng() }] } })).rejects.toThrow(/안전/u);
  });
  it("중복 경로·128MiB 입력·512MiB 예상 메모리를 파일 할당 전에 거절한다", async () => {
    const blob = new Blob([new Uint8Array(1024 * 1024)], { type: "application/octet-stream" });
    await expect(runStoryColorWorker({ id: crypto.randomUUID(), task: { type: "zip", retainedBytes: 0, files: [{ name: "same", blob }, { name: "same", blob }] } })).rejects.toThrow(/중복/u);
    await expect(runStoryColorWorker({ id: crypto.randomUUID(), task: { type: "zip", retainedBytes: 0, files: Array.from({ length: 129 }, (_, index) => ({ name: String(index), blob })) } })).rejects.toThrow(/128MiB/u);
    await expect(runStoryColorWorker({ id: crypto.randomUUID(), task: { type: "zip", retainedBytes: STORY_COLOR_LIMITS.maxWorkingBytes, files: [{ name: "one", blob }] } })).rejects.toThrow(/512MiB/u);
  });
});
