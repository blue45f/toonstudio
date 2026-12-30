// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultStudioAppSettings } from "../studio-app-settings";
import {
  createStudioWorkspaceDefaultState, resolveStudioWorkspaceControlSide, setStudioWorkspaceDeviceOverride,
  updateStudioWorkspaceLiveLayout, type StudioWorkspaceState,
} from "../studio-workspaces";
import { registerStudioCommandSearchHost, subscribeStudioCommandSearchRequests } from "../studio-help-center-channel";
import { subscribeStudioAllTools } from "../inspector/toolbar-channel";
import { getStudioCommandExecutionBindings } from "../hardware/command-execution-registry";
import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { MobileFullEditNotice } from "../studio-shell/MobileFullEditNotice";
import { resolveStudioMobileTouchPlan } from "../hardware/mobile-touch-flow";
import { useStudioMenubarStatusSlot } from "../studio-shell/studio-menubar-status-slot";
import { StudioSupergapRuntimeHubLazyHost } from "../runtime-leaves/studio-capability-runtime-hub-lazy";
import { closeStudioSupergapRuntimeHub } from "../runtime-leaves/studio-capability-runtime-hub-lazy-bridge";
import { StudioDrawingClarityProvider, type StudioDrawingClaritySession } from "./StudioDrawingClarity";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";
import { StudioDrawingClarityReceipt } from "./StudioDrawingClarityReceipt";
import { StudioDrawingClarityBar } from "./StudioDrawingClarityBar";
import { StudioMobileQuickModeSlot } from "./StudioMobileQuickModeSlot";
import type { StudioDrawingClarityMobileSession } from "./StudioDrawingClarityMobileBar";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

vi.mock("../team-collab/studio-scoped-draft-save", () => ({ useStudioScopedDraftSaveState: () => ({ available: false, pendingConfirmation: false }) }));
vi.mock("../workspace/tool-belt-lazy-ui", () => ({ preloadStudioAssetToolPopoverBody: vi.fn(), preloadStudioCutToolPopoverBody: vi.fn() }));
vi.mock("../runtime-loopback-extensions", () => new Promise(() => {}));
afterEach(() => { cleanup(); closeStudioSupergapRuntimeHub(); vi.unstubAllGlobals(); });

// 저장 권한 필드는 폰 상단이 더는 쓰지 않지만, 같은 값으로 데스크톱 막대로 다시 그리는 시험이 있어 함께 둔다.
type MobileFixture = StudioDrawingClaritySession & StudioDrawingClarityMobileSession
  & Pick<StudioCuttoonEditorViewSession, "studioAuthUserId" | "collaborationDocumentLocked" | "collaborationLockMessage" | "sharedDocument">;
function session(): MobileFixture {
  const state = createStudioWorkspaceDefaultState(null);
  return {
    currentWorkspaceOwnerScope: "guest", isMobile: true, mobileImmersive: true, canvasOnlyMode: false,
    workspaceState: state, workMode: "all", uiDensityMode: "simple", appSettings: defaultStudioAppSettings(),
    studioAuthUserId: null,
    location: { pathname: "/studio/canvas", search: "?uiMode=basic", hash: "", state: null, key: "mobile" },
    studioDrawingClarityBaseline: { ownerScope: "guest", source: "default", state },
    title: "나의 첫 웹툰", activePageIndex: 0, studioMenubarActivePageLabel: "1페이지", studioMainMenuGroups: [],
    saveSyncStore: createStudioSaveSyncSignalStore(),
    saving: false, collaborationDocumentLocked: false, sharedDocument: null, collaborationLockMessage: () => "편집 잠김",
    studioMenubarContentHandlers: { setStudioUiDensity: vi.fn(), changeMobileImmersiveMode: vi.fn(), persistStudioWorkspaceState: vi.fn(), handleSave: vi.fn<StudioDrawingClarityMobileSession["studioMenubarContentHandlers"]["handleSave"]>().mockResolvedValue(undefined) },
    currentStudioWorkspaceDeviceKind: () => "mobile",
    workspaceControlSide: "right", mobileQuickActionsButton: <button type="button" aria-haspopup="menu" aria-expanded={false}>엄지 메뉴 · 오른쪽</button>,
    studioMobileEditingDockHandlers: { openInspectorRoute: vi.fn() },
    studioInspectorAsideHandlers: { setTitle: vi.fn() },
    setMobileSheet: vi.fn(), setMenu: vi.fn(), setExportMenuOpen: vi.fn(), setTeamPanelOpen: vi.fn(), mobileSheet: null, setHistoryPanelOpen: vi.fn(), setTutorialHubOpen: vi.fn(),
  };
}
function Surface({ value }: { value: MobileFixture }) {
  const clarity = useStudioDrawingClarity();
  if (!clarity) throw new Error("표시 context 누락");
  return <div data-studio-editor="true" data-studio-drawing-clarity-mobile={clarity.active ? "true" : undefined}>
    {clarity.active && <StudioDrawingClarityBar session={value as unknown as StudioCuttoonEditorViewSession} />}
    <div id="studio-canvas-workspace" tabIndex={-1} />
    {clarity.panel === "commands" && <section id="studio-drawing-clarity-panel-commands" aria-label="프로젝트·창 도구">
      <h2 tabIndex={-1} data-clarity-pane-heading>프로젝트·창 도구</h2><button onClick={clarity.chooseSimple}>원고로 돌아가기</button>
    </section>}
  </div>;
}
function show(value = session()) { return render(<StudioDrawingClarityProvider session={value}><Surface value={value} /></StudioDrawingClarityProvider>); }
/** 하단 더보기 시트만 연다(분류는 고르지 않는다). */
function openMore() {
  const trigger = screen.getByLabelText("더보기 · 도구와 도움말"); fireEvent.click(trigger);
  return { trigger, row: screen.getByRole("group", { name: "자주 쓰는 작업" }) };
}
/** 제목 단추로 원고 정보 시트를 연다. */
function openDocument() {
  const trigger = screen.getByRole("button", { name: /^원고 정보 열기: / }); fireEvent.click(trigger);
  return { trigger, sheet: screen.getByRole("dialog", { name: "원고 정보" }) };
}
function more(task: "document" | "drawing" | "output" | "workspace" = "document") {
  const trigger = screen.getByLabelText("더보기 · 도구와 도움말"); fireEvent.click(trigger);
  const labels = { document: "원고 관리", drawing: "그리기 도구", output: "내보내기와 협업", workspace: "화면과 도움말" };
  fireEvent.click(screen.getByText("모든 원고 도구"));
  const purposes = screen.getByRole("navigation", { name: "원고 도구 목적 고르기" });
  fireEvent.click(within(purposes).getByRole("button", { name: new RegExp(labels[task]) }));
  return trigger;
}

/** 네이티브 모달이 열린 동안 외부 초점을 차단하는 브라우저 계약을 재현한다. */
function nativeModal() {
  const prototype = HTMLDialogElement.prototype;
  const previousShow = Object.getOwnPropertyDescriptor(prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(prototype, "close");
  const originalFocus = HTMLElement.prototype.focus;
  const close = vi.fn(function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); });
  Object.defineProperty(prototype, "showModal", { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value: close });
  const focus = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    const modal = document.querySelector("dialog[open]");
    if (!modal || modal.contains(this)) originalFocus.call(this, options);
  });
  return { close, focus, restore() {
    cleanup(); focus.mockRestore();
    if (previousShow) Object.defineProperty(prototype, "showModal", previousShow); else Reflect.deleteProperty(prototype, "showModal");
    if (previousClose) Object.defineProperty(prototype, "close", previousClose); else Reflect.deleteProperty(prototype, "close");
  } };
}

describe("웹 모바일 기본 상단", () => {
  it("더보기의 엔진 상태는 도구 모달을 닫아 열린 뒤 같은 더보기 버튼으로 복귀한다", () => {
    const modal = nativeModal();
    try {
      const value = session();
      render(<StudioSupergapRuntimeHubLazyHost />);
      show(value);
      expect(screen.queryByRole("group", { name: "편집기 엔진 상태" })).toBeNull();
      const launcher = more("workspace");
      fireEvent.click(screen.getByRole("button", { name: "엔진 상태" }));
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(value.setMobileSheet).toHaveBeenCalledWith(null);
      const panel = screen.getByRole("group", { name: "편집기 엔진 상태" });
      expect(document.activeElement).toBe(panel);
      expect(screen.getByText("엔진 상태를 불러오는 중…")).toBeTruthy();
      fireEvent.keyDown(panel, { key: "Escape" });
      expect(screen.queryByRole("group", { name: "편집기 엔진 상태" })).toBeNull();
      expect(document.activeElement).toBe(launcher);
    } finally {
      modal.restore();
    }
  });

  it("더보기의 그리기 도구에서 원고를 떠나지 않고 전문 도구 하나를 열고 호출 위치로 돌아온다", async () => {
    const value = session();
    const native = nativeModal();
    try {
      show(value);
      expect(screen.queryByTestId("studio-expanded-tools-drawer")).toBeNull();
      const trigger = more("drawing");
      fireEvent.click(screen.getByRole("button", { name: /^확장 전문 도구$/u }));
      const drawer = await screen.findByTestId("studio-expanded-tools-drawer", {}, { timeout: 5000 });
      const modal = screen.getByRole("dialog", { name: /^확장 전문 도구$/u });
      expect(modal.contains(drawer)).toBe(true);
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(value.studioMobileEditingDockHandlers.openInspectorRoute).not.toHaveBeenCalled();
      expect(document.querySelector("[data-studio-all-tools-direct]")).toBeNull();
      expect(screen.queryByRole("searchbox")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^확장 도구 검색$/u }));
      const search = screen.getByRole("searchbox");
      expect(document.activeElement).toBe(search);
      fireEvent.change(search, { target: { value: "Shaper" } });
      expect(search).toHaveProperty("value", "Shaper");
      fireEvent.keyDown(modal, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: /^확장 전문 도구$/u })).toBeNull();
        expect(document.activeElement).toBe(trigger);
      });
    } finally {
      native.restore();
    }
  });

  it("편집 막대 반응형 전환에도 같은 실행 화면을 유지하고 닫으면 현재 폭의 더보기에 초점을 돌린다", async () => {
    const native = nativeModal();
    try {
      const value = session();
      const small = (current: MobileFixture) => <StudioDrawingClarityProvider session={current}><Surface value={current} /></StudioDrawingClarityProvider>;
      const view = render(small(value));
      const mobileTrigger = more("drawing");
      fireEvent.click(screen.getByRole("button", { name: /^확장 전문 도구$/u }));
      const modal = await screen.findByRole("dialog", { name: /^확장 전문 도구$/u });
      const category = await within(modal).findByTestId("expanded-tools-tab-character-3d");
      fireEvent.click(category);
      const cardId = "expanded-tool-card-eco.3d.head-mixer";
      fireEvent.click(within(modal).getByTestId(cardId));
      const runner = await within(modal).findByTestId("studio-expanded-tool-runner", {}, { timeout: 10000 });
      const canvas = document.getElementById("studio-canvas-workspace");

      // 데스크톱 더보기는 '전체' 화면 구성에서 레일 아래에 있다(간단히는 메뉴·검색으로 닿는다).
      view.rerender(small({ ...value, isMobile: false, mobileImmersive: false, uiDensityMode: "full" }));
      const desktopTrigger = screen.getByLabelText("더보기 · 작업 설정과 도움말");
      expect(mobileTrigger.isConnected).toBe(false);
      expect(within(modal).getByTestId("studio-expanded-tool-runner")).toBe(runner);
      expect(screen.getByRole("dialog", { name: /^확장 전문 도구$/u })).toBe(modal);
      expect(document.getElementById("studio-canvas-workspace")).toBe(canvas);

      fireEvent.keyDown(runner, { key: "Escape" });
      expect(document.activeElement).toBe(within(modal).getByTestId(cardId));
      fireEvent.keyDown(document.activeElement ?? modal, { key: "Escape" });
      await waitFor(() => expect(document.activeElement).toBe(desktopTrigger));
      expect(screen.queryByRole("dialog", { name: /^확장 전문 도구$/u })).toBeNull();
    } finally {
      native.restore();
    }
  });

  it("다음 프레임 전에 동일 원고·룸의 로그인 소유자가 바뀌면 이전 전문 도구 요청을 열지 않는다", async () => {
    const value = session();
    const layout: StudioDocumentLayoutRuntime = {
      documentKey: "new-draft", projectId: null, documentId: null, draftId: null, documentWorkspace: null, draftSessionEpoch: 0,
      instantWorkId: "guest-room", liveRoomParam: "guest-room", liveInviteRoleParam: null, remixId: null, workId: null,
    };
    const renderOwner = (current: MobileFixture) =>
      <StudioDocumentLayoutContext.Provider value={layout}>
        <StudioDrawingClarityProvider session={current}><Surface value={current} /></StudioDrawingClarityProvider>
      </StudioDocumentLayoutContext.Provider>;
    const view = render(renderOwner(value));
    more("drawing");
    fireEvent.click(screen.getByRole("button", { name: /^확장 전문 도구$/u }));
    view.rerender(renderOwner({ ...value, studioAuthUserId: "other-owner" }));
    await act(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    expect(screen.queryByRole("dialog", { name: /^확장 전문 도구$/u })).toBeNull();
  });

  it("원고 정보의 페이지는 제목과 같은 이름을 반복하지 않고 다른 페이지 문맥은 유지한다", () => {
    const value = { ...session(), title: "EP01 원고", studioMenubarActivePageLabel: " EP01 원고 " };
    const view = show(value);
    // 보이는 제목은 제목 단추 하나(나머지는 낭독용 제목).
    expect(screen.getAllByText("EP01 원고").filter((node) => !node.closest(".sr-only"))).toHaveLength(1);
    // 되돌리기·다시는 하단 독에 늘 보이므로 상단에 기록 자리를 두지 않는다.
    expect(screen.queryByRole("toolbar", { name: "편집 기록" })).toBeNull();
    let { sheet } = openDocument();
    const pages = within(sheet).getByRole("group", { name: "페이지" });
    expect(within(pages).getByRole("button").textContent).toBe("페이지 1");
    fireEvent.click(within(pages).getByRole("button"));
    expect(value.setMobileSheet).toHaveBeenLastCalledWith("pages");
    view.unmount(); show({ ...value, studioMenubarActivePageLabel: "2페이지 · 첫 만남" });
    ({ sheet } = openDocument());
    expect(within(sheet).getByRole("button", { name: "2페이지 · 첫 만남" })).toBeTruthy();
    expect(document.getElementById("studio-drawing-clarity-history-slot")).toBeNull();
  });
  it("원고 정보 시트는 다른 폰 시트와 같은 44px 끌기 손잡이를 맨 위에 두고, 누르면 닫혀 제목 단추로 돌아간다", async () => {
    show();
    const { trigger, sheet } = openDocument();
    const handle = sheet.querySelector<HTMLButtonElement>("[data-studio-sheet-drag-handle]");
    expect(handle).not.toBeNull();
    expect(handle?.className).toContain("min-h-11");
    expect(handle?.getAttribute("aria-label")).toBe("원고 정보 닫기 — 아래로 밀거나 눌러 닫기");
    expect(sheet.querySelector("[data-studio-document-sheet]")?.firstElementChild).toBe(handle);
    fireEvent.click(handle as HTMLButtonElement);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "원고 정보" })).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
  it("상단 제목 안에 실제 저장 요약 자리를 하나 두고 이전 save host를 중복 등록하지 않는다", () => {
    function SlotProbe() { const host = useStudioMenubarStatusSlot("save"); return <output data-testid="저장 상세 자리">{host ? "중복" : "없음"}</output>; }
    const probe = render(<SlotProbe />), view = show();
    expect(screen.getByTestId("저장 상세 자리").textContent).toBe("없음");
    expect(view.container.querySelector('.studio-drawing-clarity-title #studio-document-chrome-slot')).toBeTruthy();
    expect(view.container.querySelector('[data-studio-clarity-mobile-save-slot]')).toBeNull();
    view.unmount(); expect(screen.getByTestId("저장 상세 자리").textContent).toBe("없음"); probe.unmount();
  });
  it.each(["Escape", "닫기", "접기"])("더보기의 기기 작업 안내는 같은 표면의 원래 내용을 열고 %s 뒤 같은 트리거로 돌아간다", (method) => {
    vi.stubGlobal("matchMedia", vi.fn((media: string) => ({ matches: true, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const plan = resolveStudioMobileTouchPlan("canvas");
    render(<MobileFullEditNotice startCollapsed surfaceId="studio-editor-canvas" surfaceLabel={plan.label} mobileCapabilities={plan.canDo} mobileLimitations={plan.cannotDo} touchTier={plan.tier} />);
    show(); const trigger = more("workspace"); fireEvent.click(screen.getByRole("button", { name: "이 기기에서 할 수 있는 작업" }));
    expect(screen.queryByRole("button", { name: "페이지 보기" })).toBeNull();
    const guide = screen.getByRole("complementary", { name: "모바일 편집 안내" });
    for (const item of [...plan.canDo, ...plan.cannotDo]) expect(screen.getByText(item.ko).closest("[hidden]")).toBeNull();
    const toggle = screen.getByRole("button", { name: "기기 안내 접기" }); expect(document.activeElement).toBe(toggle);
    if (method === "Escape") fireEvent.keyDown(toggle, { key: "Escape" });
    else if (method === "접기") fireEvent.click(toggle);
    else fireEvent.click(screen.getByRole("button", { name: "안내 접고 계속하기" }));
    expect(guide.getAttribute("data-studio-mobile-notice-expanded")).toBe("false"); expect(document.activeElement).toBe(trigger);
  });
  it.each([
    { pathname: "/studio/comic", search: "?uiMode=basic" },
    { pathname: "/studio/p/p1/d/d1", search: "?workspace=storyboard&uiMode=basic" },
    { pathname: "/studio/p/p1/d/d1", search: "?workspace=localization&uiMode=basic" },
  ])("comic으로 해석되는 $pathname$search도 실제 표면의 안내를 열고 더보기로 복귀한다", (location) => {
    vi.stubGlobal("matchMedia", vi.fn((media: string) => ({ matches: true, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const plan = resolveStudioMobileTouchPlan("comic");
    render(<MobileFullEditNotice startCollapsed surfaceId="studio-editor-comic" surfaceLabel={plan.label} mobileCapabilities={plan.canDo} mobileLimitations={plan.cannotDo} touchTier={plan.tier} />);
    const value = session(); show({ ...value, location: { ...value.location, ...location } });
    const simple = screen.queryByRole("button", { name: "간단한 그리기" }); if (simple) fireEvent.click(simple);
    expect(document.querySelector('[data-studio-device-guide-entry="comic"]')).toBeTruthy();
    const trigger = more("workspace"); fireEvent.click(screen.getByRole("button", { name: "이 기기에서 할 수 있는 작업" }));
    for (const item of [...plan.canDo, ...plan.cannotDo]) expect(screen.getByText(item.ko).closest("[hidden]")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "기기 안내 접기" }), { key: "Escape" });
    expect(document.activeElement).toBe(trigger);
  });
  it("상단은 뒤로·제목·내보내기 세 단추와 실제 상태 슬롯 하나만 두고 하단 도구를 중복 생성하지 않는다", () => {
    const { container } = show();
    expect(screen.getByRole("heading", { name: "나의 첫 웹툰" })).toBeTruthy();
    const header = screen.getByRole("region", { name: "원고와 저장" });
    // 더보기(summary)는 실제 화면에서 하단 독 슬롯으로 옮겨 가므로 상단 단추에서 뺀다.
    expect(within(header).getAllByRole("button").filter((node) => node.tagName === "BUTTON"))
      .toEqual(["이전 화면으로 돌아가기", "원고 정보 열기: 나의 첫 웹툰 아직 저장 전", "내보내기"]
        .map((name) => within(header).getByRole("button", { name })));
    expect(screen.queryByRole("button", { name: /^(초안 )?저장$/u })).toBeNull();
    expect(screen.queryByRole("button", { name: /^편집/u })).toBeNull();
    expect(document.getElementById("studio-mobile-edit-options")).toBeNull();
    // 선택 작업 포털 자리는 하단 독의 선택 작업 줄로 옮겼다.
    expect(document.getElementById("studio-document-quick-mode-slot")).toBeNull();
    expect(container.querySelectorAll("#studio-document-chrome-slot")).toHaveLength(1);
    expect(screen.queryByRole("toolbar", { name: "그리기 도구" })).toBeNull();
    expect(screen.queryByRole("button", { name: "원고 내보내기" })).toBeNull();
    expect(screen.queryByText("이 기기에 저장됨")).toBeNull();
  });
  it("제목을 누르면 원고 정보 시트에서 저장 상태를 읽고 지금 저장·저장 기록·파일로 저장을 기존 명령으로 실행한다", () => {
    const backup = vi.fn();
    const value = { ...session(), studioMainMenuGroups: [{ id: "file", label: "파일", items: [
      { id: "export-json", commandId: "file.export-backup", label: "백업 (.json)", onSelect: backup },
    ] }] };
    show(value);
    const opened = openDocument(), trigger = opened.trigger;
    let sheet = opened.sheet;
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.getAttribute("data-studio-save-dot-state")).toBe("pending");
    expect(within(sheet).getByText("아직 저장 전")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /^지금 저장/u }));
    expect(value.studioMenubarContentHandlers.handleSave).toHaveBeenCalledExactlyOnceWith("draft");
    expect(screen.queryByRole("dialog", { name: "원고 정보" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    ({ sheet } = openDocument());
    fireEvent.click(within(sheet).getByRole("button", { name: "저장 기록" }));
    expect(value.setHistoryPanelOpen).toHaveBeenCalledWith(true);
    ({ sheet } = openDocument());
    fireEvent.click(within(sheet).getByRole("button", { name: "파일로 저장 (.json)" }));
    expect(backup).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "출고" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    expect(value.setExportMenuOpen).toHaveBeenCalledWith(true);
  });
  it("원고 정보에서 이름을 바꾸고 빈 이름은 막으며 Escape로 닫으면 제목 단추로 돌아간다", () => {
    const value = session(); show(value);
    let sheet = openDocument().sheet;
    const name = within(sheet).getByRole("textbox", { name: "작품 이름" });
    expect(name).toHaveProperty("value", "나의 첫 웹툰");
    fireEvent.change(name, { target: { value: "  " } });
    fireEvent.click(within(sheet).getByRole("button", { name: "이름 바꾸기" }));
    expect(within(sheet).getByRole("alert").textContent).toBe("이름을 입력하세요");
    expect(value.studioInspectorAsideHandlers.setTitle).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "두 번째 이야기" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "이름 바꾸기" }));
    expect(value.studioInspectorAsideHandlers.setTitle).toHaveBeenCalledExactlyOnceWith("두 번째 이야기");
    expect(screen.queryByRole("dialog", { name: "원고 정보" })).toBeNull();
    const reopened = openDocument(); sheet = reopened.sheet;
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "원고 정보" })).toBeNull();
    expect(document.activeElement).toBe(reopened.trigger);
  });
  it("원고 정보 시트는 바깥(위쪽 캔버스) 누름으로 닫혀 제목 단추로 돌아가고, 시트 안에서 시작한 누름은 닫지 않는다", async () => {
    show();
    const { trigger, sheet } = openDocument();
    // ::backdrop 누름은 dialog 자신이 받는다. 시트 상자 안에서 시작해 바깥에서 끝난 누름(끌기)은 닫지 않는다.
    fireEvent.pointerDown(sheet, { clientX: 0, clientY: 0 });
    fireEvent.click(sheet, { clientX: 10, clientY: 120 });
    expect(screen.getByRole("dialog", { name: "원고 정보" })).toBeTruthy();
    // 시트 안 항목 누름도 닫지 않는다.
    fireEvent.pointerDown(within(sheet).getByRole("textbox", { name: "작품 이름" }), { clientX: 10, clientY: 120 });
    fireEvent.click(within(sheet).getByRole("textbox", { name: "작품 이름" }), { clientX: 10, clientY: 120 });
    expect(screen.getByRole("dialog", { name: "원고 정보" })).toBeTruthy();
    fireEvent.pointerDown(sheet, { clientX: 10, clientY: 120 });
    fireEvent.click(sheet, { clientX: 10, clientY: 120 });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "원고 정보" })).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
  it("더보기의 보조 작업은 검색 중에도 퀵모드 자리를 맡고, 선택 작업 줄과 같은 id를 동시에 만들지 않으며, 누르면 시트를 닫는다", async () => {
    const slotCount = () => document.querySelectorAll("#studio-document-quick-mode-slot").length;
    render(<div data-testid="selection-row"><StudioMobileQuickModeSlot /></div>);
    show();
    const selectionRow = screen.getByTestId("selection-row");
    expect(slotCount()).toBe(1);
    expect(selectionRow.querySelector("#studio-document-quick-mode-slot")).not.toBeNull();
    const { row } = openMore();
    // 더보기가 열리면 그쪽이 자리를 맡는다(선택 작업 줄은 모달 뒤라 누를 수 없다).
    const moreSlot = row.querySelector("#studio-document-quick-mode-slot");
    expect(moreSlot).not.toBeNull();
    expect(slotCount()).toBe(1);
    expect(selectionRow.querySelector("#studio-document-quick-mode-slot")).toBeNull();
    // Hub가 포털로 넣는 퀵모드 단추를 흉내 낸다. 자기 동작 뒤 시트를 닫는다.
    const toggled = vi.fn();
    const quickMode = document.createElement("button");
    quickMode.type = "button"; quickMode.setAttribute("aria-label", "퀵모드"); quickMode.addEventListener("click", toggled);
    moreSlot?.append(quickMode);
    const search = screen.getByRole("searchbox", { name: "원고 명령 검색" });
    search.focus();
    fireEvent.change(search, { target: { value: "전체 화면" } });
    expect(screen.queryByRole("group", { name: "자주 쓰는 작업" })).toBeNull();
    expect(screen.queryByRole("button", { name: "퀵모드" })).toBeNull();
    expect(slotCount()).toBe(1);
    expect(document.getElementById("studio-document-quick-mode-slot")).toBe(moreSlot);
    const result = within(screen.getByRole("dialog", { name: "원고 도구" })).getByRole("button", { name: "전체 화면 끄기" });
    expect(result.getAttribute("aria-pressed")).toBe("true");
    expect(result.hasAttribute("data-studio-mobile-app-mode")).toBe(true);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).toBe(search);
    expect(within(row).getByRole("button", { name: "퀵모드" })).toBe(quickMode);
    expect(toggled).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole("button", { name: "퀵모드" }));
    expect(toggled).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "원고 도구" })).toBeNull());
    // 닫히면 선택 작업 줄이 다시 자리를 맡는다.
    expect(slotCount()).toBe(1);
    expect(selectionRow.querySelector("#studio-document-quick-mode-slot")).not.toBeNull();
  });
  it("더보기 보조 작업에서 기존 전체 화면 모드를 양방향 전환하고 현재 상태를 알린다", () => {
    const value = session(), changed = vi.fn();
    function StatefulMode() {
      const [mobileImmersive, setMobileImmersive] = useState(true);
      const live = { ...value, mobileImmersive, studioMenubarContentHandlers: {
        ...value.studioMenubarContentHandlers,
        changeMobileImmersiveMode: (enabled: boolean) => { changed(enabled); setMobileImmersive(enabled); },
      } };
      return <StudioDrawingClarityProvider session={live}><Surface value={live} /></StudioDrawingClarityProvider>;
    }
    render(<StatefulMode />);
    const exit = within(openMore().row).getByRole("button", { name: "전체 화면 끄기" });
    expect(exit.hasAttribute("data-studio-mobile-app-mode")).toBe(true);
    expect(exit.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(exit);
    expect(changed).toHaveBeenNthCalledWith(1, false);
    expect(screen.queryByRole("group", { name: "자주 쓰는 작업" })).toBeNull();
    const enter = within(openMore().row).getByRole("button", { name: "전체 화면" });
    expect(enter.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(enter);
    expect(changed).toHaveBeenNthCalledWith(2, true);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(within(openMore().row).getByRole("button", { name: "전체 화면 끄기" }).getAttribute("aria-pressed")).toBe("true");
  });
  it("왼손 배치는 앱의 예전 값 대신 도크와 엄지 메뉴가 읽는 작업공간 설정을 한 번씩 바꾼다", () => {
    const value = session();
    const saved = vi.fn<(state: StudioWorkspaceState) => void>();
    function Workspace() {
      const [state, setState] = useState(value.workspaceState);
      const side = resolveStudioWorkspaceControlSide(state, state.liveLayout, "mobile");
      const live: MobileFixture = {
        ...value, workspaceState: state, workspaceControlSide: side,
        appSettings: { ...value.appSettings, general: { ...value.appSettings.general, workspaceControlSide: "left" } },
        mobileQuickActionsButton: <button type="button">{side === "left" ? "엄지 메뉴 · 왼쪽" : "엄지 메뉴 · 오른쪽"}</button>,
        studioMenubarContentHandlers: {
          ...value.studioMenubarContentHandlers,
          persistStudioWorkspaceState(next) {
            saved(next);
            setState(next);
            return { state: next, ownerScope: "guest", status: "session-only", failure: null };
          },
        },
      };
      return <StudioDrawingClarityProvider session={live}><Surface value={live} /></StudioDrawingClarityProvider>;
    }
    render(<Workspace />);
    for (const [before, pressed, after] of [["오른쪽", "false", "left"], ["왼쪽", "true", "right"]] as const) {
      const row = within(openMore().row);
      const toggle = row.getByRole("button", { name: "왼손 배치" });
      expect(toggle.getAttribute("aria-pressed")).toBe(pressed);
      expect(row.getByRole("button", { name: "엄지 메뉴 · " + before })).toBeTruthy();
      fireEvent.click(toggle);
      expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({
        mobileControlSide: after, liveLayout: value.workspaceState.liveLayout,
      }));
    }
    expect(saved).toHaveBeenCalledTimes(2);
  });
  it("이 기기의 손 위치가 따로 정해져 있으면 한 번에 바꾸되 다른 기기와 패널 배치는 보존한다", () => {
    const value = session();
    const penLayout = setStudioWorkspaceDeviceOverride(value.workspaceState.liveLayout, "pen-display", { controlSide: "left" });
    const layout = setStudioWorkspaceDeviceOverride(penLayout, "mobile", {
      controlSide: "left", desktop: { ...penLayout.desktop, leftPanelOpen: !penLayout.desktop.leftPanelOpen },
    });
    const state = updateStudioWorkspaceLiveLayout(value.workspaceState, layout);
    const save = vi.fn<MobileFixture["studioMenubarContentHandlers"]["persistStudioWorkspaceState"]>();
    show({ ...value, workspaceState: state, workspaceControlSide: resolveStudioWorkspaceControlSide(state, layout, "mobile"),
      studioMenubarContentHandlers: { ...value.studioMenubarContentHandlers, persistStudioWorkspaceState: save } });
    const toggle = within(openMore().row).getByRole("button", { name: "왼손 배치" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      mobileControlSide: "right", liveLayout: setStudioWorkspaceDeviceOverride(layout, "mobile", { controlSide: "right" }),
    }));
  });
  it("기기별 패널만 따로 지정한 경우 손 위치는 계속 기본 설정을 따른다", () => {
    const value = session();
    const layout = setStudioWorkspaceDeviceOverride(value.workspaceState.liveLayout, "mobile", { controlSide: null });
    show({ ...value, workspaceState: updateStudioWorkspaceLiveLayout(value.workspaceState, layout) });
    fireEvent.click(within(openMore().row).getByRole("button", { name: "왼손 배치" }));
    expect(value.studioMenubarContentHandlers.persistStudioWorkspaceState).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mobileControlSide: "left", liveLayout: layout }),
    );
  });
  it("그리기 도구 다음에 미리보기·공유·전체 화면·올가미·왼손 배치와 기존 엄지 메뉴를 두고, 엄지 메뉴는 자기 동작을 실행한 뒤 시트를 닫는다", async () => {
    const open = vi.fn();
    const label = "엄지 메뉴 · 오른쪽";
    show({ ...session(), mobileQuickActionsButton: <button type="button" aria-haspopup="menu" aria-expanded={false} onClick={open}>{label}</button> });
    const { row } = openMore();
    // 왼손 배치는 떠 있던 엄지 도크의 손잡이 바꾸기를 옮긴 것이다(더보기 → 왼손 배치, 두 번).
    expect(within(row).getAllByRole("button").map((node) => node.textContent))
      .toEqual(["미리보기", "공유", "전체 화면 끄기", "올가미로 고르기", "왼손 배치", label]);
    expect(within(row).getByRole("button", { name: "왼손 배치" }).getAttribute("aria-pressed")).toBe("false");
    const tools = screen.getByRole("group", { name: "바로 여는 그리기 도구" });
    const search = screen.getByRole("searchbox", { name: "원고 명령 검색" });
    expect(search.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tools.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 모든 명령 검색은 시트 맨 끝 한 줄로, 검색어 없이도 보인다.
    const searchAll = screen.getByRole("button", { name: "모든 명령에서 찾기" });
    expect(within(row).queryByRole("button", { name: "모든 명령에서 찾기" })).toBeNull();
    expect(searchAll.closest("dialog")?.querySelector(".studio-drawing-dialog-content")?.lastElementChild).toBe(searchAll);
    const quick = within(row).getByRole("button", { name: label });
    expect(quick.closest('[data-studio-clarity-mobile-quick-actions="true"]')).toBeTruthy();
    expect(screen.getAllByRole("button", { name: label })).toHaveLength(1);
    expect(quick.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.click(quick);
    expect(open).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "원고 도구" })).toBeNull());
  });
  it("화면과 도움말의 세션 자가 진단은 폰에서 숨은 진단 칩의 창을 여는 요청을 보낸다", async () => {
    const requested = vi.fn();
    window.addEventListener("toonstudio:session-self-check", requested);
    try {
      show();
      more("workspace");
      fireEvent.click(screen.getByRole("button", { name: "세션 자가 진단" }));
      // 진단 칩 모듈은 지연 import라 첫 로드가 느릴 수 있다.
      await waitFor(() => expect(requested).toHaveBeenCalledOnce(), { timeout: 10_000 });
    } finally {
      window.removeEventListener("toonstudio:session-self-check", requested);
    }
  });
  it("더보기에서 도형을 누르면 모양을 고르는 창을 한 번에 열고 레이어는 검색으로도 연다", () => {
    const activate = vi.fn();
    const value = { ...session(), activatePrimaryCanvasTool: activate };
    show(value);
    openMore();
    fireEvent.click(screen.getByRole("button", { name: "도형 그리기" }));
    expect(activate).toHaveBeenCalledWith("draw", "shape");
    expect(value.setMobileSheet).toHaveBeenLastCalledWith("draw");
    openMore();
    fireEvent.change(screen.getByRole("searchbox", { name: "원고 명령 검색" }), { target: { value: "레이어" } });
    fireEvent.click(screen.getByRole("button", { name: "레이어·속성 보기" }));
    expect(value.studioMobileEditingDockHandlers.openInspectorRoute).toHaveBeenCalledOnce();
  });

  it("검수 잠금에서는 도형으로 전환하지 않는다", () => {
    show({ ...session(), activatePrimaryCanvasTool: vi.fn(), activeSurfaceReviewLocked: true });
    openMore();
    expect(screen.queryByRole("button", { name: "도형 그리기" })).toBeNull();
    expect(screen.getByRole("button", { name: "레이어·속성 보기" })).toBeTruthy();
  });

  it("메뉴의 페이지·레이어·소재·출력은 기존 모바일 명령을 사용한다", () => {
    const value = session(); show(value);
    more();
    expect(screen.queryByRole("button", { name: "레이어·속성 보기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "소재 찾기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "페이지 보기" })); expect(value.setMobileSheet).toHaveBeenLastCalledWith("pages");
    openMore(); fireEvent.click(screen.getByRole("button", { name: "레이어·속성 보기" })); expect(value.studioMobileEditingDockHandlers.openInspectorRoute).toHaveBeenCalledWith({ primary: "layers" }, "props");
    openMore(); fireEvent.click(screen.getByRole("button", { name: "소재 찾기" })); expect(value.setMenu).toHaveBeenLastCalledWith("asset");
    more(); fireEvent.click(screen.getByRole("button", { name: "저장 기록" })); expect(value.setHistoryPanelOpen).toHaveBeenCalledWith(true);
    openMore(); fireEvent.click(screen.getByRole("button", { name: "말풍선·대사" })); expect(value.setMenu).toHaveBeenCalledWith("bubble");
    openMore(); fireEvent.click(screen.getByRole("button", { name: "컷 넣기·나누기" })); expect(value.setMenu).toHaveBeenLastCalledWith("cut");
    more("output"); fireEvent.click(screen.getByRole("button", { name: "원고 내보내기" })); expect(value.setExportMenuOpen).toHaveBeenCalledWith(true);
  });
  it("채우기는 그림 단추로 바로 켜고, 켜진 동안에는 같은 자리에서 끈다", () => {
    const toggleAdvancedFill = vi.fn();
    const value = { ...session(), studioLeftToolRailHandlers: { toggleAdvancedFill } } as unknown as MobileFixture;
    const view = show(value);
    openMore();
    const fill = screen.getByRole("button", { name: "채우기" });
    expect(fill.dataset.studioDrawingShortcut).toBe("fill");
    fireEvent.click(fill);
    expect(toggleAdvancedFill).toHaveBeenCalledOnce();
    expect(value.setMobileSheet).toHaveBeenLastCalledWith(null);
    const active = { ...value, advancedFillActive: true } as unknown as MobileFixture;
    view.rerender(<StudioDrawingClarityProvider session={active}><Surface value={active} /></StudioDrawingClarityProvider>);
    openMore(); fireEvent.click(screen.getByRole("button", { name: "채우기 끄기" }));
    expect(toggleAdvancedFill).toHaveBeenCalledTimes(2);
  });
  it("첫 검색 탭을 실제 검색창이 준비될 때 한 번 전달하고 열린 인스펙터를 닫지 않는다", () => {
    const value = session(), received = vi.fn();
    const unsubscribe = subscribeStudioCommandSearchRequests(received);
    function StatefulSheet() {
      const [mobileSheet, setMobileSheet] = useState<MobileFixture["mobileSheet"]>(null);
      const live = { ...value, mobileSheet, setMobileSheet };
      return <StudioDrawingClarityProvider session={live}><Surface value={live} /></StudioDrawingClarityProvider>;
    }
    render(<StatefulSheet />);
    const search = () => { openMore(); fireEvent.click(screen.getByRole("button", { name: "모든 명령에서 찾기" })); };
    let unregister = () => {};
    try {
      search();
      expect(received).not.toHaveBeenCalled();
      act(() => { unregister = registerStudioCommandSearchHost(); });
      expect(received).toHaveBeenCalledExactlyOnceWith({ scope: "all" });
      search();
      expect(received).toHaveBeenCalledTimes(2);
    } finally { act(unregister); unsubscribe(); }
  });

  it("인물·포즈의 정본 명령이 있을 때에만 그리기 도구에서 3D 캐릭터를 연다", () => {
    const value = session(), onSelect = vi.fn();
    show({ ...value, studioMainMenuGroups: [{ id: "3d", label: "3D", items: [
      { id: "character", commandId: "insert.character-3d", label: "3D 캐릭터 작업실", onSelect },
    ] }] });
    more("drawing");
    fireEvent.click(screen.getByRole("button", { name: "3D 캐릭터 작업실" }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(value.setMobileSheet).toHaveBeenCalledWith(null);
  });
  it("전체 도구는 기존 채널에 보이는 메뉴 트리거를 전달한다", () => {
    const { container } = show(), root = container.querySelector<HTMLElement>("[data-studio-editor]");
    if (!root) throw new Error("편집 영역 누락");
    const opened = vi.fn(), stop = subscribeStudioAllTools(root, opened);
    try { const trigger = more("drawing"); fireEvent.click(screen.getByRole("button", { name: "전체 도구" })); expect(opened).toHaveBeenCalledExactlyOnceWith(trigger); }
    finally { stop(); }
  });
  it("손가락 안내가 실제로 열리고 설정에 맞는 조작을 보여 준 뒤 초점을 복구한다", () => {
    show(); const trigger = more("workspace"); fireEvent.click(screen.getByRole("button", { name: "그리기·손가락 안내" }));
    const dialog = screen.getByRole("dialog", { name: "그리기·손가락 안내" });
    expect(dialog.textContent).toContain("두 손가락으로 캔버스를 이동·확대해요.");
    expect(dialog.textContent).not.toContain("두 손가락을 짧게 탭하면 실행 취소해요.");
    fireEvent.keyDown(dialog, { key: "Escape" }); expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(trigger);
  });
  it("모바일 원고를 유지한 채 프로젝트·창 도구를 열고 원고에 초점을 돌린다", () => {
    show(); more("workspace"); fireEvent.click(screen.getByRole("button", { name: "프로젝트·창 도구" }));
    const panel = screen.getByRole("region", { name: "프로젝트·창 도구" });
    expect(screen.getByRole("region", { name: "원고와 저장" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "원고로 돌아가기" }));
    expect(screen.queryByRole("region", { name: "프로젝트·창 도구" })).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("studio-canvas-workspace"));
  });
  it("함께 작업을 열어도 사용자가 고른 드로잉 배치를 유지한다", () => {
    const value = session(); show(value); more("output"); fireEvent.click(screen.getByRole("button", { name: "함께 작업" }));
    expect(screen.getByRole("region", { name: "원고와 저장" })).toBeTruthy();
    expect(document.querySelector('[data-studio-drawing-clarity-mobile="true"]')).toBeTruthy();
    expect(value.setTeamPanelOpen).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("열린 도구 메뉴의 Escape는 메뉴만 닫고 트리거로 돌아간다", () => {
    show(); const trigger = more(); fireEvent.keyDown(screen.getByRole("button", { name: "페이지 보기" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "페이지 보기" })).toBeNull(); expect(document.activeElement).toBe(trigger);
  });

  it.each(["Escape", "네이티브 취소", "닫기 버튼"])("안내 닫기(%s)는 네이티브 모달을 먼저 닫아 외부 초점을 한 번 복구한다", (method) => {
    const native = nativeModal();
    try {
      show(); const trigger = more("workspace"); fireEvent.click(screen.getByRole("button", { name: "그리기·손가락 안내" }));
      const dialog = screen.getByRole("dialog", { name: "그리기·손가락 안내" }), closed = vi.fn();
      dialog.addEventListener("close", closed); native.focus.mockClear();
      if (method === "Escape") fireEvent.keyDown(dialog, { key: "Escape" });
      else if (method === "네이티브 취소") fireEvent(dialog, new Event("cancel", { cancelable: true }));
      else fireEvent.click(screen.getByRole("button", { name: "그리기 안내 닫기" }));
      expect(native.close.mock.contexts.filter(node => node === dialog)).toHaveLength(1); expect(closed).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(trigger);
      expect(native.focus.mock.contexts.filter((node) => node === trigger)).toHaveLength(1);
    } finally { native.restore(); }
  });

  it("사용법 전환은 모달을 먼저 닫고 다음 안내로 초점을 넘기며 중복 호출하지 않는다", () => {
    const native = nativeModal(), destination = document.createElement("button");
    destination.textContent = "다음 사용법 안내"; document.body.append(destination);
    try {
      const value = session(); vi.mocked(value.setTutorialHubOpen).mockImplementation((open) => { if (open === true) destination.focus(); });
      show(value); const trigger = more("workspace"); fireEvent.click(screen.getByRole("button", { name: "그리기·손가락 안내" }));
      const dialog = screen.getByRole("dialog", { name: "그리기·손가락 안내" }); native.focus.mockClear(); fireEvent.click(screen.getByRole("button", { name: "사용법 따라 하기" }));
      expect(native.close.mock.contexts.filter(node => node === dialog)).toHaveLength(1); expect(value.setTutorialHubOpen).toHaveBeenCalledExactlyOnceWith(true);
      expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(destination);
      expect(native.focus.mock.contexts.filter((node) => node === trigger)).toHaveLength(0);
    } finally { native.restore(); destination.remove(); }
  });

  it("안내가 열린 채 상위 화면을 떠나면 네이티브 모달을 한 번 정리한다", () => {
    const native = nativeModal();
    try {
      const value = session(), view = show(value); more("workspace"); fireEvent.click(screen.getByRole("button", { name: "그리기·손가락 안내" }));
      const dialog = screen.getByRole("dialog", { name: "그리기·손가락 안내" }), closed = vi.fn(); dialog.addEventListener("close", closed);
      view.unmount(); expect(native.close.mock.contexts.filter(node => node === dialog)).toHaveLength(1); expect(closed).toHaveBeenCalledTimes(1);
      expect(value.setTutorialHubOpen).not.toHaveBeenCalled();
    } finally { native.restore(); }
  });

  it("더보기 하나를 하단 도구 슬롯에 두고 상단에 중복 생성하지 않는다", async () => {
    const host = document.createElement("span"); host.id = "studio-drawing-clarity-mobile-more-slot"; document.body.append(host);
    try {
      const view = show(); await waitFor(() => expect(host.querySelector("summary")).not.toBeNull());
      expect(document.querySelectorAll('[data-studio-clarity-more-trigger="true"]')).toHaveLength(1);
      expect(view.container.querySelector('[data-studio-drawing-clarity-mobile-header] summary')).toBeNull();
    } finally { cleanup(); host.remove(); }
  });

  it("원고의 실제 receipt만 마지막 기기 저장 시각으로 표시하고 baseline을 완료로 꾸미지 않는다", () => {
    const store = createStudioSaveSyncSignalStore(), value = { ...session(), saveSyncStore: store }; store.reset("actual-draft");
    store.noteBaseline(3); render(<StudioDrawingClarityReceipt store={value.saveSyncStore} />); expect(screen.getByText("아직 기기 저장 전")).toBeTruthy();
    expect(document.querySelector("time")).toBeNull();
    const savedAtMs = Date.parse("2026-11-12T04:32:00.000Z");
    act(() => store.noteDurableReceipt({ savedAtMs, authority: "sqlite-fallback", sequence: null, revision: 1, generation: 3 }));
    expect(screen.getByText("마지막 기기 저장")).toBeTruthy(); expect(document.querySelector("time")?.dateTime).toBe("2026-11-12T04:32:00.000Z");
    act(() => { store.noteEditGeneration(4); store.noteFailure(savedAtMs + 1000); });
    expect(document.querySelector("time")?.dateTime).toBe("2026-11-12T04:32:00.000Z"); expect(screen.queryByText("이 기기에 저장됨")).toBeNull();
    act(() => store.reset("different-draft")); expect(document.querySelector("time")).toBeNull(); expect(screen.getByText("아직 기기 저장 전")).toBeTruthy();
  });

  it("태블릿(>=560px) 상단바는 제목·저장 상태를 한 줄로 정렬하고 빈 알림으로 인한 조기 말줄임과 세로 클리핑을 막는다", () => {
    const { container } = show();
    const titleBox = container.querySelector(".studio-drawing-clarity-title");
    expect(titleBox?.className).toContain("flex-1");
    expect(titleBox?.className).toContain("min-w-0");
    expect(titleBox?.className).toContain("leading-tight");

    const baseDir = path.resolve(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor");
    const mobileCss = readFileSync(path.join(baseDir, "StudioDrawingMobileWorkspace.css"), "utf8");
    const clarityCss = readFileSync(path.join(baseDir, "StudioDrawingClarity.css"), "utf8");

    expect(mobileCss).toContain("@media (min-width: 560px)");
    expect(mobileCss).toContain("flex-direction: row;");
    expect(mobileCss).toContain("align-items: center;");
    expect(mobileCss).toContain("gap: 0.5rem;");
    expect(mobileCss).toMatch(/\.studio-drawing-clarity-mobile-header\s*\{\s*height: var\(--studio-mobile-header-height, 44px\);\s*min-height: var\(--studio-mobile-header-height, 44px\);\s*max-height: var\(--studio-mobile-header-height, 44px\);/u);
    expect(mobileCss).toContain(":not(:lang(ko)) { --studio-mobile-header-height: 64px; --studio-mobile-notice-height: 60px; }");
    expect(mobileCss).toContain(".studio-drawing-clarity-title h1:not(.sr-only)");
    expect(mobileCss).toContain("grid-template-columns: minmax(44px, 1fr) 156px;");
    expect(mobileCss).toContain("[data-studio-connection-notice-summary]:empty");
    expect(mobileCss).not.toContain("-webkit-line-clamp: 1");

    expect(clarityCss).toContain("[data-studio-connection-notice-summary]:empty{display:none}");
    expect(clarityCss).not.toContain("-webkit-line-clamp:1");
  });
});

describe("폰 바의 옵션 줄 명령 실행(검색 Enter)", () => {
  it("손떨림·도형 스냅을 메뉴 바인딩과 같은 설치에 넣어 실행하고, 캔버스만 보기는 메뉴 행 하나만 실행한다", () => {
    const setStabilizer = vi.fn<(next: number | ((current: number) => number)) => void>();
    const setCanvasOnlyMode = vi.fn<(next: boolean | ((current: boolean) => boolean)) => void>();
    const toggleQuickShape = vi.fn();
    const enterCanvasOnly = vi.fn();
    const studioMainMenuGroups = [{ id: "window", label: "창", items: [{ id: "canvas-only", commandId: "window.canvas-only", label: "캔버스만 보기", onSelect: enterCanvasOnly }] }];
    const value = { ...session(), setStabilizer, setCanvasOnlyMode, studioOptionsBarsHandlers: { toggleQuickShape }, studioMainMenuGroups };
    show(value as MobileFixture);
    const bindings = getStudioCommandExecutionBindings();
    // 옛 '화면 넓게'(view.canvas-focus)는 캔버스만 보기와 같은 동작이라 카탈로그에서 한 줄로 합쳤다.
    expect(bindings.has("view.canvas-focus")).toBe(false);
    for (const id of ["brush.stabilizer-strength", "brush.quickshape-snap", "window.canvas-only"]) {
      expect(bindings.get(id)?.disabled, id).toBe(false);
    }
    // 폰에는 퀵 휠·빠른 조절 바·레일 좌우가 없어 실행 바인딩을 만들지 않는다(검색은 도움말로 안내).
    for (const id of ["view.quick-wheel", "view.mini-dock", "view.rail-handedness"]) expect(bindings.has(id), id).toBe(false);

    act(() => { bindings.get("brush.stabilizer-strength")?.execute(); });
    const stabilizerUpdate = setStabilizer.mock.calls[0]?.[0];
    expect(typeof stabilizerUpdate).toBe("function");
    expect((stabilizerUpdate as (current: number) => number)(0)).not.toBe(0);

    act(() => { bindings.get("brush.quickshape-snap")?.execute(); });
    expect(toggleQuickShape).toHaveBeenCalledOnce();

    act(() => { bindings.get("window.canvas-only")?.execute(); });
    // 메뉴 행의 동작 하나만 실행된다(옵션 줄 바인딩이 같은 명령을 두 번 설치하지 않는다).
    expect(enterCanvasOnly).toHaveBeenCalledOnce();
    expect(setCanvasOnlyMode).not.toHaveBeenCalled();
  });

  it.each([
    ["검수 잠금", { activeSurfaceReviewLocked: true }, "검수 잠금 상태에서는 그리기 옵션을 바꿀 수 없어요"],
    ["페이지 잠금", { pageEditLocked: true }, "현재 페이지 편집이 잠겨 있어 옵션을 바꿀 수 없어요"],
    ["편집 권한", { canvasInteractionBlocked: true, scopedCanvasDrawingAvailable: false }, "현재 편집 권한이 잠겨 있어 그리기 옵션을 바꿀 수 없어요"],
  ] as const)("편집이 잠기면(%s) 옵션 명령은 데스크톱과 같은 이유로 비활성이다", (_kind, lock, reason) => {
    const value = { ...session(), ...lock, setStabilizer: vi.fn(), setCanvasOnlyMode: vi.fn() };
    show(value as MobileFixture);
    const bindings = getStudioCommandExecutionBindings();
    expect(bindings.get("brush.stabilizer-strength")?.disabled).toBe(true);
    expect(bindings.get("brush.stabilizer-strength")?.unavailableReason).toBe(reason);
    expect(bindings.has("view.canvas-focus")).toBe(false);
  });

  it("확대했을 때만 배율 알약을 보이고 누르면 원고 전체 보기로 되돌린다", () => {
    const base = session(), zoomToFit = vi.fn();
    const at = (zoom: number): MobileFixture => ({ ...base, zoom, effScale: zoom * 0.8, studioMenubarContentHandlers: { ...base.studioMenubarContentHandlers, zoomToFit } });
    const view = show(at(1));
    expect(screen.queryByRole("button", { name: /^배율/ })).toBeNull();
    view.rerender(<StudioDrawingClarityProvider session={at(2)}><Surface value={at(2)} /></StudioDrawingClarityProvider>);
    const pill = screen.getByRole("button", { name: "배율 160% · 원고 전체 보기" });
    expect(pill.textContent).toBe("배율 160%");
    fireEvent.click(pill);
    expect(zoomToFit).toHaveBeenCalledExactlyOnceWith();
    const locked = { ...at(2), zoomLocked: true };
    view.rerender(<StudioDrawingClarityProvider session={locked}><Surface value={locked} /></StudioDrawingClarityProvider>);
    expect(screen.getByRole("button", { name: /^배율/ }).matches(":disabled")).toBe(true);
  });

  it("쓸 수 없는 다시 하기도 폰 독에서 접지 않는다", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "StudioDrawingMobileWorkspace.css"), "utf8");
    expect(css).not.toMatch(/data-studio-primary-action="redo"\]:disabled/);
  });
});
