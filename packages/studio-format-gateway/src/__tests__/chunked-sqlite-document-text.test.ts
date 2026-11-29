import { describe, expect, it } from "vitest";

import { buildClipDocument, type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codeOf, codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeLengthPrefixed, encodeTextAttributes, encodeTextRecords, u32le, utf8 } from "../../../../tests/corpus/formats/chunked-sqlite-text-fixtures";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipLayer, type ClipSqliteDatabase, type ClipSqliteOpener, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { readClipTextCells } from "../chunked-sqlite-document-reader";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { CLIP_TEXT_DOCUMENT_LIMITS, CLIP_TEXT_LIMITS, readClipLayerTexts } from "../chunked-sqlite-text";

const TEXT_COLUMNS = ["TextLayerString", "TextLayerAttributes", "TextLayerStringArray", "TextLayerAttributesArray"];
const isTextRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer" && request.columns.some((column) => column.name === "TextLayerString" && column.limit !== undefined);
/** 행 ID를 고르는 위치 조회(`MainId`·`_PW_ID`·`CanvasId`만 읽는다). */
const isLocateRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer" && request.columns[1]?.name === "_PW_ID";
/** 레이어 id로 `Layer`를 묶어 읽은 조회(캔버스로 레이어 행을 읽는 조회는 뺀다)마다 [조건 열, 값 수, 한도]. */
const batchShapes = (log: NodeSqliteCallLog): unknown[][] =>
  log.selects.filter((request) => request.table === "Layer" && request.where !== undefined && request.where.column !== "CanvasId").map((request) => [request.where?.column, request.where?.in.length, request.limit]);
/** `Layer`에 다른 캔버스(CanvasId 2)의 행을 `count`개 넣는다. 행 ID를 `-(from + 1)`부터 음수로 매겨, MainId가 같을 때 이 캔버스의 행보다 앞에 오게 한다. */
const otherCanvasRows = (mainId: number, count: number, from = 0): string =>
  `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count}) INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, TextLayerString) SELECT -(i + ${from}), ${mainId}, 2, 'other', 0, '다른 캔버스' FROM n`;
/** `Layer`의 열 목록에서 행 ID(`_PW_ID`)를 숨겨, 행 ID가 없는 표로 보이게 한다. */
function withoutRowIdColumn(opener: ClipSqliteOpener): ClipSqliteOpener {
  return async (bytes, context) => {
    const db = await opener(bytes, context);
    return {
      tableColumns: async (table) => {
        const columns = await db.tableColumns(table);
        return table === "Layer" && columns !== null ? columns.filter((name) => name !== "_PW_ID") : columns;
      },
      select: (request) => db.select(request),
      close: () => db.close(),
    };
  };
}
const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;

function textLayer(id: number, body: string, overrides: Readonly<Record<string, Uint8Array | null>> = {}): FixtureLayer {
  return { id, name: `text-${id}`, layerType: 0, overrides: { TextLayerString: utf8(body), ...overrides } };
}

describe("importChunkedSqliteDocument: 텍스트 레이어의 글자 묶음", () => {
  it("텍스트·작품 정보 레이어의 묶음을 읽고 다른 종류는 text가 null이다", async () => {
    const result = await importSpec({
      layers: [
        { id: 1, children: [2, 3, 4] },
        textLayer(2, "안녕", {
          TextLayerAttributes: encodeTextAttributes({ fontSizeCentipoints: 1200, bounds: [1, 2, 30, 40], balloonIndex: 1, renderedOffscreenId: 9, font: { name: "가는고딕", postScriptName: "Gothic-Light" } }),
          TextLayerStringArray: encodeLengthPrefixed([utf8("둘째 말풍선")]),
          TextLayerAttributesArray: encodeLengthPrefixed([encodeTextAttributes({ balloonIndex: 2 })]),
        }),
        { id: 3, name: "raster", layerType: 1, raster: { width: 2, height: 2, kind: "rgba", pixelAt: () => [1, 2, 3, 255] } },
        { id: 4, name: "story", layerType: 800, overrides: { TextLayerString: utf8("작품명 1화"), TextLayerStringArray: encodeLengthPrefixed([utf8("작가")]) } },
      ],
    });

    const text = byId(result.layers, 2);
    expect(text.kind).toBe("text");
    expect(text.text?.groups.map((group) => [group.text, group.balloonIndex])).toEqual([
      ["안녕", 1],
      ["둘째 말풍선", 2],
    ]);
    expect(text.text?.groups[0]).toMatchObject({ fontSizePt: 12, bounds: { left: 1, top: 2, right: 30, bottom: 40 }, renderedOffscreenId: 9, fontName: "가는고딕", fontPostScriptName: "Gothic-Light" });
    expect(byId(result.layers, 3).text).toBeNull();
    const story = byId(result.layers, 4);
    expect(story.kind).toBe("story-info");
    expect(story.text?.groups.map((group) => group.text)).toEqual(["작품명 1화", "작가"]);
    expect(result.warnings).toEqual([]);
    expect(codes(result.unsupported).sort()).toEqual(["clip-layer-kind-not-rendered", "clip-layer-kind-unsupported"]);
  });

  it("텍스트 칸은 바이트 한도 + 1로 요청하고, 16개씩 행 ID를 먼저 고른 뒤 고른 행만 읽는다", async () => {
    const ids = Array.from({ length: 20 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec({ layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))] }, { openSqlite: createNodeSqliteOpener({ log }) });

    const requests = log.selects.filter(isTextRequest);
    expect(requests.map((request) => request.where?.in.length)).toEqual([16, 4]);
    expect(requests[0]!.columns.map((column) => [column.name, column.limit])).toEqual([
      ["MainId", undefined],
      ["TextLayerString", CLIP_TEXT_LIMITS.maxStringCellBytes + 1],
      ["TextLayerAttributes", CLIP_TEXT_LIMITS.maxAttributesCellBytes + 1],
      ["TextLayerStringArray", CLIP_TEXT_LIMITS.maxArrayCellBytes + 1],
      ["TextLayerAttributesArray", CLIP_TEXT_LIMITS.maxArrayCellBytes + 1],
      // 돌아온 행이 고른 행인지(MainId·캔버스) 다시 보려고 행 ID와 캔버스도 읽는다.
      ["_PW_ID", undefined],
      ["CanvasId", undefined],
    ]);
    expect(requests.every((request) => request.limit === request.where?.in.length)).toBe(true);
    // 위치 조회는 작은 정수 칸 셋만 레이어당 64행까지 읽고, 칸 조회는 고른 행 ID로 그 수만큼만 읽는다.
    expect(log.selects.filter(isLocateRequest)[0]!.columns.map((column) => column.name)).toEqual(["MainId", "_PW_ID", "CanvasId"]);
    expect(batchShapes(log)).toEqual([
      ["MainId", 16, 1024],
      ["_PW_ID", 16, 16],
      ["MainId", 4, 256],
      ["_PW_ID", 4, 4],
    ]);
    expect(ids.map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.map((id) => `글${id}`));
  });

  it("Layer에 행 ID 열이 없으면 칸을 MainId로 한 번만 묻는다(한도는 레이어 수)", async () => {
    const ids = Array.from({ length: 20 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec({ layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))] }, { openSqlite: withoutRowIdColumn(createNodeSqliteOpener({ log })) });

    expect(log.selects.filter(isTextRequest)[0]!.columns.map((column) => column.name)).toEqual(["MainId", ...TEXT_COLUMNS, "CanvasId"]);
    expect(batchShapes(log)).toEqual([
      ["MainId", 16, 16],
      ["MainId", 4, 4],
    ]);
    expect(ids.map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.map((id) => `글${id}`));
    expect(result.warnings).toEqual([]);
  });

  it("행 ID 열이 없는 표에서 다른 캔버스 행이 한도를 채우면 경계와 그 뒤의 밀려난 레이어만 알린다", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const importWithOtherRowOn = (mainId: number) =>
      importSpec(
        { layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))], afterBuild: (run) => run(otherCanvasRows(mainId, 1)) },
        { openSqlite: withoutRowIdColumn(openNodeSqlite) },
      );
    const crowdedOne = [
      ["clip-layer-rows-crowded", "텍스트 칸: Layer 행을 레이어마다 하나로 집어 오지 못해(되풀이된 MainId·행 ID, 안전 정수가 아닌 행 ID) 레이어 1개의 칸을 읽지 못했다"],
    ];

    // 한도 16에 17행이 걸려 마지막 레이어(17)만 밀려난다. 레이어 2는 다른 캔버스 행을 건너뛰고 제 행을 읽는다.
    const early = await importWithOtherRowOn(2);
    expect(ids.slice(0, 15).map((id) => byId(early.layers, id).text?.groups[0]?.text)).toEqual(ids.slice(0, 15).map((id) => `글${id}`));
    expect(byId(early.layers, 17).text).toBeNull();
    expect(early.warnings.map((issue) => [issue.code, issue.message])).toEqual(crowdedOne);

    // 경계 레이어(17)의 다른 캔버스 행이 한도의 마지막 행이면 제 행은 밀려난다. 경계 id도 행을 다 본 것이 아니므로 알린다.
    const boundary = await importWithOtherRowOn(17);
    expect(ids.slice(0, 15).map((id) => byId(boundary.layers, id).text?.groups[0]?.text)).toEqual(ids.slice(0, 15).map((id) => `글${id}`));
    expect(byId(boundary.layers, 17).text).toBeNull();
    expect(boundary.warnings.map((issue) => [issue.code, issue.message])).toEqual(crowdedOne);
  });

  it("없는 텍스트 열은 요청하지 않고 null로 본다. 네 열이 모두 없으면 조회하지 않고 text는 null이다", async () => {
    const someMissing = await importSpec({
      layers: [{ id: 1, children: [2] }, textLayer(2, "본문만")],
      omitColumns: { Layer: ["TextLayerAttributes", "TextLayerStringArray", "TextLayerAttributesArray"] },
    });
    expect(byId(someMissing.layers, 2).text?.groups).toEqual([expect.objectContaining({ text: "본문만", fontSizePt: null, records: [] })]);

    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const allMissing = await importSpec(
      { layers: [{ id: 1, children: [2] }, { id: 2, name: "story", layerType: 800 }], omitColumns: { Layer: TEXT_COLUMNS } },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );
    expect(byId(allMissing.layers, 2)).toMatchObject({ kind: "story-info", text: null });
    expect(log.selects.some((request) => request.table === "Layer" && request.columns.some((column) => TEXT_COLUMNS.includes(column.name) && column.mode !== "length"))).toBe(false);
  });

  it("작품 정보 레이어의 텍스트 열이 모두 NULL이면 묶음 0개이고, 텍스트 레이어가 없으면 텍스트를 조회하지 않는다", async () => {
    const empty = await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "story", layerType: 800 }] });
    expect(byId(empty.layers, 2).text).toEqual({ groups: [] });

    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "r", layerType: 1 }] }, { openSqlite: createNodeSqliteOpener({ log }) });
    expect(log.selects.filter(isTextRequest)).toEqual([]);
  });

  it("한도 진단은 unsupported의 resource로, 형식 진단은 warnings의 semantic으로 레이어 경로와 함께 간다", async () => {
    const result = await importSpec({
      layers: [
        { id: 1, children: [2, 3] },
        textLayer(2, "가".repeat(CLIP_TEXT_LIMITS.maxGroupCharacters + 1)),
        textLayer(3, "x", { TextLayerAttributes: Uint8Array.of(1, 2, 3) }),
      ],
    });

    expect(byId(result.layers, 2).text?.groups[0]).toMatchObject({ textTruncated: true });
    expect(byId(result.layers, 2).text?.groups[0]?.text).toHaveLength(CLIP_TEXT_LIMITS.maxGroupCharacters);
    expect(result.unsupported.filter((issue) => issue.code === "clip-text-truncated")).toEqual([
      { scope: "resource", code: "clip-text-truncated", message: "묶음 1: 본문이 한도를 넘어 앞부분만 읽었다", path: 'layers[1] (id 2 "text-2")' },
    ]);
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-text-attributes-malformed", message: "묶음 1: 위치 0에 레코드 머리(8바이트)를 읽을 바이트가 모자란다", path: 'layers[0] (id 3 "text-3")' },
    ]);
  });

  it("텍스트를 읽다 판독기가 실패하면 경고만 남기고 나머지 가져오기는 계속한다", async () => {
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isTextRequest(request)) throw new Error("텍스트 칸 읽기 실패");
        return rows;
      },
    });
    const result = await importSpec(
      { layers: [{ id: 1, children: [2, 3] }, textLayer(2, "a"), { id: 3, name: "raster", layerType: 1, raster: { width: 2, height: 2, kind: "rgba", pixelAt: () => [9, 8, 7, 255] } }] },
      { openSqlite: failing },
    );

    expect(byId(result.layers, 2).text).toBeNull();
    expect(byId(result.layers, 3).pixels).not.toBeNull();
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-text-unreadable", message: "텍스트 칸을 끝까지 읽지 못해 남은 레이어의 글자 묶음은 읽지 않았다(text는 null): SQLite 판독기가 실패했다: 텍스트 칸 읽기 실패" },
    ]);
  });

  it("텍스트를 읽는 동안 중단 신호가 서면 경고로 삼키지 않고 aborted로 멈춘다", async () => {
    const controller = new AbortController();
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isTextRequest(request)) {
          controller.abort();
          throw new Error("중단 뒤 실패");
        }
        return rows;
      },
    });

    expect(await codeOf(() => importSpec({ layers: [{ id: 1, children: [2] }, textLayer(2, "a")] }, { openSqlite: opener, signal: controller.signal }))).toBe("aborted");
  });
});

describe("readClipLayerTexts: 문서 전체 한도", () => {
  async function setup(layers: readonly FixtureLayer[]) {
    const built = buildClipDocument({ layers: [{ id: 1, children: layers.map((layer) => layer.id) }, ...layers] });
    const db = await openNodeSqlite(built.databaseBytes, {});
    const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
    return { ctx, unsupported: new ClipIssueList(100), targets: layers.map((layer, index) => ({ index, id: layer.id, path: `p${layer.id}` })), close: () => db.close() };
  }

  it("글자 수가 문서 한도를 넘으면 그 레이어까지만 읽고 한 번 알린다", async () => {
    const { ctx, unsupported, targets, close } = await setup([textLayer(2, "abcd"), textLayer(3, "efgh"), textLayer(4, "ijkl")]);
    try {
      const contents = await readClipLayerTexts(ctx, unsupported, targets, CLIP_TEXT_LIMITS, { maxCharacters: 5, maxRecords: 1000, maxGroups: 1000 });

      expect([...contents.keys()]).toEqual([0, 1]);
      expect(unsupported.toArray()).toEqual([
        {
          scope: "resource",
          code: "clip-text-document-limit",
          message: "문서의 글자 묶음이 한도(글자 5자, 서식 레코드 1000개, 묶음 1000개 가운데 하나)를 넘어 이 레이어까지만 읽었다(뒤의 레이어는 text가 null)",
          path: "p3",
        },
      ]);
    } finally {
      await close();
    }
  });

  it("서식 레코드 수가 문서 한도를 넘어도 같고, 한도와 같으면 끝까지 읽는다", async () => {
    const attributes = encodeTextRecords([
      { id: 45, payload: u32le(1) },
      { id: 50, payload: u32le(2) },
    ]);
    const layers = [textLayer(2, "a", { TextLayerAttributes: attributes }), textLayer(3, "b", { TextLayerAttributes: attributes })];
    const over = await setup(layers);
    try {
      expect((await readClipLayerTexts(over.ctx, over.unsupported, over.targets, CLIP_TEXT_LIMITS, { maxCharacters: 1000, maxRecords: 3, maxGroups: 1000 })).size).toBe(2);
      expect(codes(over.unsupported.toArray())).toEqual(["clip-text-document-limit"]);
    } finally {
      await over.close();
    }
    const exact = await setup(layers);
    try {
      expect((await readClipLayerTexts(exact.ctx, exact.unsupported, exact.targets, CLIP_TEXT_LIMITS, { maxCharacters: 2, maxRecords: 4, maxGroups: 2 })).size).toBe(2);
      expect(exact.unsupported.toArray()).toEqual([]);
    } finally {
      await exact.close();
    }
  });

  it("빈 묶음도 문서의 묶음 수 한도에 들고, 한도와 같으면 끝까지 읽는다", async () => {
    const empties = encodeLengthPrefixed([new Uint8Array(0), new Uint8Array(0)]);
    const layers = [2, 3, 4].map((id) => textLayer(id, "", { TextLayerStringArray: empties, TextLayerAttributesArray: empties }));
    const over = await setup(layers);
    try {
      const contents = await readClipLayerTexts(over.ctx, over.unsupported, over.targets, CLIP_TEXT_LIMITS, { maxCharacters: 1000, maxRecords: 1000, maxGroups: 5 });
      expect([...contents.keys()]).toEqual([0, 1]);
      expect(contents.get(0)?.groups).toHaveLength(3);
      expect(over.unsupported.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-text-document-limit", "p3"]]);
    } finally {
      await over.close();
    }
    const exact = await setup(layers);
    try {
      expect((await readClipLayerTexts(exact.ctx, exact.unsupported, exact.targets, CLIP_TEXT_LIMITS, { maxCharacters: 0, maxRecords: 0, maxGroups: 9 })).size).toBe(3);
      expect(exact.unsupported.toArray()).toEqual([]);
    } finally {
      await exact.close();
    }
    expect(CLIP_TEXT_DOCUMENT_LIMITS).toEqual({ maxCharacters: 4_194_304, maxRecords: 262_144, maxGroups: 262_144 });
  });

  it("문서 한도에 닿으면 다음 묶음(16행 뒤)을 조회하지 않고, 행이 없는 id가 있어도 다음 묶음은 읽는다", async () => {
    const ids = Array.from({ length: 20 }, (_, index) => index + 2);
    const built = buildClipDocument({ layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, "ab"))] });
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const db = await createNodeSqliteOpener({ log })(built.databaseBytes, {});
    try {
      const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
      const targets = ids.map((id, index) => ({ index, id, path: `p${id}` }));
      const stopped = new ClipIssueList(100);
      const contents = await readClipLayerTexts(ctx, stopped, targets, CLIP_TEXT_LIMITS, { maxCharacters: 3, maxRecords: 1000, maxGroups: 1000 });
      expect([...contents.keys()]).toEqual([0, 1]);
      expect(codes(stopped.toArray())).toEqual(["clip-text-document-limit"]);
      expect(log.selects.filter(isTextRequest)).toHaveLength(1);

      log.selects.length = 0;
      const withMissing = await readClipLayerTexts(ctx, new ClipIssueList(100), [{ index: 99, id: 999, path: "x" }, ...targets]);
      expect(withMissing.size).toBe(20);
      // 행이 없는 id(999)는 위치 조회가 한도보다 적게 온 것으로 알 수 있으므로 다시 묻지 않는다: 묶음마다 위치·칸을 한 번씩만 묻는다.
      expect(batchShapes(log)).toEqual([
        ["MainId", 16, 1024],
        ["_PW_ID", 15, 15],
        ["MainId", 5, 320],
        ["_PW_ID", 5, 5],
      ]);
    } finally {
      await db.close();
    }
  });

  it("글꼴 이름도 문서 글자 수에 센다", async () => {
    const font = encodeTextAttributes({ font: { name: "가".repeat(10), postScriptName: "P" } });
    const { ctx, unsupported, targets, close } = await setup([2, 3, 4].map((id) => textLayer(id, "a", { TextLayerAttributes: font })));
    try {
      // 묶음마다 본문 1자 + 글꼴 이름 10자 + PostScript 이름 1자 = 12자. 둘째 레이어에서 15자를 넘는다.
      const contents = await readClipLayerTexts(ctx, unsupported, targets, CLIP_TEXT_LIMITS, { maxCharacters: 15, maxRecords: 1000, maxGroups: 1000 });
      expect([...contents.keys()]).toEqual([0, 1]);
      expect(unsupported.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-text-document-limit", "p3"]]);
    } finally {
      await close();
    }
  });

  it("같은 id의 대상이 둘이면 처음 것의 위치에 넣는다", async () => {
    const { ctx, unsupported, close } = await setup([textLayer(2, "abc")]);
    try {
      const contents = await readClipLayerTexts(ctx, unsupported, [
        { index: 5, id: 2, path: "a" },
        { index: 9, id: 2, path: "b" },
      ]);
      expect([...contents.keys()]).toEqual([5]);
    } finally {
      await close();
    }
  });
});

describe("텍스트 칸 판독의 경계", () => {
  const throwingDb: ClipSqliteDatabase = {
    tableColumns: () => Promise.reject(new Error("불리면 안 된다")),
    select: () => Promise.reject(new Error("불리면 안 된다")),
    close: () => undefined,
  };
  const ctxOf = (db: ClipSqliteDatabase) => ({ db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined });

  it("대상이 없으면 판독기를 부르지 않는다", async () => {
    let rows = 0;
    await readClipTextCells(ctxOf(throwingDb), [], { TextLayerString: 1, TextLayerAttributes: 1, TextLayerStringArray: 1, TextLayerAttributesArray: 1 }, () => {
      rows += 1;
      return true;
    });
    expect(rows).toBe(0);
    expect(await readClipLayerTexts(ctxOf(throwingDb), new ClipIssueList(100), [])).toEqual(new Map());
  });

  it("판독기가 중단(aborted) 오류를 던지면 경고로 삼키지 않고 그대로 던진다", async () => {
    const aborting: ClipSqliteDatabase = {
      tableColumns: () => Promise.resolve(["MainId", "TextLayerString"]),
      select: () => Promise.reject(new ClipDocumentError("중단", "aborted")),
      close: () => undefined,
    };

    await expect(readClipLayerTexts(ctxOf(aborting), new ClipIssueList(100), [{ index: 0, id: 2, path: "p" }])).rejects.toMatchObject({ code: "aborted" });
  });

  it("요청하지 않은 id나 id가 없는 행이 섞여도 건너뛰고 나머지 행을 읽는다. 고른 행을 돌려받지 못한 레이어는 알린다", async () => {
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (!isTextRequest(request) && !isLocateRequest(request)) return rows;
        const rest = Array.from({ length: request.columns.length - 1 }, () => null);
        // 위치 조회에는 섞기만 하고, 칸 조회는 레이어 2의 행만 남긴다(한도를 넘지 않게).
        return isLocateRequest(request) ? [[999n, ...rest], [null, ...rest], ...rows] : [[999n, ...rest], [null, ...rest], ...rows.filter((row) => row[0] === 2n)];
      },
    });
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3, 4] }, textLayer(2, "본문"), textLayer(3, "b"), textLayer(4, "c")] }, { openSqlite: opener });

    expect(byId(result.layers, 2).text?.groups[0]?.text).toBe("본문");
    expect([byId(result.layers, 3).text, byId(result.layers, 4).text]).toEqual([null, null]);
    expect(result.warnings.map((issue) => [issue.code, issue.message])).toEqual([
      ["clip-layer-rows-crowded", "텍스트 칸: Layer 행을 레이어마다 하나로 집어 오지 못해(되풀이된 MainId·행 ID, 안전 정수가 아닌 행 ID) 레이어 2개의 칸을 읽지 못했다"],
    ]);
  });

  it("칸 조회에서 돌아온 행의 MainId나 캔버스가 고른 행과 다르면 받지 않고 알린다", async () => {
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (!isTextRequest(request)) return rows;
        // 레이어 3의 행은 MainId를 4로, 레이어 4의 행은 캔버스를 2로 바꿔 돌려준다(행 ID는 그대로).
        return rows.map((row) => (row[0] === 3n ? [4n, ...row.slice(1)] : row[0] === 4n ? [...row.slice(0, -1), 2n] : row));
      },
    });
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3, 4] }, textLayer(2, "본문"), textLayer(3, "b"), textLayer(4, "c")] }, { openSqlite: opener });

    expect([2, 3, 4].map((id) => byId(result.layers, id).text?.groups[0]?.text ?? null)).toEqual(["본문", null, null]);
    expect(codes(result.warnings)).toEqual(["clip-layer-rows-crowded"]);
    expect(result.warnings[0]!.message).toContain("레이어 2개");
  });

  it("고른 행의 행 ID가 안전 정수가 아니면 다른 행으로 바꿔 읽지 않고 그 레이어만 알린다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, textLayer(2, "본문"), textLayer(3, "셋")],
      afterBuild: (run) => run("UPDATE Layer SET _PW_ID = 1152921504606846976 WHERE MainId = 2"),
    });

    expect([byId(result.layers, 2).text, byId(result.layers, 3).text?.groups[0]?.text]).toEqual([null, "셋"]);
    expect(codes(result.warnings)).toEqual(["clip-layer-rows-crowded"]);
    expect(result.warnings[0]!.message).toContain("레이어 1개");
  });

  it("같은 MainId 행이 있어도 묶음의 다른 레이어를 밀어내지 않고, 레이어 속성을 읽은 처음 행의 칸을 읽는다", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      {
        layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))],
        afterBuild: (run) => run("INSERT INTO Layer (MainId, CanvasId, LayerName, LayerType, LayerFolder, LayerFirstChildIndex, LayerNextIndex, TextLayerString) VALUES (2, 1, 'dup', 0, 0, 0, 0, '복제')"),
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    // 같은 MainId끼리는 rowid 순서로 오므로 레이어 속성(이름)과 칸 모두 처음 행(원래 행)에서 읽는다. 위치 조회 한 번과 칸 조회 한 번이다.
    expect([byId(result.layers, 2).name, byId(result.layers, 2).text?.groups[0]?.text]).toEqual(["text-2", "글2"]);
    expect(ids.slice(1).map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.slice(1).map((id) => `글${id}`));
    expect(batchShapes(log)).toEqual([
      ["MainId", 16, 1024],
      ["_PW_ID", 16, 16],
    ]);
    expect(codes(result.warnings)).toEqual(["clip-layer-duplicate-id"]);
  });

  it("다른 캔버스 행이 붙은 id가 있어도 이 캔버스의 행을 행 ID로 집어 읽는다(위치 조회 한도 안이면 그 id도 읽는다)", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      { layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))], afterBuild: (run) => run(otherCanvasRows(2, 40)) },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect(ids.map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.map((id) => `글${id}`));
    expect(batchShapes(log)).toEqual([
      ["MainId", 16, 1024],
      ["_PW_ID", 16, 16],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("다른 캔버스 행이 위치 조회 한도를 채운 id 하나는 그 id만 알리고, 경계보다 큰 id를 다시 찾아 나머지를 읽는다", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      { layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))], afterBuild: (run) => run(otherCanvasRows(2, 1100)) },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect(ids.slice(1).map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.slice(1).map((id) => `글${id}`));
    expect(byId(result.layers, 2).text).toBeNull();
    // 첫 위치 조회(한도 1024)는 레이어 2의 다른 캔버스 행만 받는다. 경계(2)보다 큰 id 15개만 다시 찾고, 칸은 고른 15행만 읽는다.
    expect(batchShapes(log)).toEqual([
      ["MainId", 16, 1024],
      ["MainId", 15, 960],
      ["_PW_ID", 15, 15],
    ]);
    expect(result.warnings.map((issue) => [issue.code, issue.message])).toEqual([
      ["clip-layer-rows-crowded", "텍스트 칸: Layer 행을 레이어마다 하나로 집어 오지 못해(되풀이된 MainId·행 ID, 안전 정수가 아닌 행 ID) 레이어 1개의 칸을 읽지 못했다"],
    ]);
  });

  it("위치 조회는 두 번까지만 묻고, 두 번 모두 한도가 차면 남은 레이어를 읽지 않고 그 수를 알린다", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      {
        layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))],
        afterBuild: (run) => {
          run(otherCanvasRows(2, 1100));
          run(otherCanvasRows(3, 1100, 1100));
        },
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect(ids.map((id) => byId(result.layers, id).text)).toEqual(ids.map(() => null));
    // 둘째 위치 조회(경계 2보다 큰 id 15개, 한도 960)도 레이어 3의 다른 캔버스 행으로 찬다. 고른 행이 없어 칸 조회는 하지 않는다.
    expect(batchShapes(log)).toEqual([
      ["MainId", 16, 1024],
      ["MainId", 15, 960],
    ]);
    expect(result.warnings.map((issue) => [issue.code, issue.message])).toEqual([
      ["clip-layer-rows-crowded", "텍스트 칸: Layer 행을 레이어마다 하나로 집어 오지 못해(되풀이된 MainId·행 ID, 안전 정수가 아닌 행 ID) 레이어 16개의 칸을 읽지 못했다"],
    ]);
  });

  it("다른 캔버스의 같은 MainId 행은 그 레이어의 칸으로 읽지 않는다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2] }, textLayer(2, "이 캔버스의 글")],
      // 다른 캔버스(CanvasId 2)의 행을 행 ID -1로 넣어, MainId 순서가 같을 때 이 캔버스의 행보다 먼저 오게 한다.
      afterBuild: (run) => {
        run("INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, TextLayerString) VALUES (-1, 2, 2, 'other', 0, ?)", utf8("다른 캔버스의 글"));
      },
    });

    expect(byId(result.layers, 2).text?.groups.map((group) => group.text)).toEqual(["이 캔버스의 글"]);
    expect(result.warnings).toEqual([]);
  });

  it("문서 한도에 닿으면 레이어 배열 순서로 그 레이어까지만 읽는다(묶음 안의 MainId 순서와 상관없다)", async () => {
    const built = buildClipDocument({ layers: [{ id: 1, children: [3, 4, 5] }, textLayer(3, "ab"), textLayer(4, "ab"), textLayer(5, "ab")] });
    const db = await openNodeSqlite(built.databaseBytes, {});
    try {
      const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
      const unsupported = new ClipIssueList(100);
      const targets = [
        { index: 0, id: 5, path: "p5" },
        { index: 1, id: 3, path: "p3" },
        { index: 2, id: 4, path: "p4" },
      ];
      const contents = await readClipLayerTexts(ctx, unsupported, targets, CLIP_TEXT_LIMITS, { maxCharacters: 3, maxRecords: 1000, maxGroups: 1000 });
      expect([...contents.keys()]).toEqual([0, 1]);
      expect(unsupported.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-text-document-limit", "p3"]]);
    } finally {
      await db.close();
    }
  });

  it("TEXT로 저장된 빈 본문도 묶음 하나로 읽는다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "story", layerType: 800, overrides: { TextLayerString: "" } }] });

    expect(byId(result.layers, 2).text?.groups.map((group) => group.text)).toEqual([""]);
  });
});
