// @vitest-environment jsdom

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHARACTER_SLOT_KINDS } from "./character-sculpt-contract";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { CharacterShaperSummaryBar } from "./CharacterSculptSummaryBar";

import type {
  CharacterCapabilityProfile,
  CharacterHostSnapshot,
  CharacterRecipe,
  CharacterSlotCatalog,
} from "./character-sculpt-contract";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("./character-sculpt-recipe", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-recipe")>(),
  describeCharacterRecipe: () => ({ style: "7두신 · 보브 · 교복", lines: ["7두신"], changedSlots: [] }),
}));

function makeRecipe(slots: Partial<CharacterRecipe["slots"]> = {}): CharacterRecipe {
  const base = Object.fromEntries(CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : null]));
  return {
    version: 1,
    slots: { ...base, ...slots } as CharacterRecipe["slots"],
    colors: { skin: "#f5c6a0", hairBase: "#2b1d16", hairTip: null, iris: "#5a3a2a", top: "#3355aa", bottom: null, shoes: null },
    handSide: "both",
  };
}

function makeBinding(overrides: Partial<CharacterShaperBinding> = {}): CharacterShaperBinding {
  const catalog: CharacterSlotCatalog = {
    version: 1,
    slots: CHARACTER_SLOT_KINDS.map((id) => ({ id, label: id, labelEn: id, hint: "", group: "identity", icon: "Shapes", multi: id === "accessory" })),
    entries: [],
  };
  return {
    catalog,
    profile: {} as CharacterCapabilityProfile,
    snapshot: {} as CharacterHostSnapshot,
    recipe: makeRecipe({ hair: "hair:bob" }),
    baselineRecipe: makeRecipe(),
    history: { canUndo: true, canRedo: false, recentLabels: ["헤어: 보브"], length: 1 },
    busyReason: null,
    handSide: "both",
    compareActive: false,
    evaluate: vi.fn(),
    plan: vi.fn(),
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

function installMatchMedia(width: number, height = 900, coarse = false) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const match = /\(min-width:\s*(\d+)px\)/u.exec(query);
    return {
      matches: query.includes("pointer: coarse")
        ? coarse && width >= 600 && width > height && height <= 500
        : match ? width >= Number(match[1]) : false,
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

/** Mirrors the poser host: `handleSaveFullLocal` reads `fullStateName` from the latest render. */
function Harness({ binding, host, onSaved, handDetail }: { binding: CharacterShaperBinding; host: Record<string, unknown>; onSaved: (name: string) => void | boolean | Promise<boolean>; handDetail?: boolean }) {
  const [fullStateName, setFullStateName] = useState("");
  const [savedFullStates, setSavedFullStates] = useState<Record<string, unknown>>({});
  const h = poserTestHost({
    ...host,
    fullStateName,
    savedFullStates,
    setFullStateName,
    handleSaveFullLocal: () => {
      const receipt = onSaved(fullStateName);
      setSavedFullStates((current) => ({ ...current, [fullStateName]: {} }));
      return receipt ?? true;
    },
  });
  return (
    <CharacterShaperSummaryBar
      h={h}
      binding={binding}
      handDetail={handDetail}
      advanced={false}
      onToggleAdvanced={vi.fn()}
      onClose={vi.fn()}
      titleId="title"
      descriptionId="description"
    />
  );
}

function baseHost(): Record<string, unknown> {
  return {
    status: "ready",
    libraryEntries: [
      { id: "lumi", name: "루미", source: "sample", thumbnail: null, createdAt: 0, updatedAt: 0 },
      { id: "mio", name: "미오", source: "sqlite-opfs", thumbnail: null, createdAt: 0, updatedAt: 0 },
    ],
    activeModelId: "lumi",
    closeButtonRef: { current: null },
    loadModelFromLibraryEntry: vi.fn(),
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  installMatchMedia(1440);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CharacterShaperSummaryBar", () => {
  it.each([
    [320, 568, "더 보기"], [375, 812, "더 보기"], [844, 390, "더 보기"], [1440, 900, "변형 저장"],
  ] as const)("%s×%s에서 변형을 고르는 동안 뒤 도구를 격리하고 적용한 뒤 트리거에 복귀한다", (width, height, label) => {
    installMatchMedia(width, height, width !== 1440);
    const source = { modelId: "lumi", characterDocumentV3: "{}" };
    const host = { ...baseHost(), savedFullStates: { 단발: source }, recallAppearance: vi.fn(() => "applied") };
    const onClose = vi.fn();
    render(<div data-character-shaper="true">
      <CharacterShaperSummaryBar h={poserTestHost(host)} binding={makeBinding()} advanced={false} onToggleAdvanced={vi.fn()}
        onClose={onClose} titleId="title" descriptionId="description" />
      <button type="button">크게</button>
      <div data-character-shaper-dock="compact"><button type="button">추가</button></div>
      <div inert aria-hidden="true" data-testid="already-locked" />
    </div>);
    const trigger = screen.getByRole("button", { name: label });
    const expand = screen.getByRole("button", { name: "크게" });
    const insert = screen.getByRole("button", { name: "추가" });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: label });
    expect(dialog).toBeInstanceOf(HTMLDialogElement);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.id).toBe(trigger.getAttribute("aria-controls"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "패널 닫기" }));
    expect(expand.closest("[inert]")).toBeTruthy();
    expect(insert.closest("[inert]")).toBeTruthy();
    const hair = screen.getByRole("button", { name: "헤어만" });
    expect(hair.closest("[inert]")).toBeNull();
    fireEvent.click(hair);
    fireEvent.change(screen.getByRole("combobox", { name: "저장한 변형 열기" }), { target: { value: "단발" } });
    expect(host.recallAppearance).toHaveBeenCalledWith("단발", source, "hair");
    expect(dialog.isConnected).toBe(false);
    expect(expand.closest("[inert]")).toBeNull();
    expect(insert.closest("[inert]")).toBeNull();
    expect(screen.getByTestId("already-locked").hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Escape와 기기 뒤로가기는 패널 한 겹만 닫고 작업실 단축키와 입력란의 실행 취소를 분리한다", () => {
    installMatchMedia(375);
    const workspace = vi.fn(() => false);
    const release = pushCharacterShaperKeyLayer(workspace, window);
    try {
      render(<Harness binding={makeBinding()} host={baseHost()} onSaved={vi.fn()} />);
      const trigger = screen.getByRole("button", { name: "더 보기" });
      fireEvent.click(trigger);
      const close = screen.getByRole("button", { name: "패널 닫기" });
      expect(fireEvent.keyDown(close, { key: "z", ctrlKey: true })).toBe(false);
      expect(fireEvent.keyDown(close, { key: "Y", metaKey: true })).toBe(false);
      fireEvent.keyDown(close, { key: "b" });
      const input = screen.getByLabelText("변형 이름");
      expect(fireEvent.keyDown(input, { key: "z", metaKey: true })).toBe(true);
      fireEvent.keyDown(input, { key: "Escape", isComposing: true });
      expect(close.isConnected).toBe(true);
      fireEvent.keyDown(input, { key: "Escape" });
      expect(close.isConnected).toBe(false);
      expect(document.activeElement).toBe(trigger);
      fireEvent.click(trigger);
      const sheet = screen.getByRole("dialog", { name: "더 보기" });
      fireEvent(sheet, new Event("cancel", { cancelable: true }));
      expect(sheet.isConnected).toBe(false);
      expect(document.activeElement).toBe(trigger);
      expect(workspace).not.toHaveBeenCalled();
      fireEvent.keyDown(trigger, { key: "Escape" });
      expect(workspace).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  it("패널 안에서 시작한 드래그나 취소한 터치는 바깥 탭으로 취급하지 않는다", () => {
    render(<Harness binding={makeBinding()} host={baseHost()} onSaved={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "변형 저장" });
    fireEvent.click(trigger);
    const sheet = screen.getByRole("dialog", { name: "변형 저장" });
    fireEvent.pointerDown(screen.getByLabelText("변형 이름"));
    fireEvent.click(sheet);
    expect(sheet.isConnected).toBe(true);
    fireEvent.pointerDown(sheet);
    fireEvent.pointerCancel(sheet);
    fireEvent.click(sheet);
    expect(sheet.isConnected).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "패널 닫기" }));
    expect(sheet.isConnected).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it.each([[667, 375], [844, 390]])("%sx%s 터치 가로에서도 모델 전환·저장·고급 편집을 더 보기에서 쓴다", (width, height) => {
    installMatchMedia(width, height, true);
    const host = baseHost();
    const onSaved = vi.fn();
    render(<Harness binding={makeBinding()} host={host} onSaved={onSaved} />);
    expect(screen.queryByLabelText("모델")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    fireEvent.change(screen.getByLabelText("모델"), { target: { value: "mio" } });
    expect(host.loadModelFromLibraryEntry).toHaveBeenCalledWith(expect.objectContaining({ id: "mio" }));
    expect(screen.getByRole("button", { name: "고급 편집" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("변형 이름"), { target: { value: "가로 작업" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSaved).toHaveBeenCalledWith("가로 작업");
  });

  it("shows model, style, palette and the changed count, and drives undo / redo", () => {
    const binding = makeBinding();
    render(<Harness binding={binding} host={baseHost()} onSaved={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "3D 캐릭터 작업실" }).id).toBe("title");
    expect((screen.getByLabelText("모델") as HTMLSelectElement).value).toBe("lumi");
    expect(screen.getByText("7두신 · 보브 · 교복")).toBeTruthy();
    expect(screen.getByText("변경 1")).toBeTruthy();
    expect(screen.getByRole("img", { name: "피부 #f5c6a0" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "하의 색 없음" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(binding.undo).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "다시 실행" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([1440, 375])("%spx에서 최근 편집과 다시 실행할 포즈를 구별하고 잠기면 제목을 비운다", width => {
    installMatchMedia(width, 812, width === 375);
    const history = {
      canUndo: true, canRedo: true, length: 1, recentLabels: ["손 포즈: 브이"], redoLabel: "반가운 인사 · 상체",
    };
    const binding = makeBinding({ history });
    const host = baseHost();
    const view = render(<Harness binding={binding} host={host} onSaved={vi.fn()} />);
    const undo = screen.getByRole("button", { name: "실행 취소" });
    const redo = screen.getByRole("button", { name: "다시 실행" });
    expect(undo.title).toContain("손 포즈: 브이");
    expect(redo.title).toContain("반가운 인사 · 상체");
    expect(redo.title).not.toContain("손 포즈: 브이");
    fireEvent.click(redo);
    expect(binding.redo).toHaveBeenCalledTimes(1);
    const locked = makeBinding({ history: { ...history, canRedo: false } });
    view.rerender(<Harness binding={locked} host={host} onSaved={vi.fn()} />);
    expect(redo).toHaveProperty("disabled", true);
    expect(redo.title).toBe("다시 실행 (⇧⌘Z)");
  });

  it("holds to compare with pointer and keyboard", () => {
    const binding = makeBinding();
    render(<Harness binding={binding} host={baseHost()} onSaved={vi.fn()} />);
    const compare = screen.getByRole("button", { name: "기준 상태와 비교 (누르고 있기)" });
    fireEvent.pointerDown(compare, { button: 0, pointerId: 1 });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(compare, { pointerId: 1 });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    fireEvent.keyDown(compare, { key: " " });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(true);
    fireEvent.keyUp(compare, { key: " " });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    expect(binding.setCompareActive).toHaveBeenCalledTimes(4);
  });

  it("disables compare and reset when nothing changed", () => {
    const binding = makeBinding({ recipe: makeRecipe(), baselineRecipe: makeRecipe() });
    render(<Harness binding={binding} host={baseHost()} onSaved={vi.fn()} />);
    expect((screen.getByRole("button", { name: "기준 상태와 비교 (누르고 있기)" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "되돌리기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("변경 0")).toBeTruthy();
  });

  it("손 확대에서는 손가락만 달라도 비교할 수 있고 다른 부위만 바뀌면 비활성화한다", () => {
    installMatchMedia(320);
    const binding = makeBinding({ handSide: "left", canCompareFingers: false });
    const hand = (value: CharacterShaperBinding) => <Harness binding={value} host={baseHost()} onSaved={vi.fn()} handDetail />;
    const view = render(hand(binding));
    const compare = screen.getByRole("button", { name: "손가락만 비교 (누르고 있기)" });
    expect(compare).toHaveProperty("disabled", true);
    expect(compare.title).toContain("선택한 손");
    const edited = { ...binding, recipe: binding.baselineRecipe, canCompareFingers: true };
    view.rerender(hand(edited));
    expect(compare.textContent).toContain("꾹 눌러손 비교");
    expect(compare).toHaveProperty("disabled", false);
    fireEvent.pointerDown(compare, { button: 0, pointerId: 31 });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(true, "hand");
    view.rerender(hand({ ...edited, compareActive: true }));
    expect(compare.getAttribute("aria-pressed")).toBe("true");
    fireEvent.pointerUp(window, { pointerId: 32 });
    expect(binding.setCompareActive).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(window, { pointerId: 31 });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    view.rerender(hand({ ...edited, previewEntryId: "hair:bob" }));
    expect(compare).toHaveProperty("disabled", true);
  });

  it("다른 손이나 탭으로 이동하거나 포커스를 잃으면 누른 손 비교를 한 번만 끝낸다", () => {
    useI18n.setState({ lang: "en" });
    const binding = makeBinding({ handSide: "right", canCompareFingers: true });
    const hand = (value: CharacterShaperBinding, expanded = true) =>
      <Harness binding={value} host={baseHost()} onSaved={vi.fn()} handDetail={expanded} />;
    const view = render(hand(binding));
    const compare = screen.getByRole("button", { name: "Hold to compare fingers only" });
    const hold = () => {
      fireEvent.keyDown(compare, { key: "Enter" });
      expect(binding.setCompareActive).toHaveBeenLastCalledWith(true, "hand");
      view.rerender(hand({ ...binding, compareActive: true }));
    };
    hold();
    fireEvent.blur(window);
    fireEvent.keyUp(compare, { key: "Enter" });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    view.rerender(hand(binding));
    hold();
    view.rerender(hand({ ...binding, handSide: "left" }));
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    view.rerender(hand(binding));
    hold();
    view.rerender(hand(binding, false));
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    expect(binding.setCompareActive).toHaveBeenCalledTimes(6);
  });

  it("같은 헤어의 정밀 설정만 바꿔도 비교와 복원이 열리고 후보 미리보기와 겹치지 않는다", () => {
    const recipe = makeRecipe({ hair: "hair:bob" });
    const binding = makeBinding({ recipe, baselineRecipe: recipe, hairSettingsChanged: true });
    const host = baseHost();
    const view = render(<Harness binding={binding} host={host} onSaved={vi.fn()} />);
    const compare = screen.getByRole("button", { name: "기준 상태와 비교 (누르고 있기)" });
    expect(screen.getByText("변경 1")).toBeTruthy();
    expect(compare.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "되돌리기" }).hasAttribute("disabled")).toBe(false);
    fireEvent.pointerDown(compare, { button: 0, pointerId: 2 });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(true);
    view.rerender(<Harness binding={{ ...binding, compareActive: true, hairSettingsChanged: false }} host={host} onSaved={vi.fn()} />);
    expect(compare.getAttribute("aria-pressed")).toBe("true");
    expect(compare.hasAttribute("disabled")).toBe(false);
    fireEvent.pointerCancel(compare, { pointerId: 2 });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
    view.rerender(<Harness binding={{ ...binding, previewEntryId: "hair:long" }} host={host} onSaved={vi.fn()} />);
    expect(compare.hasAttribute("disabled")).toBe(true);
    expect(compare.title).toContain("미리보기");
    view.rerender(<Harness binding={{ ...binding, hairSettingsChanged: false }} host={host} onSaved={vi.fn()} />);
    expect(compare.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("변경 0")).toBeTruthy();
  });

  it.each([320, 375])("%spx에서 같은 헤어의 끝색만 바꿔도 누르는 방법이 바로 보인다", (width) => {
    installMatchMedia(width);
    const baselineRecipe = makeRecipe({ hair: "hair:bob" });
    const recipe = { ...baselineRecipe, colors: { ...baselineRecipe.colors, hairTip: "#bb88aa" } };
    const binding = makeBinding({ recipe, baselineRecipe });
    render(<Harness binding={binding} host={baseHost()} onSaved={vi.fn()} />);
    const compare = screen.getByRole("button", { name: "기준 상태와 비교 (누르고 있기)" });
    expect(compare.textContent).toContain("꾹 눌러");
    expect(compare.textContent).toContain("비교");
    expect(compare.hasAttribute("disabled")).toBe(false);
    fireEvent.keyDown(compare, { key: "Enter" });
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(true);
    fireEvent.blur(compare);
    expect(binding.setCompareActive).toHaveBeenLastCalledWith(false);
  });

  it("영문 모바일에서도 짧은 비교 버튼과 처음 상태를 설명하는 접근성 이름을 쓴다", () => {
    useI18n.setState({ lang: "en" });
    installMatchMedia(320);
    render(<Harness binding={makeBinding()} host={baseHost()} onSaved={vi.fn()} />);
    const compare = screen.getByRole("button", { name: "Hold to compare with opening state" });
    expect(compare.textContent).toContain("Hold");
    expect(compare.textContent).toContain("A/B");
    expect(compare.title).toContain("when you opened it");
  });

  it("confirms before resetting to the baseline and closes on Escape", () => {
    const binding = makeBinding();
    render(<Harness binding={binding} host={baseHost()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(screen.getByRole("dialog", { name: "처음 상태로 되돌리기" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "처음 상태로 되돌리기" })).toBeNull();
    expect(binding.resetToBaseline).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    const confirm = screen.getByRole("dialog", { name: "처음 상태로 되돌리기" });
    fireEvent.click(confirm.querySelectorAll("button")[1]!);
    expect(binding.resetToBaseline).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "처음 상태로 되돌리기" })).toBeNull();
  });

  it("saves a named variant only after the host echoes the name back", async () => {
    const binding = makeBinding();
    const onSaved = vi.fn();
    render(<Harness binding={binding} host={baseHost()} onSaved={onSaved} />);
    // 파일 저장(PNG·PSD)과 헷갈리지 않도록 라이브러리 저장은 "변형 저장"으로 부른다.
    fireEvent.click(screen.getByRole("button", { name: "변형 저장" }));
    const input = screen.getByLabelText("변형 이름") as HTMLInputElement;
    expect(input.value).toBe("루미 변형");
    fireEvent.change(input, { target: { value: "  교복 버전  " } });
    fireEvent.submit(input.closest("form")!);
    await screen.findByText("저장됨 · 교복 버전");
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith("교복 버전");
    expect(screen.getByRole("status").textContent).toContain("저장됨 · 교복 버전");
  });

  it("메모리에 있는 변형도 SQLite 쓰기가 실패하면 성공으로 표시하지 않는다", async () => {
    render(<Harness binding={makeBinding()} host={baseHost()} onSaved={() => Promise.resolve(false)} />);
    fireEvent.click(screen.getByRole("button", { name: "변형 저장" }));
    const input = screen.getByLabelText("변형 이름") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "미완료" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("저장하지 못했어요 · 미완료")).toBeTruthy();
    expect(screen.queryByText("저장됨 · 미완료")).toBeNull();
  });

  it("shows bundled model names in the active application language", () => {
    useI18n.setState({ lang: "ja" });
    const host = {
      ...baseHost(),
      libraryEntries: [
        {
          id: "quaternius-modular-female-witch",
          name: "Quaternius Witch (Female)",
          source: "sample",
          thumbnail: null,
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: "uploaded",
          name: "My OC",
          source: "sqlite-opfs",
          thumbnail: null,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      activeModelId: "quaternius-modular-female-witch",
    };

    render(<Harness binding={makeBinding()} host={host} onSaved={vi.fn()} />);

    const modelPicker = screen.getByLabelText("모델") as HTMLSelectElement;
    expect(Array.from(modelPicker.options, (option) => option.textContent)).toEqual([
      "クォータニアス 魔女（女性）",
      "My OC",
    ]);
  });

  it("switches models through the picker", () => {
    const host = baseHost();
    render(<Harness binding={makeBinding()} host={host} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("모델"), { target: { value: "mio" } });
    expect(host.loadModelFromLibraryEntry).toHaveBeenCalledWith(expect.objectContaining({ id: "mio" }));
  });

  it("locks the model picker while a project file is being opened or saved", () => {
    render(<Harness binding={makeBinding({ modelSwitchLockReason: "프로젝트 파일을 여는 중이에요." })} host={baseHost()} onSaved={vi.fn()} />);
    const picker = screen.getByLabelText("모델") as HTMLSelectElement;
    expect(picker.disabled).toBe(true);
    expect(picker.title).toBe("프로젝트 파일을 여는 중이에요.");
  });

  it("folds secondary actions into a 더 보기 panel on narrow screens", () => {
    installMatchMedia(390);
    const binding = makeBinding();
    render(<Harness binding={binding} host={baseHost()} onSaved={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "고급 편집" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    expect(screen.getByRole("dialog", { name: "더 보기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "고급 편집" })).toBeTruthy();
    expect(screen.getByLabelText("변형 이름")).toBeTruthy();
  });
});
