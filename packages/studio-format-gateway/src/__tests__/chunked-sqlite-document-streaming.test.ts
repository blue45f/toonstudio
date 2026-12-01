import { describe, expect, it } from "vitest";

import { buildClipDocument, type FixtureDocumentSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codeOf, codes, layerNamed, maskOf, pattern, rasterLayer, sameBytes } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import {
  CLIP_DOCUMENT_LIMITS,
  CLIP_STREAMING_MAX_WORK_BYTES,
  importChunkedSqliteDocument,
  type ClipDocumentImportOptions,
  type ClipDocumentImportResult,
  type ClipPixelDelivery,
} from "../chunked-sqlite-document";

/** 받은 버퍼를 사본으로 모은다(가져오기가 넘긴 버퍼를 다시 쓰지 않는지도 함께 본다). */
function collector(): { readonly deliveries: ClipPixelDelivery[]; readonly sink: (delivery: ClipPixelDelivery) => void } {
  const deliveries: ClipPixelDelivery[] = [];
  return { deliveries, sink: (delivery) => void deliveries.push({ ...delivery, data: delivery.data.slice() }) };
}

async function importStreaming(spec: FixtureDocumentSpec, options: Partial<ClipDocumentImportOptions> = {}): Promise<{ result: ClipDocumentImportResult; deliveries: ClipPixelDelivery[] }> {
  const { deliveries, sink } = collector();
  const result = await importChunkedSqliteDocument(buildClipDocument(spec).bytes, { openSqlite: openNodeSqlite, pixelSink: sink, ...options });
  return { result, deliveries };
}

describe("importChunkedSqliteDocument: pixelSink로 레이어를 하나씩 넘기기", () => {
  it("픽셀과 마스크를 레이어마다 넘기고 결과에는 싣지 않으며, 넘긴 버퍼는 넘기지 않은 가져오기의 버퍼와 같다", async () => {
    const spec: FixtureDocumentSpec = {
      layers: [{ id: 1, children: [2, 3] }, rasterLayer(2, "bottom", 300, 20, { mask: maskOf(300, 20) }), rasterLayer(3, "top", 5, 4)],
    };
    const plain = await importChunkedSqliteDocument(buildClipDocument(spec).bytes, { openSqlite: openNodeSqlite });
    const { result, deliveries } = await importStreaming(spec);

    expect(deliveries.map((delivery) => [delivery.index, delivery.id, delivery.target, delivery.extent])).toEqual([
      [0, 3, "pixels", { x: 0, y: 0, width: 5, height: 4 }],
      [1, 2, "pixels", { x: 0, y: 0, width: 300, height: 20 }],
      [1, 2, "mask", { x: 0, y: 0, width: 300, height: 20 }],
    ]);
    expect(sameBytes(deliveries[0]!.data, layerNamed(plain, "top").pixels!)).toBe(true);
    expect(sameBytes(deliveries[1]!.data, layerNamed(plain, "bottom").pixels!)).toBe(true);
    expect(sameBytes(deliveries[2]!.data, layerNamed(plain, "bottom").mask!.values!)).toBe(true);
    for (const name of ["top", "bottom"]) {
      expect(layerNamed(result, name)).toMatchObject({ pixels: null, extent: layerNamed(plain, name).extent, storedBlocks: layerNamed(plain, name).storedBlocks });
    }
    expect(layerNamed(result, "bottom").mask).toMatchObject({ values: null, extent: { x: 0, y: 0, width: 300, height: 20 }, defaultValue: 0 });
    expect(result.unsupported).toEqual([]);
  });

  it("초기 색이 투명하면 저장된 블록이 덮는 사각형으로 잘라 넘긴다(블록 격자 단위)", async () => {
    // 600x300 = 가로 3블록 x 세로 2블록. 데이터는 오른쪽 열(블록 2·5)에만 있다.
    const { result, deliveries } = await importStreaming({
      layers: [{ id: 1, children: [2] }, rasterLayer(2, "edge", 600, 300, { offset: [10, 20], raster: { width: 600, height: 300, kind: "rgba", pixelAt: pattern, emptyBlocks: new Set([0, 1, 3, 4]) } })],
    });

    expect(deliveries).toHaveLength(1);
    const [delivery] = deliveries;
    expect(delivery!.extent).toEqual({ x: 10 + 512, y: 20, width: 88, height: 300 });
    expect(layerNamed(result, "edge").extent).toEqual(delivery!.extent);
    for (const [x, y] of [[0, 0], [87, 0], [0, 299], [87, 299], [40, 150]] as const) {
      const at = (y * 88 + x) * 4;
      expect(Array.from(delivery!.data.subarray(at, at + 4))).toEqual([...pattern(512 + x, y)]);
    }
  });

  it("저장된 블록이 없는 투명한 레이어와 보임 마스크는 넘기지 않고 크기 0의 범위만 남긴다", async () => {
    const { result, deliveries } = await importStreaming({
      layers: [
        { id: 1, children: [2] },
        rasterLayer(2, "empty", 300, 300, {
          raster: { width: 300, height: 300, kind: "rgba", pixelAt: pattern, emptyBlocks: new Set([0, 1, 2, 3]) },
          mask: maskOf(300, 300, { hasColor: true, packedRgba: 0xffff_ffff, emptyBlocks: new Set([0, 1, 2, 3]) }),
        }),
      ],
    });

    expect(deliveries).toEqual([]);
    expect(layerNamed(result, "empty")).toMatchObject({ extent: { x: 0, y: 0, width: 0, height: 0 }, storedBlocks: 0, pixels: null, initialPixel: [0, 0, 0, 0] });
    expect(layerNamed(result, "empty").mask).toMatchObject({ extent: { x: 0, y: 0, width: 0, height: 0 }, defaultValue: 255, values: null, storedBlocks: 0 });
  });

  it("초기 색이 불투명하거나 마스크의 초기 값이 가림이면 자르지 않는다. 마스크는 초기 값이 보임(255)일 때만 자른다", async () => {
    const { deliveries } = await importStreaming({
      layers: [
        { id: 1, children: [2, 3, 4, 5] },
        rasterLayer(2, "paper-like", 300, 10, { raster: { width: 300, height: 10, kind: "rgba", hasColor: true, packedRgba: 0xffff_ffff, pixelAt: pattern, emptyBlocks: new Set([1]) } }),
        rasterLayer(3, "shown", 4, 4, { mask: maskOf(300, 10, { hasColor: true, packedRgba: 0xffff_ffff, emptyBlocks: new Set([1]) }) }),
        rasterLayer(4, "hidden", 4, 4, { mask: maskOf(300, 10, { hasColor: true, packedRgba: 0xffff_ff00, emptyBlocks: new Set([1]) }) }),
        // 마스크 위치(레이어 오프셋 + 마스크 오프셋)에 잘라 낸 왼쪽 위를 더한다.
        rasterLayer(5, "shown-right", 4, 4, { offset: [3, 4], maskOffset: [5, 6], mask: maskOf(300, 10, { hasColor: true, packedRgba: 0xffff_ffff, emptyBlocks: new Set([0]) }) }),
      ],
    });

    const extentOf = (id: number, target: ClipPixelDelivery["target"]) => deliveries.find((delivery) => delivery.id === id && delivery.target === target)!.extent;
    expect(extentOf(2, "pixels")).toEqual({ x: 0, y: 0, width: 300, height: 10 });
    expect(extentOf(3, "mask")).toEqual({ x: 0, y: 0, width: 256, height: 10 });
    expect(extentOf(4, "mask")).toEqual({ x: 0, y: 0, width: 300, height: 10 });
    expect(extentOf(5, "mask")).toEqual({ x: 3 + 5 + 256, y: 4 + 6, width: 44, height: 10 });
  });

  it("디코드 예산은 아직 넘기지 않은 버퍼에만 걸린다: 레이어 하나 크기의 예산으로 모든 레이어를 넘긴다", async () => {
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2, 3, 4] }, rasterLayer(2, "a", 4, 4), rasterLayer(3, "b", 4, 4), rasterLayer(4, "c", 4, 4)] };
    const limits = { maxDecodedBytes: 4 * 4 * 4 };

    const plain = await importChunkedSqliteDocument(buildClipDocument(spec).bytes, { openSqlite: openNodeSqlite, limits });
    expect(codes(plain.unsupported)).toEqual(["clip-offscreen-limit", "clip-offscreen-limit"]);
    const { result, deliveries } = await importStreaming(spec, { limits });
    expect(deliveries.map((delivery) => delivery.id)).toEqual([4, 3, 2]);
    expect(result.unsupported).toEqual([]);
  });

  it("같은 오프스크린을 함께 쓰는 레이어마다 따로 된 버퍼를 넘기고, 원본은 마지막 레이어에 준다", async () => {
    const spec: FixtureDocumentSpec = {
      layers: [{ id: 1, children: [2, 3, 4] }, rasterLayer(2, "c", 4, 4), rasterLayer(3, "b", 4, 4), rasterLayer(4, "a", 4, 4)],
      afterBuild: (run) => run("UPDATE MipmapInfo SET Offscreen = 3040 WHERE MainId IN (2020, 2030)"),
    };
    const received: Uint8Array[] = [];
    const result = await importChunkedSqliteDocument(buildClipDocument(spec).bytes, {
      openSqlite: openNodeSqlite,
      // 넘겨받은 버퍼를 지워도 다음 레이어가 받는 버퍼는 온전해야 한다(복사본을 원본에서 먼저 만든다).
      pixelSink: (delivery) => {
        received.push(delivery.data.slice());
        delivery.data.fill(0);
      },
      limits: { maxDecodedBytes: 4 * 4 * 4 * 2 },
    });

    expect(received).toHaveLength(3);
    for (const data of received) expect(Array.from(data.subarray(0, 4))).toEqual([...pattern(0, 0)]);
    expect(result.unsupported).toEqual([]);
  });

  it("넘겨받는 함수가 끝나야 다음 레이어를 풀고, 던진 오류는 그대로 전해지며 DB를 닫는다", async () => {
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2, 3] }, rasterLayer(2, "a", 4, 4), rasterLayer(3, "b", 4, 4)] };
    let busy = false;
    const order: number[] = [];
    await importChunkedSqliteDocument(buildClipDocument(spec).bytes, {
      openSqlite: openNodeSqlite,
      pixelSink: async (delivery) => {
        expect(busy).toBe(false);
        busy = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(delivery.id);
        busy = false;
      },
    });
    expect(order).toEqual([3, 2]);

    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const failure = new Error("저장소가 가득 찼다");
    await expect(
      importChunkedSqliteDocument(buildClipDocument(spec).bytes, {
        openSqlite: createNodeSqliteOpener({ log }),
        pixelSink: () => {
          throw failure;
        },
      }),
    ).rejects.toBe(failure);
    expect(log.closed).toBe(true);
  });

  it("넘겨받는 동안 중단하면 aborted로 멈춘다", async () => {
    const controller = new AbortController();
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2, 3] }, rasterLayer(2, "a", 4, 4), rasterLayer(3, "b", 4, 4)] };
    const code = await codeOf(() =>
      importChunkedSqliteDocument(buildClipDocument(spec).bytes, { openSqlite: openNodeSqlite, signal: controller.signal, pixelSink: () => controller.abort() }),
    );
    expect(code).toBe("aborted");
  });

  it("함수가 아니면 options-invalid이고, decodePixels가 false면 아무것도 넘기지 않는다", async () => {
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2] }, rasterLayer(2, "a", 4, 4)] };
    const bad = { openSqlite: openNodeSqlite, pixelSink: "sink" } as unknown as ClipDocumentImportOptions;
    expect(await codeOf(() => importChunkedSqliteDocument(buildClipDocument(spec).bytes, bad))).toBe("options-invalid");
    const { deliveries } = await importStreaming(spec, { decodePixels: false });
    expect(deliveries).toEqual([]);
  });

  it("넘겨받는 가져오기는 작업량 한도를 16 GiB까지 받고, 넘기지 않는 가져오기는 4 GiB까지만 받는다", async () => {
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2] }, rasterLayer(2, "a", 4, 4)] };
    const bytes = buildClipDocument(spec).bytes;
    const above = { maxWorkBytes: CLIP_DOCUMENT_LIMITS.maxWorkBytes + 1 };

    expect(CLIP_STREAMING_MAX_WORK_BYTES).toBe(16 * 1024 ** 3);
    expect(await codeOf(() => importChunkedSqliteDocument(bytes, { openSqlite: openNodeSqlite, limits: above }))).toBe("limit-invalid");
    const { deliveries } = await importStreaming(spec, { limits: above });
    expect(deliveries).toHaveLength(1);
    expect(await codeOf(() => importStreaming(spec, { limits: { maxWorkBytes: CLIP_STREAMING_MAX_WORK_BYTES + 1 } }))).toBe("limit-invalid");
  });
});
