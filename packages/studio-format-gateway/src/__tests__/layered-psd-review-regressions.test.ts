import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  LAYERED_PSD_LIMITS,
  assertLayeredPsdExportFits,
  compositeLayeredDocumentRgba,
  decodeLayeredPsdOrPsb,
  encodeLayeredPsdOrPsb,
  estimateLayeredPsdOrPsbBytes,
  type LayeredPsdNodeInput,
  type LayeredPsdRasterInput,
  type LayeredPsdSizeNode,
} from "../layered-psd-roundtrip";

function raster(id: string, rgba: readonly number[]): LayeredPsdRasterInput {
  return {
    kind: "raster",
    id,
    name: id,
    width: 1,
    height: 1,
    rgba: new Uint8Array(rgba),
    visible: true,
    opacity: 1,
  };
}
function encode(
  layers: readonly LayeredPsdNodeInput[],
  format: "psd" | "psb" = "psd"
) {
  return encodeLayeredPsdOrPsb({
    canvasWidth: 1,
    canvasHeight: 1,
    layers,
    format,
  });
}
function insertVersionInfo(
  bytes: Uint8Array,
  hasRealMergedData: number
): Uint8Array {
  const payload = new Uint8Array(17);
  const pv = new DataView(payload.buffer);
  pv.setUint32(0, 1);
  payload[4] = hasRealMergedData;
  pv.setUint32(13, 1);
  const resource = new Uint8Array(30);
  resource.set(new TextEncoder().encode("8BIM"));
  const rv = new DataView(resource.buffer);
  rv.setUint16(4, 1057);
  rv.setUint32(8, payload.length);
  resource.set(payload, 12);
  const result = new Uint8Array(bytes.length + resource.length);
  result.set(bytes.subarray(0, 30));
  new DataView(result.buffer).setUint32(30, resource.length);
  result.set(resource, 34);
  result.set(bytes.subarray(34), 34 + resource.length);
  return result;
}
function padLayerInfo(
  bytes: Uint8Array,
  psb: boolean,
  extra: Uint8Array
): Uint8Array {
  const width = psb ? 8 : 4;
  const maskOffset = 34;
  const lengthOffset = maskOffset + width;
  const start = lengthOffset + width;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(lengthOffset + width - 4);
  const insert = start + length;
  const result = new Uint8Array(bytes.length + extra.length);
  result.set(bytes.subarray(0, insert));
  result.set(extra, insert);
  result.set(bytes.subarray(insert), insert + extra.length);
  const rv = new DataView(result.buffer);
  rv.setUint32(
    maskOffset + width - 4,
    view.getUint32(maskOffset + width - 4) + extra.length
  );
  rv.setUint32(lengthOffset + width - 4, length + extra.length);
  return result;
}

describe("PSD 실제 리뷰 경계 회귀", () => {
  it("256개의 alpha=1 레이어는 마지막에 한 번 반올림해 alpha162를 만든다", () => {
    const layers = Array.from({ length: 256 }, (_, i) =>
      raster(String(i), [255, 0, 0, 1])
    );
    expect([...compositeLayeredDocumentRgba(1, 1, layers)]).toEqual([
      255, 0, 0, 162,
    ]);
    const folder: LayeredPsdNodeInput = {
      kind: "folder",
      id: "folder",
      name: "folder",
      visible: true,
      opacity: 0.5,
      blendMode: "normal",
      children: layers,
    };
    expect([...compositeLayeredDocumentRgba(1, 1, [folder])]).toEqual([
      255, 0, 0, 81,
    ]);
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [
        raster("single", [12, 34, 56, 128]),
      ]),
    ]).toEqual([12, 34, 56, 128]);
  });

  it("루니 정보가 없는 Pascal 이름은 MacRoman으로 읽고 Unicode 이름을 우선한다", () => {
    const bytes = encode([raster("x", [1, 2, 3, 255])]);
    const tag = Buffer.from(bytes).indexOf("8BIMluni");
    expect(tag).toBeGreaterThan(0);
    bytes[tag - 3] = 0x8e;
    bytes.set(new TextEncoder().encode("lyid"), tag + 4);
    expect(decodeLayeredPsdOrPsb(bytes).layers[0]?.name).toBe("é");
    const unicode = encode([{ ...raster("x", [1, 2, 3, 255]), name: "한글" }]);
    const unicodeTag = Buffer.from(unicode).indexOf("8BIMluni");
    unicode[unicodeTag - 3] = 0x8e;
    expect(decodeLayeredPsdOrPsb(unicode).layers[0]?.name).toBe("한글");
  });

  it("독립 ag-psd31 작성 파일의 merged white matte를 제거하고 레이어 채널은 그대로 둔다", () => {
    const fixture = readFileSync(
      new URL("./fixtures/layered-psd-ag-psd31-alpha.psd", import.meta.url)
    );
    const decoded = decodeLayeredPsdOrPsb(new Uint8Array(fixture));
    expect([...decoded.compositeRgba.slice(0, 8)]).toEqual([
      255, 0, 0, 128, 0, 0, 255, 255,
    ]);
    expect([...decoded.layers[0]!.rgba.slice(0, 8)]).toEqual([
      255, 0, 0, 128, 0, 0, 255, 255,
    ]);
  });

  it.each(["psd", "psb"] as const)(
    "%s merged RGB만 흰 매트로 저장하고 반투명 빨강을 왕복한다",
    (format) => {
      const bytes = encode([raster("x", [255, 0, 0, 128])], format);
      expect([...bytes.slice(-4)]).toEqual([255, 127, 127, 128]);
      const decoded = decodeLayeredPsdOrPsb(bytes);
      expect([...decoded.compositeRgba]).toEqual([255, 0, 0, 128]);
      expect([...decoded.layers[0]!.rgba]).toEqual([255, 0, 0, 128]);
      expect([
        ...decodeLayeredPsdOrPsb(
          encode([raster("x", [12, 34, 56, 255])], format)
        ).compositeRgba,
      ]).toEqual([12, 34, 56, 255]);
    }
  );

  it("version info의 가짜 merged preview 대신 보존한 레이어를 합성한다", () => {
    const bytes = encode([raster("x", [255, 0, 0, 255])]);
    bytes.fill(255, bytes.length - 4);
    expect([
      ...decodeLayeredPsdOrPsb(insertVersionInfo(bytes, 0)).compositeRgba,
    ]).toEqual([255, 0, 0, 255]);
    expect([
      ...decodeLayeredPsdOrPsb(insertVersionInfo(bytes, 1)).compositeRgba,
    ]).toEqual([255, 255, 255, 255]);
    expect(() => decodeLayeredPsdOrPsb(insertVersionInfo(bytes, 2))).toThrow(
      /플래그/
    );
  });

  it.each(["psd", "psb"] as const)(
    "%s의 정확한 4바이트 zero 정렬만 허용한다",
    (format) => {
      const bytes = encode([raster("x", [255, 0, 0, 255])], format);
      expect(
        decodeLayeredPsdOrPsb(
          padLayerInfo(bytes, format === "psb", new Uint8Array(2))
        ).layers
      ).toHaveLength(1);
      expect(() =>
        decodeLayeredPsdOrPsb(
          padLayerInfo(bytes, format === "psb", new Uint8Array([0, 1]))
        )
      ).toThrow(/구획/);
      expect(() =>
        decodeLayeredPsdOrPsb(
          padLayerInfo(bytes, format === "psb", new Uint8Array(4))
        )
      ).toThrow(/구획/);
    }
  );

  it.each(["psd", "psb"] as const)(
    "%s 사전 계산은 이름·폴더·채널을 포함한 실제 출력 바이트와 같다",
    (format) => {
      const layers: LayeredPsdNodeInput[] = [
        {
          kind: "folder",
          id: "folder",
          name: "한글 🎨",
          visible: true,
          opacity: 0.5,
          children: [
            raster("x", [12, 34, 56, 128]),
            { ...raster("long", [99, 88, 77, 255]), name: "n".repeat(255) },
          ],
        },
      ];
      const options = { canvasWidth: 1, canvasHeight: 1, layers, format };
      expect(estimateLayeredPsdOrPsbBytes(options)).toBe(
        encodeLayeredPsdOrPsb(options).byteLength
      );
      expect(assertLayeredPsdExportFits(options)).toBe(
        encodeLayeredPsdOrPsb(options).byteLength
      );
    }
  );

  it.each(["psd", "psb"] as const)(
    "%s 빈 4096² 레이어 추가는 픽셀 할당 전 raw 저장 한도로 거부한다",
    (format) => {
      const tiny: LayeredPsdSizeNode = {
        kind: "raster",
        name: "tiny",
        width: 1,
        height: 1,
      };
      const full: LayeredPsdSizeNode = {
        kind: "raster",
        name: "blank",
        width: 4096,
        height: 4096,
      };
      const base = { canvasWidth: 4096, canvasHeight: 4096, format };
      expect(
        assertLayeredPsdExportFits({ ...base, layers: [tiny] })
      ).toBeLessThan(LAYERED_PSD_LIMITS.maxBytes);
      expect(
        estimateLayeredPsdOrPsbBytes({ ...base, layers: [tiny, full] })
      ).toBeGreaterThan(LAYERED_PSD_LIMITS.maxBytes);
      expect(() =>
        assertLayeredPsdExportFits({ ...base, layers: [tiny, full] })
      ).toThrow(/128MiB/);
    }
  );
});
