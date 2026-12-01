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
  it("머리의 종류 번호 1~12를 종류로 읽고 설정 바이트의 사본과 종류별 값을 돌려준다", () => {
    const kinds = Array.from({ length: 12 }, (_, index) => parseClipAdjustmentInfo(filterInfo(index + 1)).adjustment?.kind);
    expect(kinds).toEqual([
      "brightness-contrast", "levels", "tone-curve", "hue-saturation-value", "color-balance", "invert",
      "posterize", "threshold", "gradient-map", "texture-map", "grayscale", "binary-trace",
    ]);

    const input = filterInfo(1, [0, 0, 0, 10, 255, 255, 255, 236]);
    const parsed = parseClipAdjustmentInfo(input);
    expect(parsed).toEqual({
      adjustment: { typeCode: 1, kind: "brightness-contrast", settings: Uint8Array.of(0, 0, 0, 10, 255, 255, 255, 236), parameters: { kind: "brightness-contrast", brightness: 10, contrast: -20 } },
      issue: null,
    });
    input[8] = 99;
    expect(parsed.adjustment!.settings![0]).toBe(0);
  });

  it("모르는 종류 번호는 종류 없이 번호와 설정을 싣고 알린다", () => {
    expect(parseClipAdjustmentInfo(filterInfo(13, [1, 2, 3, 4]))).toEqual({
      adjustment: { typeCode: 13, kind: null, settings: Uint8Array.of(1, 2, 3, 4), parameters: null },
      issue: { code: "clip-adjustment-kind-unknown", message: "색조 보정 종류 번호 13는 명세에 없다(설정 바이트는 그대로 싣는다)", resource: false },
    });
    expect(parseClipAdjustmentInfo(filterInfo(0)).adjustment).toEqual({ typeCode: 0, kind: null, settings: new Uint8Array(0), parameters: null });
    expect(parseClipAdjustmentInfo(filterInfo(0xffff_ffff)).adjustment).toEqual({ typeCode: 0xffff_ffff, kind: null, settings: new Uint8Array(0), parameters: null });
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
      expect(parsed.adjustment).toEqual({ typeCode: 3, kind: "tone-curve", settings: null, parameters: null });
      expect(parsed.issue).toMatchObject({ code: "clip-adjustment-info-invalid", resource: false });
    }
    expect(parseClipAdjustmentInfo(filterInfo(3, [1, 2, 3, 4], 8)).issue!.message).toBe(
      "FilterLayerInfo 머리의 설정 크기(8바이트)가 BLOB 길이(12바이트)에서 머리를 뺀 값과 맞지 않아 설정 바이트를 읽지 않았다",
    );
  });

  it("한도까지는 설정을 싣고, 한도를 넘으면(판독기가 한도 + 1바이트까지 준다) 종류만 싣고 한도 진단을 낸다", () => {
    const exact = filterInfo(6, new Array<number>(CLIP_ADJUSTMENT_INFO_MAX_BYTES - 8).fill(7));
    expect(parseClipAdjustmentInfo(exact).adjustment!.settings).toHaveLength(CLIP_ADJUSTMENT_INFO_MAX_BYTES - 8);
    expect(parseClipAdjustmentInfo(exact).issue).toBeNull();
    const over = filterInfo(6, new Array<number>(CLIP_ADJUSTMENT_INFO_MAX_BYTES - 7).fill(7));
    expect(parseClipAdjustmentInfo(over)).toEqual({
      adjustment: { typeCode: 6, kind: "invert", settings: null, parameters: null },
      issue: { code: "clip-adjustment-info-too-large", message: `FilterLayerInfo가 한도 ${CLIP_ADJUSTMENT_INFO_MAX_BYTES}바이트를 넘어 설정 바이트를 읽지 않았다`, resource: true },
    });
  });
});

describe("importChunkedSqliteDocument: 색조 보정 레이어의 설정", () => {
  it("보정 레이어는 종류와 설정 바이트를 싣고, 다른 레이어의 adjustment는 null이다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, adjustmentLayer(2, filterInfo(8, [0, 0, 0, 128])), { id: 3, name: "raster", layerType: 1 }],
    });

    expect(byId(result.layers, 2)).toMatchObject({
      kind: "adjustment",
      adjustment: { typeCode: 8, kind: "threshold", settings: Uint8Array.of(0, 0, 0, 128), parameters: { kind: "threshold", threshold: 128 } },
    });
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
    expect([2, 3, 4].map((id) => byId(result.layers, id).adjustment)).toEqual([null, null, { typeCode: 2, kind: "levels", settings: null, parameters: null }]);
    // 결과 배열은 위쪽 레이어가 먼저라서 레이어 4·3·2의 차례로 읽고 알린다.
    expect(codes(result.warnings)).toEqual(["clip-adjustment-info-invalid", "clip-adjustment-info-invalid", "clip-adjustment-info-missing"]);
    expect(result.warnings.map((issue) => issue.path)).toEqual([4, 3, 2].map((id, index) => `layers[${index}] (id ${id} "adj-${id}")`));

    const noColumn = await importSpec({ layers: [{ id: 1, children: [2, 3] }, adjustmentLayer(2, null), adjustmentLayer(3, null)], omitColumns: { Layer: ["FilterLayerInfo"] } });
    expect(codes(noColumn.warnings)).toEqual(["clip-adjustment-info-missing", "clip-adjustment-info-missing"]);
  });

  it("한도를 넘는 설정은 종류만 싣고 unsupported의 resource로 알린다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, adjustmentLayer(2, filterInfo(3, new Array<number>(CLIP_ADJUSTMENT_INFO_MAX_BYTES).fill(1)))] });

    expect(byId(result.layers, 2).adjustment).toEqual({ typeCode: 3, kind: "tone-curve", settings: null, parameters: null });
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
    const layers = [
      adjustmentLayer(2, filterInfo(1, [1, 2, 3, 4, 5, 6, 7, 8])),
      adjustmentLayer(3, filterInfo(1, [5, 6, 7, 8, 9, 10, 11, 12])),
      adjustmentLayer(4, filterInfo(6)),
      adjustmentLayer(5, filterInfo(1, [9])),
    ];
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
    const over = await adjustmentsWithin(10);
    expect(over.results.map((adjustment) => [adjustment?.kind, adjustment?.settings ?? null, adjustment?.parameters ?? null])).toEqual([
      ["brightness-contrast", Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8), { kind: "brightness-contrast", brightness: 0x0102_0304, contrast: 0x0506_0708 }],
      ["brightness-contrast", null, null],
      ["invert", null, null],
      ["brightness-contrast", null, null],
    ]);
    expect(over.unsupported).toEqual([
      { scope: "resource", code: "clip-adjustment-document-limit", message: "문서의 색조 보정 설정 바이트가 한도 10바이트를 넘어 이 레이어부터 설정 없이 종류만 싣는다", path: "p3" },
    ]);

    const exact = await adjustmentsWithin(16);
    expect(exact.results.map((adjustment) => adjustment?.settings?.byteLength ?? null)).toEqual([8, 8, 0, null]);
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

/** `i32`·`u32` BE 값들을 바이트로. */
const be32 = (...values: number[]): number[] => values.flatMap((value) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
const be16 = (...values: number[]): number[] => values.flatMap((value) => [(value >>> 8) & 0xff, value & 0xff]);
/** 레벨 기록 32개: 0번만 `first`, 나머지는 CSP의 기본값. */
const levelsSettings = (first: readonly number[]): number[] => [...be16(...first), ...Array.from({ length: 31 }, () => be16(0, 0x7fff, 0xffff, 0, 0xffff)).flat()];
/** 톤 커브 기록 32개(130바이트씩): `curves[i]`의 점을 앞에서부터 쓰고, 남는 자리는 CSP처럼 아무 값(여기서는 0xAB)으로 채운다. */
function curveSettings(curves: ReadonlyMap<number, readonly (readonly [number, number])[]>, count?: (slot: number) => number): number[] {
  const out: number[] = [];
  for (let slot = 0; slot < 32; slot += 1) {
    const points = curves.get(slot) ?? [[0, 0], [0xffff, 0xffff]];
    out.push(...be16(count?.(slot) ?? points.length));
    for (let index = 0; index < 32; index += 1) {
      const point = points[index];
      out.push(...(point === undefined ? [0xab, 0xab, 0xab, 0xab] : be16(point[0], point[1])));
    }
  }
  return out;
}
const parametersOf = (type: number, settings: readonly number[]) => parseClipAdjustmentInfo(filterInfo(type, settings));

describe("parseClipAdjustmentInfo: 종류별 설정 값(13차 개정, CSP 5.1.5의 종류별 읽기 함수)", () => {
  it("밝기·대비, 색상·채도·명도, 컬러 밸런스, 포스터화, 2값화를 부호 있는 정수로 읽는다", () => {
    expect(parametersOf(1, be32(-10, 25)).adjustment?.parameters).toEqual({ kind: "brightness-contrast", brightness: -10, contrast: 25 });
    expect(parametersOf(4, be32(0, -40, 33)).adjustment?.parameters).toEqual({ kind: "hue-saturation-value", hue: 0, saturation: -40, value: 33 });
    expect(parametersOf(5, be32(1, 3, -2, 3, 11, 0, 6, 15, -1, 3)).adjustment?.parameters).toEqual({
      kind: "color-balance",
      preserveLuminosity: true,
      shadows: { r: 3, g: -2, b: 3 },
      midtones: { r: 11, g: 0, b: 6 },
      highlights: { r: 15, g: -1, b: 3 },
    });
    expect(parametersOf(5, be32(0, ...new Array(9).fill(0))).adjustment?.parameters).toMatchObject({ preserveLuminosity: false });
    expect(parametersOf(7, be32(4)).adjustment?.parameters).toEqual({ kind: "posterize", levels: 4 });
    expect(parametersOf(8, be32(127)).adjustment?.parameters).toEqual({ kind: "threshold", threshold: 127 });
  });

  it("레벨 보정은 10바이트 기록 32개(입력 검정, 감마점, 입력 흰색, 출력 검정, 출력 흰색)를 u16으로 읽는다", () => {
    const parameters = parametersOf(2, levelsSettings([0x2164, 0xa0e2, 0xffff, 0x0102, 0xfedc])).adjustment?.parameters;
    expect(parameters).toMatchObject({ kind: "levels" });
    if (parameters?.kind !== "levels") throw new Error("레벨이 아니다");
    expect(parameters.channels).toHaveLength(32);
    expect(parameters.channels[0]).toEqual({ inputBlack: 0x2164, gamma: 0xa0e2, inputWhite: 0xffff, outputBlack: 0x0102, outputWhite: 0xfedc });
    expect(parameters.channels[31]).toEqual({ inputBlack: 0, gamma: 0x7fff, inputWhite: 0xffff, outputBlack: 0, outputWhite: 0xffff });
  });

  it("톤 커브는 130바이트 기록 32개에서 점 수만큼만 (입력, 출력) 점을 읽고, 남는 자리의 값은 버린다", () => {
    const curves = new Map<number, readonly (readonly [number, number])[]>([
      [0, [[0, 0], [0x8787, 0x7575], [0xffff, 0xffff]]],
      [3, [[0, 0], [0x6363, 0x5f5f], [0xadad, 0x8e8e], [0xe5e5, 0xbfbf], [0xffff, 0xc5c5]]],
    ]);
    const parameters = parametersOf(3, curveSettings(curves)).adjustment?.parameters;
    if (parameters?.kind !== "tone-curve") throw new Error("톤 커브가 아니다");
    expect(parameters.curves).toHaveLength(32);
    expect(parameters.curves[0]).toEqual([{ x: 0, y: 0 }, { x: 0x8787, y: 0x7575 }, { x: 0xffff, y: 0xffff }]);
    expect(parameters.curves[3]).toEqual([{ x: 0, y: 0 }, { x: 0x6363, y: 0x5f5f }, { x: 0xadad, y: 0x8e8e }, { x: 0xe5e5, y: 0xbfbf }, { x: 0xffff, y: 0xc5c5 }]);
    expect(parameters.curves[1]).toEqual([{ x: 0, y: 0 }, { x: 0xffff, y: 0xffff }]);
    // 점 수가 32면 모든 자리를, 0이면 점 없이 읽는다.
    const full = Array.from({ length: 32 }, (_, index) => [index * 2048, 65_535 - index * 2048] as const);
    const counted = parametersOf(3, curveSettings(new Map([[5, full]]), (slot) => (slot === 7 ? 0 : slot === 5 ? 32 : 2))).adjustment?.parameters;
    if (counted?.kind !== "tone-curve") throw new Error("톤 커브가 아니다");
    expect(counted.curves[5]).toHaveLength(32);
    expect(counted.curves[5]![31]).toEqual({ x: 31 * 2048, y: 65_535 - 31 * 2048 });
    expect(counted.curves[7]).toEqual([]);
  });

  it("그라데이션 맵은 u32 길이와 GradationData를 읽고, 길이 칸이 없거나 0이면 기본 그라데이션(null)이다", () => {
    const data = [...be32(16, 28, 2, 16), ...be32(0, 0, 0, 0xffff_ffff, 0, 0, 0), ...be32(0xffff_ffff, 0xffff_ffff, 0xffff_ffff, 0xffff_ffff, 0, 32_768, 0)];
    expect(parametersOf(9, [...be32(data.length), ...data]).adjustment?.parameters).toEqual({
      kind: "gradient-map",
      gradient: {
        stops: [
          { color: { r: 0, g: 0, b: 0, a: 255 }, colorKind: 0, position: 0, positionRaw: 0, curve: [] },
          { color: { r: 255, g: 255, b: 255, a: 255 }, colorKind: 0, position: 1, positionRaw: 32_768, curve: [] },
        ],
        blendMethod: 0,
        luminanceCorrection: 3,
      },
    });
    expect(parametersOf(9, []).adjustment?.parameters).toEqual({ kind: "gradient-map", gradient: null });
    expect(parametersOf(9, [1, 2, 3]).adjustment?.parameters).toEqual({ kind: "gradient-map", gradient: null });
    expect(parametersOf(9, be32(0)).adjustment?.parameters).toEqual({ kind: "gradient-map", gradient: null });
  });

  it("계조 반전·텍스처 맵·그레이스케일은 값 없이 종류만 싣는다", () => {
    expect(parametersOf(6, []).adjustment).toEqual({ typeCode: 6, kind: "invert", settings: new Uint8Array(0), parameters: { kind: "invert" } });
    expect(parametersOf(10, [1, 2]).adjustment).toMatchObject({ kind: "texture-map", parameters: { kind: "texture-map" } });
    expect(parametersOf(11, []).adjustment).toMatchObject({ kind: "grayscale", parameters: { kind: "grayscale" } });
  });

  it("2값 트레이스는 첫 값, 주선(명도 문턱·색), 색 트레스 선(색상 범위·최소 채도·최소 명도·색)을 읽는다(CSP 내보내기 기본값, 15차 개정)", () => {
    // R1: CSP의 내보내기 기본 설정(주선 검정·명도 150/255 이하, 빨강·파랑·초록 선). 색은 8비트 값을 32비트로 펼쳐 저장한다.
    const line = (hueFrom: number, hueTo: number, r: number, g: number, b: number) => be32(hueFrom, hueTo, 0x60606060, 0x96969696, r, g, b);
    const settings = [
      ...be32(0xd2d2d2d2, 1, 0x96969696, 0, 0, 0, 3),
      ...line(0xe1e1e1e2, 0x1e1e1e1e, 0xffffffff, 0, 0),
      ...line(0x8c8c8c8d, 0xc8c8c8c9, 0, 0, 0xffffffff),
      ...line(0x37373737, 0x73737373, 0, 0xffffffff, 0),
    ];
    const parsed = parametersOf(12, settings);
    expect(parsed.issue).toBeNull();
    const common = { minSaturation: 0x60606060, minValue: 0x96969696 };
    expect(parsed.adjustment?.parameters).toEqual({
      kind: "binary-trace",
      firstValue: 0xd2d2d2d2,
      mainLine: { threshold: 0x96969696, color: { r: 0, g: 0, b: 0 } },
      colorLines: [
        { hueFrom: 0xe1e1e1e2, hueTo: 0x1e1e1e1e, ...common, color: { r: 255, g: 0, b: 0 } },
        { hueFrom: 0x8c8c8c8d, hueTo: 0xc8c8c8c9, ...common, color: { r: 0, g: 0, b: 255 } },
        { hueFrom: 0x37373737, hueTo: 0x73737373, ...common, color: { r: 0, g: 255, b: 0 } },
      ],
    });
  });

  it("2값 트레이스의 주선 칸은 0이 아니면 있다고 읽고, 선이 없으면 빈 목록이며, 남는 바이트는 보지 않는다", () => {
    expect(parametersOf(12, be32(7, 0, 0)).adjustment?.parameters).toEqual({ kind: "binary-trace", firstValue: 7, mainLine: null, colorLines: [] });
    expect(parametersOf(12, [...be32(7, 0, 0), 9]).adjustment?.parameters).toEqual({ kind: "binary-trace", firstValue: 7, mainLine: null, colorLines: [] });
    expect(parametersOf(12, be32(0, 2, 0x12345678, 0x80ffffff, 0x7f000000, 0x01020304, 0)).adjustment?.parameters).toEqual({
      kind: "binary-trace",
      firstValue: 0,
      mainLine: { threshold: 0x12345678, color: { r: 0x80, g: 0x7f, b: 0x01 } },
      colorLines: [],
    });
    // 주선 칸은 i32 전체를 본다(낮은 바이트가 0이어도 있다).
    expect(parametersOf(12, be32(0, 0x10000, 5, 0, 0, 0, 0)).adjustment?.parameters).toMatchObject({ mainLine: { threshold: 5 } });
    expect(parametersOf(12, be32(0, 0, 1, 1, 2, 3, 4, 0x11000000, 0x22000000, 0x33000000)).adjustment?.parameters).toEqual({
      kind: "binary-trace",
      firstValue: 0,
      mainLine: null,
      colorLines: [{ hueFrom: 1, hueTo: 2, minSaturation: 3, minValue: 4, color: { r: 0x11, g: 0x22, b: 0x33 } }],
    });
  });

  it.each([
    [1, be32(1), "설정이 4바이트라서 이 종류가 읽는 8바이트에 모자란다"],
    [2, levelsSettings([0, 0x7fff, 0xffff, 0, 0xffff]).slice(0, 318), "설정이 318바이트라서 이 종류가 읽는 320바이트에 모자란다"],
    [3, curveSettings(new Map()).slice(0, 4159), "설정이 4159바이트라서 이 종류가 읽는 4160바이트에 모자란다"],
    [4, be32(1, 2), "설정이 8바이트라서 이 종류가 읽는 12바이트에 모자란다"],
    [5, be32(...new Array(9).fill(0)), "설정이 36바이트라서 이 종류가 읽는 40바이트에 모자란다"],
    [7, [0, 0, 1], "설정이 3바이트라서 이 종류가 읽는 4바이트에 모자란다"],
    [8, [], "설정이 0바이트라서 이 종류가 읽는 4바이트에 모자란다"],
    [3, curveSettings(new Map(), (slot) => (slot === 2 ? 33 : 2)), "톤 커브 2의 점 수 33가 자리 수 32를 넘는다"],
    [9, be32(9, 0), "그라데이션 맵의 GradationData 길이 9가 남은 4바이트보다 길다"],
    [9, [...be32(4), ...be32(0)], "그라데이션 맵: GradationData가 머리(16바이트)보다 짧다(4바이트)"],
    [12, [0, 0, 0, 1], "설정이 4바이트라서 이 종류가 읽는 8바이트에 모자란다"],
    [12, be32(0, 0), "설정이 8바이트라서 이 종류가 읽는 12바이트에 모자란다"],
    [12, be32(0, 1, 0, 0, 0, 0), "설정이 24바이트라서 이 종류가 읽는 28바이트에 모자란다"],
    [12, be32(0, 0, 2, 1, 2, 3, 4, 5, 6, 7), "설정이 40바이트라서 이 종류가 읽는 68바이트에 모자란다"],
    [12, [...be32(0, 0, 1, 1, 2, 3, 4, 5, 6), 0, 0, 0], "설정이 39바이트라서 이 종류가 읽는 40바이트에 모자란다"],
    [12, be32(0, 0, 0xffffffff), "2값 트레이스의 색 선 수 -1가 음수다"],
  ] as const)("종류 %i의 설정이 모자라거나 모양이 맞지 않으면 설정 바이트는 싣고 값은 null로 두며 알린다", (type, settings, detail) => {
    const parsed = parametersOf(type, settings);
    expect(parsed.adjustment).toMatchObject({ typeCode: type, settings: Uint8Array.from(settings), parameters: null });
    expect(parsed.issue).toEqual({ code: "clip-adjustment-settings-invalid", message: `색조 보정 설정을 종류에 맞게 풀지 못했다(설정 바이트는 그대로 싣는다): ${detail}`, resource: false });
  });

  it("설정이 남아도 앞에서 읽는 만큼만 본다", () => {
    expect(parametersOf(8, [...be32(200), 9, 9, 9]).adjustment?.parameters).toEqual({ kind: "threshold", threshold: 200 });
  });
});
