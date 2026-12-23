/** `.cmc` 작품 파일에서 쪽의 차례, 쪽 파일의 자리, 쪽 번호를 읽는 규칙. */
import { describe, expect, it, vi } from "vitest";

import { buildClipWork, fixtureWorkNodes, type FixtureWorkSpec } from "../../../../tests/corpus/formats/chunked-sqlite-work-fixtures";
import { openNodeSqlite } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { ClipDocumentError, type ClipSqliteDatabase } from "../chunked-sqlite-document-types";
import { CLIP_WORK_MAX_NODES, clipWorkLinkPath, clipWorkPageNumber, readClipWork, type ClipWork, type ClipWorkPage } from "../chunked-sqlite-work-pages";

const read = (spec: FixtureWorkSpec): Promise<ClipWork> => readClipWork(buildClipWork(spec), { openSqlite: openNodeSqlite });
const names = ({ pages }: ClipWork): readonly string[] => pages.map(({ path }) => path.join("/"));
const label = ({ numbers }: Pick<ClipWorkPage, "numbers">): string => numbers.map(({ kind, number }) => `${kind === "cover" ? "표" : ""}${number}`).join("-");

async function failure(run: Promise<unknown>): Promise<string> {
  const error: unknown = await run.then(() => null, (cause: unknown) => cause);
  if (!(error instanceof ClipDocumentError)) throw new Error("ClipDocumentError가 아니다", { cause: error });
  return error.code;
}

describe("readClipWork", () => {
  it("파일 번호가 아니라 이어진 차례대로 쪽을 늘어놓는다", async () => {
    // 2 → 4 → 3
    const work = await read({ nodes: fixtureWorkNodes([{ NextIndex: 4 }, { NextIndex: 0 }, { NextIndex: 3 }]) });
    expect(names(work)).toEqual(["page0001.clip", "page0003.clip", "page0002.clip"]);
    expect(work.pages.map(label)).toEqual(["1", "2", "3"]);
    expect(work.warnings).toEqual([]);
  });

  it("묶음 안의 쪽은 묶음이 있던 자리에 놓는다", async () => {
    const work = await read({
      nodes: [
        { MainId: 1, Type: 0, FirstChildIndex: 2 },
        { MainId: 2, Type: 2, NextIndex: 3, LinkPath: ".:a.clip" },
        { MainId: 3, Type: 0, NextIndex: 4, FirstChildIndex: 5 },
        { MainId: 4, Type: 2, LinkPath: ".:d.clip" },
        { MainId: 5, Type: 2, NextIndex: 6, LinkPath: ".:b.clip" },
        { MainId: 6, Type: 2, LinkPath: ".:c.clip" },
      ],
    });
    expect(names(work)).toEqual(["a.clip", "b.clip", "c.clip", "d.clip"]);
  });

  it("펼침면은 두 자리를 차지한다", async () => {
    const work = await read({ nodes: fixtureWorkNodes([{}, { PageFlag: 1 }, { PageFlag: 2 }, { PageFlag: 3 }]) });
    expect(work.pages.map(({ isDoublePage }) => isDoublePage)).toEqual([false, true, false, true]);
    expect(work.pages.map(label)).toEqual(["1", "2-3", "4", "5-6"]);
  });

  it("묶는 쪽과 읽는 방향을 읽고, 없으면 오른쪽에서 묶는 책으로 본다", async () => {
    const flags = async (project: FixtureWorkSpec["project"]): Promise<readonly boolean[]> => {
      const { isBoundOnRight, isVertical } = await read({ project: { ProjectRootCanvasNode: 1, ...project }, nodes: fixtureWorkNodes([{}]) });
      return [isBoundOnRight, isVertical];
    };
    expect(await flags({})).toEqual([true, false]);
    expect(await flags({ ComicBindPosition: 0, ComicShowStyle: 0 })).toEqual([false, false]);
    expect(await flags({ ComicBindPosition: 1, ComicShowStyle: 1 })).toEqual([true, true]);
    expect(await flags({ ComicBindPosition: null, ComicShowStyle: null })).toEqual([true, false]);
  });

  it("표지가 있는 작품은 앞뒤의 자리를 표지로 부른다", async () => {
    const labels = async (project: FixtureWorkSpec["project"], pages: readonly Record<string, number>[]): Promise<readonly string[]> =>
      (await read({ project: { ProjectRootCanvasNode: 1, ComicCoverExist: 1, ...project }, nodes: fixtureWorkNodes(pages) })).pages.map(label);
    const single = Array.from({ length: 7 }, () => ({}));
    // 묶는 쪽과 시작하는 쪽이 다르면 앞표지부터다. 자리 수가 홀수면 뒤표지가 없다.
    expect(await labels({ ComicBindPosition: 1, ComicStartPage: 0 }, [...single, {}])).toEqual(["표1", "표2", "1", "2", "3", "4", "표3", "표4"]);
    expect(await labels({ ComicBindPosition: 0, ComicStartPage: 1 }, single)).toEqual(["표1", "표2", "1", "2", "3", "4", "표3"]);
    // 같으면 뒤표지와 앞표지를 이은 펼침면부터다.
    expect(await labels({ ComicBindPosition: 0, ComicStartPage: 0 }, [{ PageFlag: 1 }, {}, {}, { PageFlag: 1 }, {}, {}])).toEqual(["표4-표1", "표2", "1", "2-3", "4", "표3"]);
    // 시작하는 쪽이 없으면 왼쪽이다.
    expect(await labels({ ComicBindPosition: 1 }, [{}, {}, {}, {}])).toEqual(["표1", "표2", "표3", "표4"]);
    expect(await labels({ ComicCoverExist: 0 }, [{}, {}])).toEqual(["1", "2"]);
  });

  it("없는 노드나 이미 읽은 노드를 가리키면 거기서 멈추고 알린다", async () => {
    const codes = async (nodes: FixtureWorkSpec["nodes"]): Promise<readonly [readonly string[], readonly string[]]> => {
      const work = await read({ nodes });
      return [names(work), work.warnings.map(({ code }) => code)];
    };
    expect(await codes(fixtureWorkNodes([{}, { NextIndex: 9 }]))).toEqual([["page0001.clip", "page0002.clip"], ["clip-work-node-missing"]]);
    expect(await codes(fixtureWorkNodes([{}, { NextIndex: 2 }]))).toEqual([["page0001.clip", "page0002.clip"], ["clip-work-node-repeated"]]);
    expect(await codes(fixtureWorkNodes([{}, { NextIndex: 1 }]))).toEqual([["page0001.clip", "page0002.clip"], ["clip-work-node-repeated"]]);
    // NULL은 0과 같다: 다음 쪽이 없다.
    expect(await codes(fixtureWorkNodes([{}, { NextIndex: null }, {}]))).toEqual([["page0001.clip", "page0002.clip"], []]);
  });

  it("쪽 파일을 가리키지 않는 노드는 빼고 알린다", async () => {
    const work = await read({ nodes: fixtureWorkNodes([{ Type: 1 }, {}, { LinkPath: null }, { LinkPath: ".:" }, { LinkPath: 7 }]) });
    expect(names(work)).toEqual(["page0002.clip"]);
    expect(work.pages.map(label)).toEqual(["1"]);
    expect(work.warnings.map(({ code }) => code)).toEqual(Array(4).fill("clip-work-page-unlinked"));
  });

  it("번호가 같은 행은 처음 것을 쓴다", async () => {
    const nodes = fixtureWorkNodes([{}]);
    const work = await read({ nodes: [...nodes, { MainId: 2, Type: 2, LinkPath: ".:other.clip" }, { MainId: "x", Type: 2 }] });
    expect(names(work)).toEqual(["page0001.clip"]);
  });

  it("쪽 표시와 경로의 열이 없는 파일도 읽는다", async () => {
    const work = await read({ nodes: fixtureWorkNodes([{ PageFlag: 1 }]), omitNodeColumns: ["PageFlag"] });
    expect(work.pages).toEqual([{ path: ["page0001.clip"], isDoublePage: false, numbers: [{ kind: "body", number: 1 }] }]);
    expect((await read({ nodes: fixtureWorkNodes([{}]), omitNodeColumns: ["LinkPath"] })).pages).toEqual([]);
  });

  it("쪽 목록이 없거나 시작을 찾지 못하면 멈춘다", async () => {
    expect(await failure(read({ nodes: null }))).toBe("database-invalid");
    expect(await failure(read({ nodes: fixtureWorkNodes([{}]), omitNodeColumns: ["NextIndex"] }))).toBe("database-invalid");
    expect(await failure(read({ project: null, nodes: fixtureWorkNodes([{}]) }))).toBe("database-invalid");
    expect(await failure(read({ project: { ProjectRootCanvasNode: 5 }, nodes: fixtureWorkNodes([{}]) }))).toBe("database-invalid");
    expect(await failure(read({ project: { ProjectRootCanvasNode: null }, nodes: fixtureWorkNodes([{}]) }))).toBe("database-invalid");
    expect((await read({ nodes: fixtureWorkNodes([]) })).pages).toEqual([]);
  });

  it("작품 파일이 아니거나 열 수 없으면 알리고, 연 것은 닫는다", async () => {
    const source = buildClipWork({ nodes: fixtureWorkNodes([{}]) });
    expect(await failure(readClipWork(new TextEncoder().encode("CSFCHUNK".padEnd(64, "\0")), { openSqlite: openNodeSqlite }))).toBe("container-invalid");
    expect(await failure(readClipWork(source, { openSqlite: () => Promise.reject(new Error("열기 실패")) }))).toBe("reader-failed");
    const open = vi.fn(openNodeSqlite);
    expect(await failure(readClipWork(source, { openSqlite: open, signal: AbortSignal.abort() }))).toBe("aborted");
    expect(open).not.toHaveBeenCalled();
    // 여는 동안 취소하면 판독기의 실패가 아니라 취소로 알린다.
    const controller = new AbortController();
    const aborting = async (): Promise<never> => { controller.abort(); throw new Error("열기 실패"); };
    expect(await failure(readClipWork(source, { openSqlite: aborting, signal: controller.signal }))).toBe("aborted");

    let closed = 0;
    const counting = async (bytes: Uint8Array): Promise<ClipSqliteDatabase> => {
      const database = await openNodeSqlite(bytes, {});
      return {
        tableColumns: (table) => database.tableColumns(table),
        select: (request) => database.select(request),
        close: async () => {
          closed += 1;
          await database.close();
          throw new Error("닫기 실패");
        },
      };
    };
    expect((await readClipWork(source, { openSqlite: counting })).pages).toHaveLength(1);
    expect(await failure(readClipWork(buildClipWork({ nodes: null }), { openSqlite: counting }))).toBe("database-invalid");
    expect(closed).toBe(2);
  });

  it("쪽이 한도를 넘으면 읽지 않는다", async () => {
    const rows = (count: number): ClipSqliteDatabase => ({
      tableColumns: async (table) => (table === "Project" ? ["ProjectRootCanvasNode"] : ["MainId", "Type", "NextIndex", "FirstChildIndex"]),
      select: async ({ table, limit }) => (table === "Project" ? [[1]] : Array.from({ length: Math.min(limit, count) }, (_value, index) => [index + 1, 0, 0, 0])),
      close: () => {},
    });
    const source = buildClipWork({});
    expect((await readClipWork(source, { openSqlite: () => rows(CLIP_WORK_MAX_NODES) })).pages).toEqual([]);
    expect(await failure(readClipWork(source, { openSqlite: () => rows(CLIP_WORK_MAX_NODES + 1) }))).toBe("limit-exceeded");
  });
});

describe("clipWorkLinkPath", () => {
  it("작품 파일이 든 폴더에서 따라가는 이름들로 바꾼다", () => {
    expect(clipWorkLinkPath(".:page0001.clip")).toEqual(["page0001.clip"]);
    expect(clipWorkLinkPath(".:그림:page 1.clip")).toEqual(["그림", "page 1.clip"]);
    expect(clipWorkLinkPath("..:다른 책:a.clip")).toEqual(["..", "다른 책", "a.clip"]);
    expect(clipWorkLinkPath(".:그림:..:a.clip")).toEqual(["a.clip"]);
    expect(clipWorkLinkPath("..:..:a.clip")).toEqual(["..", "..", "a.clip"]);
    expect(clipWorkLinkPath("C::책:a.clip")).toEqual(["C", "책", "a.clip"]);
    expect(clipWorkLinkPath("")).toEqual([]);
  });
});

describe("clipWorkPageNumber", () => {
  it("표지가 겹치면 앞쪽 번호를 쓴다", () => {
    const at = (total: number, isBoundOnRight: boolean): readonly string[] =>
      Array.from({ length: total }, (_value, position) => label({ numbers: [clipWorkPageNumber(position, total, { hasCover: true, isBoundOnRight, startsOnRight: false })] }));
    expect(at(1, true)).toEqual(["표1"]);
    expect(at(2, true)).toEqual(["표1", "표2"]);
    expect(at(3, true)).toEqual(["표1", "표2", "표3"]);
    expect(at(2, false)).toEqual(["표4", "표1"]);
    expect(at(4, false)).toEqual(["표4", "표1", "표2", "표3"]);
    expect(at(5, false)).toEqual(["표4", "표1", "표2", "1", "2"]);
  });
});
