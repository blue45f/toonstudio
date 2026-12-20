// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState } from "react";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  characterAccessoryEntry, projectCharacterAccessories, readCharacterAccessoryItems,
} from "../sculpt-workspace/character-accessory-settings";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { CharacterShaperHairInspector } from "../sculpt-workspace/CharacterSculptHairInspector";
import { STUDIO_VRM_HAIR_CLIPS } from "../../vrm/studio-vrm-hair-clips";
import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import { createCharacterPartPreset } from "../presets/character-part-preset";
import { applyCharacterDocumentToHost } from "../runtime/character-document-host-runtime";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

import { useI18n } from "@/shared/lib/i18n";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
}));

function item(id: string, uid: string) {
  const prop = createPropInstance(id, uid);
  if (!prop) throw new Error("소품을 찾지 못했어요.");
  return prop;
}

function card(propId: string) {
  const entry = characterAccessoryEntry(propId);
  if (!entry) throw new Error("액세서리 카드를 찾지 못했어요.");
  return entry;
}

function useAccessoryHost(initial: PropInstance[] = [], supported = true, failSelection = false) {
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [vrmPropItems, setVrmPropItems] = useState(initial);
  const [selectedVrmPropUid, select] = useState<string | null>(null);
  const vrm = useMemo(() => {
    const scene = new Group();
    return { scene, ...(supported ? { humanoid: { humanBones: { hips: { node: scene } } } } : {}) };
  }, [supported]);
  return vrmPoserHostFixture({
    activeModelId: "user:story-actor", status: "ready", vrm, avatarForgeState, handleAvatarForgeChange,
    transparentBackground: true, vrmPropItems, setVrmPropItems, selectedVrmPropUid,
    setSelectedVrmPropUid: (uid: string | null) => {
      if (failSelection && uid) throw new Error("선택 실패");
      select(uid);
    },
    removeVrmProp: (uid: string) => {
      setVrmPropItems(items => items.filter(prop => prop.uid !== uid));
      select(current => current === uid ? null : current);
    },
  });
}

function useFixture(initial?: PropInstance[], supported?: boolean, failSelection?: boolean) {
  const h = useAccessoryHost(initial, supported, failSelection);
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
  return { h, runtime, workbench, binding: workbench.binding };
}

function fixture(initial?: PropInstance[], supported?: boolean, failSelection?: boolean) {
  const hook = renderHook(() => useFixture(initial, supported, failSelection));
  const state = () => hook.result.current;
  const ready = () => waitFor(() => {
    expect(state().workbench.authoring.hydrated).toBe(true);
    expect(state().workbench.hostRuntime.pending).toBe(false);
    expect(state().workbench.hostRuntime.error).toBeNull();
  });
  const props = () => state().h.vrmPropItems;
  return { state, props, ready };
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("문서 권한을 사용하는 캐릭터 작업실의 액세서리", () => {
  it("헤어에서 머리핀을 꽂고 옮기고 채색하고 빼도 원고와 소품의 한 단계 이력을 공유한다", async () => {
    const phone = item("smartphone", "hand");
    const glasses = item("glasses", "glasses");
    const { state, props, ready } = fixture([phone, glasses]);
    await ready();
    const originalHair = state().h.avatarForgeState.hair;
    const before = state().binding.history.length;
    const inspector = () => <CharacterShaperHairInspector h={state().h} binding={state().binding} locked={false} />;
    const panel = render(inspector());
    const refresh = async (edits: number) => {
      await ready();
      panel.rerender(inspector());
      expect(state().binding.history.length).toBe(before + edits);
      expect(state().h.avatarForgeState.hair).toEqual(originalHair);
      expect(props()).toEqual(expect.arrayContaining([phone, glasses]));
    };
    const summary = screen.getByText("머리 장식", { selector: "summary" });
    expect(summary.closest("details")?.open).toBe(false);
    fireEvent.click(summary);
    const pick = (label: string) => within(screen.getByRole("group", { name: "머리핀 선택" })).getByRole("button", { name: label });
    expect(screen.queryByRole("button", { name: "안경 빼기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "스마트폰 빼기" })).toBeNull();
    for (const clip of STUDIO_VRM_HAIR_CLIPS) {
      const choice = pick(clip.label);
      expect(choice.querySelector("img")?.getAttribute("src")).toBe(clip.thumbnailUrl);
      expect(choice.getAttribute("aria-pressed")).toBe("false");
    }
    fireEvent.click(pick("동백 머리핀"));
    await refresh(1);
    expect(pick("동백 머리핀").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "동백 머리핀 오른쪽 관자놀이" }));
    await refresh(2);
    const hex = screen.getByRole("textbox", { name: "동백 머리핀 꽃잎 색 HEX 값" });
    fireEvent.change(hex, { target: { value: "#642F82" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    await refresh(3);
    const right = props().find(prop => prop.propId === "petalHairClip");
    expect(right).toMatchObject({ color: "#642f82", rig: { anchorId: "right-temple" } });
    fireEvent.click(pick("별달 머리핀"));
    await refresh(4);
    const pair = props();
    expect(state().workbench.document.recipe.accessories.flatMap(readCharacterAccessoryItems))
      .toEqual([glasses, right, expect.objectContaining({ propId: "lunarHairClip" })]);
    fireEvent.click(pick("교복 리본핀"));
    await refresh(5);
    expect(props()).toHaveLength(4);
    expect(props()).toEqual(expect.arrayContaining([right, expect.objectContaining({ propId: "ribbonHairClip" })]));
    act(() => state().binding.undo());
    await refresh(4);
    expect(new Set(props())).toEqual(new Set(pair));
    fireEvent.click(screen.getByRole("button", { name: "동백 머리핀 빼기" }));
    await refresh(5);
    expect(props()).not.toContainEqual(right);
    act(() => state().binding.undo());
    await refresh(4);
    expect(new Set(props())).toEqual(new Set(pair));
    act(() => state().binding.redo());
    await refresh(5);
    fireEvent.click(pick("별달 머리핀"));
    await refresh(6);
    expect(props()).toEqual([phone, glasses]);
  });

  it("헤어에서 비교·미리보기 중에 핀을 잠그고 영어로도 같은 핀을 안내한다", async () => {
    const clip = item("ribbonHairClip", "pin");
    const { state, ready } = fixture([clip]);
    await ready();
    const originalLang = useI18n.getState().lang;
    try {
      act(() => useI18n.setState({ lang: "en" }));
      const inspector = (compareActive: boolean, previewEntryId: string | null) => (
        <CharacterShaperHairInspector h={state().h} binding={{ ...state().binding, compareActive, previewEntryId }} locked={false} />
      );
      const panel = render(inspector(true, null));
      fireEvent.click(screen.getByText("Hair accessories", { selector: "summary" }));
      const buttons = () => ["School ribbon hair clip", "School ribbon hair clip Right temple", "Remove School ribbon hair clip"]
        .map(name => screen.getByRole("button", { name }));
      expect(buttons().every(button => button.hasAttribute("disabled"))).toBe(true);
      panel.rerender(inspector(false, "hair:short"));
      expect(buttons().every(button => button.hasAttribute("disabled"))).toBe(true);
      expect(screen.getByRole("textbox", { name: "School ribbon hair clip Ribbon fabric color HEX value" }).hasAttribute("disabled")).toBe(true);
      panel.rerender(inspector(false, null));
      expect(buttons().every(button => !button.hasAttribute("disabled"))).toBe(true);
    } finally {
      act(() => useI18n.setState({ lang: originalLang }));
    }
  });

  it("머리핀을 교체하거나 반대편으로 옮길 때 그 자리의 핀만 바꾸고 원고와 착용 상태를 함께 복원한다", async () => {
    const hand = item("smartphone", "phone");
    const left = item("petalHairClip", "first");
    const right = item("petalHairClip", "second");
    if (!left.rig || !right.rig) throw new Error("머리핀 리그 누락");
    left.color = "#805286";
    left.rig.deltaPosition = [0.002, 0.001, -0.002];
    right.rig.anchorId = "right-temple";
    right.rig.deltaScale = 1.2;
    const original = [hand, left, right];
    const { state, props, ready } = fixture(original);
    await ready();
    const before = state().binding.history.length;
    const saved = state().workbench.authoring.exportJson();
    const moon = card("lunarHairClip");
    act(() => { expect(state().binding.preview?.(moon).ok).toBe(true); });
    await ready();
    expect(props()).toEqual([hand, right, expect.objectContaining({ propId: "lunarHairClip" })]);
    act(() => state().binding.cancelPreview?.());
    await ready();
    expect(props()).toEqual(original);
    expect(state().binding.history.length).toBe(before);

    act(() => { expect(state().binding.commit(moon).ok).toBe(true); });
    await ready();
    const lunar = props().find(candidate => candidate.propId === "lunarHairClip");
    if (!lunar?.rig) throw new Error("별달 머리핀 누락");
    expect(props()).toEqual([hand, right, lunar]);
    const pair = state().workbench.document.recipe.accessories;
    expect(pair.flatMap(readCharacterAccessoryItems)).toEqual([right, lunar]);
    expect(state().binding.history.length).toBe(before + 1);
    const label = "별달 머리핀 오른쪽 관자놀이";
    act(() => { expect(state().binding.commitAccessory?.(lunar, { kind: "clip-side", side: "right" }, label).ok).toBe(true); });
    await ready();
    const moved = { ...lunar, rig: { ...lunar.rig, anchorId: "right-temple" } };
    expect(props()).toEqual([hand, moved]);
    expect(state().binding.recipe.slots.accessory).toEqual([moon.id]);
    expect(state().binding.history.length).toBe(before + 2);
    act(() => state().binding.undo());
    await ready();
    expect(state().workbench.document.recipe.accessories).toEqual(pair);
    expect(new Set(props())).toEqual(new Set([hand, right, lunar]));
    expect(state().binding.history.redoLabel).toBe(label);
    act(() => state().binding.redo());
    await ready();
    expect(props()).toEqual([hand, moved]);
    await act(async () => { expect(await state().workbench.authoring.importJson(saved)).toBe(true); });
    await ready();
    expect(props()).toEqual(original);
  });

  it("동백 머리핀 둘 중 하나의 위치만 바꾸고 기존 색·회전·크기·보정과 손 소품을 한 단계로 복원한다", async () => {
    const first = item("petalHairClip", "first");
    const phone = item("smartphone", "hand");
    const clip = item("petalHairClip", "second");
    if (!clip.rig) throw new Error("머리핀 리그 누락");
    clip.color = "#7c426d";
    clip.rig.deltaPosition = [0.004, 0.005, 0.001];
    clip.rig.deltaRotationDeg = [-5, 6, 2];
    clip.rig.deltaScale = 1.2;
    const right = { ...clip, rig: { ...clip.rig, anchorId: "right-temple" } };
    const { state, props, ready } = fixture([first, phone, clip]);
    await ready();
    const before = state().binding.history.length;
    const label = "동백 머리핀 2 오른쪽 관자놀이";
    const move = () => act(() => {
      expect(state().binding.commitAccessory?.(clip, { kind: "clip-side", side: "right" }, label).ok).toBe(true);
    });
    move();
    await ready();
    expect(props()).toEqual([first, phone, right]);
    const [selection] = state().workbench.document.recipe.accessories;
    expect(readCharacterAccessoryItems(selection)).toEqual([first, right]);
    move();
    await ready();
    expect(state().binding.history.length).toBe(before + 1);
    act(() => state().binding.undo());
    await ready();
    expect(props()).toEqual([first, phone, clip]);
    expect(state().binding.history.redoLabel).toBe(label);
    act(() => state().binding.redo());
    await ready();
    expect(props()).toEqual([first, phone, right]);
  });

  it("사용자 모델에서 장착·색·리그 크기·해제를 각각 한 단계로 기록하고 되돌리기와 다시 실행으로 복원한다", async () => {
    const { state, props, ready } = fixture();
    await ready();
    const before = state().binding.history.length;
    act(() => { expect(state().binding.commit(card("glasses")).ok).toBe(true); });
    await ready();
    const original = props()[0];
    expect(original).toMatchObject({ propId: "glasses", rig: { deltaScale: 0.9 } });
    act(() => { expect(state().binding.commitAccessory?.(original, { kind: "color", color: "#a62454" }, "안경 색").ok).toBe(true); });
    await ready();
    expect(props()[0]).toEqual({ ...original, color: "#a62454" });
    act(() => { expect(state().binding.commitAccessory?.(props()[0], { kind: "scale", scale: 1.4 }, "안경 크기").ok).toBe(true); });
    await ready();
    const edited = { ...original, color: "#a62454", rig: { ...original.rig, deltaScale: 1.4 } };
    expect(props()[0]).toEqual(edited);
    act(() => { expect(state().binding.commitAccessory?.(props()[0], { kind: "remove" }, "안경 빼기").ok).toBe(true); });
    await ready();
    expect(props()).toEqual([]);
    expect(state().workbench.document.recipe.accessories).toEqual([]);
    expect(state().binding.history.length).toBe(before + 4);

    for (const expected of [[edited], [{ ...original, color: "#a62454" }], [original], []]) {
      act(() => state().binding.undo());
      await ready();
      expect(props()).toEqual(expected);
    }
    for (const expected of [[original], [{ ...original, color: "#a62454" }], [edited], []]) {
      act(() => state().binding.redo());
      await ready();
      expect(props()).toEqual(expected);
    }
  });

  it("같은 카드 두 개의 일반·리그 인스턴스를 구분하고 변형 및 파츠 복원에서 손 소품을 보존한다", async () => {
    const { rig: _rig, ...plain } = item("glasses", "first");
    const phone = item("smartphone", "hand");
    const second = item("glasses", "second");
    const { state, props, ready } = fixture([plain, phone, second]);
    await ready();
    const original = state().workbench.authoring.exportJson();
    const preset = createCharacterPartPreset({
      presetId: "original-pair", name: "두 안경", kind: "slot", slot: "accessory", scope: "personal", document: state().workbench.document,
    });
    const customize = async () => {
      act(() => { expect(state().binding.commitAccessory?.(plain, { kind: "scale", scale: 1.7 }, "크기").ok).toBe(true); });
      await ready();
      act(() => { expect(state().binding.commitAccessory?.(second, { kind: "color", color: "#4965a8" }, "색").ok).toBe(true); });
      await ready();
      expect(props()).toEqual([{ ...plain, scale: 1.7 }, phone, { ...second, color: "#4965a8" }]);
    };
    await customize();
    const changed = state().workbench.authoring.exportJson();
    await act(async () => { expect(await state().workbench.authoring.importJson(original)).toBe(true); });
    await ready();
    expect(props()).toEqual([plain, phone, second]);
    await act(async () => { expect(await state().workbench.authoring.importJson(changed)).toBe(true); });
    await ready();
    expect(props()).toEqual([{ ...plain, scale: 1.7 }, phone, { ...second, color: "#4965a8" }]);
    act(() => { expect(state().binding.commitPreset(preset, state().workbench.document).ok).toBe(true); });
    await ready();
    expect(props()).toEqual([plain, phone, second]);
    act(() => { expect(state().binding.commitAccessory?.(second, { kind: "remove" }, "한 개 빼기").ok).toBe(true); });
    await ready();
    expect(props()).toEqual([plain, phone]);
    expect(state().binding.recipe.slots.accessory).toEqual([card("glasses").id]);
    const oneLeft = state().workbench.authoring.exportJson();
    act(() => state().binding.undo());
    await ready();
    await act(async () => { expect(await state().workbench.authoring.importJson(oneLeft)).toBe(true); });
    await ready();
    const before = state().binding.history.length;
    act(() => { expect(state().binding.commitAccessory?.(second, { kind: "scale", scale: 2 }, "사라진 안경").ok).toBe(false); });
    expect(state().binding.history.length).toBe(before);
    expect(props()).toEqual([plain, phone]);
    act(() => { expect(state().binding.commit(card("glasses")).ok).toBe(true); });
    await ready();
    expect(props()).toEqual([phone]);
  });

  it("지원하지 않는 뼈대에서는 기존 소품과 원고를 변경하지 않는다", async () => {
    const original = item("glasses", "custom");
    const { state, props, ready } = fixture([original], false);
    await ready();
    const before = state().workbench.authoring.exportJson();
    act(() => {
      expect(state().binding.commitAccessory?.(original, { kind: "remove" }, "안경 빼기").ok).toBe(false);
      expect(state().binding.commit(card("sunglasses")).ok).toBe(false);
    });
    const base = state().workbench.documentV3;
    const removed = { ...base, recipe: { ...base.recipe, accessories: [] } };
    await act(async () => { expect(await state().workbench.authoring.importJson(JSON.stringify(removed))).toBe(false); });
    expect(state().workbench.authoring.exportJson()).toBe(before);
    expect(props()).toEqual([original]);
  });

  it("미리보기 중의 편집과 지원하지 않는 프리셋, 손 소품과 식별자가 겹치는 복원을 거부한다", async () => {
    const original = item("glasses", "first");
    const hand = item("smartphone", "hand");
    const { state, props, ready } = fixture([original, hand]);
    await ready();
    const { document, documentV3 } = state().workbench;
    act(() => { expect(state().binding.preview?.(card("sunglasses")).ok).toBe(true); });
    await ready();
    act(() => { expect(state().binding.commitAccessory?.(original, { kind: "remove" }, "안경 빼기").ok).toBe(false); });
    act(() => state().binding.cancelPreview?.());
    await ready();
    act(() => {
      expect(state().binding.commitAccessory?.(original, { kind: "scale", scale: 9 }, "범위를 넘은 크기").ok).toBe(false);
      expect(state().binding.commitAccessory?.(original, { kind: "color", color: "red" }, "지원하지 않는 색").ok).toBe(false);
      expect(state().binding.commitAccessory?.(original, { kind: "clip-side", side: "right" }, "안경 위치").ok).toBe(false);
    });
    const preset = createCharacterPartPreset({ presetId: "my-props", name: "안경", kind: "slot", slot: "accessory", scope: "personal", document });
    const selection = document.recipe.accessories[0];
    const collision = projectCharacterAccessories([selection], [{ ...original, uid: hand.uid }])[0];
    for (const invalid of [{ ...selection, overrides: { "other.scale": 1 } }, { ...selection, entryId: "accessory:missing" }, collision]) {
      const invalidPreset = { ...preset, payload: { ...preset.payload, selections: [invalid] } };
      act(() => { expect(state().binding.commitPreset(invalidPreset, document).ok).toBe(false); });
      const target = { ...documentV3, recipe: { ...documentV3.recipe, accessories: [invalid] } };
      await act(async () => { expect(await state().workbench.authoring.importJson(JSON.stringify(target))).toBe(false); });
      const receipt = applyCharacterDocumentToHost({ target, current: document, h: state().h, binding: state().runtime });
      expect(receipt).toMatchObject({ ok: false, pending: false });
    }
    expect(state().workbench.document.recipe.accessories).toEqual([selection]);
    expect(props()).toEqual([original, hand]);
  });

  it("새 착용은 채색 개정판을 쓰고 기존 원고의 염색 가능한 원본은 유지한다", async () => {
    const original = { ...item("crown", "old"), color: "#4477aa" };
    const { state, props, ready } = fixture([original]);
    await ready();
    const saved = state().workbench.authoring.exportJson();
    act(() => { expect(state().binding.commit(card("crown")).ok).toBe(true); });
    await ready();
    act(() => { expect(state().binding.commit(card("crown")).ok).toBe(true); });
    await ready();
    expect(props()[0]).toMatchObject({ propId: "crown_painted_v1", color: null });
    act(() => { expect(state().binding.commitAccessory?.(props()[0], { kind: "color", color: "#112233" }, "고정 재질").ok).toBe(false); });
    await act(async () => { expect(await state().workbench.authoring.importJson(saved)).toBe(true); });
    await ready();
    expect(props()).toEqual([original]);
    act(() => { expect(state().runtime.replay([{ kind: "prop-add", propId: "scarf", color: "#123456" }]).ok).toBe(false); });
    await ready();
    expect(props()).toEqual([original]);
  });

  it("소품 재생 중 선택이 실패하면 이전 소품과 선택으로 롤백한다", async () => {
    const phone = item("smartphone", "hand");
    const { state, props, ready } = fixture([phone], true, true);
    await ready();
    const selection = projectCharacterAccessories([
      { entryId: card("glasses").id, catalogRevision: "1", entryVersion: "1", providerId: "toonstudio" },
    ], [item("glasses", "new")])[0];
    expect(readCharacterAccessoryItems(selection)).toHaveLength(1);
    act(() => {
      expect(state().runtime.replay([{ kind: "prop-add", propId: "glasses", selection }])).toMatchObject({ ok: false, reason: "선택 실패" });
    });
    await ready();
    expect(props()).toEqual([phone]);
    expect(state().h.selectedVrmPropUid).toBeNull();
    expect(state().binding.history.length).toBe(0);
  });
});

it("독립 작업실에서도 새 핀을 착용하면 기존 위치만 교체하고 인스턴스 선택까지 한 번에 복구한다", () => {
  const petal = item("petalHairClip", "petal");
  petal.color = "#984050";
  const { result } = renderHook(() => {
    const h = useAccessoryHost([petal]);
    return { h, binding: useCharacterShaperBinding(h) };
  });
  act(() => result.current.h.setSelectedVrmPropUid(petal.uid));
  act(() => { expect(result.current.binding.commit(card("lunarHairClip")).ok).toBe(true); });
  const [lunar] = result.current.h.vrmPropItems;
  expect(result.current.h.vrmPropItems).toEqual([expect.objectContaining({ propId: "lunarHairClip" })]);
  expect(result.current.h.selectedVrmPropUid).toBe(lunar.uid);
  expect(result.current.binding.history.length).toBe(1);
  act(() => result.current.binding.undo());
  expect(result.current.h.vrmPropItems).toEqual([petal]);
  expect(result.current.h.selectedVrmPropUid).toBe(petal.uid);
  act(() => result.current.binding.redo());
  expect(result.current.h.vrmPropItems).toEqual([lunar]);
  expect(result.current.h.selectedVrmPropUid).toBe(lunar.uid);
});

it("독립 작업실에서도 머리핀 위치 변경과 재선택을 실행 취소·다시 실행 한 번으로 처리한다", () => {
  const clip = item("petalHairClip", "clip");
  const rightRibbon = item("ribbonHairClip", "ribbon");
  if (!rightRibbon.rig) throw new Error("리본핀 리그 누락");
  rightRibbon.rig.anchorId = "right-temple";
  const phone = item("smartphone", "phone");
  const { result } = renderHook(() => {
    const h = useAccessoryHost([phone, clip, rightRibbon]);
    return { h, binding: useCharacterShaperBinding(h) };
  });
  const label = "동백 머리핀 오른쪽 관자놀이";
  for (let i = 0; i < 2; i++) {
    act(() => { expect(result.current.binding.commitAccessory?.(clip, { kind: "clip-side", side: "right" }, label).ok).toBe(true); });
  }
  const right = { ...clip, rig: { ...clip.rig, anchorId: "right-temple" } };
  expect(result.current.h.vrmPropItems).toEqual([phone, right]);
  expect(result.current.binding.history.length).toBe(1);
  act(() => result.current.binding.undo());
  expect(result.current.h.vrmPropItems).toEqual([phone, clip, rightRibbon]);
  expect(result.current.binding.history.redoLabel).toBe(label);
  act(() => result.current.binding.redo());
  expect(result.current.h.vrmPropItems).toEqual([phone, right]);
});
