// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_HAIR_CLIPS } from "../../vrm/studio-vrm-hair-clips";
import { CHARACTER_ROLE_LOOKS } from "./character-role-looks";
import { CHARACTER_SLOT_KINDS } from "./character-sculpt-contract";
import { CHARACTER_FAVORITES_KEY } from "./character-sculpt-favorites";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { CharacterShaperShelf } from "./CharacterSculptShelf";
import { CharacterShaperPerformanceStrip } from "./CharacterSculptPerformanceStrip";
import { PerformanceGalleryModel } from "./character-performance-gallery";

import type { CharacterRecipe, CharacterSlotEntry } from "./character-sculpt-contract";
import type { CharacterShaperBinding, CharacterShaperShelfProps } from "./character-sculpt-ui-contract";

import { useI18n } from "@/shared/lib/i18n";

const translations = vi.hoisted(() => new Map<string, string>());
vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  // 상태 문구 사전 모듈이 import 시점에 등록 함수를, 렌더 중에는 번역 해석 함수를 쓴다 — 번역기만 바꾸고 나머지는 실제 모듈을 쓴다.
  useT: () => (key: string, fallback: string) => translations.get(key) ?? fallback,
}));
vi.mock("./character-sculpt-preview", () => ({ CharacterSlotPreview: () => <svg aria-hidden /> }));
vi.mock("./character-sculpt-catalog", () => ({
  CHARACTER_GENRE_TAG_LABELS: { school: "학원", daily: "일상" },
  CHARACTER_POSE_GROUPS: [
    { id: "daily", orderBase: 100, label: "일상" },
    { id: "sitting", orderBase: 400, label: "앉기/눕기" },
  ],
}));

const entry = (id: string, label: string, slot: "accessory" | "hand-pose", featured = false): CharacterSlotEntry => ({
  id, label, slot, featured, hint: "프리셋", tags: ["school"], keywords: [],
  preview: { kind: "glyph", icon: "Eye", caption: "" }, apply: { kind: "none" },
  requires: [], exportLayer: "none", license: "toonstudio-original", order: 0,
});
const entries = [entry("accessory:glasses", "안경", "accessory", true), entry("accessory:hat", "모자", "accessory"),
  entry("accessory:pin", "머리핀", "accessory"), entry("hand-pose:peace", "브이", "hand-pose")];
const recipe: CharacterRecipe = {
  version: 1,
  slots: {
    "face-shape": null, eyes: null, irises: null, nose: null, mouth: null, ears: null,
    hair: null, body: null, top: null, bottom: null, shoes: null,
    accessory: ["accessory:glasses", "accessory:hat"], expression: null, pose: null, "hand-pose": null,
  },
  colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null }, handSide: "both",
};
function binding(overrides: Partial<CharacterShaperBinding> = {}): CharacterShaperBinding {
  return {
    catalog: { version: 1, slots: [
      { id: "accessory", label: "액세서리", labelEn: "Accessory", hint: "소품", group: "figure", icon: "Gem", multi: true },
      { id: "hand-pose", label: "손 포즈", labelEn: "Hand", hint: "손", group: "performance", icon: "Hand", multi: false },
    ], entries },
    profile: {} as CharacterShaperBinding["profile"], snapshot: {} as CharacterShaperBinding["snapshot"],
    recipe, baselineRecipe: recipe, history: { canUndo: false, canRedo: false, recentLabels: [], length: 0 },
    busyReason: null, compareActive: false, handSide: "both",
    evaluate: () => ({ status: "available", reason: null, missing: [] }),
    plan: vi.fn(), commit: vi.fn(), commitPreset: vi.fn(), clear: vi.fn(), remove: vi.fn(), setHandSide: vi.fn(),
    undo: vi.fn(), redo: vi.fn(), setCompareActive: vi.fn(), resetToBaseline: vi.fn(),
    commitFaceParams: vi.fn(), commitSemanticMorphs: vi.fn(), commitHairParams: vi.fn(), commitColor: vi.fn(),
    ...overrides,
  };
}
function props(overrides: Partial<CharacterShaperShelfProps> = {}): CharacterShaperShelfProps {
  return { binding: binding(), slot: "accessory", query: "", tag: null, onQueryChange: vi.fn(),
    onTagChange: vi.fn(), onHoverEntry: vi.fn(), onCommitEntry: vi.fn(), ...overrides };
}
const advance = (ms = 130) => act(() => { vi.advanceTimersByTime(ms); });
const cards = () => Array.from(document.querySelectorAll<HTMLElement>("[data-character-slot-card]"));
const cardIds = () => cards().map((card) => card.dataset.characterSlotCard);

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); translations.clear(); });

describe("CharacterShaperShelf discovery integration", () => {
  it.each([
    ["꽃집 산호색", 0], ["ㄱㅂㅈㅅ", 1], ["노란우비", 2], ["YELLOW hood", 2],
  ] as const)("휴대폰에서 ‘%s’로 배역을 찾고 선택한 카드만 적용한다", (query, index) => {
    const role = CHARACTER_ROLE_LOOKS[index];
    const apply = vi.fn(() => true);
    const roleLooks = { available: true, apply, accessoryIssue: () => undefined, matches: () => false };
    const p = props({ phone: true, compact: true, slot: "face-shape", binding: binding({ roleLooks }) });
    const view = render(<CharacterShaperShelf {...p} />);
    const search = screen.getByRole("searchbox");
    search.focus();
    fireEvent.change(search, { target: { value: query } });
    advance();
    expect(p.onQueryChange).toHaveBeenCalledWith(query);
    view.rerender(<CharacterShaperShelf {...p} query={query} />);
    expect(document.activeElement).toBe(search);
    expect(screen.getByRole("button", { name: /배역별 스타일/u }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("검색 결과 1");
    expect(screen.queryByText(/검색 결과가 없어요|이 슬롯에는 아직/u)).toBeNull();
    expect(screen.getAllByTestId(/^character-role-/u)).toHaveLength(1);
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: role.name.ko }));
    expect(apply).toHaveBeenCalledExactlyOnceWith(role, role.name.ko);
    fireEvent.click(screen.getByRole("button", { name: "검색 지우기" }));
    expect(p.onQueryChange).toHaveBeenLastCalledWith("");
    view.rerender(<CharacterShaperShelf {...p} />);
    expect(screen.getByRole("button", { name: /배역별 스타일/u }).getAttribute("aria-expanded")).toBe("false");
  });

  it("일반 머리 카드와 배역을 함께 찾되 장르·완전 지원 조건과 장식 제한을 지킨다", () => {
    const hair: CharacterSlotEntry = { ...entry("hair:flower", "꽃집 묶음머리", "accessory"), slot: "hair" };
    const roleLooks = { available: true, apply: vi.fn(), accessoryIssue: () => "clips-full" as const, matches: () => false };
    const b = binding({ roleLooks });
    const p = props({ slot: "hair", query: "꽃집", binding: { ...b, catalog: { ...b.catalog, entries: [hair] } } });
    const view = render(<CharacterShaperShelf {...p} />);
    expect(cardIds()).toEqual([hair.id]);
    expect(screen.getByRole("status").textContent).toBe("검색 결과 2");
    const florist = screen.getByTestId("character-role-florist");
    expect(florist.hasAttribute("disabled")).toBe(true);
    expect(florist.querySelector("img")?.getAttribute("src")).toBe("/brand/ink-tide/characters/florist.webp");
    view.rerender(<CharacterShaperShelf {...p} tag="school" />);
    expect(screen.queryByTestId("character-role-florist")).toBeNull();
    view.rerender(<CharacterShaperShelf {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /완전 지원만/u }));
    expect(screen.queryByTestId("character-role-florist")).toBeNull();
    expect(cardIds()).toEqual([hair.id]);
    expect(roleLooks.apply).not.toHaveBeenCalled();
  });

  it.each(STUDIO_VRM_HAIR_CLIPS)("$id 추천·즐겨찾기·장착 명칭을 바꾸고 원본 카드로 적용한다", (clip) => {
    const originalLang = useI18n.getState().lang;
    const item: CharacterSlotEntry = {
      ...entry(`accessory:${clip.id}`, clip.label, "accessory", true),
      labelEn: clip.labelEn, hint: clip.hint, apply: { kind: "prop", propId: clip.id },
    };
    const onCommitEntry = vi.fn();
    const p = props({ onCommitEntry, binding: binding({
      catalog: { ...binding().catalog, entries: [item] },
      recipe: { ...recipe, slots: { ...recipe.slots, accessory: [item.id] } },
    }) });
    try {
      useI18n.setState({ lang: "ko" });
      render(<CharacterShaperShelf {...p} />);
      expect(cards()[0]?.title).toBe(`${clip.label} · ${clip.hint}`);
      act(() => useI18n.setState({ lang: "en" }));
      const [card] = cards();
      if (!card) throw new Error("머리핀 카드가 없어요.");
      expect(card.title).toBe(`${clip.labelEn} · ${clip.hintEn}`);
      expect(document.querySelector("[data-character-shaper-featured]")?.textContent).toContain(clip.labelEn);
      expect(screen.getByRole("button", { name: `Remove ${clip.labelEn}` })).toBeTruthy();
      expect(screen.getByRole("button", { name: `Add ${clip.labelEn} to favorites` })).toBeTruthy();
      fireEvent.click(card);
      expect(onCommitEntry.mock.calls[0]?.[0]).toBe(item);
    } finally {
      act(() => useI18n.setState({ lang: originalLang }));
    }
  });

  it.each([false, true])("포즈를 상황별로 좁히고 미리보기를 취소한다 (휴대전화 %s)", (phone) => {
    const base = binding();
    const pose = (presetId: string, order: number): CharacterSlotEntry => ({
      ...entry("pose:" + presetId, presetId, "accessory"), slot: "pose", order, apply: { kind: "pose", presetId },
    });
    const cancelPreview = vi.fn();
    const items = [pose("ni_weight_right", 101), pose("xp_wave_greeting", 104), pose("xp_chair_sit", 400)];
    const p = props({ compact: true, phone, slot: "pose",
      binding: { ...base, cancelPreview, catalog: { ...base.catalog, entries: items } } });
    render(<CharacterShaperShelf {...p} />);
    expect(cardIds()).toEqual(["pose:xp_wave_greeting", "pose:xp_chair_sit", "pose:ni_weight_right"]);
    if (phone) fireEvent.click(screen.getByRole("button", { name: "필터" }));
    const picker = screen.getByRole("combobox", { name: "포즈 종류" });
    fireEvent.change(picker, { target: { value: "sitting" } });
    expect(cancelPreview).toHaveBeenCalled();
    expect(p.onHoverEntry).toHaveBeenCalledWith(null);
    expect(cardIds()).toEqual(["pose:xp_chair_sit"]);
    expect(cards()[0]?.tabIndex).toBe(0);
    fireEvent.change(picker, { target: { value: "" } });
    expect(cards()).toHaveLength(items.length);
  });

  it("휴대폰의 양반다리 검색 결과에 사진과 루미 예시를 나란히 표시하고 빠른 적용과 같은 포즈를 전달한다", ({ onTestFinished }) => {
    const images: { onload?: () => void }[] = [];
    vi.stubGlobal("Image", class {
      naturalWidth = 1280;
      naturalHeight = 1800;
      onload?: () => void;
      constructor() { images.push(this); }
    });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const pose: CharacterSlotEntry = { ...entry("pose:xp_meditate", "명상", "accessory", true), slot: "pose", keywords: ["양반다리"],
      apply: { kind: "pose", presetId: "xp_meditate" }, order: 236 };
    const chair: CharacterSlotEntry = { ...entry("pose:xp_chair_sit", "의자 앉기", "accessory"), slot: "pose",
      apply: { kind: "pose", presetId: "xp_chair_sit" }, order: 410 };
    const base = binding();
    const p = props({ compact: true, phone: true, columns: 3, slot: "pose", binding: {
      ...base, profile: { ...base.profile, status: "ready" }, catalog: { ...base.catalog, entries: [pose, chair] },
    } });
    const styles = readFileSync(join(import.meta.dirname, "character-pose-result.css"), "utf8");
    const workspace = (query: string, phone = true) => <PerformanceGalleryModel.Provider value="hero-romance-female">
      <style>{styles}</style>
      <div data-character-phone-presets={phone || undefined}><CharacterShaperShelf {...p} phone={phone} query={query} /></div>
      <CharacterShaperPerformanceStrip binding={p.binding} onCommitEntry={p.onCommitEntry} />
    </PerformanceGalleryModel.Provider>;
    const { container, rerender } = render(workspace("양반다리"));
    const row = container.querySelector("[data-character-single-pose]");
    const favorite = row?.querySelector("[data-character-favorite]");
    if (!row || !favorite) throw new Error("단일 포즈와 즐겨찾기 버튼이 필요해요.");
    expect(getComputedStyle(row).gridColumn).toBe("1 / -1");
    expect(getComputedStyle(row).gridTemplateColumns).toContain("44px");
    expect(getComputedStyle(favorite).position).toBe("static");
    fireEvent.click(favorite);
    expect(favorite.getAttribute("aria-pressed")).toBe("true");
    expect(p.onCommitEntry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "포즈" }));
    expect(images).toHaveLength(1);
    act(() => images[0].onload?.());
    const phone = container.querySelector('[data-character-slot-card="pose:xp_meditate"]');
    const strip = container.querySelector('[data-character-performance-entry="pose:xp_meditate"]');
    if (!phone || !strip) throw new Error("명상 카드를 찾을 수 없어요.");
    expect(phone.parentElement).toBe(row);
    expect(getComputedStyle(phone).flexDirection).toBe("row");
    expect(phone.getAttribute("aria-label")).toBe("명상");
    expect(phone.querySelector('[data-character-performance-render="pose:xp_meditate"]')).toBeTruthy();
    expect(phone.querySelector("[data-character-slot-card-kind-label]")).toBeNull();
    expect(phone.querySelector('[data-character-slot-card-kind="stand-in"]')?.closest("span.absolute")).toBeNull();
    expect(strip.getAttribute("data-character-performance-source")).toBe("stand-in");
    for (const button of [phone, strip]) {
      expect(button.textContent).toContain("루미 예시");
      expect(button.getAttribute("title")).toContain("선택한 인물");
      expect(document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent).toContain("선택한 인물");
      fireEvent.click(button);
    }
    expect(p.onCommitEntry).toHaveBeenCalledTimes(2);
    expect(p.onCommitEntry).toHaveBeenCalledWith(pose);
    const originalLang = useI18n.getState().lang;
    try {
      act(() => useI18n.setState({ lang: "en" }));
      expect(phone.textContent).toContain("Lumi demo");
      expect(phone.textContent).toContain("For your character");
      expect(strip.getAttribute("title")).toContain("your selected character");
      expect(images).toHaveLength(1);
    } finally {
      act(() => useI18n.setState({ lang: originalLang }));
    }
    rerender(workspace(""));
    expect(container.querySelector("[data-character-single-pose]")).toBeNull();
    expect(cards()).toHaveLength(2);
    fireEvent.keyDown(cards()[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(cards()[1]);
    rerender(workspace("양반다리", false));
    expect(cardIds()).toEqual([pose.id]);
    expect(container.querySelector("[data-character-single-pose]")).toBeNull();
  });

  it("휴대폰에서 필터를 열지 않고 수동 손만 선택하고 예약된 포즈 미리보기를 취소한다", () => {
    const preview = vi.fn();
    const toggle = vi.fn();
    const pose: CharacterSlotEntry = { ...entry("pose:xp_wave_greeting", "인사", "accessory"), slot: "pose",
      apply: { kind: "pose", presetId: "xp_wave_greeting" }, order: 104 };
    const p = props({ compact: true, phone: true, slot: "pose", binding: binding({
      preview, catalog: { ...binding().catalog, entries: [pose] }, poseHands: {
        choices: [{ side: "left", keep: true, blocked: false }], toggle,
      },
    }) });
    render(<CharacterShaperShelf {...p} />);
    const left = screen.getByRole("button", { name: "왼손 유지", pressed: true });
    expect(left.tabIndex).toBe(0);
    expect(left.classList.contains("min-h-11")).toBe(true);
    expect(left.classList.contains("min-w-11")).toBe(true);
    expect(screen.queryByRole("button", { name: "오른손 유지" })).toBeNull();
    const card = cards()[0];
    if (!card) throw new Error("포즈 카드가 없습니다.");
    fireEvent.pointerEnter(card, { pointerType: "mouse" });
    fireEvent.pointerMove(card, { pointerType: "mouse", buttons: 0 });
    fireEvent.click(left);
    advance(180);
    expect(toggle).toHaveBeenCalledWith("left");
    expect(preview).not.toHaveBeenCalled();
    expect(p.onCommitEntry).not.toHaveBeenCalled();
  });

  it.each(["grid", "featured"] as const)("%s에서 미리보기 예약을 취소하고 클릭 순간의 수정키를 보낸다", (kind) => {
    const preview = vi.fn();
    const p = props({ binding: binding({ preview, recipe: { ...recipe, slots: { ...recipe.slots, accessory: [] } } }) });
    render(<CharacterShaperShelf {...p} />);
    const attribute = kind === "grid" ? "data-character-slot-card" : "data-character-shaper-featured";
    const card = document.querySelector<HTMLButtonElement>(`[${attribute}="accessory:glasses"]`);
    if (!card) throw new Error("프리셋 버튼이 없습니다.");
    fireEvent.pointerEnter(card, { pointerType: "mouse" });
    fireEvent.pointerMove(card, { pointerType: "mouse", buttons: 0 });
    fireEvent.click(card, { ctrlKey: true });
    fireEvent.click(card, { metaKey: true });
    fireEvent.click(card, { altKey: true });
    advance(180);
    expect(preview).not.toHaveBeenCalled();
    expect(p.onCommitEntry).toHaveBeenNthCalledWith(1, entries[0], { preserveColor: true, mirrorPose: false });
    expect(p.onCommitEntry).toHaveBeenNthCalledWith(2, entries[0], { preserveColor: true, mirrorPose: false });
    expect(p.onCommitEntry).toHaveBeenNthCalledWith(3, entries[0], { preserveColor: false, mirrorPose: true });
  });

  it("모바일에서는 필터를 접고 카드를 먼저 보여주며 데스크톱 기본 계약을 보존한다", () => {
    const p = props(); const view = render(<CharacterShaperShelf {...p} compact />);
    const toggle = screen.getByRole("button", { name: "필터" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(toggle.getAttribute("aria-controls") ?? "")?.hidden).toBe(true);
    expect(screen.queryByRole("group", { name: "장르 필터" })).toBeNull();
    expect(screen.queryByRole("group", { name: "프리셋 모아보기" })).toBeNull();
    expect(screen.queryByRole("region", { name: "추천" })).toBeNull();
    expect(screen.queryByRole("region", { name: "장착 중" })).toBeNull();
    expect(cards()).toHaveLength(3);
    expect(cards().every((card) => card.dataset.characterSlotCardCompact === "true")).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("group", { name: "장르 필터" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "추천" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "안경 해제" })).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.queryByRole("group", { name: "장르 필터" })).toBeNull();
    view.rerender(<CharacterShaperShelf {...p} />);
    expect(screen.queryByRole("button", { name: "필터" })).toBeNull();
    expect(screen.getByRole("group", { name: "장르 필터" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "추천" })).toBeTruthy();
    expect(cards().every((card) => card.dataset.characterSlotCardCompact === undefined)).toBe(true);
  });

  it("필터와 터치 안내는 번역 키를 사용하고 누락된 문구에는 한국어 기본값을 표시한다", () => {
    translations.set("studio.character.shelf.filters", "Preset filters");
    const p = props({ compact: true });
    const view = render(<CharacterShaperShelf {...p} />);
    expect(screen.getByRole("button", { name: "Preset filters" })).toBeTruthy();
    expect(screen.getByText(/탭하면 바로 적용돼요/u)).toBeTruthy();
    translations.set("studio.character.shelf.interactionHint", "Tap to apply. Scrolling preserves the model.");
    view.rerender(<CharacterShaperShelf {...p} />);
    expect(screen.getByText("Tap to apply. Scrolling preserves the model.")).toBeTruthy();
    expect(screen.queryByText(/탭하면 바로 적용돼요/u)).toBeNull();
  });

  it("모바일 필터를 다시 접어도 필터 조건과 활성 개수를 유지한다", () => {
    const p = props({ compact: true, binding: binding({ evaluate: (item) => ({
      status: item.id === "accessory:glasses" ? "available" : "partial", reason: "지원 범위", missing: [],
    }) }) });
    render(<CharacterShaperShelf {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "필터" }));
    fireEvent.click(screen.getByRole("button", { name: /완전 지원만/u }));
    fireEvent.click(screen.getByRole("button", { name: "필터 · 1" }));
    expect(cardIds()).toEqual(["accessory:glasses"]);
    expect(screen.queryByRole("button", { name: /완전 지원만/u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "필터 · 1" }));
    expect(screen.getByRole("button", { name: /완전 지원만/u }).getAttribute("aria-pressed")).toBe("true");
    expect(p.onCommitEntry).not.toHaveBeenCalled();
  });

  it("모바일 손 적용 범위는 필터를 열지 않아도 선택할 수 있다", () => {
    const p = props({ compact: true, slot: "hand-pose" });
    render(<CharacterShaperShelf {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "왼손" }));
    expect(p.binding.setHandSide).toHaveBeenCalledWith("left");
    expect(screen.getByRole("button", { name: "필터" }).getAttribute("aria-expanded")).toBe("false");
  });

  it.each(["grid", "featured"] as const)("%s 카드는 터치 스크롤과 취소로 미리보기나 적용을 하지 않고 탭만 확정한다", (kind) => {
    const preview = vi.fn();
    const p = props({ binding: binding({ preview, recipe: { ...recipe, slots: { ...recipe.slots, accessory: [] } } }) });
    render(<CharacterShaperShelf {...p} />);
    const selector = kind === "grid" ? '[data-character-slot-card="accessory:glasses"]' : '[data-character-shaper-featured="accessory:glasses"]';
    const button = document.querySelector<HTMLButtonElement>(selector);
    expect(button).not.toBeNull();
    if (!button) throw new Error("프리셋 버튼이 없습니다.");
    fireEvent.pointerEnter(button, { pointerType: "touch" });
    fireEvent.pointerDown(button, { pointerType: "touch", isPrimary: true, clientX: 30, clientY: 30 });
    fireEvent.focus(button);
    advance(180);
    expect(preview).not.toHaveBeenCalled();
    fireEvent.pointerMove(button, { pointerType: "touch", clientX: 30, clientY: 90 });
    fireEvent.pointerCancel(button, { pointerType: "touch" });
    fireEvent.click(button, { detail: 1 });
    advance(180);
    expect(preview).not.toHaveBeenCalled();
    expect(p.onCommitEntry).not.toHaveBeenCalled();
    fireEvent.pointerDown(button, { pointerType: "touch", isPrimary: true, clientX: 30, clientY: 30 });
    fireEvent.pointerUp(button, { pointerType: "touch" });
    fireEvent.click(button, { detail: 1 });
    expect(p.onCommitEntry).toHaveBeenCalledExactlyOnceWith(entries[0]);
    expect(preview).not.toHaveBeenCalled();
  });

  it.each(["grid", "featured"] as const)("%s의 포커스 없는 터치 스크롤 취소 뒤 키보드 진입은 다시 미리 본다", (kind) => {
    const preview = vi.fn();
    const p = props({ binding: binding({ preview, recipe: { ...recipe, slots: { ...recipe.slots, accessory: [] } } }) });
    render(<CharacterShaperShelf {...p} />);
    const selector = kind === "grid" ? '[data-character-slot-card="accessory:glasses"]' : '[data-character-shaper-featured="accessory:glasses"]';
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error("프리셋 버튼이 없습니다.");
    fireEvent.pointerDown(button, { pointerType: "touch", isPrimary: true, clientX: 30, clientY: 30 });
    fireEvent.pointerMove(button, { pointerType: "touch", clientX: 30, clientY: 90 });
    fireEvent.pointerCancel(button, { pointerType: "touch" });
    advance(180);
    expect(preview).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(button);
    if (kind === "grid") {
      const first = cards()[0];
      if (!first) throw new Error("첫 번째 카드가 없습니다.");
      act(() => { first.focus(); });
      fireEvent.keyDown(first, { key: "End" });
    } else {
      const search = screen.getByRole("searchbox");
      act(() => { search.focus(); });
      fireEvent.keyDown(search, { key: "Tab" });
      act(() => { button.focus(); });
    }
    advance(180);
    expect(document.activeElement).toBe(button);
    expect(preview).toHaveBeenCalledExactlyOnceWith(entries[0]);
    expect(p.onCommitEntry).not.toHaveBeenCalled();
  });

  it("추천은 마우스와 키보드로 미리 보고 필터를 접으면 예약된 미리보기를 취소한다", () => {
    const preview = vi.fn();
    const p = props({ compact: true, binding: binding({ preview, recipe: { ...recipe, slots: { ...recipe.slots, accessory: [] } } }) });
    render(<CharacterShaperShelf {...p} />);
    const toggle = screen.getByRole("button", { name: "필터" });
    fireEvent.click(toggle);
    const button = document.querySelector<HTMLButtonElement>('[data-character-shaper-featured="accessory:glasses"]');
    if (!button) throw new Error("추천 버튼이 없습니다.");
    fireEvent.pointerEnter(button, { pointerType: "mouse" }); advance(180);
    expect(preview).not.toHaveBeenCalled();
    fireEvent.pointerMove(button, { pointerType: "mouse", buttons: 0 }); advance(100);
    fireEvent.pointerMove(button, { pointerType: "mouse", buttons: 0 }); advance(80);
    expect(preview).toHaveBeenCalledExactlyOnceWith(entries[0]);
    fireEvent.pointerLeave(button, { pointerType: "mouse" });
    fireEvent.focus(button); advance(180);
    expect(preview).toHaveBeenCalledTimes(2);
    fireEvent.blur(button);
    fireEvent.pointerEnter(button, { pointerType: "mouse" });
    fireEvent.pointerMove(button, { pointerType: "mouse", buttons: 0 });
    fireEvent.click(toggle); advance(180);
    expect(preview).toHaveBeenCalledTimes(2);
    expect(p.onCommitEntry).not.toHaveBeenCalled();
  });

  it("keeps unreviewed garments out of default discovery and recommendations until explicit opt-in", () => {
    const original: CharacterSlotEntry = { ...entry("top:original", "원본 유지", "accessory", true), slot: "top",
      apply: { kind: "costume-original", wardrobeSlot: "top", costumeSlots: ["tops"] } };
    const experimental: CharacterSlotEntry = { ...entry("top:tshirt", "티셔츠", "accessory", true), slot: "top",
      apply: { kind: "wardrobe", slot: "top", itemId: "tshirt", color: "#ffffff" } };
    const b = binding();
    const p = props({ slot: "top", binding: binding({ catalog: { ...b.catalog, entries: [original, experimental] } }) });
    render(<CharacterShaperShelf {...p} />);
    expect(cardIds()).toEqual(["top:original"]);
    expect(document.querySelector('[data-character-shaper-featured="top:tshirt"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "실험 의상 표시" }));
    expect(cardIds()).toEqual(["top:original", "top:tshirt"]);
    expect(p.onCommitEntry).not.toHaveBeenCalled();
    expect(document.querySelector('[data-character-shaper-featured="top:tshirt"]')).toBeNull();
    fireEvent.click(cards()[1]);
    expect(p.onCommitEntry).toHaveBeenCalledWith(experimental);
    fireEvent.click(screen.getByRole("button", { name: "실험 의상 표시" }));
    expect(cardIds()).toEqual(["top:original"]);
  });

  it.each([true, false])("필터를 접었을 때 직접 선택해야 실험 의상을 표시하고 옷은 바꾸지 않는다 (휴대폰 %s)", phone => {
    const original: CharacterSlotEntry = { ...entry("top:original", "원본 유지", "accessory"), slot: "top",
      apply: { kind: "costume-original", wardrobeSlot: "top", costumeSlots: ["tops"] } };
    const experimental: CharacterSlotEntry = { ...entry("top:tshirt", "티셔츠", "accessory"), slot: "top",
      apply: { kind: "wardrobe", slot: "top", itemId: "tshirt", color: "#ffffff" } };
    const sweater: CharacterSlotEntry = { ...entry("top:sweater", "스웨터", "accessory"), slot: "top",
      apply: { kind: "wardrobe", slot: "top", itemId: "sweater", color: "#773344" } };
    const preview = vi.fn();
    const p = props({ slot: "top", phone, compact: true, columns: phone ? 3 : 2,
      binding: binding({ preview, catalog: { ...binding().catalog, entries: [original, experimental, sweater] } }) });
    render(<CharacterShaperShelf {...p} />);
    const filters = screen.getByRole("button", { name: "필터" });
    expect(cardIds()).toEqual(["top:original"]);
    const show = screen.getByRole("button", { name: "실험 의상 표시" });
    expect(show.textContent).toContain("2");
    expect(document.getElementById(show.getAttribute("aria-describedby") ?? "")?.textContent).toContain("겹칠 수 있어요");
    fireEvent.click(show);
    advance(200);
    expect(document.activeElement).toBe(filters);
    expect(cardIds()).toEqual(["top:sweater", "top:original", "top:tshirt"]);
    const note = screen.getByText("실험 의상 · 원고 적용 전 형태 확인");
    const grid = document.querySelector('[data-character-shaper-grid="true"]');
    expect(note.id).not.toBe("");
    expect(grid?.getAttribute("aria-describedby")).toBe(note.id);
    expect(grid?.contains(note)).toBe(false);
    expect(preview).not.toHaveBeenCalled();
    expect(p.onCommitEntry).not.toHaveBeenCalled();
    fireEvent.click(filters);
    fireEvent.click(screen.getByRole("button", { name: "실험 의상 표시" }));
    expect(cardIds()).toEqual(["top:original"]);
  });

  it("세로 휴대폰에서 목록을 내린 뒤에도 필터와 새 검색 결과가 처음부터 보인다", () => {
    render(<CharacterShaperShelf {...props({ phone: true, compact: true, columns: 3 })} />);
    const list = document.querySelector<HTMLElement>("[data-character-shelf-list]");
    if (!list) throw new Error("프리셋 목록이 없습니다.");
    list.scrollTop = 320;
    fireEvent.click(screen.getByRole("button", { name: "필터" }));
    expect(list.scrollTop).toBe(0);
    list.scrollTop = 160;
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "머리핀" } });
    expect(list.scrollTop).toBe(0);
  });

  it("휴대폰 카드에는 추천 이미지를 중복해서 그리지 않고 위아래 화살표로 세 칸씩 이동한다", () => {
    const b = binding();
    const catalog = { ...b.catalog, entries: [...entries, entry("accessory:ring", "반지", "accessory")] };
    render(<CharacterShaperShelf {...props({ phone: true, compact: true, columns: 3, binding: { ...b, catalog } })} />);
    expect(document.querySelector("[data-character-shaper-featured]")).toBeNull();
    const buttons = cards();
    expect(buttons).toHaveLength(4);
    fireEvent.keyDown(buttons[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons[3]);
    fireEvent.keyDown(buttons[3], { key: "ArrowUp" });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("keeps a previously saved experimental selection visible without silently replacing it", () => {
    const experimental: CharacterSlotEntry = { ...entry("top:tshirt", "티셔츠", "accessory", true), slot: "top",
      apply: { kind: "wardrobe", slot: "top", itemId: "tshirt", color: "#ffffff" } };
    const b = binding();
    const p = props({ slot: "top", binding: binding({ catalog: { ...b.catalog, entries: [experimental] },
      recipe: { ...recipe, slots: { ...recipe.slots, top: "top:tshirt" } } }) });
    render(<CharacterShaperShelf {...p} />);
    expect(cardIds()).toEqual(["top:tshirt"]);
    expect(screen.getByRole("button", { name: "실험 의상 표시" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("실험 의상 · 원고 적용 전 형태 확인")).not.toBeNull();
    expect(p.onCommitEntry).not.toHaveBeenCalled();
  });

  it("provides all fifteen slots without asserting a partial fixture into a complete recipe", () => {
    expect(Object.keys(recipe.slots).sort()).toEqual([...CHARACTER_SLOT_KINDS].sort());
  });
  it("preserves explicit catalog order ahead of the Korean label tie-break", () => {
    const h = binding();
    const ordered = h.catalog.entries.map((item) => ({ ...item, order: item.id === "accessory:glasses" ? -1 : 0 }));
    render(<CharacterShaperShelf {...props({ binding: { ...h, catalog: { ...h.catalog, entries: ordered } } })} />);
    fireEvent.click(screen.getByRole("button", { name: "선택됨" }));
    expect(cardIds()).toEqual(["accessory:glasses", "accessory:hat"]);
  });
  it("cancels stale search when switching slots whose external queries are both empty", () => {
    const p = props(); const view = render(<CharacterShaperShelf {...p} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "안" } });
    view.rerender(<CharacterShaperShelf {...p} slot="hand-pose" />); advance();
    expect(p.onQueryChange).not.toHaveBeenCalled();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(cardIds()).toEqual(["hand-pose:peace"]);
  });
  it("does not publish partial IME composition", () => {
    const p = props(); render(<CharacterShaperShelf {...p} />); const search = screen.getByRole("searchbox");
    fireEvent.compositionStart(search); fireEvent.change(search, { target: { value: "안경" } }); advance();
    expect(p.onQueryChange).not.toHaveBeenCalled(); fireEvent.compositionEnd(search); advance();
    expect(p.onQueryChange).toHaveBeenCalledTimes(1); expect(p.onQueryChange).toHaveBeenCalledWith("안경");
  });
  it("does not restart debounce on unrelated host callback identity changes", () => {
    const p = props(); const view = render(<CharacterShaperShelf {...p} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "모자" } }); advance(80);
    const nextCallback = vi.fn(); view.rerender(<CharacterShaperShelf {...p} onQueryChange={nextCallback} />); advance(41);
    expect(p.onQueryChange).not.toHaveBeenCalled(); expect(nextCallback).toHaveBeenCalledTimes(1); expect(nextCallback).toHaveBeenCalledWith("모자");
  });
  it("clears search before the shell handles Escape", () => {
    const shell = vi.fn(() => true); const release = pushCharacterShaperKeyLayer(shell, window);
    try {
      const p = props(); render(<CharacterShaperShelf {...p} />); const search = screen.getByRole("searchbox");
      fireEvent.change(search, { target: { value: "안" } }); fireEvent.keyDown(search, { key: "Escape" });
      expect(shell).not.toHaveBeenCalled(); expect(p.onQueryChange).toHaveBeenCalledWith("");
    } finally { release(); }
  });
  it("bookmarks without committing a scene change and reuses those bookmarks", () => {
    const p = props(); render(<CharacterShaperShelf {...p} />);
    const favorite = screen.getByRole("button", { name: "모자 즐겨찾기 추가" });
    expect(favorite.classList.contains("size-11")).toBe(true);
    expect(favorite.classList.contains("pointer-coarse:opacity-100")).toBe(true);
    fireEvent.click(favorite);
    expect(p.onCommitEntry).not.toHaveBeenCalled(); expect(p.binding.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "즐겨찾기" }));
    expect(cardIds()).toEqual(["accessory:hat"]);
    expect(JSON.parse(localStorage.getItem(CHARACTER_FAVORITES_KEY) ?? "null")).toEqual({ version: 1, ids: ["accessory:hat"] });
  });
  it("shows every selected accessory in the catalog's Korean label tie-break order", () => {
    render(<CharacterShaperShelf {...props()} />); fireEvent.click(screen.getByRole("button", { name: "선택됨" }));
    expect(cardIds()).toEqual(["accessory:hat", "accessory:glasses"]);
  });
  it("excludes partial and unavailable entries only after explicit full-support filtering", () => {
    const p = props({ binding: binding({ evaluate: (item) => ({
      status: item.id === "accessory:glasses" ? "available" : item.id === "accessory:hat" ? "partial" : "unavailable",
      reason: "지원 범위", missing: [],
    }) }) });
    render(<CharacterShaperShelf {...p} />); expect(cards()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: /완전 지원만/u })); expect(cardIds()).toEqual(["accessory:glasses"]);
  });
  it("refreshes support filtering after a model change", () => {
    const p = props(); const view = render(<CharacterShaperShelf {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /완전 지원만/u }));
    view.rerender(<CharacterShaperShelf {...p} binding={binding({ evaluate: (item) => ({
      status: item.id === "accessory:hat" ? "available" : "unavailable", reason: null, missing: [],
    }) })} />);
    expect(cardIds()).toEqual(["accessory:hat"]);
  });
  it.each([{ busyReason: "캡처 중" }, { compareActive: true }])("guards cards, featured selections and removals while locked: %j", (lock) => {
    const p = props({ binding: binding(lock) }); render(<CharacterShaperShelf {...p} />);
    fireEvent.click(cards()[0]!);
    fireEvent.click(document.querySelector<HTMLElement>("[data-character-shaper-featured]")!);
    fireEvent.click(screen.getByRole("button", { name: "안경 해제" }));
    expect(p.onCommitEntry).not.toHaveBeenCalled(); expect(p.binding.remove).not.toHaveBeenCalled();
    expect(cards()[0]?.getAttribute("aria-disabled")).toBe("true");
  });
  it("disables hand-side mutations while comparing", () => {
    const p = props({ slot: "hand-pose", binding: binding({ compareActive: true }) }); render(<CharacterShaperShelf {...p} />);
    const button = screen.getByRole("button", { name: "왼손" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true); fireEvent.click(button); expect(p.binding.setHandSide).not.toHaveBeenCalled();
  });
  it("returns focus to search after removing the last visible favorite", () => {
    localStorage.setItem(CHARACTER_FAVORITES_KEY, JSON.stringify({ version: 1, ids: ["accessory:hat"] }));
    render(<CharacterShaperShelf {...props()} />); fireEvent.click(screen.getByRole("button", { name: "즐겨찾기" }));
    fireEvent.click(screen.getByRole("button", { name: "모자 즐겨찾기 해제" }));
    expect(cards()).toHaveLength(0); expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });
  it("does not nest favorite actions inside selectable card buttons", () => {
    render(<CharacterShaperShelf {...props()} />); expect(document.querySelectorAll("button button")).toHaveLength(0);
  });
  it("offers an explicit save retry after quota failure without changing the scene", () => {
    const p = props(); render(<CharacterShaperShelf {...p} />);
    const write = vi.spyOn(Storage.prototype, "setItem");
    try {
      write.mockImplementationOnce(() => { throw new DOMException("quota", "QuotaExceededError"); });
      fireEvent.click(screen.getByRole("button", { name: "모자 즐겨찾기 추가" }));
      expect(screen.getByRole("button", { name: "즐겨찾기 저장 다시 시도" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "즐겨찾기 저장 다시 시도" }));
      expect(screen.queryByRole("button", { name: "즐겨찾기 저장 다시 시도" })).toBeNull();
      expect(JSON.parse(localStorage.getItem(CHARACTER_FAVORITES_KEY) ?? "null").ids).toContain("accessory:hat");
      expect(p.onCommitEntry).not.toHaveBeenCalled(); expect(p.binding.commit).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
    }
  });

});
