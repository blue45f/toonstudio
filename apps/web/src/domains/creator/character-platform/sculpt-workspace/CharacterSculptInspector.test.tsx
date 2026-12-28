// @vitest-environment jsdom

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { STUDIO_VRM_HAIR_CLIPS } from "../../vrm/studio-vrm-hair-clips";
import { createPropInstance } from "../../vrm/studio-vrm-props";
import { CHARACTER_SLOT_KINDS } from "./character-sculpt-contract";
import { CharacterShaperInspector } from "./CharacterSculptInspector";
import {
  WEBTOON_BODY_GIRTH_RIG_UNAVAILABLE_REASON,
  WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON,
} from "./studio-webtoon-21-body-and-3part-hair";

import type {
  CharacterCapabilityProfile,
  CharacterHostSnapshot,
  CharacterRecipe,
  CharacterSlotAvailability,
  CharacterSlotCatalog,
  CharacterSlotEntry,
  CharacterSlotKind,
} from "./character-sculpt-contract";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("./character-sculpt-preview", () => ({
  CharacterSlotPreview: ({ title }: { title?: string }) => <svg data-testid="preview" aria-label={title} role="img" />,
}));

afterEach(cleanup);

const ENTRY: CharacterSlotEntry = {
  id: "eyes:romance-sparkle",
  slot: "eyes",
  label: "순정 반짝눈",
  hint: "크고 둥근 순정 만화 눈",
  tags: [],
  keywords: [],
  preview: { kind: "glyph", icon: "Eye", caption: "" },
  apply: { kind: "semantic-morph", morphs: { eyeSize: 0.4 } },
  requires: [],
  exportLayer: "eyes",
  license: "toonstudio-original",
  order: 0,
};

const IRIS_ENTRY: CharacterSlotEntry = {
  ...ENTRY,
  id: "irises:amber",
  slot: "irises",
  label: "앰버",
  hint: "따뜻한 호박색 눈동자",
  apply: { kind: "iris", irisSize: 0, color: "#b45309" },
  exportLayer: "eyes",
};

function makeRecipe(overrides: Partial<CharacterRecipe> = {}): CharacterRecipe {
  const slots = Object.fromEntries(
    CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : null]),
  ) as unknown as CharacterRecipe["slots"];
  return {
    version: 1,
    slots,
    colors: { skin: null, hairBase: "#1f1a1c", hairTip: "#4a3f47", iris: "#4a3328", top: null, bottom: null, shoes: null },
    handSide: "both",
    ...overrides,
  };
}

function makeProfile(overrides: Partial<CharacterCapabilityProfile> = {}): CharacterCapabilityProfile {
  return {
    status: "ready",
    modelId: "sample",
    modelName: "샘플 캐릭터",
    humanoid: true,
    semanticMorphs: {
      eyeSize: { kind: "shape-key" },
      eyeSpacing: null,
      eyeTilt: { kind: "shape-key" },
      irisSize: { kind: "shape-key" },
      noseHeight: null,
      noseWidth: null,
      mouthWidth: null,
      lipFullness: null,
      earSize: null,
    } as unknown as CharacterCapabilityProfile["semanticMorphs"],
    expressions: ["happy", "angry"],
    costumeSlots: ["tops"],
    wardrobeMetricsReady: true,
    propsReady: true,
    irisTintable: true,
    originalHairMeshCount: 2,
    surfacePaintReady: true,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<CharacterHostSnapshot> = {}): CharacterHostSnapshot {
  return {
    forgeFace: { headWidth: 1, headHeight: 1, headDepth: 1, cheekVolume: 0.35, chinLength: 1 },
    semanticMorphs: { eyeSize: 0.2 },
    hairStyle: "bob",
    hairBangStyle: "full",
    hairReplaceOriginal: false,
    hairBaseColor: "#1f1a1c",
    hairTipColor: "#4a3f47",
    proportionPresetId: "webtoon-7",
    bodyPresetId: "balanced",
    wardrobe: {},
    propIds: [],
    activePoseId: null,
    activeExpressionId: null,
    expressionWeights: {},
    customColors: {},
    irisColor: "#4a3328",
    handSide: "both",
    lastHandPoseType: null,
    ...overrides,
  };
}

function makeBinding(overrides: Partial<CharacterShaperBinding> = {}): CharacterShaperBinding {
  const catalog: CharacterSlotCatalog = {
    version: 1,
    slots: [
      { id: "eyes", label: "눈", labelEn: "Eyes", hint: "눈 크기, 간격, 눈꼬리", group: "identity", icon: "Eye", multi: false },
      { id: "irises", label: "눈동자", labelEn: "Irises", hint: "홍채 크기와 색", group: "identity", icon: "Aperture", multi: false },
      { id: "face-shape", label: "얼굴형", labelEn: "Face", hint: "두상 비율", group: "identity", icon: "ScanFace", multi: false },
      { id: "hair", label: "헤어", labelEn: "Hair", hint: "절차형 헤어", group: "identity", icon: "Scissors", multi: false },
      { id: "body", label: "체형", labelEn: "Body", hint: "두신 비율", group: "figure", icon: "Ruler", multi: false },
      { id: "top", label: "상의", labelEn: "Top", hint: "티셔츠·셔츠", group: "figure", icon: "Shirt", multi: false },
      { id: "accessory", label: "액세서리", labelEn: "Accessory", hint: "여러 개", group: "figure", icon: "Gem", multi: true },
      { id: "expression", label: "표정", labelEn: "Expression", hint: "표정", group: "performance", icon: "Laugh", multi: false },
      { id: "pose", label: "포즈", labelEn: "Pose", hint: "전신 포즈", group: "performance", icon: "Move", multi: false },
      { id: "hand-pose", label: "손 포즈", labelEn: "Hand", hint: "손 모양", group: "performance", icon: "Hand", multi: false },
    ],
    entries: [ENTRY, IRIS_ENTRY],
  };
  return {
    catalog,
    profile: makeProfile(),
    snapshot: makeSnapshot(),
    recipe: makeRecipe(),
    baselineRecipe: makeRecipe(),
    history: { canUndo: false, canRedo: false, recentLabels: [], length: 0 },
    busyReason: null,
    handSide: "both",
    compareActive: false,
    evaluate: vi.fn((): CharacterSlotAvailability => ({ status: "available", reason: null, missing: [] })),
    plan: vi.fn((entry: CharacterSlotEntry) => ({
      entryId: entry.id,
      slot: entry.slot,
      label: entry.label,
      steps: [],
      availability: {
        status: "partial",
        reason: "이 모델에는 눈 간격 shape key가 없어 일부만 적용됩니다.",
        missing: ["eyeSpacing"],
      } as CharacterSlotAvailability,
    })),
    commitPreset: vi.fn(),
    commit: vi.fn(),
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
}

function makeHost(overrides: Record<string, unknown> = {}): StudioVrmPoserHost {
  return poserTestHost({
    status: "ready",
    vrm: {},
    libraryEntries: [{ id: "sample", name: "샘플 캐릭터" }],
    activeModelId: "sample",
    avatarForgeState: {
      version: 4,
      bodyPresetId: "balanced",
      face: { headWidth: 1, headHeight: 1, headDepth: 1, cheekVolume: 0.35, chinLength: 1 },
      proportions: {
        version: 1,
        overallHeight: 1,
        headBodyRatio: 1,
        armLength: 1,
        legLength: 1,
        torsoLength: 1,
        shoulderWidth: 1,
        handScale: 1,
        footScale: 1,
        neckLength: 1,
      },
      body: { shoulderWidth: 1, torsoLength: 1, hipWidth: 1, armLength: 1, legLength: 1 },
      hair: {
        style: "bob",
        replaceOriginal: false,
        volume: 1,
        length: 1,
        strandWidth: 1,
        fringe: 1,
        curl: 0.2,
        shine: 0.3,
        baseColor: "#1f1a1c",
        tipColor: "#4a3f47",
        bangStyle: "full",
        wave: 0,
        ahoge: 0,
        tailHeight: 0.5,
      },
    },
    proportionRigStatus: "ready",
    proportionRigMessage: "",
    handleAvatarForgeChange: vi.fn(),
    wardrobeState: { top: { itemId: "shirt", color: "#2b3a5e", fit: 1, fitMode: "auto", fabricId: "cotton" } },
    updateWardrobeEquip: vi.fn(),
    costumeMeshes: [{ key: "Tops_01", label: "상의 메시", slot: "tops", mesh: {} }],
    costumeState: { hidden: [], recolor: {} },
    toggleCostumeMesh: vi.fn(),
    recolorCostumeSlot: vi.fn(),
    vrmPropItems: [{ uid: "p1", propId: "glasses", bone: "head", position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1, color: "#222222" }],
    updateVrmProp: vi.fn(),
    removeVrmProp: vi.fn(),
    availableExpressionActions: [{ id: "happy", label: "기쁨", name: "happy", tone: "밝은 미소" }],
    expressionWeights: { happy: 0.5 },
    updateExpressionWeight: vi.fn(),
    handleMirrorPose: vi.fn(),
    handleResetActivePose: vi.fn(),
    handleBodyRotationChange: vi.fn(),
    handleSavePose: vi.fn(),
    bodyRotation: 0,
    fingerEdits: { leftIndexProximal: [0, 0, 0] },
    updateFingerCurl: vi.fn(),
    ...overrides,
  });
}

function renderInspector(
  slot: CharacterSlotKind,
  options: { binding?: CharacterShaperBinding; h?: StudioVrmPoserHost; hoveredEntryId?: string | null; onClose?: () => void } = {},
) {
  const binding = options.binding ?? makeBinding();
  const h = options.h ?? makeHost();
  const onApplied = vi.fn();
  const view = render(
    <CharacterShaperInspector h={h} binding={binding} slot={slot} hoveredEntryId={options.hoveredEntryId ?? null}
      onClose={options.onClose} onApplied={onApplied} />,
  );
  return { ...view, binding, h, onApplied };
}

function commitRange(label: string, value: string) {
  const range = screen.getByRole("slider", { name: label });
  fireEvent.change(range, { target: { value } });
  fireEvent.pointerUp(range);
}

describe("CharacterShaperInspector header", () => {
  it("shows the hovered entry, its badge and the plan's reason", () => {
    renderInspector("eyes", { hoveredEntryId: "eyes:romance-sparkle" });

    expect(screen.getByText("순정 반짝눈")).toBeTruthy();
    expect(screen.getByText("일부 적용")).toBeTruthy();
    expect(screen.getByText("이 모델에는 눈 간격 shape key가 없어 일부만 적용됩니다.")).toBeTruthy();
  });

  it("renders the close button only when onClose is given", () => {
    const { unmount } = renderInspector("eyes");
    expect(screen.queryByRole("button", { name: "정밀 조절 닫기" })).toBeNull();
    unmount();

    const onClose = vi.fn();
    renderInspector("eyes", { onClose });
    fireEvent.click(screen.getByRole("button", { name: "정밀 조절 닫기" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("lists the model capabilities in plain language", () => {
    renderInspector("eyes");
    const note = screen.getByLabelText("이 모델에서 되는 것");
    expect(within(note).getByText(/눈 간격/u)).toBeTruthy();
    expect(within(note).getByText("2개")).toBeTruthy();
  });
});

describe("CharacterShaperInspector per slot", () => {
  it("face-shape commits forge face params", () => {
    const { binding } = renderInspector("face-shape");
    commitRange("얼굴 너비", "1.1");
    expect(binding.commitFaceParams).toHaveBeenCalledWith({ headWidth: 1.1 }, "얼굴형: 얼굴 너비");
  });

  it("두상 참고도와 부위 선택은 원고를 쓰지 않고 수치 조절은 그 부위만 기록한다", () => {
    const commitHeadMix = vi.fn(() => true);
    const snapshot = makeSnapshot({
      forgeFace: { headWidth: 1.1, headHeight: 1.04, headDepth: 0.99, cheekVolume: 0.65, chinLength: 0.96 },
      semanticMorphs: { eyeSize: 0.3, eyeTilt: -0.1, noseWidth: 0.35 },
    });
    const binding = makeBinding({ snapshot, commitHeadMix });
    renderInspector("face-shape", { binding });
    fireEvent.click(screen.getByText("3D 두상 모델 믹서"));
    const panel = within(screen.getByTestId("studio-3d-head-mixer-panel"));
    const guide = panel.getByRole("switch", { name: "루미스·중심선 3D 가이드" });
    const line = () => panel.getByRole("img").querySelector("polyline:last-child")?.getAttribute("points");
    const front = line();
    fireEvent.click(panel.getByRole("button", { name: "왼쪽" }));
    expect(line()).not.toBe(front);
    fireEvent.click(guide);
    expect(panel.queryByRole("img")).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "두상" }));
    expect(panel.getByRole<HTMLInputElement>("slider", { name: "두상 너비" }).value).toBe("1.1");
    expect(binding.commitFaceParams).not.toHaveBeenCalled();
    expect(binding.commitSemanticMorphs).not.toHaveBeenCalled();
    commitRange("두상 높이", "1.06");
    expect(binding.commitFaceParams).toHaveBeenCalledExactlyOnceWith({ headHeight: 1.06 }, "두상 높이");
    fireEvent.click(panel.getByRole("button", { name: "눈" }));
    expect(panel.queryByRole("slider", { name: "미간 간격" })).toBeNull();
    expect(panel.getByRole<HTMLInputElement>("slider", { name: "눈 크기" }).value).toBe("0.3");
    commitRange("눈 크기", "0");
    expect(binding.commitSemanticMorphs).toHaveBeenCalledExactlyOnceWith({ eyeSize: 0 }, "눈 크기");
    expect(binding.commitFaceParams).toHaveBeenCalledTimes(1);
    expect(commitHeadMix).not.toHaveBeenCalled();
  });

  it("혼합을 확정할 때만 지원하는 두상 비율과 이목구비를 한 번에 적용한다", () => {
    const commitHeadMix = vi.fn(() => true);
    const binding = makeBinding({ commitHeadMix });
    renderInspector("face-shape", { binding });
    fireEvent.click(screen.getByText("3D 두상 모델 믹서"));
    const panel = within(screen.getByTestId("studio-3d-head-mixer-panel"));
    const apply = panel.getByRole("button", { name: "혼합 적용" });
    expect(apply.hasAttribute("disabled")).toBe(true);
    fireEvent.click(panel.getByRole("button", { name: /현대 드라마/u }));
    fireEvent.change(panel.getByRole("slider", { name: "SD 미니 혼합 가중치" }), { target: { value: "1" } });
    expect(panel.getAllByText("50%")).toHaveLength(2);
    expect(panel.getByText("0.450")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "혼합 지우기" }));
    expect(apply.hasAttribute("disabled")).toBe(true);
    fireEvent.click(panel.getByRole("button", { name: /현대 드라마/u }));
    expect(commitHeadMix).not.toHaveBeenCalled();
    fireEvent.click(apply);
    fireEvent.click(apply);
    expect(commitHeadMix).toHaveBeenCalledExactlyOnceWith([
      { kind: "forge-face", face: { headHeight: 1.006 } },
      { kind: "semantic-morph", morphs: { eyeSize: 0.05 } },
    ], "두상 스타일 혼합");
    expect(binding.commitFaceParams).not.toHaveBeenCalled();
    expect(binding.commitSemanticMorphs).not.toHaveBeenCalled();
  });

  it("eyes commits supported morphs and refuses the unsupported one", () => {
    const { binding } = renderInspector("eyes");
    expect(screen.getAllByText("이 모델은 지원하지 않아요").length).toBe(1);
    expect(screen.queryByRole("slider", { name: "눈 간격" })).toBeNull();

    commitRange("눈 크기", "0.5");
    expect(binding.commitSemanticMorphs).toHaveBeenCalledWith({ eyeSize: 0.5 }, "눈: 눈 크기");
  });

  it("irises commits the tint through the binding", () => {
    const { binding } = renderInspector("irises");
    fireEvent.click(screen.getByRole("button", { name: "눈동자 색 앰버" }));
    expect(binding.commitColor).toHaveBeenCalledWith("iris", "#b45309");

    fireEvent.click(screen.getByRole("button", { name: "눈동자 색 모델 원본 색으로 되돌리기" }));
    expect(binding.commitColor).toHaveBeenLastCalledWith("iris", null);
  });

  it("원본 헤어에서 부위별 편집을 시작할 수 있는 경로를 알린다", () => {
    const original = renderInspector("hair", {
      binding: makeBinding({ recipe: makeRecipe({ slots: { ...makeRecipe().slots, hair: "hair:original" } }) }),
    });
    expect(document.querySelector("[data-character-hair-original-note]")?.textContent).toContain("부위별 커트나 추천 조합");
    expect(screen.queryByTestId("shaper-hair-inspector-shortcuts")).toBeNull();
    fireEvent.click(screen.getByText("앞·옆·뒷머리 조합"));
    fireEvent.change(screen.getByRole("combobox", { name: "3분할 옆머리 파츠" }), { target: { value: "side-wave" } });
    expect(original.binding.commitHairParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ style: "bob", sidePart: "side-wave", replaceOriginal: true }), "헤어: 옆머리",
    );
    original.unmount();
    renderInspector("hair");
    expect(document.querySelector("[data-character-hair-original-note]")).toBeNull();
  });

  it("잠긴 헤어 탭은 추천 조합과 염색을 막고 WebGL을 쓸 수 없으면 정면 도해임을 알린다", () => {
    const binding = makeBinding({ busyReason: "캡처가 끝난 뒤에 바꿀 수 있습니다." });
    renderInspector("hair", { binding });
    const cards = within(screen.getByRole("group", { name: "헤어 조합 적용" })).getAllByRole("button");
    expect(cards).toHaveLength(6);
    expect(cards.every(card => card.hasAttribute("disabled"))).toBe(true);
    expect(screen.getByRole("switch", { name: "내 색 유지" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/정면 그림으로 표시해요/u)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "헤어 카드 시점" })).toBeNull();
    fireEvent.click(cards[0]);
    expect(binding.commitHairParams).not.toHaveBeenCalled();
  });

  it("hair commits bangs, palettes, shape ranges and the original-hair switch", () => {
    const { binding } = renderInspector("hair");

    fireEvent.click(screen.getByText("앞머리 모양과 길이"));
    fireEvent.click(screen.getByRole("button", { name: "가르마" }));
    expect(binding.commitHairParams).toHaveBeenCalledWith({ bangStyle: "split" }, "헤어: 앞머리 split");

    fireEvent.click(screen.getByText("헤어 팔레트"));
    fireEvent.click(screen.getByRole("button", { name: "허니 블론드" }));
    expect(binding.commitHairParams).toHaveBeenLastCalledWith(
      { baseColor: "#a16207", tipColor: "#fde68a" },
      "헤어: 허니 블론드",
    );

    fireEvent.click(screen.getByText("길이·볼륨·컬"));
    commitRange("길이", "1.3");
    expect(binding.commitHairParams).toHaveBeenLastCalledWith({ length: 1.3 }, "헤어: 길이");

    fireEvent.click(screen.getByRole("switch", { name: /원본 헤어 감추기/u }));
    expect(binding.commitHairParams).toHaveBeenLastCalledWith({ replaceOriginal: true }, "헤어: 원본 헤어 감추기");

    const shortcuts = screen.getByTestId("shaper-hair-inspector-shortcuts");
    expect(shortcuts.querySelectorAll("button")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "길이 +0.1" }));
    expect(binding.commitHairParams).toHaveBeenLastCalledWith({ length: 1.1 }, "헤어: 길이");
    fireEvent.click(screen.getByRole("button", { name: "컬 +0.05" }));
    expect(binding.commitHairParams).toHaveBeenLastCalledWith({ curl: 0.25 }, "헤어: 컬");
    fireEvent.click(screen.getByRole("button", { name: "모발 굵기 +0.01" }));
    expect(binding.commitHairParams).toHaveBeenLastCalledWith({ strandWidth: 1.01 }, "헤어: 모발 굵기");
  });

  it("body writes proportions through the host forge state", () => {
    const { h } = renderInspector("body");
    commitRange("다리 길이", "1.1");
    const call = (h.handleAvatarForgeChange as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call.proportions.legLength).toBe(1.1);
    expect(call.proportions.presetId).toBeUndefined();
    expect(screen.getByTestId("shaper-inspector-material-readout").textContent).toContain("모델 선색");
    expect(screen.getByRole("switch", { name: "외곽선 강조" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("shaper-tripo-vrm-preflight").textContent).toContain("vrm_validate · S");
  });

  it("음영 예시가 서로 다르고 선색과 0.05 단위 굵기를 입체 보기 전환 뒤에도 유지한다", () => {
    const { binding } = renderInspector("face-shape");
    const panel = within(screen.getByTestId("shaper-inspector-material-section"));
    const readout = panel.getByTestId("shaper-inspector-material-readout");
    const choices = within(panel.getByRole("group", { name: "음영과 선 비교" })).getAllByRole("button");
    expect(choices).toHaveLength(4);
    expect(new Set(choices.map(item => item.querySelector("stop")?.getAttribute("offset"))).size).toBe(4);
    const scale = panel.getByRole("slider", { name: "외곽선 굵기 배율" });
    expect(Array.from(scale.classList)).toEqual(expect.arrayContaining(["h-11", "min-w-11", "touch-pan-y", "focus-visible:outline-2", "focus-visible:outline-offset-2", "focus-visible:outline-accent"]));
    expect(choices.every(item => item.classList.contains("min-h-11") && item.classList.contains("min-w-11"))).toBe(true);
    expect(["min", "max", "step"].map(attr => scale.getAttribute(attr))).toEqual(["0.4", "2.2", "0.05"]);
    const ink = panel.getByRole("button", { name: "느와르 먹선 음영 스타일 적용" });
    fireEvent.click(ink);
    expect(ink.getAttribute("aria-pressed")).toBe("true");
    expect(readout.textContent).toContain("#09090B");
    expect(scale.getAttribute("aria-valuetext")).toBe("1.45×");
    commitRange("외곽선 굵기 배율", "1.65");
    expect(ink.getAttribute("aria-pressed")).toBe("false");
    expect(readout.textContent).toContain("1.65×");
    fireEvent.click(panel.getByRole("button", { name: "입체 보기" }));
    expect(scale.hasAttribute("disabled")).toBe(true);
    expect(readout.textContent).toContain("외곽선 숨김");
    fireEvent.click(panel.getByRole("button", { name: "웹툰 음영" }));
    expect(scale).toHaveProperty("value", "1.65");
    expect(readout.textContent).toContain("#09090B");
    fireEvent.click(panel.getByRole("switch", { name: "외곽선 강조" }));
    expect(panel.getByRole("switch", { name: "외곽선 강조" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(panel.getByRole("button", { name: "음영과 선 초기화" }));
    expect(scale).toHaveProperty("value", "1");
    expect(readout.textContent).toContain("모델 선색");
    expect(binding.commitColor).not.toHaveBeenCalled();
  });

  it("영어 화면에서도 캡처 중에는 음영과 선을 바꿀 수 없다", () => {
    const lang = useI18n.getState().lang;
    try {
      useI18n.setState({ lang: "en" });
      renderInspector("face-shape", { binding: makeBinding({ busyReason: "Capturing" }) });
      const panel = screen.getByTestId("shaper-inspector-material-section");
      expect(within(panel).getByRole("slider", { name: "Outline width multiplier" })).toBeTruthy();
      expect(panel.querySelectorAll("button:enabled, input:enabled")).toHaveLength(0);
    } finally { act(() => useI18n.setState({ lang })); }
  });

  it("body sends a 2D-pad girth slider to the forge proportions as body shape", () => {
    const { h, onApplied } = renderInspector("body");
    const pad = within(screen.getByTestId("studio-body-ratio-matrix-pad"));
    fireEvent.click(pad.getByRole("tab", { name: "하체" }));
    const thigh = pad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement;
    expect(thigh.disabled).toBe(false);
    fireEvent.change(thigh, { target: { value: "0.4" } });
    const call = (h.handleAvatarForgeChange as ReturnType<typeof vi.fn>).mock.lastCall?.[0];
    expect(call.proportions.bodyShape).toEqual({ thighThickness: 0.4 });
    expect(call.proportions.legLength).toBe(1);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(onApplied).toHaveBeenCalledWith("체형 매트릭스 적용됨");
    expect(screen.queryByText(/체형 매트릭스 적용됨/u)).toBeNull();
  });

  it("body starts the pad from the persisted girth, keeps it on the next pad edit and follows outside changes", () => {
    const withGirth = (bodyShape: Record<string, number> | undefined) => {
      const forge = makeHost().avatarForgeState as { proportions: Record<string, unknown> };
      return { ...forge, proportions: { ...forge.proportions, ...(bodyShape ? { bodyShape } : {}) } };
    };
    const h = makeHost({ avatarForgeState: withGirth({ chestDepth: 0.5, thighThickness: 0.3 }) });
    const { binding, rerender } = renderInspector("body", { h });
    const pad = within(screen.getByTestId("studio-body-ratio-matrix-pad"));
    fireEvent.click(pad.getByRole("tab", { name: "하체" }));
    expect((pad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement).value).toBe("0.3");
    // 관절 슬라이더 하나만 움직여도 저장된 둘레가 그대로 넘어간다.
    fireEvent.change(pad.getByRole("slider", { name: "다리 길이" }), { target: { value: "0.2" } });
    const call = (h.handleAvatarForgeChange as ReturnType<typeof vi.fn>).mock.lastCall?.[0];
    expect(call.proportions.bodyShape).toEqual({ chestDepth: 0.5, thighThickness: 0.3 });

    // 밖에서 둘레가 바뀌면(프리셋 · 고급 편집) 패드도 따라간다.
    const next = makeHost({ avatarForgeState: withGirth({ thighThickness: -0.4 }) });
    rerender(<CharacterShaperInspector h={next} binding={binding} slot="body" hoveredEntryId={null} />);
    expect((pad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement).value).toBe("-0.4");
    rerender(<CharacterShaperInspector h={makeHost({ avatarForgeState: withGirth(undefined) })} binding={binding} slot="body" hoveredEntryId={null} />);
    expect((pad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement).value).toBe("0");
  });

  it("body locks only the girth sliders, with the reason, when the rig reports no skinned body", () => {
    const h = makeHost({ proportionRigReceipt: { stages: ["write-raw-proportion-targets", "body-shape-unavailable"] } });
    renderInspector("body", { h });
    const pad = within(screen.getByTestId("studio-body-ratio-matrix-pad"));
    fireEvent.click(pad.getByRole("tab", { name: "하체" }));
    expect((pad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement).disabled).toBe(true);
    expect((pad.getByRole("slider", { name: "다리 길이" }) as HTMLInputElement).disabled).toBe(false);
    expect(pad.getByText(WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON)).toBeTruthy();
  });

  it("body locks the girth sliders, with the reason, on a model whose proportion rig is unavailable", () => {
    // 오리온처럼 체형 리그를 만들 수 없는 모델은 둘레도 적용할 수 없다 — 영수증이 없어도 잠근다.
    const h = makeHost({ proportionRigStatus: "unavailable", proportionRigReceipt: null, proportionRigMessage: "" });
    renderInspector("body", { h });
    const pad = within(screen.getByTestId("studio-body-ratio-matrix-pad"));
    fireEvent.click(pad.getByRole("tab", { name: "하체" }));
    expect((pad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement).disabled).toBe(true);
    expect(pad.getByText(WEBTOON_BODY_GIRTH_RIG_UNAVAILABLE_REASON)).toBeTruthy();
  });

  it("body re-seeds the pad when another model opens, so its centre stays neutral and girth keeps its joints", () => {
    const binding = makeBinding();
    const vrmA = {};
    const first = makeHost({ vrm: vrmA, activeModelId: "model-a" });
    const view = renderInspector("body", { h: first, binding });
    const pad = within(screen.getByTestId("studio-body-ratio-matrix-pad"));
    const matrix = pad.getByRole("slider", { name: "2D 체형 비율 매트릭스 패드" });
    const centre = matrix.getAttribute("aria-valuetext");
    for (let step = 0; step < 10; step += 1) fireEvent.keyDown(matrix, { key: "ArrowRight" });
    const onA = (first.handleAvatarForgeChange as ReturnType<typeof vi.fn>).mock.lastCall?.[0];
    expect(onA.proportions.bodyShape).toBeDefined();
    // 같은 모델이 커밋을 받으면 2D 점은 그대로다.
    view.rerender(<CharacterShaperInspector h={makeHost({ vrm: vrmA, activeModelId: "model-a", avatarForgeState: onA })} binding={binding} slot="body" hoveredEntryId={null} />);
    expect(matrix.getAttribute("aria-valuetext")).not.toBe(centre);

    // 모델 B 는 새 중립 상태로 열린다. 패드도 가운데에서 다시 시작하고, 둘레만 움직이면 관절 비율은 B 의 중립 그대로다.
    const second = makeHost({ vrm: {}, activeModelId: "model-b" });
    view.rerender(<CharacterShaperInspector h={second} binding={binding} slot="body" hoveredEntryId={null} />);
    const secondPad = within(screen.getByTestId("studio-body-ratio-matrix-pad"));
    expect(secondPad.getByRole("slider", { name: "2D 체형 비율 매트릭스 패드" }).getAttribute("aria-valuetext")).toBe(centre);
    fireEvent.click(secondPad.getByRole("tab", { name: "하체" }));
    expect((secondPad.getByRole("slider", { name: "허벅지 굵기" }) as HTMLInputElement).value).toBe("0");
    fireEvent.change(secondPad.getByRole("slider", { name: "허벅지 굵기" }), { target: { value: "0.3" } });
    const onB = (second.handleAvatarForgeChange as ReturnType<typeof vi.fn>).mock.lastCall?.[0];
    expect(onB.proportions).toEqual({ ...(second.avatarForgeState as { proportions: object }).proportions, bodyShape: { thighThickness: 0.3 } });
  });

  it("체형 매트릭스에서 현재 모델의 키를 보존하고 목 길이와 굵기를 각각 조절한다", () => {
    const forge = createAvatarForgeState();
    const h = makeHost({ avatarForgeState: { ...forge, proportions: { ...forge.proportions, overallHeight: 1.25 } } });
    renderInspector("body", { h });
    fireEvent.click(screen.getByText("2D 체형 매트릭스 · 21슬라이더 · 3분할 헤어"));
    expect((screen.getByRole("slider", { name: "목 굵기" }) as HTMLInputElement).disabled).toBe(false);
    const panel = screen.getByLabelText("체형 매트릭스 및 3분할 헤어 편집기");
    fireEvent.change(within(panel).getByRole("slider", { name: "목 길이" }), { target: { value: "0.05" } });
    expect(h.handleAvatarForgeChange).toHaveBeenLastCalledWith(expect.objectContaining({
      proportions: expect.objectContaining({ overallHeight: 1.25, neckLength: 1.012 }),
    }));
  });

  it("body disables the proportion ranges while the rig is applying", () => {
    const h = makeHost({ proportionRigStatus: "applying", proportionRigMessage: "체형 리그를 적용하는 중이에요." });
    renderInspector("body", { h });
    expect((screen.getByRole("slider", { name: "다리 길이" }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText("체형 리그를 적용하는 중이에요.")).toBeTruthy();
  });

  it("top edits the garment color, its fit and the model's own costume meshes", () => {
    const { h, binding, rerender, onApplied } = renderInspector("top");

    const hex = screen.getByLabelText("상의 색 HEX 값");
    fireEvent.change(hex, { target: { value: "#6e2434" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(h.updateWardrobeEquip).toHaveBeenCalledWith("top", { color: "#6e2434" });

    commitRange("상의 품", "1.2");
    expect(h.updateWardrobeEquip).toHaveBeenLastCalledWith("top", { fit: 1.2 });

    const covered = screen.getByRole("button", { name: /상의 메시 자동 숨김/u });
    expect(covered.hasAttribute("disabled")).toBe(true);
    fireEvent.click(covered);
    expect(h.toggleCostumeMesh).not.toHaveBeenCalled();

    rerender(<CharacterShaperInspector h={{ ...h, wardrobeAutoHide: false }} binding={binding} slot="top"
      hoveredEntryId={null} onApplied={onApplied} />);
    fireEvent.click(screen.getByRole("button", { name: /상의 메시 표시/u }));
    expect(h.toggleCostumeMesh).toHaveBeenCalledWith("Tops_01");

    fireEvent.click(screen.getByRole("button", { name: "상의 블랙으로 덮기" }));
    expect(h.recolorCostumeSlot).toHaveBeenCalledWith("tops", "#1c1c22");
  });

  it("accessory scales and removes an equipped prop", () => {
    const { h } = renderInspector("accessory");
    commitRange("안경 크기", "1.5");
    expect(h.updateVrmProp).toHaveBeenCalledWith("p1", { scale: 1.5 });

    fireEvent.click(screen.getByRole("button", { name: "안경 빼기" }));
    expect(h.removeVrmProp).toHaveBeenCalledWith("p1");
  });

  it.each(STUDIO_VRM_HAIR_CLIPS)("$id 표시 언어를 바꿔도 두 번째 핀의 채색만 적용하거나 취소한다", (clip) => {
    const first = createPropInstance(clip.id, "first");
    const second = createPropInstance(clip.id, "second");
    if (!first || !second) throw new Error("머리핀을 만들지 못했어요.");
    const commitAccessory = vi.fn(() => ({ ok: true, reason: null }));
    const h = makeHost({ vrmPropItems: [first, second] });
    const originalLang = useI18n.getState().lang;
    try {
      useI18n.setState({ lang: "ko" });
      renderInspector("accessory", { h, binding: makeBinding({ commitAccessory }) });
      const ko = `${clip.label} 2 ${clip.colorLabel}`;
      expect(screen.getByLabelText(`${ko} 선택`)).toBeTruthy();
      fireEvent.change(screen.getByRole("textbox", { name: `${ko} HEX 값` }), { target: { value: "#123456" } });
      act(() => useI18n.setState({ lang: "en" }));
      const en = `${clip.labelEn} 2 ${clip.colorLabelEn}`;
      expect(screen.getAllByText(clip.hintEn)).toHaveLength(2);
      expect(screen.getByLabelText(`Choose ${en}`)).toBeTruthy();
      expect(screen.getByRole("button", { name: `Remove ${clip.labelEn} 1` })).toBeTruthy();
      expect(screen.getByRole("button", { name: `${clip.labelEn} 2 Left temple` })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: `Cancel changes to ${en}` }));
      expect(commitAccessory).not.toHaveBeenCalled();
      fireEvent.change(screen.getByRole("textbox", { name: `${en} HEX value` }), { target: { value: "#abcdef" } });
      fireEvent.click(screen.getByRole("button", { name: `Apply ${en}` }));
      expect(commitAccessory).toHaveBeenCalledExactlyOnceWith(second, { kind: "color", color: "#abcdef" }, `${clip.labelEn} 2 Color`);
    } finally {
      act(() => useI18n.setState({ lang: originalLang }));
    }
  });

  it("정면 구도에서 각 머리핀의 인물 기준 좌우를 구분하고 선택한 핀만 한 번 바꾼다", () => {
    const first = createPropInstance("petalHairClip", "first");
    const second = createPropInstance("petalHairClip", "second");
    if (!first || !second?.rig) throw new Error("동백 머리핀 누락");
    second.rig.anchorId = "right-temple";
    const commitAccessory = vi.fn(() => ({ ok: true, reason: null }));
    const h = makeHost({ vrmPropItems: [first, second] });
    renderInspector("accessory", { h, binding: makeBinding({ commitAccessory }) });
    const group = within(screen.getByRole("group", { name: "동백 머리핀 2 핀 위치 · 인물 기준" }));
    const [right, left] = group.getAllByRole("button");
    expect(right.getAttribute("aria-pressed")).toBe("true");
    expect(left.getAttribute("aria-label")).toBe("동백 머리핀 2 왼쪽 관자놀이");
    fireEvent.click(right);
    fireEvent.click(left);
    expect(commitAccessory).toHaveBeenCalledExactlyOnceWith(second, { kind: "clip-side", side: "left" }, "동백 머리핀 2 왼쪽 관자놀이");
    expect(h.updateVrmProp).not.toHaveBeenCalled();
  });

  it.each([{ compareActive: true }, { previewEntryId: "accessory:cap" }])("비교·미리보기 중에 머리핀 좌우를 잠근다 %o", flags => {
    const clip = createPropInstance("petalHairClip", "clip");
    if (!clip) throw new Error("동백 머리핀 누락");
    const h = makeHost({ vrmPropItems: [clip] });
    renderInspector("accessory", { h, binding: makeBinding(flags) });
    const right = screen.getByRole("button", { name: "동백 머리핀 오른쪽 관자놀이" });
    expect(right.hasAttribute("disabled")).toBe(true);
    fireEvent.click(right);
    expect(h.updateVrmProp).not.toHaveBeenCalled();
  });

  it("기본 작업실 액세서리 편집은 문서에만 요청하고 거절된 변경을 호스트에 적용하지 않는다", () => {
    const commitAccessory = vi.fn<NonNullable<CharacterShaperBinding["commitAccessory"]>>(() => ({ ok: true, reason: null }));
    const { h } = renderInspector("accessory", { binding: makeBinding({ commitAccessory }) });
    const hex = screen.getByLabelText("안경 색 HEX 값");
    fireEvent.change(hex, { target: { value: "#6342a8" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(commitAccessory).toHaveBeenCalledWith(h.vrmPropItems[0], { kind: "color", color: "#6342a8" }, "안경 색");
    commitRange("안경 크기", "1.5");
    expect(commitAccessory).toHaveBeenLastCalledWith(h.vrmPropItems[0], { kind: "scale", scale: 1.5 }, "안경 크기");
    commitAccessory.mockReturnValueOnce({ ok: false, reason: "미리보기를 취소해 주세요." });
    fireEvent.click(screen.getByRole("button", { name: "안경 빼기" }));
    expect(commitAccessory).toHaveBeenLastCalledWith(h.vrmPropItems[0], { kind: "remove" }, "안경 빼기");
    expect(screen.getByRole("alert").textContent).toContain("미리보기를 취소해 주세요.");
    expect(h.updateVrmProp).not.toHaveBeenCalled();
    expect(h.removeVrmProp).not.toHaveBeenCalled();
  });

  it("손 소품은 액세서리 문서를 건드리지 않고 기존 소품 편집기로 보낸다", () => {
    const commitAccessory = vi.fn();
    const { h } = renderInspector("accessory", {
      binding: makeBinding({ commitAccessory }),
      h: makeHost({ vrmPropItems: [{ uid: "hand", propId: "smartphone", scale: 1, color: null }] }),
    });
    commitRange("스마트폰 크기", "1.5");
    expect(h.updateVrmProp).toHaveBeenCalledWith("hand", { scale: 1.5 });
    fireEvent.click(screen.getByRole("button", { name: "스마트폰 빼기" }));
    expect(h.removeVrmProp).toHaveBeenCalledWith("hand");
    expect(commitAccessory).not.toHaveBeenCalled();
  });

  it("expression drives the host weight setter", () => {
    const { h } = renderInspector("expression");
    commitRange("기쁨", "0.8");
    expect(h.updateExpressionWeight).toHaveBeenCalledWith("happy", 0.8);
  });

  it("pose exposes mirror, reset and save", () => {
    const { h } = renderInspector("pose");
    fireEvent.click(screen.getByRole("button", { name: "좌우 반전" }));
    expect(h.handleMirrorPose).toHaveBeenCalledWith("all");

    fireEvent.click(screen.getByRole("button", { name: "포즈 초기화" }));
    expect(h.handleResetActivePose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "현재 포즈 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 저장" }));
    expect(h.handleSavePose).toHaveBeenCalledTimes(1);
    expect(h.handleSavePose).toHaveBeenCalledWith("내 포즈 1");

    fireEvent.change(screen.getByRole("slider", { name: "몸 방향" }), { target: { value: "30" } });
    expect(h.handleBodyRotationChange).toHaveBeenCalledTimes(1);
  });

  it("팔만 반전은 grade twin 반전을 우선하고 없으면 호스트로 되돌아간다", () => {
    const mirrorGradePoseArms = vi.fn();
    const first = renderInspector("pose", { binding: makeBinding({ mirrorGradePoseArms }) });
    fireEvent.click(screen.getByRole("button", { name: "팔만 반전" }));
    expect(mirrorGradePoseArms).toHaveBeenCalledTimes(1);
    expect(first.h.handleMirrorPose).not.toHaveBeenCalled();
    first.unmount();

    const { h } = renderInspector("pose");
    fireEvent.click(screen.getByRole("button", { name: "팔만 반전" }));
    expect(h.handleMirrorPose).toHaveBeenCalledWith("arms");
  });

  it("hand-pose picks the side and curls the fingers of that hand", () => {
    const { binding, h } = renderInspector("hand-pose");
    fireEvent.click(screen.getByRole("button", { name: "왼손" }));
    expect(binding.setHandSide).toHaveBeenCalledWith("left");

    commitRange("왼손 전체 굽힘", "30");
    expect(h.updateFingerCurl).toHaveBeenCalledWith("left", 30);
  });

  it("hand-pose bends one finger at a time without moving the others", () => {
    const { h } = renderInspector("hand-pose");
    fireEvent.click(screen.getByRole("button", { name: "왼손" }));

    commitRange("왼손 검지", "45");
    expect(h.updateFingerCurl).toHaveBeenLastCalledWith("left", 45, "index");

    commitRange("왼손 엄지", "20");
    expect(h.updateFingerCurl).toHaveBeenLastCalledWith("left", 20, "thumb");
  });

  it("hand-pose reads each finger slider from its own bone", () => {
    const rad = (degrees: number) => (degrees * Math.PI) / 180;
    const h = makeHost({
      fingerEdits: {
        leftIndexProximal: [0, 0, -rad(30)],
        leftLittleProximal: [0, 0, -rad(50)],
      },
    });
    renderInspector("hand-pose", { h });
    // 각 슬라이더가 제 본을 읽어야 한다 — 예전처럼 검지 값을 전부에 보여 주면 거짓말이다.
    expect((screen.getByRole("slider", { name: "왼손 검지" }) as HTMLInputElement).value).toBe("30");
    expect((screen.getByRole("slider", { name: "왼손 새끼" }) as HTMLInputElement).value).toBe("50");
    expect((screen.getByRole("slider", { name: "왼손 중지" }) as HTMLInputElement).value).toBe("0");
    // 오른손 슬라이더는 왼손 편집을 따라가지 않는다.
    expect((screen.getByRole("slider", { name: "오른손 검지" }) as HTMLInputElement).value).toBe("0");
  });

  it("locks every control while the binding reports a busy reason", () => {
    const binding = makeBinding({ busyReason: "캡처가 끝난 뒤에 바꿀 수 있습니다." });
    renderInspector("face-shape", { binding });
    expect(screen.getByText("캡처가 끝난 뒤에 바꿀 수 있습니다.")).toBeTruthy();
    expect((screen.getByRole("slider", { name: "얼굴 너비" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("waits for a model before showing the precision controls", () => {
    renderInspector("face-shape", { h: makeHost({ status: "empty" }) });
    expect(screen.queryByRole("slider", { name: "얼굴 너비" })).toBeNull();
    expect(screen.getByText("모델을 불러오면 이 슬롯의 정밀 조절이 열려요.")).toBeTruthy();
  });
});
