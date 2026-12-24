/** `.clip`의 재단 설정: 단위, 쪽의 좌우, 펼침면과 맞붙임, 보이지 않는 설정, 손상된 값. */
import { describe, expect, it, vi } from "vitest";

import { importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { printFrameDocument, type FixtureCropFrame } from "../../../../tests/corpus/formats/chunked-sqlite-print-frame-fixtures";
import { openNodeSqlite } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_PRINT_FRAME_MAX_PIXELS, type ClipPrintFrame } from "../chunked-sqlite-print-frame";

import type { FixtureDocumentSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";

async function read(cropFrame: FixtureCropFrame, canvas?: FixtureDocumentSpec["canvas"]): Promise<{ readonly frames: readonly ClipPrintFrame[] | null; readonly codes: readonly string[] }> {
  const { printFrames, warnings } = await importSpec(printFrameDocument(cropFrame, canvas), { printFrames: true });
  return { frames: printFrames, codes: warnings.map(({ code }) => code).filter((code) => code.startsWith("clip-print-frame")) };
}

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
/** 화소로 적은 한 쪽짜리 설정: 재단선 800×1200, 도련 30, 기본 틀 700×1100. */
const PAGE = { CropFrameOptionFlag: 0x2, CropFrameShow: 1, CropFrameWidth: 800, CropFrameHeight: 1200, CropFrameDitch: 30, CropFrameInnerWidth: 700, CropFrameInnerHeight: 1100 } as const;
const CANVAS = { width: 1000, height: 1500 } as const;
const SPREAD_CANVAS = { width: 2000, height: 1500 } as const;
const trims = ({ frames }: { readonly frames: readonly ClipPrintFrame[] | null }) => frames?.map(({ trim }) => [trim.x, trim.x + trim.width]);

describe("readClipPrintFrames", () => {
  it("재단선과 기본 틀을 캔버스 가운데에 놓는다", async () => {
    expect(await read(PAGE, CANVAS)).toEqual({ frames: [{ trim: box(100, 150, 800, 1200), bleed: 30, inner: box(150, 200, 700, 1100) }], codes: [] });
    // 기본 틀은 폭이나 높이 하나만 비어도 없는 것이다.
    for (const cleared of ["CropFrameInnerWidth", "CropFrameInnerHeight"]) expect((await read({ ...PAGE, [cleared]: 0 }, CANVAS)).frames).toEqual([{ trim: box(100, 150, 800, 1200), bleed: 30, inner: null }]);
    // 없는 열은 0이다.
    expect((await read({ CropFrameOptionFlag: 0, CropFrameShow: 1, CropFrameWidth: 10, CropFrameHeight: 20 }, CANVAS)).frames).toEqual([{ trim: box(495, 740, 10, 20), bleed: 0, inner: null }]);
  });

  it("길이를 제 단위와 캔버스의 해상도로 바꾸고, 반올림하기 전의 캔버스에 놓는다", async () => {
    // 공식 샘플의 용지와 재단 크기. 캔버스는 3541×5016화소로 반올림된다.
    const { frames } = await read(
      { ...PAGE, CropFrameUnitKind: 2, CropFrameWidth: 210, CropFrameHeight: 297, CropFrameDitch: 3, CropFrameInnerWidth: 180, CropFrameInnerHeight: 268 },
      { unit: 2, width: 257, height: 364, resolution: 350 },
    );
    const [frame] = frames!;
    const mm = 350 / 25.4;
    expect([frame!.trim.x, frame!.trim.y, frame!.trim.width, frame!.trim.height, frame!.bleed, frame!.inner!.x, frame!.inner!.y].map((value) => value / mm)).toEqual([23.5, 33.5, 210, 297, 3, 38.5, 48].map((value) => expect.closeTo(value, 9)));
    expect(frame!.trim.x).toBeCloseTo(323.82, 2);
  });

  it.each([[0, 100], [1, 100 / 2.54], [2, 100 / 25.4], [3, 100], [4, 100 / 6], [5, 100 / 72]])("단위 %i의 길이 1은 100dpi에서 %f화소다", async (unit, pixels) => {
    const scale = unit === 0 ? 100 : 1;
    const { frames } = await read({ ...PAGE, CropFrameUnitKind: unit, CropFrameWidth: scale, CropFrameHeight: 2 * scale, CropFrameDitch: 3 * scale, CropFrameInnerWidth: 0 }, { ...CANVAS, resolution: 100 });
    expect([frames![0]!.trim.width, frames![0]!.trim.height, frames![0]!.bleed]).toEqual([1, 2, 3].map((value) => expect.closeTo(value * pixels, 9)));
  });

  it("어긋난 만큼 옮기되, 오른쪽 쪽에서는 가로만 뒤집는다", async () => {
    const moved = { ...PAGE, CropFrameCropOffsetX: 7, CropFrameCropOffsetY: -9, CropFrameInnerOffsetX: 10, CropFrameInnerOffsetY: 5 };
    expect((await read(moved, CANVAS)).frames).toEqual([{ trim: box(107, 141, 800, 1200), bleed: 30, inner: box(167, 196, 700, 1100) }]);
    expect((await read({ ...moved, CropFrameOptionFlag: 0x4 }, CANVAS)).frames).toEqual([{ trim: box(93, 141, 800, 1200), bleed: 30, inner: box(133, 196, 700, 1100) }]);
  });

  describe("펼침면", () => {
    it("쪽마다 가운데에 놓고, 오른쪽 쪽의 가로를 뒤집는다", async () => {
      const spread = { ...PAGE, CropFrameOptionFlag: 0x1 };
      expect((await read(spread, SPREAD_CANVAS)).frames).toEqual([
        { trim: box(100, 150, 800, 1200), bleed: 30, inner: box(150, 200, 700, 1100) },
        { trim: box(1100, 150, 800, 1200), bleed: 30, inner: box(1150, 200, 700, 1100) },
      ]);
      const moved = (await read({ ...spread, CropFrameCropOffsetX: 7, CropFrameInnerOffsetX: 10 }, SPREAD_CANVAS)).frames!;
      expect(moved.map(({ trim, inner }) => [trim.x, inner!.x])).toEqual([[107, 167], [1093, 1133]]);
    });

    it("맞붙이면 두 재단선이 책등에서 만나고, 맞붙이는 폭만큼 떨어지거나 겹친다", async () => {
      const joined = { ...PAGE, CropFrameOptionFlag: 0x11 };
      expect((await read(joined, SPREAD_CANVAS)).frames).toEqual([
        { trim: box(200, 150, 800, 1200), bleed: 30, inner: box(250, 200, 700, 1100) },
        { trim: box(1000, 150, 800, 1200), bleed: 30, inner: box(1050, 200, 700, 1100) },
      ]);
      expect(trims(await read({ ...joined, CropFrameMergeDitch: 20 }, SPREAD_CANVAS))).toEqual([[190, 990], [1010, 1810]]);
      expect(trims(await read({ ...joined, CropFrameMergeDitch: -8 }, SPREAD_CANVAS))).toEqual([[204, 1004], [996, 1796]]);
      // 한 쪽짜리에서는 맞붙임을 보지 않는다.
      expect(trims(await read({ ...joined, CropFrameOptionFlag: 0x10, CropFrameMergeDitch: 20 }, CANVAS))).toEqual([[100, 900]]);
    });
  });

  it("설정이 없거나, 보이지 않거나, 애니메이션 캔버스면 알리지 않고 비운다", async () => {
    const none = { frames: null, codes: [] };
    expect(await read({}, CANVAS)).toEqual(none);
    const { CropFrameOptionFlag: _flag, ...withoutFlag } = PAGE;
    const { CropFrameShow: _show, ...withoutShow } = PAGE;
    expect(await read(withoutFlag, CANVAS)).toEqual(none);
    expect(await read(withoutShow, CANVAS)).toEqual(none);
    for (const change of [{ CropFrameOptionFlag: null }, { CropFrameShow: 0 }, { CropFrameShow: null }, { CropFrameOptionFlag: 0x10000 }, { CropFrameOptionFlag: 0x12002 }, { CropFrameWidth: 0 }, { CropFrameHeight: null }]) {
      expect(await read({ ...PAGE, ...change }, CANVAS), JSON.stringify(change)).toEqual(none);
    }
    // 크기가 없으면 모르는 단위도 문제가 아니다.
    expect(await read({ CropFrameOptionFlag: 0, CropFrameShow: 1, CropFrameUnitKind: 99, CropFrameWidth: 0, CropFrameHeight: 0 }, CANVAS)).toEqual(none);
  });

  it.each<[string, FixtureCropFrame]>([
    ["정수가 아닌 종류", { CropFrameOptionFlag: 2.5 }],
    ["글자로 적은 종류", { CropFrameOptionFlag: "2" }],
    ["글자로 적은 보이기", { CropFrameShow: "1" }],
    ["끝없는 보이기", { CropFrameShow: Number.POSITIVE_INFINITY }],
    ["모르는 단위", { CropFrameUnitKind: 9 }],
    ["정수가 아닌 단위", { CropFrameUnitKind: 0.5 }],
    ["글자로 적은 단위", { CropFrameUnitKind: "mm" }],
    ["글자로 적은 크기", { CropFrameWidth: "800" }],
    ["바이트로 적은 자리", { CropFrameCropOffsetX: new Uint8Array(400) }],
    ["음수 크기", { CropFrameHeight: -1200 }],
    ["음수 도련", { CropFrameDitch: -1 }],
    ["음수 기본 틀", { CropFrameInnerWidth: -700 }],
    ["끝없는 크기", { CropFrameWidth: Number.POSITIVE_INFINITY }],
    ["아주 큰 크기", { CropFrameWidth: 1e300 }],
    ["화소로 바꾸면 넘치는 크기", { CropFrameWidth: 1.7e308, CropFrameUnitKind: 3 }],
    ["아주 먼 자리", { CropFrameInnerOffsetY: -1e12 }],
    ["아주 큰 도련", { CropFrameDitch: 1e9 }],
  ])("%s이면 재단선만 버리고 한 번 알린다", async (_name, change) => {
    const { printFrames, warnings, canvas } = await importSpec(printFrameDocument({ ...PAGE, ...change }, CANVAS), { printFrames: true });
    expect(printFrames).toBeNull();
    expect(warnings).toEqual([expect.objectContaining({ code: "clip-print-frame-invalid", message: expect.stringMatching(/^재단 설정의 .+ 재단선을 읽지 않았다$/u) })]);
    expect(canvas).toMatchObject(CANVAS);
  });

  it("자리와 크기는 한도까지 받는다", async () => {
    const max = CLIP_PRINT_FRAME_MAX_PIXELS;
    const small = { ...PAGE, CropFrameWidth: 10, CropFrameHeight: 10, CropFrameInnerWidth: 0 };
    const accepts = async (change: FixtureCropFrame): Promise<boolean> => (await read({ ...small, ...change }, CANVAS)).frames !== null;
    // 폭 10의 상자는 어긋나지 않으면 x가 495, y가 745다.
    for (const [column, edge] of [["CropFrameWidth", max], ["CropFrameHeight", max], ["CropFrameDitch", max], ["CropFrameCropOffsetX", max - 495], ["CropFrameCropOffsetX", -max - 495], ["CropFrameCropOffsetY", max - 745], ["CropFrameCropOffsetY", -max - 745]] as const) {
      expect([await accepts({ [column]: edge }), await accepts({ [column]: edge + Math.sign(edge) })], column).toEqual([true, false]);
    }
  });

  it("여는 캔버스의 설정만 읽는다", async () => {
    const spec = printFrameDocument(PAGE, CANVAS);
    const { printFrames } = await importSpec({
      ...spec, canvasRows: 2,
      afterBuild: (run) => {
        spec.afterBuild?.(run);
        run('UPDATE "Canvas" SET "CropFrameWidth" = 400, "CropFrameOptionFlag" = 2, "CropFrameShow" = 1, "CropFrameHeight" = 400 WHERE "MainId" = 2');
        run('UPDATE "Layer" SET "CanvasId" = 2');
        run('CREATE TABLE "Project" ("ProjectCanvas")');
        run('INSERT INTO "Project" VALUES (2)');
      },
    }, { printFrames: true });
    expect(printFrames).toEqual([{ trim: box(300, 550, 400, 400), bleed: 0, inner: null }]);
  });

  it("청하지 않으면 읽지 않는다", async () => {
    const asked: string[] = [];
    const run = async (printFrames: boolean | undefined) => {
      asked.length = 0;
      const result = await importSpec(printFrameDocument(PAGE, CANVAS), {
        ...(printFrames === undefined ? {} : { printFrames }),
        openSqlite: async (bytes, context) => {
          const db = await openNodeSqlite(bytes, context);
          const select: typeof db.select = (request) => { asked.push(...request.columns.map(({ name }) => name)); return db.select(request); };
          return { tableColumns: (table) => db.tableColumns(table), select: vi.fn(select), close: () => db.close() };
        },
      });
      return [result.printFrames !== null, asked.some((name) => name.startsWith("CropFrame"))];
    };
    expect([await run(undefined), await run(false), await run(true)]).toEqual([[false, false], [false, false], [true, true]]);
  });
});
