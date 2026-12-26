// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioCanvasStatusRail,
  type StudioCanvasStatusRailProps,
} from "./StudioCanvasStatusRail";
import {
  renderStudioCanvasStickyBanners,
  type StudioCanvasStickyBannersContext,
} from "./StudioCanvasStickyBanners";

import { activateStudioRejectedStrokeRecovery, setStudioRejectedStrokeStorageError } from "../workspace/rejected-stroke-recovery";
import type { ReactNode } from "react";
import { DrawingClarityContext } from "../studio-cuttoon-editor/StudioDrawingClarityContext";

const viewportState = vi.hoisted(() => ({ mobile: false }));

vi.mock("@/shared/hooks/use-media-query", () => ({
  useIsMobile: () => viewportState.mobile,
}));

vi.mock("../live/StudioLiveCollaborationQuickControls", () => ({
  StudioLiveCollaborationQuickControls: () => <button type="button">협업 설정</button>,
}));

vi.mock("../studio-page-lazy-ui", () => ({
  StudioLivePresenceDockConnected: () => <button type="button">팀원 보기</button>,
}));

vi.mock("../workspace/view-tools-hud-loader", () => ({
  StudioViewToolsHud: ({ mode, onClose }: { mode: string; onClose: () => void }) => (
    <div role="toolbar" aria-label={`${mode} view controls`}>
      <button type="button" onClick={onClose}>보기 닫기</button>
    </div>
  ),
}));

vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({
    hint,
    children,
    className,
  }: {
    hint: {
      id: string;
      description: string;
      preview?: string;
      previewVariant?: string;
    };
    children: ReactNode;
    className?: string;
  }) => (
    <span
      className={className}
      data-testid={`hint-${hint.id}`}
      data-hint-description={hint.description}
      data-hint-preview={hint.preview}
      data-hint-preview-variant={hint.previewVariant}
    >
      {children}
    </span>
  ),
}));

afterEach(() => {
  cleanup();
  viewportState.mobile = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createStickyProps(viewTool: "zoom" | "rotate" | null): StudioCanvasStickyBannersContext {
  const activePage = { id: "page-1", elements: [], bg: "#fff", bgGrad: null, canvasH: 1080 };
  return {
    activePage,
    canvasFlipH: false,
    canvasRotation: 0,
    closeViewToolWithFocus: vi.fn(),
    collaborationDocumentUnavailable: false,
    commentPinArmed: false,
    commitPages: vi.fn(() => true),
    dismissQuickStart: vi.fn(),
    effScale: 1,
    fitCanvasToWidth: vi.fn(),
    followingStudioSessionId: null,
    navigate: vi.fn(),
    pages: [activePage],
    remixId: null,
    resetView: vi.fn(),
    rotateCanvasView: vi.fn(),
    setActualPixelView: vi.fn(),
    setCurrentPageId: vi.fn(() => true),
    setFollowingStudioSessionId: vi.fn(),
    setSelectedId: vi.fn(),
    setTeamPanelOpen: vi.fn(),
    setTool: vi.fn(),
    setZoom: vi.fn(),
    sourceHydrationPending: false,
    stopStudioCommentPlacementSession: vi.fn(),
    studioCrdtOperationSyncReady: true,
    t: (key) => key,
    toggleHorizontalCanvasView: vi.fn(),
    viewTool,
    workHydrationFailed: false,
    workHydrationUnsupportedFormat: false,
    workId: null,
    zoom: 1,
  };
}

function createProps(
  overrides: Partial<StudioCanvasStatusRailProps> = {}
): StudioCanvasStatusRailProps {
  return {
    mobileImmersive: false,
    hasAutosave: false,
    autosaveRestoreBlockedReason: null,
    selectionCount: 0,
    advancedFillBusy: false,
    advancedFillPreviewMessage: null,
    advancedFillActive: false,
    onDownloadAutosaveBackup: vi.fn(),
    onRestoreAutosave: vi.fn(),
    onClearAutosave: vi.fn(),
    onGroupSelection: vi.fn(),
    onUngroupSelection: vi.fn(),
    onToggleSelectionLock: vi.fn(),
    onReorderSelection: vi.fn(),
    onAlignSelection: vi.fn(),
    onDuplicateSelection: vi.fn(),
    onRemoveSelection: vi.fn(),
    onClearSelection: vi.fn(),
    onCancelAdvancedFillPreview: vi.fn(),
    onApplyAdvancedFillPreview: vi.fn(),
    onCancelAdvancedFillCalculation: vi.fn(),
    ...overrides,
  };
}

describe("StudioCanvasStatusRail", () => {
  it.each([true, false])("작은 화면의 복구 목록 재시도는 하단 보기 설정과 분리하고 읽기가 끝나면 닫는다 (몰입 %s)", async (mobileImmersive) => {
    viewportState.mobile = true;
    const load = vi.fn().mockResolvedValue([]);
    const deactivate = activateStudioRejectedStrokeRecovery("test-read-notice", {
      load, save: vi.fn(), delete: vi.fn(), confirmRestored: vi.fn(),
    });
    try {
      setStudioRejectedStrokeStorageError("test-read-notice", "복구 목록을 읽지 못했습니다.");
      render(<StudioCanvasStatusRail {...createProps({ mobileImmersive })} />);
      const retry = screen.getByRole("button", { name: "복구 목록 다시 읽기" });
      const rail = retry.closest("[data-studio-canvas-status-rail]");
      expect(rail).toBeTruthy();
      expect(retry.closest("[data-studio-reliability-status-rail]")).toBeNull();
      if (mobileImmersive) expect(rail?.getAttribute("data-studio-canvas-status-rail-filled")).toBe("true");
      fireEvent.click(retry);
      await waitFor(() => expect(screen.queryByRole("button", { name: "복구 목록 다시 읽기" })).toBeNull());
      expect(load).toHaveBeenCalledOnce();
    } finally { act(deactivate); }
  });

  it("offers a backup instead of an unsafe autosave restore", () => {
    const props = createProps({
      hasAutosave: true,
      autosaveRestoreBlockedReason: "revision-mismatch",
    });

    render(<StudioCanvasStatusRail {...props} />);

    expect(screen.getByText(/저장된 작품과 내용이 달라/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "이어서 그리기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "백업 파일 받기" }));
    fireEvent.click(screen.getByRole("button", { name: "다른 방법" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 그림 삭제…" }));

    expect(props.onDownloadAutosaveBackup).toHaveBeenCalledOnce();
    expect(props.onClearAutosave).toHaveBeenCalledOnce();
  });

  it("replaces the recovery banner with a read-only notice in a follower tab", () => {
    // 후발 탭에서 "이어서 그리기"를 누르면 선행 탭의 문서를 메모리에 올려놓고 저장은 못 하는
    // 최악의 상태가 된다 — 화면에는 작업이 있는데 어디에도 남지 않는다.
    const props = createProps({
      hasAutosave: true,
      autosaveDocumentLeadership: { role: "follower", basis: "web-lock" },
    });

    render(<StudioCanvasStatusRail {...props} />);

    expect(screen.getByText(/다른 탭에서 편집 중/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "이어서 그리기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "이전 그림 삭제…" })).toBeNull();
    expect(screen.getByRole("button", { name: "새로고침으로 다시 확인" })).toBeTruthy();
  });

  it("lets a Magma jam follower keep drawing instead of looking read-only", () => {
    const props = createProps({
      hasAutosave: true,
      autosaveLiveJam: true,
      autosaveDocumentLeadership: { role: "follower", basis: "web-lock" },
    });

    render(<StudioCanvasStatusRail {...props} />);

    expect(screen.getByText(/같이 그리는 중/u)).toBeTruthy();
    expect(screen.getByText(/이 탭에서도 바로 그릴 수 있어요/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "새로고침으로 다시 확인" })).toBeNull();
    expect(document.querySelector("[data-studio-autosave-live-jam='true']")).toBeTruthy();
  });

  it("does not auto-resume when durable document leadership is unresolved", () => {
    const props = createProps({ hasAutosave: true, autosaveDocumentLeadership: null });

    render(<StudioCanvasStatusRail {...props} />);

    expect(props.onRestoreAutosave).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "저장 상태를 확인해 주세요" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "이어서 그리기" })).toBeTruthy();
  });

  it("auto-resumes a compatible autosave in the leading tab without a choice gate", () => {
    const props = createProps({
      hasAutosave: true,
      autosaveDocumentLeadership: { role: "leader", basis: "web-lock" },
    });

    render(<StudioCanvasStatusRail {...props} />);

    expect(props.onRestoreAutosave).toHaveBeenCalledOnce();
    // 전폭 안내 띠가 아니라 짧은 상태 한 줄(제목 자리가 있으면 그 자리의 점)이다.
    expect(screen.getByText("마지막 작업을 이어 여는 중이에요").closest("[role='status'][aria-busy='true']")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /이어/ })).toBeNull();
    expect(screen.queryByText(/다른 탭에서 편집 중/u)).toBeNull();
  });

  it("returns focus to the safe recovery action after the clear decision settles", async () => {
    // 자동 복구가 실패한 경우에만 복구 선택을 노출한다. 파괴 승인 뒤에는 삭제 버튼이 아니라
    // 안전한 "다시 이어 열기" 쪽으로 포커스를 되돌린다.
    let settle!: () => void;
    const decision = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const props = createProps({
      hasAutosave: true,
      autosaveDocumentLeadership: { role: "leader", basis: "web-lock" },
      onRestoreAutosave: vi.fn(() => Promise.reject(new Error("restore failed"))),
      onClearAutosave: vi.fn(() => decision),
    });

    render(<StudioCanvasStatusRail {...props} />);
    const restore = await screen.findByRole("button", { name: "다시 이어 열기" });
    fireEvent.click(screen.getByRole("button", { name: "다른 방법" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 그림 삭제…" }));

    expect(props.onClearAutosave).toHaveBeenCalledOnce();
    expect(document.activeElement).not.toBe(restore);

    settle();
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(restore);
    });
  });

  it("restores a compatible autosave through the semantic callback automatically", () => {
    const props = createProps({
      hasAutosave: true,
      autosaveDocumentLeadership: { role: "leader", basis: "web-lock" },
    });

    render(<StudioCanvasStatusRail {...props} />);

    expect(props.onRestoreAutosave).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "백업 파일 받기" })).toBeNull();
    expect(screen.queryByRole("link", { name: /새 그림 그리기/ })).toBeNull();
  });

  it("새 드로잉 화면은 선택 도구를 기존 옵션 줄에서 열고 해제하면 비운다", () => {
    const selectionHost = document.createElement("div");
    document.body.append(selectionHost);
    const props = createProps();
    const state = { active: true, available: true, panel: null, selectionHost,
      open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn() };
    const editor = (selectionCount: number) => <DrawingClarityContext.Provider value={state}>
      <StudioCanvasStatusRail {...props} selectionCount={selectionCount} />
    </DrawingClarityContext.Provider>;
    try {
      const view = render(editor(0));
      expect(selectionHost.childElementCount).toBe(0);
      view.rerender(editor(2));
      const group = screen.getByRole("button", { name: "선택 요소 그룹화" });
      expect(selectionHost.contains(group)).toBe(true);
      expect(view.container.querySelector("[data-studio-selection-command-lane]")).toBeNull();
      fireEvent.click(group);
      expect(props.onGroupSelection).toHaveBeenCalledOnce();
      view.rerender(editor(0));
      expect(selectionHost.childElementCount).toBe(0);
    } finally {
      selectionHost.remove();
    }
  });

  it("태블릿은 폭이 모바일이어도 상단 옵션 줄이 떠 있으면 선택 명령을 그 줄에 보인다", () => {
    // 태블릿의 엄지 막대는 닫힌 레이어 칸 안에 있다. 여기서도 빼면 복제·삭제를 누를 곳이 한 군데도 없다.
    viewportState.mobile = true;
    const selectionHost = document.createElement("div");
    document.body.append(selectionHost);
    const props = createProps({ mobileImmersive: true });
    const state = { active: true, available: true, panel: null, selectionHost,
      open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn() };
    const editor = (selectionCount: number) => <DrawingClarityContext.Provider value={state}>
      <StudioCanvasStatusRail {...props} selectionCount={selectionCount} />
    </DrawingClarityContext.Provider>;
    try {
      const view = render(editor(0));
      expect(selectionHost.childElementCount).toBe(0);
      view.rerender(editor(1));
      fireEvent.click(within(selectionHost).getByRole("button", { name: "선택 복제" }));
      expect(props.onDuplicateSelection).toHaveBeenCalledOnce();
      fireEvent.click(within(selectionHost).getByRole("button", { name: "삭제" }));
      expect(props.onRemoveSelection).toHaveBeenCalledOnce();
      // 명령은 옵션 줄로 갔으므로 캔버스 위 고지 띠는 담은 것이 없는 채로 접혀 있어야 한다.
      const rail = view.container.querySelector("[data-studio-canvas-status-rail]");
      expect(rail?.getAttribute("data-studio-canvas-status-rail-filled")).toBe("false");
      expect(rail?.className).toContain("hidden");
    } finally {
      selectionHost.remove();
    }
  });

  it("reserves the selection command lane so selecting cannot move the canvas", () => {
    // 측정된 결함(#15): 이 바가 선택될 때만 마운트돼 아래 캔버스를 51px 밀어 내렸고, 이미
    // 시작된 Konva 드래그가 낡은 스테이지 원점을 계속 써서 요소가 정확히 그만큼 위로 튀었다.
    // 레인은 선택 유무와 무관하게 **항상 있어야** 한다 — 그래야 캔버스 기하가 선택 상태와
    // 무관해진다. 비어 있을 때는 조용한 안내만 두고, 캔버스를 덮지 않도록 흐름 안에 남는다.
    const props = createProps({ selectionCount: 0 });
    const { container, rerender } = render(<StudioCanvasStatusRail {...props} />);

    const emptyLane = container.querySelector("[data-studio-selection-command-lane]");
    expect(emptyLane).toBeTruthy();
    expect(emptyLane?.className).toContain("h-[2.6875rem]");
    expect(container.querySelector("[data-studio-selection-command-reserve]")).toBeTruthy();
    // 예약 자리는 보조기술에 잡히면 안 된다 — 실제 명령이 아니라 자리표시자다.
    expect(
      container
        .querySelector("[data-studio-selection-command-reserve]")
        ?.getAttribute("aria-hidden")
    ).toBe("true");

    rerender(<StudioCanvasStatusRail {...props} selectionCount={3} />);
    const filledLane = container.querySelector("[data-studio-selection-command-lane]");
    expect(filledLane).toBeTruthy();
    // 같은 레인, 같은 높이 클래스. 선택은 레인 안을 채울 뿐 레인 크기를 바꾸지 않는다.
    expect(filledLane?.className).toBe(emptyLane?.className);
    expect(container.querySelector("[data-studio-selection-command-reserve]")).toBeNull();
    expect(screen.getByRole("button", { name: "선택 요소 그룹화" })).toBeTruthy();
  });

  it("선택 동작 줄: 단추는 줄어들거나 겹치지 않고, 안내 문구가 남는 폭만 쓴다", () => {
    // 접근성 점검(axe target-size)이 1440px 에서 잡은 결함: 안내 문구가 폭을 그대로 차지해 오른쪽
    // 단추(복제·삭제·해제)가 줄 밖으로 잘렸고, 힌트 래퍼가 폭 0 으로 줄어 단추끼리 겹쳤다.
    const props = createProps({ selectionCount: 2 });
    const { container } = render(<StudioCanvasStatusRail {...props} />);
    const lane = container.querySelector("[data-studio-selection-command-lane]");
    const row = lane?.firstElementChild;
    expect(row).toBeTruthy();

    // 안내 문구는 흐르는 칸이다: 남는 폭만 쓰고(flex-1 min-w-0), 넘치면 줄임표로 줄어든다(truncate).
    const hint = Array.from(row?.children ?? []).find((child) => child.className.includes("xl:inline"));
    expect(hint?.className.split(/\s/u)).toEqual(expect.arrayContaining(["min-w-0", "flex-1", "truncate"]));
    expect(hint?.className).not.toContain("shrink-0");

    // 힌트 래퍼(StudioToolHintTarget)는 줄어들지 않고, 단추는 24px 이상(WCAG 2.5.8)을 보장한다.
    const lock = screen.getByRole("button", { name: "선택 잠금" });
    expect(lock.className.split(/\s/u)).toEqual(expect.arrayContaining(["min-h-6", "min-w-6"]));
    expect(lock.parentElement?.className.split(/\s/u)).toContain("shrink-0");
    const remove = screen.getByRole("button", { name: "삭제" });
    expect(remove.className.split(/\s/u)).toContain("shrink-0");
  });

  it("선택 동작 줄: 복제·삭제·해제는 옆으로 미는 묶음 밖이라 좁은 폭에서도 보이고, 순서는 정렬 다음 그대로다", () => {
    // 768px 태블릿에서 이 줄은 화면보다 길다. 셋이 미는 묶음 끝에 있으면 가장 자주 쓰는 명령만 화면 밖으로 밀린다.
    render(<StudioCanvasStatusRail {...createProps({ selectionCount: 1 })} />);
    const button = (name: string) => screen.getByRole("button", { name });
    const scroller = button("선택 요소 아래쪽 정렬").closest(".overflow-x-auto");
    expect(scroller).not.toBeNull();
    const pinned = ["선택 복제", "삭제", "해제"].map(button);
    for (const item of pinned) {
      expect(scroller?.contains(item)).toBe(false);
      expect(item.closest("[data-studio-selection-pinned-actions]")?.className.split(/\s/u)).toContain("shrink-0");
    }
    const order = screen.getAllByRole("button");
    expect(order.slice(-3)).toEqual(pinned);
    expect(order.at(-4)).toBe(button("선택 요소 아래쪽 정렬"));
  });

  it("drops the selection command lane entirely below lg, selected or not", () => {
    // 360px 에서 이 레인은 51px(바 43px + mb-2 8px)의 그리기 면적을 상시 먹는데, 그 명령은
    // 플로팅 "선택 항목 빠른 작업" 바가 이미 엄지 영역에 제공한다. 예약을 없애도 조건이
    // **뷰포트**라서 선택 유무와 무관하게 항상 없다 — 캔버스 원점 이동 0px 불변식은 그대로다.
    viewportState.mobile = true;
    const props = createProps({ selectionCount: 0 });
    const { container, rerender } = render(<StudioCanvasStatusRail {...props} />);

    expect(container.querySelector("[data-studio-selection-command-lane]")).toBeNull();
    expect(container.querySelector("[data-studio-selection-command-reserve]")).toBeNull();

    rerender(<StudioCanvasStatusRail {...props} selectionCount={3} />);
    // 선택이 생겨도 레인이 되돌아오면 안 된다 — 그 순간이 곧 캔버스가 밀리는 순간이다.
    expect(container.querySelector("[data-studio-selection-command-lane]")).toBeNull();
    expect(screen.queryByRole("button", { name: "선택 요소 그룹화" })).toBeNull();
  });

  it("preserves selection thresholds and every semantic layout callback", () => {
    const props = createProps({ selectionCount: 1 });
    const { rerender } = render(<StudioCanvasStatusRail {...props} />);

    expect(screen.queryByRole("button", { name: "선택 요소 그룹화" })).toBeNull();
    expect(screen.getByRole("button", { name: "선택 요소 왼쪽 정렬" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "선택 요소 가로 균등 분배" })).toBeNull();

    rerender(<StudioCanvasStatusRail {...props} selectionCount={2} />);
    expect(
      screen.getByRole("button", { name: "선택 요소 그룹화" }).getAttribute("aria-keyshortcuts")
    ).toBe("Control+G Meta+G");
    expect(screen.queryByRole("button", { name: "선택 요소 가로 균등 분배" })).toBeNull();

    rerender(<StudioCanvasStatusRail {...props} selectionCount={3} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 그룹화" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 잠금" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 맨 앞으로" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 맨 뒤로" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 왼쪽 정렬" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 가로 가운데 정렬" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 오른쪽 정렬" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 위쪽 정렬" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 세로 가운데 정렬" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 아래쪽 정렬" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 가로 균등 분배" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 요소 세로 균등 분배" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 복제" }));
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    fireEvent.click(screen.getByRole("button", { name: "해제" }));

    expect(props.onGroupSelection).toHaveBeenCalledOnce();
    expect(props.onToggleSelectionLock).toHaveBeenCalledOnce();
    expect(props.onReorderSelection).toHaveBeenNthCalledWith(1, "front");
    expect(props.onReorderSelection).toHaveBeenNthCalledWith(2, "back");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(1, "left");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(2, "hcenter");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(3, "right");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(4, "top");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(5, "vcenter");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(6, "bottom");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(7, "distributeH");
    expect(props.onAlignSelection).toHaveBeenNthCalledWith(8, "distributeV");
    expect(props.onDuplicateSelection).toHaveBeenCalledOnce();
    expect(props.onRemoveSelection).toHaveBeenCalledOnce();
    expect(props.onClearSelection).toHaveBeenCalledOnce();
  });

  it("switches a complete group between ungroup and lock recovery actions", () => {
    const props = createProps({
      selectionCount: 2,
      selectionGroupName: "주인공",
      selectionLockState: "locked",
    });

    render(<StudioCanvasStatusRail {...props} />);

    expect(screen.queryByRole("button", { name: "선택 요소 그룹화" })).toBeNull();
    expect(screen.getByText("주인공")).toBeTruthy();
    expect(screen.getByRole("button", { name: "선택 그룹 왼쪽 정렬" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "선택 요소 가로 균등 분배" })).toBeNull();
    const ungroupButton = screen.getByRole("button", { name: "선택 그룹 해제" });
    expect(ungroupButton.getAttribute("aria-keyshortcuts")).toBe(
      "Shift+Control+G Shift+Meta+G"
    );
    fireEvent.click(ungroupButton);
    fireEvent.click(screen.getByRole("button", { name: "선택 잠금 해제" }));

    expect(props.onUngroupSelection).toHaveBeenCalledOnce();
    expect(props.onToggleSelectionLock).toHaveBeenCalledOnce();
  });

  it("labels mixed lock state without adding another vertical toolbar row", () => {
    const { container } = render(
      <StudioCanvasStatusRail
        {...createProps({
          selectionCount: 2,
          selectionLockState: "mixed",
        })}
      />
    );

    expect(screen.getByRole("button", { name: "선택 잠금 통일" })).toBeTruthy();
    expect(screen.getByText("혼합")).toBeTruthy();
    const actionStrip = screen.getByRole("button", { name: "선택 잠금 통일" }).parentElement
      ?.parentElement;
    expect(actionStrip?.className).toContain("overflow-x-auto");
    expect(container.querySelector("[data-studio-canvas-status-rail]")).toBeTruthy();
  });

  it("keeps the current group internal-edit mode visible without an object selection", () => {
    const { container } = render(
      <StudioCanvasStatusRail
        {...createProps({
          selectionCount: 0,
          activeGroupName: "주인공 연출 그룹",
        })}
      />
    );

    const status = screen.getByRole("status", {
      name: "주인공 연출 그룹 내부 편집 중. Esc로 그룹 전체 선택",
    });
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.getAttribute("aria-atomic")).toBe("true");
    expect(status.textContent).toContain("주인공 연출 그룹");
    expect(status.textContent).toContain("내부 편집");
    expect(status.textContent).toContain("Esc로 그룹 전체 선택");
    expect(container.querySelector("[data-studio-group-internal-edit-status]")).toBe(status);
    expect(screen.queryByRole("button", { name: "선택 요소 그룹화" })).toBeNull();
  });

  it("contains long group names responsively and preserves selection actions", () => {
    const props = createProps({
      selectionCount: 2,
      activeGroupName:
        "아주 긴 주인공과 배경 및 전경 연출을 함께 관리하는 그룹 이름",
    });
    render(<StudioCanvasStatusRail {...props} />);

    const status = screen.getByRole("status", { name: /아주 긴 주인공.*내부 편집 중/ });
    const groupName = screen.getByText(
      "아주 긴 주인공과 배경 및 전경 연출을 함께 관리하는 그룹 이름"
    );
    expect(status.className).toContain("flex-wrap");
    expect(groupName.className).toContain("truncate");
    expect(groupName.className).toContain("max-w-[min(12rem,58vw)]");

    fireEvent.click(screen.getByRole("button", { name: "선택 요소 그룹화" }));
    expect(props.onGroupSelection).toHaveBeenCalledOnce();
  });

  it("does not announce an empty active group name", () => {
    render(
      <StudioCanvasStatusRail
        {...createProps({
          activeGroupName: "   ",
        })}
      />
    );

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps selection actions at 44px on coarse pointers and exposes unavailable reasons", () => {
    const props = createProps({
      selectionCount: 3,
      groupSelectionDisabledReason: "기존 그룹을 먼저 해제하세요.",
      alignmentSelectionDisabledReason: "여러 그룹은 그룹별로 정렬하세요.",
    });
    render(<StudioCanvasStatusRail {...props} />);

    const group = screen.getByRole("button", { name: "선택 요소 그룹화" });
    const align = screen.getByRole("button", { name: "선택 요소 왼쪽 정렬" });
    const lock = screen.getByRole("button", { name: "선택 잠금" });

    for (const button of [group, align, lock]) {
      expect(button.className).toContain("pointer-coarse:min-h-11");
      expect(button.className).toContain("pointer-coarse:min-w-11");
    }
    expect((group as HTMLButtonElement).disabled).toBe(true);
    expect((align as HTMLButtonElement).disabled).toBe(true);
    expect((lock as HTMLButtonElement).disabled).toBe(false);
    expect(
      (screen.getByRole("button", {
        name: "선택 요소 맨 앞으로",
      }) as HTMLButtonElement).disabled
    ).toBe(false);
    fireEvent.click(group);
    fireEvent.click(align);
    expect(props.onGroupSelection).not.toHaveBeenCalled();
    expect(props.onAlignSelection).not.toHaveBeenCalled();
  });

  it("gates group-wide mutations without disabling unrelated alignment reasons", () => {
    const props = createProps({
      selectionCount: 2,
      selectionGroupName: "잠긴 원고 그룹",
      layoutSelectionDisabledReason: "검토 잠금을 먼저 해제하세요.",
    });
    render(<StudioCanvasStatusRail {...props} />);

    const ungroup = screen.getByRole("button", { name: "선택 그룹 해제" });
    const front = screen.getByRole("button", { name: "선택 요소 맨 앞으로" });
    const align = screen.getByRole("button", { name: "선택 그룹 왼쪽 정렬" });
    expect((ungroup as HTMLButtonElement).disabled).toBe(true);
    expect((front as HTMLButtonElement).disabled).toBe(true);
    expect((align as HTMLButtonElement).disabled).toBe(false);
  });

  it("exposes the bubble-merge action only when armed and gates it on the reason", () => {
    const hidden = createProps({ selectionCount: 2 });
    const { rerender } = render(<StudioCanvasStatusRail {...hidden} />);
    expect(screen.queryByRole("button", { name: "선택한 말풍선 병합" })).toBeNull();

    const enabled = createProps({
      selectionCount: 2,
      showBubbleMerge: true,
      bubbleMergeDisabledReason: null,
      onMergeBubbles: vi.fn(),
    });
    rerender(<StudioCanvasStatusRail {...enabled} />);
    const mergeButton = screen.getByRole("button", { name: "선택한 말풍선 병합" });
    expect(mergeButton).toBeTruthy();
    expect(mergeButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(mergeButton);
    expect(enabled.onMergeBubbles).toHaveBeenCalledOnce();

    const gated = createProps({
      selectionCount: 3,
      showBubbleMerge: true,
      bubbleMergeDisabledReason: "말풍선만 함께 선택해야 병합할 수 있어요.",
      onMergeBubbles: vi.fn(),
    });
    rerender(<StudioCanvasStatusRail {...gated} />);
    const disabledButton = screen.getByRole("button", { name: "선택한 말풍선 병합" });
    expect(disabledButton.hasAttribute("disabled")).toBe(true);
    fireEvent.click(disabledButton);
    expect(gated.onMergeBubbles).not.toHaveBeenCalled();
  });

  it("컷을 둘 이상 고르면 «컷 합치기»를 보이고, 편집이 잠기면 이유와 함께 막는다", () => {
    const { rerender } = render(<StudioCanvasStatusRail {...createProps({ selectionCount: 2 })} />);
    expect(screen.queryByRole("button", { name: "컷 합치기" })).toBeNull();

    const onMergeCuts = vi.fn();
    rerender(<StudioCanvasStatusRail {...createProps({ selectionCount: 2, onMergeCuts })} />);
    fireEvent.click(screen.getByRole("button", { name: "컷 합치기" }));
    expect(onMergeCuts).toHaveBeenCalledOnce();

    rerender(<StudioCanvasStatusRail {...createProps({ selectionCount: 2, onMergeCuts, layoutSelectionDisabledReason: "검토 잠금 상태예요." })} />);
    const locked = screen.getByRole<HTMLButtonElement>("button", { name: "컷 합치기" });
    expect(locked.disabled).toBe(true);
    expect(locked.title).toBe("검토 잠금 상태예요.");
  });

  it("registers one exact rich preview per layout action without native titles", () => {
    const { container } = render(
      <StudioCanvasStatusRail {...createProps({ selectionCount: 3 })} />
    );

    expect(container.querySelector("[title]")).toBeNull();

    const previewTargets = [
      ...container.querySelectorAll<HTMLElement>('[data-hint-preview="selection-layout"]'),
    ];
    expect(previewTargets).toHaveLength(9);
    expect(previewTargets.map((target) => target.dataset.hintPreviewVariant)).toEqual([
      "group",
      "align-left",
      "align-hcenter",
      "align-right",
      "align-top",
      "align-vcenter",
      "align-bottom",
      "distribute-horizontal",
      "distribute-vertical",
    ]);
    expect(screen.getByTestId("hint-selection-layout-group").dataset.hintDescription).toContain(
      "2개 이상"
    );
    expect(
      screen.getByTestId("hint-selection-layout-distribute-horizontal").dataset.hintDescription
    ).toContain("3개 이상");
    expect(
      screen.getByTestId("hint-selection-layout-distribute-vertical").dataset.hintDescription
    ).toContain("3개 이상");
  });

  it("keeps advanced-fill cancellation and preview application distinct", () => {
    const props = createProps({ advancedFillBusy: true });
    const { rerender } = render(<StudioCanvasStatusRail {...props} />);

    expect(screen.getByRole("status").textContent).toContain("고급 채우기 분석 중");
    fireEvent.click(screen.getByRole("button", { name: "계산 취소" }));
    expect(props.onCancelAdvancedFillCalculation).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /적용/ })).toBeNull();

    rerender(
      <StudioCanvasStatusRail
        {...props}
        advancedFillBusy={false}
        advancedFillPreviewMessage="3개 영역을 찾았어요."
        advancedFillActive
      />
    );
    expect(screen.getByRole("status").textContent).toContain("다른 영역을 탭해");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    fireEvent.click(screen.getByRole("button", { name: "적용 · 실행취소 1회" }));

    expect(props.onCancelAdvancedFillPreview).toHaveBeenCalledOnce();
    expect(props.onApplyAdvancedFillPreview).toHaveBeenCalledOnce();
  });

  it("marks the mobile rail as its own bounded overlay scroll region when it holds a notice", () => {
    viewportState.mobile = true;
    const { container } = render(
      <StudioCanvasStatusRail {...createProps({ mobileImmersive: true, hasAutosave: true })} />
    );

    const rail = container.querySelector("[data-studio-canvas-status-rail]");
    expect(rail?.getAttribute("data-studio-canvas-status-rail-filled")).toBe("true");
    expect(rail?.className).toContain("overflow-y-auto");
    expect(rail?.className).not.toContain("contents");
    expect(rail?.className).toContain("px-2");
    // 담을 게 생겨도 캔버스를 밀지 않는다 — 흐름 밖에서 덮는다. 흐름 안이었다면 배너가
    // 붙는 순간 스테이지 원점이 내려가 진행 중인 드래그·획이 그만큼 튄다.
    expect(rail?.className).toContain("absolute");
    expect((rail as HTMLElement | null)?.style.top).toBe("8rem");
  });

  it.each([
    { mode: "zoom", mobileImmersive: true },
    { mode: "rotate", mobileImmersive: true },
    { mode: "zoom", mobileImmersive: false },
    { mode: "rotate", mobileImmersive: false },
  ] as const)("모바일 알림은 협업 배치($mobileImmersive)와 $mode 도구 아래에 머문다", ({ mode, mobileImmersive }) => {
    viewportState.mobile = true;
    const resizeCallbacks: Array<() => void> = [];
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
    const flushFrames = () => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach(callback => callback(0));
    };
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(() => callback([], this));
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute("data-testid") && this.dataset.testid === "viewport") {
        return new DOMRect(0, 20, 320, 720);
      }
      if (this.parentElement?.hasAttribute("data-studio-floating-controls")) {
        return new DOMRect(0, 84, 320, this.querySelector('[role="toolbar"]') ? 124 : 44);
      }
      return new DOMRect();
    });

    const stickyProps = { ...createStickyProps(mode), mobileImmersive };
    const railProps = createProps({ mobileImmersive: true, hasAutosave: true });
    const viewport = (viewTool: typeof mode | null) => (
      <div data-testid="viewport" data-studio-mobile-immersive="true">
        {renderStudioCanvasStickyBanners({ ...stickyProps, viewTool })}
        <StudioCanvasStatusRail {...railProps} />
      </div>
    );
    const { container, rerender } = render(viewport(mode));
    const band = container.querySelector<HTMLElement>("[data-studio-floating-controls]");
    const stack = band?.firstElementChild;
    const presence = container.querySelector("[data-studio-presence-controls]");
    const hud = screen.getByRole("toolbar", { name: `${mode} view controls` });
    const rail = container.querySelector<HTMLElement>("[data-studio-canvas-status-rail]");

    expect(band?.className.split(/\s/u)).toEqual(expect.arrayContaining([
      "sticky", "top-2", '[[data-studio-mobile-immersive="true"]_&]:top-16', "h-0",
    ]));
    expect(stack?.className).toBe("flex flex-col gap-2");
    const disclosure = stack?.firstElementChild;
    expect(disclosure?.tagName).toBe("DETAILS");
    expect(disclosure?.querySelector("[data-studio-presence-controls]")).toBe(presence);
    expect(disclosure?.hasAttribute("open")).toBe(!mobileImmersive);
    const summary = disclosure?.querySelector("summary");
    expect(summary?.hasAttribute("hidden")).toBe(!mobileImmersive);
    if (mobileImmersive) expect(summary?.getAttribute("aria-expanded")).toBe("false");
    expect(disclosure?.querySelector("[data-studio-collaboration-body]")?.hasAttribute("hidden")).toBe(mobileImmersive);
    expect(stack?.lastElementChild).toBe(hud.parentElement);
    expect(presence?.className).not.toMatch(/\bsticky\b|\bh-0\b/u);
    expect(hud.parentElement?.className).not.toMatch(/\bsticky\b|\bh-0\b/u);
    expect(observe).toHaveBeenCalledWith(stack);
    expect(rail?.style.top).toBe("196px");

    fireEvent.click(screen.getByRole("button", { name: "보기 닫기" }));
    expect(stickyProps.closeViewToolWithFocus).toHaveBeenCalledOnce();
    rerender(viewport(null));
    act(() => { resizeCallbacks.forEach((callback) => callback()); flushFrames(); });
    expect(screen.queryByRole("toolbar", { name: `${mode} view controls` })).toBeNull();
    expect(rail?.style.top).toBe("116px");
  });

  it("gives the empty mobile notice strip zero drawing area", () => {
    // 360×640 에서 이 띠는 담긴 것이 하나도 없어도 떠 있는 상단 바를 피하는 3.75rem
    // (60px) 여백만으로 그리기 면적의 9.4% 를 먹었다.
    viewportState.mobile = true;
    const { container } = render(
      <StudioCanvasStatusRail {...createProps({ mobileImmersive: true })} />
    );

    const rail = container.querySelector("[data-studio-canvas-status-rail]");
    expect(rail?.getAttribute("data-studio-canvas-status-rail-filled")).toBe("false");
    expect(rail?.className).toContain("hidden");
    expect((rail as HTMLElement | null)?.style.top).toBe("");
  });

  it("floats the reliability rail over the canvas instead of displacing it", () => {
    // 저장 실패·GPU 로스는 획을 긋는 도중에도 들어온다. 흐름 안의 띠였다면 그 순간
    // 스테이지 원점이 통째로 내려갔다.
    const { container } = render(<StudioCanvasStatusRail {...createProps()} />);

    const reliability = container.querySelector("[data-studio-reliability-status-rail]");
    expect(reliability).toBeTruthy();
    expect(reliability?.className).toContain("absolute");
    expect(container.querySelector("[data-studio-reliability-idle]")).toBeNull();

    const anchor = container.querySelector("[data-studio-reliability-overlay-anchor]");
    // 데스크톱은 왼쪽 아래 보기/줌 HUD 와 같은 줄, 모바일은 떠 있는 편집 독 위로 띄운다.
    expect((anchor as HTMLElement | null)?.style.getPropertyValue(
      "--studio-reliability-rail-bottom"
    )).toBe("");

    cleanup();
    viewportState.mobile = true;
    const mobile = render(
      <StudioCanvasStatusRail {...createProps({ mobileImmersive: true })} />
    );
    expect(
      (mobile.container.querySelector(
        "[data-studio-reliability-overlay-anchor]"
      ) as HTMLElement | null)?.style.getPropertyValue("--studio-reliability-rail-bottom")
    ).toBe("calc(5.5rem + env(safe-area-inset-bottom))");
  });
});


describe("shared selection command render paths", () => {
  it.each([
    ["선택 요소 맨 앞으로", "reorder", "front", null],
    ["선택 요소 맨 뒤로", "reorder", "back", null],
    ["선택 좌우 반전", "flip", "horizontal", "Shift+H"],
    ["선택 상하 반전", "flip", "vertical", "Shift+V"],
  ] as const)("dispatches %s once and retains the edit lock", (label, family, mode, shortcut) => {
    const reorder = vi.fn();
    const flip = vi.fn();
    const props = createProps({
      selectionCount: 2, onReorderSelection: reorder, onFlipSelection: flip,
    });
    const view = render(<StudioCanvasStatusRail {...props} />);
    const button = screen.getByRole("button", { name: label });
    if (shortcut) expect(button.getAttribute("aria-keyshortcuts")).toBe(shortcut);
    fireEvent.click(button);
    const selected = family === "reorder" ? reorder : flip;
    const other = family === "reorder" ? flip : reorder;
    expect(selected).toHaveBeenCalledExactlyOnceWith(mode);
    expect(other).not.toHaveBeenCalled();
    view.rerender(<StudioCanvasStatusRail {...props}
      layoutSelectionDisabledReason="편집 잠금"
      alignmentSelectionDisabledReason="편집 잠금"
    />);
    const locked = screen.getByRole("button", { name: label });
    expect(locked.hasAttribute("disabled")).toBe(true);
    fireEvent.click(locked);
    expect(selected).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });
});


describe("shared alignment group render path", () => {
  it.each([
    ["left", "선택 요소 왼쪽 정렬"],
    ["hcenter", "선택 요소 가로 가운데 정렬"],
    ["right", "선택 요소 오른쪽 정렬"],
    ["top", "선택 요소 위쪽 정렬"],
    ["vcenter", "선택 요소 세로 가운데 정렬"],
    ["bottom", "선택 요소 아래쪽 정렬"],
    ["distributeH", "선택 요소 가로 균등 분배"],
    ["distributeV", "선택 요소 세로 균등 분배"],
  ] as const)("preserves %s and its lock", (mode, label) => {
    const props = createProps({ selectionCount: 3 });
    const view = render(<StudioCanvasStatusRail {...props} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(props.onAlignSelection).toHaveBeenCalledExactlyOnceWith(mode);
    view.rerender(<StudioCanvasStatusRail {...props} alignmentSelectionDisabledReason="편집 잠금" />);
    const locked = screen.getByRole("button", { name: label });
    expect(locked.hasAttribute("disabled")).toBe(true);
    fireEvent.click(locked);
    expect(props.onAlignSelection).toHaveBeenCalledTimes(1);
  });

  it("keeps distribution unavailable below three independent elements", () => {
    const props = createProps({ selectionCount: 2 });
    const view = render(<StudioCanvasStatusRail {...props} />);
    expect(screen.queryByRole("group", { name: "균등 분배" })).toBeNull();
    view.rerender(<StudioCanvasStatusRail {...props} selectionCount={3} selectionGroupName="선택 그룹" />);
    expect(screen.queryByRole("group", { name: "균등 분배" })).toBeNull();
    expect(screen.getByRole("button", { name: "선택 그룹 왼쪽 정렬" })).toBeTruthy();
  });
});
