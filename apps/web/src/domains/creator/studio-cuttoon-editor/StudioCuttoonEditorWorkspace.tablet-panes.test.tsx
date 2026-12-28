// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openStudioInspectorRouteSurface } from "../inspector/studio-inspector-route-open";
import { defaultStudioAppSettings } from "../studio-app-settings";
import { resetStudioInspectorFocusForTest, studioInspectorFocusSnapshot } from "../studio-inspector-focus";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT, navigateStudioInspector, type StudioInspectorPrimarySection } from "../studio-inspector-layout";
import { createStudioWorkspaceDefaultState } from "../studio-workspaces";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";

import { StudioCuttoonEditorWorkspace } from "./StudioCuttoonEditorWorkspace";
import { StudioDrawingClarityProvider } from "./StudioDrawingClarity";
import { StudioDrawingClarityBar } from "./StudioDrawingClarityBar";
import { DrawingClarityContext, useStudioDrawingClarity, type DrawingClarityState, type StudioDrawingClarityPanel } from "./StudioDrawingClarityContext";

import type { StudioMobileEditingDockHandlers, StudioMobileSheet } from "../StudioMobileEditingDock";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

// 작업면이 두 칸에 "폰 시트로 그릴지, 화면 옆에 붙일지"를 어떻게 넘기는지만 본다. 무거운 자식은 받은 값을 적어 둔다.
vi.mock("../project/page-modal-lazy-boundaries", () => ({
  LazyStudioLeftToolRail: () => null,
  LazyStudioPageListPane: (props: { isMobile: boolean; visibleLeftPanelOpen: boolean }) => (
    <div data-testid="pages" data-as-sheet={String(props.isMobile)} data-open={String(props.visibleLeftPanelOpen)} />
  ),
}));
vi.mock("./StudioCuttoonEditorInspectorColumn", () => ({
  StudioCuttoonEditorInspectorColumn: (props: {
    isMobile: boolean; inspectorAsSheet?: boolean; visibleRightPanelOpen: boolean; setRightPanelOpenWithOverride: (next: boolean) => void;
    inspectorLayout?: { primary: string };
  }) => (
    <div data-testid="inspector" data-as-sheet={String(props.inspectorAsSheet ?? props.isMobile)} data-tab={props.inspectorLayout?.primary}
      data-narrow={String(props.isMobile)} data-open={String(props.visibleRightPanelOpen)}>
      <button type="button" onClick={() => props.setRightPanelOpenWithOverride(true)}>패널 안 기능 찾기 결과</button>
    </div>
  ),
}));
vi.mock("./StudioDrawingClarityBar", async (importOriginal) => ({
  ...await importOriginal<typeof import("./StudioDrawingClarityBar")>(),
  StudioDrawingClarityPaneHeading: () => null,
  StudioDrawingClarityRail: () => null,
}));
vi.mock("../charm/StudioCharmBarSlotLazy", () => ({ StudioCharmBarSlotLazy: () => null }));
vi.mock("../StudioWorkspaceArrangementToolbar", () => ({ StudioWorkspaceArrangementToolbar: () => null }));
vi.mock("../editor-client/studio-left-tool-rail-client", () => ({ createStudioLeftToolRailRuntime: () => ({ update: vi.fn() }) }));
vi.mock("./StudioCuttoonEditorCanvasColumn", () => ({ StudioCuttoonEditorCanvasColumn: () => null }));
vi.mock("./StudioCuttoonEditorPanels", () => ({ StudioCuttoonEditorPanels: () => null }));
const sessionDialogsSpy = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("./StudioCuttoonEditorSessionDialogs", () => ({
  StudioCuttoonEditorSessionDialogs: () => {
    sessionDialogsSpy.render();
    return <div data-testid="session-dialogs" />;
  },
}));
vi.mock("./StudioCommandSearchStandby", () => ({ StudioCommandSearchStandby: () => null }));
vi.mock("./StudioUndoNotice", () => ({ default: () => null }));

/** `(min-width: Npx)`·`(max-width: Npx)`·`(max-height: Npx)`를 실제 크기로 답한다. */
function setScreen(width: number, height: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const matches = [...query.matchAll(/\((min|max)-(width|height):\s*(\d+)px\)/gu)].every(([, bound, axis, value]) => {
      const size = axis === "width" ? width : height;
      return bound === "min" ? size >= Number(value) : size <= Number(value);
    });
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

const openInspectorRoute = vi.fn<StudioMobileEditingDockHandlers["openInspectorRoute"]>();
const dock: Pick<StudioMobileEditingDockHandlers, "openInspectorRoute"> = { openInspectorRoute };
const revealedFrom = vi.fn<(panel: StudioDrawingClarityPanel, trigger: HTMLElement) => void>();

function Editor({ narrow, clarityActive = true, startPanel = null, startSheet = null }: {
  narrow: boolean; clarityActive?: boolean; startPanel?: StudioDrawingClarityPanel | null; startSheet?: StudioMobileSheet;
}) {
  const [mobileSheet, setMobileSheet] = useState<StudioMobileSheet>(startSheet);
  const [panel, setPanel] = useState<StudioDrawingClarityPanel | null>(startPanel);
  const clarity: DrawingClarityState = {
    active: clarityActive, available: true, panel,
    open: (next) => setPanel((now) => (now === next ? null : next)), reveal: (next, trigger) => { revealedFrom(next, trigger); setPanel(next); },
    close: () => setPanel(null), chooseSimple: () => {}, showSavedLayout: () => {},
  };
  const session = {
    isMobile: narrow, mobileSheet, setMobileSheet, modalMobileSheet: null,
    studioRootRef: { current: null }, visibleLeftPanelOpen: true, visibleRightPanelOpen: true,
    studioOptionsBarsDrawModel: { libraryDockOpen: false },
    studioMobileEditingDockHandlers: dock,
  } as StudioCuttoonEditorViewSession;
  return (
    <DrawingClarityContext.Provider value={clarity}>
      <StudioCuttoonEditorWorkspace {...session} />
      {(["props", "pages", "brushes", "color-vision", "draw"] as const).map((sheet) => <button key={sheet} type="button" onClick={() => setMobileSheet(sheet)}>시트 요청 {sheet}</button>)}
      <button type="button" onClick={() => setPanel(null)}>칸 닫기</button>
      <output>{mobileSheet ?? "시트 없음"}</output>
    </DrawingClarityContext.Provider>
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const openSheet = () => screen.getByRole("status").textContent;
const pages = () => screen.findByTestId("pages");
const inspector = () => screen.findByTestId("inspector");

afterEach(() => { cleanup(); vi.unstubAllGlobals(); revealedFrom.mockClear(); openInspectorRoute.mockClear(); sessionDialogsSpy.render.mockClear(); resetStudioInspectorFocusForTest(); });

describe("작업면이 페이지·속성 칸을 그리는 방식", () => {
  it.each([[768, 1024], [820, 1180], [1023, 768]])("간결한 화면의 태블릿 %i×%i는 두 칸을 시트가 아니라 옆 칸으로 그린다", async (width, height) => {
    setScreen(width, height);
    render(<Editor narrow startPanel="layers" />);
    expect((await pages()).dataset.asSheet).toBe("false");
    const column = await inspector();
    expect(column.dataset.asSheet).toBe("false");
    // 좁은 화면이라는 사실은 그대로 넘긴다. 같은 열의 아래 작업 막대가 이 값으로 붙는다.
    expect(column.dataset.narrow).toBe("true");
    expect(column.dataset.open).toBe("true");
  });

  it.each([[375, 812], [844, 390]])("휴대전화 %i×%i는 지금처럼 시트로 그린다", async (width, height) => {
    setScreen(width, height);
    render(<Editor narrow />);
    expect((await pages()).dataset.asSheet).toBe("true");
    expect((await inspector()).dataset.asSheet).toBe("true");
  });

  it("간결한 화면이 꺼진 태블릿은 옆 칸이 없으므로 시트로 그린다", async () => {
    setScreen(768, 1024);
    render(<Editor narrow clarityActive={false} />);
    expect((await pages()).dataset.asSheet).toBe("true");
    expect((await inspector()).dataset.asSheet).toBe("true");
  });

  it("넓은 화면은 옆 칸으로 그린다", async () => {
    setScreen(1280, 800);
    render(<Editor narrow={false} startPanel="layers" />);
    expect((await pages()).dataset.asSheet).toBe("false");
    expect((await inspector()).dataset.asSheet).toBe("false");
  });

  it.each([["props", "inspector"], ["pages", "pages"]] as const)("태블릿에서 %s 시트를 열라는 요청은 같은 내용의 칸을 열고, 보이지 않는 시트를 남기지 않는다", async (sheet, pane) => {
    setScreen(768, 1024);
    render(<Editor narrow />);
    await pages();
    press(`시트 요청 ${sheet}`);
    expect((await screen.findByTestId(pane)).dataset.open).toBe("true");
    expect(openSheet()).toBe("시트 없음");
  });

  // 저장한 브러시 시트는 닫힌 칸 안에 그려져 보이지 않으면서 캔버스만 잠갔다. 넓은 화면은 같은 목록을 속성 칸에서 보여 준다.
  it("태블릿에서 '내 브러시'를 열라는 요청은 속성 칸의 저장한 브러시로 간다", async () => {
    setScreen(768, 1024);
    render(<Editor narrow />);
    await pages();
    press("시트 요청 brushes");
    expect((await inspector()).dataset.open).toBe("true");
    expect(openSheet()).toBe("시트 없음");
    expect(openInspectorRoute).toHaveBeenCalledExactlyOnceWith({ primary: "properties" }, null);
    expect(studioInspectorFocusSnapshot()?.target).toBe("brush.saved-library");
  });

  it("브러시 관리를 연 채 휴대전화를 펼쳐도 보이지 않는 시트가 남지 않는다", async () => {
    setScreen(884, 1104);
    render(<Editor narrow startSheet="brushes" />);
    expect((await inspector()).dataset.open).toBe("true");
    expect(openSheet()).toBe("시트 없음");
  });

  it("짝이 되는 칸이 없는 시트는 태블릿에서 닫기만 한다", async () => {
    setScreen(768, 1024);
    render(<Editor narrow />);
    await pages();
    press("시트 요청 color-vision");
    expect(openSheet()).toBe("시트 없음");
    expect(revealedFrom).not.toHaveBeenCalled();
  });

  it("그리기 설정 시트는 캔버스를 잠그지 않으므로 태블릿에서도 건드리지 않는다", async () => {
    setScreen(768, 1024);
    render(<Editor narrow />);
    await pages();
    press("시트 요청 draw");
    expect(openSheet()).toBe("draw");
    expect(revealedFrom).not.toHaveBeenCalled();
  });

  // 패널을 한 번 열면 기능 찾기를 패널 안의 창이 맡는다. 그 결과가 칸을 열 때 머리 줄에 없는 단추를 찾다 그만두면 아무 일도 일어나지 않는다.
  it.each([[768, 1024], [1280, 800]])("%i×%i에서 닫힌 작업 패널은 패널 쪽 요청만으로 열리고, 닫을 때 돌아갈 단추를 함께 넘긴다", async (width, height) => {
    setScreen(width, height);
    render(<><button type="button" data-studio-clarity-layers-btn="true">레이어</button><Editor narrow={width < 1024} startPanel="layers" /></>);
    await inspector();
    press("칸 닫기");
    expect((await inspector()).dataset.open).toBe("false");
    // 닫힌 칸은 숨지만 그 안의 기능 찾기 창은 본문에 떠 있으므로, 숨은 칸 안에서 요청이 온다.
    fireEvent.click(screen.getByRole("button", { name: "패널 안 기능 찾기 결과", hidden: true }));
    expect((await inspector()).dataset.open).toBe("true");
    expect(revealedFrom).toHaveBeenCalledExactlyOnceWith("layers", screen.getByRole("button", { name: "레이어" }));
  });

  it.each(["props", "brushes", "color-vision"] as const)("휴대전화의 %s 시트 요청은 옮기지 않는다", async (sheet) => {
    setScreen(375, 812);
    render(<Editor narrow />);
    await pages();
    press(`시트 요청 ${sheet}`);
    expect(openSheet()).toBe(sheet);
    expect(openInspectorRoute).not.toHaveBeenCalled();
  });
});

// 작업면이 스스로 그리는 도구 줄은 위에서 비웠다. 레이어 단추 시험만 실제 도구 줄을 쓴다.
const { StudioDrawingClarityRail } = await vi.importActual<typeof import("./StudioDrawingClarityBar")>("./StudioDrawingClarityBar");

/** 머리 줄·도구 줄·패널 상태·속성 경로를 모두 실제 것으로 이은 편집기. 레이어 단추는 간단히에서 머리 줄, 전체에서 도구 줄에 있다. */
function EditorWithButtons({ narrow, density = "simple" }: { narrow: boolean; density?: "simple" | "full" }) {
  const root = useRef<HTMLDivElement>(null);
  const [mobileSheet, setMobileSheet] = useState<StudioMobileSheet>(null);
  const [inspectorLayout, setInspectorLayout] = useState(DEFAULT_STUDIO_INSPECTOR_LAYOUT);
  const [workspaceState] = useState(() => createStudioWorkspaceDefaultState(null));
  const [saveSyncStore] = useState(createStudioSaveSyncSignalStore);
  const openRoute: StudioMobileEditingDockHandlers["openInspectorRoute"] = (route, mobileSheetTarget = narrow ? "props" : null) => openStudioInspectorRouteSurface({
    editor: root.current, route, mobileSheetTarget, scheduleMobileSheet: setMobileSheet,
    selectRoute: (next) => setInspectorLayout((now) => navigateStudioInspector(now, next)),
    setRightPanelOpen: () => {}, setSelectionReturnFocus: () => {},
  });
  const session = {
    currentWorkspaceOwnerScope: "guest", workspaceState, workMode: "all", uiDensityMode: density, appSettings: defaultStudioAppSettings(),
    location: { pathname: "/studio/canvas", search: "", hash: "", state: null, key: "panes" }, title: "첫 원고", activePageIndex: 0,
    studioMenubarActivePageLabel: "1페이지", studioMainMenuGroups: [], saveSyncStore, studioMenubarContentHandlers: {},
    isMobile: narrow, mobileSheet, setMobileSheet, modalMobileSheet: null, studioRootRef: root, inspectorLayout,
    studioOptionsBarsDrawModel: { libraryDockOpen: false }, studioMobileEditingDockHandlers: { openInspectorRoute: openRoute },
  } as unknown as StudioCuttoonEditorViewSession;
  return (
    <StudioDrawingClarityProvider session={session}>
      <div ref={root} data-studio-drawing-clarity="true">
        <StudioDrawingClarityBar session={session} />
        <StudioDrawingClarityRail session={session} />
        <StudioCuttoonEditorWorkspace {...session} />
        <OtherWaysIn onOpenTab={(primary) => openRoute({ primary })} />
        <output>{mobileSheet ?? "시트 없음"}</output>
      </div>
    </StudioDrawingClarityProvider>
  );
}

/** 레이어 단추 말고 다른 곳에서 칸을 여는 길. */
function OtherWaysIn({ onOpenTab }: { onOpenTab: (primary: StudioInspectorPrimarySection) => void }) {
  const clarity = useStudioDrawingClarity();
  return <>
    <button type="button" onClick={(event) => clarity?.reveal("pages", event.currentTarget)}>페이지 칸 열기</button>
    <button type="button" onClick={() => onOpenTab("properties")}>속성 탭 열기</button>
  </>;
}

describe("레이어 단추", () => {
  const layers = () => screen.getByRole("button", { name: "레이어" });

  it.each([
    [768, 1024, "simple"], [1280, 800, "simple"], [768, 1024, "full"], [1280, 800, "full"],
  ] as const)("%i×%i(%s)에서 다시 누르면 칸을 닫고 초점은 단추에 남는다", async (width, height, density) => {
    setScreen(width, height);
    render(<EditorWithButtons narrow={width < 1024} density={density} />);
    await pages();
    press("레이어");
    expect((await inspector()).dataset.open).toBe("true");
    expect(layers().getAttribute("aria-expanded")).toBe("true");
    press("레이어");
    expect((await inspector()).dataset.open).toBe("false");
    expect(layers().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(layers());
    // 시트 요청이 남으면 보이지 않는 대화상자가 캔버스를 잠근다.
    expect(openSheet()).toBe("시트 없음");
    press("레이어");
    expect((await inspector()).dataset.open).toBe("true");
  });

  it.each(["페이지 칸 열기", "속성 탭 열기"])("'%s' 뒤에는 닫지 않고 레이어 목록으로 바꾼다", async (other) => {
    setScreen(768, 1024);
    render(<EditorWithButtons narrow />);
    await pages();
    press(other);
    expect(layers().getAttribute("aria-expanded")).toBe("false");
    press("레이어");
    expect((await inspector()).dataset).toMatchObject({ open: "true", tab: "layers" });
    expect((await pages()).dataset.open).toBe("false");
    expect(layers().getAttribute("aria-expanded")).toBe("true");
  });
});

describe("필터·레이어 떼기 대화상자 지연 마운트", () => {
  it("세션이 닫힌 초기 진입에는 대화상자 청크를 마운트하지 않고 열릴 때만 마운트한다", async () => {
    setScreen(1280, 800);
    const closedSession = {
      isMobile: false, mobileSheet: null, setMobileSheet: vi.fn(), modalMobileSheet: null,
      studioRootRef: { current: null }, visibleLeftPanelOpen: true, visibleRightPanelOpen: true,
      studioOptionsBarsDrawModel: { libraryDockOpen: false },
      studioMobileEditingDockHandlers: dock,
      studioFilterPreparationBusy: false,
      studioFilterSession: null,
      studioLayerLiftUi: { open: false },
    } as unknown as StudioCuttoonEditorViewSession;
    const view = render(<StudioCuttoonEditorWorkspace {...closedSession} />);
    await pages();
    expect(sessionDialogsSpy.render).not.toHaveBeenCalled();
    expect(screen.queryByTestId("session-dialogs")).toBeNull();

    view.rerender(<StudioCuttoonEditorWorkspace {...{ ...closedSession, studioFilterPreparationBusy: true }} />);
    expect(await screen.findByTestId("session-dialogs")).toBeTruthy();
    expect(sessionDialogsSpy.render).toHaveBeenCalled();
  });
});
