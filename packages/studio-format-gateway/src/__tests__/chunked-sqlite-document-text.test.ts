import { describe, expect, it } from "vitest";

import { buildClipDocument, type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codeOf, codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeLengthPrefixed, encodeTextAttributes, encodeTextRecords, u32le, utf8 } from "../../../../tests/corpus/formats/chunked-sqlite-text-fixtures";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipLayer, type ClipSqliteDatabase, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { readClipTextCells } from "../chunked-sqlite-document-reader";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { CLIP_TEXT_DOCUMENT_LIMITS, CLIP_TEXT_LIMITS, readClipLayerTexts } from "../chunked-sqlite-text";

const TEXT_COLUMNS = ["TextLayerString", "TextLayerAttributes", "TextLayerStringArray", "TextLayerAttributesArray"];
const isTextRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer" && request.columns.some((column) => column.name === "TextLayerString" && column.limit !== undefined);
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

  it("텍스트 칸은 바이트 한도 + 1로 요청하고 16행씩 묶어 읽는다", async () => {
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
      // 다른 캔버스의 같은 MainId 행을 받지 않도록 캔버스도 읽는다.
      ["CanvasId", undefined],
    ]);
    expect(requests.every((request) => request.limit === request.where?.in.length)).toBe(true);
    expect(ids.map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.map((id) => `글${id}`));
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
      // 행이 없는 id(999)는 한도보다 적게 온 행으로 알 수 있으므로 다시 묻지 않는다: 묶음마다 한 번씩만 묻는다.
      expect(log.selects.filter(isTextRequest).map((request) => request.where?.in.length)).toEqual([16, 5]);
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

  it("요청하지 않은 id나 id가 없는 행이 섞여도 건너뛰고 나머지 행을 읽는다", async () => {
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (!isTextRequest(request)) return rows;
        const rest = Array.from({ length: request.columns.length - 1 }, () => null);
        return [[999n, ...rest], [null, ...rest], ...rows.filter((row) => row[0] === 2n)];
      },
    });
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3, 4] }, textLayer(2, "본문"), textLayer(3, "b"), textLayer(4, "c")] }, { openSqlite: opener });

    expect(byId(result.layers, 2).text?.groups[0]?.text).toBe("본문");
  });

  it("같은 MainId 행이 묶음의 한도를 채워도 밀려난 레이어의 칸을 다시 물어 읽는다", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      {
        layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))],
        afterBuild: (run) => run("INSERT INTO Layer (MainId, CanvasId, LayerName, LayerType, LayerFolder, LayerFirstChildIndex, LayerNextIndex, TextLayerString) VALUES (2, 1, 'dup', 0, 0, 0, 0, '복제')"),
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    // 레이어 2는 두 행 가운데 어느 것을 먼저 받는지 SQLite의 정렬에 달려 있다. 밀려났던 17까지 나머지는 모두 제 본문이다.
    expect(["글2", "복제"]).toContain(byId(result.layers, 2).text?.groups[0]?.text);
    expect(ids.slice(1).map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.slice(1).map((id) => `글${id}`));
    expect(log.selects.filter(isTextRequest).map((request) => [...(request.where?.in ?? [])].sort((left, right) => Number(left) - Number(right)))).toEqual([ids, [17]]);
    expect(codes(result.warnings)).toEqual(["clip-layer-duplicate-id"]);
  });

  it("같은 MainId 행이 두 번 물어도 한도를 채우면 더 묻지 않고, 칸을 읽지 못한 레이어 수를 알린다", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      {
        layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))],
        // 레이어 2와 3의 행을 40번씩 그대로 되풀이한다(행 ID만 새로). 첫 조회(한도 16)는 2만 받는다. 경계(2)보다 큰 id 15개를 다시 묻는
        // 둘째 조회도 3만 받는다(텍스트 칸 조회는 16행을 넘지 않는다).
        afterBuild: (run) => {
          for (const [id, copies] of [[2, 40], [3, 40]] as const) {
            run(`CREATE TEMP TABLE copy${id} AS SELECT * FROM Layer WHERE MainId = ${id} LIMIT 1`);
            run(`UPDATE copy${id} SET _PW_ID = NULL`);
            for (let copy = 0; copy < copies; copy += 1) run(`INSERT INTO Layer SELECT * FROM copy${id}`);
          }
        },
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect(log.selects.filter(isTextRequest).map((request) => [request.where?.in.length, request.limit])).toEqual([
      [16, 16],
      [15, 16],
    ]);
    expect([byId(result.layers, 2).text?.groups[0]?.text, byId(result.layers, 3).text?.groups[0]?.text]).toEqual(["글2", "글3"]);
    expect(ids.slice(2).map((id) => byId(result.layers, id).text)).toEqual(ids.slice(2).map(() => null));
    expect(result.warnings.filter((issue) => issue.code === "clip-layer-rows-crowded")).toEqual([
      { scope: "semantic", code: "clip-layer-rows-crowded", message: "텍스트 칸: MainId가 되풀이된 Layer 행이 조회 한도를 채워 레이어 14개의 칸을 읽지 못했다" },
    ]);
  });

  it("다른 캔버스 행이 많이 붙은 id 하나가 묶음의 다른 레이어를 밀어내지 못한다(그 id만 알린다)", async () => {
    const ids = Array.from({ length: 16 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      {
        layers: [{ id: 1, children: ids }, ...ids.map((id) => textLayer(id, `글${id}`))],
        // 레이어 2에만 다른 캔버스 행 40개를 행 ID 음수로 넣어, MainId가 같을 때 이 캔버스의 행보다 앞에 오게 한다.
        afterBuild: (run) => {
          for (let copy = 1; copy <= 40; copy += 1) run("INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, TextLayerString) VALUES (?, 2, 2, 'other', 0, ?)", -copy, utf8("다른 캔버스"));
        },
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect(ids.slice(1).map((id) => byId(result.layers, id).text?.groups[0]?.text)).toEqual(ids.slice(1).map((id) => `글${id}`));
    expect(byId(result.layers, 2).text).toBeNull();
    // 첫 조회는 레이어 2의 다른 캔버스 행만 받는다. 경계(2)보다 큰 id 15개와 경계 id 하나를 따로 다시 묻는다.
    expect(log.selects.filter(isTextRequest).map((request) => [request.where?.in.length, request.limit])).toEqual([
      [16, 16],
      [15, 16],
      [1, 16],
    ]);
    expect(result.warnings.map((issue) => [issue.code, issue.message])).toEqual([
      ["clip-layer-rows-crowded", "텍스트 칸: MainId가 되풀이된 Layer 행이 조회 한도를 채워 레이어 1개의 칸을 읽지 못했다"],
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
