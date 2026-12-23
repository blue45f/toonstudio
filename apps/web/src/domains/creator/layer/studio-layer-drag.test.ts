import { describe, expect, it } from "vitest";

import { createLayerGroup } from "./layers";

import {
  isStudioLayerClipToggleShortcut,
  resolveStudioLayerGroupDropIntent,
  resolveStudioLayerItemDropIntent,
  studioLayerDragSourceGroup,
  studioLayerDropIntentEqual,
  studioLayerDropSideFromPointer,
  studioLayerDropZoneFromPointer,
  studioLayerDropZoneFromRelativeY,
  studioLayerOrderShortcutDirection,
  type StudioLayerDragPayload,
} from "./studio-layer-drag";
import { applyStudioLayerClipDrop } from "./studio-layer-clip-drop";

const rootPayload: StudioLayerDragPayload = {
  kind: "items",
  ids: ["loose"],
  sourceGroupId: null,
  label: "loose",
};
const groupedPayload: StudioLayerDragPayload = {
  kind: "items",
  ids: ["child"],
  sourceGroupId: "source",
  label: "child",
};
const groupBlockPayload: StudioLayerDragPayload = {
  kind: "group",
  ids: ["g-1", "g-2"],
  groupId: "source",
  sourceGroupId: "source",
  label: "source group",
};

describe("studio layer drag intent", () => {
  it("classifies root, common-group, and mixed selections deterministically", () => {
    const items = [
      { id: "root" },
      { id: "a", groupId: "g" },
      { id: "b", groupId: "g" },
      { id: "c", groupId: "other" },
    ];
    expect(studioLayerDragSourceGroup(items, ["root"])).toBeNull();
    expect(studioLayerDragSourceGroup(items, ["a", "b"])).toBe("g");
    expect(studioLayerDragSourceGroup(items, ["a", "c"])).toBe("mixed");
  });

  it("maps the pointer half to front/back panel placement", () => {
    expect(studioLayerDropSideFromPointer(109, 100, 20)).toBe("front");
    expect(studioLayerDropSideFromPointer(111, 100, 20)).toBe("back");
  });

  it("partitions a layer row into top 30% before, middle 40% clip-to-target, and bottom 30% after", () => {
    expect(studioLayerDropZoneFromRelativeY(0)).toBe("before");
    expect(studioLayerDropZoneFromRelativeY(0.29)).toBe("before");
    expect(studioLayerDropZoneFromRelativeY(0.3)).toBe("clip-to-target");
    expect(studioLayerDropZoneFromRelativeY(0.5)).toBe("clip-to-target");
    expect(studioLayerDropZoneFromRelativeY(0.7)).toBe("clip-to-target");
    expect(studioLayerDropZoneFromRelativeY(0.71)).toBe("after");
    expect(studioLayerDropZoneFromRelativeY(1)).toBe("after");

    expect(studioLayerDropZoneFromPointer(105, 100, 40)).toBe("before");
    expect(studioLayerDropZoneFromPointer(120, 100, 40)).toBe("clip-to-target");
    expect(studioLayerDropZoneFromPointer(135, 100, 40)).toBe("after");
  });

  it("resolves item drops as root reorder, group-local reorder, cross-group move, or detach", () => {
    expect(
      resolveStudioLayerItemDropIntent({
        payload: rootPayload,
        targetKey: "root-target",
        targetId: "target",
        targetGroupId: null,
        side: "front",
      })
    ).toMatchObject({ kind: "around", mode: "units", side: "front" });

    expect(
      resolveStudioLayerItemDropIntent({
        payload: { ...groupedPayload, sourceGroupId: "target" },
        targetKey: "same-group",
        targetId: "sibling",
        targetGroupId: "target",
        side: "back",
      })
    ).toMatchObject({ kind: "around", mode: "within-group", groupId: "target" });

    expect(
      resolveStudioLayerItemDropIntent({
        payload: groupedPayload,
        targetKey: "other-group",
        targetId: "other-child",
        targetGroupId: "target",
        side: "front",
      })
    ).toMatchObject({ kind: "around", mode: "into-group", groupId: "target" });

    expect(
      resolveStudioLayerItemDropIntent({
        payload: groupedPayload,
        targetKey: "root",
        targetId: "loose-target",
        targetGroupId: null,
        side: "back",
      })
    ).toMatchObject({ kind: "around", mode: "to-root" });
  });

  it("resolves middle 40% of a target layer row as clip-to-target and falls back cleanly for unsupported targets", () => {
    expect(
      resolveStudioLayerItemDropIntent({
        payload: rootPayload,
        targetKey: "item:base",
        targetId: "base",
        targetGroupId: null,
        side: "front",
        relativeY: 0.5,
      })
    ).toEqual({
      kind: "clip-to-target",
      targetKey: "item:base",
      targetId: "base",
      targetGroupId: null,
    });

    expect(
      resolveStudioLayerItemDropIntent({
        payload: rootPayload,
        targetKey: "item:base",
        targetId: "base",
        targetGroupId: "char-group",
        side: "back",
        relativeY: 0.15,
      })
    ).toMatchObject({ kind: "around", mode: "into-group", side: "front", groupId: "char-group" });

    expect(
      resolveStudioLayerItemDropIntent({
        payload: rootPayload,
        targetKey: "item:base",
        targetId: "base",
        targetGroupId: null,
        side: "front",
        relativeY: 0.85,
      })
    ).toMatchObject({ kind: "around", mode: "units", side: "back" });

    // 프레임 레이어 등 클리핑 불가 대상이거나 그룹 블록 드래그 중에는 일반 순서 드롭으로 폴백한다.
    expect(
      resolveStudioLayerItemDropIntent({
        payload: rootPayload,
        targetKey: "item:frame",
        targetId: "frame-1",
        targetGroupId: null,
        side: "front",
        relativeY: 0.45,
        canClipToTarget: false,
      })
    ).toMatchObject({ kind: "around", mode: "units", side: "front" });

    expect(
      resolveStudioLayerItemDropIntent({
        payload: groupBlockPayload,
        targetKey: "item:base",
        targetId: "base",
        targetGroupId: null,
        side: "back",
        relativeY: 0.55,
      })
    ).toMatchObject({ kind: "around", mode: "units", side: "back" });
  });

  it("uses a group-row center as an explicit membership target and its edges as root order", () => {
    expect(
      resolveStudioLayerGroupDropIntent({
        payload: rootPayload,
        targetKey: "group:g",
        targetGroupId: "g",
        targetId: "g-front",
        relativeY: 0.5,
      })
    ).toEqual({ kind: "into-group", targetKey: "group:g", groupId: "g" });

    expect(
      resolveStudioLayerGroupDropIntent({
        payload: groupedPayload,
        targetKey: "group:g",
        targetGroupId: "g",
        targetId: "g-front",
        relativeY: 0.05,
      })
    ).toMatchObject({ kind: "around", mode: "to-root", side: "front" });

    expect(
      resolveStudioLayerGroupDropIntent({
        payload: rootPayload,
        targetKey: "group:empty",
        targetGroupId: "empty",
        targetId: null,
        relativeY: 0.5,
      })
    ).toEqual({ kind: "into-group", targetKey: "group:empty", groupId: "empty" });
  });

  it("rejects self targets and compares intents without allocations", () => {
    expect(
      resolveStudioLayerItemDropIntent({
        payload: rootPayload,
        targetKey: "self",
        targetId: "loose",
        targetGroupId: null,
        side: "front",
      })
    ).toBeNull();

    const first = {
      kind: "around" as const,
      mode: "units" as const,
      targetKey: "target",
      targetId: "target",
      side: "front" as const,
    };
    expect(studioLayerDropIntentEqual(first, { ...first })).toBe(true);
    expect(studioLayerDropIntentEqual(first, { ...first, side: "back" })).toBe(false);

    const clip = {
      kind: "clip-to-target" as const,
      targetKey: "item:base",
      targetId: "base",
      targetGroupId: null,
    };
    expect(studioLayerDropIntentEqual(clip, { ...clip })).toBe(true);
    expect(studioLayerDropIntentEqual(clip, { ...clip, targetId: "other" })).toBe(false);
    expect(studioLayerDropIntentEqual(clip, first)).toBe(false);
  });

  it("recognizes keyboard reorder (Alt+ArrowUp/Down) and clip toggle (Ctrl/Cmd+Alt+G) shortcuts", () => {
    const baseEvent = { key: "", code: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
    expect(studioLayerOrderShortcutDirection({ ...baseEvent, key: "ArrowUp", altKey: true })).toBe("forward");
    expect(studioLayerOrderShortcutDirection({ ...baseEvent, key: "ArrowDown", altKey: true })).toBe("backward");
    expect(studioLayerOrderShortcutDirection({ ...baseEvent, key: "ArrowUp", altKey: true, shiftKey: true })).toBe("front");
    expect(studioLayerOrderShortcutDirection({ ...baseEvent, key: "ArrowDown", altKey: true, shiftKey: true })).toBe("back");

    expect(isStudioLayerClipToggleShortcut({ ...baseEvent, key: "g", code: "KeyG", metaKey: true, altKey: true })).toBe(true);
    expect(isStudioLayerClipToggleShortcut({ ...baseEvent, key: "G", code: "KeyG", ctrlKey: true, altKey: true })).toBe(true);
    expect(isStudioLayerClipToggleShortcut({ ...baseEvent, key: "g", code: "KeyG", metaKey: true, altKey: false })).toBe(false);
    expect(isStudioLayerClipToggleShortcut({ ...baseEvent, key: "g", code: "KeyG", metaKey: true, altKey: true, shiftKey: true })).toBe(false);
  });

  it("applies clip-to-target drops atomically while respecting group boundaries and frame exclusions", () => {
    const group = createLayerGroup("g1", "캐릭터");
    const items = [
      { id: "bg", type: "image" },
      { id: "base", type: "image", groupId: "g1" },
      { id: "line", type: "draw", groupId: "g1" },
      { id: "shadow", type: "draw" },
      { id: "frame", type: "frame" },
    ];

    // 루트 레이어(shadow)를 그룹 안 base 위로 클리핑 드롭 → g1 소속 + base 바로 위 + clipBelow: true
    const clippedIntoGroup = applyStudioLayerClipDrop(items, [group], ["shadow"], "base", "g1");
    expect(clippedIntoGroup.map((el) => el.id)).toEqual(["bg", "base", "shadow", "line", "frame"]);
    expect(clippedIntoGroup.find((el) => el.id === "shadow")).toMatchObject({ groupId: "g1", clipBelow: true });

    // 이미 바로 위에 클리핑되어 있으면 동일 참조를 반환한다.
    expect(applyStudioLayerClipDrop(clippedIntoGroup, [group], ["shadow"], "base", "g1")).toBe(clippedIntoGroup);

    // 그룹 안 레이어(line)를 루트 bg 위로 클리핑 드롭 → 그룹 해제 + bg 바로 위 + clipBelow: true
    const clippedToRoot = applyStudioLayerClipDrop(items, [group], ["line"], "bg", null);
    expect(clippedToRoot.map((el) => el.id)).toEqual(["bg", "line", "base", "shadow", "frame"]);
    expect(clippedToRoot.find((el) => el.id === "line")).toMatchObject({ groupId: undefined, clipBelow: true });

    // 프레임 레이어 대상 또는 프레임 소스는 변경하지 않는다.
    expect(applyStudioLayerClipDrop(items, [group], ["shadow"], "frame", null)).toBe(items);
    expect(applyStudioLayerClipDrop(items, [group], ["frame"], "bg", null)).toBe(items);
  });
});
