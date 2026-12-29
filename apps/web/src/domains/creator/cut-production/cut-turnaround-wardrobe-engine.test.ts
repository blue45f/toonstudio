import { describe, expect, it } from "vitest";

import { CUT_PSD_FOLDERS } from "./cut-production-types";
import {
  auditWardrobeConsistency,
  buildFourViewTurnaroundSheet,
  CUT_WARDROBE_TEMPLATE_IDS,
  CUT_WARDROBE_TEMPLATE_LABELS,
} from "./cut-turnaround-wardrobe-engine";

function cellOpaqueCount(
  data: Uint8ClampedArray,
  sheetW: number,
  xStart: number,
  cellW: number,
  height: number,
): number {
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = xStart; x < xStart + cellW; x += 1) {
      if (data[(y * sheetW + x) * 4 + 3]! > 0) count += 1;
    }
  }
  return count;
}

describe("cut-turnaround-wardrobe-engine", () => {
  it("복장 템플릿 4종 라벨이 모두 정의되어 있다", () => {
    expect(CUT_WARDROBE_TEMPLATE_IDS).toHaveLength(4);
    for (const id of CUT_WARDROBE_TEMPLATE_IDS) {
      expect(CUT_WARDROBE_TEMPLATE_LABELS[id].length).toBeGreaterThan(0);
    }
  });

  it("4열 전신 턴어라운드 시트를 투명 RGBA 버퍼와 로컬 출처로 생성한다", () => {
    const res = buildFourViewTurnaroundSheet({
      width: 400,
      height: 280,
      templateId: "modern-coat",
      palette: { accent: "#CC5544" },
    });

    expect(res.sheetLayer.role).toBe("base-color");
    expect(res.sheetLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
    expect(res.sheetLayer.source.isServerAi).toBe(false);
    expect(res.sheetLayer.aiProvenance).toBeUndefined();

    expect(res.views.map((v) => v.viewId)).toEqual(["front", "three-quarter", "side", "back"]);
    expect(res.views.reduce((sum, v) => sum + v.width, 0)).toBe(400);
    for (const view of res.views) {
      expect(cellOpaqueCount(res.sheetLayer.rgba.data, 400, view.x, view.width, 280)).toBeGreaterThan(200);
    }
    expect(res.wardrobeChecklist.some((item) => item.expectedHex === "#CC5544")).toBe(true);
    expect(res.summaryKo.length).toBeGreaterThan(0);
  });

  it("일치하는 팔레트와 선 굵기는 100점을 기록하고 누락·편차는 감점과 수정안을 반환한다", () => {
    const sheet = buildFourViewTurnaroundSheet({
      width: 320,
      height: 224,
      templateId: "hunter-armor",
    });

    const exact = auditWardrobeConsistency({
      checklist: sheet.wardrobeChecklist,
      observedPaletteHexes: sheet.wardrobeChecklist.map((item) => item.expectedHex),
      observedLineWeightPx: 2.0,
      expectedLineWeightPx: 2.0,
    });
    expect(exact.score).toBe(100);
    expect(exact.matchedCount).toBe(sheet.wardrobeChecklist.length);
    expect(exact.missingItemsKo).toHaveLength(0);

    const drift = auditWardrobeConsistency({
      checklist: sheet.wardrobeChecklist,
      observedPaletteHexes: ["#FFFFFF", "#000000"],
      observedLineWeightPx: 4.5,
      expectedLineWeightPx: 1.8,
    });
    expect(drift.score).toBeLessThan(60);
    expect(drift.missingItemsKo.length).toBeGreaterThanOrEqual(3);
    expect(drift.fixSuggestionsKo.some((s) => s.includes("외곽선 굵기"))).toBe(true);
  });

  it("관찰 색상이 비어 있거나 잘못된 hex만 있을 때 안전하게 0점을 반환하고 크기 오류를 던진다", () => {
    const sheet = buildFourViewTurnaroundSheet({ templateId: "rofan-dress" });
    const empty = auditWardrobeConsistency({
      checklist: sheet.wardrobeChecklist,
      observedPaletteHexes: ["not-a-hex"],
    });
    expect(empty.score).toBe(0);
    expect(empty.matchedCount).toBe(0);
    expect(empty.missingItemsKo.length).toBeGreaterThan(0);

    expect(() => buildFourViewTurnaroundSheet({ width: 0, height: 100, templateId: "school-uniform" })).toThrow(
      RangeError,
    );
  });
});
