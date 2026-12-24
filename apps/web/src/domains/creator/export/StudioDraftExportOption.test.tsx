// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioCaptureStage } from "../canvas/use-studio-capture-stage";
import { StudioCuttoonEditorCanvasColumn } from "../studio-cuttoon-editor/StudioCuttoonEditorCanvasColumn";
import { exportWithStudioDraftChoice, getStudioDraftExportChoice, setStudioDraftExportChoice } from "./studio-draft-export";
import { StudioDraftExportOption } from "./StudioDraftExportOption";
import { StudioExportMenuPanel, type StudioExportMenuPanelProps } from "./StudioExportMenuPanel";

import type { StudioCanvasViewportProps } from "../canvas/StudioCanvasViewportTypes";
import type { StudioCuttoonEditorViewSession } from "../studio-cuttoon-editor/StudioCuttoonEditorViewSession";
import type { DrawEl, El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const { viewport } = vi.hoisted(() => ({ viewport: { current: null as unknown } }));
vi.mock("../canvas/StudioCanvasViewport", () => ({ StudioCanvasViewport: (props: unknown) => { viewport.current = props; return null; } }));

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra,
});
const PAGES = [
  { id: "first", canvasH: 100, bg: "#ffffff", bgGrad: null, groups: [], elements: [stroke("sketch", { layerRole: "rough" }), stroke("ink")] },
  { id: "second", canvasH: 100, bg: "#ffffff", bgGrad: null, groups: [], elements: [stroke("conti", { layerRole: "storyboard" }), stroke("ink-2")] },
];

function openWindow(pages: readonly object[] | null = PAGES, overrides: Partial<StudioExportMenuPanelProps> = {}) {
  render(
    <StudioExportMenuPanel canvasWidth={720} canvasHeight={100} exportScale={1} exportFormat="png" exportTransparent={false} exportPresetId={null} isExporting={false}
      watermark={{ enabled: false, text: "", opacity: 0.2, position: "br", size: 0.028 }} exportTitle="원고" pageCount={2} pageLabels={["1", "2"]}
      setExportScale={vi.fn()} setExportFormat={vi.fn()} setExportTransparent={vi.fn()} setExportPresetId={vi.fn()} setWatermark={vi.fn()} onCopyToClipboard={vi.fn()}
      onDownloadCurrentPage={vi.fn()} capturePagesForPreset={vi.fn(async () => [])} dialoguePages={pages as StudioExportMenuPanelProps["dialoguePages"]} {...overrides} />,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  act(() => setStudioDraftExportChoice("ask"));
  useI18n.setState({ lang: "ko" });
});

describe("내보내기 창에서 밑그림 고르기", () => {
  it("보이는 밑그림을 모든 페이지에서 세어 알리고, 고르기 전에는 물어본다고 적는다", () => {
    openWindow();
    const group = screen.getByRole("group", { name: "보이는 밑그림 2개" });
    expect(group.textContent).toContain("내보내기 전에 한 번 물어봐요");
    expect(group.textContent).toContain("백업 파일, 그리기 과정 타임랩스, 애니매틱, 검토용 그림에는 밑그림이 늘 담겨요");
    for (const name of ["밑그림 빼기", "함께 내보내기"]) expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("false");
  });

  it("빼기를 고르면 «내보낼 모습»에서도 빠지고, 함께로 바꾸면 돌아온다", () => {
    openWindow();
    const summary = () => screen.getByTestId("studio-export-visibility-badges").textContent;
    expect(summary()).toContain("요소 2개");
    fireEvent.click(screen.getByRole("button", { name: "밑그림 빼기" }));
    expect(screen.getByRole("button", { name: "밑그림 빼기" }).getAttribute("aria-pressed")).toBe("true");
    expect(summary()).toContain("요소 1개");
    // 고른 뒤에도 몇 개인지와 단추가 남아 있어야 되돌릴 수 있다.
    expect(screen.getByRole("group", { name: "보이는 밑그림 2개" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "함께 내보내기" }));
    expect(summary()).toContain("요소 2개");
  });

  it("밑그림이 없으면 나오지 않고, 내보내는 중에는 바꿀 수 없다", () => {
    openWindow([{ ...PAGES[0]!, elements: [stroke("ink")] }]);
    expect(screen.queryByRole("button", { name: "밑그림 빼기" })).toBeNull();
    cleanup();
    openWindow(PAGES, { isExporting: true });
    expect(screen.getByRole<HTMLFieldSetElement>("group", { name: "보이는 밑그림 2개" }).disabled).toBe(true);
  });

  it("대사 TXT도 고른 대로 밑그림의 글을 빼고, 단추의 개수도 함께 바뀐다", async () => {
    const files: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((file) => { files.push(file as Blob); return "blob:txt"; });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const said = (id: string, text: string, extra: object = {}) => ({ id, type: "text", text, x: 0, y: 0, width: 100, fill: "#111111", ...extra });
    openWindow([{ ...PAGES[0]!, elements: [said("line", "다녀올게"), said("note", "문이 닫힌다", { layerRole: "storyboard" })] as never }], { pageCount: 1, pageLabels: ["1"] });
    const save = () => screen.getByRole("button", { name: /대사 TXT 내보내기/u });
    expect(save().textContent).toContain("2");
    fireEvent.click(screen.getByRole("button", { name: "밑그림 빼기" }));
    expect(save().textContent).toContain("1");
    fireEvent.click(save());
    await waitFor(() => expect(files).toHaveLength(1));
    expect(await files[0]!.text()).toContain("다녀올게");
    expect(await files[0]!.text()).not.toContain("문이 닫힌다");
  });

  it("페이지에 보이는 밑그림이 없어도 앞서 고른 답이 남아 있으면 바꿀 수 있다", () => {
    const view = render(<StudioDraftExportOption pages={[{ elements: [] }]} disabled={false} />);
    expect(view.container.textContent).toBe("");
    act(() => setStudioDraftExportChoice("exclude"));
    expect(screen.getByRole("button", { name: "밑그림 빼기" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "함께 내보내기" }));
    expect(getStudioDraftExportChoice()).toBe("include");
  });

  it("영어 화면에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    openWindow();
    for (const name of ["Leave out", "Include"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("group", { name: "Visible drafts (2)" }).outerHTML).not.toMatch(/[가-힣]/u);
    }
  });
});

describe("밑그림을 빼고 내보내는 동안의 캔버스", () => {
  const nothing: ReadonlySet<string> = new Set(["locally-hidden"]);
  const master: El[] = [stroke("shared-sketch", { layerRole: "rough" }), stroke("logo")];

  it("보이는 밑그림을 더 감추고, 끝나면 원래 값을 그대로 돌려준다", async () => {
    setStudioDraftExportChoice("exclude");
    const { result } = renderHook(() => useStudioCaptureStage({ hiddenForMe: nothing, page: PAGES[0]!, masterElements: master, capturing: true, exporting: true }));
    // 그림으로 뜨는 동안에는 나만 숨긴 것도 그린다.
    const before = result.current;
    expect(before).toEqual({ hiddenIds: new Set(), masterElements: master });
    let finish: () => void = () => {};
    let done: Promise<unknown> = Promise.resolve();
    act(() => { done = exportWithStudioDraftChoice(1, () => new Promise<void>((resolve) => { finish = resolve; })); });
    expect([...result.current.hiddenIds]).toEqual(["sketch"]);
    expect(result.current.masterElements.map(({ id }) => id)).toEqual(["logo"]);
    await act(async () => { finish(); await done; });
    expect(result.current.hiddenIds).toBe(before.hiddenIds);
    expect(result.current.masterElements).toBe(master);
  });

  it("편집기의 캔버스가 그 값을 받는다", async () => {
    setStudioDraftExportChoice("exclude");
    // 캔버스 칸은 편집기 값 수백 개를 받는다. 여기서 보지 않는 것은 비워 둔다.
    const session = new Proxy({
      activePage: PAGES[0], localHiddenElementIds: nothing, studioFilterMaskMasterRenderElements: master, master: { elements: master }, elements: PAGES[0]!.elements,
      activeCatalogBrush: { name: "펜" }, studioCommentThreadSession: {}, studioCanvasViewportHandlers: {}, isExporting: true, canvasOnlyMode: true,
    } as Record<string, unknown>, {
      get: (target, key) => (key in target ? target[key as string] : String(key).endsWith("Ref") ? { current: null } : undefined),
    }) as unknown as StudioCuttoonEditorViewSession;
    const Column = () => StudioCuttoonEditorCanvasColumn(session);
    render(<Column />);
    const hidden = () => [...(viewport.current as StudioCanvasViewportProps).localHiddenElementIds];
    // 나만 숨긴 레이어는 원고에 있는 그대로 나간다.
    expect(hidden()).toEqual([]);
    let finish: () => void = () => {};
    let done: Promise<unknown> = Promise.resolve();
    act(() => { done = exportWithStudioDraftChoice(1, () => new Promise<void>((resolve) => { finish = resolve; })); });
    expect(hidden()).toEqual(["sketch"]);
    expect((viewport.current as StudioCanvasViewportProps).masterRenderEls.map(({ id }) => id)).toEqual(["logo"]);
    await act(async () => { finish(); await done; });
    expect(hidden()).toEqual([]);
  });
});
