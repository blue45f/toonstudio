// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultStudioAppSettings } from "../studio-app-settings";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { createStudioWorkspaceDefaultState } from "../studio-workspaces";
import { StudioCanvasPreviewAndRhythmOverlay } from "./StudioCanvasPreviewAndRhythmOverlay";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { StudioDrawingClarityProvider } from "./StudioDrawingClarity";
import { StudioDrawingClarityBar } from "./StudioDrawingClarityBar";
import { StudioDrawingInputHudStrip } from "./StudioDrawingInputHudStrip";
import { StudioDrawingProjectTools } from "./StudioDrawingProjectTools";
import type { StudioCanvasPreviewOverlaySession } from "./studio-drawing-preview-context";

vi.mock("../team-collab/studio-scoped-draft-save", () => ({
  useStudioScopedDraftSaveState: () => ({ available: false, pendingConfirmation: false }),
}));
vi.mock("../workspace/tool-belt-lazy-ui", () => ({
  preloadStudioAssetToolPopoverBody: vi.fn(),
  preloadStudioBubbleToolPopoverBody: vi.fn(),
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function createPreviewSession(): StudioCanvasPreviewOverlaySession {
  return {
    title: "테스트 12화",
    activePageIndex: 1,
    pages: [
      { id: "p1", bg: "#fff", bgGrad: null, canvasH: 900, elements: [] },
      { id: "p2", bg: "#fff", bgGrad: null, canvasH: 920, elements: [] },
    ],
    effScale: 0.75,
    canvasFlipH: false,
    tool: "draw",
    drawMode: "pen",
    setZoom: vi.fn(),
    studioOptionsBarsHandlers: { toggleCanvasFlip: vi.fn() },
    studioToolBeltContentHandlers: { setActualPixelView: vi.fn(), fitCanvasToWidth: vi.fn() },
    studioMenubarContentHandlers: {
      openScrollPreview: vi.fn(),
      openReaderPreview: vi.fn(),
      openStoryboardGrid: vi.fn(),
      openContinuityCheck: vi.fn(),
      openTimelapse: vi.fn(),
      zoomToFit: vi.fn(),
    },
  };
}

describe("StudioCanvasPreviewAndRhythmOverlay", () => {
  it("웹툰 5대 미리보기 런처, 내비게이터(맞춤/100%/좌우반전), 8px 독자 리듬 스트립, 조명 DNA, 툴체인 링크가 동작한다", () => {
    const session = createPreviewSession();
    const onClose = vi.fn();
    const trigger = document.createElement("button");
    document.body.append(trigger);
    const workspace = document.createElement("div");
    workspace.id = "studio-canvas-workspace";
    document.body.append(workspace);

    render(
      <StudioCanvasPreviewAndRhythmOverlay
        open
        onClose={onClose}
        session={session}
        returnFocus={() => trigger}
      />,
    );

    const dialog = screen.getByTestId("studio-canvas-preview-rhythm-overlay");
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("페이지 2 / 2");
    expect(dialog.textContent).toContain("75%");
    expect(dialog.querySelector('[data-studio-rhythm-ecg-strip="true"]')).toBeTruthy();

    // 내비게이터 버튼
    fireEvent.click(screen.getByTestId("studio-preview-zoom-fit"));
    expect(session.studioMenubarContentHandlers?.zoomToFit).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("studio-preview-zoom-100"));
    expect(session.studioToolBeltContentHandlers?.setActualPixelView).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("studio-preview-flip-x"));
    expect(session.studioOptionsBarsHandlers?.toggleCanvasFlip).toHaveBeenCalledOnce();

    // 비파괴 조명 DNA 프리셋 적용 -> workspace data-studio-lighting-dna 설정
    fireEvent.click(dialog.querySelector('[data-studio-lighting-preset="seoul-sunset-alley"]')!);
    expect(workspace.getAttribute("data-studio-lighting-dna")).toBe("seoul-sunset-alley");

    // 5대 미리보기 호출 + 닫기
    fireEvent.click(dialog.querySelector('[data-studio-preview-launcher="scroll"]')!);
    expect(session.studioMenubarContentHandlers?.openScrollPreview).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();

    // 툴체인 딥링크 확인
    expect(screen.getByTestId("studio-preview-toolchain-link").getAttribute("href")).toBe(
      "/studio/toolchain?tab=visual-qa-lighting-rhythm",
    );

    // Escape로 닫기 + 트리거 포커스 복원
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(trigger);
  });

  it("엄격 크리에이터 크롬 위생 계약(Sparkles 0건·transition-all 0건·원시색 0건)을 준수한다", () => {
    const src = readFileSync(
      resolve(
        process.cwd(),
        "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCanvasPreviewAndRhythmOverlay.tsx",
      ),
      "utf8",
    );
    expect(src).not.toMatch(/<Sparkles\b/u);
    expect(src).not.toContain("transition-all");
    expect(src).not.toMatch(/\bfont-black\b|text-\[(?:9px|10px)\]/u);
    expect(src).not.toMatch(/\b(?:bg|text|border)-(?:white|black|slate|amber|rose|sky|emerald|violet|purple|indigo)-/u);
  });

  it("StudioToolArtwork는 어떤 변형 인자에도 선 글리프만 그리고, 고대비 폴백·원시색 0건·아틀라스 0건을 지킨다", () => {
    const { container, rerender } = render(<StudioToolArtwork tool="pen" />);
    const node = container.querySelector('[data-studio-tool-art="pen"]');
    expect(node?.getAttribute("data-studio-tool-art-variant")).toBe("glyph");
    expect(node?.querySelector("svg")).not.toBeNull();
    expect(node?.querySelector("img")).toBeNull();
    const penOutline = node?.innerHTML;

    rerender(<StudioToolArtwork tool="pen" variant="art" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector('[data-studio-tool-art="pen"] > svg')).not.toBeNull();
    rerender(<StudioToolArtwork tool="eraser" />);
    expect(container.querySelector('[data-studio-tool-art="eraser"]')?.innerHTML).not.toBe(penOutline);

    const artCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/tool-artwork/StudioToolArtwork.css"),
      "utf8",
    );
    const artTsx = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/tool-artwork/StudioToolArtwork.tsx"),
      "utf8",
    );
    expect(artCss).toContain(':root[data-design-theme="contrast"]');
    expect(artCss).toContain("@media (prefers-contrast: more)");
    expect(artCss).toContain("(forced-colors: active)");
    expect(artCss).not.toContain("data-studio-icon-style");
    expect(artCss).not.toMatch(/\bimg\b/u);
    expect(artCss.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(|oklch\(/gu)).toBeNull();
    expect(artTsx).not.toMatch(/\.webp|<img/u);
  });

  it("StudioDrawingProjectTools가 직접 검수·미리보기 런처를 노출하고 핸들러 없는 최소 목업에서도 안전하다", () => {
    const fullHandlers = {
      openScrollPreview: vi.fn(),
      openReaderPreview: vi.fn(),
      openStoryboardGrid: vi.fn(),
      openContinuityCheck: vi.fn(),
      openTimelapse: vi.fn(),
    };
    const baseSession = {
      isMobile: false,
      workMode: "all",
      setWorkMode: vi.fn(),
      studioMainMenuGroups: [],
      studioMenubarContentHandlers: fullHandlers,
    } as unknown as StudioCuttoonEditorViewSession;

    const { rerender } = render(<StudioDrawingProjectTools session={baseSession} />);
    expect(document.querySelector('[data-studio-project-tools-previews="true"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "세로 스크롤 미리보기" }));
    expect(fullHandlers.openScrollPreview).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "독자 뷰 미리보기" }));
    expect(fullHandlers.openReaderPreview).toHaveBeenCalledOnce();

    // 최소 목업 세션(핸들러 미전달)에서도 오류 없이 렌더
    rerender(
      <StudioDrawingProjectTools
        session={{
          ...baseSession,
          studioMenubarContentHandlers: {},
        } as unknown as StudioCuttoonEditorViewSession}
      />,
    );
    expect(document.querySelector('[data-studio-project-tools-previews="true"]')).toBeNull();
  });

  it("데스크톱 44px 바의 미리보기 버튼과 InputHudStrip 미리보기·조명 토글이 지연 오버레이를 열고 실제 핸들러를 실행한다", async () => {
    const state = createStudioWorkspaceDefaultState(null);
    const openScrollPreview = vi.fn();
    const editorSession = {
      currentWorkspaceOwnerScope: "guest",
      isMobile: false,
      mobileImmersive: false,
      canvasOnlyMode: false,
      workspaceState: state,
      workMode: "all",
      // 미리보기 버튼과 옵션 줄 미리보기·조명 토글은 전체 화면 구성에서 상시 보인다(간단히는 내보내기·보기 메뉴·검색).
      uiDensityMode: "full",
      appSettings: defaultStudioAppSettings(),
      location: { pathname: "/studio/canvas", search: "?uiMode=basic", hash: "", state: null, key: "desktop" },
      studioDrawingClarityBaseline: { ownerScope: "guest", source: "default", state },
      title: "테스트 원고",
      activePageIndex: 0,
      pages: [{ id: "p1", bg: "#fff", bgGrad: null, canvasH: 900, elements: [] }],
      studioMenubarActivePageLabel: "1페이지",
      studioMainMenuGroups: [],
      saveSyncStore: createStudioSaveSyncSignalStore(),
      saving: false,
      exportMenuOpen: false,
      collaborationDocumentLocked: false,
      sharedDocument: null,
      collaborationLockMessage: () => "잠금",
      openStudioCommentCount: 0,
      strokeWidth: 8,
      setStrokeWidth: vi.fn(),
      stabilizer: 2,
      setStabilizer: vi.fn(),
      showWebtoonGuides: false,
      setShowWebtoonGuides: vi.fn(),
      effScale: 1,
      setZoom: vi.fn(),
      bg3dOpen: false,
      menuEditUndoDisabled: false,
      menuEditRedoDisabled: false,
      tool: "draw",
      drawMode: "pen",
      activatePrimaryCanvasTool: vi.fn(),
      studioMenubarContentHandlers: {
        setStudioUiDensity: vi.fn(),
        handleSave: vi.fn().mockResolvedValue(undefined),
        undo: vi.fn(),
        redo: vi.fn(),
        openScrollPreview,
        openReaderPreview: vi.fn(),
        openStoryboardGrid: vi.fn(),
        openContinuityCheck: vi.fn(),
        openTimelapse: vi.fn(),
      },
      studioMobileEditingDockHandlers: { openInspectorRoute: vi.fn() },
      studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() },
      setMobileSheet: vi.fn(),
      setMenu: vi.fn(),
      setExportMenuOpen: vi.fn(),
      setTeamPanelOpen: vi.fn(),
      setHistoryPanelOpen: vi.fn(),
      setTutorialHubOpen: vi.fn(),
    } as unknown as StudioCuttoonEditorViewSession;

    render(
      <StudioDrawingClarityProvider session={editorSession}>
        <StudioDrawingClarityBar session={editorSession} />
        <StudioDrawingInputHudStrip
          activeAuxCount={1}
          auxCollapsed={false}
          onToggleAuxCollapsed={vi.fn()}
          zenFocus={false}
          zenShortcut="`"
          onToggleZenFocus={vi.fn()}
          handedness="right"
          onToggleHandedness={vi.fn()}
          tool="draw"
          blocked={false}
          previewSession={editorSession}
        />
      </StudioDrawingClarityProvider>,
    );

    const previewBtn = document.querySelector<HTMLButtonElement>('[data-studio-clarity-preview-btn="true"]')!;
    const hudToggle = document.querySelector<HTMLButtonElement>('[data-studio-preview-hub-toggle="true"]')!;
    expect(previewBtn).toBeTruthy();
    expect(hudToggle.getAttribute("data-studio-rhythm-lighting-toggle")).toBe("true");
    expect(screen.queryByTestId("studio-canvas-preview-rhythm-overlay")).toBeNull();

    fireEvent.click(previewBtn);
    // 전체 화면 구성은 옵션 줄 지연 청크도 함께 읽어 첫 오버레이 청크가 늦게 올 수 있다.
    const overlay = await screen.findByTestId("studio-canvas-preview-rhythm-overlay", {}, { timeout: 8000 });
    expect(overlay).toBeTruthy();

    fireEvent.click(overlay.querySelector('[data-studio-preview-launcher="scroll"]')!);
    expect(openScrollPreview).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByTestId("studio-canvas-preview-rhythm-overlay")).toBeNull());

    // InputHudStrip 자체 토글로도 열림
    fireEvent.click(hudToggle);
    expect(await screen.findByTestId("studio-canvas-preview-rhythm-overlay")).toBeTruthy();
  });

  it("수정이력 버튼·아이콘 비겹침 규칙과 계층 z-index·Zero-Violet OKLCH 계약을 지킨다", () => {
    const clarityCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingClarity.css"),
      "utf8",
    );
    const jewelCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingJewelChrome.css"),
      "utf8",
    );
    const mobileCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingMobileWorkspace.css"),
      "utf8",
    );
    const artCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/tool-artwork/StudioToolArtwork.css"),
      "utf8",
    );

    expect(clarityCss).toContain('[data-studio-clarity-history-btn="true"]');
    expect(clarityCss).toContain("flex-shrink:0");
    expect(clarityCss).toContain("isolation:isolate");
    expect(clarityCss).toMatch(/z-index:\s*50;/u);
    expect(clarityCss).toMatch(/z-index:\s*45;/u);
    expect(clarityCss).toMatch(/z-index:\s*35;/u);
    expect(clarityCss).toMatch(/z-index:\s*30;/u);
    expect(clarityCss).toMatch(/z-index:\s*25;/u);
    expect(clarityCss).toContain('@media(min-width:1280px){.studio-drawing-workflow-switcher{display:inline-flex}}');
    expect(clarityCss).toContain('[data-studio-rail-tool-id="frame-anim"]');
    // 도구 계열별 보석색은 강조색 하나로 모았다(SPEC §6): 셀렉터는 남고 값은 --color-accent.
    expect(clarityCss).toMatch(/\[data-studio-rail-tool-id="frame-anim"\]\{\s*--studio-jewel-ink:var\(--color-accent\);/u);
    expect(artCss).toContain("display: inline-flex;");
    expect(artCss).toContain("isolation: isolate;");

    // Zero-Violet 검증: OKLCH 보라(264~320도) 색조 미포함
    for (const css of [clarityCss, jewelCss, mobileCss, artCss]) {
      const hues = [...css.matchAll(/oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)/gu)].map((m) => Number(m[1]));
      expect(hues.some((h) => h >= 264 && h <= 325)).toBe(false);
    }
  });

  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const nextClose = vi.fn();
    const session = createPreviewSession();
    const trigger = document.createElement("button");
    document.body.append(trigger);
    const view = (onClose: () => void) => (
      <StudioCanvasPreviewAndRhythmOverlay
        open
        onClose={() => onClose()}
        session={session}
        returnFocus={() => trigger}
      />
    );
    const { rerender } = render(view(firstClose));
    const opened = screen.getByRole("button", { name: "미리보기 허브 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(opened));

    const control = screen.getByTestId("studio-preview-zoom-fit");
    control.focus();
    expect(document.activeElement).toBe(control);
    rerender(view(nextClose));
    await act(async () => {
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
    });
    expect(document.activeElement).toBe(control);

    fireEvent.keyDown(control, { key: "Escape" });
    expect(nextClose).toHaveBeenCalledTimes(1);
    expect(firstClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });
});
