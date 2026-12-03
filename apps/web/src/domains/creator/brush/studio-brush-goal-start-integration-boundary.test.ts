import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./StudioBrushStudio.tsx", import.meta.url),
  "utf8",
);

describe("Brush Studio goal-start integration boundary", () => {
  it("renders the goal chooser between restore status and the mobile preview", () => {
    const restore = source.indexOf("{restoreAction}");
    const goals = source.indexOf("<StudioBrushGoalStart");
    // 미리보기 칸(aside)은 휴대폰에서 order-1로 분류 탭보다 먼저 보이고, 넓은 화면에서는 order-3으로 오른쪽에 붙는다.
    const mobilePreview = source.indexOf(
      '<aside className="order-1 shrink-0 border-b border-line p-2 sm:order-3',
    );
    const preview = source.indexOf("<StudioBrushDynamicsPreview {...liveTestPadProps} />", mobilePreview);

    expect(restore).toBeGreaterThan(-1);
    expect(goals).toBeGreaterThan(restore);
    expect(mobilePreview).toBeGreaterThan(goals);
    expect(preview).toBeGreaterThan(mobilePreview);
  });

  it("applies a valid canonical preset before opening its destination section", () => {
    const start = source.indexOf("<StudioBrushGoalStart");
    const goals = source.slice(start, start + 800);

    expect(start).toBeGreaterThan(-1);
    expect(goals).toContain("activePresetId={matchedPreset}");
    expect(goals).toContain("activeSection={category}");
    expect(goals).toContain("studioBrushDynamicsPresetSelectionSettings(presetId)");
    expect(goals).toContain("onOpenSection={(section) => setCategory(section)}");
  });
});
