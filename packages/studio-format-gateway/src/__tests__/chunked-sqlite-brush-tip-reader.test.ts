import { describe, expect, it } from "vitest";

import {
  addBrushColumns,
  addManager,
  addStyle,
  createBrushTables,
  linkCanvas,
  messages,
  newLog,
  stroke,
  type BrushRow,
  type BrushRun,
} from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import {
  FIXTURE_CANVAS_ID,
  FIXTURE_ROOT_ID,
  fixtureMipmapId,
  type FixtureDocumentSpec,
  type FixtureLayer,
  type FixtureSqlValue,
} from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { importSpec, layerNamed } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, type NodeSqliteOptions } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { type ClipBrushTexture } from "../chunked-sqlite-brush-texture";
import { CLIP_BRUSH_TIP_LIMITS } from "../chunked-sqlite-brush-tip-reader";
import { type ClipBrushTips } from "../chunked-sqlite-brush-tips";
import { type ClipDocumentImportOptions, type ClipDocumentImportResult, type ClipSqliteSelect } from "../chunked-sqlite-document";

// ---------------------------------------------------------------------------
// 끝 모양 표와 문서
// ---------------------------------------------------------------------------

/** 그림 번호들을 u32(빅엔디언)로 이어 적은 `ImageIndex`. */
function imageIndex(...ids: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(ids.length * 4);
  ids.forEach((id, index) => new DataView(bytes.buffer).setUint32(index * 4, id, false));
  return bytes;
}

function addRow(run: BrushRun, table: "BrushPatternStyle" | "BrushPatternImage", id: number, columns: BrushRow): void {
  const row: BrushRow = { MainId: id, CanvasId: FIXTURE_CANVAS_ID, ...columns };
  const names = Object.keys(row);
  run(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, ...names.map((name) => row[name]!));
}

/** 끝 모양 그림으로 쓰는 레이어. 색, 회색, 불투명도만 있는 그림 하나씩이다. */
const PICTURES: readonly FixtureLayer[] = [
  { id: 41, name: "색", raster: { width: 3, height: 2, kind: "rgba", pixelAt: (x, y) => [x * 10, y * 20, 30, 255 - x] } },
  { id: 42, name: "회색", raster: { width: 2, height: 4, kind: "gray8", pixelAt: (x, y) => [100 + x + y * 2, 200] } },
  { id: 43, name: "덮임", raster: { width: 5, height: 1, kind: "mask8", pixelAt: (x) => [x * 50] } },
];
const pictureOf = (layerId: number): number => fixtureMipmapId(layerId, "render");

const TABLE = "_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, NextIndex INTEGER DEFAULT NULL";

/** 브러시 설정 11(묶음 61)과 12(묶음 62), 묶음 사슬 62 → 61, 그림 사슬 73 → 71 → 72. 묶음 63과 그림 74는 사슬 밖이다. */
function standardTips(run: BrushRun): void {
  createBrushTables(run);
  addBrushColumns(run, { PatternStyle: "INTEGER" });
  linkCanvas(run, 1);
  addManager(run, 1, FIXTURE_CANVAS_ID, 0, 11);
  addStyle(run, 11, { NextIndex: 12, StyleFlag: 0x10, PatternStyle: 61 });
  addStyle(run, 12, { NextIndex: 0, StyleFlag: 0x30, PatternStyle: 62 });
  run("ALTER TABLE BrushStyleManager ADD COLUMN FirstPattern INTEGER DEFAULT NULL");
  run("ALTER TABLE BrushStyleManager ADD COLUMN FirstPatternImage INTEGER DEFAULT NULL");
  run("UPDATE BrushStyleManager SET FirstPattern = 62, FirstPatternImage = 73");
  run(`CREATE TABLE BrushPatternStyle(${TABLE}, ImageNumber INTEGER DEFAULT NULL, ImageIndex BLOB DEFAULT NULL, OrderType INTEGER DEFAULT NULL, Reverse2 INTEGER DEFAULT NULL)`);
  run(`CREATE TABLE BrushPatternImage(${TABLE}, Mipmap INTEGER DEFAULT NULL)`);
  addRow(run, "BrushPatternStyle", 61, { NextIndex: 0, ImageNumber: 2, ImageIndex: imageIndex(72, 71), OrderType: 3, Reverse2: 0x21 });
  addRow(run, "BrushPatternStyle", 62, { NextIndex: 61, ImageNumber: 1, ImageIndex: imageIndex(73) });
  addRow(run, "BrushPatternStyle", 63, { NextIndex: 0, ImageNumber: 0 });
  addRow(run, "BrushPatternImage", 71, { NextIndex: 72, Mipmap: pictureOf(41) });
  addRow(run, "BrushPatternImage", 72, { NextIndex: 0, Mipmap: pictureOf(42) });
  addRow(run, "BrushPatternImage", 73, { NextIndex: 71, Mipmap: pictureOf(43) });
  addRow(run, "BrushPatternImage", 74, { NextIndex: 0, Mipmap: pictureOf(41) });
}

/** 벡터 레이어 하나와 그림 레이어 셋. 획은 `styles`의 브러시 설정을 쓴다. */
const tipSpec = (styles: readonly number[], afterBuild: (run: BrushRun) => void): FixtureDocumentSpec => ({
  layers: [{ id: FIXTURE_ROOT_ID, children: [2, 41, 42, 43] }, { id: 2, name: "pen", layerType: 0 }, ...PICTURES],
  vectorLists: [{ id: 21, layerId: 2, role: "stroke", data: encodeVectorData(styles.map(stroke)) }],
  afterBuild,
});

interface TipRead {
  readonly result: ClipDocumentImportResult;
  readonly tips: ReadonlyMap<number, ClipBrushTips>;
  readonly textures: ReadonlyMap<number, ClipBrushTexture>;
  readonly warnings: string[][];
  readonly unsupported: string[][];
  readonly requests: readonly ClipSqliteSelect[];
}

/** 표준 표에 `change`를 더한 문서를 가져와 끝 모양 결과만 본다. */
async function read(change?: (run: BrushRun) => void, reader: NodeSqliteOptions = {}, options: Partial<ClipDocumentImportOptions> = {}, styles: readonly number[] = [11, 12]): Promise<TipRead> {
  const log = newLog();
  const spec = tipSpec(styles, (run) => {
    standardTips(run);
    change?.(run);
  });
  const result = await importSpec(spec, { decodePixels: false, vectorBrushStyles: true, vectorBrushPictures: true, ...options, openSqlite: createNodeSqliteOpener({ ...reader, log }) });
  return {
    result,
    tips: result.brushPictures?.tips ?? new Map(),
    textures: result.brushPictures?.textures ?? new Map(),
    warnings: messages(result.warnings),
    unsupported: messages(result.unsupported.filter((issue) => issue.code.startsWith("clip-tip"))),
    requests: log.selects.filter(({ table }) => table.startsWith("BrushPattern")),
  };
}

const sql =
  (statement: string, ...params: readonly FixtureSqlValue[]) =>
  (run: BrushRun): void =>
    run(statement, ...params);

/** 묶음의 그림을 번호로(빈자리는 null) 적은 것. */
const imageIds = (tips: ClipBrushTips | undefined): (number | null)[] | undefined => tips?.images.map((image) => image?.id ?? null);

// ---------------------------------------------------------------------------
// 읽기
// ---------------------------------------------------------------------------

describe("importChunkedSqliteDocument: 끝 모양 묶음(vectorBrushPictures)", () => {
  it("브러시 설정이 쓰는 묶음을 차례와 뒤집기, 그림의 화소와 함께 싣는다", async () => {
    const { tips, warnings, unsupported } = await read();
    expect([warnings, unsupported]).toEqual([[], []]);
    expect([...tips.keys()]).toEqual([61, 62]);
    expect(tips.get(61)).toMatchObject({ id: 61, order: 3, flips: 0x21 });
    expect(tips.get(62)).toMatchObject({ id: 62, order: 0, flips: 0 });

    const [gray, colored] = tips.get(61)!.images;
    expect(gray).toMatchObject({ id: 72, width: 2, height: 4, isColored: false });
    expect([...gray!.data.subarray(0, 12)]).toEqual([100, 100, 100, 200, 101, 101, 101, 200, 102, 102, 102, 200]);
    expect(colored).toMatchObject({ id: 71, width: 3, height: 2, isColored: true });
    expect([...colored!.data.subarray(12)]).toEqual([0, 20, 30, 255, 10, 20, 30, 254, 20, 20, 30, 253]);
    // 불투명도만 저장한 그림은 검은 그림이다.
    expect(tips.get(62)!.images).toEqual([{ id: 73, width: 5, height: 1, isColored: false, data: Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 50, 0, 0, 0, 100, 0, 0, 0, 150, 0, 0, 0, 200]) }]);
  });

  it("옵션이 하나라도 꺼져 있으면 null이고, 그림을 쓰는 설정이 없으면 표를 묻지 않고 빈 결과다", async () => {
    for (const options of [{ vectorBrushPictures: false }, { vectorBrushStyles: false }]) {
      const { result, requests } = await read(undefined, {}, options);
      expect([result.brushPictures, requests]).toEqual([null, []]);
    }
    for (const change of [sql("UPDATE BrushStyle SET StyleFlag = 0x20"), sql("UPDATE BrushStyle SET PatternStyle = 0")]) {
      const { tips, requests, warnings } = await read(change);
      expect([tips, requests, warnings]).toEqual([new Map(), [], []]);
    }
  });

  it("벡터 객체가 쓰는 설정의 묶음만 읽는다", async () => {
    const { tips } = await read(undefined, {}, {}, [12]);
    expect([...tips.keys()]).toEqual([62]);
  });

  it("이중 브러시의 둘째 설정이 쓰는 묶음도 읽는다", async () => {
    const { tips } = await read(
      (run) => {
        addBrushColumns(run, { DualStyleIndex: "INTEGER" });
        run("UPDATE BrushStyle SET StyleFlag = 0, DualStyleIndex = 12 WHERE MainId = 11");
      },
      {},
      {},
      [11],
    );
    expect([...tips.keys()]).toEqual([62]);
  });

  it("레이어의 화소를 풀거나 싱크로 넘길 때도 그림은 결과에만 온전한 크기로 싣는다", async () => {
    const delivered: string[] = [];
    const sunk = await read(undefined, {}, { decodePixels: true, pixelSink: ({ id }) => void delivered.push(String(id)) });
    // 불투명도만 있는 레이어 43은 레이어로서는 풀지 않는다. 끝 모양 그림은 싱크에 따로 넘기지 않는다.
    expect(delivered.sort()).toEqual(["41", "42"]);
    expect(sunk.tips.get(62)!.images[0]).toMatchObject({ width: 5, height: 1 });

    const decoded = await read(undefined, {}, { decodePixels: true });
    expect(imageIds(decoded.tips.get(61))).toEqual([72, 71]);
    expect(layerNamed(decoded.result, "색").pixels).not.toBeNull();
    expect(layerNamed((await read()).result, "색").pixels).toBeNull();
  });
});

describe("importChunkedSqliteDocument: 끝 모양 묶음의 칸", () => {
  it("NULL 칸과 없는 열은 0이고, 옛 열 Reverse는 보지 않는다", async () => {
    const nulls = await read(sql("UPDATE BrushPatternStyle SET ImageNumber = NULL, OrderType = NULL, Reverse2 = NULL WHERE MainId = 61"));
    expect(nulls.tips.get(61)).toEqual({ id: 61, order: 0, flips: 0, images: [] });

    const absent = await read((run) => {
      run("ALTER TABLE BrushPatternStyle DROP COLUMN OrderType");
      run("ALTER TABLE BrushPatternStyle RENAME COLUMN Reverse2 TO Reverse");
    });
    expect([absent.tips.get(61)?.order, absent.tips.get(61)?.flips, absent.warnings]).toEqual([0, 0, []]);
  });

  it("ImageIndex는 ImageNumber장만 읽고 남는 바이트는 보지 않는다", async () => {
    const { tips, warnings } = await read(sql("UPDATE BrushPatternStyle SET ImageIndex = ? WHERE MainId = 62", Uint8Array.of(...imageIndex(73, 71), 9)));
    expect([imageIds(tips.get(62)), warnings]).toEqual([[73], []]);
  });

  it("CSP가 읽기를 그만두는 묶음은 싣지 않고 알린다", async () => {
    const refused = (why: string): string[] => ["clip-tip-images-invalid", `끝 모양 묶음 61의 ${why} 싣지 않았다(CSP는 이런 행에서 캔버스 읽기를 그만둔다)`];
    for (const [change, why] of [
      [sql("UPDATE BrushPatternStyle SET ImageNumber = 3 WHERE MainId = 61"), "ImageIndex가 그림 3장의 번호보다 짧아"],
      [sql("UPDATE BrushPatternStyle SET ImageIndex = NULL WHERE MainId = 61"), "ImageIndex가 그림 2장의 번호보다 짧아"],
      [sql("UPDATE BrushPatternStyle SET ImageNumber = -1 WHERE MainId = 61"), "ImageNumber가 음수라"],
    ] as const) {
      const { tips, warnings } = await read(change);
      expect([[...tips.keys()], warnings]).toEqual([[62], [refused(why)]]);
    }
  });

  it("수가 아닌 칸이 있는 묶음은 싣지 않고 알린다", async () => {
    for (const column of ["ImageNumber", "OrderType", "Reverse2"]) {
      const { tips, warnings } = await read(sql(`UPDATE BrushPatternStyle SET ${column} = 'x' WHERE MainId = 61`));
      expect([...tips.keys()]).toEqual([62]);
      expect(warnings).toEqual([["clip-tip-images-invalid", "끝 모양 묶음 61의 ImageNumber·OrderType·Reverse2 가운데 수가 아닌 칸이 있어 싣지 않았다(판독기의 규칙이다)"]]);
    }
  });

  it("그림이 한도보다 많은 묶음은 싣지 않고, 한도까지는 싣는다", async () => {
    const limit = CLIP_BRUSH_TIP_LIMITS.maxImagesPerStyle;
    const fill = (count: number) => sql("UPDATE BrushPatternStyle SET ImageNumber = ?, ImageIndex = ? WHERE MainId = 61", count, imageIndex(...new Array<number>(count).fill(71)));
    const full = await read(fill(limit));
    expect([full.tips.get(61)?.images.length, full.unsupported]).toEqual([limit, []]);
    const over = await read(fill(limit + 1));
    expect([[...over.tips.keys()], over.unsupported]).toEqual([[62], [["clip-tip-too-many-images", `끝 모양 묶음 61의 그림이 ${limit + 1}장이라 한도 ${limit}장을 넘어 싣지 않았다`]]]);
  });
});

describe("importChunkedSqliteDocument: 끝 모양의 사슬과 그림", () => {
  it("사슬에 없는 묶음은 싣지 않고 알린다", async () => {
    const { tips, warnings } = await read(sql("UPDATE BrushStyle SET PatternStyle = 63 WHERE MainId = 11"));
    expect([...tips.keys()]).toEqual([62]);
    expect(warnings).toEqual([["clip-tip-style-unresolved", "브러시 설정이 가리키는 끝 모양 묶음 63가 BrushPatternStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다"]]);
  });

  it("사슬에 없는 그림의 자리는 비워 두고 알린다", async () => {
    const { tips, warnings } = await read(sql("UPDATE BrushPatternStyle SET ImageNumber = 4, ImageIndex = ? WHERE MainId = 61", imageIndex(74, 71, 99, 72)));
    expect(imageIds(tips.get(61))).toEqual([null, 71, null, 72]);
    expect(warnings).toEqual([["clip-tip-image-unresolved", "끝 모양 묶음이 가리키는 그림 2장이 관리자 사슬에 없어 그 자리를 비워 두었다"]]);
  });

  it("화소를 찾지 못한 그림의 자리도 비워 두고 알린다", async () => {
    const lost = (id: number, why: string): string[] => ["clip-tip-image-unreadable", `브러시 그림 ${id}을 읽지 못했다: ${why}`];
    const NOT_FOUND = "화소를 담은 밉맵이나 오프스크린을 찾지 못했다";
    for (const [change, why] of [
      [sql("UPDATE BrushPatternImage SET Mipmap = NULL WHERE MainId = 72"), NOT_FOUND],
      [sql("UPDATE BrushPatternImage SET Mipmap = 0 WHERE MainId = 72"), NOT_FOUND],
      [sql("UPDATE BrushPatternImage SET Mipmap = 'x' WHERE MainId = 72"), NOT_FOUND],
      [sql("DELETE FROM MipmapInfo WHERE MainId = (SELECT BaseMipmapInfo FROM Mipmap WHERE MainId = ?)", pictureOf(42)), NOT_FOUND],
      [sql("DELETE FROM Offscreen WHERE LayerId = 42"), "오프스크린 행이 없다"],
    ] as const) {
      const { tips, unsupported } = await read(change);
      expect([imageIds(tips.get(61)), unsupported]).toEqual([[null, 71], [lost(72, why)]]);
    }
    const broken = await read(sql("UPDATE Offscreen SET Attribute = x'00' WHERE LayerId = 42"));
    expect(imageIds(broken.tips.get(61))).toEqual([null, 71]);
    expect(broken.unsupported.map(([code]) => code)).toEqual(["clip-tip-image-unreadable"]);
  });

  it("같은 화소를 가리키는 그림 둘을 각각 싣는다", async () => {
    const { tips, unsupported } = await read(sql("UPDATE BrushPatternImage SET Mipmap = ? WHERE MainId = 72", pictureOf(41)));
    expect(unsupported).toEqual([]);
    const [first, second] = tips.get(61)!.images;
    expect([first?.id, second?.id, first?.width, second?.width]).toEqual([72, 71, 3, 3]);
    expect(first?.data).toBe(second?.data);
  });

  it("Mipmap 열이나 그림 표가 없으면 그림을 비워 두고 묶음은 싣는다", async () => {
    const noColumn = await read(sql("ALTER TABLE BrushPatternImage DROP COLUMN Mipmap"));
    expect([imageIds(noColumn.tips.get(61)), noColumn.unsupported.length]).toEqual([[null, null], 3]);
    const noTable = await read(sql("DROP TABLE BrushPatternImage"));
    expect(imageIds(noTable.tips.get(62))).toEqual([null]);
    expect(noTable.warnings).toEqual([["clip-tip-table-missing", "BrushPatternImage 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다"]]);
  });

  it("묶음 표나 관리자 행이 없으면 알리고 빈 결과다", async () => {
    const noTable = await read(sql("DROP TABLE BrushPatternStyle"));
    expect([noTable.tips, noTable.warnings]).toEqual([new Map(), [["clip-tip-table-missing", "BrushPatternStyle 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다"]]]);
  });

  it("판독기가 실패하면 알리고 나머지 가져오기는 계속하며, 중단은 그대로 던진다", async () => {
    for (const failAt of ["BrushPatternStyle", "BrushPatternImage"]) {
      const { tips, warnings, result } = await read(undefined, { transformRows: (request, rows) => {
        if (request.table === failAt) throw new Error("디스크 오류");
        return rows;
      } });
      expect(tips.size).toBe(0);
      expect(warnings.map(([code]) => code)).toEqual(["clip-tip-unreadable"]);
      expect([result.layers.length, result.brushStyles?.size]).toEqual([4, 2]);
    }
    const stopped = new DOMException("취소", "AbortError");
    const controller = new AbortController();
    const canceled = read(undefined, { transformRows: (request, rows) => {
      if (request.table === "BrushPatternStyle") controller.abort(stopped);
      return rows;
    } }, { signal: controller.signal });
    await expect(canceled).rejects.toThrow();
  });
});

describe("importChunkedSqliteDocument: 종이 질감", () => {
  /** 브러시 설정 11과 12가 끝 모양 대신 질감 `first`와 `second`를 쓴다. */
  const textured =
    (first: number, second: number, change?: (run: BrushRun) => void) =>
    (run: BrushRun): void => {
      addBrushColumns(run, { TexturePattern: "INTEGER", TextureFlag: "INTEGER" });
      run("UPDATE BrushStyle SET StyleFlag = 0, TextureFlag = 1, TexturePattern = ? WHERE MainId = 11", first);
      run("UPDATE BrushStyle SET StyleFlag = 0, TextureFlag = 0x311, TexturePattern = ? WHERE MainId = 12", second);
      change?.(run);
    };

  it("설정이 바로 가리키는 그림의 불투명도를 묶음 표 없이 읽는다", async () => {
    const { tips, textures, warnings, unsupported, requests } = await read(textured(71, 72));
    expect([tips.size, warnings, unsupported]).toEqual([0, [], []]);
    expect(textures).toEqual(
      new Map([
        [71, { id: 71, width: 3, height: 2, alpha: Uint8Array.from([255, 254, 253, 255, 254, 253]) }],
        [72, { id: 72, width: 2, height: 4, alpha: new Uint8Array(8).fill(200) }],
      ]),
    );
    expect(requests.map(({ table }) => table)).not.toContain("BrushPatternStyle");
  });

  it("질감을 켜지 않았거나 그림을 가리키지 않는 설정은 그림을 읽지 않는다", async () => {
    for (const change of [textured(71, 72, sql("UPDATE BrushStyle SET TextureFlag = 0x310")), textured(0, 0)]) {
      const { textures, requests, warnings } = await read(change);
      expect([textures, requests, warnings]).toEqual([new Map(), [], []]);
    }
  });

  it("한 그림을 끝 모양과 질감이 함께 쓸 수 있다", async () => {
    const { tips, textures } = await read(textured(73, 73, sql("UPDATE BrushStyle SET StyleFlag = 0x10 WHERE MainId = 12")));
    expect(imageIds(tips.get(62))).toEqual([73]);
    expect([...textures]).toEqual([[73, { id: 73, width: 5, height: 1, alpha: Uint8Array.from([0, 50, 100, 150, 200]) }]]);
  });

  it("이중 브러시의 둘째 설정이 쓰는 질감도 읽는다", async () => {
    const { textures } = await read(
      textured(71, 72, (run) => {
        addBrushColumns(run, { DualStyleIndex: "INTEGER" });
        run("UPDATE BrushStyle SET TextureFlag = 0, DualStyleIndex = 12 WHERE MainId = 11");
      }),
      {},
      {},
      [11],
    );
    expect([...textures.keys()]).toEqual([72]);
  });

  it("사슬에 없거나 읽지 못한 질감은 싣지 않고 알린다", async () => {
    const outside = await read(textured(74, 72));
    expect([[...outside.textures.keys()], outside.warnings]).toEqual([[72], [["clip-tip-texture-unresolved", "브러시 설정이 가리키는 종이 질감 1장이 관리자 사슬에 없어 싣지 않았다"]]]);
    const lost = await read(textured(71, 72, sql("DELETE FROM Offscreen WHERE LayerId = 42")));
    expect([[...lost.textures.keys()], lost.unsupported]).toEqual([[71], [["clip-tip-image-unreadable", "브러시 그림 72을 읽지 못했다: 오프스크린 행이 없다"]]]);
  });

  it("질감은 불투명도만 남겨 출력 예산을 덜 쓴다", async () => {
    // 그림 71은 24바이트, 72는 32바이트로 풀린다. 71을 6바이트로 줄여야 72를 풀 자리가 남는다.
    const limits = { maxDecodedBytes: 38 };
    const kept = await read(textured(71, 72), {}, { limits });
    expect([[...kept.textures.keys()], kept.unsupported]).toEqual([[71, 72], []]);
    const both = await read(textured(71, 72, sql("UPDATE BrushStyle SET StyleFlag = 0x10 WHERE MainId = 11")), {}, { limits });
    expect(both.unsupported.map(([code]) => code)).toEqual(["clip-tip-image-unreadable"]);
  });
});
