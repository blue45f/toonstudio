import { deflateSync } from "node:zlib";
import { Image, encodePng } from "image-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { decodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { createCreativeLayerPsd } from "./creative-layer-document";
import type { CreativeArtifact } from "./creative-provider-schema";

function png(width = 1, height = 1, options: { depth?: number; colorType?: number; raw?: Uint8Array; palette?: Uint8Array; transparency?: Uint8Array; metadata?: { type: string; data: Uint8Array } } = {}): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const bytes = new Uint8Array(data.length + 12), view = new DataView(bytes.buffer);
    view.setUint32(0, data.length, false);
    bytes.set(new TextEncoder().encode(type), 4); bytes.set(data, 8);
    let crc = 0xffffffff;
    for (const byte of bytes.subarray(4, -4)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ crc >>> 1 : crc >>> 1;
    }
    view.setUint32(bytes.length - 4, (crc ^ 0xffffffff) >>> 0, false);
    return bytes;
  };
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, width, false); view.setUint32(4, height, false); header[8] = options.depth ?? 8; header[9] = options.colorType ?? 6;
  // 큰 크기 표본은 디코드 이전의 헤더·메모리 경계를 검사한다.
  const chunks = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header)];
  if (options.palette) chunks.push(chunk("PLTE", options.palette));
  if (options.transparency) chunks.push(chunk("tRNS", options.transparency));
  if (options.metadata) chunks.push(chunk(options.metadata.type, options.metadata.data));
  chunks.push(chunk("IDAT", deflateSync(options.raw ?? new Uint8Array([0, 255, 0, 0, 255]))), chunk("IEND", new Uint8Array()));
  const result = new Uint8Array(chunks.reduce((size, bytes) => size + bytes.length, 0));
  let offset = 0; for (const bytes of chunks) { result.set(bytes, offset); offset += bytes.length; }
  return result;
}
function artifact(index: number, width = 1, height = 1): CreativeArtifact {
  return { kind: "image", name: `layer-${index + 1}.png`, layerIndex: index, blob: new Blob([new Uint8Array(png(width, height))], { type: "image/png" }) };
}
const signal = () => new AbortController().signal;
const opaque = new Uint8Array([255, 0, 0, 255]);
function encodedArtifact(index: number, image: Image): CreativeArtifact {
  return { kind: "image", name: `encoded-layer-${index + 1}.png`, layerIndex: index, blob: new Blob([new Uint8Array(encodePng(image))], { type: "image/png" }) };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("분리 이미지 묶음의 기존 PSD 형식 연결", () => {
  it("실제 PNG 기본 디코드에서 반투명·완전투명 픽셀의 RGB와 알파를 Canvas 없이 그대로 PSD에 담는다", async () => {
    const pixels = new Uint8Array([200, 20, 30, 128, 50, 70, 90, 0]);
    const top = encodedArtifact(0, new Image(2, 1, { colorModel: "RGBA", data: pixels }));
    const bottomPixels = new Uint8Array([15, 35, 55, 255, 75, 95, 115, 255]);
    const bottom = encodedArtifact(1, new Image(2, 1, { colorModel: "RGBA", data: bottomPixels }));
    const original = await top.blob.arrayBuffer(); const bitmap = vi.fn(() => { throw new Error("PNG에 Canvas 디코더를 사용하면 안 돼요."); });
    vi.stubGlobal("createImageBitmap", bitmap);
    const file = await createCreativeLayerPsd([bottom, top], "first-at-top", signal());
    const decoded = decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer()));
    expect(decoded.layers.map((layer) => layer.name)).toEqual(["encoded-layer-1.png", "encoded-layer-2.png"]);
    expect(decoded.layers[0]?.rgba).toEqual(pixels); expect(decoded.layers[1]?.rgba).toEqual(bottomPixels);
    expect(decoded.canvasWidth).toBe(2); expect(decoded.canvasHeight).toBe(1);
    expect(bitmap).not.toHaveBeenCalled(); expect(await top.blob.arrayBuffer()).toEqual(original);
  });

  it("실제 회색조·RGB PNG를 8비트 RGBA로 변환해도 투명한 회색 값과 불투명 RGB를 유지한다", async () => {
    const grey = encodedArtifact(0, new Image(2, 1, { colorModel: "GREYA", data: new Uint8Array([77, 128, 31, 0]) }));
    const rgb = encodedArtifact(1, new Image(2, 1, { colorModel: "RGB", data: new Uint8Array([200, 20, 30, 50, 70, 90]) }));
    const file = await createCreativeLayerPsd([grey, rgb], "first-at-top", signal());
    const decoded = decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer()));
    expect(decoded.layers[0]?.rgba).toEqual(new Uint8Array([77, 77, 77, 128, 31, 31, 31, 0]));
    expect(decoded.layers[1]?.rgba).toEqual(new Uint8Array([200, 20, 30, 255, 50, 70, 90, 255]));
  });

  it("16비트 PNG는 기존 8비트 PSD 계약으로 정규화하고 16비트 원본 바이트는 보존한다", async () => {
    const input = encodedArtifact(0, new Image(2, 1, { colorModel: "RGBA", bitDepth: 16, data: new Uint16Array([0xc8ff, 0x1400, 0x1eff, 0x8080, 0x32ff, 0x46ff, 0x5aff, 0]) }));
    const original = await input.blob.arrayBuffer();
    const file = await createCreativeLayerPsd([input], "first-at-top", signal());
    expect(decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer())).layers[0]?.rgba).toEqual(new Uint8Array([200, 20, 30, 128, 50, 70, 90, 0]));
    expect(await input.blob.arrayBuffer()).toEqual(original);
  });
  it("8비트 팔레트 PNG의 반투명과 완전투명 색상을 보존한다", async () => {
    const bytes = png(2, 1, { colorType: 3, raw: new Uint8Array([0, 0, 1]), palette: new Uint8Array([200, 20, 30, 50, 70, 90]), transparency: new Uint8Array([128, 0]) });
    const input = { ...artifact(0), blob: new Blob([new Uint8Array(bytes)], { type: "image/png" }) };
    const file = await createCreativeLayerPsd([input], "first-at-top", signal());
    expect(decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer())).layers[0]?.rgba).toEqual(new Uint8Array([200, 20, 30, 128, 50, 70, 90, 0]));
  });
  it.each([
    { depth: 1, colorType: 0, raw: new Uint8Array([0, 128]) },
    { colorType: 0, raw: new Uint8Array([0, 255]), transparency: new Uint8Array([0, 255]) },
    { colorType: 2, raw: new Uint8Array([0, 255, 0, 0]), transparency: new Uint8Array([0, 255, 0, 0, 0, 0]) },
  ])("현재 라이브러리의 픽셀 정확성을 보장할 수 없는 PNG %j는 원본을 남기고 거절한다", async (options) => {
    const input = { ...artifact(0), blob: new Blob([new Uint8Array(png(1, 1, options))], { type: "image/png" }) }; const original = await input.blob.arrayBuffer();
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd([input], "first-at-top", signal(), { decodePixels })).rejects.toThrow(/저비트|투명도/u);
    expect(decodePixels).not.toHaveBeenCalled(); expect(await input.blob.arrayBuffer()).toEqual(original);
  });
  it("작은 PNG 헤더에 큰 압축 데이터를 숨겨도 픽셀 해제 길이 초과로 거절한다", async () => {
    const input = { ...artifact(0), blob: new Blob([new Uint8Array(png(1, 1, { raw: new Uint8Array(1024 * 1024) }))], { type: "image/png" }) };
    await expect(createCreativeLayerPsd([input], "first-at-top", signal())).rejects.toThrow("압축 해제 길이");
  });
  it("압축 프로파일은 디코드하지 않고 원본에 보존하며 픽셀만 PSD에 옮긴다", async () => {
    const bytes = png(1, 1, { metadata: { type: "iCCP", data: new Uint8Array([112, 0, 0, 255, 255, 255]) } });
    const input = { ...artifact(0), blob: new Blob([new Uint8Array(bytes)], { type: "image/png" }) };
    const file = await createCreativeLayerPsd([input], "first-at-top", signal());
    expect(decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer())).layers[0]?.rgba).toEqual(opaque);
    expect(new Uint8Array(await input.blob.arrayBuffer())).toEqual(bytes);
  });
  it("원본 순서와 반투명 픽셀을 보존하고 선택한 위아래 순서로 PSD 왕복한다", async () => {
    const bottom = artifact(0), top = artifact(1);
    const inputs = Object.freeze([top, bottom]);
    const original = await top.blob.arrayBuffer();
    const topPixels = new Uint8Array([0, 0, 255, 128]);
    const file = await createCreativeLayerPsd(inputs, "first-at-bottom", signal(), {
      decodePixels: async (blob) => blob === top.blob ? topPixels : opaque,
    });
    const decoded = decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer()));
    expect(file.type).toBe("image/vnd.adobe.photoshop");
    expect(file.name).toBe("분리한-레이어.psd");
    expect(decoded.canvasWidth).toBe(1); expect(decoded.canvasHeight).toBe(1);
    expect(decoded.layers.map((layer) => layer.name)).toEqual(["layer-2.png", "layer-1.png"]);
    expect(decoded.layers[0]?.rgba).toEqual(topPixels);
    expect(decoded.layers[1]?.rgba).toEqual(opaque);
    expect(decoded.compositeRgba).toEqual(new Uint8Array([127, 0, 128, 255]));
    expect(inputs).toEqual([top, bottom]);
    expect(await top.blob.arrayBuffer()).toEqual(original);
  });

  it("첫 결과를 맨 위로 고르면 배경층을 추정하지 않고 순서만 바꾼다", async () => {
    const file = await createCreativeLayerPsd([artifact(1), artifact(0)], "first-at-top", signal(), { decodePixels: async () => opaque });
    const decoded = decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer()));
    expect(decoded.layers.map((layer) => layer.name)).toEqual(["layer-1.png", "layer-2.png"]);
  });

  it.each([
    [artifact(0), artifact(0)],
    [artifact(0), artifact(2)],
    [{ ...artifact(0), layerIndex: undefined }],
    [{ ...artifact(0), kind: "text" as const }],
  ])("누락·중복된 순서 또는 비이미지 입력을 디코드 전에 거부한다: %j", async (...inputs) => {
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd(inputs, "first-at-bottom", signal(), { decodePixels })).rejects.toThrow("레이어 순서");
    expect(decodePixels).not.toHaveBeenCalled();
  });

  it("서로 다른 크기를 자동으로 확대·축소하지 않는다", async () => {
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd([artifact(0), artifact(1, 2, 1)], "first-at-bottom", signal(), { decodePixels })).rejects.toThrow("크기가 서로 달라요");
    expect(decodePixels).not.toHaveBeenCalled();
  });

  it("잘못된 PNG CRC를 실제 이미지 디코더에 넘기지 않는다", async () => {
    const bytes = png(); bytes[30] = (bytes[30] ?? 0) ^ 1;
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd([{ ...artifact(0), blob: new Blob([new Uint8Array(bytes)], { type: "image/png" }) }], "first-at-bottom", signal(), { decodePixels })).rejects.toThrow("PNG CRC");
    expect(decodePixels).not.toHaveBeenCalled();
  });

  it("전체 RGBA·PSD·합성 메모리 예산을 디코드 전에 계산한다", async () => {
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd([artifact(0, 2048, 2048), artifact(1, 2048, 2048), artifact(2, 2048, 2048)], "first-at-bottom", signal(), { decodePixels })).rejects.toThrow("메모리");
    expect(decodePixels).not.toHaveBeenCalled();
  });

  it("PNG 해제·색상·비트 깊이 변환 사본까지 포함해 작업 메모리를 사전 검사한다", async () => {
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd([artifact(0, 1900, 1900)], "first-at-top", signal(), { decodePixels })).rejects.toThrow("메모리");
    expect(decodePixels).not.toHaveBeenCalled();
  });

  it("헤더의 캔버스 픽셀 한도를 디코드 전에 검사한다", async () => {
    const decodePixels = vi.fn(async () => opaque);
    await expect(createCreativeLayerPsd([artifact(0, 16_384, 16_384)], "first-at-bottom", signal(), { decodePixels })).rejects.toThrow("픽셀 수");
    expect(decodePixels).not.toHaveBeenCalled();
  });

  it("취소한 디코드의 늦은 완료로 PSD 파일을 만들지 않는다", async () => {
    const controller = new AbortController();
    const pending = Promise.withResolvers<Uint8Array>();
    const decodePixels = vi.fn(() => pending.promise);
    const task = createCreativeLayerPsd([artifact(0)], "first-at-bottom", controller.signal, { decodePixels });
    await vi.waitFor(() => expect(decodePixels).toHaveBeenCalledOnce());
    controller.abort(); pending.resolve(opaque);
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
  });

  it("기본 PNG 디코드의 바이트 읽기 중 취소하면 늦게 읽은 픽셀을 PSD로 저장하지 않는다", async () => {
    const input = encodedArtifact(0, new Image(2, 1, { colorModel: "RGBA", data: new Uint8Array([200, 20, 30, 128, 50, 70, 90, 0]) }));
    const original = await input.blob.arrayBuffer(); const pending = Promise.withResolvers<ArrayBuffer>(); const controller = new AbortController();
    const read = vi.spyOn(input.blob, "arrayBuffer").mockResolvedValueOnce(original).mockReturnValueOnce(pending.promise);
    const task = createCreativeLayerPsd([input], "first-at-top", controller.signal);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2)); controller.abort(); pending.resolve(original);
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
  });

  it("읽은 픽셀 수가 헤더와 다르면 결과를 저장하지 않는다", async () => {
    await expect(createCreativeLayerPsd([artifact(0)], "first-at-bottom", signal(), { decodePixels: async () => new Uint8Array(3) })).rejects.toThrow("픽셀 수");
  });

  it("빈 결과와 최대 장수 초과를 거부한다", async () => {
    await expect(createCreativeLayerPsd([], "first-at-bottom", signal())).rejects.toThrow("1개부터 10개");
    await expect(createCreativeLayerPsd(Array.from({ length: 11 }, (_, i) => artifact(i)), "first-at-bottom", signal())).rejects.toThrow("1개부터 10개");
  });
});
