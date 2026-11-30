import { describe, expect, it } from "vitest";

import { buildClipDocument, type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_ADJUSTMENT_DOCUMENT_MAX_BYTES, CLIP_ADJUSTMENT_INFO_MAX_BYTES, parseClipAdjustmentInfo, readClipLayerAdjustments } from "../chunked-sqlite-adjustment";
import { CLIP_BY_DESIGN_UNSUPPORTED_CODES, CLIP_DOCUMENT_LIMITS, type ClipLayer, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { ClipIssueList } from "../chunked-sqlite-issues";

/** `u32 BE 종류`, `u32 BE 설정 크기`, 설정 바이트. `size`를 주면 머리의 크기를 그 값으로 적는다(맞지 않는 머리를 만들 때). */
function filterInfo(type: number, settings: readonly number[] = [], size = settings.length): Uint8Array {
  const bytes = new Uint8Array(8 + settings.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, type, false);
  view.setUint32(4, size, false);
  bytes.set(settings, 8);
  return bytes;
}

const adjustmentLayer = (id: number, info: Uint8Array | string | null): FixtureLayer => ({ id, name: `adj-${id}`, layerType: 4098, overrides: { FilterLayerInfo: info } });
const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;
const isAdjustmentRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer" && request.columns.some((column) => column.name === "FilterLayerInfo" && column.mode === undefined);

describe("parseClipAdjustmentInfo", () => {
  it("머리의 종류 번호 1~9를 종류로 읽고 설정 바이트의 사본을 돌려준다", () => {
    const kinds = Array.from({ length: 9 }, (_, index) => parseClipAdjustmentInfo(filterInfo(index + 1)).adjustment?.kind);
    expect(kinds).toEqual(["brightness-contrast", "levels", "tone-curve", "hue-saturation-value", "color-balance", "invert", "posterize", "threshold", "gradient-map"]);

    const input = filterInfo(1, [0, 0, 0, 10, 255, 255, 255, 236]);
    const parsed = parseClipAdjustmentInfo(input);
    expect(parsed).toEqual({ adjustment: { typeCode: 1, kind: "brightness-contrast", settings: Uint8Array.of(0, 0, 0, 10, 255, 255, 255, 236) }, issue: null });
    input[8] = 99;
    expect(parsed.adjustment!.settings![0]).toBe(0);
  });

  it("모르는 종류 번호는 종류 없이 번호와 설정을 싣고 알린다", () => {
    expect(parseClipAdjustmentInfo(filterInfo(10, [1, 2, 3, 4]))).toEqual({
      adjustment: { typeCode: 10, kind: null, settings: Uint8Array.of(1, 2, 3, 4) },
      issue: { code: "clip-adjustment-kind-unknown", message: "색조 보정 종류 번호 10는 명세에 없다(설정 바이트는 그대로 싣는다)", resource: false },
    });
    expect(parseClipAdjustmentInfo(filterInfo(0xffff_ffff)).adjustment).toEqual({ typeCode: 0xffff_ffff, kind: null, settings: new Uint8Array(0) });
  });

  it("없거나 BLOB이 아니거나 머리보다 짧으면 adjustment는 null이다", () => {
    expect(parseClipAdjustmentInfo(null)).toEqual({ adjustment: null, issue: { code: "clip-adjustment-info-missing", message: "색조 보정 레이어에 FilterLayerInfo가 없어 보정 종류를 모른다", resource: false } });
    for (const cell of ["", 6, 6n]) expect(parseClipAdjustmentInfo(cell).issue).toEqual({ code: "clip-adjustment-info-invalid", message: "FilterLayerInfo가 BLOB이 아니라서 읽지 않았다", resource: false });
    expect(parseClipAdjustmentInfo(Uint8Array.of(0, 0, 0, 6, 0, 0, 0))).toEqual({
      adjustment: null,
      issue: { code: "clip-adjustment-info-invalid", message: "FilterLayerInfo가 머리(8바이트)보다 짧다(7바이트)", resource: false },
    });
  });

  it("머리의 설정 크기가 BLOB 길이와 맞지 않으면 종류만 싣고 설정은 null이다", () => {
    for (const info of [filterInfo(3, [1, 2, 3, 4], 8), filterInfo(3, [1, 2, 3, 4], 0)]) {
      const parsed = parseClipAdjustmentInfo(info);
      expect(parsed.adjustment).toEqual({ typeCode: 3, kind: "tone-curve", settings: null });
      expect(parsed.issue).toMatchObject({ code: "clip-adjustment-info-invalid", resource: false });
    }
    expect(parseClipAdjustmentInfo(filterInfo(3, [1, 2, 3, 4], 8)).issue!.message).toBe(
      "FilterLayerInfo 머리의 설정 크기(8바이트)가 BLOB 길이(12바이트)에서 머리를 뺀 값과 맞지 않아 설정 바이트를 읽지 않았다",
    );
  });

  it("한도까지는 설정을 싣고, 한도를 넘으면(판독기가 한도 + 1바이트까지 준다) 종류만 싣고 한도 진단을 낸다", () => {
    const exact = filterInfo(9, new Array<number>(CLIP_ADJUSTMENT_INFO_MAX_BYTES - 8).fill(7));
    expect(parseClipAdjustmentInfo(exact).adjustment!.settings).toHaveLength(CLIP_ADJUSTMENT_INFO_MAX_BYTES - 8);
    expect(parseClipAdjustmentInfo(exact).issue).toBeNull();
    const over = filterInfo(9, new Array<number>(CLIP_ADJUSTMENT_INFO_MAX_BYTES - 7).fill(7));
    expect(parseClipAdjustmentInfo(over)).toEqual({
      adjustment: { typeCode: 9, kind: "gradient-map", settings: null },
      issue: { code: "clip-adjustment-info-too-large", message: `FilterLayerInfo가 한도 ${CLIP_ADJUSTMENT_INFO_MAX_BYTES}바이트를 넘어 설정 바이트를 읽지 않았다`, resource: true },
    });
  });
});

describe("importChunkedSqliteDocument: 색조 보정 레이어의 설정", () => {
  it("보정 레이어는 종류와 설정 바이트를 싣고, 다른 레이어의 adjustment는 null이다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, adjustmentLayer(2, filterInfo(8, [0, 0, 0, 128])), { id: 3, name: "raster", layerType: 1 }],
    });

    expect(byId(result.layers, 2)).toMatchObject({ kind: "adjustment", adjustment: { typeCode: 8, kind: "threshold", settings: Uint8Array.of(0, 0, 0, 128) } });
    expect(byId(result.layers, 3).adjustment).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(result.unsupported.map((issue) => [issue.code, issue.message])).toContainEqual([
      "clip-layer-adjustment-not-applied",
      "색조 보정 레이어: 보정을 적용하지 않으며 픽셀도 읽지 않는다(종류와 설정 바이트는 adjustment)",
    ]);
  });

  it("설정 칸은 레이어 행에서 16개씩 한도 + 1바이트로 다시 읽고 TEXT는 옮기지 않는다", async () => {
    const ids = Array.from({ length: 20 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec({ layers: [{ id: 1, children: ids }, ...ids.map((id) => adjustmentLayer(id, filterInfo(6)))] }, { openSqlite: createNodeSqliteOpener({ log }) });

    const requests = log.selects.filter(isAdjustmentRequest);
    expect(requests.map((request) => [request.where?.column, request.where?.in.length, request.limit])).toEqual([
      ["_PW_ID", 16, 16],
      ["_PW_ID", 4, 4],
    ]);
    expect(requests[0]!.columns[1]).toEqual({ name: "FilterLayerInfo", limit: CLIP_ADJUSTMENT_INFO_MAX_BYTES + 1, textLimit: 0 });
    expect(ids.map((id) => byId(result.layers, id).adjustment?.kind)).toEqual(ids.map(() => "invert"));
  });

  it("설정이 없거나 TEXT거나 맞지 않으면 알리고, 열이 없는 표에서는 보정 레이어마다 없다고 알린다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3, 4] }, adjustmentLayer(2, null), adjustmentLayer(3, "설정"), adjustmentLayer(4, filterInfo(2, [1, 2, 3, 4], 2))],
    });
    expect([2, 3, 4].map((id) => byId(result.layers, id).adjustment)).toEqual([null, null, { typeCode: 2, kind: "levels", settings: null }]);
    // 결과 배열은 위쪽 레이어가 먼저라서 레이어 4·3·2의 차례로 읽고 알린다.
    expect(codes(result.warnings)).toEqual(["clip-adjustment-info-invalid", "clip-adjustment-info-invalid", "clip-adjustment-info-missing"]);
    expect(result.warnings.map((issue) => issue.path)).toEqual([4, 3, 2].map((id, index) => `layers[${index}] (id ${id} "adj-${id}")`));

    const noColumn = await importSpec({ layers: [{ id: 1, children: [2, 3] }, adjustmentLayer(2, null), adjustmentLayer(3, null)], omitColumns: { Layer: ["FilterLayerInfo"] } });
    expect(codes(noColumn.warnings)).toEqual(["clip-adjustment-info-missing", "clip-adjustment-info-missing"]);
  });

  it("한도를 넘는 설정은 종류만 싣고 unsupported의 resource로 알린다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, adjustmentLayer(2, filterInfo(3, new Array<number>(CLIP_ADJUSTMENT_INFO_MAX_BYTES).fill(1)))] });

    expect(byId(result.layers, 2).adjustment).toEqual({ typeCode: 3, kind: "tone-curve", settings: null });
    expect(result.unsupported.filter((issue) => issue.code === "clip-adjustment-info-too-large").map((issue) => issue.scope)).toEqual(["resource"]);
    expect(result.warnings).toEqual([]);
  });

  it("설정을 읽다 판독기가 실패하면 경고만 남기고 나머지 가져오기는 계속한다", async () => {
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isAdjustmentRequest(request)) throw new Error("설정 읽기 실패");
        return rows;
      },
    });
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3] }, adjustmentLayer(2, filterInfo(6)), { id: 3, name: "raster", layerType: 1 }] }, { openSqlite: failing });

    expect(byId(result.layers, 2).adjustment).toBeNull();
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-adjustment-unreadable", message: "색조 보정 설정을 끝까지 읽지 못해 남은 레이어의 adjustment는 null이다: SQLite 판독기가 실패했다: 설정 읽기 실패" },
    ]);
  });
});

describe("readClipLayerAdjustments: 문서 전체 한도", () => {
  async function adjustmentsWithin(documentMaxBytes: number) {
    const layers = [adjustmentLayer(2, filterInfo(1, [1, 2, 3, 4])), adjustmentLayer(3, filterInfo(1, [5, 6, 7, 8])), adjustmentLayer(4, filterInfo(6)), adjustmentLayer(5, filterInfo(1, [9]))];
    const built = buildClipDocument({ layers: [{ id: 1, children: layers.map((layer) => layer.id) }, ...layers] });
    const db = await openNodeSqlite(built.databaseBytes, {});
    try {
      const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
      const unsupported = new ClipIssueList(100);
      const targets = layers.map((layer, index) => ({ index, id: layer.id, path: `p${layer.id}` }));
      const adjustments = await readClipLayerAdjustments(ctx, unsupported, targets, documentMaxBytes);
      return { results: targets.map((target) => adjustments.get(target.index)), unsupported: unsupported.toArray() };
    } finally {
      await db.close();
    }
  }

  it("설정 바이트의 합이 한도를 넘으면 그 레이어부터 종류만 싣고 한 번 알린다(한도와 같으면 싣는다)", async () => {
    const over = await adjustmentsWithin(6);
    expect(over.results.map((adjustment) => [adjustment?.kind, adjustment?.settings ?? null])).toEqual([
      ["brightness-contrast", Uint8Array.of(1, 2, 3, 4)],
      ["brightness-contrast", null],
      ["invert", null],
      ["brightness-contrast", null],
    ]);
    expect(over.unsupported).toEqual([
      { scope: "resource", code: "clip-adjustment-document-limit", message: "문서의 색조 보정 설정 바이트가 한도 6바이트를 넘어 이 레이어부터 설정 없이 종류만 싣는다", path: "p3" },
    ]);

    const exact = await adjustmentsWithin(8);
    expect(exact.results.map((adjustment) => adjustment?.settings?.byteLength ?? null)).toEqual([4, 4, 0, null]);
    expect(exact.unsupported.map((issue) => issue.path)).toEqual(["p5"]);
    expect(CLIP_ADJUSTMENT_DOCUMENT_MAX_BYTES).toBe(16 * 1024 * 1024);
  });
});

describe("importChunkedSqliteDocument: 레이어 효과", () => {
  it("LayerEffectAttached가 1인 레이어만 effectsAttached이고 효과를 적용하지 않았다고 알린다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3, 4] }, { id: 2, name: "edge", layerType: 1 }, { id: 3, name: "two", layerType: 1 }, { id: 4, name: "none", layerType: 1 }],
      afterBuild: (run) => {
        // S1 스키마 목록에서 이 열은 선언된 형식이 없다(未登録).
        run("ALTER TABLE Layer ADD COLUMN LayerEffectAttached");
        run("UPDATE Layer SET LayerEffectAttached = 1 WHERE MainId = 2");
        run("UPDATE Layer SET LayerEffectAttached = 2 WHERE MainId = 3");
      },
    });

    expect([2, 3, 4].map((id) => byId(result.layers, id).effectsAttached)).toEqual([true, false, false]);
    const effects = result.unsupported.filter((issue) => issue.code === "clip-layer-effect-not-applied");
    // 효과 설정(LayerEffectInfo)이 없어 종류 없이 알린다(설정을 읽는 시험은 chunked-sqlite-effects.test.ts).
    expect(effects.map((issue) => [issue.message, issue.path])).toEqual([["레이어 효과(LayerEffectAttached = 1): 효과를 적용하지 않고 효과 전 픽셀을 싣는다", 'layers[2] (id 2 "edge")']]);
    expect(CLIP_BY_DESIGN_UNSUPPORTED_CODES.has("clip-layer-effect-not-applied")).toBe(true);
    expect(codes(result.warnings)).toEqual(["clip-layer-effect-info-missing"]);
  });

  it("열이 없으면 효과가 없다고 본다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "plain", layerType: 1 }] });

    expect(result.layers[0]!.effectsAttached).toBe(false);
    expect(codes(result.unsupported)).not.toContain("clip-layer-effect-not-applied");
  });
});
