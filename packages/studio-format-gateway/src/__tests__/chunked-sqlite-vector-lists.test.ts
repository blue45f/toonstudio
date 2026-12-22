import { describe, expect, it } from "vitest";

import { buildClipDocument, fixtureVectorExternalId, type FixtureDocumentSpec, type FixtureVectorList } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog, type NodeSqliteOptions } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipSqliteDatabase, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { clipVectorDataCell, clipVectorListKey, readClipVectorListData, readClipVectorListRows, type ClipVectorListRow } from "../chunked-sqlite-document-reader";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { readClipVectorManagers } from "../chunked-sqlite-layer-cells";
import { CLIP_VECTOR_DOCUMENT_LIMITS, readClipLayerVectors, type ClipVectorDocumentLimits } from "../chunked-sqlite-vector";

import type { ClipVectorContent } from "../chunked-sqlite-document-types";

const CANVAS = 1;
const stroke = (x: number) => ({ points: [{ x, y: x + 1, pressure: 0.5 }, { x: x + 2, y: x + 3 }] });
const fill = (x: number) => ({ kind: "fill" as const, points: [{ x, y: x }, { x: x + 1, y: x }] });
const newLog = (): NodeSqliteCallLog => ({ selects: [], tableColumnCalls: 0, closed: false });
const isVectorListRequest = (request: ClipSqliteSelect): boolean => request.table === "VectorObjectList" && request.columns.some((column) => column.name === "VectorData");
const limitsOf = (limits: Partial<ClipVectorDocumentLimits>): ClipVectorDocumentLimits => ({ ...CLIP_VECTOR_DOCUMENT_LIMITS, ...limits });
const contextOf = (db: ClipSqliteDatabase) => ({ db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined });
/** 결과의 목록마다 [목록 번호, 역할, 객체 수, 점 수, truncated]. */
const summary = (contents: Iterable<ClipVectorContent>): unknown[][] =>
  [...contents].flatMap((content) => content.lists.map((list) => [list.id, list.role, list.objects.length, list.pointCount, list.truncated]));

/** 레이어 a(2)에 획 21·채움 22, 레이어 b(3)에 획 31이 있는 문서. */
const spec: FixtureDocumentSpec = {
  layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 0 }, { id: 3, name: "b", layerType: 0 }],
  vectorLists: [
    { id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1)]) },
    { id: 22, layerId: 2, role: "fill", data: encodeVectorData([fill(2)]) },
    { id: 31, layerId: 3, role: "stroke", data: encodeVectorData([stroke(3)]) },
  ],
};
const targets = [
  { index: 0, id: 2, path: "a" },
  { index: 1, id: 3, path: "b" },
];

interface Env {
  readonly ctx: ReturnType<typeof contextOf>;
  readonly unsupported: ClipIssueList;
  readonly lookup: (externalId: string) => { readonly kind: "found"; readonly data: Uint8Array } | { readonly kind: "absent" };
}

/** 문서를 만들어 DB를 열고 `run`을 부른 뒤 닫는다. `lookup`은 픽스처가 만든 외부 ID로 목록 데이터를 찾는다. */
async function withDocument<T>(document: FixtureDocumentSpec, run: (env: Env) => Promise<T>, options: NodeSqliteOptions = {}): Promise<T> {
  const db = await createNodeSqliteOpener(options)(buildClipDocument(document).databaseBytes, {});
  const datas = new Map<string, Uint8Array>();
  for (const list of document.vectorLists ?? []) if (list.data !== undefined) datas.set(list.externalId ?? fixtureVectorExternalId(list.id), list.data);
  try {
    return await run({
      ctx: contextOf(db),
      unsupported: new ClipIssueList(100),
      lookup: (externalId) => {
        const data = datas.get(externalId);
        return data === undefined ? { kind: "absent" } : { kind: "found", data };
      },
    });
  } finally {
    await db.close();
  }
}

describe("readClipLayerVectors: 문서 전체 한도", () => {
  it("점 수가 문서 한도를 넘으면 그 객체부터 읽지 않고 뒤의 목록은 비운다(한도와 같으면 끝까지 읽는다)", async () => {
    await withDocument(spec, async ({ ctx, unsupported, lookup }) => {
      const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxPoints: 3 }) });
      expect(summary(contents.values())).toEqual([
        [21, "stroke", 1, 2, false],
        [22, "fill", 0, 0, true],
        [31, "stroke", 0, 0, true],
      ]);
      expect(unsupported.toArray()).toEqual([
        { scope: "resource", code: "clip-vector-point-budget-exceeded", message: "객체 1(위치 0): 점 수가 문서 한도를 넘어 이 객체부터 읽지 않았다", path: "a 채움 목록 22" },
      ]);
    });
    await withDocument(spec, async ({ ctx, unsupported, lookup }) => {
      const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxLists: 3, maxObjects: 3, maxPoints: 6 }) });
      expect(summary(contents.values()).map((row) => row[3])).toEqual([2, 2, 2]);
      expect(unsupported.toArray()).toEqual([]);
    });
  });

  it("객체 수가 문서 한도를 넘으면 그 객체부터 읽지 않고 뒤의 목록은 비운다(점 없는 객체도 센다)", async () => {
    const pointless = encodeVectorData([{ points: [] }, { points: [] }]);
    await withDocument({ ...spec, vectorLists: [{ ...spec.vectorLists![0]!, data: pointless }, ...spec.vectorLists!.slice(1)] }, async ({ ctx, unsupported, lookup }) => {
      const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxObjects: 1 }) });
      expect(summary(contents.values())).toEqual([
        [21, "stroke", 1, 0, true],
        [22, "fill", 0, 0, true],
        [31, "stroke", 0, 0, true],
      ]);
      expect(unsupported.toArray()).toEqual([
        { scope: "resource", code: "clip-vector-object-budget-exceeded", message: "객체 2(위치 88): 객체 수가 문서 한도를 넘어 이 객체부터 읽지 않았다", path: "a 획 목록 21" },
      ]);
    });
    // 앞 목록이 쓴 몫을 뺀 나머지만 뒤 목록에 준다.
    const two = encodeVectorData([fill(2), fill(3)]);
    await withDocument({ ...spec, vectorLists: [spec.vectorLists![0]!, { ...spec.vectorLists![1]!, data: two }, spec.vectorLists![2]!] }, async ({ ctx, unsupported, lookup }) => {
      const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxObjects: 2 }) });
      expect(summary(contents.values())).toEqual([
        [21, "stroke", 1, 2, false],
        [22, "fill", 1, 2, true],
        [31, "stroke", 0, 0, true],
      ]);
      expect(unsupported.toArray().map((issue) => [issue.code, issue.message, issue.path])).toEqual([
        ["clip-vector-object-budget-exceeded", "객체 2(위치 252): 객체 수가 문서 한도를 넘어 이 객체부터 읽지 않았다", "a 채움 목록 22"],
      ]);
    });
  });

  it("몫이 바닥난 뒤의 목록은 한 레이어에 여럿이면 모두 비우되, 저장된 데이터가 없는 목록과 이미 푼 블록을 가리키는 목록은 그대로 읽는다", async () => {
    const shared = "extrnlid" + "cd".repeat(16);
    const data = encodeVectorData([stroke(1), stroke(2)]);
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, role: "stroke", data, externalId: shared },
      { id: 22, layerId: 2, role: "fill", vectorDataCell: null },
      // 같은 블록이지만 말풍선으로는 아직 풀지 않았으므로 몫이 든다.
      { id: 23, layerId: 2, role: "balloon", externalId: shared },
      { id: 31, layerId: 3, role: "stroke", externalId: shared },
      { id: 32, layerId: 3, role: "fill", data: encodeVectorData([fill(4)]) },
      { id: 33, layerId: 3, role: "balloon" },
    ];
    await withDocument({ layers: spec.layers, vectorLists: lists }, async ({ ctx, unsupported, lookup }) => {
      const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxObjects: 1 }) });
      expect(summary(contents.values())).toEqual([
        [21, "stroke", 1, 2, true],
        [22, "fill", 0, 0, false],
        [23, "balloon", 0, 0, true],
        [31, "stroke", 1, 2, true],
        [32, "fill", 0, 0, true],
        [33, "balloon", 0, 0, false],
      ]);
      expect(codes(unsupported.toArray())).toEqual(["clip-vector-object-budget-exceeded"]);
      expect(ctx.warnings.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-vector-external-absent", "b 말풍선 목록 33"]]);
    });
  });

  it("목록 행이 문서 한도를 넘으면 찾지 못한 목록이 있는 레이어만 listsTruncated로 알린다", async () => {
    const read = (maxLists: number, wanted = targets) =>
      withDocument(spec, async ({ ctx, unsupported, lookup }) => {
        const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, wanted, lookup, { documentLimits: limitsOf({ maxLists }) });
        expect(ctx.warnings.toArray()).toEqual([]);
        return { ids: [...contents.values()].map((content) => [content.lists.map((list) => list.id), content.listsTruncated]), issues: unsupported.toArray() };
      });

    // 요청은 한도 + 1행이다. 그만큼 왔으면 이미 받은 행은 쓰고, 받지 못한 목록만 알 수 없다고 본다(목록이 없는 레이어와 구별된다).
    expect(await read(1)).toEqual({
      ids: [
        [[21, 22], false],
        [[], true],
      ],
      issues: [{ scope: "resource", code: "clip-vector-document-limit", message: "VectorObjectList 행이 1개를 넘어 찾지 못한 벡터 목록이 있다(레이어 1개는 listsTruncated)" }],
    });
    expect(await read(0)).toEqual({
      ids: [
        [[21], true],
        [[], true],
      ],
      issues: [{ scope: "resource", code: "clip-vector-document-limit", message: "VectorObjectList 행이 0개를 넘어 찾지 못한 벡터 목록이 있다(레이어 2개는 listsTruncated)" }],
    });
    for (const maxLists of [2, 3]) {
      expect(await read(maxLists)).toEqual({
        ids: [
          [[21, 22], false],
          [[31], false],
        ],
        issues: [],
      });
    }
  });

  it("관리자가 없는 대상이 앞에 있어도 뒤의 대상을 읽고, 같은 id의 대상은 처음 것만 쓴다", async () => {
    await withDocument(spec, async ({ ctx, unsupported, lookup }) => {
      const repeated = [{ index: 0, id: 99, path: "x" }, { index: 1, id: 2, path: "a" }, { index: 2, id: 2, path: "a2" }];
      const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, repeated, lookup);
      expect([...contents.keys()]).toEqual([1]);
    });
  });

  it("같은 종류로 같은 외부 블록을 가리키는 목록은 한 번만 풀어 결과를 함께 쓰고 몫도 한 번만 쓴다(외부 ID의 대소문자는 가리지 않는다)", async () => {
    const shared = "extrnlid" + "ab".repeat(16);
    const own = fixtureVectorExternalId(32);
    const data = encodeVectorData([stroke(1)]);
    const ownData = encodeVectorData([fill(5)]);
    const layers = [{ id: 1, children: [2, 3, 4] }, { id: 2, name: "a", layerType: 0 }, { id: 3, name: "b", layerType: 0 }, { id: 4, name: "c", layerType: 0 }];
    const three = [...targets, { index: 2, id: 4, path: "c" }];
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, role: "stroke", data, externalId: shared },
      { id: 31, layerId: 3, role: "stroke", externalId: shared.toUpperCase() },
      { id: 32, layerId: 3, role: "fill", data: ownData },
      { id: 41, layerId: 4, role: "stroke", externalId: shared },
    ];
    await withDocument({ layers, vectorLists: lists }, async ({ ctx, unsupported, lookup }) => {
      const looked: string[] = [];
      let paced = 0;
      const contents = await readClipLayerVectors(
        ctx,
        unsupported,
        CANVAS,
        three,
        (externalId) => {
          looked.push(externalId);
          return lookup(externalId);
        },
        {
          documentLimits: limitsOf({ maxObjects: 2, maxPoints: 4 }),
          pace: () => {
            paced += 1;
            return Promise.resolve();
          },
        },
      );
      const found = [...contents.values()].flatMap((content) => content.lists);
      // 함께 쓴 목록(31) 뒤의 목록(32)도 읽는다.
      expect(summary(contents.values())).toEqual([
        [21, "stroke", 1, 2, false],
        [31, "stroke", 1, 2, false],
        [32, "fill", 1, 2, false],
        [41, "stroke", 1, 2, false],
      ]);
      expect(found[1]!.objects).toBe(found[0]!.objects);
      expect(found[3]!.objects).toBe(found[0]!.objects);
      expect(looked).toEqual([shared, own]);
      expect(paced).toBe(2);
      expect([unsupported.toArray(), ctx.warnings.toArray()]).toEqual([[], []]);
    });

    // 함께 쓴 결과에 진단이 하나라도 있으면 그 블록을 가리키는 목록은 모두 truncated다(진단은 처음 목록에만 남는다).
    const broken = encodeVectorData([stroke(1), { ...stroke(2), headerSize: 88, commonSize: 70 }]);
    await withDocument(
      { layers: spec.layers, vectorLists: [{ id: 21, layerId: 2, role: "stroke", data: broken, externalId: shared }, { id: 31, layerId: 3, role: "stroke", externalId: shared }] },
      async ({ ctx, unsupported, lookup }) => {
        const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup);
        expect(summary(contents.values())).toEqual([
          [21, "stroke", 1, 2, true],
          [31, "stroke", 1, 2, true],
        ]);
        expect(ctx.warnings.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-vector-header-unexpected", "a 획 목록 21"]]);
      },
    );
  });
});

describe("readClipLayerVectors: 인라인 데이터의 몫과 중단", () => {
  /** 획 객체 하나의 데이터를 정확히 `bytes`바이트로 만든다(머리 뒤에 남는 자리를 두어 길이를 맞춘다). */
  const inlineStroke = (bytes: number, x: number): Uint8Array => {
    const points = Array.from({ length: Math.floor((bytes - 88) / 100) }, (_, index) => ({ x: x + index, y: 0 }));
    return encodeVectorData([{ kind: "stroke", headerSize: bytes - points.length * 100, pointSize: 100, points }]);
  };

  it("목록 행 조회로 온 데이터(4,096바이트까지)는 몫을 쓰지 않고, 따로 읽는 데이터는 앞선 행의 몫까지 센다", async () => {
    // 레이어 a의 획은 되풀이된 MainId의 둘째 행(다른 캔버스 행이 앞에 있다)이라 조회가 5,000바이트 두 칸을 받을 수 있다.
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, canvasId: 2, vectorDataCell: inlineStroke(5000, 900) },
      { id: 21, layerId: 2, role: "stroke", vectorDataCell: inlineStroke(5000, 10) },
      { id: 22, layerId: 2, role: "fill", vectorDataCell: encodeVectorData([fill(2)]) },
      { id: 31, layerId: 3, role: "stroke", vectorDataCell: inlineStroke(4097, 30) },
    ];
    const read = async (maxInlineBytes: number) => {
      const log = newLog();
      return withDocument(
        { layers: spec.layers, vectorLists: lists },
        async ({ ctx, unsupported, lookup }) => {
          const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxInlineBytes }) });
          expect(ctx.warnings.toArray()).toEqual([]);
          return {
            lists: summary(contents.values()),
            first: contents.get(0)!.lists[0]!.objects[0]?.points.x[0],
            issues: unsupported.toArray(),
            requests: log.selects.filter(isVectorListRequest).map((request) => [request.where!.in, request.limit, request.columns.find((column) => column.name === "VectorData" && column.mode === undefined)?.limit]),
          };
        },
        { log },
      );
    };

    const all = await read(14_097);
    expect(all).toEqual({
      lists: [
        [21, "stroke", 1, 49, false],
        [22, "fill", 1, 2, false],
        [31, "stroke", 1, 40, false],
      ],
      first: 10,
      issues: [],
      requests: [
        [[21, 22, 31], 65_537, 4096],
        [[21], 2, 5000],
        [[31], 1, 4097],
      ],
    });

    const short = (bytes: number, limit: number, path: string) => ({
      scope: "resource",
      code: "clip-vector-inline-budget-exceeded",
      message: `인라인 벡터 데이터를 따로 읽는 몫(문서 전체 ${limit}바이트)을 넘어 이 목록(${bytes}바이트까지 받는 조회)은 읽지 않았다`,
      path,
    });
    const last = await read(14_096);
    expect([last.lists[2], last.issues, last.requests.length]).toEqual([[31, "stroke", 0, 0, true], [short(4097, 14_096, "b 획 목록 31")], 2]);
    // 앞 목록이 몫을 넘어도 몫을 쓰지 않은 것이므로, 들어맞는 뒤 목록은 읽는다.
    const first = await read(9999);
    expect([first.lists, first.issues]).toEqual([
      [
        [21, "stroke", 0, 0, true],
        [22, "fill", 1, 2, false],
        [31, "stroke", 1, 40, false],
      ],
      [short(10_000, 9999, "a 획 목록 21")],
    ]);
  });

  it("옛 목록 열은 칸의 길이만큼 몫을 쓰고, 40바이트 외부 ID는 쓰지 않는다", async () => {
    const shared = fixtureVectorExternalId(77);
    const document: FixtureDocumentSpec = {
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStroke: encodeVectorData([stroke(1)]), VectorNormalFill: new TextEncoder().encode(shared) } },
        { id: 3, name: "b", layerType: 0, overrides: { VectorNormalStroke: encodeVectorData([stroke(3)]) } },
      ],
    };
    const lookup = () => ({ kind: "found", data: encodeVectorData([fill(2)]) }) as const;
    const read = (limits: Partial<ClipVectorDocumentLimits>) =>
      withDocument(document, async ({ ctx, unsupported }) => {
        const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf(limits) });
        expect(ctx.warnings.toArray()).toEqual([]);
        return { lists: summary(contents.values()).map((row) => row.slice(1)), issues: unsupported.toArray().map((issue) => [issue.code, issue.path]) };
      });
    const empty = ["balloon", 0, 0, false];

    expect(await read({ maxInlineBytes: 528 })).toEqual({
      lists: [["stroke", 1, 2, false], ["fill", 1, 2, false], empty, ["stroke", 1, 2, false], ["fill", 0, 0, false], empty],
      issues: [],
    });
    expect(await read({ maxInlineBytes: 527 })).toEqual({
      lists: [["stroke", 1, 2, false], ["fill", 1, 2, false], empty, ["stroke", 0, 0, true], ["fill", 0, 0, false], empty],
      issues: [["clip-vector-inline-budget-exceeded", "b 획 목록(VectorNormalStroke)"]],
    });
    // 객체 몫이 바닥나면 인라인 칸은 읽지 않는다. 외부 ID 칸은 이미 푼 블록이거나 없는 블록일 수 있어 읽고, 새로 풀어야 하면 비운다.
    expect(await read({ maxObjects: 0 })).toEqual({
      lists: [["stroke", 0, 0, true], ["fill", 0, 0, true], empty, ["stroke", 0, 0, true], ["fill", 0, 0, false], empty],
      issues: [["clip-vector-object-budget-exceeded", "a 획 목록(VectorNormalStroke)"]],
    });
  });

  it("몫이 바닥난 뒤의 인라인 데이터는 남은 몫에 들어맞아도 풀지 않고, 큰 칸과 옛 열의 칸은 묻지도 않는다", async () => {
    const one = encodeVectorData([{ points: [{ x: 9, y: 9 }] }]);
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, role: "stroke", vectorDataCell: encodeVectorData([stroke(1)]) },
      { id: 22, layerId: 2, role: "fill", vectorDataCell: encodeVectorData([fill(2)]) },
      { id: 31, layerId: 3, role: "stroke", vectorDataCell: one },
      { id: 32, layerId: 3, role: "fill", vectorDataCell: inlineStroke(5000, 1) },
    ];
    const log = newLog();
    await withDocument(
      { layers: spec.layers, vectorLists: lists },
      async ({ ctx, unsupported, lookup }) => {
        // 점 몫 3 가운데 2를 쓴 뒤 채움 22에서 바닥난다. 남은 몫 1에 들어맞는 획 31도 풀지 않는다.
        const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxPoints: 3 }) });
        expect(summary(contents.values())).toEqual([
          [21, "stroke", 1, 2, false],
          [22, "fill", 0, 0, true],
          [31, "stroke", 0, 0, true],
          [32, "fill", 0, 0, true],
        ]);
        expect([codes(unsupported.toArray()), ctx.warnings.toArray()]).toEqual([["clip-vector-point-budget-exceeded"], []]);
        expect(log.selects.filter(isVectorListRequest)).toHaveLength(1);
      },
      { log },
    );

    // 옛 열의 외부 ID 칸은 몫이 바닥나도 읽어, 이미 푼 블록의 객체를 쓰고 없는 블록은 데이터가 없다고 본다.
    const shared = fixtureVectorExternalId(77);
    const cell = (id: string) => new TextEncoder().encode(id);
    const storedLog = newLog();
    await withDocument(
      {
        layers: [
          { id: 1, children: [2, 3] },
          { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStroke: cell(shared) } },
          { id: 3, name: "b", layerType: 0, overrides: { VectorNormalStroke: cell(shared), VectorNormalFill: cell(fixtureVectorExternalId(78)), VectorNormalBalloon: one } },
        ],
      },
      async ({ ctx, unsupported }) => {
        const lookup = (externalId: string) => (externalId === shared ? ({ kind: "found", data: encodeVectorData([stroke(1), stroke(2)]) } as const) : ({ kind: "absent" } as const));
        const contents = await readClipLayerVectors(ctx, unsupported, CANVAS, targets, lookup, { documentLimits: limitsOf({ maxObjects: 1 }) });
        expect(summary(contents.values())).toEqual([
          [null, "stroke", 1, 2, true],
          [null, "fill", 0, 0, false],
          [null, "balloon", 0, 0, false],
          [null, "stroke", 1, 2, true],
          [null, "fill", 0, 0, false],
          [null, "balloon", 0, 0, true],
        ]);
        expect(codes(unsupported.toArray())).toEqual(["clip-vector-object-budget-exceeded"]);
        expect(ctx.warnings.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-vector-external-absent", "b 채움 목록(VectorNormalFill)"]]);
        const asked = storedLog.selects.flatMap((request) => request.columns.filter((column) => column.mode === undefined && ["VectorNormalStroke", "VectorNormalFill", "VectorNormalBalloon"].includes(column.name)).map((column) => [request.where!.in, column.name]));
        expect(asked).toEqual([
          [[2], "VectorNormalStroke"],
          [[3], "VectorNormalStroke"],
          [[3], "VectorNormalFill"],
        ]);
      },
      { log: storedLog },
    );
  });

  it("판독기가 중단(aborted) 오류를 던지면 어느 조회에서든 경고로 삼키지 않고 그대로 던진다", async () => {
    const aborted = new ClipDocumentError("중단", "aborted");
    const rejecting = (columns: Readonly<Record<string, readonly string[]>>, failing: (request: ClipSqliteSelect) => boolean, rows: (request: ClipSqliteSelect) => (number | Uint8Array | null)[][]): ClipSqliteDatabase => ({
      tableColumns: (table) => Promise.resolve(columns[table] ?? null),
      select: (request) => (failing(request) ? Promise.reject(aborted) : Promise.resolve(rows(request))),
      close: () => undefined,
    });
    const listColumns = ["MainId", "CanvasId", "LayerId", "VectorData"];
    const run = (db: ClipSqliteDatabase) => readClipLayerVectors(contextOf(db), new ClipIssueList(100), CANVAS, [targets[0]!], () => ({ kind: "absent" }));

    // 관리자 열을 읽다 중단.
    await expect(run(rejecting({ Layer: ["MainId", "VectorNormalType", "VectorNormalStrokeIndex"] }, () => true, () => []))).rejects.toBe(aborted);
    // 목록 행을 읽다 중단.
    const linked = { Layer: ["MainId", "VectorNormalType", "VectorNormalStrokeIndex"], VectorObjectList: listColumns };
    const isList = (request: ClipSqliteSelect) => request.table === "VectorObjectList";
    await expect(run(rejecting(linked, isList, () => [[2, 0, 21]]))).rejects.toBe(aborted);
    // 큰 인라인 데이터를 따로 읽다 중단.
    const isData = (request: ClipSqliteSelect) => isList(request) && request.where!.in.length === 1 && request.columns.length === 4;
    const rows = (request: ClipSqliteSelect) => (isList(request) ? [[21, CANVAS, 2, new Uint8Array(4096), 5000]] : [[2, 0, 21]]);
    await expect(run(rejecting(linked, isData, rows))).rejects.toBe(aborted);
    // 옛 목록 열의 칸을 읽다 중단.
    const stored = { Layer: ["MainId", "VectorNormalType", "VectorNormalStroke"] };
    const isCell = (request: ClipSqliteSelect) => request.columns.length === 2;
    await expect(run(rejecting(stored, isCell, () => [[2, 0, 264]]))).rejects.toBe(aborted);
  });
});

describe("clipVectorDataCell", () => {
  const id = "extrnlid" + "0A".repeat(16);
  const bytes = (length: number) => new Uint8Array(length).fill(0x41);

  it("NULL·빈 값·NUL뿐인 외부 ID는 빈 칸, 정확히 40바이트인 BLOB과 글자는 외부 ID, 수는 어긋난 값이다", () => {
    for (const value of [null, undefined, "", "\0\0", new Uint8Array(0), new Uint8Array(40)]) expect(clipVectorDataCell(value, null, 4096)).toEqual({ kind: "empty" });
    expect(clipVectorDataCell(new TextEncoder().encode(id), 40, 4096)).toEqual({ kind: "external", externalId: id });
    // 길이를 모르면 받은 바이트로 본다.
    expect(clipVectorDataCell(new TextEncoder().encode(id), null, 4096)).toEqual({ kind: "external", externalId: id });
    // 끝의 NUL은 떼고, 글자는 길이를 가리지 않고 외부 ID로 읽는다(BLOB만 40바이트를 본다).
    expect(clipVectorDataCell(Uint8Array.of(...bytes(38), 0, 0), 40, 4096)).toEqual({ kind: "external", externalId: "A".repeat(38) });
    expect(clipVectorDataCell(`${id}\0`, 41, 4096)).toEqual({ kind: "external", externalId: id });
    expect([clipVectorDataCell(0, 1, 4096), clipVectorDataCell(BigInt(7), 1, 4096), clipVectorDataCell(1.5, 3, 4096)]).toEqual([{ kind: "invalid" }, { kind: "invalid" }, { kind: "invalid" }]);
  });

  it("그 밖의 BLOB은 칸 전체가 왔을 때만 인라인 데이터이고, 앞부분만 왔으면 따로 읽을 길이다", () => {
    for (const length of [1, 39, 41, 4096]) expect(clipVectorDataCell(bytes(length), length, 4096)).toEqual({ kind: "inline", data: bytes(length) });
    expect(clipVectorDataCell(bytes(41), null, 4096)).toEqual({ kind: "inline", data: bytes(41) });
    expect(clipVectorDataCell(bytes(4096), 4097, 4096)).toEqual({ kind: "deferred", byteLength: 4097 });
    // 판독기가 약속보다 많이 주면 길이가 맞아도 믿지 않고 다시 읽는다.
    expect(clipVectorDataCell(bytes(4097), 4097, 4096)).toEqual({ kind: "deferred", byteLength: 4097 });
    // 받은 바이트 수와 칸의 길이가 어긋나면 다시 읽는다. 길이가 40이어도 받은 것이 40바이트가 아니면 외부 ID로 읽지 않는다.
    expect(clipVectorDataCell(bytes(50), 60, 4096)).toEqual({ kind: "deferred", byteLength: 60 });
    expect(clipVectorDataCell(bytes(39), 40, 4096)).toEqual({ kind: "deferred", byteLength: 40 });
    expect(clipVectorDataCell(bytes(40), 41, 4096)).toEqual({ kind: "deferred", byteLength: 41 });
  });
});

describe("벡터 목록 행 조회의 경계", () => {
  const NOTHING = { rows: new Map(), incomplete: new Set(), tableMissing: false, unreadable: false };
  const throwingDb: ClipSqliteDatabase = {
    tableColumns: () => Promise.reject(new Error("불리면 안 된다")),
    select: () => Promise.reject(new Error("불리면 안 된다")),
    close: () => undefined,
  };
  const KEYS = [
    { id: 21, layerId: 2 },
    { id: 31, layerId: 3 },
  ];

  it("대상이 없으면 판독기를 부르지 않는다", async () => {
    expect(await readClipVectorListRows(contextOf(throwingDb), [], CANVAS, 5)).toEqual(NOTHING);
    expect(await readClipVectorManagers(contextOf(throwingDb), [])).toEqual(new Map());
    expect(await readClipLayerVectors(contextOf(throwingDb), new ClipIssueList(100), CANVAS, [], () => ({ kind: "absent" }))).toEqual(new Map());
  });

  it("목록 표가 없으면 tableMissing이고, 목록 행은 번호를 한 번씩만 남은 한도 + 1행까지 묻는다", async () => {
    await withDocument({ layers: spec.layers, omitTables: ["VectorObjectList"] }, async ({ ctx }) => {
      expect(await readClipVectorListRows(ctx, KEYS, CANVAS, 5)).toEqual({ ...NOTHING, tableMissing: true });
      expect(ctx.warnings.toArray()).toEqual([]);
    });

    const log = newLog();
    await withDocument(
      spec,
      async ({ ctx }) => {
        // 같은 번호를 가리키는 레이어가 둘이어도 번호는 한 번만 묻고, 행이 있는 열쇠만 찾는다.
        const listed = await readClipVectorListRows(ctx, [...KEYS, { id: 21, layerId: 3 }], CANVAS, 5);
        expect([...listed.rows.keys()]).toEqual([clipVectorListKey(21, 2), clipVectorListKey(31, 3)]);
        expect([listed.incomplete, listed.tableMissing, listed.unreadable]).toEqual([new Set(), false, false]);
      },
      { log },
    );
    const number = (name: string) => ({ name, limit: 16, textLimit: 0 });
    expect(log.selects).toEqual([
      {
        table: "VectorObjectList",
        columns: [number("MainId"), number("CanvasId"), number("LayerId"), { name: "VectorData", limit: 4096, textLimit: 1024 }, { name: "VectorData", mode: "length" }],
        where: { column: "MainId", in: [21, 31] },
        limit: 6,
      },
    ]);
  });

  it("맞지 않는 행이 요청 한도를 채우면 다 읽었는지 알 수 없다고 보고, 그 묶음부터 찾지 못한 열쇠를 돌려준다", async () => {
    const withFillers = (count: number, filler: (number | null)[], run: (env: Env) => Promise<void>) =>
      withDocument(spec, run, {
        transformRows: (request, rows) => (isVectorListRequest(request) ? [...Array.from({ length: count }, () => [...filler, null, null]), ...rows].slice(0, request.limit) : rows),
      });

    // 한도 5: 요청 6행을 맞지 않는 행이 다 차지하면 진짜 목록은 읽지 못한다. 번호가 정수가 아닌 행도, 다른 캔버스의 행도 센다.
    for (const filler of [[null, CANVAS, 3], [21, 2, 2]]) {
      await withFillers(6, filler, async ({ ctx }) => {
        expect(await readClipVectorListRows(ctx, KEYS, CANVAS, 5)).toEqual({ ...NOTHING, incomplete: new Set([clipVectorListKey(21, 2), clipVectorListKey(31, 3)]) });
      });
    }
    // 한도를 채웠어도 이미 찾은 열쇠는 온전하다.
    await withFillers(5, [null, CANVAS, 3], async ({ ctx }) => {
      const listed = await readClipVectorListRows(ctx, KEYS, CANVAS, 5);
      expect([[...listed.rows.keys()], listed.incomplete]).toEqual([[clipVectorListKey(21, 2)], new Set([clipVectorListKey(31, 3)])]);
    });
    // 맞지 않는 행이 한도를 채우지 않으면 진짜 목록을 모두 읽는다.
    await withFillers(3, [null, CANVAS, 3], async ({ ctx }) => {
      const listed = await readClipVectorListRows(ctx, KEYS, CANVAS, 5);
      expect([[...listed.rows.keys()], listed.incomplete]).toEqual([[clipVectorListKey(21, 2), clipVectorListKey(31, 3)], new Set()]);
    });
  });

  it("둘째 묶음(번호 500개 뒤)에서 한도에 닿으면 첫 묶음의 열쇠는 다 읽은 것이다", async () => {
    const fillers = Array.from({ length: 499 }, (_, index) => ({ id: 1000 + index, layerId: 2 }));
    const keys = [KEYS[0]!, ...fillers, KEYS[1]!];
    const read = async (maxRows: number) => {
      const log = newLog();
      return withDocument(
        spec,
        async ({ ctx }) => {
          const listed = await readClipVectorListRows(ctx, keys, CANVAS, maxRows);
          return { rows: [...listed.rows.keys()], incomplete: [...listed.incomplete], limits: log.selects.map((request) => [request.where!.in.length, request.limit]) };
        },
        { log },
      );
    };

    // 첫 묶음이 1행을 쓰고 남은 한도 0 + 1행을 둘째 묶음에 묻는다. 그 1행이 와서 한도에 닿았지만 찾던 행이라 모자란 열쇠는 없다.
    expect(await read(1)).toEqual({ rows: ["21:2", "31:3"], incomplete: [], limits: [[500, 2], [1, 1]] });
    const none = await read(0);
    expect([none.rows, none.incomplete.length, none.incomplete.includes("21:2"), none.incomplete.at(-1), none.limits]).toEqual([["21:2"], 500, false, "31:3", [[500, 1]]]);
    expect((await read(2)).limits).toEqual([[500, 3], [1, 2]]);
  });

  it("열쇠가 맞는 첫 행만 쓰고 같은 MainId로 온 순서를 함께 둔다(묻지 않은 레이어의 행은 결과에 없다)", async () => {
    const cell = (byte: number) => new Uint8Array(41).fill(byte);
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, canvasId: 2, vectorDataCell: cell(1) },
      { id: 21, layerId: 3, vectorDataCell: cell(2) },
      { id: 21, layerId: 2, vectorDataCell: cell(3) },
      { id: 21, layerId: 2, vectorDataCell: cell(4) },
      { id: 21, layerId: 9, vectorDataCell: cell(5) },
    ];
    await withDocument({ layers: spec.layers, vectorLists: lists }, async ({ ctx }) => {
      const listed = await readClipVectorListRows(ctx, [{ id: 21, layerId: 2 }, { id: 21, layerId: 3 }], CANVAS, 100);
      expect([...listed.rows.values()]).toEqual([
        { id: 21, layerId: 3, ordinal: 1, cell: { kind: "inline", data: cell(2) } },
        { id: 21, layerId: 2, ordinal: 2, cell: { kind: "inline", data: cell(3) } },
      ]);
    });
  });

  it("큰 인라인 데이터를 다시 읽을 때 행의 캔버스·레이어·길이가 처음과 다르거나 칸이 덜 오면 null이다", async () => {
    const data = new Uint8Array(5000).fill(7);
    const row = (overrides: Partial<ClipVectorListRow> = {}): ClipVectorListRow => ({ id: 21, layerId: 2, ordinal: 1, cell: { kind: "deferred", byteLength: 5000 }, ...overrides });
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, canvasId: 2, vectorDataCell: data },
      { id: 21, layerId: 2, vectorDataCell: data },
    ];
    const log = newLog();
    await withDocument(
      { layers: spec.layers, vectorLists: lists },
      async ({ ctx }) => {
        expect(await readClipVectorListData(ctx, row(), CANVAS, 5000)).toEqual(data);
        expect(log.selects.at(-1)).toEqual({
          table: "VectorObjectList",
          columns: [{ name: "CanvasId", limit: 16, textLimit: 0 }, { name: "LayerId", limit: 16, textLimit: 0 }, { name: "VectorData", limit: 5000, textLimit: 0 }, { name: "VectorData", mode: "length" }],
          where: { column: "MainId", in: [21] },
          limit: 2,
        });
        expect(await readClipVectorListData(ctx, row(), 2, 5000)).toBeNull();
        expect(await readClipVectorListData(ctx, row({ ordinal: 0 }), CANVAS, 5000)).toBeNull();
        expect(await readClipVectorListData(ctx, row({ layerId: 3 }), CANVAS, 5000)).toBeNull();
        expect(await readClipVectorListData(ctx, row({ ordinal: 2 }), CANVAS, 5000)).toBeNull();
        expect(await readClipVectorListData(ctx, row(), CANVAS, 4999)).toBeNull();
      },
      { log },
    );
    // 길이는 맞는데 칸이 덜 왔거나 BLOB이 아니면 쓰지 않는다.
    for (const value of [data.subarray(0, 4999), 7, null]) {
      const db: ClipSqliteDatabase = { tableColumns: () => Promise.resolve(null), select: () => Promise.resolve([[CANVAS, 2, value, 5000]]), close: () => undefined };
      expect(await readClipVectorListData(contextOf(db), row({ ordinal: 0 }), CANVAS, 5000)).toBeNull();
    }
  });
});

describe("readClipVectorManagers: 레이어 행을 모르고 부를 때", () => {
  const isLayerRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer";

  it("벡터 관리자 열을 MainId로 한 번 묻고, 다른 캔버스의 행은 쓰지 않으며 한도에 밀린 레이어를 알린다", async () => {
    const document: FixtureDocumentSpec = {
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } },
        { id: 3, name: "b", layerType: 0, overrides: { VectorNormalFillIndex: 31 } },
      ],
      // 다른 캔버스의 레이어 2 행을 행 ID -1로 넣어 MainId 순서가 같을 때 먼저 오게 한다. 한도 2를 이 행과 레이어 2가 채워 레이어 3이 밀린다.
      afterBuild: (run) => run("INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, VectorNormalType, VectorNormalStrokeIndex) VALUES (-1, 2, 2, 'other', 0, 0, 99)"),
    };
    const log = newLog();
    const db = await createNodeSqliteOpener({ log })(buildClipDocument(document).databaseBytes, {});
    try {
      const ctx = { ...contextOf(db), canvasId: CANVAS };
      const managers = await readClipVectorManagers(ctx, [2, 3]);
      const none = { stroke: null, fill: null, balloon: null };
      expect([...managers]).toEqual([[2, { type: 0, source: "index", links: { ...none, stroke: 21 }, stored: none }]]);
      const requests = log.selects.filter(isLayerRequest);
      expect(requests.map((request) => [request.where?.column, request.where?.in.length, request.limit])).toEqual([["MainId", 2, 2]]);
      const number = (name: string) => ({ name, limit: 16, textLimit: 0 });
      expect(requests[0]!.columns).toEqual([
        number("MainId"),
        number("VectorNormalType"),
        number("VectorNormalStrokeIndex"),
        number("VectorNormalFillIndex"),
        number("VectorNormalBalloonIndex"),
        { name: "VectorNormalStroke", mode: "length" },
        { name: "VectorNormalFill", mode: "length" },
        { name: "VectorNormalBalloon", mode: "length" },
        { name: "CanvasId", limit: 16 },
      ]);
      expect(codes(ctx.warnings.toArray())).toEqual(["clip-layer-rows-crowded"]);
    } finally {
      await db.close();
    }
  });

  it("없는 열은 NULL로 보고, 관리자 표지 열이 없으면 묻지 않는다", async () => {
    const document = (omitted: readonly string[]): FixtureDocumentSpec => ({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStrokeIndex: 21, VectorNormalBalloon: Uint8Array.of(1, 2, 3) } }],
      omitColumns: { Layer: omitted },
    });
    const none = { stroke: null, fill: null, balloon: null };
    const read = async (omitted: readonly string[]) => {
      const log = newLog();
      return withDocument(document(omitted), async ({ ctx }) => ({ managers: [...(await readClipVectorManagers(ctx, [2]))], asked: log.selects.length }), { log });
    };

    expect(await read(["VectorNormalFillIndex", "VectorNormalStroke"])).toEqual({ managers: [[2, { type: 0, source: "index", links: { ...none, stroke: 21 }, stored: { ...none, balloon: 3 } }]], asked: 1 });
    expect(await read(["VectorNormalStrokeIndex"])).toEqual({ managers: [[2, { type: 0, source: "columns", links: none, stored: { ...none, balloon: 3 } }]], asked: 1 });
    expect(await read(["VectorNormalType"])).toEqual({ managers: [], asked: 0 });
    // Layer 표가 없어도 묻지 않는다.
    const db = await openNodeSqlite(buildClipDocument({ layers: [{ id: 1 }], omitTables: ["Layer"] }).databaseBytes, {});
    try {
      expect(await readClipVectorManagers(contextOf(db), [2])).toEqual(new Map());
    } finally {
      await db.close();
    }
  });
});
