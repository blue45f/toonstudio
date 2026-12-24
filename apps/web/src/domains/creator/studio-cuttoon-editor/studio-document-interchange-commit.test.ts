import { describe, expect, it, vi } from "vitest";

import { createDefaultStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { prepareStudioDocumentInterchangeCommit, type PendingStudioInterchangeImport } from "../project/document-interchange-commit";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import type { DrawEl } from "../studio-element-model";
import type { StudioClipImportResult } from "../workspace/clip-interchange";
import type { StudioInterchangeLossPreviewInput } from "../workspace/interchange-loss-preview";

import type { PageState } from "../project/page-state";

function ids(): () => string {
  let value = 0;
  return () => `new-${++value}`;
}

function page(id: string): PageState {
  return { id, elements: [], bg: "#fff", bgGrad: null, canvasH: 1_080 };
}

function blankPage(createId: () => string, canvasH: number): PageState {
  return { id: createId(), elements: [], bg: "#fff", bgGrad: null, canvasH };
}

describe("studio document interchange commit runtime", () => {
  it("places PSD layers on the current page and reports durable success", async () => {
    const result = await prepareStudioDocumentInterchangeCommit({
      kind: "psd",
      fileName: "episode.psd",
      preview: {} as never,
      result: {
        elements: [{ id: "psd-layer", type: "image" } as never],
        sourceWidth: 1_080,
        sourceHeight: 2_000,
        scale: 1,
        skipped: [],
      },
    }, {
      pages: [page("anchor")],
      anchorPageId: "anchor",
      choice: "current-page",
      canvasWidth: 1_080,
      createId: ids(),
      createBlankPage: blankPage,
      maxEmbeddedBytes: 1_000,
    });

    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]).toMatchObject({ canvasH: 2_000, elements: [{ id: "psd-layer" }] });
    expect(result).toMatchObject({ status: { tone: "good" }, psdStatus: { tone: "good" } });
  });

  it("creates a separately selected PSD page without mutating the source list", async () => {
    const source = [page("anchor")];
    const result = await prepareStudioDocumentInterchangeCommit({
      kind: "psd",
      fileName: "  컷 01.psd",
      preview: {} as never,
      result: {
        elements: [{ id: "psd-layer", type: "image" } as never],
        sourceWidth: 1_080,
        sourceHeight: 1_920,
        scale: 0.5,
        skipped: [{ code: "passthrough", params: { name: "텍스트", detail: "래스터화" } }],
      },
    }, {
      pages: source,
      anchorPageId: "anchor",
      choice: "new-page",
      canvasWidth: 1_080,
      createId: ids(),
      createBlankPage: blankPage,
      maxEmbeddedBytes: 1_000,
    });

    expect(source).toHaveLength(1);
    expect(result.pages[1]).toMatchObject({ id: "new-1", name: "  컷 01", canvasH: 960 });
    expect(result).toMatchObject({ selectedPageId: "new-1", status: { tone: "warn" } });
  });

  it("loads the archive apply runtime only after confirmation and merges ORA on the anchor", async () => {
    const loadArchiveApplyRuntime = vi.fn(async () => ({
      prepareStudioOpenRasterImportPage: vi.fn(async () => ({
        name: "ORA",
        canvasH: 2_400,
        elements: [{ id: "ora-layer", type: "image" } as never],
        groups: [{ id: "ora-group", name: "인물", collapsed: false }],
      })),
      prepareStudioCbzImportPages: vi.fn(),
    }));
    const result = await prepareStudioDocumentInterchangeCommit({
      kind: "ora",
      fileName: "episode.ora",
      preview: {} as never,
      result: { layers: [{}], warnings: [] } as never,
    }, {
      pages: [page("anchor")],
      anchorPageId: "anchor",
      choice: "current-page",
      canvasWidth: 1_080,
      createId: ids(),
      createBlankPage: blankPage,
      maxEmbeddedBytes: 1_000,
      loadArchiveApplyRuntime,
    });

    expect(loadArchiveApplyRuntime).toHaveBeenCalledOnce();
    expect(result.pages[0]).toMatchObject({
      canvasH: 2_400,
      elements: [{ id: "ora-layer" }],
      groups: [{ id: "ora-group" }],
    });
  });

  it("inserts every CBZ draft after the anchor and selects the first page", async () => {
    const loadArchiveApplyRuntime = vi.fn(async () => ({
      prepareStudioOpenRasterImportPage: vi.fn(),
      prepareStudioCbzImportPages: vi.fn(async () => [
        { name: "001", canvasH: 1_920, elements: [] },
        { name: "002", canvasH: 2_160, elements: [] },
      ]),
    }));
    const result = await prepareStudioDocumentInterchangeCommit({
      kind: "cbz",
      fileName: "episode.cbz",
      preview: {} as never,
      result: { pages: [{}, {}], warnings: [] } as never,
    }, {
      pages: [page("before"), page("anchor"), page("after")],
      anchorPageId: "anchor",
      choice: "new-page",
      canvasWidth: 1_080,
      createId: ids(),
      createBlankPage: blankPage,
      maxEmbeddedBytes: 1_000,
      loadArchiveApplyRuntime,
    });

    expect(result.pages.map((candidate) => candidate.id)).toEqual([
      "before",
      "anchor",
      "new-1",
      "new-2",
      "after",
    ]);
    expect(result).toMatchObject({ selectedPageId: "new-1", status: { tone: "good" } });
  });

  it("fails before loading an archive runtime when the anchor disappeared", async () => {
    const loadArchiveApplyRuntime = vi.fn();
    await expect(prepareStudioDocumentInterchangeCommit({
      kind: "cbz",
      fileName: "episode.cbz",
      preview: {} as never,
      result: { pages: [{}], warnings: [] } as never,
    }, {
      pages: [page("other")],
      anchorPageId: "missing",
      choice: "new-page",
      canvasWidth: 1_080,
      createId: ids(),
      createBlankPage: blankPage,
      maxEmbeddedBytes: 1_000,
      loadArchiveApplyRuntime,
    })).rejects.toThrow(/기준 페이지/u);
    expect(loadArchiveApplyRuntime).not.toHaveBeenCalled();
  });
});

describe("CLIP 원고 적용과 프로젝트 저장 한도", () => {
  function strokes(count: number, prefix = "clip"): DrawEl[] {
    return Array.from({ length: count }, (_, index) => ({
      id: `${prefix}-${index}`, type: "draw", points: [0, 0, 10, 10],
      stroke: "#000000", strokeWidth: 2, hidden: index % 2 === 0,
    }));
  }

  function clipImport(elements: DrawEl[], paper: StudioClipImportResult["paper"] = null): PendingStudioInterchangeImport {
    const preview: StudioInterchangeLossPreviewInput = {
      format: "clip", source: { pageCount: 1 }, result: { layerCount: elements.length },
    };
    return {
      kind: "clip", fileName: "artwork.clip", preview,
      result: {
        fileName: "artwork.clip", sourceWidth: 1_080, sourceHeight: 1_080,
        canvasWidth: 1_080, canvasHeight: 1_080, paper, drawingAssist: null, printFrames: null, elements, groups: [], skipped: [],
        summary: { layers: 2, converted: elements.length, skipped: 0, raster: 0, vector: 2, text: 0, adjustment: 0, fill: 0, frame: 0 },
        hasReducedPictures: false, codecNotices: [], originalFile: new File([], "artwork.clip"), lossPreview: preview,
      },
    };
  }

  function options(source: PageState[], choice: "new-page" | "current-page") {
    return {
      pages: source, anchorPageId: "anchor", choice,
      canvasWidth: 1_080, createId: ids(), createBlankPage: blankPage,
      maxEmbeddedBytes: 1_000,
    };
  }

  it.each([9_999, 10_000])("새 페이지의 %i개 요소와 숨긴 획을 저장하고 다시 읽는다", async (count) => {
    const elements = strokes(count);
    const source = [page("anchor")];
    const draft = await prepareStudioDocumentInterchangeCommit(clipImport(elements), options(source, "new-page"));
    const reopened = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile({ version: 2, pagesList: draft.pages })));
    expect(reopened.pagesList[1].elements).toEqual(elements);
    expect(reopened.pagesList[1].name).toBe("artwork");
    expect(source).toEqual([page("anchor")]);
  });

  describe("용지", () => {
    const ground: DrawEl = { id: "paper", type: "draw", kind: "rect", points: [0, 0, 1_080, 1_080], fill: "#faf0dc", stroke: "transparent", strokeWidth: 1 };
    const existing = strokes(1, "existing"), source = [{ ...page("anchor"), elements: existing }];

    it("새 페이지는 용지의 색을 배경으로 하고, 용지와 같은 색의 사각형이 있으면 맨 아래에 놓는다", async () => {
      const create = async (paper: StudioClipImportResult["paper"]) => (await prepareStudioDocumentInterchangeCommit(clipImport(strokes(2), paper), options(source, "new-page"))).pages[1];
      expect(await create({ color: "#faf0dc", element: ground })).toMatchObject({ bg: "#faf0dc", elements: [ground, ...strokes(2)] });
      expect(await create({ color: "#faf0dc", element: null })).toMatchObject({ bg: "#faf0dc", elements: strokes(2) });
      expect(await create(null)).toMatchObject({ bg: "#fff", elements: strokes(2) });
    });

    it("지금 페이지에 얹을 때는 배경도 사각형도 가져오지 않는다", async () => {
      const { pages } = await prepareStudioDocumentInterchangeCommit(clipImport(strokes(2), { color: "#faf0dc", element: ground }), options(source, "current-page"));
      expect(pages).toEqual([{ ...source[0], elements: [...existing, ...strokes(2)], groups: [] }]);
    });

    it("새 페이지에서는 사각형까지 저장 한도에 넣는다", async () => {
      const pending = clipImport(strokes(10_000), { color: "#faf0dc", element: ground });
      await expect(prepareStudioDocumentInterchangeCommit(pending, options([page("anchor")], "new-page"))).rejects.toThrow(/10,001개가 되어 저장 한도/u);
      await expect(prepareStudioDocumentInterchangeCommit(pending, options([page("anchor")], "current-page"))).resolves.toBeDefined();
    });
  });

  describe("자", () => {
    const drawingAssist = createDefaultStudioDrawingAssistDocument({ canvasWidth: 1_080, canvasHeight: 1_080 });
    const withRulers = (): PendingStudioInterchangeImport => {
      const pending = clipImport(strokes(1));
      return pending.kind === "clip" ? { ...pending, result: { ...pending.result, drawingAssist } } : pending;
    };

    it("새 페이지만 자를 지니고, 저장하고 다시 읽어도 남는다", async () => {
      const { pages } = await prepareStudioDocumentInterchangeCommit(withRulers(), options([page("anchor")], "new-page"));
      expect(pages[1]).toMatchObject({ drawingAssist });
      expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile({ version: 2, pagesList: pages }))).pagesList[1].drawingAssist).toEqual(drawingAssist);
      expect((await prepareStudioDocumentInterchangeCommit(clipImport(strokes(1)), options([page("anchor")], "new-page"))).pages[1]).not.toHaveProperty("drawingAssist");
    });

    it("지금 페이지에 얹을 때는 그 페이지의 자를 그대로 둔다", async () => {
      const { pages } = await prepareStudioDocumentInterchangeCommit(withRulers(), options([page("anchor")], "current-page"));
      expect(pages[0]).not.toHaveProperty("drawingAssist");
    });
  });

  describe("재단 안내선", () => {
    const printFrames = [{ trim: { x: 66, y: 94, width: 948, height: 832 }, bleed: 8.4, inner: null }];
    const withFrames = (): PendingStudioInterchangeImport => {
      const pending = clipImport(strokes(1));
      return pending.kind === "clip" ? { ...pending, result: { ...pending.result, printFrames } } : pending;
    };

    it("새 페이지만 재단 안내선을 지니고, 저장하고 다시 읽어도 남는다", async () => {
      const { pages } = await prepareStudioDocumentInterchangeCommit(withFrames(), options([page("anchor")], "new-page"));
      expect(pages[1]!.printFrames).toEqual(printFrames);
      expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile({ version: 2, pagesList: pages }))).pagesList[1].printFrames).toEqual(printFrames);
      expect((await prepareStudioDocumentInterchangeCommit(clipImport(strokes(1)), options([page("anchor")], "new-page"))).pages[1]).not.toHaveProperty("printFrames");
    });

    it("지금 페이지에 얹을 때는 가져오지 않고, 그 페이지의 것을 그대로 둔다", async () => {
      const { pages } = await prepareStudioDocumentInterchangeCommit(withFrames(), options([page("anchor")], "current-page"));
      expect(pages[0]).not.toHaveProperty("printFrames");
      const own = [{ ...printFrames[0]!, bleed: 0 }];
      const kept = await prepareStudioDocumentInterchangeCommit(withFrames(), options([{ ...page("anchor"), printFrames: own }], "current-page"));
      expect(kept.pages[0]!.printFrames).toEqual(own);
    });
  });

  describe("여러 쪽짜리 작품", () => {
    function work(pages: readonly { readonly name: string; readonly pageWidth: number | null; readonly pending: PendingStudioInterchangeImport }[], nextFileName: string | null = null): PendingStudioInterchangeImport {
      const preview: StudioInterchangeLossPreviewInput = { format: "clip", source: {}, result: {} };
      const results = pages.flatMap(({ name, pageWidth, pending }) => (pending.kind === "clip" ? [{ name, pageWidth, result: pending.result }] : []));
      return { kind: "clip-work", fileName: "책.cmc", preview, result: { fileName: "책.cmc", pages: results, nextFileName, lossPreview: preview } };
    }
    const cover = { name: "앞표지", pageWidth: null, pending: clipImport(strokes(1, "cover"), { color: "#faf0dc", element: null }) };
    const spread = { name: "2–3쪽", pageWidth: 2_160, pending: clipImport(strokes(2, "spread")) };

    it("기준 페이지 뒤에 차례대로 넣고 첫 페이지를 연다", async () => {
      const source = [page("anchor"), page("last")];
      const draft = await prepareStudioDocumentInterchangeCommit(work([cover, spread]), options(source, "new-page"));
      expect(draft.pages.map(({ id, name, elements }) => [name ?? id, elements.length])).toEqual([["anchor", 0], ["앞표지", 1], ["2–3쪽", 2], ["last", 0]]);
      expect(draft.pages[1]).toMatchObject({ bg: "#faf0dc", canvasH: 1_080 });
      expect(draft.pages[1]).not.toHaveProperty("canvasW");
      expect(draft.pages[2]).toMatchObject({ bg: "#fff", canvasW: 2_160 });
      expect(draft.selectedPageId).toBe(draft.pages[1]!.id);
      expect(draft.status).toEqual({ tone: "good", text: "CLIP 원고 2페이지를 현재 페이지 뒤에 추가했어요." });
      expect(source).toEqual([page("anchor"), page("last")]);
    });

    it("너비 360px 페이지에서 가져와도 펼친 쪽은 두 쪽 너비다", async () => {
      const createBlankPage = (createId: () => string, canvasH: number): PageState => ({ ...blankPage(createId, canvasH), canvasW: 360 });
      const draft = await prepareStudioDocumentInterchangeCommit(work([cover, { ...spread, pageWidth: 720 }]), { ...options([page("anchor")], "new-page"), createBlankPage });
      expect(draft.pages.slice(1).map(({ canvasW }) => canvasW)).toEqual([360, 720]);
    });

    it("확인 이후 취소되거나 저장 한도를 넘긴 여러 페이지는 한 장도 생성하지 않는다", async () => {
      const source = [page("anchor")];
      const createBlankPage = vi.fn(blankPage);
      const signal = AbortSignal.abort();
      await expect(prepareStudioDocumentInterchangeCommit(work([cover, spread]), { ...options(source, "new-page"), createBlankPage, signal })).rejects.toThrow();
      await expect(prepareStudioDocumentInterchangeCommit(work([cover, { ...spread, pending: clipImport(strokes(10_001)) }]), { ...options(source, "new-page"), createBlankPage })).rejects.toThrow(/저장 한도/u);
      const pending = work([cover, spread]);
      if (pending.kind !== "clip-work") throw new Error("작품 fixture 오류");
      const withImages = { ...pending, result: { ...pending.result, pages: pending.result.pages.map((item, i) => ({
        ...item, result: { ...item.result, elements: [{ id: `image-${i}`, type: "image" as const, src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 1, height: 1, rotation: 0 }] },
      })) } };
      await expect(prepareStudioDocumentInterchangeCommit(withImages, { ...options(source, "new-page"), createBlankPage, maxEmbeddedBytes: 30 })).rejects.toThrow(/이미지 포함 한도/u);
      const overPages = Array.from({ length: 199 }, (_, index) => page(index === 0 ? "anchor" : `page-${index}`));
      await expect(prepareStudioDocumentInterchangeCommit(work([cover, spread]), { ...options(overPages, "new-page"), createBlankPage })).rejects.toThrow(/페이지 저장 한도/u);
      expect(createBlankPage).not.toHaveBeenCalled();
      expect(source).toEqual([page("anchor")]);
    });

    it("미리보기에서 누락 페이지를 경고했다면 저장 상태도 경고를 유지한다", async () => {
      const pending = work([cover, spread]);
      const draft = await prepareStudioDocumentInterchangeCommit({ ...pending, preview: { ...pending.preview, constraints: [{ category: "pages", severity: "warning", message: "누락 페이지" }] } }, options([page("anchor")], "new-page"));
      expect(draft.status).toEqual({ tone: "warn", text: "CLIP 원고 2페이지를 현재 페이지 뒤에 추가했어요. 미리보기에서 안내한 제외 항목과 변환 손실을 확인해 주세요." });
    });

    it("남은 페이지가 있으면 이어서 가져올 수 있게 마지막 페이지를 열고 다음 파일을 알린다", async () => {
      const draft = await prepareStudioDocumentInterchangeCommit(work([cover, spread], "page0004.clip"), options([page("anchor")], "new-page"));
      expect(draft.selectedPageId).toBe(draft.pages[2]!.id);
      expect(draft.status).toEqual({ tone: "warn", text: "CLIP 원고 2페이지를 현재 페이지 뒤에 추가했어요. 이어서 page0004.clip부터 다시 골라 주세요." });
    });
  });

  it.each([10_001, 13_821])("저장 불가능한 %i개 요소는 새 페이지를 만들기 전에 거절한다", async (count) => {
    const source = [page("anchor")];
    const createBlankPage = vi.fn(blankPage);
    await expect(prepareStudioDocumentInterchangeCommit(
      clipImport(strokes(count)), { ...options(source, "new-page"), createBlankPage },
    )).rejects.toThrow(/저장 한도 10,000개/u);
    expect(createBlankPage).not.toHaveBeenCalled();
    expect(source).toEqual([page("anchor")]);
  });

  it("현재 페이지의 기존 요소까지 합산해 정확히 한도인 원고는 보존한다", async () => {
    const existing = strokes(2, "existing");
    const source = [{ ...page("anchor"), elements: existing }];
    const elements = strokes(9_998);
    const draft = await prepareStudioDocumentInterchangeCommit(clipImport(elements), options(source, "current-page"));
    const reopened = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile({ version: 2, pagesList: draft.pages })));
    expect(reopened.pagesList[0].elements).toEqual([...existing, ...elements]);
    expect(source[0].elements).toEqual(existing);
  });

  it("현재 페이지와 합쳐 한도를 넘으면 원본을 유지하고 새 페이지 선택은 허용한다", async () => {
    const existing = strokes(2, "existing");
    const source = [{ ...page("anchor"), elements: existing }];
    const pending = clipImport(strokes(9_999));
    await expect(prepareStudioDocumentInterchangeCommit(pending, options(source, "current-page"))).rejects.toThrow(/저장 한도 10,000개/u);
    expect(source[0].elements).toEqual(existing);
    const draft = await prepareStudioDocumentInterchangeCommit(pending, options(source, "new-page"));
    expect(draft.pages[1].elements).toHaveLength(9_999);
  });
});
