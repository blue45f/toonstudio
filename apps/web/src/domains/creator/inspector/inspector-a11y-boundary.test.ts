import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STUDIO_INSPECTOR_ASIDE_SURFACE_FILES } from "../workspace/read-studio-inspector-aside-source";

const inspectorSources = [
  ...STUDIO_INSPECTOR_ASIDE_SURFACE_FILES.map((file) => ({
    file,
    source: readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
  })),
  {
    file: "StudioInspectorFocusSpeedFrameControls.tsx",
    source: readFileSync(
      new URL("../StudioInspectorFocusSpeedFrameControls.tsx", import.meta.url),
      "utf8"
    ),
  },
  {
    file: "StudioInspectorCanvasControls.tsx",
    source: readFileSync(
      new URL("../StudioInspectorCanvasControls.tsx", import.meta.url),
      "utf8"
    ),
  },
  {
    file: "StudioCanvasGridRow.tsx",
    source: readFileSync(new URL("./StudioCanvasGridRow.tsx", import.meta.url), "utf8"),
  },
  {
    file: "StudioTextAlignButtons.tsx",
    source: readFileSync(new URL("../lettering/StudioTextAlignButtons.tsx", import.meta.url), "utf8"),
  },
  {
    file: "StudioBalancedLinesSwitch.tsx",
    source: readFileSync(new URL("../lettering/StudioBalancedLinesSwitch.tsx", import.meta.url), "utf8"),
  },
  {
    file: "StudioPercentGuideControls.tsx",
    source: readFileSync(
      new URL("../StudioPercentGuideControls.tsx", import.meta.url),
      "utf8"
    ),
  },
  {
    file: "StudioInspectorBubbleAppearanceControls.tsx",
    source: readFileSync(
      new URL("../StudioInspectorBubbleAppearanceControls.tsx", import.meta.url),
      "utf8"
    ),
  },
  {
    file: "StudioInspectorBubbleShadowControls.tsx",
    source: readFileSync(
      new URL("../StudioInspectorBubbleShadowControls.tsx", import.meta.url),
      "utf8"
    ),
  },
  {
    file: "StudioInspectorSelectionStrokeControls.tsx",
    source: readFileSync(
      new URL("../StudioInspectorSelectionStrokeControls.tsx", import.meta.url),
      "utf8"
    ),
  },
  {
    file: "StudioAutolayoutDesignPanel.tsx",
    source: readFileSync(new URL("../StudioAutolayoutDesignPanel.tsx", import.meta.url), "utf8"),
  },
] as const;
const inspectorSource = inspectorSources.map(({ source }) => source).join("\n");
const selectionStrokeSource = readFileSync(
  new URL("../StudioInspectorSelectionStrokeControls.tsx", import.meta.url),
  "utf8",
);
const shapeSource = readFileSync(
  new URL("../StudioInspectorShapeSection.tsx", import.meta.url),
  "utf8",
);
const colorFieldSource = readFileSync(
  new URL("../color/StudioColorField.tsx", import.meta.url),
  "utf8",
);
const lazyColorPopoverSource = readFileSync(
  new URL("../workspace/StudioLazyColorPopover.tsx", import.meta.url),
  "utf8",
);
const colorTriggerSource = readFileSync(
  new URL("../color/StudioColorTrigger.tsx", import.meta.url),
  "utf8",
);

describe("Studio inspector accessibility boundary", () => {
  it("keeps inspector-only form controls explicitly named", () => {
    expect(inspectorSource).toContain('t("studio.canvas.guideLabel")');
    expect(inspectorSource).toContain('t("studio.canvas.guidesPosition")');
    expect(inspectorSource).toContain("#${index + 1}");
    expect(selectionStrokeSource).toContain('label={bt("선 색상"');
    expect(shapeSource).toContain('label={bt("채우기 색상"');
    expect(colorFieldSource).toContain("label={label}");
    expect(lazyColorPopoverSource).toContain("label={label}");
    expect(colorTriggerSource).toContain("aria-label={label}");
    expect(inspectorSource).toContain('aria-label={bt("말풍선 배경 투명"');
    expect(inspectorSource).toContain('aria-label={bt("말풍선 테두리 직접 설정"');
    expect(inspectorSource).toContain('aria-label={bt("말풍선 그림자 사용"');
    expect(inspectorSource).toContain('aria-label={bt("글자 외곽선 사용"');
    expect(inspectorSource).toContain('aria-label={bt("글자 그림자 사용"');
    expect(inspectorSource).toContain('aria-label={bt("패널 테두리 직접 설정"');
  });

  it("exposes exclusive text alignment and text fill choices as pressed-state buttons", () => {
    const alignSource = inspectorSources.find(
      ({ file }) => file === "StudioTextAlignButtons.tsx",
    )?.source;
    const shapeSource = inspectorSources.find(
      ({ file }) => file === "StudioInspectorShapeSection.tsx",
    )?.source;

    expect(alignSource).toContain("aria-pressed={drawn === side}");
    expect(shapeSource).toContain(
      'aria-pressed={(selected.fillType ?? "solid") === mode.v}',
    );
  });

  it("never removes the native outline without a focus-visible replacement", () => {
    const violations = inspectorSources.flatMap(({ file, source }) =>
      source
        .split("\n")
        .map((line, index) => ({ line, number: index + 1 }))
        .filter(
          ({ line }) => line.includes("outline-none") && !line.includes("focus-visible:outline")
        )
        .map(({ number }) => `${file}:${number}`)
    );

    expect(violations).toEqual([]);
    expect(inspectorSource.match(/focus-visible:outline-accent/g)?.length ?? 0).toBeGreaterThanOrEqual(10);
  });
});
