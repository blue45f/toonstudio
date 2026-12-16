// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { defaultStudioAppSettings, normalizeStudioAppSettings } from "../studio-app-settings";
import {
  isStudioTouchStartOnControl,
  useStudioMobileHistoryTouchGestures,
} from "./mobile-history-touch-gesture-host";

import type { StudioAppSettings } from "../studio-app-settings";
import type { StudioMobileHistoryGestureActions } from "./mobile-history-touch-gesture-host";

// 페이지 셸 전체를 초기화하지 않고 실제 HUD 선택자와 DOM 조상 판정 경계를 유지한다.
vi.mock("../project/page-shell-runtime", () => ({
  isStudioViewToolsHudEventTarget: (target: unknown) =>
    target instanceof Element && target.closest("[data-studio-view-tools-hud]") !== null,
}));

type TouchPoint = { identifier: number; clientX: number; clientY: number; target?: Element };

function settings(
  twoFinger: "pan-zoom" | "undo-redo",
  threeFinger: "undo" | "toggle-ui" | "none",
): StudioAppSettings {
  return { touch: { twoFinger, threeFinger } } as unknown as StudioAppSettings;
}

/**
 * 훅은 event.touches / event.target / preventDefault 만 읽는다. jsdom 은 TouchEvent 생성자를
 * 신뢰할 수 없게 구현하므로 평범한 Event 에 touches 를 얹어 보낸다.
 */
function fire(node: HTMLElement, type: string, points: TouchPoint[], from: HTMLElement = node) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", { value: points });
  from.dispatchEvent(event);
  return event;
}

const TWO: TouchPoint[] = [
  { identifier: 1, clientX: 100, clientY: 100 },
  { identifier: 2, clientX: 160, clientY: 100 },
];
const THREE: TouchPoint[] = [...TWO, { identifier: 3, clientX: 220, clientY: 100 }];
const FOUR: TouchPoint[] = [...THREE, { identifier: 4, clientX: 280, clientY: 100 }];

function mount(options?: {
  appSettings?: StudioAppSettings;
  viewportWidth?: number;
  owned?: boolean;
  withoutRedo?: boolean;
}) {
  vi.stubGlobal("innerWidth", options?.viewportWidth ?? 390);
  const node = document.createElement("div");
  const workspace = document.createElement("div");
  workspace.id = "studio-workspace";
  workspace.append(node);
  document.body.append(workspace);
  const actions: StudioMobileHistoryGestureActions = options?.withoutRedo
    ? { undo: vi.fn(), toggleUi: vi.fn() }
    : { undo: vi.fn(), redo: vi.fn(), toggleUi: vi.fn() };
  const vibrate = vi.fn();
  Object.defineProperty(globalThis.navigator, "vibrate", { value: vibrate, configurable: true });
  // 훅이 두 번(터치 시작·종료) 읽는 시계를 직접 쥐고 탭과 롱프레스를 갈라 놓는다.
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  let owned = options?.owned ?? false;
  const canvasPointerGestureIsOwned = () => owned;
  const surfaceRef = { current: node };
  const appSettingsRef = { current: options?.appSettings ?? settings("undo-redo", "toggle-ui") };
  const gestureRef = { current: actions };
  const view = renderHook(() =>
    useStudioMobileHistoryTouchGestures({
      surfaceRef,
      canvasPointerGestureIsOwned,
      appSettingsRef,
      gestureRef,
    }),
  );
  return {
    node, workspace, actions, vibrate, view, appSettingsRef,
    advance: (ms: number) => { now += ms; },
    setOwned: (value: boolean) => { owned = value; },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("useStudioMobileHistoryTouchGestures", () => {
  it("통합 Studio와 Draw 화면은 캔버스 호스트의 단일 터치 처리기만 연결한다", () => {
    const viewSource = readFileSync(join(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx"), "utf8");
    const hostSource = readStudioCuttoonEditorHostSource();
    expect(viewSource).not.toContain("StudioDrawingGestureBridge");
    expect(hostSource.match(/useStudioMobileHistoryTouchGestures\(\{/gu)).toHaveLength(1);
  });

  it("runs undo on a settled two-finger tap and buzzes once", () => {
    const { node, actions, vibrate, advance } = mount();
    fire(node, "touchstart", TWO);
    advance(120);
    const end = fire(node, "touchend", []);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.toggleUi).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalledWith(8);
    // 탭으로 인정된 순간에만 브라우저 기본 동작을 막는다.
    expect(end.defaultPrevented).toBe(true);
  });

  it("routes the three-finger tap by preference, and does nothing when it is off", () => {
    const toggle = mount();
    fire(toggle.node, "touchstart", THREE);
    toggle.advance(50);
    fire(toggle.node, "touchend", []);
    expect(toggle.actions.toggleUi).toHaveBeenCalledTimes(1);
    expect(toggle.actions.undo).not.toHaveBeenCalled();
    cleanup();

    const undo = mount({ appSettings: settings("undo-redo", "undo") });
    fire(undo.node, "touchstart", THREE);
    undo.advance(50);
    fire(undo.node, "touchend", []);
    expect(undo.actions.undo).toHaveBeenCalledTimes(1);
    cleanup();

    const off = mount({ appSettings: settings("pan-zoom", "none") });
    fire(off.node, "touchstart", THREE);
    off.advance(50);
    const end = fire(off.node, "touchend", []);
    expect(off.actions.undo).not.toHaveBeenCalled();
    expect(off.actions.toggleUi).not.toHaveBeenCalled();
    // 제스처로 인정하지 않았으면 기본 동작도 그대로 둬야 스크롤이 살아 있다.
    expect(end.defaultPrevented).toBe(false);
  });

  it("네 손가락 탭은 두/세 손가락 설정과 독립적으로 UI를 한 번 전환한다", () => {
    const { node, actions, advance, vibrate } = mount({ appSettings: settings("pan-zoom", "none") });
    let canvasOnly = false;
    vi.mocked(actions.toggleUi).mockImplementation(() => { canvasOnly = !canvasOnly; });
    fire(node, "touchstart", FOUR);
    advance(100);
    fire(node, "touchend", []);
    expect(actions.toggleUi).toHaveBeenCalledTimes(1);
    expect(canvasOnly).toBe(true);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it("캔버스 밖의 작업공간 터치는 이력을 바꾸지 않고 캔버스 탭은 한 단계만 되돌린다", () => {
    const { node, workspace, actions, advance } = mount();
    let historyDepth = 3;
    vi.mocked(actions.undo).mockImplementation(() => { historyDepth -= 1; });
    const inspector = document.createElement("button");
    workspace.append(inspector);
    fire(node, "touchstart", TWO, inspector);
    advance(100);
    fire(node, "touchend", [], inspector);
    expect(historyDepth).toBe(3);
    const canvas = document.createElement("canvas");
    node.append(canvas);
    fire(node, "touchstart", TWO, canvas);
    advance(100);
    fire(node, "touchend", [], canvas);
    expect(historyDepth).toBe(2);
    expect(actions.undo).toHaveBeenCalledTimes(1);
  });

  it("rejects a drag past the 12px slop and a hold past 320ms", () => {
    const dragged = mount();
    fire(dragged.node, "touchstart", TWO);
    fire(dragged.node, "touchmove", [
      { identifier: 1, clientX: 100, clientY: 113 },
      { identifier: 2, clientX: 160, clientY: 100 },
    ]);
    dragged.advance(60);
    fire(dragged.node, "touchend", []);
    expect(dragged.actions.undo).not.toHaveBeenCalled();
    cleanup();

    const held = mount();
    fire(held.node, "touchstart", TWO);
    held.advance(321);
    fire(held.node, "touchend", []);
    expect(held.actions.undo).not.toHaveBeenCalled();
  });

  it("stands down for an owned canvas gesture, a HUD target, and a lifted finger", () => {
    const owned = mount({ owned: true });
    fire(owned.node, "touchstart", TWO);
    owned.advance(50);
    fire(owned.node, "touchend", []);
    expect(owned.actions.undo).not.toHaveBeenCalled();
    cleanup();

    const hud = mount();
    const button = document.createElement("button");
    button.dataset.studioViewToolsHud = "true";
    hud.node.append(button);
    fire(hud.node, "touchstart", TWO, button);
    hud.advance(50);
    fire(hud.node, "touchend", []);
    expect(hud.actions.undo).not.toHaveBeenCalled();
    cleanup();

    // 세 손가락 중 하나만 떼면 아직 제스처가 끝난 게 아니다.
    const partial = mount();
    fire(partial.node, "touchstart", THREE);
    partial.advance(50);
    fire(partial.node, "touchend", [TWO[0]!, TWO[1]!]);
    expect(partial.actions.toggleUi).not.toHaveBeenCalled();
  });

  it.each([{ points: TWO }, { points: THREE }, { points: FOUR }])("HUD 내부 아이콘에서 시작한 $points.length 손가락 탭은 소비하지 않는다", ({ points }) => {
    const { node, actions, advance } = mount();
    const hud = document.createElement("button");
    hud.dataset.studioViewToolsHud = "true";
    const icon = document.createElement("span");
    hud.append(icon);
    node.append(hud);
    fire(node, "touchstart", points, icon);
    advance(100);
    const end = fire(node, "touchend", [], icon);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.toggleUi).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
  });

  it("탭 도중 펜이나 편집 제스처가 캔버스를 소유하면 종료 시 명령을 실행하지 않는다", () => {
    const { node, actions, advance, setOwned } = mount();
    fire(node, "touchstart", TWO);
    setOwned(true);
    advance(100);
    fire(node, "touchend", []);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.toggleUi).not.toHaveBeenCalled();
  });

  it("취소되거나 하위 컨트롤이 처리한 터치의 종료를 실행 취소로 바꾸지 않는다", () => {
    const { node, actions, advance } = mount();
    fire(node, "touchstart", TWO);
    fire(node, "touchcancel", []);
    advance(100);
    fire(node, "touchend", []);
    const child = document.createElement("canvas");
    child.addEventListener("touchend", (event) => event.preventDefault());
    node.append(child);
    fire(node, "touchstart", TWO, child);
    advance(100);
    fire(node, "touchend", [], child);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.toggleUi).not.toHaveBeenCalled();
  });

  it("렌더 중에도 후보를 유지하고 종료 시 최신 설정을 적용한다", () => {
    const { node, actions, advance, view, appSettingsRef } = mount();
    fire(node, "touchstart", THREE);
    view.rerender();
    advance(100);
    fire(node, "touchend", []);
    expect(actions.toggleUi).toHaveBeenCalledTimes(1);
    fire(node, "touchstart", THREE);
    appSettingsRef.current = settings("pan-zoom", "none");
    view.rerender();
    advance(100);
    const end = fire(node, "touchend", []);
    expect(actions.toggleUi).toHaveBeenCalledTimes(1);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
  });

  it("데스크톱 터치 기기에서도 한 번 실행하고 언마운트하면 구독을 해제한다", () => {
    const desktop = mount({ viewportWidth: 1440 });
    fire(desktop.node, "touchstart", TWO);
    desktop.advance(50);
    fire(desktop.node, "touchend", []);
    expect(desktop.actions.undo).toHaveBeenCalledTimes(1);
    cleanup();

    const mobile = mount();
    mobile.view.unmount();
    fire(mobile.node, "touchstart", TWO);
    mobile.advance(50);
    fire(mobile.node, "touchend", []);
    expect(mobile.actions.undo).not.toHaveBeenCalled();
  });

  it("새 사용자 기본값: 세 손가락 톡은 다시 하기 한 번만 실행하고 되돌리기는 함께 실행하지 않는다", () => {
    const { node, actions, advance } = mount({ appSettings: defaultStudioAppSettings() });
    fire(node, "touchstart", THREE);
    advance(90);
    const end = fire(node, "touchend", []);
    expect(actions.redo).toHaveBeenCalledTimes(1);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.toggleUi).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(true);
  });

  it("다시 하기 동작을 받지 못한 호스트에서는 세 손가락 톡이 아무것도 막지 않는다", () => {
    const { node, actions, advance, vibrate } = mount({ appSettings: defaultStudioAppSettings(), withoutRedo: true });
    fire(node, "touchstart", THREE);
    advance(90);
    const end = fire(node, "touchend", []);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("두 손가락 이동·확대가 켜져 있어도 캔버스가 아직 움직이지 않은 1px 흔들림 톡은 되돌리기다", () => {
    const { node, actions, advance } = mount({ appSettings: defaultStudioAppSettings() });
    // 캔버스 핀치 처리기는 첫 touchmove에서 기준선만 잡고 기본 동작을 막지 않는다.
    fire(node, "touchstart", TWO);
    advance(40);
    fire(node, "touchmove", [
      { identifier: 1, clientX: 101, clientY: 100 },
      { identifier: 2, clientX: 160, clientY: 101 },
    ]);
    advance(60);
    fire(node, "touchend", []);
    expect(actions.undo).toHaveBeenCalledTimes(1);
  });

  /**
   * 실제 캔버스와 같은 조건: Konva 스테이지(래퍼 안쪽 요소)는 캔버스 위 touchstart마다 기본 동작을 막고,
   * 캔버스 핀치 처리기는 touchmove를 막는다. 래퍼의 처리기는 그 뒤에 불리므로 막힌 이벤트를 받는다.
   */
  function mountOverKonvaLikeCanvas(appSettings: StudioAppSettings = defaultStudioAppSettings()) {
    const mounted = mount({ appSettings });
    const canvas = document.createElement("div");
    canvas.className = "konvajs-content";
    canvas.addEventListener("touchstart", (event) => event.preventDefault());
    canvas.addEventListener("touchmove", (event) => event.preventDefault());
    mounted.node.append(canvas);
    return { ...mounted, canvas };
  }

  it("캔버스가 touchstart·touchmove 기본 동작을 막아도 흔들린 두 손가락 톡은 되돌리기 한 번이다", () => {
    const { node, canvas, actions, advance } = mountOverKonvaLikeCanvas();
    const start = fire(node, "touchstart", TWO, canvas);
    expect(start.defaultPrevented).toBe(true);
    advance(40);
    const move = fire(node, "touchmove", [
      { identifier: 1, clientX: 101, clientY: 100 },
      { identifier: 2, clientX: 160, clientY: 101 },
    ], canvas);
    expect(move.defaultPrevented).toBe(true);
    advance(60);
    const end = fire(node, "touchend", [], canvas);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.redo).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(true);
  });

  it("캔버스가 기본 동작을 막아도 세 손가락은 다시, 네 손가락은 캔버스만 보기를 한 번씩만 부른다", () => {
    const { node, canvas, actions, advance } = mountOverKonvaLikeCanvas();
    fire(node, "touchstart", THREE, canvas);
    advance(90);
    fire(node, "touchend", [], canvas);
    expect(actions.redo).toHaveBeenCalledTimes(1);
    fire(node, "touchstart", FOUR, canvas);
    advance(90);
    fire(node, "touchend", [], canvas);
    expect(actions.toggleUi).toHaveBeenCalledTimes(1);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.redo).toHaveBeenCalledTimes(1);
  });

  it("캔버스가 기본 동작을 막아도 벌어진 두 손가락(확대)과 12px 넘는 이동은 되돌리기가 아니다", () => {
    const pinch = mountOverKonvaLikeCanvas();
    fire(pinch.node, "touchstart", TWO, pinch.canvas);
    pinch.advance(40);
    fire(pinch.node, "touchmove", [
      { identifier: 1, clientX: 90, clientY: 100 },
      { identifier: 2, clientX: 170, clientY: 100 },
    ], pinch.canvas);
    pinch.advance(60);
    fire(pinch.node, "touchend", [], pinch.canvas);
    expect(pinch.actions.undo).not.toHaveBeenCalled();
    cleanup();

    const pan = mountOverKonvaLikeCanvas();
    fire(pan.node, "touchstart", TWO, pan.canvas);
    pan.advance(40);
    fire(pan.node, "touchmove", [
      { identifier: 1, clientX: 100, clientY: 120 },
      { identifier: 2, clientX: 160, clientY: 120 },
    ], pan.canvas);
    pan.advance(60);
    fire(pan.node, "touchend", [], pan.canvas);
    expect(pan.actions.undo).not.toHaveBeenCalled();
  });

  it("조작 컨트롤 위에서 시작한 손가락이 하나라도 있으면 톡으로 보지 않는다", () => {
    const { node, canvas, actions, advance } = mountOverKonvaLikeCanvas();
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    const field = document.createElement("textarea");
    const floatingButton = document.createElement("button");
    node.append(slider, field, floatingButton);
    for (const control of [slider, field, floatingButton]) {
      fire(node, "touchstart", TWO, control);
      advance(80);
      const end = fire(node, "touchend", [], control);
      expect(end.defaultPrevented).toBe(false);
    }
    // 한 손가락은 캔버스, 다른 손가락은 슬라이더 위에 올린 경우도 같다.
    fire(node, "touchstart", [TWO[0]!, { ...TWO[1]!, target: slider }], canvas);
    advance(80);
    fire(node, "touchend", [], canvas);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(actions.toggleUi).not.toHaveBeenCalled();
  });

  it("브라우저가 취소할 수 없다고 준 touchend에서도 명령은 한 번 실행하고 preventDefault는 부르지 않는다", () => {
    const { node, actions, advance } = mount();
    fire(node, "touchstart", TWO);
    advance(100);
    const end = new Event("touchend", { bubbles: true, cancelable: false });
    Object.defineProperty(end, "touches", { value: [] });
    const preventDefault = vi.spyOn(end, "preventDefault");
    node.dispatchEvent(end);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("조작 컨트롤 판정은 캔버스와 스테이지 상자를 컨트롤로 보지 않는다", () => {
    const stage = document.createElement("div");
    stage.className = "konvajs-content";
    const canvas = document.createElement("canvas");
    stage.append(canvas);
    const link = document.createElement("a");
    link.href = "/studio";
    const label = document.createElement("span");
    link.append(label);
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const touches = (...targets: Element[]) =>
      targets.map((target) => ({ target })) as unknown as TouchList;
    expect(isStudioTouchStartOnControl({ target: canvas, touches: touches(canvas, stage) })).toBe(false);
    expect(isStudioTouchStartOnControl({ target: label, touches: touches() })).toBe(true);
    expect(isStudioTouchStartOnControl({ target: canvas, touches: touches(canvas, editable) })).toBe(true);
    expect(isStudioTouchStartOnControl({ target: null, touches: touches() })).toBe(false);
  });

  it("손가락 사이가 확대로 보일 만큼 벌어진 두 손가락 접촉(작은 확대)은 되돌리기가 아니다", () => {
    const { node, actions, advance } = mount({ appSettings: defaultStudioAppSettings() });
    fire(node, "touchstart", TWO);
    advance(40);
    // 60px 간격이 63px로 → 배율 5% 변화(3px > 2px 흔들림 기준), 어느 손가락도 12px를 넘지 않았다.
    fire(node, "touchmove", [
      { identifier: 1, clientX: 98.5, clientY: 100 },
      { identifier: 2, clientX: 161.5, clientY: 100 },
    ]);
    advance(60);
    const end = fire(node, "touchend", []);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
  });

  it("1판 저장값 사용자는 이행 뒤에도 두 손가락 톡과 세 손가락 톡이 모두 되돌리기다", () => {
    // 1판 저장 형식(스키마 버전 없음). 그리기 도구에서 두 손가락 톡은 설정과 상관없이 되돌리기였다.
    const legacy = normalizeStudioAppSettings({ touch: { twoFinger: "pan-zoom", threeFinger: "undo" } });
    const { node, actions, advance } = mount({ appSettings: legacy });
    fire(node, "touchstart", TWO);
    advance(80);
    fire(node, "touchend", []);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    fire(node, "touchstart", THREE);
    advance(80);
    fire(node, "touchend", []);
    expect(actions.undo).toHaveBeenCalledTimes(2);
    expect(actions.redo).not.toHaveBeenCalled();
  });

  it("두 손가락 톡을 직접 끈 사용자는 두 손가락 톡에 아무 일도 일어나지 않는다", () => {
    const turnedOff = normalizeStudioAppSettings({
      schemaVersion: 2,
      touch: { twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "undo" },
    });
    const { node, actions, advance } = mount({ appSettings: turnedOff });
    fire(node, "touchstart", TWO);
    advance(80);
    const end = fire(node, "touchend", []);
    expect(actions.undo).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
    fire(node, "touchstart", THREE);
    advance(80);
    fire(node, "touchend", []);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.redo).not.toHaveBeenCalled();
  });
});
