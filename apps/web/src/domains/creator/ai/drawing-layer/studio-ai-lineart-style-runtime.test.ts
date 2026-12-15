import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateStudioServerFreeImage } from "../../workspace/server-ai-client";
import type { StudioFreeRepairImageIo, StudioFreeRepairRaster } from "../studio-ai-free-image-repair";
import { generateStudioAiDrawingLayer, studioAiDrawingLayerPrompt } from "./studio-ai-drawing-layer-runtime";

vi.mock("../../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: vi.fn() }));
const generate = vi.mocked(generateStudioServerFreeImage);
const dataUrl = "data:image/png;base64,AQID";
const input = {
  sourceDataUrl: dataUrl, mode: "lineart" as const, direction: "top-left" as const,
  referenceMaxEdge: 512, referenceModel: "reference-alias",
};
const returned = {
  ok: true as const,
  data: { dataUrl, width: 1024, height: 1024, provider: "cloudflare", model: "actual-reference-model" },
};
function raster(): StudioFreeRepairRaster {
  return { width: 17, height: 9, pixels: new Uint8ClampedArray(17 * 9 * 4).fill(255) };
}
function line(value: StudioFreeRepairRaster, x: number, gray = 0): void {
  for (let y = 1; y < 8; y += 1) value.pixels.set([gray, gray, gray, 255], (y * value.width + x) * 4);
}
function io() {
  const source = raster();
  const generated = raster();
  line(source, 4);
  line(generated, 4);
  line(generated, 13);
  const writes: StudioFreeRepairRaster[] = [];
  const port = {
    read: vi.fn(async () => source),
    cropReference: vi.fn(async () => { throw new Error("JPEG 대체 경로는 사용하지 않는다"); }),
    placeEdited: vi.fn(async () => generated.pixels),
    write: vi.fn((value: StudioFreeRepairRaster) => { writes.push(value); return dataUrl; }),
  } satisfies StudioFreeRepairImageIo;
  return { source, generated, writes, port };
}
const pixel = (value: StudioFreeRepairRaster, x: number) => Array.from(value.pixels.slice((4 * value.width + x) * 4, (4 * value.width + x + 1) * 4));
function lastRaster(writes: StudioFreeRepairRaster[]) {
  const value = writes.at(-1);
  if (!value) throw new Error("실제 출력 raster가 있어야 한다");
  return value;
}
beforeEach(() => { generate.mockReset(); generate.mockResolvedValue(returned); });

describe("선화 방식의 실제 요청과 후처리", () => {
  it("기본값은 기존 선화 prompt와 독립 회색 PNG 출력을 유지한다", async () => {
    const { port, writes } = io();
    const result = await generateStudioAiDrawingLayer({ ...input, signal: new AbortController().signal, io: port });
    expect(result).toMatchObject({ ok: true, provenance: { provider: "cloudflare", model: "actual-reference-model" } });
    expect(generate.mock.calls[0]?.[0].prompt).toBe(studioAiDrawingLayerPrompt("lineart", "top-left", "basic"));
    expect(generate.mock.calls[0]?.[0].prompt).toContain("contour lines only on pure white");
    expect(generate.mock.calls[0]?.[0].prompt).not.toContain("Trace the existing strokes");
    expect(pixel(lastRaster(writes), 13)).toEqual([0, 0, 0, 255]);
  });

  it("원본 보존 선택은 실제 서버 prompt와 최종 PNG의 원본 위치 제한에 연결된다", async () => {
    const { port, writes, source } = io();
    const original = source.pixels.slice();
    const signal = new AbortController().signal;
    const result = await generateStudioAiDrawingLayer({ ...input, lineartStyle: "preserve", signal, io: port });
    expect(result).toMatchObject({ ok: true, provenance: { provider: "cloudflare", model: "actual-reference-model" } });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0]).toEqual({
      prompt: studioAiDrawingLayerPrompt("lineart", "top-left", "preserve"),
      references: [{ contentType: "image/png", base64: "AQID" }],
    });
    expect(generate.mock.calls[0]?.[0].prompt).toContain("Trace the existing strokes and contours in place");
    expect(generate.mock.calls[0]?.[0].prompt.length).toBeLessThanOrEqual(2000);
    expect(generate.mock.calls[0]?.[1]).toBe(signal);
    const output = lastRaster(writes);
    expect([output.width, output.height]).toEqual([17, 9]);
    expect(pixel(output, 4)).toEqual([0, 0, 0, 255]);
    expect(pixel(output, 13)).toEqual([255, 255, 255, 255]);
    expect(source.pixels).toEqual(original);
  });

  it("보존할 선이 없는 원본은 참조 PNG 작성과 제공자 요청 전에 거절한다", async () => {
    const { port, source, writes } = io();
    source.pixels.fill(255);
    expect(await generateStudioAiDrawingLayer({ ...input, lineartStyle: "preserve", signal: new AbortController().signal, io: port }))
      .toEqual({ ok: false, reason: "invalid" });
    expect(generate).not.toHaveBeenCalled();
    expect(port.placeEdited).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it("그림자는 선화 방식에 영향받지 않고 기존 독립 알파 매트를 만든다", async () => {
    const { port, writes } = io();
    expect(await generateStudioAiDrawingLayer({ ...input, mode: "shadow", lineartStyle: "preserve", signal: new AbortController().signal, io: port }))
      .toMatchObject({ ok: true });
    expect(generate.mock.calls[0]?.[0].prompt).toBe(studioAiDrawingLayerPrompt("shadow", "top-left", "basic"));
    expect(generate.mock.calls[0]?.[0].prompt).not.toContain("Trace the existing strokes");
    expect(pixel(lastRaster(writes), 13)).toEqual([0, 0, 0, 255]);
    expect(pixel(lastRaster(writes), 10)).toEqual([0, 0, 0, 0]);
  });

  it("제공자 오류나 빈 AI 결과를 로컬 원본 선화로 대체하지 않는다", async () => {
    const first = io();
    generate.mockResolvedValueOnce({ ok: false, code: "http_error", error: "provider unavailable" });
    expect(await generateStudioAiDrawingLayer({ ...input, lineartStyle: "preserve", signal: new AbortController().signal, io: first.port }))
      .toEqual({ ok: false, reason: "provider", message: "provider unavailable" });
    expect(first.writes).toHaveLength(1);
    expect(first.port.placeEdited).not.toHaveBeenCalled();
    const second = io();
    second.generated.pixels.fill(255);
    expect(await generateStudioAiDrawingLayer({ ...input, lineartStyle: "preserve", signal: new AbortController().signal, io: second.port }))
      .toEqual({ ok: false, reason: "emptyResult" });
    expect(second.writes).toHaveLength(1);
  });
});
