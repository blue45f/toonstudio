// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorSelectionSection } from "../StudioInspectorSelectionSection";

import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { StudioInspectorTabA11y } from "./inspector-tab-a11y";

const CUT: El = { id: "cut", type: "frame", x: 0, y: 0, width: 100, height: 100 };

/** 고른 요소의 속성 패널. 클리핑 칸 밖의 모델은 비워 둔다. */
function renderPanel(selected: El) {
  const patchEl = vi.fn(() => true);
  const known: Record<string, unknown> = {
    selected, elements: [selected], groups: [], marqueeIds: [], recentColors: [], inspectorTransientOwners: [], patchEl,
    inspectorContentMode: "selection", currentPageId: "page-1", canvasW: 720, canvasH: 1080, panelGutter: 24, panelSplitRatio: 0.5,
    elementById: new Map([[selected.id, selected]]), inspectorInteractionPolicy: { selection: { disabled: false }, page: { disabled: false } },
  };
  const model = new Proxy(known, { get: (target, name) => (name in target ? target[name as string] : undefined) });
  render(<StudioInspectorSelectionSection model={model as unknown as StudioInspectorAsideModel} tabA11y={{} as StudioInspectorTabA11y} />);
  return patchEl;
}
const clipBox = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /아래 레이어에 클리핑/u });

afterEach(cleanup);

describe("속성 패널에서 고른 컷의 클리핑", () => {
  it("걸리지 않은 컷에는 걸 수 없다", () => {
    renderPanel(CUT);
    expect([clipBox().checked, clipBox().disabled]).toEqual([false, true]);
  });

  it("레이어 목록이나 가져오기로 이미 걸린 컷은 켜진 것으로 보이고 풀 수 있다", () => {
    const patchEl = renderPanel({ ...CUT, clipBelow: true });
    expect([clipBox().checked, clipBox().disabled]).toEqual([true, false]);
    fireEvent.click(clipBox());
    expect(patchEl).toHaveBeenCalledWith("cut", { clipBelow: false });
  });
});
