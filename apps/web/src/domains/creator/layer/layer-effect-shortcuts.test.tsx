// @vitest-environment jsdom

/** 레이어 탭의 «레이어 효과 · 톤»에는 실제로 그리는 조절기만 있고, 다른 곳에 있는 효과로는 데려다주는지 지킨다. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioInspectorTabA11y } from "../inspector/inspector-tab-a11y";
import { requestStudioInspectorFocus, resetStudioInspectorFocusForTest, studioInspectorFocusSnapshot } from "../studio-inspector-focus";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT } from "../studio-inspector-layout";
import { StudioInspectorAsideShell } from "../StudioInspectorAsideShell";
import { StudioImageAdjustmentsPanel } from "../workspace/StudioImageAdjustmentsPanel";

import type { ReactNode } from "react";
import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { StudioLayerEffectShortcutTarget } from "./StudioLayerEffectShortcuts";

vi.mock("../StudioCommandSearchHost", () => ({ StudioCommandSearchHost: ({ trailing }: { trailing: ReactNode }) => <div>{trailing}</div> }));
vi.mock("../inspector/StudioInspectorNavigator", () => ({ StudioInspectorNavigator: () => null }));
vi.mock("../StudioInspectorCanvasControls", () => ({ StudioInspectorCanvasControls: () => null }));
vi.mock("../StudioInspectorUtilityPanels", () => ({
  StudioInspectorDisabledReasons: () => null, StudioInspectorPageGradeSurface: () => null, StudioInspectorPublishPanel: () => null,
}));
vi.mock("../studio-cuttoon-editor/StudioInspectorSceneEditActions", () => ({ StudioInspectorSceneEditActions: () => null }));
vi.mock("../color/StudioPinnedColorPanelSlot", () => ({ StudioPinnedColorPanelSlot: () => null }));
vi.mock("../workspace/StudioReferenceCanvasCard", () => ({ StudioReferenceCanvasCard: () => null }));
vi.mock("../workspace/StudioEditTargetSummary", () => ({ StudioEditTargetSummary: () => null }));
vi.mock("../canvas/StudioMinimapViewportBox", () => ({ StudioMinimapViewportBox: () => null }));
vi.mock("../studio-page-lazy-ui", () => ({ StudioLayerNavigator: () => null }));
vi.mock("./StudioLayerCompsPanel", () => ({ StudioLayerCompsPanel: () => null }));

type Picture = Extract<El, { type: "image" }>;
const PICTURE: Picture = { id: "picture", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 80, height: 60, rotation: 0 };

function openLayersTab(selected: El) {
  const allow = { disabled: false }, patchEl = vi.fn(), changeInspectorLayout = vi.fn();
  const model = {
    isMobile: false, mobileSheet: null, setMobileSheet: vi.fn(), mobileInspectorSnap: "medium", safeMobileKeyboardInset: 0,
    visibleRightPanelOpen: true, setRightPanelOpen: vi.fn(), rightResize: { width: 320 }, inspectorContentMode: "selection", selectedSupportsImageInspectorTabs: true,
    inspectorLayout: { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary: "layers" }, inspectorInteractionPolicy: { global: allow, page: allow, selection: allow, reasons: [] },
    propsSheetRef: { current: null }, elements: [selected], groups: [], marqueeIds: [selected.id], selected, selectedId: selected.id, canvasH: 1000, currentPageId: "page",
    withCanvasControlsGuard: () => () => {}, localHiddenElementIds: new Set<string>(), layerNavigatorItems: [], layerComps: [], studioComments: { threads: [] }, patchEl, changeInspectorLayout,
  } as unknown as StudioInspectorAsideModel;
  render(<StudioInspectorAsideShell model={model} tabA11y={createStudioInspectorTabA11y("shortcuts")}><p>도구</p></StudioInspectorAsideShell>);
  return { patchEl, changeInspectorLayout };
}

/** 이미지 속성의 «빠른 수정»을 열고, 가리킨 구역과 그 제목을 돌려준다. */
function openPictureSettings(target: StudioLayerEffectShortcutTarget) {
  render(
    <StudioImageAdjustmentsPanel
      selected={PICTURE} onPatch={vi.fn()} filterClipboard={null} onSetFilterClipboard={vi.fn()}
      effectFavoriteState={{ version: 1, favorites: [], recent: [] }} onToggleEffectFavorite={vi.fn()} onRememberEffectRecent={vi.fn()}
    />,
  );
  const section = document.querySelector<HTMLElement>(`[data-inspector-section="${target}"]`)!;
  return { section, heading: section.querySelector("button")! };
}

/** 처음 불러오는 모듈이 많아, 느린 기계에서도 흔들리지 않게 넉넉히 기다린다. */
const SOON = { timeout: 10_000 };
const DESTINATIONS: readonly { button: string; target: StudioLayerEffectShortcutTarget; controls: readonly string[] }[] = [
  { button: "레이어 스타일 열기", target: "image.layer-style", controls: ["드롭 섀도", "외곽 글로우 흰"] },
  { button: "스마트 필터 열기", target: "image.smart-filters", controls: ["엠보스"] },
];

beforeEach(() => {
  resetStudioInspectorFocusForTest();
  // jsdom에는 스크롤이 없다.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("레이어 탭의 레이어 효과", () => {
  it("저장만 되고 그리지 않던 효과를 더하는 단추가 없다", async () => {
    openLayersTab({ ...PICTURE, layerEffectsStack: { effects: [{ id: "old", kind: "glow", enabled: true }] } } as El);
    await screen.findByText("레이어 효과 · 톤", {}, SOON);
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const name of [/발광 효과 추가/u, /그림자 효과 추가/u, /부조 효과 추가/u, /테두리 효과 추가/u]) expect(screen.queryByRole("button", { name })).toBeNull();
    // 예전에 넣은 값이 남아 있어도 보이지 않는 효과를 켜져 있다고 세지 않는다.
    expect(document.querySelector('[data-studio-collapsed-badge="layer-effects"]')?.textContent).toBe("꺼짐");
  }, 30_000);

  it.each(DESTINATIONS)("$button 단추는 실제로 그리는 조절기로 데려간다", async ({ button, target, controls }) => {
    const { patchEl, changeInspectorLayout } = openLayersTab(PICTURE);
    fireEvent.click(await screen.findByRole("button", { name: button }, SOON));
    expect(changeInspectorLayout).toHaveBeenCalledWith(expect.objectContaining({ primary: "properties", image: "quick" }));
    await waitFor(() => expect(studioInspectorFocusSnapshot()?.target).toBe(target), SOON);
    expect(patchEl).not.toHaveBeenCalled();
    cleanup();

    // 이미지 속성이 늦게 열려도 요청을 받아 쓰고, 한 번만 쓴다.
    const { section, heading } = openPictureSettings(target);
    await waitFor(() => expect(studioInspectorFocusSnapshot()).toBeNull(), SOON);
    await waitFor(() => expect(document.activeElement).toBe(heading), SOON);
    // 안내한 효과가 그 구역에 정말 있어야 한다.
    for (const name of controls) expect(await within(section).findByRole("button", { name }, SOON)).toBeTruthy();
  }, 30_000);

  it.each(DESTINATIONS)("접어 둔 구역도 $button 단추가 부르면 펼쳐서 보인다", async ({ target }) => {
    const { section, heading } = openPictureSettings(target);
    fireEvent.click(heading);
    expect(heading.getAttribute("aria-expanded")).toBe("false");
    act(() => requestStudioInspectorFocus(target));
    expect(heading.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(heading), SOON);
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toContain(section);
  }, 30_000);
});
