import { describe, expect, it } from "vitest";

import { studioLayerReorderBlockedMessage, studioLayerReorderEdges, studioLayerReorderWouldMove } from "./studio-layer-reorder-edges";

// 문서 순서(zIndex 작을수록 아래): bg(밖) < [g: color < flat < ink] < talk(밖)
const ITEMS = [
  { id: "talk", zIndex: 4 },
  { id: "ink", zIndex: 3, groupId: "g" },
  { id: "flat", zIndex: 2, groupId: "g" },
  { id: "color", zIndex: 1, groupId: "g" },
  { id: "bg", zIndex: 0 },
];

describe("studioLayerReorderEdges", () => {
  it("judges a group child by its place inside the group", () => {
    expect(studioLayerReorderEdges(ITEMS, ["ink"], "item")).toEqual({ top: true, bottom: false, scope: "group" });
    expect(studioLayerReorderEdges(ITEMS, ["flat"], "item")).toEqual({ top: false, bottom: false, scope: "group" });
    expect(studioLayerReorderEdges(ITEMS, ["color"], "item")).toEqual({ top: false, bottom: true, scope: "group" });
  });

  it("lets an ungrouped layer cross a whole group block", () => {
    expect(studioLayerReorderEdges(ITEMS, ["bg"], "item")).toEqual({ top: false, bottom: true, scope: "all" });
    expect(studioLayerReorderEdges(ITEMS, ["talk"], "item")).toEqual({ top: true, bottom: false, scope: "all" });
  });

  it("uses the selection unit move for several layers", () => {
    expect(studioLayerReorderWouldMove(ITEMS, ["ink", "flat", "color"], "forward", "selection")).toBe(true);
    expect(studioLayerReorderEdges(ITEMS, ["talk", "ink"], "selection")).toMatchObject({ top: true, bottom: false });
    expect(studioLayerReorderEdges(ITEMS, ["bg", "color"], "selection")).toMatchObject({ top: false, bottom: true });
  });

  it("gives the real reason only when nothing would move", () => {
    expect(studioLayerReorderBlockedMessage(ITEMS, ["flat"], "forward", "item")).toBeNull();
    expect(studioLayerReorderBlockedMessage(ITEMS, ["ink"], "forward", "item")).toBe("이미 그룹 맨 위예요");
    expect(studioLayerReorderBlockedMessage(ITEMS, ["bg"], "backward", "item")).toBe("이미 맨 아래예요");
    expect(studioLayerReorderBlockedMessage(ITEMS, ["talk"], "front", "selection")).toBe("이미 맨 위예요");
  });
});
