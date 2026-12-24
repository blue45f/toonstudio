// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioToggleSelectedClippingMask } from "../cuttoon-edit/studio-host-pixel-and-retouch-helpers";
import { createStudioFocusLinesElement } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";
import { defaultStudioShortcuts } from "../studio-app-settings";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";

import { studioElementClipTree } from "./studio-clip-base";
import { applyStudioLayerClipDrop } from "./studio-layer-clip-drop";
import { createStudioLayerOperations, type StudioLayerOperationsContext } from "./studio-layer-operations";

import type { El } from "../studio-element-model";

const BASE: El = { id: "base", type: "draw", kind: "rect", mode: "pen", points: [0, 0, 100, 100], stroke: "#111111", strokeWidth: 2 };
const FRAME: El = { id: "cut", type: "frame", x: 0, y: 0, width: 100, height: 100 };
const CLIPPABLE: [string, El][] = [
  ["획", { ...BASE, id: "top" }],
  ["그림", { id: "top", type: "image", src: "data:image/png;base64,iVBORw0KGgo=", x: 0, y: 0, width: 10, height: 10, rotation: 0 }],
  ["글자", { id: "top", type: "text", text: "가", x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0 }],
  ["말풍선", { id: "top", type: "bubble", variant: "speech", text: "가", x: 0, y: 0, width: 80, height: 40, fill: "#ffffff", textFill: "#111111", rotation: 0 }],
  ["효과음", { id: "top", type: "sticker", text: "쾅", x: 0, y: 0, fontSize: 40, rotation: 0 }],
  ["집중선", createStudioFocusLinesElement("top")],
  ["가져온 색조 보정", { id: "top", type: "adjustment", x: 0, y: 0, width: 10, height: 10, rotation: 0, adjustment: "invert", parameters: {}, clipToBelow: false }],
];

/** 캔버스와 내보내기가 이 요소를 아래 레이어의 모양으로 자르는지. */
const isCut = (element: El) => studioElementClipTree([BASE, element], []).items[1]!.base !== null;

/** 함께 편집하는 원고에 그 변경을 보낸다. 받을 수 없는 값이면 던진다. */
function send(before: El, after: El): void {
  const document = new StudioCrdtDocument();
  const page = (element: El) => [{ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1_080, elements: [BASE, element] }];
  try {
    publishStudioCrdtSceneGraphDiff(document, [], page(before));
    publishStudioCrdtSceneGraphDiff(document, page(before), page(after));
  } finally {
    document.destroy();
  }
}

type Toggle = (element: El, commit: (patch: Partial<El>) => boolean, said: (message: unknown) => void) => void;

const fromMenu: Toggle = (selected, commit, said) => runStudioToggleSelectedClippingMask({
  selected, patchEl: (_id, patch) => commit(patch), setError: vi.fn(), lockedMessage: "잠겨 있어요.", announceDrawingShortcut: said,
});

const fromShortcut: Toggle = (selected, commit, said) => {
  const context = new Proxy({
    selected, patchEl: (_id: string, patch: Partial<El>) => commit(patch), announceDrawingShortcut: said,
    appSettingsRef: { current: { shortcuts: defaultStudioShortcuts() } }, drawingShortcutStateRef: { current: { tool: "select" } },
    pixelSelectionHistoryRef: { current: { ownerElementId: null, past: [], present: null, future: [] } },
  } as Record<string, unknown>, {
    get: (known, name) => known[name as string] ?? (String(name).endsWith("Ref") ? { current: null } : undefined),
  }) as unknown as StudioShortcutHandlerContext;
  const event = new KeyboardEvent("keydown", { key: "g", code: "KeyG", ctrlKey: true, altKey: true, bubbles: true, cancelable: true });
  const press = (e: KeyboardEvent) => buildStudioShortcutHandler(context)(e);
  document.body.addEventListener("keydown", press);
  document.body.dispatchEvent(event);
  document.body.removeEventListener("keydown", press);
};

const fromLayerList: Toggle = (element, commit) => {
  const elements = [BASE, element];
  createStudioLayerOperations({
    markStudioDocumentChanged: () => true, elements, groups: [], elementById: new Map(elements.map((item) => [item.id, item])),
    selected: element, selectedId: element.id, activePage: { id: "page-1", elements, bg: "#ffffff", bgGrad: null, canvasH: 1_080 },
    animTimeline: createEmptyAnimationTimelineDoc(), masterEditMode: false, pageEditLocked: false, activeSurfaceReviewLocked: false,
    layerMergeBusy: false, extendedBlendMode: "marker", extendedBlendOpacity: 1,
    coalesceKeyRef: { current: null }, activeGroupIdRef: { current: null }, marqueeIdsRef: { current: [] },
    currentCanvasSelectionIds: () => [element.id], beginLiveResourceEditAsync: async () => true, endLiveResourceEdit: vi.fn(),
    commit: () => true, updateActivePage: vi.fn(), patchLayerItems: (_ids, resolvePatch) => { commit(resolvePatch(element)); },
    moveLayer: vi.fn(), applyGroupSelectionState: vi.fn(), setError: vi.fn(), setLayerMergeBusy: vi.fn(), setSelectedId: vi.fn(),
    setMarqueeIds: vi.fn(), setActiveGroupId: vi.fn(), announceDrawingShortcut: vi.fn(),
  } satisfies StudioLayerOperationsContext).handleLayerNavigatorAction({
    type: "set-item-flag", id: element.id, flag: "clipBelow", value: !isCut(element),
  });
};

/** 한 번 켜거나 끈 뒤의 요소. */
function toggled(toggle: Toggle, element: El, said: (message: unknown) => void = vi.fn()): El {
  let next = element;
  toggle(element, (patch) => { next = { ...element, ...patch } as El; return true; }, said);
  return next;
}

afterEach(() => { document.body.innerHTML = ""; });

describe.each([["메뉴", fromMenu], ["Ctrl+Alt+G", fromShortcut], ["레이어 목록", fromLayerList]] satisfies [string, Toggle][])(
  "%s로 아래 레이어에 클리핑하기", (_path, toggle) => {
    it.each(CLIPPABLE)("%s을(를) 켜면 잘리고 끄면 풀린다", (_name, element) => {
      const on = toggled(toggle, element);
      expect(isCut(on)).toBe(true);
      expect(() => send(element, on)).not.toThrow();
      const off = toggled(toggle, on);
      expect(isCut(off)).toBe(false);
      expect(() => send(on, off)).not.toThrow();
    });
  },
);

describe.each([["메뉴", fromMenu], ["Ctrl+Alt+G", fromShortcut]] satisfies [string, Toggle][])("%s로 바꾸는 컷의 클리핑", (_path, toggle) => {
  it("새로 걸지 않는다", () => {
    expect(toggled(toggle, FRAME)).toBe(FRAME);
  });

  it("이미 걸린 컷은 캔버스가 자르고 있으므로 풀 수 있다", () => {
    const clipped: El = { ...FRAME, clipBelow: true };
    expect(isCut(clipped)).toBe(true);
    expect(isCut(toggled(toggle, clipped))).toBe(false);
  });
});

it("컷을 고르고 메뉴로 클리핑하려 하면 걸 수 없는 까닭을 알린다", () => {
  const setError = vi.fn();
  runStudioToggleSelectedClippingMask({ selected: FRAME, setError, patchEl: () => true, lockedMessage: "잠겨 있어요.", announceDrawingShortcut: vi.fn() });
  expect(setError).toHaveBeenCalledWith(expect.stringContaining("컷은 다른 레이어를 담는 틀"));
});

describe("Ctrl+Alt+G", () => {
  it("바꾸지 못했으면 바꿨다고 말하지 않는다", () => {
    const said = vi.fn();
    fromShortcut(CLIPPABLE[0]![1], () => false, said);
    expect(said).not.toHaveBeenCalled();
    toggled(fromShortcut, CLIPPABLE[0]![1], said);
    expect(said).toHaveBeenCalledWith({ code: "clipMaskOn" });
  });

  it("잘리지 않는 컷은 그대로 둔다", () => {
    const commit = vi.fn(() => true), said = vi.fn();
    fromShortcut(FRAME, commit, said);
    expect(commit).not.toHaveBeenCalled();
    expect(said).not.toHaveBeenCalled();
  });
});

describe("레이어 목록에서 다른 레이어 위로 끌어 클리핑하기", () => {
  it.each(CLIPPABLE)("%s이(가) 잘린다", (_name, element) => {
    const next = applyStudioLayerClipDrop([BASE, { ...FRAME }, element], [], [element.id], BASE.id, null);
    expect(isCut(next.find(({ id }) => id === element.id)!)).toBe(true);
  });
});
