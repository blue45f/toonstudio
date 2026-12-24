/** 여러 쪽짜리 CLIP 작품 가져오기: 파일과 쪽의 짝짓기, 차례, 한도, 손실 묶기. */
import { describe, expect, it, vi } from "vitest";

import type { ClipDocumentImportResult } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { ClipDocumentError } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import type { ClipWork, ClipWorkPage } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-work-pages";
import { buildClipWork, fixtureWorkNodes } from "../../../../../../tests/corpus/formats/chunked-sqlite-work-fixtures";
import { clipBrushStyle, clipDocument, clipLayer, clipStroke, clipVectorList } from "./clip-convert-test-kit";
import { importStudioClip, StudioClipImportError } from "./clip-interchange";
import { CLIP_PRINT_FRAME_NOTICE } from "./clip-print-frame-convert";
import { CLIP_RULER_NOTICE } from "./clip-ruler-convert";
import { studioClipWorkFiles } from "./clip-work-files";
import { clipWorkPageName, importStudioClipWork, type StudioClipWorkImportOptions } from "./clip-work-import";

const MiB = 1024 * 1024;

/** 시험용 페이지 파일의 내용. `images`는 그림 레이어 수다. */
interface PageSpec {
  readonly width?: number;
  readonly height?: number;
  readonly images?: number;
  readonly fails?: string;
  readonly warnings?: ClipDocumentImportResult["warnings"];
  readonly unsupported?: ClipDocumentImportResult["unsupported"];
  readonly models?: number;
}

/** `bytes`는 파일의 크기다. 모자라면 공백으로 채운다. */
const file = (name: string, spec: PageSpec = {}, bytes = 0): File => new File([JSON.stringify(spec).padEnd(bytes)], name);
const link = (fileName: string, number: number, extra: Partial<ClipWorkPage> = {}): ClipWorkPage => ({ path: [fileName], isDoublePage: false, numbers: [{ kind: "body", number }], ...extra });
const workOf = (pages: readonly ClipWorkPage[], extra: Partial<ClipWork> = {}): ClipWork => ({ pages, isBoundOnRight: false, isVertical: false, warnings: [], ...extra });

async function readPage(bytes: Uint8Array, { pixelSink }: { readonly pixelSink: (delivery: { index: number; id: number; target: "pixels"; extent: { x: number; y: number; width: number; height: number }; data: Uint8Array }) => void | Promise<void> }): Promise<ClipDocumentImportResult> {
  const { width = 200, height = 100, images = 1, models = 0, fails, warnings = [], unsupported = [] } = JSON.parse(new TextDecoder().decode(bytes)) as PageSpec;
  if (fails !== undefined) throw new ClipDocumentError(fails, "database-invalid");
  const extent = { x: 0, y: 0, width: 4, height: 4 };
  const layers = Array.from({ length: images + models }, (_value, index) =>
    index < images
      ? clipLayer({ index, kind: "raster", extent, colorMode: "color", initialPixel: [0, 0, 0, 0] })
      : clipLayer({ index, kind: "other" }));
  for (let index = 0; index < images; index += 1) await pixelSink({ index, id: index + 1, target: "pixels", extent, data: new Uint8Array(64).fill(200) });
  const document = clipDocument(layers);
  return { ...document, canvas: { ...document.canvas, widthValue: width, heightValue: height, width, height }, warnings, unsupported };
}

function options(extra: Partial<StudioClipWorkImportOptions> = {}): StudioClipWorkImportOptions {
  let id = 0;
  return {
    canvasWidth: 100, createId: () => `id-${(id += 1)}`, maxEmbeddedBytes: MiB, maxPages: 10,
    encodeRgba: async () => "data:image/png;base64,AAAA", readClipDocument: readPage,
    readWork: async () => workOf([link("page0001.clip", 1), link("page0003.clip", 2), link("page0002.clip", 3)]),
    ...extra,
  };
}

const notes = (result: Awaited<ReturnType<typeof importStudioClipWork>>, category: "pages" | "editability" = "pages"): readonly string[] =>
  (result.lossPreview.constraints ?? []).filter((item) => item.category === category).map(({ message }) => message);

async function failure(run: Promise<unknown>): Promise<StudioClipImportError> {
  const error: unknown = await run.then(() => null, (cause: unknown) => cause);
  if (!(error instanceof StudioClipImportError)) throw new Error("StudioClipImportError가 아니다", { cause: error });
  return error;
}

const WORK = file("책.cmc");

describe("studioClipWorkFiles", () => {
  const named = (...names: readonly string[]): readonly string[] | null => studioClipWorkFiles(names.map((name) => ({ name })))?.map(({ name }) => name) ?? null;

  it("작품 파일이 있거나 페이지 파일이 둘 이상이면 한 작품으로 본다", () => {
    expect(named("a.clip")).toBeNull();
    expect(named("a.png", "b.psd")).toBeNull();
    expect(named()).toBeNull();
    expect(named("책.CMC")).toEqual(["책.CMC"]);
    expect(named("a.clip", "b.CLIP")).toEqual(["a.clip", "b.CLIP"]);
    expect(named("a.clip", "메모.txt", "책.cmc")).toEqual(["a.clip", "책.cmc"]);
  });
});

describe("clipWorkPageName", () => {
  it("쪽 번호와 표지를 이름으로 적는다", () => {
    const name = (...numbers: readonly (readonly ["cover" | "body", number])[]): string => clipWorkPageName(numbers.map(([kind, number]) => ({ kind, number })));
    expect(name(["body", 3])).toBe("3쪽");
    expect(name(["body", 2], ["body", 3])).toBe("2–3쪽");
    expect([1, 2, 3, 4].map((number) => name(["cover", number]))).toEqual(["앞표지", "앞표지 안쪽", "뒤표지 안쪽", "뒤표지"]);
    expect(name(["cover", 4], ["cover", 1])).toBe("뒤표지·앞표지");
    expect(name(["cover", 2], ["body", 1])).toBe("앞표지 안쪽·1쪽");
  });
});

describe("importStudioClipWork", () => {
  it("작품 파일이 정한 차례대로 페이지를 만든다", async () => {
    const result = await importStudioClipWork([file("page0001.clip"), file("page0002.clip"), file("page0003.clip"), WORK], options());
    expect(result.pages.map(({ name, result: { fileName } }) => [name, fileName])).toEqual([["1쪽", "page0001.clip"], ["2쪽", "page0003.clip"], ["3쪽", "page0002.clip"]]);
    expect(result).toMatchObject({ fileName: "책.cmc", nextFileName: null });
    expect(result.pages.every(({ pageWidth }) => pageWidth === null)).toBe(true);
    expect(result.lossPreview).toMatchObject({
      format: "clip", formatLabel: "CLIP STUDIO PAINT 작품 (.cmc·.clip)", fileName: "책.cmc", source: { pageCount: 3, layerCount: 3 }, result: { pageCount: 3, layerCount: 3 },
      proxy: { enabled: false, originalRetained: false },
    });
    expect(notes(result)).toEqual([]);
  });

  it("앱이 쓰는 sqlite-wasm으로 실제 작품 파일을 읽는다", async () => {
    const { default: loadSqlite } = await import("@sqlite.org/sqlite-wasm");
    const bytes = buildClipWork({ project: { ProjectRootCanvasNode: 1, ComicBindPosition: 1, ComicShowStyle: 0 }, nodes: fixtureWorkNodes([{ NextIndex: 4 }, { NextIndex: 0 }, { NextIndex: 3 }]) });
    const files = [new File([bytes.slice().buffer], "책.cmc"), ...["page0001.clip", "page0002.clip", "page0003.clip"].map((name) => file(name))];
    const { readWork: _readWork, ...rest } = options({ loadSqlite: loadSqlite as unknown as NonNullable<StudioClipWorkImportOptions["loadSqlite"]> });
    const result = await importStudioClipWork(files, rest);
    expect(result.pages.map(({ result: { fileName } }) => fileName)).toEqual(["page0001.clip", "page0003.clip", "page0002.clip"]);
    expect(notes(result)).toEqual(["오른쪽에서 묶는 책이에요. 책으로 내보낼 때 제본 방향을 우철로 골라 주세요."]);
    expect(await failure(importStudioClipWork([new File([bytes.slice(0, 2000).buffer], "책.cmc"), file("a.clip")], rest))).toMatchObject({ code: "decode", message: expect.stringContaining("작품 파일(.cmc)을 읽지 못했어요") });
  });

  it("대소문자와 유니코드 정규화가 달라도 유일한 이름만 연결한다", async () => {
    const readWork = async () => workOf([link("한글 Page.clip", 1), link("page0002.clip", 2)]);
    const result = await importStudioClipWork([WORK, file("한글 page.CLIP".normalize("NFD")), file("PAGE0002.clip", { width: 60 })], options({ readWork }));
    expect(result.pages.map(({ result: { sourceWidth } }) => sourceWidth)).toEqual([200, 60]);
    const collision = await failure(importStudioClipWork([WORK, file("한글 page.CLIP".normalize("NFD")), file("PAGE0002.clip", { width: 60 }), file("page0002.clip", { width: 70 })], options({ readWork })));
    expect(collision).toMatchObject({ code: "invalid-file", message: expect.stringContaining("같은 이름") });
  });

  it("서로 다른 작품 경로의 동일 파일 이름을 하나의 그림으로 복제하지 않는다", async () => {
    const readWork = async () => workOf([link("page.clip", 1, { path: ["a", "page.clip"] }), link("page.clip", 2, { path: ["b", "page.clip"] })]);
    expect(await failure(importStudioClipWork([WORK, file("page.clip")], options({ readWork })))).toMatchObject({ code: "invalid-file" });
  });

  it("한 쪽 파일을 가리키는 중복 작품 노드를 별도 그림으로 복제하지 않는다", async () => {
    const readWork = async () => workOf([link("page.clip", 1), link("page.clip", 2)]);
    expect(await failure(importStudioClipWork([WORK, file("page.clip")], options({ readWork })))).toMatchObject({ code: "invalid-file" });
  });

  it("작품과 쪽 파일은 크기 초과 시 arrayBuffer 할당 전에 차단한다", async () => {
    const workFile = file("big.cmc", {}, 128);
    const pageFile = file("big.clip", {}, 128);
    const workRead = vi.spyOn(workFile, "arrayBuffer");
    const pageRead = vi.spyOn(pageFile, "arrayBuffer");
    expect(await failure(importStudioClipWork([workFile, pageFile], options({ limits: { maxSourceBytes: 64 } })))).toMatchObject({ code: "limit" });
    expect(await failure(importStudioClip(pageFile, options({ limits: { maxSourceBytes: 64 } })))).toMatchObject({ code: "limit" });
    expect(workRead).not.toHaveBeenCalled();
    expect(pageRead).not.toHaveBeenCalled();
  });

  it("고르지 않은 페이지는 빼고 알린다", async () => {
    const pages = Array.from({ length: 9 }, (_value, index) => link(`page${index + 1}.clip`, index + 1));
    const some = await importStudioClipWork([WORK, file("page2.clip"), file("page5.clip")], options({ readWork: async () => workOf(pages) }));
    expect(some.pages.map(({ name }) => name)).toEqual(["2쪽", "5쪽"]);
    expect(some.lossPreview).toMatchObject({ source: { pageCount: 9 }, result: { pageCount: 2 } });
    expect(notes(some)).toEqual(["파일을 고르지 않은 페이지는 빼고 가져와요: 1쪽, 3쪽, 4쪽, 6쪽, 7쪽 등 7페이지"]);
    const without = async (count: number) => notes(await importStudioClipWork([WORK, ...pages.slice(count).map(({ path }) => file(path[0]!))], options({ readWork: async () => workOf(pages) })));
    expect(await without(5)).toEqual(["파일을 고르지 않은 페이지는 빼고 가져와요: 1쪽, 2쪽, 3쪽, 4쪽, 5쪽"]);
    expect(await without(1)).toEqual(["파일을 고르지 않은 페이지는 빼고 가져와요: 1쪽"]);
    expect(await without(0)).toEqual([]);
  });

  it("쪽에 관한 알림은 다음에 할 일부터 늘어놓는다", async () => {
    const readWork = async () => workOf([link("a.clip", 1), link("없음.clip", 2), link("b.clip", 3), link("c.clip", 4)], { isBoundOnRight: true, warnings: [{ code: "clip-work-page-unlinked", message: "쪽 하나를 뺐다", scope: "semantic" }] });
    const result = await importStudioClipWork([WORK, file("a.clip", { fails: "손상" }), file("b.clip"), file("c.clip"), file("남음.clip")], options({ readWork, maxPages: 1 }));
    expect(result.lossPreview.constraints!.filter(({ category }) => category === "pages").map(({ severity, message }) => [severity, message.slice(0, 18)])).toEqual([
      ["warning", "프로젝트에 넣을 수 있는 페이지가"], ["warning", "파일을 고르지 않은 페이지는 빼고"], ["warning", "가져오지 못해 빼는 페이지 1쪽:"],
      ["notice", "작품에 들어 있지 않은 .clip"], ["notice", "쪽 하나를 뺐다"], ["notice", "오른쪽에서 묶는 책이에요. 책으로"],
    ]);
  });

  it("작품의 모든 페이지와 크기 확인 재시도가 하나의 자 읽기 예산을 공유한다", async () => {
    const budgets: unknown[] = [];
    const readClipDocument: NonNullable<StudioClipWorkImportOptions["readClipDocument"]> = async (bytes, readOptions) => {
      budgets.push(readOptions.rulerTraversalBudget);
      expect(readOptions.rulerTraversalBudget).toBeDefined();
      return readPage(bytes, readOptions);
    };
    const result = await importStudioClipWork([file("1.clip"), file("2.clip"), file("3.clip")], options({ readClipDocument }));
    expect(result.pages).toHaveLength(3);
    expect(budgets.length).toBeGreaterThanOrEqual(3);
    expect(new Set(budgets).size).toBe(1);
  });

  it("자를 지닌 페이지가 있으면 켜는 곳을 한 번만 알린다", async () => {
    const readClipDocument: NonNullable<StudioClipWorkImportOptions["readClipDocument"]> = async (bytes, readOptions) => {
      const document = await readPage(bytes, readOptions);
      const isPlain = document.canvas.width === 60;
      return { ...document, rulers: isPlain ? [] : [{ kind: "radial", layerIndex: 0, snaps: true, isShown: true, range: "canvas", x: 100, y: 40 }] };
    };
    const { pages, lossPreview } = await importStudioClipWork([file("1.clip"), file("2.clip", { width: 60 }), file("3.clip")], options({ readClipDocument }));
    expect(pages.map(({ result }) => result.drawingAssist?.advanced.rulers.length ?? null)).toEqual([1, null, 1]);
    expect(lossPreview.constraints!.filter(({ message }) => message === CLIP_RULER_NOTICE)).toHaveLength(1);
    expect(notes(await importStudioClipWork([file("1.clip"), file("2.clip")], options()), "editability")).not.toContain(CLIP_RULER_NOTICE);
  });

  it("재단 안내선을 쪽의 폭에 맞춰 옮기고, 숨기는 곳을 한 번만 알린다", async () => {
    const box = (x: number, width: number) => ({ x, y: 50, width, height: 400 });
    const readClipDocument: NonNullable<StudioClipWorkImportOptions["readClipDocument"]> = async (bytes, readOptions) => {
      const document = await readPage(bytes, readOptions);
      const left = { trim: box(100, 800), bleed: 30, inner: null };
      return { ...document, printFrames: document.canvas.width === 1000 ? [left] : document.canvas.width === 2000 ? [left, { ...left, trim: box(1100, 800) }] : null };
    };
    const readWork = async () => workOf([link("a.clip", 1), link("b.clip", 2, { isDoublePage: true, numbers: [{ kind: "body", number: 2 }, { kind: "body", number: 3 }] }), link("c.clip", 4)]);
    const files = [WORK, file("a.clip", { width: 1000, height: 500 }), file("b.clip", { width: 2000, height: 500 }), file("c.clip")];
    const { pages, lossPreview } = await importStudioClipWork(files, options({ readWork, readClipDocument, canvasWidth: 500 }));
    const half = (x: number) => ({ trim: { x, y: 25, width: 400, height: 200 }, bleed: 15, inner: null });
    // 펼침면은 두 배 폭으로 바꾸므로 한 쪽의 재단선이 다른 쪽과 같은 크기로 남는다.
    expect(pages.map(({ result }) => result.printFrames)).toEqual([[half(50)], [half(50), half(550)], null]);
    expect(lossPreview.constraints!.filter(({ message }) => message.includes("재단"))).toEqual([{ category: "editability", severity: "notice", message: CLIP_PRINT_FRAME_NOTICE }]);
    expect(notes(await importStudioClipWork([file("1.clip"), file("2.clip")], options()), "editability")).not.toContain(CLIP_PRINT_FRAME_NOTICE);
  });

  it("맨 아래에 놓는 용지도 요소로 센다", async () => {
    const readClipDocument: NonNullable<StudioClipWorkImportOptions["readClipDocument"]> = async (bytes, readOptions) => {
      const document = await readPage(bytes, readOptions);
      // 색 있는 용지 위의 곱하기는 용지와 섞이므로 용지의 색을 사각형으로도 놓는다.
      return { ...document, layers: [clipLayer({ ...document.layers[0]!, compositeRaw: 2, compositeMode: "multiply" }), clipLayer({ index: 1, kind: "paper", drawColorEnabled: true, drawColor: { r: 255, g: 0, b: 0 } })] };
    };
    const { pages, lossPreview } = await importStudioClipWork([file("1.clip"), file("2.clip")], options({ readClipDocument }));
    expect(pages.map(({ result }) => [result.paper?.element !== null, result.elements.length])).toEqual([[true, 1], [true, 1]]);
    expect(lossPreview.result.layerCount).toBe(4);
    // 용지의 알림은 두 페이지에서 같으므로 한 번만, 원본에 관한 알림의 바로 앞에 둔다.
    expect(lossPreview.constraints!.filter(({ category }) => category === "editability").map(({ message }) => message)).toEqual([expect.stringContaining("용지"), expect.stringContaining("원본 .clip 파일은")]);
  });

  it("펼침면은 두 배 폭으로 바꾸고, 폭은 저장 한도를 넘지 않는다", async () => {
    const readWork = async () => workOf([link("a.clip", 1), link("b.clip", 2, { isDoublePage: true, numbers: [{ kind: "body", number: 2 }, { kind: "body", number: 3 }] })]);
    const files = [WORK, file("a.clip", { width: 1000, height: 500 }), file("b.clip", { width: 2000, height: 500 })];
    const { pages } = await importStudioClipWork(files, options({ readWork, canvasWidth: 720 }));
    expect(pages.map(({ name, pageWidth, result }) => [name, pageWidth, result.canvasWidth, result.canvasHeight])).toEqual([["1쪽", null, 720, 360], ["2–3쪽", 1440, 1440, 360]]);
    expect((await importStudioClipWork(files, options({ readWork, canvasWidth: 3000 }))).pages[1]!.pageWidth).toBe(4000);
  });

  it("작품 파일이 없으면 파일 이름의 번호 차례로 늘어놓는다", async () => {
    const result = await importStudioClipWork([file("그림10.clip"), file("그림2.clip"), file("그림1.CLIP")], options());
    expect(result.pages.map(({ name }) => name)).toEqual(["그림1", "그림2", "그림10"]);
    expect(result.fileName).toBe(".clip 파일 3개");
    expect(notes(result)).toEqual([]);
  });

  it("읽지 못하거나 저장 한도를 넘는 페이지는 빼고 나머지를 가져온다", async () => {
    const readWork = async () => workOf([link("a.clip", 1), link("b.clip", 2), link("c.clip", 3)]);
    const result = await importStudioClipWork([WORK, file("a.clip", { fails: "표가 없다" }), file("b.clip"), file("c.clip", { width: 100, height: 100_001 })], options({ readWork }));
    expect(result.pages.map(({ name }) => name)).toEqual(["2쪽"]);
    expect(notes(result)).toEqual([expect.stringMatching(/^가져오지 못해 빼는 페이지 1쪽: 표가 없다/u), expect.stringMatching(/^가져오지 못해 빼는 페이지 3쪽: 적용될 페이지 높이 100,001px/u)]);
    const many = Array.from({ length: 8 }, (_value, index) => file(`${index}.clip`, index === 7 ? {} : { fails: "손상" }));
    const messages = notes(await importStudioClipWork(many, options()));
    expect(messages).toHaveLength(6);
    expect(messages.at(-1)).toBe("가져오지 못한 페이지가 2개 더 있어요.");
    expect(notes(await importStudioClipWork(many.slice(2), options()))).toHaveLength(5);
  });

  it("브라우저가 열지 못하는 파일도 그 쪽만 빼고 나머지를 가져온다", async () => {
    const lost = Object.assign(file("a.clip"), { arrayBuffer: async () => { throw new DOMException("The requested file could not be read", "NotReadableError"); } });
    const readWork = async () => workOf([link("a.clip", 1), link("b.clip", 2)]);
    const result = await importStudioClipWork([WORK, lost, file("b.clip")], options({ readWork }));
    expect(result.pages.map(({ name }) => name)).toEqual(["2쪽"]);
    expect(notes(result)).toEqual([expect.stringMatching(/^가져오지 못해 빼는 페이지 1쪽: 파일을 열지 못했어요/u)]);
  });

  it("넣을 수 있는 페이지 수나 그림의 크기를 넘기 전까지만 바꾼다", async () => {
    const files = Array.from({ length: 5 }, (_value, index) => file(`page${index + 1}.clip`));
    const byPages = await importStudioClipWork(files, options({ maxPages: 3 }));
    expect([byPages.pages.length, byPages.nextFileName]).toEqual([3, "page4.clip"]);
    expect(notes(byPages)).toEqual(["프로젝트에 넣을 수 있는 페이지가 3개 남아 거기까지만 바꿨어요. page4(page4.clip)부터는 이번 것을 넣은 뒤 다시 골라 주세요."]);
    // 그림 하나가 0.5MB라 셋째에서 1MB를 넘는다.
    const image = "x".repeat(MiB / 2);
    const byBytes = await importStudioClipWork(files, options({ encodeRgba: async () => image }));
    expect([byBytes.pages.length, byBytes.nextFileName]).toEqual([2, "page3.clip"]);
    expect(notes(byBytes)[0]).toMatch(/^이 기기에서 한 번에 넣을 수 있는 그림이 1MB라 거기까지만 바꿨어요\. page3/u);
    expect((await importStudioClipWork(files, options({ maxPages: 5 }))).nextFileName).toBeNull();
  });

  describe("그림의 촘촘함", () => {
    // 원본은 페이지 1px에 10화소다. 그림 하나는 두 배로 줄였을 때 `unit`자이고, 다른 비율에서는 표본에서 잰 만큼 커지거나 작아진다.
    const PAGE = { width: 1000, height: 500 };
    const COST = new Map([[1, 4], [0.2, 1], [0.15, 0.67], [0.1, 0.36]]);
    /** 둘만 있어도 원본으로는 넘칠 것으로 보는 파일의 크기. */
    const HEAVY = MiB / 4 + 1;
    async function run(files: readonly File[], unit: number, extra: Partial<StudioClipWorkImportOptions> = {}) {
      const shares: number[] = [];
      const encodeRgba = async (_rgba: Uint8Array, _width: number, _height: number, share: number): Promise<string> => {
        const rounded = Math.round(share * 1000) / 1000;
        shares.push(rounded);
        return "x".repeat(Math.round(unit * (COST.get(rounded) ?? 1)));
      };
      return { result: await importStudioClipWork(files, options({ encodeRgba, ...extra })), shares };
    }
    const pages = (count: number, bytes = 200): readonly File[] => Array.from({ length: count }, (_value, index) => file(`${index + 1}.clip`, PAGE, bytes));
    const resolution = ({ lossPreview }: Awaited<ReturnType<typeof importStudioClipWork>>): readonly string[] => lossPreview.constraints!.filter(({ category }) => category === "resolution").map(({ message }) => message);

    it("파일이 가벼우면 원본으로 바꿔 보고, 전체가 들어가면 그대로 쓴다", async () => {
      const { result, shares } = await run(pages(2), MiB / 10);
      expect(shares).toEqual([1, 1]);
      expect(resolution(result)).toEqual([]);
      // 파일 크기의 합이 한도의 절반이면 아직 가볍다.
      expect((await run(pages(2, MiB / 4), MiB / 10)).shares).toEqual([1, 1]);
    });

    it("원본으로 넘치면 줄여서 다시 잰다", async () => {
      expect((await run(pages(4), MiB / 5)).shares).toEqual([1, 0.2, 0.2, 0.2, 0.2]);
      // 줄인 크기로 어림하면 들어갈 것 같아도, 원본이 넘친 것을 이미 보았다.
      const COSTLY = new Map([[1, 9], [0.2, 1]]);
      const shares: number[] = [];
      const encodeRgba = async (_rgba: Uint8Array, _width: number, _height: number, share: number): Promise<string> => { shares.push(share); return "x".repeat((MiB / 10) * (COSTLY.get(share) ?? 1)); };
      await importStudioClipWork(pages(2), options({ encodeRgba }));
      expect(shares).toEqual([1, 0.2, 0.2]);
    });

    it("파일이 무거우면 줄인 것부터 바꿔 보고, 원본도 들어가면 다시 바꾼다", async () => {
      const { result, shares } = await run(pages(2, HEAVY), MiB / 10);
      expect(shares).toEqual([0.2, 1, 1]);
      expect(resolution(result)).toEqual([]);
    });

    it("넘치면 두 배, 1.5배, 같은 크기 가운데 들어가는 가장 큰 것으로 줄인다", async () => {
      const two = await run(pages(4, HEAVY), MiB / 5);
      expect(two.shares).toEqual([0.2, 0.2, 0.2, 0.2]);
      expect(resolution(two.result)).toEqual(["한 번에 들어가도록 큰 그림을 페이지 크기의 2배로 줄였어요. 페이지를 나눠 고르면 더 선명하게 들어와요."]);
      const between = await run(pages(4, HEAVY), MiB / 4);
      expect(between.shares).toEqual([0.2, 0.15, 0.15, 0.15, 0.15]);
      expect(resolution(between.result)[0]).toContain("페이지 크기의 1.5배로");
      const same = await run(pages(4, HEAVY), MiB / 2);
      expect(same.shares).toEqual([0.2, 0.1, 0.1, 0.1, 0.1]);
      expect(resolution(same.result)[0]).toContain("페이지 크기로 줄였어요");
      expect(same.result.pages).toHaveLength(4);
    });

    it("가장 많이 줄여도 넘치면 넘치기 전까지만 바꾼다", async () => {
      const { result } = await run(pages(4), MiB);
      expect([result.pages.length, result.nextFileName]).toEqual([2, "3.clip"]);
    });

    it("쪽 하나가 줄이고도 한도를 넘으면 그 쪽만 뺀다", async () => {
      const { result, shares } = await run([file("1.clip", PAGE, 100), file("2.clip", { ...PAGE, images: 4 }, 200), file("3.clip", PAGE, 100)], MiB * 0.8);
      expect(shares).toEqual([1, 1, 1, 1, 0.2, 0.2, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]);
      expect(result.pages.map(({ name }) => name)).toEqual(["1", "3"]);
      expect([result.nextFileName, notes(result)]).toEqual([null, [expect.stringMatching(/^가져오지 못해 빼는 페이지 2: 검증된 이미지 2MB가/u)]]);
    });

    it("가장 큰 파일로 재고, 파일 크기에 견주어 전체를 어림한다", async () => {
      // 큰 파일 하나와 그 10분의 1인 파일 셋: 전체는 큰 것의 1.3배다. 그림의 크기는 모두 같게 둔다.
      const files = [1, 10, 1, 1].map((share, index) => file(`${index + 1}.clip`, PAGE, share * 50_000));
      const seen: number[] = [];
      const readClipDocument: NonNullable<StudioClipWorkImportOptions["readClipDocument"]> = async (bytes, readOptions) => { seen.push(bytes.length); return readPage(bytes, readOptions); };
      expect((await run(files, MiB / 5, { readClipDocument })).shares).toEqual([0.2, 0.2, 0.2, 0.2]);
      expect(seen).toEqual([500_000, 50_000, 50_000, 50_000]);
      // 재지 않은 쪽에는 1할의 여유를 둔다: 1 + 0.3 × 1.1 = 1.33배.
      expect((await run(files, MiB / 1.32, {})).shares.slice(0, 2)).toEqual([0.2, 0.15]);
      expect((await run(files, MiB / 1.34, {})).shares.slice(0, 2)).toEqual([0.2, 0.2]);
    });

    it("읽지 못하는 쪽은 빼고, 그다음으로 큰 쪽으로 잰다", async () => {
      const readClipDocument = vi.fn(readPage);
      const { result, shares } = await run([file("1.clip", { fails: "손상" }, 900), ...pages(3).slice(1)], MiB / 100, { readClipDocument });
      expect(shares).toEqual([1, 1]);
      expect(readClipDocument).toHaveBeenCalledTimes(3);
      expect(result.pages.map(({ name }) => name)).toEqual(["2", "3"]);
      expect(notes(result)).toEqual([expect.stringContaining("가져오지 못해 빼는 페이지 1: ")]);
    });

    it("한 쪽뿐이면 원본이 들어가는지만 보고, 넘치면 줄인다", async () => {
      const single = (unit: number) => run([WORK, file("1.clip", PAGE, MiB)], unit, { readWork: async () => workOf([link("1.clip", 1)]) });
      expect((await single(MiB / 4)).shares).toEqual([1]);
      expect((await single(MiB / 2)).shares).toEqual([1, 0.2]);
      expect((await single(MiB * 1.4)).shares).toEqual([1, 0.2, 0.15]);
    });

    it("화면보다 조금 큰 그림은 줄이지 않고, 재 본 것을 다시 쓴다", async () => {
      const strips = Array.from({ length: 3 }, (_value, index) => file(`${index + 1}.clip`, { width: 110, height: 900 }, HEAVY));
      const { result, shares } = await run(strips, MiB / 8);
      expect(shares).toEqual([1, 1, 1]);
      expect(result.pages).toHaveLength(2);
      expect(resolution(result)).toEqual([]);
      // 두 배로는 그대로지만 같은 크기로는 줄어드는 그림은 다시 바꾼다.
      const sheets = Array.from({ length: 3 }, (_value, index) => file(`${index + 1}.clip`, { width: 200, height: 900 }, HEAVY));
      expect((await run(sheets, MiB / 8)).shares).toEqual([1, 0.5, 0.5, 0.5]);
    });
  });

  it("같은 까닭의 손실을 페이지를 가로질러 한 줄로 묶는다", async () => {
    const notice = { code: "clip-canvas-resolution-default", message: "해상도가 없어 72dpi로 읽었어요.", scope: "metadata" } as const;
    const unread = { code: "clip-layer-kind-unknown", message: "종류를 알 수 없는 레이어예요.", scope: "semantic" } as const;
    const result = await importStudioClipWork([file("1.clip", { models: 2, warnings: [notice], unsupported: [unread, unread] }), file("2.clip", { models: 1, warnings: [notice] }), file("3.clip")], options());
    const lines = result.lossPreview.constraints!.filter(({ category }) => category === "editability");
    expect(lines.map(({ message, severity }) => [severity, message])).toEqual([
      ["warning", expect.stringMatching(/ · 2페이지의 레이어 3개$/u)],
      ["notice", "해상도가 없어 72dpi로 읽었어요. · 2페이지의 알림 2개"],
      ["warning", "종류를 알 수 없는 레이어예요. · 1페이지의 알림 2개"],
      ["notice", expect.stringContaining("원본 .clip 파일은 프로젝트에 보관되지 않아요")],
    ]);
  });

  it("걸친 페이지 수가 같으면 많이 나온 까닭부터 보인다", async () => {
    const issue = (code: string, message: string) => ({ code, message, scope: "metadata" as const });
    const result = await importStudioClipWork([file("1.clip", { warnings: [issue("a", "드문 알림"), issue("b", "잦은 알림"), issue("b", "잦은 알림")] }), file("2.clip")], options());
    expect(notes(result, "editability").slice(0, 2)).toEqual(["잦은 알림 · 1페이지의 알림 2개", "드문 알림 · 1페이지의 알림 1개"]);
  });

  it("손실 창의 크기는 가장 넓은 페이지의 것이다", async () => {
    const { lossPreview } = await importStudioClipWork([file("1.clip", { width: 400, height: 100 }), file("2.clip", { width: 300, height: 600 }), file("3.clip", { width: 50, height: 50 })], options());
    expect(lossPreview).toMatchObject({ source: { width: 300, height: 600 }, result: { width: 100, height: 200 } });
  });

  it("까닭이 많으면 여러 페이지에 걸친 것부터 보이고 나머지는 수만 알린다", async () => {
    const warnings = Array.from({ length: 14 }, (_value, index) => ({ code: `code-${index}`, message: `알림 ${index}`, scope: "metadata" as const }));
    const result = await importStudioClipWork([file("1.clip", { warnings }), file("2.clip", { warnings: warnings.slice(13) })], options());
    const lines = notes(result, "editability");
    expect(lines[0]).toBe("알림 13 · 2페이지의 알림 2개");
    expect(lines).toHaveLength(14);
    expect(lines[12]).toBe("그 밖의 알림 2가지가 더 있어요. 페이지 파일을 하나씩 가져오면 모두 볼 수 있어요.");
    const exact = notes(await importStudioClipWork([file("1.clip", { warnings: warnings.slice(0, 12) }), file("2.clip")], options()), "editability");
    expect(exact).toHaveLength(13);
    expect(exact.some((line) => line.startsWith("그 밖의 알림"))).toBe(false);
  });

  it("오른쪽에서 묶는 책과 읽지 못한 노드를 알린다", async () => {
    const files = [WORK, file("a.clip")];
    const pages = [link("a.clip", 1)];
    const warnings = [{ code: "clip-work-node-missing", message: "쪽 목록이 끊겼다", scope: "semantic" as const }];
    const messages = async (extra: Partial<ClipWork>): Promise<readonly string[]> => notes(await importStudioClipWork(files, options({ readWork: async () => workOf(pages, extra) })));
    expect(await messages({ isBoundOnRight: true, warnings })).toEqual(["쪽 목록이 끊겼다", expect.stringContaining("제본 방향을 우철로")]);
    expect(await messages({ isBoundOnRight: true, isVertical: true })).toEqual([]);
  });

  it("이미지로 바뀐 획이 있는 페이지가 하나라도 있으면 손실 창에 알린다", async () => {
    const stroke = clipStroke([{ x: 1, y: 1 }, { x: 40, y: 20 }], 9, { brushStyleId: 1 });
    const brushStyles = new Map([[1, clipBrushStyle({}, { Hardness: 0.5 })]]);
    const readClipDocument: NonNullable<StudioClipWorkImportOptions["readClipDocument"]> = async (bytes, readOptions) => {
      const document = await readPage(bytes, readOptions);
      if (bytes.length < 100) return document;
      return { ...document, brushStyles, layers: [clipLayer({ index: 0, kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [stroke])], listsTruncated: false } })] };
    };
    const flag = async (...sizes: readonly number[]): Promise<boolean | undefined> =>
      (await importStudioClipWork(sizes.map((size, index) => file(`${index + 1}.clip`, { images: 0 }, size)), options({ readClipDocument }))).lossPreview.clipRasterizedStrokes;
    expect(await flag(0, 200)).toBe(true);
    expect(await flag(0, 0)).toBe(false);
  });

  it("바꾸는 동안 몇 번째 페이지인지 알린다", async () => {
    const onProgress = vi.fn();
    await importStudioClipWork([file("1.clip"), file("2.clip", { fails: "손상" }), file("3.clip")], options({ onProgress }));
    // 처음 것은 그림의 촘촘함을 재는 동안이다.
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([1, 1, 2, 3].map((page) => ({ page, total: 3 })));
  });

  it("작품 파일만 고르면 함께 골라야 할 파일을 알려 준다", async () => {
    expect(await failure(importStudioClipWork([WORK], options()))).toMatchObject({ code: "invalid-file", message: expect.stringContaining("같은 폴더의 페이지 파일 3개(page0001.clip 등)를") });
    expect((await failure(importStudioClipWork([WORK, file("다른 그림.clip")], options({ readWork: async () => workOf([link("한 장.clip", 1)]) })))).message).toContain("페이지 파일 1개(한 장.clip)를");
    expect(await failure(importStudioClipWork([WORK], options({ readWork: async () => workOf([]) })))).toMatchObject({ code: "invalid-file", message: expect.stringContaining("페이지를 찾지 못했어요") });
    expect((await failure(importStudioClipWork([WORK, file("둘째.cmc"), file("page0001.clip")], options()))).message).toContain("하나만 골라 주세요");
  });

  it("손상된 작품 파일과 취소를 구별한다", async () => {
    expect(await failure(importStudioClipWork([WORK, file("a.clip")], options({ readWork: async () => { throw new Error("손상"); } })))).toMatchObject({ code: "decode", message: expect.stringContaining("작품 파일(.cmc)을 읽지 못했어요") });
    expect((await failure(importStudioClipWork([WORK], options({ readWork: async () => { throw new ClipDocumentError("중단", "aborted"); } })))).code).toBe("cancelled");
    expect((await failure(importStudioClipWork([WORK, file("page0001.clip")], options({ signal: AbortSignal.abort() })))).code).toBe("cancelled");
    const interrupted = new AbortController();
    expect((await failure(importStudioClipWork([WORK], options({ signal: interrupted.signal, readWork: async () => { interrupted.abort(); throw new Error("끊김"); } })))).code).toBe("cancelled");
    const controller = new AbortController();
    const onProgress = ({ page }: { readonly page: number }): void => { if (page === 2) controller.abort(); };
    expect((await failure(importStudioClipWork([file("1.clip"), file("2.clip")], options({ signal: controller.signal, onProgress })))).code).toBe("cancelled");
  });

  it("가져온 페이지가 하나도 없으면 첫 까닭을 알린다", async () => {
    expect((await failure(importStudioClipWork([file("1.clip", { fails: "첫 페이지 손상" }), file("2.clip", { fails: "둘째 손상" })], options()))).message).toContain("첫 페이지 손상");
    expect(await failure(importStudioClipWork([file("1.clip"), file("2.clip")], options({ maxPages: 0 })))).toMatchObject({ code: "decode", message: "페이지를 더 넣을 수 없어요." });
  });
});
