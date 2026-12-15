import { beforeEach, describe, expect, it, vi } from "vitest";

import { generateStudioServerFreeImage } from "../../workspace/server-ai-client";
import { generateStudioAiDrawingLayer } from "./studio-ai-drawing-layer-runtime";

import type { StudioFreeRepairImageIo, StudioFreeRepairRaster } from "../studio-ai-free-image-repair";

vi.mock("../../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: vi.fn() }));
const generate = vi.mocked(generateStudioServerFreeImage);
const dataUrl = "data:image/png;base64,AQID";
const input = { sourceDataUrl: dataUrl, mode: "shadow" as const, direction: "top-left" as const, referenceMaxEdge: 512, referenceModel: "reference-alias" };
const returned = { ok: true as const, data: { dataUrl, width: 1024, height: 1024, provider: "cloudflare", model: "actual-reference-model" } };

function io() {
  const writes: StudioFreeRepairRaster[] = [];
  const port = {
    read: vi.fn(async () => ({ width: 2, height: 1, pixels: new Uint8ClampedArray([80, 100, 120, 128, 0, 0, 0, 255]) })),
    cropReference: vi.fn(async () => { throw new Error("JPEG 대체 경로는 사용하지 않는다"); }),
    placeEdited: vi.fn(async () => new Uint8ClampedArray([0, 0, 0, 128, 255, 255, 255, 255])),
    write: vi.fn((raster: StudioFreeRepairRaster) => { writes.push(raster); return dataUrl; }),
  } satisfies StudioFreeRepairImageIo;
  return { port, writes };
}
beforeEach(() => { generate.mockReset(); generate.mockResolvedValue(returned); });

describe("AI 선화·그림자 참조 요청", () => {
  it("투명 PNG 참조와 독립 그림자 지시를 한 번 보내고 실제 응답 모델을 기록한다", async () => {
    const { port, writes } = io();
    const controller = new AbortController();
    const result = await generateStudioAiDrawingLayer({ ...input, signal: controller.signal, io: port });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith({
      prompt: expect.stringContaining("ONLY a separate grayscale cel-shadow matte"),
      references: [{ contentType: "image/png", base64: "AQID" }],
    }, controller.signal);
    expect(generate.mock.calls[0]?.[0].prompt).toContain("top left");
    expect(port.cropReference).not.toHaveBeenCalled();
    expect(writes[0]?.pixels[3]).toBe(0);
    expect(writes.at(-1)?.pixels).toEqual(new Uint8ClampedArray([0, 0, 0, 128, 0, 0, 0, 0]));
    expect(result).toMatchObject({ ok: true, src: dataUrl, provenance: { provider: "cloudflare", model: "actual-reference-model", action: "generated" } });
  });
  it("선화 참조 패딩과 결과는 흰 배경이고 자연 좌표의 원본 RGB는 재합성하지 않는다", async () => {
    const { port, writes } = io();
    const result = await generateStudioAiDrawingLayer({ ...input, mode: "lineart", signal: new AbortController().signal, io: port });
    expect(result.ok).toBe(true);
    expect(writes[0]?.pixels.slice(0, 4)).toEqual(new Uint8ClampedArray([255, 255, 255, 255]));
    expect(writes.at(-1)?.pixels).toEqual(new Uint8ClampedArray([127, 127, 127, 255, 255, 255, 255, 255]));
    expect(generate.mock.calls[0]?.[0].prompt).toContain("contour lines only on pure white");
  });
  it("PNG 참조가 용량 한도를 넘으면 같은 입력만 축소하고 요청은 한 번 보낸다", async () => {
    const { port, writes } = io();
    port.write.mockImplementation((raster) => { writes.push(raster); return raster.width > 400 ? "data:image/png;base64," + "A".repeat(1024 * 1024 + 4) : dataUrl; });
    const result = await generateStudioAiDrawingLayer({ ...input, signal: new AbortController().signal, io: port });
    expect(result.ok).toBe(true);
    expect(writes.slice(0, 3).map((raster) => raster.width)).toEqual([504, 403, 322]);
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("비정사각 응답 또는 빈 매트는 결과를 만들지 않는다", async () => {
    const { port } = io();
    const malformed: StudioFreeRepairImageIo = { ...port, placeEdited: async () => null };
    expect(await generateStudioAiDrawingLayer({ ...input, signal: new AbortController().signal, io: malformed })).toEqual({ ok: false, reason: "emptyResult" });
    port.placeEdited.mockResolvedValue(new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]));
    expect(await generateStudioAiDrawingLayer({ ...input, signal: new AbortController().signal, io: port })).toEqual({ ok: false, reason: "emptyResult" });
  });
  it("보내기 전 취소는 요청 0건이고, 제공자 오류는 재전송하지 않는다", async () => {
    const { port } = io();
    const controller = new AbortController(); controller.abort();
    expect(await generateStudioAiDrawingLayer({ ...input, signal: controller.signal, io: port })).toEqual({ ok: false, reason: "cancelled" });
    expect(generate).not.toHaveBeenCalled();
    generate.mockResolvedValue({ ok: false, code: "http_error", error: "fixture provider failure" });
    expect(await generateStudioAiDrawingLayer({ ...input, signal: new AbortController().signal, io: port })).toEqual({ ok: false, reason: "provider", message: "fixture provider failure" });
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("응답 후 취소도 미리보기와 삽입용 PNG를 만들지 않는다", async () => {
    const { port } = io();
    const controller = new AbortController();
    generate.mockImplementation(async () => { controller.abort(); return returned; });
    expect(await generateStudioAiDrawingLayer({ ...input, signal: controller.signal, io: port })).toEqual({ ok: false, reason: "cancelled" });
    expect(port.placeEdited).not.toHaveBeenCalled();
  });
});
