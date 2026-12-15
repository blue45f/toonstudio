import { beforeEach, describe, expect, it, vi } from "vitest";

import { preserveStudioRelightAlpha, relightStudioFreeLayerWithFreeImage } from "./studio-free-image-relight";
import { composeStudioFreeImageRelightPrompt, DEFAULT_FREE_IMAGE_RELIGHT, isStudioFreeImageRelightSettings } from "./studio-free-image-relight-settings";

import type { StudioFreeRepairImageIo, StudioFreeRepairRaster } from "./studio-ai-free-image-repair";

const server = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: server.generate }));

const SOURCE = "data:image/png;base64,c291cmNl";
const RESULT = "data:image/png;base64,cmVzdWx0";
const source: StudioFreeRepairRaster = { width: 2, height: 1, pixels: new Uint8ClampedArray([12, 34, 56, 128, 8, 9, 10, 0]) };
const generated = { ok: true, data: { dataUrl: RESULT, provider: "cloudflare", model: "actual-model", width: 1024, height: 1024 } };
const input = { sourceDataUrl: SOURCE, elementId: "art", referenceMaxEdge: 512, referenceModel: "requested-model", settings: DEFAULT_FREE_IMAGE_RELIGHT };

function harness(raster = source) {
  const written: StudioFreeRepairRaster[] = [];
  const io: StudioFreeRepairImageIo = {
    read: vi.fn(async () => raster),
    cropReference: vi.fn(async () => "cmVmZXJlbmNl"),
    placeEdited: vi.fn(async () => new Uint8ClampedArray([201, 202, 203, 255, 7, 7, 7, 255])),
    write: vi.fn((next) => { written.push(next); return RESULT; }),
  };
  return { io, written };
}

beforeEach(() => { server.generate.mockReset(); server.generate.mockResolvedValue(generated); });

describe("AI 조명 보정의 실제 이미지 경로", () => {
  it("원본 전체를 한 번 전송하고 자연 크기·알파·실제 모델 출처를 유지한다", async () => {
    const { io, written } = harness();
    const before = new Uint8ClampedArray(source.pixels);
    const result = await relightStudioFreeLayerWithFreeImage({ ...input, io });
    expect(server.generate).toHaveBeenCalledTimes(1);
    expect(server.generate).toHaveBeenCalledWith(expect.objectContaining({
      references: [{ contentType: "image/jpeg", base64: "cmVmZXJlbmNl" }],
      prompt: expect.stringContaining("Change only lighting"),
    }), undefined);
    expect(io.cropReference).toHaveBeenCalledWith(SOURCE, { x: 0, y: -1, size: 2 }, 504);
    expect(io.placeEdited).toHaveBeenCalledWith(RESULT, { x: 0, y: -1, size: 2 }, { x: 0, y: 0, width: 2, height: 1 });
    expect(written[0]).toEqual({ width: 2, height: 1, pixels: new Uint8ClampedArray([201, 202, 203, 128, 8, 9, 10, 0]) });
    expect(source.pixels).toEqual(before);
    expect(result).toMatchObject({ ok: true, data: { src: RESULT, provenance: { action: "edited", provider: "cloudflare", model: "actual-model", transport: "server" } } });
  });

  it("잘못된 설정과 프로토타입 이름을 허용하지 않고 프롬프트는 상한 안에 둔다", () => {
    for (const value of [null, [], {}, { ...DEFAULT_FREE_IMAGE_RELIGHT, preset: "__proto__" }, { ...DEFAULT_FREE_IMAGE_RELIGHT, direction: "elsewhere" }]) {
      expect(isStudioFreeImageRelightSettings(value)).toBe(false);
    }
    const prompt = composeStudioFreeImageRelightPrompt({ preset: "rim", direction: "back", strength: "strong" });
    expect(prompt).toContain("behind the subject");
    expect(prompt).toContain("bright rim light");
    expect(prompt.length).toBeLessThan(2000);
  });

  it("빈 이미지·너무 큰 이미지·깨진 래스터는 요청 전에 막는다", async () => {
    for (const raster of [
      { width: 1, height: 1, pixels: new Uint8ClampedArray(4) },
      { width: 5000, height: 5000, pixels: new Uint8ClampedArray(4) },
      { width: 2, height: 1, pixels: new Uint8ClampedArray(4) },
    ]) {
      const { io } = harness(raster);
      expect(await relightStudioFreeLayerWithFreeImage({ ...input, io })).toMatchObject({ ok: false, code: "invalid_input" });
    }
    expect(server.generate).not.toHaveBeenCalled();
  });

  it("생성 전 취소는 읽기와 전송을 하지 않는다", async () => {
    const { io } = harness(), controller = new AbortController(); controller.abort();
    expect(await relightStudioFreeLayerWithFreeImage({ ...input, io, signal: controller.signal })).toMatchObject({ ok: false, code: "network_error" });
    expect(io.read).not.toHaveBeenCalled(); expect(server.generate).not.toHaveBeenCalled();
  });

  it("제공자 응답 중 취소하면 결과를 디코드·인코드하지 않는다", async () => {
    const { io } = harness(), controller = new AbortController();
    server.generate.mockImplementation(async () => { controller.abort(); return generated; });
    expect(await relightStudioFreeLayerWithFreeImage({ ...input, io, signal: controller.signal })).toMatchObject({ ok: false, code: "network_error" });
    expect(io.placeEdited).not.toHaveBeenCalled(); expect(io.write).not.toHaveBeenCalled();
  });

  it("장수 제한·제공자 오류는 재시도나 가짜 결과 없이 돌려준다", async () => {
    const { io } = harness();
    const error = { ok: false, code: "free_exhausted", error: "quota" };
    server.generate.mockResolvedValue(error);
    expect(await relightStudioFreeLayerWithFreeImage({ ...input, io })).toEqual(error);
    expect(server.generate).toHaveBeenCalledTimes(1); expect(io.write).not.toHaveBeenCalled();
  });

  it("깨진 응답과 원본의 보이는 영역이 투명해진 응답을 버린다", async () => {
    for (const pixels of [new Uint8ClampedArray(4), new Uint8ClampedArray(8)]) {
      const { io } = harness();
      const changed: StudioFreeRepairImageIo = { ...io, placeEdited: async () => pixels };
      expect(await relightStudioFreeLayerWithFreeImage({ ...input, io: changed })).toMatchObject({ ok: false, code: "parse_error" });
      expect(io.write).not.toHaveBeenCalled();
    }
    expect(preserveStudioRelightAlpha(source, new Uint8ClampedArray(4))).toBeNull();
  });

  it("디코드·PNG 쓰기 실패는 원본을 손대지 않고 오류로 끝낸다", async () => {
    const { io } = harness();
    expect(await relightStudioFreeLayerWithFreeImage({ ...input, io: { ...io, read: async () => { throw new Error("decode"); } } })).toMatchObject({ ok: false });
    expect(server.generate).not.toHaveBeenCalled();
    expect(await relightStudioFreeLayerWithFreeImage({ ...input, io: { ...io, write: () => "" } })).toMatchObject({ ok: false, code: "parse_error" });
    expect([...source.pixels]).toEqual([12, 34, 56, 128, 8, 9, 10, 0]);
  });
});
