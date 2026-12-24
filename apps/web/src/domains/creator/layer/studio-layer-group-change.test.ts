import { describe, expect, it, vi } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import { createLayerGroup, type LayerGroup } from "./layers";
import { changeStudioLayerGroup } from "./studio-layer-group-change";
import { createStudioLayerOperations, type StudioLayerOperationsContext } from "./studio-layer-operations";

import type { DrawEl, El, ImageEl } from "../studio-element-model";

const createId = () => "new-folder";
const groups: LayerGroup[] = [
  { ...createLayerGroup("shade", "그림자"), compositePath: [{ id: "folder", blendMode: "multiply" }] },
  createLayerGroup("ink", "선화"),
];

describe("레이어 그룹 바꾸기", () => {
  it("이름의 앞뒤 공백을 떼고 160자까지 적으며 다른 그룹은 그대로 둔다", () => {
    const next = changeStudioLayerGroup(groups, { type: "rename-group", groupId: "ink", name: `  ${"가".repeat(200)} ` }, createId);
    expect(next).toEqual([groups[0], { ...groups[1], name: "가".repeat(160) }]);
    expect(next[0]).toBe(groups[0]);
  });

  it("상태와 폴더 합성을 바꾼다", () => {
    expect(changeStudioLayerGroup(groups, { type: "set-group-flag", groupId: "ink", flag: "hidden", value: true }, createId)[1])
      .toEqual({ ...groups[1], hidden: true });
    expect(changeStudioLayerGroup(groups, { type: "set-group-composite", groupId: "ink", folderId: null, change: { opacity: 0.5 } }, createId)[1])
      .toEqual({ ...groups[1], compositePath: [{ id: "new-folder", opacity: 0.5 }] });
  });

  it("달라지는 것이 없으면 받은 배열을 그대로 돌려준다", () => {
    expect(changeStudioLayerGroup(groups, { type: "rename-group", groupId: "ink", name: " 선화 " }, createId)).toBe(groups);
    expect(changeStudioLayerGroup(groups, { type: "rename-group", groupId: "ink", name: "  " }, createId)).toBe(groups);
    expect(changeStudioLayerGroup(groups, { type: "rename-group", groupId: "missing", name: "이름" }, createId)).toBe(groups);
    expect(changeStudioLayerGroup(groups, { type: "set-group-flag", groupId: "ink", flag: "locked", value: false }, createId)).toBe(groups);
  });
});

/** 그림자 폴더에 든 이미지와 획. 종류가 달라서 병합하면 한 장으로 굽지 않고 그룹으로 묶는다. */
function context(overrides: Partial<StudioLayerOperationsContext> = {}) {
  const image: ImageEl = { id: "paint", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 4, height: 4, rotation: 0, groupId: "shade" };
  const stroke: DrawEl = { id: "line", type: "draw", points: [0, 0, 4, 4], stroke: "#000000", strokeWidth: 1, groupId: "shade" };
  const elements: El[] = [image, stroke];
  const updateActivePage = vi.fn<StudioLayerOperationsContext["updateActivePage"]>();
  const operations = createStudioLayerOperations({
    markStudioDocumentChanged: () => true,
    elements, groups, elementById: new Map(elements.map((element) => [element.id, element])),
    selected: null, selectedId: null,
    activePage: { id: "page", elements, groups, bg: "#ffffff", bgGrad: null, canvasH: 4 },
    animTimeline: createEmptyAnimationTimelineDoc(),
    masterEditMode: false, pageEditLocked: false, activeSurfaceReviewLocked: false,
    layerMergeBusy: false, extendedBlendMode: "marker", extendedBlendOpacity: 1,
    coalesceKeyRef: { current: null }, activeGroupIdRef: { current: null }, marqueeIdsRef: { current: [] },
    currentCanvasSelectionIds: () => [],
    beginLiveResourceEditAsync: async () => true, endLiveResourceEdit: () => {},
    commit: () => true, updateActivePage, patchLayerItems: () => {},
    moveLayer: () => {}, applyGroupSelectionState: () => {}, setError: () => {},
    setLayerMergeBusy: () => {}, setSelectedId: () => {}, setMarqueeIds: () => {},
    setActiveGroupId: () => {}, announceDrawingShortcut: () => {},
    ...overrides,
  });
  return { operations, updateActivePage };
}

describe("레이어 패널의 참조 레이어", () => {
  it("다른 것을 고르면 앞서 고른 것을 모두 한 번에 끄고, 끌 때는 그것만 끈다", () => {
    const picture = (id: string, change: Partial<ImageEl> = {}): ImageEl => ({ id, type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 4, height: 4, rotation: 0, ...change });
    let elements: El[] = [picture("folder-1", { fillReference: true }), picture("folder-2", { fillReference: true }), picture("line"), picture("paint")];
    const shown = [...elements];
    const patchLayerItems = vi.fn<StudioLayerOperationsContext["patchLayerItems"]>((ids, patch) => {
      // 화면이 다시 그려지기 전에는 모든 명령이 같은 요소에서 시작한다.
      const chosen = new Set(ids);
      elements = shown.map((element) => (chosen.has(element.id) ? { ...element, ...patch(element) } as El : element));
    });
    const { operations } = context({ elements: shown, patchLayerItems });
    const references = () => elements.filter((element) => element.type === "image" && element.fillReference).map(({ id }) => id);
    operations.handleLayerNavigatorAction({ type: "set-item-flag", id: "line", flag: "fillReference", value: true });
    expect(references()).toEqual(["line"]);
    expect(patchLayerItems).toHaveBeenCalledOnce();
    expect(elements[3]).toBe(shown[3]);
    operations.handleLayerNavigatorAction({ type: "set-item-flag", id: "folder-1", flag: "fillReference", value: false });
    expect(references()).toEqual(["folder-2"]);
  });
});

describe("레이어 패널의 그룹 명령", () => {
  it("폴더 합성을 현재 페이지에 적고, 마스터 편집 중이면 적지 않는다", () => {
    const { operations, updateActivePage } = context();
    operations.handleLayerNavigatorAction({ type: "set-group-composite", groupId: "shade", folderId: "folder", change: null });
    expect(updateActivePage).toHaveBeenCalledExactlyOnceWith({ groups: [createLayerGroup("shade", "그림자"), groups[1]] });
    const master = context({ masterEditMode: true });
    master.operations.handleLayerNavigatorAction({ type: "set-group-composite", groupId: "shade", folderId: "folder", change: null });
    expect(master.updateActivePage).not.toHaveBeenCalled();
  });

  it("한 장으로 구울 수 없어 새 그룹으로 묶은 레이어도 원래 폴더 안에 남긴다", async () => {
    const { operations, updateActivePage } = context();
    operations.handleLayerNavigatorAction({ type: "merge-selected", ids: ["paint", "line"] });
    await vi.waitFor(() => expect(updateActivePage).toHaveBeenCalled());
    const page = updateActivePage.mock.calls[0]?.[0];
    const bundle = page?.groups?.at(-1);
    expect(bundle?.compositePath).toEqual(groups[0]?.compositePath);
    expect(page?.elements?.map(({ groupId }) => groupId)).toEqual([bundle?.id, bundle?.id]);
  });
});
