// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { createPropInstance } from "../../vrm/studio-vrm-props";
import { CHARACTER_SHAPER_EMPTY_SNAPSHOT } from "./character-binding-defaults";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { CHARACTER_SLOT_METAS } from "./character-sculpt-catalog";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";
import { StudioCharacterShaperDialog } from "./StudioCharacterSculptDialog";
import { CHARACTER_SHAPER_GESTURE_GUIDE_KEY } from "./useCharacterSculptGestureGuide";
import type { CharacterOutputHost, CharacterShaperBinding } from "./character-sculpt-ui-contract";

vi.mock("../../vrm/StudioVrmPoserViewport", () => ({ StudioVrmPoserViewport: () => <div data-testid="viewport" /> }));
vi.mock("./CharacterSculptOutputDock", () => ({ CharacterShaperOutputDock: () => null }));
vi.mock("./CharacterSculptLibrary", () => ({ CharacterShaperLibrary: () => <p>저장한 인물 목록</p> }));

beforeEach(() => { localStorage.removeItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.removeItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY);
});

function viewport(width: number, height: number, touch: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.split(",").some(part => {
      if (part.includes("orientation: portrait")) return touch && height >= width && width <= 1023;
      if (part.includes("pointer: coarse")) return touch && width >= 600 && width > height && height <= 500;
      const match = /\(min-width:\s*(\d+)px\)/u.exec(part);
      return match ? width >= Number(match[1]) : false;
    }),
    media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: () => false,
  }));
}

function dialog(changes: Partial<CharacterOutputHost> = {}) {
  const binding: CharacterShaperBinding = {
    catalog: { version: 1, slots: CHARACTER_SLOT_METAS, entries: [] },
    profile: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, status: "ready", modelId: "lead", modelName: "루미", propsReady: true },
    snapshot: CHARACTER_SHAPER_EMPTY_SNAPSHOT,
    recipe: createEmptyCharacterRecipe(), baselineRecipe: createEmptyCharacterRecipe(),
    history: { canUndo: false, canRedo: false, recentLabels: [], length: 0 },
    busyReason: null, handSide: "both", compareActive: false,
    evaluate: () => ({ status: "available", reason: null, missing: [] }),
    plan: vi.fn(), commit: vi.fn(), commitPreset: vi.fn(), clear: vi.fn(), remove: vi.fn(), setHandSide: vi.fn(),
    undo: vi.fn(), redo: vi.fn(), setCompareActive: vi.fn(), resetToBaseline: vi.fn(), commitFaceParams: vi.fn(),
    commitSemanticMorphs: vi.fn(), commitHairParams: vi.fn(), commitColor: vi.fn(),
  };
  const assets = { entries: [], busy: false, error: null, create: vi.fn(), select: vi.fn(), reload: vi.fn() };
  const change = vi.fn<NonNullable<CharacterOutputHost["changeHandItem"]>>().mockReturnValue("applied");
  const host: CharacterOutputHost = {
    ...poserTestHost({
      status: "ready", error: "", vrm: {}, activeModelId: "lead", activeCameraId: "front", turntable: false,
      libraryEntries: [{ id: "lead", name: "루미", source: "sample", thumbnail: null, createdAt: 0, updatedAt: 0 }],
      transparentBackground: true, lightingTone: "morning", texturePaintModeSelected: false, activePanelTab: "pose",
      activeCharacterSection: "forge", isCapturing: false, fullStateName: "", savedFullStates: {},
      dialogRef: { current: null }, closeButtonRef: { current: null }, dialogTitleId: "title", dialogDescriptionId: "desc",
      onClose: vi.fn(), setTurntable: vi.fn(), setActiveCameraId: vi.fn(), handleViewReset: vi.fn(),
      setTransparentBackground: vi.fn(), setLightingTone: vi.fn(), zoomViewport: vi.fn(), handlePanelTabChange: vi.fn(),
      handleCharacterSectionChange: vi.fn(), handleSampleLoad: vi.fn(), handleFileChange: vi.fn(),
      cancelActiveTexturePaintStroke: vi.fn(), cancelPendingPoseShare: vi.fn(),
    }),
    returningToStage: true, stageEditFocus: "hand-pose", vrmPropItems: [], changeHandItem: change, ...changes,
  };
  const show = (h: CharacterOutputHost) => <StudioCharacterShaperDialog h={h} binding={binding} assets={assets} />;
  const view = render(show(host));
  return { host, binding, change, assets, refresh: (next: Partial<CharacterOutputHost>) => view.rerender(show({ ...host, ...next })) };
}

const handTools = () => document.querySelector('[data-character-shaper-inspector-body="hand-pose"]');
const sheet = () => screen.getByRole("region", { name: "프리셋과 정밀 조절" }).getAttribute("data-character-shaper-sheet");
const tab = (name: string) => screen.getByRole("tab", { name });
const button = (name: string) => screen.getByRole("button", { name });

it.each([
  { width: 1440, height: 900, layout: "desktop" },
  { width: 1024, height: 800, layout: "tablet" },
  { width: 375, height: 812, layout: "mobile" },
  { width: 812, height: 375, layout: "mobile" },
])("$width × $height에서 구도와 자세를 건드리지 않고 손 소품부터 보여 준다", ({ width, height, layout }) => {
  viewport(width, height, layout === "mobile");
  const { host, change, binding } = dialog();
  expect(document.querySelector("[data-character-shaper-layout]")?.getAttribute("data-character-shaper-layout")).toBe(layout);
  expect(screen.getByTestId("viewport")).toBeTruthy();
  expect(handTools()).toBeTruthy();
  if (layout !== "tablet") expect(tab("정밀 조절").getAttribute("aria-selected")).toBe("true");
  if (layout === "mobile") {
    expect(sheet()).toBe("half");
    expect(button("정밀 조절 닫기")).toBeTruthy();
    expect(handTools()?.textContent).not.toContain("프리셋에서 카드를 고르면");
  }
  expect(document.querySelector("[data-character-gesture-guide]")).toBeNull();
  expect(host.handleViewReset).not.toHaveBeenCalled();
  expect(host.setActiveCameraId).not.toHaveBeenCalled();
  expect(binding.commit).not.toHaveBeenCalled();
  expect(binding.setHandSide).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  const phone = button("오른손 스마트폰 쥐기");
  const side = screen.getByText("어느 손에 적용할지");
  expect(phone.compareDocumentPosition(side) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(phone);
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith("right", "smartphone");
});

it("작은 화면에서 보관함을 닫으면 손 도구로 돌아오고, 이후 사용자가 고른 탭을 다시 덮지 않는다", () => {
  viewport(320, 568, true);
  const { assets, host, change, refresh } = dialog();
  const shortcut = screen.getByRole("button", { name: /캐릭터 라이브러리/ });
  fireEvent.click(shortcut);
  expect(sheet()).toBe("full");
  expect(screen.getByText("저장한 인물 목록")).toBeTruthy();
  fireEvent.click(shortcut);
  expect(sheet()).toBe("half");
  expect(tab("정밀 조절").getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(tab("정밀 조절"), { key: "ArrowLeft" });
  refresh({ isCapturing: true });
  expect(tab("프리셋").getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(tab("프리셋"), { key: "ArrowRight" });
  const pencil = button("왼손 연필 쥐기");
  expect(pencil.hasAttribute("disabled")).toBe(true);
  fireEvent.click(pencil);
  expect(change).not.toHaveBeenCalled();
  expect(assets.select).not.toHaveBeenCalled();
  refresh({ isCapturing: false });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(sheet()).toBe("collapsed");
  expect(host.onClose).not.toHaveBeenCalled();
});

it("모델 준비 후 기존에 쥔 소품을 표시하고 놓기 명령은 사용자 클릭 때만 보낸다", () => {
  viewport(375, 812, true);
  const { refresh, change } = dialog({ status: "loading" });
  expect(screen.queryByRole("button", { name: "오른손 소품 놓기" })).toBeNull();
  const phone = createPropInstance("smartphone", "held");
  if (!phone) throw new Error("스마트폰이 필요합니다.");
  refresh({ status: "ready", vrmPropItems: [phone] });
  expect(button("오른손 스마트폰 쥐기").getAttribute("aria-pressed")).toBe("true");
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(button("오른손 소품 놓기"));
  expect(change).toHaveBeenCalledWith("right", null);
});

it("소품 명령을 사용할 수 없을 때 편집 가능한 손 자세와 안내를 남긴다", () => {
  viewport(375, 812, true);
  dialog({ changeHandItem: undefined });
  expect(screen.queryByRole("button", { name: "오른손 스마트폰 쥐기" })).toBeNull();
  expect(screen.getByText("손 관절을 인식하고 편집할 수 있을 때 소품이 표시돼요.")).toBeTruthy();
  expect(screen.getByText("어느 손에 적용할지")).toBeTruthy();
});

it.each([{ returningToStage: true, stageEditFocus: undefined }, { returningToStage: false, stageEditFocus: "hand-pose" as const }])(
  "장면 복귀와 손 도구 요청이 모두 있어야 처음부터 시트를 펼친다 ($returningToStage)", options => {
    viewport(375, 812, true);
    dialog(options);
    expect(sheet()).toBe("collapsed");
    expect(tab("프리셋").getAttribute("aria-selected")).toBe("true");
    expect(handTools()).toBeNull();
  },
);
