// @vitest-environment jsdom
/** 설정 패널의 «사선·다각형 컷 나이프»에서 그은 선이 실제로 컷을 나누는 명령까지 이어지는지. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorSelectionSection } from "../StudioInspectorSelectionSection";

import type { StudioCutSplitRequest } from "../canvas/studio-cut-split";
import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { StudioInspectorTabA11y } from "./inspector-tab-a11y";

const CUT: El = { id: "cut", type: "frame", name: "골목", x: 40, y: 60, width: 400, height: 300 };

async function openKnife(splitCut: (request: StudioCutSplitRequest) => Promise<boolean>) {
  const known: Record<string, unknown> = {
    selected: CUT, elements: [CUT], groups: [], marqueeIds: [], recentColors: [], inspectorTransientOwners: [], patchEl: vi.fn(), splitCut,
    inspectorContentMode: "selection", currentPageId: "page-1", canvasW: 720, canvasH: 1080, panelGutter: 24, panelSplitRatio: 50,
    elementById: new Map([["cut", CUT]]), inspectorInteractionPolicy: { selection: { disabled: false }, page: { disabled: false } },
  };
  const model = new Proxy(known, { get: (target, name) => (name in target ? target[name as string] : undefined) });
  const { container } = render(<StudioInspectorSelectionSection model={model as unknown as StudioInspectorAsideModel} tabA11y={{} as StudioInspectorTabA11y} />);
  const section = container.querySelector<HTMLElement>('[data-inspector-section="element.cut-frame"]')!;
  // 한 번 편 구역은 다음에도 펴져 있다.
  if (section.dataset.inspectorSectionOpen !== "true") fireEvent.click(section.querySelector("button")!);
  const drawer = (await screen.findByText("사선·다각형 컷 나이프", undefined, { timeout: 15_000 })).closest("details")!;
  drawer.open = true;
  fireEvent(drawer, new Event("toggle"));
  const button = await screen.findByRole<HTMLButtonElement>("button", { name: "이 선으로 컷 나누기" }, { timeout: 15_000 });
  return { button, says: () => drawer.querySelector('[role="status"]')?.textContent ?? "" };
}

afterEach(cleanup);

describe("설정 패널의 사선 컷 나이프", () => {
  it("단추가 켜져 있고, 누르면 고른 각도로 나눈 두 모양으로 컷을 나눈다", async () => {
    const splitCut = vi.fn(async (_request: StudioCutSplitRequest) => true);
    const { button, says } = await openKnife(splitCut);
    expect(button.disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "0°" }));
    fireEvent.click(button);
    expect(splitCut).toHaveBeenCalledOnce();
    const [{ cutId, way }] = splitCut.mock.calls[0]!;
    expect(cutId).toBe("cut");
    if (way.kind !== "shapes") throw new Error(way.kind);
    expect(way.shapes).toMatchObject([{ x: 40, y: 60, width: 400, height: 138 }, { x: 40, y: 222, width: 400, height: 138 }]);
    await waitFor(() => expect(says()).toContain("컷을 나누었어요"));
  });

  it("나누지 못했으면 나누었다고 하지 않는다", async () => {
    const { button, says } = await openKnife(async () => false);
    fireEvent.click(button);
    await waitFor(() => expect(says()).toContain("나누지 못했어요"));
  });
});
