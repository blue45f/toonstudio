import { describe, expect, it, vi } from "vitest";
import { planLayerCompsBatchExport, type StudioLayerComp } from "./studio-layer-comps";
import { executeLayerCompsBatchExport } from "./studio-layer-comp-batch-export";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../studio-layers";

describe("executeLayerCompsBatchExport", () => {
  it("exports each saved layer comp and restores original visibility without polluting state", async () => {
    let currentEls: El[] = [
      { id: "line", type: "image", src: "a", x: 0, y: 0, width: 100, height: 100, rotation: 0, hidden: false },
      { id: "bubble", type: "bubble", variant: "speech", text: "안녕", x: 10, y: 10, width: 50, height: 30, fill: "#ffffff", textFill: "#111111", rotation: 0, hidden: false },
    ];
    let currentGroups: LayerGroup[] = [{ id: "g1", name: "배경", hidden: false }];
    const comps: StudioLayerComp[] = [
      {
        id: "clean",
        name: "클린본",
        createdAt: 1,
        layerStates: {
          line: { layerId: "line", visible: true, opacity: 1 },
          bubble: { layerId: "bubble", visible: false, opacity: 1 },
        },
        groupStates: { g1: { groupId: "g1", visible: true } },
      },
      {
        id: "night",
        name: "야간",
        createdAt: 2,
        layerStates: {
          line: { layerId: "line", visible: true, opacity: 0.7 },
          bubble: { layerId: "bubble", visible: true, opacity: 1 },
        },
        groupStates: { g1: { groupId: "g1", visible: false } },
      },
    ];
    const jobs = planLayerCompsBatchExport(comps, "ep01", "png");
    const capturedStates: boolean[] = [];
    const downloads = vi.fn();

    const result = await executeLayerCompsBatchExport({
      jobs,
      comps,
      elements: currentEls,
      groups: currentGroups,
      applySnapshotWithoutHistory: (els, groups) => {
        currentEls = els;
        currentGroups = groups;
      },
      captureStageDataUrl: () => {
        capturedStates.push(Boolean(currentEls.find((e) => e.id === "bubble")?.hidden));
        return `data:image/png;base64,${capturedStates.length}`;
      },
      triggerDownload: downloads,
      waitForPaint: async () => {},
    });

    expect(result.exportedCount).toBe(2);
    expect(capturedStates).toEqual([true, false]);
    expect(downloads).toHaveBeenCalledTimes(2);
    expect(downloads).toHaveBeenNthCalledWith(1, "ep01_클린본.png", "data:image/png;base64,1");
    expect(currentEls.find((e) => e.id === "bubble")?.hidden).toBe(false);
    expect(currentGroups[0]?.hidden).toBe(false);
  });
});
