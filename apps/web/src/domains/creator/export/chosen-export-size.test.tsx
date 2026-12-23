// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";
import { createStudioProjectDocument } from "../project/project-document-store";
import { createStudioProject } from "../project/project-library-store";
import { recommendedStudioExportDraft, summarizeStudioExportPreExportScope } from "../project/project-export-snapshot";
import { studioAutosaveKey, writeStudioLifecycleAutosave } from "../studio-autosave";
import { computeManuscriptBasis } from "../studio-shell/studio-export-panel-helpers";
import { loadPersistedManuscriptExportFacts, readSyncLocalManuscriptExportFacts } from "../studio-shell/studio-manuscript-export-facts";
import { STUDIO_CREATION_PRESETS } from "../workspace/creation-presets";
import { readStudioLocalCanvasSeed, studioWorkHeightRange, studioWorkPageHeight } from "../workspace/local-canvas-seed";
import { studioChosenSizeScale, useStudioExportScale } from "./chosen-export-size";
import { buildStudioExportFinalizeHref, parseStudioExportUrlHandoff, useStudioExportUrlHandoffSync } from "./studio-export-url-handoff";
import { StudioChosenSizeNote } from "./StudioChosenSizeNote";
import { StudioExportBasicOptions } from "./StudioExportBasicOptions";

const PROJECT = "size-project", DOCUMENT = "size-document";
function createWork(width: number, height: number, pageCount = 1) {
  createStudioProject(localStorage, { id: PROJECT, title: "크기 시험", kind: "webtoon" });
  createStudioProjectDocument(localStorage, PROJECT, { id: DOCUMENT, title: "1화", kind: "webtoon", width, height, pageCount });
  return readStudioLocalCanvasSeed({ projectId: PROJECT, documentId: DOCUMENT, workId: null, remixSourceWorkId: null });
}
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });

describe("작품을 만들 때 고른 크기", () => {
  it.each(STUDIO_CREATION_PRESETS)("$id 는 고른 $width×$height px 그대로 나온다", ({ width, height }) => {
    const seed = createWork(width, height)!;
    const scale = studioChosenSizeScale(seed.workWidth, 720)!;
    expect([Math.round(720 * scale), Math.round(seed.canvasH * scale)]).toEqual([width, height]);
  });

  it("배율을 고르기 전에는 고른 크기로, 고른 뒤에는 그 배율로 내보낸다", () => {
    const { result, rerender } = renderHook(({ work, page }) => useStudioExportScale(work, page), { initialProps: { work: 1080 as number | null, page: 720 } });
    expect(result.current[0]).toBe(1.5);
    rerender({ work: null, page: 720 });
    expect(result.current[0]).toBe(2);
    // 편집기에서 폭을 정한 페이지는 그 폭이 고른 크기다.
    rerender({ work: 1080, page: 1600 });
    expect(result.current[0]).toBe(1);
    act(() => result.current[1](3));
    rerender({ work: 1080, page: 720 });
    expect(result.current[0]).toBe(3);
    act(() => result.current[1](null));
    expect(result.current[0]).toBe(1.5);
    rerender({ work: 1080, page: 1600 });
    expect(result.current[0]).toBe(1);
  });

  it("편집기가 열 수 있는 비율을 넘는 작품도 버리지 않고 가장 긴 페이지로 연다", () => {
    expect(createWork(800, 50_000)).toMatchObject({ canvasH: 30_000, workWidth: 800, title: "1화" });
    const { min, max } = studioWorkHeightRange(800);
    expect([min, max]).toEqual([112, 33_333]);
    expect([studioWorkPageHeight(800, min), studioWorkPageHeight(800, max)]).toEqual([101, 30_000]);
  });
});

describe("내보내기 창", () => {
  function Editor({ work, page = 720 }: { readonly work: number | null; readonly page?: number }) {
    const [scale, setScale] = useStudioExportScale(work, page);
    return <StudioExportBasicOptions canvasWidth={page} canvasHeight={900} exportScale={scale} exportFormat="png" exportTransparent={false}
      watermark={{ enabled: false, text: "", position: "br", opacity: 0.5, size: 0.03, repeatTile: false, blendMode: "multiply", antiAiNoiseEnabled: false }}
      isExporting={false} busy={false} setExportScale={setScale} setExportFormat={vi.fn()} setExportTransparent={vi.fn()} setExportPresetId={vi.fn()}
      setWatermark={vi.fn()} onCopyToClipboard={vi.fn()} />;
  }
  const chosen = () => screen.queryByRole("button", { name: /고른 크기/u });
  const size = (name: string) => screen.getByRole("button", { name, hidden: true });

  it("고른 크기를 첫 선택지로 보여 주고, 다른 배율을 골랐다가 돌아올 수 있다", () => {
    const { container, rerender } = render(<Editor work={2048} />);
    container.querySelector<HTMLDetailsElement>("[data-studio-export-resolution]")!.open = true;
    expect(chosen()?.textContent).toBe("고른 크기 2048×2560px");
    expect(chosen()?.getAttribute("aria-pressed")).toBe("true");
    act(() => size("2×").click());
    expect(chosen()?.getAttribute("aria-pressed")).toBe("false");
    act(() => chosen()!.click());
    expect(chosen()?.getAttribute("aria-pressed")).toBe("true");
    rerender(<Editor work={2048} page={1600} />);
    expect(chosen()?.textContent).toBe("고른 크기 1600×900px");
    expect(chosen()?.getAttribute("aria-pressed")).toBe("true");
  });

  it("편집기의 크기 칸은 숫자가 그릴 때 쓰는 좌표임을 알리고 나가는 크기를 적는다", () => {
    const page = (work: number | null, width: number) => <><Editor work={work} page={width} /><StudioChosenSizeNote canvasWidth={width} canvasHeight={5333} /></>;
    const { container, rerender } = render(page(1080, 720));
    const note = () => container.querySelector("[data-studio-chosen-size-note]")?.textContent;
    expect(note()).toBe("그릴 때 쓰는 좌표예요. 이 기기의 기본 내보내기 크기는 1080×8000px예요.");
    rerender(page(1080, 1600));
    expect(note()).toBeUndefined();
    rerender(page(null, 720));
    expect(note()).toBeUndefined();
  });

  it("고른 크기가 2×와 같으면 같은 단추를 두 번 보여 주지 않고, 크기를 고르지 않은 원고에는 없다", () => {
    const { container, rerender } = render(<Editor work={1440} />);
    container.querySelector<HTMLDetailsElement>("[data-studio-export-resolution]")!.open = true;
    expect(chosen()?.textContent).toBe("고른 크기 1440×1800px");
    expect(screen.queryByRole("button", { name: "2×" })).toBeNull();
    rerender(<Editor work={null} />);
    expect(chosen()).toBeNull();
    expect(size("2×").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("내보내기 화면에서 편집기로", () => {
  const href = (outputWidth: number) => buildStudioExportFinalizeHref({
    baseEditorHref: "/studio/p/a/d/b?exportScale=1", target: "webtoon-platform", format: "png", outputWidth, sourceWidth: 1080, selectionMode: "all", selectedPageIndices: [],
  });
  const search = (value: string) => value.slice(value.indexOf("?"));

  it("배율이 아니라 저장할 너비를 넘기고, 편집기가 페이지 폭에 맞는 배율을 구한다", () => {
    expect(parseStudioExportUrlHandoff(search(href(800)))).toMatchObject({ outputWidth: 800, scale: null });
    window.history.replaceState(null, "", href(800));
    const setExportScale = vi.fn();
    const pages = (canvasW?: number) => [{ id: "p-1", ...(canvasW ? { canvasW } : {}) }];
    const { rerender } = renderHook(({ canvasW }: { canvasW?: number }) => useStudioExportUrlHandoffSync({
      pages: pages(canvasW), currentPageId: "p-1", exportMenuOpen: true, workHydrated: true, setExportScale,
      setExportFormat: vi.fn(), setExportPresetId: vi.fn(), setExportMenuOpen: vi.fn(),
    }), { initialProps: {} });
    expect(setExportScale).toHaveBeenLastCalledWith(800 / 720);
    // 원고를 불러온 뒤 페이지 폭이 다르면 다시 구한다.
    rerender({ canvasW: 1600 });
    expect(setExportScale).toHaveBeenLastCalledWith(0.5);
    expect(setExportScale).toHaveBeenCalledTimes(2);
  });

  it("같은 내보내기 링크를 다시 열면 사용자 배율 수정 이후에도 요청 폭을 다시 적용한다", () => {
    const url = href(800);
    const setExportScale = vi.fn();
    window.history.replaceState(null, "", url);
    const { rerender } = renderHook(() => useStudioExportUrlHandoffSync({
      pages: [{ id: "p-1" }], currentPageId: "p-1", exportMenuOpen: true, workHydrated: true,
      setExportScale, setExportFormat: vi.fn(), setExportPresetId: vi.fn(), setExportMenuOpen: vi.fn(),
    }));
    expect(setExportScale).toHaveBeenCalledTimes(1);
    window.history.replaceState(null, "", "/studio/p/a/d/b");
    rerender();
    window.history.replaceState(null, "", url);
    rerender();
    expect(setExportScale).toHaveBeenCalledTimes(2);
    expect(setExportScale).toHaveBeenLastCalledWith(800 / 720);
  });

  it("잘못된 새 너비는 전에 들어있던 exportWidth를 재사용하지 않는다", () => {
    const url = buildStudioExportFinalizeHref({ baseEditorHref: "/studio/p/a/d/b?exportWidth=800", target: "webtoon-platform", format: "png", outputWidth: 99_999, sourceWidth: 720, selectionMode: "all", selectedPageIndices: [] });
    expect(parseStudioExportUrlHandoff(search(url))?.outputWidth).toBeNull();
  });

  it("배율만 적힌 예전 링크도 그대로 받는다", () => {
    expect(parseStudioExportUrlHandoff("?exportPanel=1&exportScale=1.5")).toMatchObject({ scale: 1.5, outputWidth: null });
    expect(parseStudioExportUrlHandoff("?exportWidth=99999")).toBeNull();
  });

  it("그리기 전에도 뒤에도 출력 크기를 고른 크기로 시작한다", async () => {
    createWork(1600, 2400, 8);
    expect(readSyncLocalManuscriptExportFacts(localStorage, PROJECT, "ko")?.pages).toHaveLength(8);
    expect(readSyncLocalManuscriptExportFacts(localStorage, PROJECT, "ko")?.pages.at(-1)).toMatchObject({ width: 1600, height: 2400 });
    const page: PageState = {
      id: "one", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [{ id: "cut", type: "frame", x: 72, y: 90, width: 576, height: 450, stroke: "#111111" }],
    };
    writeStudioLifecycleAutosave(localStorage, studioAutosaveKey({ userId: null, workId: DOCUMENT }), {
      version: 6, savedAt: "2026-12-23T00:00:00.000Z", pagesList: [page],
    }, { preservePrimary: false });
    const saved = await loadPersistedManuscriptExportFacts(localStorage, PROJECT, "ko", null);
    expect(saved?.sourceAuthority).toBe("manuscript-snapshot");
    // 원고 좌표는 그대로 적고, 나갈 크기만 고른 크기로 잡는다.
    expect(saved?.pages[0]).toMatchObject({ width: 720, height: 1080, cutBounds: [{ x: 72, y: 90, width: 576, height: 450 }] });
    expect(computeManuscriptBasis(saved, "all", "")).toMatchObject({ defaultWidth: 1600, defaultHeight: 2400 });
  });

  it("긴 원고도 고른 너비에 맞춘 높이를 반올림 오차 없이 적는다", () => {
    const scope = (width: number, workWidth: number) => summarizeStudioExportPreExportScope({
      target: "archive", selectionMode: "all", selectionExpression: "", customEstimateOverride: false,
      draft: { ...recommendedStudioExportDraft(PROJECT, "archive"), width, height: 20_000 },
      manuscript: { sourceAuthority: "manuscript-snapshot", documentId: DOCUMENT, documentTitle: "1화", localEditorHref: "/", workWidth, pages: [{ pageNumber: 1, id: "p", label: "1페이지", width: 720, height: 18_000 }] },
    }).actual;
    expect(scope(800, 800)).toMatchObject({ plannedOutputWidth: 800, plannedFirstPageOutputHeight: 20_000, plannedExportScale: 1.111 });
    // 600DPI 인쇄 원고처럼 4배가 넘는 너비도 줄이지 않는다.
    expect(scope(6071, 6071).plannedOutputWidth).toBe(6071);
    expect(scope(1, 1).plannedOutputWidth).toBe(1);
  });
});
