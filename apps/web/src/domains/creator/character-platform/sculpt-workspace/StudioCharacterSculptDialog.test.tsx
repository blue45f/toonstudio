// @vitest-environment jsdom

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { DirectionalLight, PerspectiveCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHARACTER_SHAPER_GESTURE_GUIDE_KEY } from "./useCharacterSculptGestureGuide";
import { StudioCharacterShaperDialog } from "./StudioCharacterSculptDialog";

import {
  CHARACTER_SLOT_KINDS, type CharacterApplyPlan, type CharacterCapabilityProfile, type CharacterHostSnapshot, type CharacterRecipe,
  type CharacterSlotAvailability, type CharacterSlotCatalog, type CharacterSlotEntry, type CharacterSlotMeta,
} from "./character-sculpt-contract";
import type { CharacterShaperBinding, CharacterShaperCommitResult, CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

import { getActiveModalStatusSlot } from "@/shared/lib/modal-status-slot";

vi.mock("../../vrm/StudioVrmPoserViewport", () => ({
  StudioVrmPoserViewport: ({ presentation, stillPreview }: { presentation?: string; stillPreview?: boolean }) =>
    <section data-testid="viewport" data-presentation={presentation} data-still-preview={stillPreview}>viewport</section>,
}));
vi.mock("./character-sculpt-preview", () => ({
  CharacterSlotPreview: ({ spec, title }: { spec: { kind: string }; title?: string }) => (
    <svg data-testid="preview" data-preview-kind={spec.kind} aria-hidden><title>{title}</title></svg>
  ),
}));
vi.mock("./character-sculpt-catalog", () => ({
  CHARACTER_GENRE_TAG_LABELS: {
    romance: "로맨스",
    school: "학원",
    action: "액션",
    fantasy: "판타지",
    modern: "현대",
    comedy: "코미디",
    noir: "누아르",
    medical: "메디컬",
    daily: "일상",
  },
  CHARACTER_POSE_GROUPS: [
    { id: "daily", label: "일상", orderBase: 100 },
    { id: "emotion", label: "감정", orderBase: 200 },
    { id: "action", label: "액션", orderBase: 300 },
    { id: "sitting", label: "앉기/눕기", orderBase: 400 },
    { id: "reaction", label: "리액션", orderBase: 500 },
  ],
}));
vi.mock("./character-sculpt-recipe", () => ({
  describeCharacterRecipe: () => ({ style: "7두신 · 보브 · 교복", lines: ["7두신", "보브"], changedSlots: [] }),
  diffCharacterRecipes: (left: CharacterRecipe, right: CharacterRecipe) =>
    (Object.keys(left.slots) as (keyof CharacterRecipe["slots"])[]).filter(
      (slot) => JSON.stringify(left.slots[slot]) !== JSON.stringify(right.slots[slot]),
    ),
}));
vi.mock("./CharacterSculptInspector", () => ({
  CharacterShaperInspector: ({ slot, hoveredEntryId }: CharacterShaperInspectorProps) =>
    <div data-testid="inspector" data-slot={slot} data-hovered={hoveredEntryId ?? ""} />,
}));
vi.mock("./CharacterCreationDrawer", () => ({
  CharacterCreationDrawer: ({ onCreated }: { onCreated: () => void }) => (
    <button type="button" onClick={onCreated}>생성 성공</button>
  ),
}));
vi.mock("./CharacterSculptReferenceDrawer", () => ({
  CharacterShaperReferenceDrawer: ({ mode, onClose }: { mode: string; onClose: () => void }) => (
    <div data-testid="drawer" data-mode={mode}>
      <button type="button" onClick={onClose}>
        드로어 닫기
      </button>
    </div>
  ),
}));
vi.mock("./CharacterSculptOutputDock", () => ({
  CharacterShaperOutputDock: ({
    onOpenDrawer,
    onTogglePaint,
    paintActive,
    compact,
  }: {
    onOpenDrawer: (mode: "reference") => void;
    onTogglePaint: () => void;
    paintActive: boolean;
    compact: boolean;
  }) => (
    <div data-testid="dock" data-compact={String(compact)}>
      <button type="button" onClick={() => onOpenDrawer("reference")}>
        참고 이미지 AI 추천
      </button>
      <button type="button" aria-pressed={paintActive} onClick={onTogglePaint}>
        표면 드로잉
      </button>
    </div>
  ),
}));
vi.mock("./CharacterSculptPaintHud", () => ({
  CharacterShaperPaintHud: ({ onExit }: { onExit: () => void }) => (
    <div data-testid="paint-hud">
      <button type="button" onClick={onExit}>
        드로잉 종료
      </button>
    </div>
  ),
}));

const SLOT_LABELS: Record<(typeof CHARACTER_SLOT_KINDS)[number], string> = {
  "face-shape": "얼굴형", eyes: "눈", irises: "눈동자", nose: "코", mouth: "입", ears: "귀",
  hair: "헤어", body: "체형", top: "상의", bottom: "하의", shoes: "신발", accessory: "액세서리",
  expression: "표정", pose: "포즈", "hand-pose": "손 포즈",
};

function slotMetas(): CharacterSlotMeta[] {
  return CHARACTER_SLOT_KINDS.map((id, index) => ({
    id,
    label: SLOT_LABELS[id],
    labelEn: id,
    hint: `${SLOT_LABELS[id]} 힌트`,
    group: index < 7 ? "identity" : index < 12 ? "figure" : "performance",
    icon: "Shapes",
    multi: id === "accessory",
  }));
}

function entry(overrides: Partial<CharacterSlotEntry> & { readonly id: string; readonly slot: CharacterSlotEntry["slot"] }): CharacterSlotEntry {
  return {
    label: overrides.id,
    hint: "한 줄 의도",
    tags: [],
    keywords: [],
    preview: { kind: "glyph", icon: "Eye", caption: "" },
    apply: { kind: "none" },
    requires: [],
    exportLayer: "none",
    license: "toonstudio-original",
    order: 0,
    ...overrides,
  };
}

const ENTRIES: CharacterSlotEntry[] = [
  entry({ id: "face-shape:balanced", slot: "face-shape", label: "균형", order: 0, featured: true }),
  entry({ id: "face-shape:egg", slot: "face-shape", label: "계란형", order: 1 }),
  entry({ id: "eyes:cat", slot: "eyes", label: "고양이 눈", hint: "치켜 올라간 눈꼬리", tags: ["romance"], keywords: ["cat"], order: 1 }),
  entry({ id: "eyes:round", slot: "eyes", label: "둥근 동안", hint: "크고 둥근 눈", tags: ["comedy"], order: 0 }),
  entry({ id: "eyes:far", slot: "eyes", label: "먼 눈", hint: "간격이 넓은 눈", tags: ["comedy"], order: 2 }),
  entry({ id: "hair:bob", slot: "hair", label: "보브", order: 0 }),
  entry({ id: "hair:long", slot: "hair", label: "롱 스트레이트", order: 1 }),
  entry({ id: "accessory:glasses", slot: "accessory", label: "안경", order: 0 }),
  entry({ id: "accessory:hat", slot: "accessory", label: "모자", order: 1 }),
  entry({ id: "hand-pose:peace", slot: "hand-pose", label: "브이", order: 0, apply: { kind: "hand-pose", poseType: "peace" } }),
  entry({ id: "expression:joy", slot: "expression", label: "기쁨", order: 0, featured: true }),
  entry({ id: "expression:sad", slot: "expression", label: "슬픔", order: 1 }),
  entry({ id: "pose:wave", slot: "pose", label: "손 흔들기", order: 100, featured: true }),
  entry({ id: "pose:run", slot: "pose", label: "달리기", order: 300 }),
];

const AVAILABILITY: Record<string, CharacterSlotAvailability> = {
  "eyes:far": { status: "unavailable", reason: "이 모델에는 눈 간격 shape key가 없어 적용할 수 없습니다.", missing: ["eyeSpacing"] },
  "eyes:cat": { status: "partial", reason: "눈 기울기 shape key가 없어 크기만 적용됩니다.", missing: ["eyeTilt"] },
};

function makeRecipe(slots: Partial<CharacterRecipe["slots"]> = {}): CharacterRecipe {
  const base = Object.fromEntries(CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : null]));
  return {
    version: 1,
    slots: { ...base, ...slots } as CharacterRecipe["slots"],
    colors: { skin: "#f5c6a0", hairBase: "#2b1d16", hairTip: null, iris: "#5a3a2a", top: null, bottom: null, shoes: null },
    handSide: "both",
  };
}

function cardPlan(item: CharacterSlotEntry, steps: CharacterApplyPlan["steps"] = []): CharacterApplyPlan {
  return { entryId: item.id, slot: item.slot, label: item.label, steps, availability: { status: "available", reason: null, missing: [] } };
}

function makeBinding(overrides: Partial<CharacterShaperBinding> = {}): CharacterShaperBinding {
  const catalog: CharacterSlotCatalog = { version: 1, slots: slotMetas(), entries: ENTRIES };
  const recipe = makeRecipe({ eyes: "eyes:round", accessory: ["accessory:glasses"] });
  const baselineRecipe = makeRecipe({ eyes: "eyes:cat" });
  const profile = { status: "ready", modelId: "lumi", modelName: "루미" } as unknown as CharacterCapabilityProfile;
  const binding: CharacterShaperBinding = {
    catalog,
    profile,
    snapshot: {} as CharacterHostSnapshot,
    recipe,
    baselineRecipe,
    history: { canUndo: true, canRedo: false, recentLabels: ["눈: 둥근 동안"], length: 1 },
    busyReason: null,
    handSide: "both",
    compareActive: false,
    evaluate: vi.fn((item: CharacterSlotEntry): CharacterSlotAvailability => AVAILABILITY[item.id] ?? { status: "available", reason: null, missing: [] }),
    plan: vi.fn(cardPlan),
    commitPreset: vi.fn(),
    commit: vi.fn((item: CharacterSlotEntry): CharacterShaperCommitResult => ({ ok: true, plan: cardPlan(item), reason: null })),
    clear: vi.fn(() => null),
    remove: vi.fn(() => null),
    setHandSide: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    setCompareActive: vi.fn(),
    resetToBaseline: vi.fn(),
    commitFaceParams: vi.fn(),
    commitSemanticMorphs: vi.fn(),
    commitHairParams: vi.fn(),
    commitColor: vi.fn(),
    ...overrides,
  };
  return binding;
}

function makeHost(overrides: Record<string, unknown> = {}): StudioVrmPoserHost {
  return poserTestHost({
    status: "ready",
    error: "",
    vrm: {},
    libraryEntries: [{ id: "lumi", name: "루미", source: "sample", thumbnail: null, createdAt: 0, updatedAt: 0 }],
    activeModelId: "lumi",
    activeCameraId: "front",
    turntable: false,
    transparentBackground: true,
    lightingTone: "morning",
    texturePaintModeSelected: false,
    activePanelTab: "pose",
    activeCharacterSection: "forge",
    isCapturing: false,
    fullStateName: "",
    savedFullStates: {},
    dialogRef: { current: null },
    closeButtonRef: { current: null },
    dialogTitleId: "shaper-title",
    dialogDescriptionId: "shaper-description",
    onClose: vi.fn(),
    setTurntable: vi.fn(),
    setActiveCameraId: vi.fn(),
    setTransparentBackground: vi.fn(),
    setLightingTone: vi.fn(),
    zoomViewport: vi.fn(),
    handleViewReset: vi.fn(),
    handlePanelTabChange: vi.fn(),
    handleCharacterSectionChange: vi.fn(),
    handleSampleLoad: vi.fn(),
    handleFileChange: vi.fn(),
    setFullStateName: vi.fn(),
    handleSaveFullLocal: vi.fn(),
    loadModelFromLibraryEntry: vi.fn(),
    cancelActiveTexturePaintStroke: vi.fn(),
    cancelPendingPoseShare: vi.fn(),
    ...overrides,
  });
}

function installMatchMedia(width: number, height = 900, coarse = false) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const matches = query.split(",").some((alternative) => {
      if (alternative.includes("orientation: portrait")) return coarse && height >= width && width <= 1023;
      if (alternative.includes("pointer: coarse")) return coarse && width >= 600 && width > height && height <= 500;
      const match = /\(min-width:\s*(\d+)px\)/u.exec(alternative);
      return match ? width >= Number(match[1]) : false;
    });
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
  });
}

/**
 * Mirrors the poser runtime: `texturePaintModeSelected` is derived from the active panel tab +
 * character section, which the tab/section handlers update on the next render.
 */
function HostHarness({ base, binding, onOpenAdvanced }: { base: StudioVrmPoserHost; binding: CharacterShaperBinding; onOpenAdvanced?: () => void }) {
  const [panel, setPanel] = useState<{ tab: typeof base.activePanelTab; section: typeof base.activeCharacterSection }>({ tab: "pose", section: "forge" });
  const h: StudioVrmPoserHost = {
    ...base,
    activePanelTab: panel.tab,
    activeCharacterSection: panel.section,
    texturePaintModeSelected: panel.tab === "character" && panel.section === "surface",
    handlePanelTabChange: (tab) => {
      base.handlePanelTabChange(tab);
      setPanel((current) => ({ ...current, tab }));
    },
    handleCharacterSectionChange: (section) => {
      base.handleCharacterSectionChange(section);
      setPanel((current) => ({ ...current, section }));
    },
  };
  return <StudioCharacterShaperDialog h={h} binding={binding} onOpenAdvanced={onOpenAdvanced} />;
}

function renderDialog(options: { width?: number; height?: number; coarse?: boolean; h?: StudioVrmPoserHost; binding?: CharacterShaperBinding; onOpenAdvanced?: () => void } = {}) {
  installMatchMedia(options.width ?? 1440, options.height, options.coarse);
  const h = options.h ?? makeHost();
  const binding = options.binding ?? makeBinding();
  const view = render(<HostHarness base={h} binding={binding} onOpenAdvanced={options.onOpenAdvanced} />);
  return { ...view, h, binding };
}

const dialogRoot = () => document.querySelector<HTMLElement>('[data-character-shaper="true"]');
/** 모바일 카테고리 줄(6개). 각 버튼은 카테고리의 첫 슬롯을 `data-character-slot`으로 가진다. */
const rail = () => screen.getByRole("toolbar", { name: "캐릭터 슬롯" });
const railButton = (slot: string) => {
  const button = rail().querySelector<HTMLButtonElement>(`[data-character-slot="${slot}"]`);
  if (!button) throw new Error(`rail button missing: ${slot}`);
  return button;
};
/** 선택한 카테고리의 세부 부위 탭(데스크톱·모바일 공통). */
const subslots = () => screen.getByRole("toolbar", { name: "세부 부위" });
const subslotButton = (slot: string) => {
  const button = subslots().querySelector<HTMLButtonElement>(`[data-character-slot="${slot}"]`);
  if (!button) throw new Error(`subslot button missing: ${slot}`);
  return button;
};
const categoryButton = (id: string) => {
  const button = document.querySelector<HTMLButtonElement>(`[data-character-category="${id}"]`);
  if (!button) throw new Error(`category button missing: ${id}`);
  return button;
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // 기존 흐름 테스트는 첫 사용 조작 안내를 이미 본 상태에서 시작한다(안내 자체는 아래에서 검증).
  localStorage.setItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY, "seen");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("StudioCharacterShaperDialog shell", () => {
  it.each([320, 1440])("%spx 머리글에 서비스 상태를 받아 하단 조작을 가리지 않고 닫을 때 반환한다", (width) => {
    const view = renderDialog({ width });
    const slot = document.querySelector('[data-character-shaper-header="true"] [data-modal-status-slot="true"]');
    expect(slot?.classList.contains("[&_button]:size-11")).toBe(true);
    expect(getActiveModalStatusSlot()).toBe(slot);
    expect(dialogRoot()?.contains(slot)).toBe(true);
    view.unmount();
    expect(getActiveModalStatusSlot()).toBeNull();
  });

  it.each([[768, 1024], [820, 1180]])("세로 터치 태블릿 %sx%s는 검사 패널이 카메라를 덮지 않는다", (width, height) => {
    const { h } = renderDialog({ width, height, coarse: true });
    expect(dialogRoot()?.getAttribute("data-character-shaper-layout")).toBe("mobile");
    expect(document.querySelector('[data-character-shaper-sheet="collapsed"]')).toBeTruthy();
    expect(document.querySelector('[data-character-shaper-inspector="slide-over"]')).toBeNull();
    expect(screen.getByTestId("dock").getAttribute("data-compact")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "전신" }));
    expect(h.setActiveCameraId).toHaveBeenCalledWith("fullBody");
  });

  it.each([320, 360, 375, 390, 412])("세로 %spx에서 필터를 접고 프리셋을 세 열로 연다", (width) => {
    renderDialog({ width, height: 800, coarse: true });
    fireEvent.click(screen.getByRole("tab", { name: "프리셋" }));
    expect(screen.getByRole("button", { name: /필터/u }).getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelectorAll('[data-character-phone-presets] [data-character-shaper-grid-columns="3"] [data-character-slot-card]')).toHaveLength(2);
  });

  it.each([[667, 375], [844, 390]])("터치 가로 %sx%s에서 도구를 옆에 열고 보기 조작까지 다시 접근한다", (width, height) => {
    const light = new DirectionalLight();
    const h = makeHost({ captureRef: { current: { scene: new Scene().add(light), camera: new PerspectiveCamera() } } });
    renderDialog({ width, height, coarse: true, h });
    const root = dialogRoot();
    const stage = document.querySelector('[data-character-shaper-stage="true"]');
    expect(root?.getAttribute("data-character-shaper-layout")).toBe("mobile");
    expect(root?.getAttribute("data-character-shaper-landscape")).toBe("true");
    expect(document.querySelector('[data-character-shaper-sheet="collapsed"]')).toBeTruthy();
    expect(screen.getByTestId("dock").getAttribute("data-compact")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "편집 도구 펼치기" }));
    expect(document.querySelector('[data-character-shaper-mobile-body]')?.getAttribute("data-tools-open")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "보기" }));
    const tools = screen.getByRole("tabpanel", { name: "보기" });
    expect(tools.contains(screen.getByRole("group", { name: "카메라 프리셋" }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "전신" }));
    expect(h.setActiveCameraId).toHaveBeenCalledWith("fullBody");
    expect(tools.contains(screen.getByRole("button", { name: "확대" }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "정면 조명 고정" }));
    fireEvent.keyDown(screen.getByRole("tab", { name: "보기" }), { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "프리셋" }));
    expect(light.position.x).toBeCloseTo(0.25);
    fireEvent.click(screen.getByRole("tab", { name: "보기" }));
    expect(screen.getByRole("button", { name: "정면 조명 고정" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "모델 크게 보기" }));
    expect(document.querySelector('[data-character-shaper-mobile-body]')?.hasAttribute("data-tools-open")).toBe(false);
    expect(document.querySelector('[data-character-shaper-stage="true"]')).toBe(stage);
  });

  it("세로 휴대폰에서 키보드가 높이를 줄여도 우측 패널로 바뀌지 않는다", () => {
    renderDialog({ width: 390, height: 350, coarse: true });
    expect(dialogRoot()?.getAttribute("data-character-shaper-layout")).toBe("mobile");
    expect(dialogRoot()?.hasAttribute("data-character-shaper-landscape")).toBe(false);
    expect(screen.queryByRole("tab", { name: "보기" })).toBeNull();
  });

  it.each([[768, 1024, false, "tablet"], [1280, 800, false, "desktop"]] as const)("%sx%s의 기존 %s 입력 레이아웃을 보존한다", (width, height, coarse, expected) => {
    renderDialog({ width, height, coarse });
    expect(dialogRoot()?.getAttribute("data-character-shaper-layout")).toBe(expected);
    expect(dialogRoot()?.hasAttribute("data-character-shaper-landscape")).toBe(false);
  });

  it("모바일 드로잉은 시트를 가리고 캔버스 밖 HUD를 쓰며 종료 시 도구와 포커스를 복구한다", () => {
    const { h } = renderDialog({ width: 390, coarse: true });
    fireEvent.click(screen.getByRole("tab", { name: "프리셋" }));
    const opener = screen.getByRole("button", { name: "표면 드로잉" });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.queryByRole("toolbar", { name: "캐릭터 슬롯" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "프리셋" })).toBeNull();
    expect(screen.queryByRole("button", { name: "모델 크게 보기" })).toBeNull();
    const panel = screen.getByTestId("paint-hud").parentElement;
    expect(panel?.getAttribute("data-character-shaper-paint-panel")).toBe("true");
    expect(panel?.classList.contains("absolute")).toBe(false);
    expect(document.querySelector('[data-character-shaper-stage]')?.contains(panel)).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "드로잉 종료" }));
    fireEvent.click(screen.getByRole("button", { name: "드로잉 종료" }));
    expect(h.cancelActiveTexturePaintStroke).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("tab", { name: "프리셋" })).toBeTruthy();
    expect(document.querySelector('[data-character-shaper-sheet="half"]')).toBeTruthy();
    expect(document.activeElement).toBe(opener);
  });

  it("프리셋 키보드 포커스에서 드로잉으로 들어가면 Escape 한 번으로 원래 도구에 돌아온다", () => {
    const { h } = renderDialog({ width: 390 });
    fireEvent.click(screen.getByRole("tab", { name: "프리셋" }));
    const card = document.querySelector<HTMLElement>("[data-character-slot-card]");
    if (!card) throw new Error("프리셋 카드 누락");
    card.focus();
    fireEvent.keyDown(card, { key: "b" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "드로잉 종료" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("paint-hud")).toBeNull();
    expect(document.querySelector('[data-character-shaper-sheet="half"]')).toBeTruthy();
    expect(document.activeElement).toBe(card);
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it("가로 보조 패널을 접으면 숨겨진 도구 대신 모델의 재열기 버튼으로 포커스를 돌린다", () => {
    renderDialog({ width: 844, height: 390, coarse: true });
    fireEvent.click(screen.getByRole("button", { name: "편집 도구 펼치기" }));
    const close = screen.getByRole("button", { name: "접기" });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "편집 도구 펼치기" }));
  });

  it("모바일은 모델부터 보여주고 현재 슬롯을 눌러도 도구를 열 수 있다", () => {
    renderDialog({ width: 390 });
    const viewport = document.querySelector('[data-character-shaper-stage="true"]');
    expect(document.querySelector('[data-character-shaper-sheet="collapsed"]')).toBeTruthy();
    fireEvent.click(railButton("face-shape"));
    expect(document.querySelector('[data-character-shaper-sheet="half"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "모델 크게 보기" }));
    expect(document.querySelector('[data-character-shaper-sheet="collapsed"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "편집 도구 펼치기" }));
    expect(document.querySelector('[data-character-shaper-sheet="half"]')).toBeTruthy();
    expect(document.querySelector('[data-character-shaper-stage="true"]')).toBe(viewport);
  });

  it("접힌 모바일 시트의 정밀 조절 탭을 누르면 편집 도구가 열린다", () => {
    renderDialog({ width: 390 });
    const tab = screen.getByRole("tab", { name: "정밀 조절" });
    fireEvent.click(tab);
    expect(document.querySelector('[data-character-shaper-sheet="half"]')).toBeTruthy();
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByTestId("character-shaper-change-feedback")).toBeNull();
    tab.focus();
    fireEvent.keyDown(tab, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "프리셋" }));
  });

  it.each([320, 390, 1024, 1440])("화면 너비 %s에서 카메라 도구 공간을 뷰포트 바깥에 예약한다", (width) => {
    const { h } = renderDialog({ width });
    const viewport = document.querySelector<HTMLElement>('[data-character-shaper-viewport="true"]')!;
    const cameraBar = document.querySelector<HTMLElement>('[data-character-shaper-camera-bar="true"]')!;
    const presets = screen.getByRole("group", { name: "카메라 프리셋" });
    const inspection = screen.getByRole("combobox", { name: "부위·방향 확대 검사" });
    expect(cameraBar).not.toBeNull();
    expect(document.querySelectorAll('[data-character-shaper-camera-bar="true"]')).toHaveLength(1);
    expect(cameraBar.parentElement).toBe(viewport.parentElement);
    expect(cameraBar.nextElementSibling).toBe(viewport);
    expect(cameraBar.contains(presets)).toBe(true);
    expect(cameraBar.contains(inspection)).toBe(true);
    expect(viewport.contains(presets)).toBe(false);
    expect(viewport.contains(inspection)).toBe(false);
    expect(cameraBar.classList.contains("absolute")).toBe(false);
    expect(viewport.classList.contains("flex-1")).toBe(true);
    expect(presets.querySelectorAll("button")).toHaveLength(5);
    for (const button of presets.querySelectorAll("button")) expect(button.classList.contains("min-h-11")).toBe(true);
    expect(inspection.classList.contains("min-h-11")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "전신" }));
    expect(h.setActiveCameraId).toHaveBeenCalledWith("fullBody");
    fireEvent.change(inspection, { target: { value: "inspectFeet" } });
    expect(h.setActiveCameraId).toHaveBeenCalledWith("inspectFeet");
    expect(screen.getAllByRole("button", { name: /^확대$/ })).toHaveLength(1);
  });

  it.each([
    ["groom-preview/panel/1", null, true],
    ["groom-preview/panel/2", "헤어를 만드는 중", false],
    ["hair:bob", null, false],
    ["eyes:romance-sparkle", null, false],
  ] as const)("헤어 가이드가 준비된 경우에만 미리보기 중 정지 화면을 정밀하게 그린다 (%s)", (previewEntryId, busyReason, refine) => {
    renderDialog({ width: 375, binding: makeBinding({ previewEntryId, busyReason }) });
    expect(screen.getByTestId("viewport").dataset.stillPreview).toBe(String(refine));
  });

  it.each([390, 1440])("얼굴·헤어·손 슬롯을 열면 %spx에서도 원하는 부위만 한 번에 확대한다", (width) => {
    const { h } = renderDialog({ width });
    fireEvent.click(categoryButton("face"));
    fireEvent.click(subslotButton("eyes"));
    expect(h.setActiveCameraId).not.toHaveBeenCalled();
    const first = screen.getByRole("group", { name: "카메라 프리셋" }).querySelector("button")!;
    expect(first.textContent).toContain("얼굴");
    fireEvent.click(first);
    expect(h.setActiveCameraId).toHaveBeenLastCalledWith("closeup");
    fireEvent.click(categoryButton("hair"));
    expect(h.setActiveCameraId).toHaveBeenCalledTimes(1);
    for (const [name, id] of [["헤어 정면", "hairFront"], ["헤어 측면", "hairProfile"], ["헤어 후면", "hairBack"]]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(h.setActiveCameraId).toHaveBeenLastCalledWith(id);
    }
    fireEvent.click(categoryButton("pose"));
    fireEvent.click(subslotButton("hand-pose"));
    for (const [name, id] of [["왼손 확대", "inspectLeftHand"], ["오른손 확대", "inspectRightHand"]]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(h.setActiveCameraId).toHaveBeenLastCalledWith(id);
    }
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it("선택한 시점을 다시 누르면 자유 회전으로 바뀐 구도를 복구한다", () => {
    const { h } = renderDialog({ h: makeHost({ activeCameraId: "hairBack" }) });
    fireEvent.click(categoryButton("hair"));
    fireEvent.click(screen.getByRole("button", { name: "헤어 후면" }));
    expect(h.handleViewReset).toHaveBeenCalledOnce();
  });

  it("owns a single viewport chrome and routes contact inspection through the existing camera", () => {
    const { h } = renderDialog({ width: 390 });
    expect(screen.getByTestId("viewport").dataset).toMatchObject({ presentation: "shaper", stillPreview: "true" });
    const selector = screen.getByRole("combobox", { name: "부위·방향 확대 검사" });
    expect(selector.querySelectorAll("option")).toHaveLength(12);
    fireEvent.change(selector, { target: { value: "inspectRightHand" } });
    expect(h.setActiveCameraId).toHaveBeenCalledWith("inspectRightHand");
    expect(h.handleViewReset).not.toHaveBeenCalled();
    expect(h.onClose).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: /^확대$/ })).toHaveLength(1);
  });
  it.each([
    { isCapturing: true }, { isThumbnailCapturing: true }, { isSharingPose: true },
    { viewportCameraInteractionLocked: true }, { status: "loading" },
  ])("locks inspection and quick cameras while unavailable: %o", (state) => {
    renderDialog({ h: makeHost(state) });
    expect((screen.getByRole("combobox", { name: "부위·방향 확대 검사" }) as HTMLSelectElement).disabled).toBe(true);
    for (const button of screen.getByRole("group", { name: "카메라 프리셋" }).querySelectorAll("button")) expect(button.disabled).toBe(true);
  });
  it("announces the inspection choice without replacing the five quick camera buttons", () => {
    renderDialog({ h: makeHost({ activeCameraId: "inspectFeet" }) });
    expect((screen.getByRole("combobox", { name: "부위·방향 확대 검사" }) as HTMLSelectElement).value).toBe("inspectFeet");
    expect(screen.getByRole("group", { name: "카메라 프리셋" }).querySelectorAll("button")).toHaveLength(5);
  });

  it("renders a labelled modal dialog with the legacy tooling hook and the four desktop regions", () => {
    const { h } = renderDialog();
    const root = dialogRoot();
    expect(root).toBeTruthy();
    expect(root?.getAttribute("role")).toBe("dialog");
    expect(root?.getAttribute("aria-modal")).toBe("true");
    expect(root?.getAttribute("data-studio-vrm-dialog")).toBe("true");
    expect(root?.getAttribute("aria-labelledby")).toBe("shaper-title");
    expect(root?.getAttribute("data-character-shaper-layout")).toBe("desktop");
    expect((h.dialogRef as { current: HTMLElement | null }).current).toBe(root);
    expect((h.closeButtonRef as { current: HTMLElement | null }).current?.getAttribute("aria-label")).toBe("닫기");
    expect(screen.getByRole("heading", { name: "3D 캐릭터 작업실" })).toBeTruthy();
    // 15개 슬롯을 한 줄에 몰지 않고, 카테고리 6개 + 지금 카테고리(얼굴)의 세부 부위 7개만 보인다.
    expect(document.querySelectorAll("[data-character-category]")).toHaveLength(6);
    expect(subslots().querySelectorAll("[data-character-slot]")).toHaveLength(7);
    expect(screen.getByTestId("viewport")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "프리셋" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByTestId("inspector")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "정밀 조절" }));
    expect(screen.getByTestId("inspector").getAttribute("data-slot")).toBe("face-shape");
    expect(screen.getByRole("complementary", { name: "정밀 조절" })).toBeTruthy();
    expect(screen.getByTestId("dock").getAttribute("data-compact")).toBe("false");
    fireEvent.click(screen.getByRole("tab", { name: "프리셋" }));
    // 목록으로 돌아오면 선택한 부위가 유지된다.
    expect(document.querySelectorAll("[data-character-slot-card]")).toHaveLength(2);
    expect(screen.getByRole("group", { name: "카메라 프리셋" })).toBeTruthy();
  });

  it("switches categories, marks aria-current, and moves the shelf + inspector", () => {
    renderDialog();
    fireEvent.click(categoryButton("hair"));
    expect(categoryButton("hair").getAttribute("aria-current")).toBe("true");
    expect(categoryButton("face").getAttribute("aria-current")).toBeNull();
    // 헤어는 세부 부위가 하나라 부위 탭을 보여 주지 않는다.
    expect(screen.queryByRole("toolbar", { name: "세부 부위" })).toBeNull();
    const cards = Array.from(document.querySelectorAll("[data-character-slot-card]")).map((card) => card.getAttribute("data-character-slot-card"));
    expect(cards).toEqual(["hair:bob", "hair:long"]);
    fireEvent.click(screen.getByRole("tab", { name: "정밀 조절" }));
    expect(screen.getByTestId("inspector").getAttribute("data-slot")).toBe("hair");
    // 처음 상태와 달라진 부위는 카테고리와 부위 탭 모두에 표시된다.
    expect(categoryButton("face").textContent).toContain("변경됨");
    expect(categoryButton("hair").textContent).not.toContain("변경됨");
    fireEvent.click(categoryButton("face"));
    expect(subslotButton("eyes").textContent).toContain("변경됨");
    expect(subslotButton("nose").textContent).not.toContain("변경됨");
  });

  it("jumps sub-slots with digits and arrows while focus is inside the tabs", () => {
    renderDialog();
    const first = subslotButton("face-shape");
    first.focus();
    fireEvent.keyDown(first, { key: "3" });
    expect(subslotButton("irises").getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(subslotButton("irises"));
    fireEvent.keyDown(subslotButton("irises"), { key: "ArrowDown" });
    expect(subslotButton("nose").getAttribute("aria-current")).toBe("true");
    fireEvent.keyDown(subslotButton("nose"), { key: "End" });
    expect(subslotButton("expression").getAttribute("aria-current")).toBe("true");
    fireEvent.keyDown(subslotButton("expression"), { key: "Home" });
    expect(document.activeElement).toBe(subslotButton("face-shape"));
  });

  it("filters the shelf by query (debounced) and commits on click and Enter", () => {
    const { binding } = renderDialog();
    fireEvent.click(subslotButton("eyes"));
    expect(document.querySelectorAll("[data-character-slot-card]")).toHaveLength(3);
    const search = screen.getByRole("searchbox", { name: "눈 프리셋 검색" });
    fireEvent.change(search, { target: { value: "고양이" } });
    act(() => {
      vi.advanceTimersByTime(150);
    });
    const cards = document.querySelectorAll<HTMLElement>("[data-character-slot-card]");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.getAttribute("data-character-slot-card")).toBe("eyes:cat");
    fireEvent.click(cards[0]!);
    expect(binding.commit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(binding.commit).mock.calls[0]?.[0]?.id).toBe("eyes:cat");
    // Escape in a non-empty search clears it instead of closing anything.
    fireEvent.keyDown(search, { key: "Escape" });
    expect((search as HTMLInputElement).value).toBe("");
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(document.querySelectorAll("[data-character-slot-card]")).toHaveLength(3);
    const round = document.querySelector<HTMLElement>('[data-character-slot-card="eyes:round"]')!;
    round.focus();
    fireEvent.keyDown(round, { key: "Enter" });
    fireEvent.click(round);
    expect(binding.commit).toHaveBeenCalledTimes(2);
    expect(round.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps unavailable cards focusable but inert, with the reason exposed", () => {
    const { binding } = renderDialog();
    fireEvent.click(subslotButton("eyes"));
    const far = document.querySelector<HTMLElement>('[data-character-slot-card="eyes:far"]')!;
    expect(far.getAttribute("aria-disabled")).toBe("true");
    expect(far.getAttribute("tabindex")).toBe("-1");
    expect(far.textContent).toContain("적용 불가");
    expect(far.textContent).toContain("이 모델에는 눈 간격 shape key가 없어 적용할 수 없습니다.");
    expect(far.getAttribute("title")).toContain("눈 간격 shape key");
    fireEvent.click(far);
    expect(binding.commit).not.toHaveBeenCalled();
    const cat = document.querySelector<HTMLElement>('[data-character-slot-card="eyes:cat"]')!;
    expect(cat.textContent).toContain("일부 적용");
    expect(cat.getAttribute("aria-disabled")).toBeNull();
    // Roving focus: only the selected card is in the tab order; arrows move focus.
    const round = document.querySelector<HTMLElement>('[data-character-slot-card="eyes:round"]')!;
    expect(round.getAttribute("tabindex")).toBe("0");
    round.focus();
    fireEvent.keyDown(round, { key: "ArrowRight" });
    expect(document.activeElement).toBe(cat);
    fireEvent.keyDown(cat, { key: "ArrowDown" });
    expect(document.activeElement).toBe(far);
    fireEvent.keyDown(far, { key: "Home" });
    expect(document.activeElement).toBe(round);
  });

  it("routes ⌘Z / ⇧⌘Z to the Shaper history and leaves typing alone", () => {
    const { binding } = renderDialog();
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(binding.undo).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "z", metaKey: true, shiftKey: true });
    expect(binding.redo).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(binding.undo).toHaveBeenCalledTimes(2);
    const search = screen.getByRole("searchbox");
    fireEvent.keyDown(search, { key: "z", metaKey: true });
    expect(binding.undo).toHaveBeenCalledTimes(2);
  });

  it("closes the reference drawer before the dialog on Escape and returns focus to the dock button", () => {
    const { h } = renderDialog();
    const opener = screen.getByRole("button", { name: "참고 이미지 AI 추천" });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByTestId("drawer").getAttribute("data-mode")).toBe("reference");
    expect(screen.getByTestId("viewport").dataset.stillPreview).toBe("false");
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "참고 도구" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("drawer")).toBeNull();
    expect(h.onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(h.cancelActiveTexturePaintStroke).toHaveBeenCalled();
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });

  it("Esc 는 셰이퍼보다 원고 배경 패널을 먼저 닫고 여는 버튼으로 포커스를 돌려준다", () => {
    const { h } = renderDialog();
    const toggle = screen.getByRole("button", { name: "원고 배경" });
    fireEvent.click(toggle);
    const panel = screen.getByRole("region", { name: "원고 배경 맞춤" });
    within(panel).getByRole("button", { name: "선 긋기" }).focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "원고 배경 맞춤" })).toBeNull();
    expect(h.onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(toggle);
    // 연결 컷이 아니면 배경이 비어 있고, 레이어는 뷰포트 앞쪽 형제로 깔린다.
    const layer = document.querySelector("[data-character-backplate-layer]");
    expect(layer?.getAttribute("data-character-backplate-source")).toBe("none");
    expect(layer?.nextElementSibling?.getAttribute("data-testid")).toBe("viewport");
  });

  it("toggles 표면 드로잉 through the host tab/section handlers and restores on exit", () => {
    const { h } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "표면 드로잉" }));
    expect(h.handlePanelTabChange).toHaveBeenLastCalledWith("character");
    expect(h.handleCharacterSectionChange).toHaveBeenLastCalledWith("surface");
    expect(screen.getByTestId("paint-hud")).toBeTruthy();
    expect(dialogRoot()?.getAttribute("data-character-shaper-paint")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "드로잉 종료" }));
    expect(h.handlePanelTabChange).toHaveBeenLastCalledWith("pose");
    expect(screen.queryByTestId("paint-hud")).toBeNull();
    // B toggles paint, T toggles the turntable.
    fireEvent.keyDown(window, { key: "b" });
    expect(screen.getByTestId("paint-hud")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("paint-hud")).toBeNull();
    expect(h.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "t" });
    expect(h.setTurntable).toHaveBeenCalledTimes(1);
  });

  it("shows a skeleton while loading and an honest empty state with sample / upload actions", () => {
    const loading = renderDialog({ h: makeHost({ status: "loading", vrm: null }) });
    expect(screen.getByRole("status", { name: "프리셋 불러오는 중" })).toBeTruthy();
    expect(document.querySelectorAll("[data-character-slot-card]")).toHaveLength(0);
    loading.unmount();
    cleanup();
    const { h } = renderDialog({ h: makeHost({ status: "empty", vrm: null, activeModelId: null }) });
    fireEvent.click(screen.getByRole("button", { name: "샘플 캐릭터 불러오기" }));
    expect(h.handleSampleLoad).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "VRM 업로드" })).toBeTruthy();
    expect(screen.getByLabelText("VRM 파일 선택").getAttribute("accept")).toBe(".vrm");
  });

  it.each([
    ["left", "왼손 · 브이 적용됨"], ["right", "오른손 · 브이 적용됨"], ["both", "양손 · 브이 적용됨"], [null, "손 모양이 그대로예요."],
  ] as const)("양손 선택 중 실제로 바뀐 손만 알린다 (%s)", (side, notice) => {
    const binding = makeBinding({ commit: item => ({
      ok: true, reason: null, plan: cardPlan(item, side ? [{ kind: "hand-pose", poseType: "peace", side }] : []),
    }) });
    renderDialog({ binding });
    fireEvent.click(categoryButton("pose"));
    fireEvent.click(subslotButton("hand-pose"));
    fireEvent.click(document.querySelector<HTMLElement>('[data-character-slot-card="hand-pose:peace"]')!);
    expect(screen.getByTestId("character-shaper-change-feedback").textContent).toBe(notice);
    expect(binding.setHandSide).not.toHaveBeenCalled();
  });

  it("surfaces a refused commit and the busy reason without failing silently", () => {
    const binding = makeBinding({
      busyReason: "캡처가 끝난 뒤 바꿀 수 있습니다.",
      commit: vi.fn((item: CharacterSlotEntry): CharacterShaperCommitResult => ({
        ok: false,
        plan: cardPlan(item),
        reason: "캡처가 끝난 뒤 바꿀 수 있습니다.",
      })),
    });
    renderDialog({ binding });
    fireEvent.click(document.querySelector<HTMLElement>('[data-character-slot-card="face-shape:egg"]')!);
    expect(screen.getAllByRole("status").some((node) => node.textContent?.includes("캡처가 끝난 뒤"))).toBe(true);
  });

  it("휴대폰에서 인물 이름으로 라이브러리를 열고 부위 편집으로 돌아와도 캐릭터가 바뀌지 않는다", () => {
    installMatchMedia(320, 568, true);
    const binding = makeBinding();
    const select = vi.fn().mockResolvedValue(true);
    render(<StudioCharacterShaperDialog h={makeHost()} binding={binding}
      assets={{ entries: [], busy: false, error: null, create: vi.fn(), select, reload: vi.fn() }} />);
    const shortcut = screen.getByRole("button", { name: /캐릭터 라이브러리/ });
    const sheet = screen.getByRole("region", { name: "프리셋과 정밀 조절" });
    expect(shortcut.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(shortcut);
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("full");
    expect(shortcut.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(shortcut.getAttribute("aria-controls") ?? "");
    expect(panel?.querySelector("[data-character-shaper-search]")).toBeTruthy();
    fireEvent.click(shortcut);
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("collapsed");
    fireEvent.click(categoryButton("face"));
    fireEvent.click(shortcut);
    fireEvent.click(shortcut);
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("half");
    expect(sheet.querySelector('[data-character-slot="face-shape"]')?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "정밀 조절" }));
    fireEvent.click(shortcut);
    fireEvent.click(shortcut);
    expect(screen.getByRole("tab", { name: "정밀 조절" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(shortcut);
    expect(screen.getByRole("tab", { name: "프리셋" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(categoryButton("hair"));
    expect(shortcut.getAttribute("aria-expanded")).toBe("false");
    expect(select).not.toHaveBeenCalled();
    expect(binding.commit).not.toHaveBeenCalled();
    expect(binding.commitFaceParams).not.toHaveBeenCalled();
    expect(binding.commitHairParams).not.toHaveBeenCalled();
  });

  it("returns a successful mobile character creation to the viewport and restores focus", () => {
    installMatchMedia(320, 568, true);
    render(<StudioCharacterShaperDialog h={makeHost({ handleGeneratedVrmFile: vi.fn() })} binding={makeBinding()}
      assets={{ entries: [], busy: false, error: null, create: vi.fn(), select: vi.fn(), reload: vi.fn() }} />);
    fireEvent.click(screen.getByRole("button", { name: /캐릭터 라이브러리/ }));
    const sheet = screen.getByRole("region", { name: "프리셋과 정밀 조절" });
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 만들기" }));
    const drawer = screen.getByRole("region", { name: "캐릭터 만들기" });
    const success = within(drawer).getByRole("button", { name: "생성 성공" });
    success.focus();
    fireEvent.click(success);
    expect(screen.queryByRole("region", { name: "캐릭터 만들기" })).toBeNull();
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("collapsed");
    expect(document.activeElement).toBe(document.querySelector("[data-character-viewport-focus]"));
    expect(document.querySelector("[data-character-shaper-mobile-body]")?.hasAttribute("inert")).toBe(false);
  });

  it("stacks viewport, horizontal rail and the bottom sheet on mobile and collapses the sheet on Escape first", () => {
    const { h } = renderDialog({ width: 390 });
    expect(dialogRoot()?.getAttribute("data-character-shaper-layout")).toBe("mobile");
    expect(rail().getAttribute("aria-orientation")).toBe("horizontal");
    expect(screen.getByTestId("dock").getAttribute("data-compact")).toBe("true");
    const sheet = screen.getByRole("region", { name: "프리셋과 정밀 조절" });
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("collapsed");
    fireEvent.click(screen.getByRole("button", { name: "펼치기" }));
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("half");
    expect(screen.getByRole("tab", { name: "프리셋" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "정밀 조절" }));
    expect(screen.getByTestId("inspector")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(sheet.getAttribute("data-character-shaper-sheet")).toBe("collapsed");
    expect(h.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });

  it("데스크톱과 태블릿에서 정밀 조절을 열고 닫아도 모델을 덮지 않는다", () => {
    const desktop = renderDialog({ width: 1440 });
    const scroll = document.querySelector<HTMLElement>("[data-character-reference-scroll]");
    if (!scroll) throw new Error("프리셋 목록이 열리지 않았습니다.");
    scroll.scrollTop = 365;
    const toggle = screen.getByRole("button", { name: "정밀 조절" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(scroll.hidden).toBe(true);
    expect(screen.getByRole("complementary", { name: "정밀 조절" }).closest("[data-character-shaper-viewport]")).toBeNull();
    const controls = screen.getByRole("tab", { name: "정밀 조절" });
    expect(controls.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(controls, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "프리셋" }));
    expect(scroll.hidden).toBe(false);
    expect(scroll.scrollTop).toBe(365);
    expect(screen.queryByRole("complementary", { name: "정밀 조절" })).toBeNull();
    desktop.unmount();
    cleanup();
    renderDialog({ width: 1024 });
    expect(dialogRoot()?.getAttribute("data-character-shaper-layout")).toBe("tablet");
    const aside = screen.getByRole("complementary", { name: "정밀 조절" });
    expect(aside.getAttribute("data-character-shaper-inspector")).toBe("column");
    expect(aside.closest("[data-character-shaper-viewport]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "정밀 조절 닫기" }));
    expect(screen.queryByRole("complementary", { name: "정밀 조절" })).toBeNull();
  });
});


describe("참조 디자인 3D 작업 공간", () => {
  it("데스크톱을 라이브러리·단일 뷰포트·통합 편집 패널로 구성한다", () => {
    renderDialog();
    expect(dialogRoot()?.getAttribute("data-studio-3d-reference")).toBe("tooncraft");
    expect(document.querySelector('[data-character-reference-layout="three-column"]')).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "캐릭터 라이브러리" })).toBeTruthy();
    expect(screen.getAllByTestId("viewport")).toHaveLength(1);
    fireEvent.click(screen.getByRole("tab", { name: "정밀 조절" }));
    expect(document.querySelector('[data-character-reference-controls]')?.contains(screen.getByTestId("inspector"))).toBe(true);
    expect(screen.getAllByTestId("viewport")).toHaveLength(1);
    expect(document.querySelectorAll("[data-character-category]")).toHaveLength(6);
  });
  it("모바일의 여섯 카테고리와 세부 부위가 같은 문서/뷰포트를 유지한다", () => {
    renderDialog({ width: 390 });
    const viewport = screen.getByTestId("viewport");
    expect(rail().querySelectorAll("button")).toHaveLength(6);
    fireEvent.click(railButton("face-shape"));
    fireEvent.click(subslotButton("eyes"));
    expect(subslotButton("eyes").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("searchbox", { name: "눈 프리셋 검색" })).toBeTruthy();
    fireEvent.click(railButton("top"));
    expect(within(subslots()).getAllByRole("button").map((button) => button.getAttribute("data-character-slot")))
      .toEqual(["top", "bottom", "shoes"]);
    expect(screen.getByTestId("viewport")).toBe(viewport);
  });
  it("모바일 카테고리에 방향키와 Home/End 탐색을 제공한다", () => {
    renderDialog({ width: 390 });
    const first = railButton("face-shape"); first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(railButton("hair"));
    fireEvent.keyDown(railButton("hair"), { key: "End" });
    expect(document.activeElement).toBe(railButton("accessory"));
  });
  it("라이브러리에서 선택을 바꾸기 전 미리보기를 취소하고 기존 로더를 호출한다", () => {
    const cancelPreview = vi.fn();
    const h = makeHost({ libraryEntries: [
      { id: "lumi", name: "루미", source: "sample", thumbnail: null, createdAt: 0, updatedAt: 0 },
      { id: "custom", name: "가을", source: "memory", thumbnail: null, createdAt: 0, updatedAt: 1 },
    ] });
    renderDialog({ h, binding: makeBinding({ cancelPreview }) });
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 선택: 루미" }));
    expect(h.loadModelFromLibraryEntry).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "캐릭터 검색" }), { target: { value: "가을" } });
    expect(screen.queryByRole("button", { name: "캐릭터 선택: 루미" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 선택: 가을" }));
    expect(cancelPreview).toHaveBeenCalled();
    expect(h.loadModelFromLibraryEntry).toHaveBeenCalledWith(h.libraryEntries[1]);
  });
  it.each([{ isCapturing: true }, { status: "loading" }, { isSharingPose: true }, { isThumbnailCapturing: true }])("작업 잠금 중 캐릭터 교체를 차단한다: %o", (state) => {
    const { h } = renderDialog({ h: makeHost(state) });
    const button = screen.getByRole("button", { name: "캐릭터 선택: 루미" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(h.loadModelFromLibraryEntry).not.toHaveBeenCalled();
  });
  it("아래 표정·포즈 스트립이 도해임을 알리고 기존 적용 명령으로 한 번만 확정한다", () => {
    const { binding } = renderDialog();
    const strip = document.querySelector<HTMLElement>("[data-character-performance-strip]");
    expect(strip?.getAttribute("data-character-performance-strip")).toBe("expression");
    expect(strip?.textContent).toContain("모양 도해");
    // 추천 표정이 먼저 오고, 누르면 같은 commit 경로로 한 번만 기록된다.
    const joy = document.querySelector<HTMLButtonElement>('[data-character-performance-entry="expression:joy"]');
    if (!joy) throw new Error("표정 썸네일 누락");
    expect(strip?.querySelector("[data-character-performance-entry]")).toBe(joy);
    fireEvent.click(joy);
    expect(binding.commit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(binding.commit).mock.calls[0]?.[0]?.id).toBe("expression:joy");
    // 오른쪽 선반은 지금 카테고리(얼굴형)를 그대로 유지한다.
    expect(screen.getByRole("tab", { name: "프리셋" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByTestId("inspector")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "정밀 조절" }));
    expect(screen.getByTestId("inspector").getAttribute("data-slot")).toBe("face-shape");
    const expressionTab = screen.getByRole("tab", { name: "표정" });
    expressionTab.focus();
    fireEvent.keyDown(expressionTab, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "포즈" }));
    expect(document.querySelector('[data-character-performance-entry="pose:wave"]')).toBeTruthy();
    expect(document.querySelector('[data-character-performance-entry="pose:run"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "액션" }));
    expect(document.querySelector('[data-character-performance-entry="pose:run"]')).toBeTruthy();
    expect(document.querySelector('[data-character-performance-entry="pose:wave"]')).toBeNull();
  });

  it("잠긴 동안 표정·포즈 스트립도 잠그고 이유를 보여 준다", () => {
    const { binding } = renderDialog({ binding: makeBinding({ busyReason: "캡처가 끝난 뒤 바꿀 수 있습니다." }) });
    const joy = document.querySelector<HTMLButtonElement>('[data-character-performance-entry="expression:joy"]');
    expect(joy?.disabled).toBe(true);
    expect(document.querySelector("[data-character-performance-strip]")?.textContent).toContain("캡처가 끝난 뒤");
    if (joy) fireEvent.click(joy);
    expect(binding.commit).not.toHaveBeenCalled();
  });
});


describe("터치 첫 사용 조작 안내", () => {
  beforeEach(() => {
    localStorage.removeItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY);
  });

  it("참고 도구 위에는 안내가 겹치지 않고 Esc는 맨 앞 창부터 닫는다", () => {
    renderDialog({ width: 375, coarse: true });
    const guide = () => document.querySelector("[data-character-gesture-guide-layout]");
    expect(guide()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "참고 이미지 AI 추천" }));
    expect(guide()).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("drawer")).toBeNull();
    expect(guide()).toBeTruthy();
  });

  it("세로 모바일에서 처음 한 번 실제 제스처만 안내하고, 닫은 뒤 도구 버튼으로 다시 연다", () => {
    renderDialog({ width: 390, coarse: true });
    const guide = screen.getByRole("region", { name: "화면 조작 안내" });
    expect(guide.getAttribute("data-character-gesture-guide-layout")).toBe("slim-bar");
    expect(guide.getAttribute("data-brief")).toBe("true");
    expect(guide.textContent).toContain("길게 눌러 설명 보기");
    expect(guide.textContent).toContain("한 손가락으로 끌기");
    expect(guide.textContent).toContain("두 손가락 벌리기·오므리기");
    expect(guide.textContent).toContain("버튼 길게 누르기");
    const confirm = screen.getByRole("button", { name: "확인" });
    expect(confirm.classList.contains("min-h-11")).toBe(true);
    expect(confirm.classList.contains("min-w-11")).toBe(true);
    fireEvent.click(confirm);
    expect(screen.queryByRole("region", { name: "화면 조작 안내" })).toBeNull();
    expect(localStorage.getItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY)).toBe("seen");
    fireEvent.click(screen.getByRole("button", { name: "화면 조작 안내 보기" }));
    const full = screen.getByRole("region", { name: "화면 조작 안내" });
    expect(full.hasAttribute("data-brief")).toBe(false);
    expect(full.textContent).toContain("바로 적용 · 되돌리기로 취소");
  });

  it("모바일 뷰포트 HUD 빠른 도구는 기본 접힘 상태이며 토글로 펼치고 접는다", () => {
    localStorage.setItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY, "seen");
    const mobile = renderDialog({ width: 390, coarse: true });
    const toggle = screen.getByTestId("shaper-hud-tools-toggle");
    const toolsPanel = document.querySelector<HTMLElement>('[data-character-hud-tools="true"]');
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.classList.contains("min-h-11")).toBe(true);
    expect(toolsPanel?.id).toBe(toggle.getAttribute("aria-controls"));
    expect(toolsPanel?.getAttribute("data-compact-tools-open")).toBe("false");
    expect(toolsPanel?.classList.contains("hidden")).toBe(true);
    expect(screen.getByRole("button", { name: "화면 조작 안내 보기" })).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toolsPanel?.getAttribute("data-compact-tools-open")).toBe("true");
    expect(toolsPanel?.classList.contains("hidden")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "화면 조작 안내 보기" }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toolsPanel?.getAttribute("data-compact-tools-open")).toBe("false");
    expect(screen.getByRole("region", { name: "화면 조작 안내" })).toBeTruthy();

    mobile.unmount();
    cleanup();
    renderDialog({ width: 1440 });
    expect(screen.queryByTestId("shaper-hud-tools-toggle")).toBeNull();
    expect(document.querySelector('[data-character-hud-tools="true"]')?.getAttribute("data-compact-tools-open")).toBe("true");
  });

  it("Escape는 편집기를 닫기 전에 안내부터 닫는다", () => {
    const { h } = renderDialog({ width: 390, coarse: true });
    expect(screen.getByRole("region", { name: "화면 조작 안내" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "화면 조작 안내" })).toBeNull();
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it("본 적 있으면 자동으로 띄우지 않고, 데스크톱에는 표시하지 않는다", () => {
    localStorage.setItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY, "seen");
    const mobile = renderDialog({ width: 390, coarse: true });
    expect(screen.queryByRole("region", { name: "화면 조작 안내" })).toBeNull();
    mobile.unmount();
    cleanup();
    localStorage.removeItem(CHARACTER_SHAPER_GESTURE_GUIDE_KEY);
    renderDialog({ width: 1440 });
    expect(screen.queryByRole("region", { name: "화면 조작 안내" })).toBeNull();
    expect(screen.queryByRole("button", { name: "화면 조작 안내 보기" })).toBeNull();
  });
});
