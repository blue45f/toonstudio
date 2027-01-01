/** Authored synthetic CSFCHUNK bytes, using the real sqlite-wasm reader (not a CSP-saved original). */
import { describe, expect, it } from "vitest";

import { importChunkedSqliteDocument } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import type { ClipPixelDelivery } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { buildClipDocument } from "../../../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { maskOf, pattern, rasterLayer } from "../../../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { openNodeSqlite } from "../../../../../../tests/corpus/formats/node-sqlite-clip-reader";

import { createClipSqliteOpener } from "./clip-sqlite-reader";
import { importStudioClipToFit } from "./clip-interchange";

describe("authored CLIP container through real SQLite WASM", () => {
  it("matches the independent native SQLite reader on metadata, raster and mask bytes", async () => {
    const { bytes } = buildClipDocument({
      canvas: { width: 30, height: 20, resolution: 300 },
      layers: [
        { id: 1, children: [2] },
        { id: 2, name: "묶음", folder: true, children: [3, 4] },
        rasterLayer(3, "동일한 이름", 6, 5, { offset: [3, 4], renderOffset: [2, -1], mask: maskOf(6, 5), lock: 1 }),
        rasterLayer(4, "동일한 이름", 4, 3, { offset: [-1, 2], visibility: 0, opacity: 128 }),
      ],
    });
    const original = bytes.slice();
    const read = async (openSqlite: Parameters<typeof importChunkedSqliteDocument>[1]["openSqlite"]) => {
      const deliveries: ClipPixelDelivery[] = [];
      const document = await importChunkedSqliteDocument(bytes, {
        openSqlite,
        pixelSink: (delivery) => { deliveries.push({ ...delivery, data: delivery.data.slice() }); },
      });
      return { document, deliveries };
    };
    const native = await read(openNodeSqlite);
    const wasm = await read(createClipSqliteOpener());
    expect(wasm).toEqual(native);
    expect(bytes).toEqual(original);
    expect(wasm.document.canvas).toMatchObject({ width: 30, height: 20, resolution: 300 });
    expect(wasm.document.layers.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: 2, name: "묶음" }, { id: 4, name: "동일한 이름" }, { id: 3, name: "동일한 이름" },
    ]);
    expect(wasm.document.layers[1]).toMatchObject({ id: 4, parentIndex: 0, visible: false, opacityRaw: 128 });
    expect(wasm.document.layers[2]).toMatchObject({ id: 3, parentIndex: 0, visible: true, lockRaw: 1 });
    const raster = wasm.deliveries.find(({ id, target }) => id === 3 && target === "pixels");
    expect(raster?.extent).toEqual({ x: 5, y: 3, width: 6, height: 5 });
    const expected = Uint8Array.from(Array.from({ length: 30 }, (_, index) => pattern(index % 6, Math.floor(index / 6))).flat());
    expect(raster?.data).toEqual(expected);
    const mask = wasm.deliveries.find(({ id, target }) => id === 3 && target === "mask");
    expect(mask?.data).toEqual(Uint8Array.from({ length: 30 }, (_, index) => ((index % 6) * 11 + Math.floor(index / 6) * 5) & 255));
  });

  it("delivers decoded pixels into the actual interchange conversion without an injected reader", async () => {
    const { bytes } = buildClipDocument({
      canvas: { width: 30, height: 20, resolution: 300 },
      layers: [
        { id: 1, children: [2] },
        rasterLayer(2, "원본", 6, 5, { offset: [3, 4], renderOffset: [2, -1] }),
      ],
    });
    const original = bytes.slice();
    const source = new File([new Uint8Array(bytes).buffer], "authored.fixture.clip");
    const encoded: { data: Uint8Array; width: number; height: number; share: number }[] = [];
    let nextId = 0;
    const result = await importStudioClipToFit(source, {
      canvasWidth: 30, createId: () => `test-${++nextId}`, maxEmbeddedBytes: 1024 * 1024,
      // Only the browser PNG encoder is replaced; the actual WASM reader, container, pixel
      // decoder and document conversion run unchanged. This is not a browser PNG assertion.
      encodeRgba: async (rgba, width, height, share) => {
        encoded.push({ data: rgba.slice(), width, height, share });
        return "data:image/png;base64,AUTHORED-TEST-ENCODER";
      },
    });
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).toMatchObject({
      type: "image", x: 5, y: 3, width: 6, height: 5, src: "data:image/png;base64,AUTHORED-TEST-ENCODER",
    });
    expect(result.lossPreview).toMatchObject({ format: "clip", fileName: source.name });
    expect(result.originalFile).toBe(source);
    expect(encoded).toEqual([{
      data: Uint8Array.from(Array.from({ length: 30 }, (_, index) => pattern(index % 6, Math.floor(index / 6))).flat()),
      width: 6, height: 5, share: 1,
    }]);
    expect(new Uint8Array(await source.arrayBuffer())).toEqual(original);
    expect(bytes).toEqual(original);
  });
});
