// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import { STUDIO_SHORTCUT_ACTIONS } from "../studio-app-settings";
import { createLayerGroup } from "../layer/layers";
import { createStudioLayerOperations, type StudioLayerOperationsContext } from "../layer/studio-layer-operations";
import { getStudioActiveDrawingGroupId, setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import type { StudioDrawingErgonomicsSession } from "../studio-cuttoon-editor/StudioDrawingQuickErgonomicsBar";

import { StudioRadialQuickDialTriggerAndHost } from "./StudioRadialQuickDialTriggerAndHost";
import { RADIAL_DIAL_ACTION_CATALOG } from "./studio-radial-quick-dial-presets";
import { createDefaultShortcutAndDialProfile } from "./studio-shortcut-profile-engine";

const clarity = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("../studio-cuttoon-editor/StudioDrawingClarityContext", () => ({ useStudioDrawingClarity: () => clarity }));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  createStudioPixelEditCanvas: vi.fn(), encodeStudioPixelEditResultPng: vi.fn(),
  loadStudioPixelEditImage: vi.fn(), yieldStudioPixelEditMainThread: vi.fn(),
}));

beforeEach(() => { vi.clearAllMocks(); setStudioActiveDrawingGroupId(null); });
afterEach(() => { cleanup(); setStudioActiveDrawingGroupId(null); });

function context(overrides: Partial<StudioLayerOperationsContext> = {}) {
  const groups = [createLayerGroup("ink", "선화"), createLayerGroup("ink-2", "선화 2")];
  const ctx = {
    markStudioDocumentChanged: vi.fn(() => true), elements: [], groups,
    elementById: new Map(), selected: null, selectedId: null,
    activePage: { id: "page", elements: [], groups, bg: "#ffffff", bgGrad: null, canvasH: 100 },
    animTimeline: createEmptyAnimationTimelineDoc(),
    masterEditMode: false, pageEditLocked: false, activeSurfaceReviewLocked: false,
    layerMergeBusy: false, extendedBlendMode: "marker", extendedBlendOpacity: 1,
    coalesceKeyRef: { current: null }, activeGroupIdRef: { current: null }, marqueeIdsRef: { current: [] },
    currentCanvasSelectionIds: () => [], beginLiveResourceEditAsync: vi.fn(async () => true), endLiveResourceEdit: vi.fn(),
    commit: vi.fn<StudioLayerOperationsContext["commit"]>(() => true), updateActivePage: vi.fn<StudioLayerOperationsContext["updateActivePage"]>(), patchLayerItems: vi.fn(),
    moveLayer: vi.fn(), applyGroupSelectionState: vi.fn(), setError: vi.fn(), setLayerMergeBusy: vi.fn(),
    setSelectedId: vi.fn(), setMarqueeIds: vi.fn(), setActiveGroupId: vi.fn(), announceDrawingShortcut: vi.fn(),
  } satisfies StudioLayerOperationsContext;
  return Object.assign(ctx, overrides);
}

function mount(ctx: StudioLayerOperationsContext, blocked = false, overrides: Partial<StudioDrawingErgonomicsSession> = {}) {
  const session: StudioDrawingErgonomicsSession = {
    activeSurfaceReviewLocked: false, pageEditLocked: ctx.pageEditLocked, canvasInteractionBlocked: false,
    scopedCanvasDrawingAvailable: true, tool: "draw", drawMode: "pen", activatePrimaryCanvasTool: vi.fn(),
    strokeWidth: 8, setStrokeWidth: vi.fn(), stabilizer: 3, setStabilizer: vi.fn(),
    showWebtoonGuides: false, setShowWebtoonGuides: vi.fn(), effScale: 1, setZoom: vi.fn(),
    zoomLocked: false, viewTransformSuppressed: false, bg3dOpen: false, exportMenuOpen: false,
    setExportMenuOpen: vi.fn(), studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() },
    groups: ctx.groups, masterEditMode: ctx.masterEditMode,
    studioInspectorAsideHandlers: createStudioLayerOperations(ctx), ...overrides,
  };
  const cue = vi.fn();
  render(<><input aria-label="원고 제목" /><StudioRadialQuickDialTriggerAndHost
    session={session} blocked={blocked} onPushCue={cue} onResetZoom={vi.fn()} /></>);
  return { cue };
}

function createFromDial() {
  fireEvent.click(screen.getByRole("button", { name: /8방향 다이얼/u }));
  fireEvent.click(screen.getByRole("button", { name: "선화" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /새 선화 레이어/u }));
}

describe("다이얼을 여는 키", () => {
  const open = (init: KeyboardEventInit = {}) => {
    fireEvent.keyDown(document.body, { key: "w", code: "KeyW", altKey: true, ...init });
    return screen.queryByRole("menu") !== null;
  };

  it("⌥W로 열고 닫고, ⌥Q는 흑백 보기에 맡긴다", () => {
    mount(context());
    fireEvent.keyDown(document.body, { key: "q", code: "KeyQ", altKey: true });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(open()).toBe(true);
    expect(open()).toBe(false);
  });

  it("편집기가 먼저 쓴 키와 한글 조합 중인 키로는 열지 않는다", () => {
    mount(context());
    expect(open({ isComposing: true })).toBe(false);
    const take = (event: KeyboardEvent) => event.preventDefault();
    window.addEventListener("keydown", take, true);
    expect(open()).toBe(false);
    window.removeEventListener("keydown", take, true);
    expect(open()).toBe(true);
  });

  it("다른 창이 열려 있으면 그 위로 열지 않는다", () => {
    mount(context());
    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    modal.getClientRects = () => [{}] as unknown as DOMRectList;
    document.body.append(modal);
    expect(open()).toBe(false);
    modal.remove();
    expect(open()).toBe(true);
  });
});

describe("원형 다이얼의 실제 새 선화 레이어", () => {
  it("기존 레이어 생성 권위로 고유한 새 레이어를 저장 대상으로 표시하고 다음 획의 그리기 대상으로 선택한다", () => {
    const ctx = context();
    const { cue } = mount(ctx);
    createFromDial();
    expect(ctx.markStudioDocumentChanged).toHaveBeenCalledOnce();
    expect(ctx.updateActivePage).toHaveBeenCalledOnce();
    const patch = ctx.updateActivePage.mock.calls[0]?.[0];
    expect(patch?.groups).toHaveLength(3);
    expect(patch?.groups?.slice(0, 2)).toEqual(ctx.groups);
    const created = patch?.groups?.at(-1);
    expect(created?.name).toBe("선화 3");
    expect(patch?.elements).toBe(ctx.elements);
    expect(ctx.activeGroupIdRef.current).toBe(created?.id);
    expect(getStudioActiveDrawingGroupId()).toBe(created?.id);
    expect(ctx.setActiveGroupId).toHaveBeenCalledWith(created?.id);
    expect(ctx.announceDrawingShortcut).toHaveBeenCalledWith("선화 3 그리기 대상");
    expect(ctx.markStudioDocumentChanged.mock.invocationCallOrder[0]).toBeLessThan(ctx.updateActivePage.mock.invocationCallOrder[0] ?? Infinity);
    expect(clarity.open).toHaveBeenCalledWith("layers", expect.any(HTMLElement));
    expect(cue).not.toHaveBeenCalled();
  });

  it("선화 상황에서 Alt+W 열기와 숫자 8 선택으로 같은 생성 권위를 실행한다", () => {
    const ctx = context();
    mount(ctx);
    fireEvent.keyDown(window, { key: "w", altKey: true });
    expect(screen.getByRole("menuitem", { name: /8\. 새 선화 레이어/u })).toBeTruthy();
    fireEvent.keyDown(window, { key: "8" });
    expect(ctx.updateActivePage).toHaveBeenCalledOnce();
    expect(ctx.updateActivePage.mock.calls[0]?.[0]?.groups?.at(-1)?.name).toBe("선화 3");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it.each([
    { activeSurfaceReviewLocked: true },
    { canvasInteractionBlocked: true, scopedCanvasDrawingAvailable: false },
  ])("읽기 전용·입력 처리 중에는 패널만 보여 주고 문서를 변경하지 않는다 (%o)", (overrides) => {
    const ctx = context();
    const { cue } = mount(ctx, true, overrides);
    createFromDial();
    expect(ctx.markStudioDocumentChanged).not.toHaveBeenCalled();
    expect(ctx.updateActivePage).not.toHaveBeenCalled();
    expect(getStudioActiveDrawingGroupId()).toBeNull();
    expect(cue).not.toHaveBeenCalled();
  });

  it("호스트의 문서 잠금을 우회하지 않는다", () => {
    const ctx = context({ pageEditLocked: true });
    mount(ctx);
    createFromDial();
    expect(ctx.updateActivePage).not.toHaveBeenCalled();
    expect(ctx.markStudioDocumentChanged).not.toHaveBeenCalled();
    expect(ctx.setError).toHaveBeenCalledWith(expect.stringContaining("잠금"));
    expect(getStudioActiveDrawingGroupId()).toBeNull();
  });

  it("문서 변경 권위가 거절하면 저장·선택·성공 안내를 만들지 않는다", () => {
    const ctx = context({ markStudioDocumentChanged: vi.fn(() => false) });
    const { cue } = mount(ctx);
    createFromDial();
    expect(ctx.markStudioDocumentChanged).toHaveBeenCalledOnce();
    expect(ctx.updateActivePage).not.toHaveBeenCalled();
    expect(ctx.setActiveGroupId).not.toHaveBeenCalled();
    expect(ctx.announceDrawingShortcut).not.toHaveBeenCalled();
    expect(cue).not.toHaveBeenCalled();
  });

  it("마스터 편집과 제목 입력 중에는 새 레이어를 만들지 않는다", () => {
    const ctx = context({ masterEditMode: true });
    mount(ctx);
    const input = screen.getByRole("textbox", { name: "원고 제목" });
    input.focus();
    fireEvent.keyDown(input, { key: "w", altKey: true });
    expect(screen.queryByRole("menu")).toBeNull();
    createFromDial();
    expect(ctx.updateActivePage).not.toHaveBeenCalled();
  });

  it("실행되지 않는 단축키를 광고하지 않고 실제 다이얼 슬롯을 보존한다", () => {
    expect(STUDIO_SHORTCUT_ACTIONS.some((action) => String(action.id) === "new-layer")).toBe(false);
    const profile = createDefaultShortcutAndDialProfile();
    expect(Object.keys(profile.shortcuts)).not.toContain("new-layer");
    expect(profile.dialContexts.inking).toContain("new-layer");
    const action = RADIAL_DIAL_ACTION_CATALOG.find((entry) => entry.id === "new-layer");
    expect(action?.hintKo).toBe("새 선화 레이어를 만들고 바로 그려요.");
    expect(action?.defaultShortcut).toBeUndefined();
    expect(action?.linkedShortcutActionId).toBeUndefined();
  });
});
