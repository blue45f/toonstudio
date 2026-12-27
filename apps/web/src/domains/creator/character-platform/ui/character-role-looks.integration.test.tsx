// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { Group, Mesh, MeshBasicMaterial } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyAvatarForgeBodyPreset, createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { classifyMeshName, type CostumeState } from "../../vrm/studio-vrm-costume";
import { applyStudioVrmCostumeState } from "../../vrm/studio-vrm-costume-runtime";
import { HAIR_CLIP_ANCHORS, hairClipSide, type HairClipSide } from "../../vrm/studio-vrm-prop-anchors";
import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import {
  applyWardrobeItemSelection, mergeWardrobeCostumeVisibility, type WardrobeEquip, type WardrobeSlot, type WardrobeState,
} from "../../vrm/studio-vrm-wardrobe";
import { listWardrobeItemRegions } from "../../vrm/studio-vrm-wardrobe-regions";
import { serializeCharacterDocumentV3, validateCharacterDocumentV3 } from "../document/character-document-document";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { readCharacterAccessoryItems } from "../sculpt-workspace/character-accessory-settings";
import { CHARACTER_ROLE_LOOKS } from "../sculpt-workspace/character-role-looks";
import { CharacterRoleLooks } from "../sculpt-workspace/CharacterRoleLooks";
import { CharacterShaperShelf } from "../sculpt-workspace/CharacterSculptShelf";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

import { useI18n } from "@/shared/lib/i18n";

const database = vi.hoisted(() => new Map<string, string>());
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.delete(`${namespace}/${key}`); },
  }) }),
}));

function prop(id: string, uid: string) {
  const item = createPropInstance(id, uid);
  if (!item) throw new Error("장식이 등록되지 않았어요.");
  return item;
}

function myClip(id: string, side: HairClipSide): PropInstance {
  const item = prop(id, `my-clip-${side}`);
  if (!item.rig) throw new Error("머리핀에 부착 위치가 없어요.");
  return { ...item, color: "#7852b3", rig: { ...item.rig, anchorId: HAIR_CLIP_ANCHORS[side], deltaScale: 1.1 } };
}

function useFixture({ ready = true, iris = false, items = [], costume, wardrobe = {} }: {
  ready?: boolean; iris?: boolean; items?: PropInstance[]; costume?: CostumeState; wardrobe?: WardrobeState;
}) {
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [wardrobeState, setWardrobeState] = useState<WardrobeState>(wardrobe);
  const [costumeState, updateCostume] = useState<CostumeState>(costume ?? { hidden: [], recolor: {} });
  const costumeMeshes = useMemo(() => ["UnderShirt", "Shirt", "Jacket", "Pants", "Dress", "Boots"].map(key => {
    const { slot } = classifyMeshName(key);
    if (!slot) throw new Error("원본 의상 슬롯이 없어요.");
    const mesh = new Mesh(undefined, new MeshBasicMaterial({ name: key }));
    mesh.name = key;
    return { key, slot, label: key, mesh };
  }), []);
  const [vrmPropItems, setVrmPropItems] = useState(items);
  const [selectedVrmPropUid, setSelectedVrmPropUid] = useState<string | null>(null);
  const vrm = useMemo(() => {
    const scene = new Group();
    scene.add(...costumeMeshes.map(entry => entry.mesh));
    if (iris) scene.add(new Mesh(undefined, new MeshBasicMaterial({ name: "Iris" })));
    return { scene, humanoid: { humanBones: { hips: { node: scene } } } };
  }, [iris, costumeMeshes]);
  const host = vrmPoserHostFixture({
    activeModelId: "user:role-actor", status: "ready", vrm, avatarForgeState, handleAvatarForgeChange,
    transparentBackground: true, customColors, setCustomColors, wardrobeState, setWardrobeState,
    wardrobeMetrics: ready ? {} : null, costumeState, updateCostume, costumeMeshes, wardrobeAutoHide: true,
    equipWardrobeItem: (slot: WardrobeSlot, itemId: string | null) =>
      setWardrobeState(current => applyWardrobeItemSelection(current, slot, itemId)),
    updateWardrobeEquip: (slot: WardrobeSlot, patch: Partial<WardrobeEquip>) =>
      setWardrobeState(current => {
        const equip = current[slot];
        return equip ? { ...current, [slot]: { ...equip, ...patch } } : current;
      }),
    vrmPropItems, setVrmPropItems, selectedVrmPropUid, setSelectedVrmPropUid,
    removeVrmProp: (uid: string) => {
      setVrmPropItems(current => current.filter(item => item.uid !== uid));
      setSelectedVrmPropUid(current => current === uid ? null : current);
    },
  });
  const runtime = useCharacterShaperBinding(host, { runtimeOnly: true });
  const { authoring, binding, hostRuntime } = useCharacterPlatformWorkbench(host, runtime, { documentAuthority: true });
  return { host, binding, hostRuntime, document: authoring.snapshot.document, hydrated: authoring.hydrated };
}

async function fixture(options: Parameters<typeof useFixture>[0] = {}) {
  const hook = renderHook(() => useFixture(options));
  const state = () => hook.result.current;
  const settle = async (action?: () => void) => {
    if (action) act(action);
    await waitFor(() => {
      expect(state().hydrated).toBe(true);
      expect(state().hostRuntime.error).toBeNull();
      expect(state().hostRuntime.pending).toBe(false);
    });
  };
  await settle();
  return { state, settle };
}

beforeEach(() => database.clear());
afterEach(cleanup);

describe("배역에 맞춰 옷과 외형을 함께 바꾸기", () => {
  it.each(CHARACTER_ROLE_LOOKS)("$name.ko 카드를 한 단계로 적용하고 비교·취소·복원한다", async look => {
    const phone = prop("smartphone", "phone");
    const wardrobe: WardrobeState = look.id === "rain-traveler" ? {} : {
      top: { itemId: "shirt", color: "#714338", fitMode: "manual", fit: 1.08, fabricId: "satin", regions: { collar: { color: "#725259" } } },
      outer: { itemId: look.id === "florist" ? "cardigan" : "blazer", color: "#253851", fitMode: "manual", fit: 1.16, fabricId: "wool" },
    };
    const { state, settle } = await fixture({ iris: look.id !== "chestnut-vendor", items: [phone], wardrobe });
    const original = state().document;
    const before = state().host.avatarForgeState;
    const view = () => <CharacterRoleLooks binding={state().binding} disabled={false} />;
    const panel = render(view());
    fireEvent.click(screen.getByRole("button", { name: /배역별 스타일/u }));
    const card = () => screen.getByRole("button", { name: look.name.ko });
    fireEvent.click(card());
    await settle();
    panel.rerender(view());
    expect(card().getAttribute("aria-pressed")).toBe("true");
    expect(state().binding.history.length).toBe(1);
    const { host, document } = state();
    expect(document.pose).toEqual(original.pose);
    expect(document.expression).toEqual(original.expression);
    expect(document.surfaceInk).toEqual(original.surfaceInk);
    expect(document.groom).toEqual(original.groom);
    expect(document.recipe.handPose).toEqual(original.recipe.handPose);
    expect(document.look.colors.iris).toBe(state().binding.profile.irisTintable ? look.iris : original.look.colors.iris);
    expect(host.avatarForgeState.face).toMatchObject(look.face);
    expect(host.avatarForgeState.hair).toMatchObject(look.hair);
    expect(host.avatarForgeState.proportions).toEqual(applyAvatarForgeBodyPreset(createAvatarForgeState(), look.body).proportions);
    expect(host.avatarForgeState.proportions).not.toEqual(before.proportions);
    expect(host.customColors.body).toBe(look.skin);
    expect(host.wardrobeState[look.top.slot === "top" ? "outer" : "top"]).toBeUndefined();
    if (look.id === "florist") expect(host.wardrobeState.outer).toMatchObject({ fitMode: "manual", fit: 1.16, fabricId: "wool" });
    expect(host.vrmPropItems).toEqual([phone, expect.objectContaining(look.accessory)]);
    for (const slot of ["top", "bottom", "shoes"] as const) {
      const item = look[slot];
      const worn = host.wardrobeState[slot === "top" ? look.top.slot : slot];
      expect(worn).toMatchObject({ itemId: item.itemId, color: item.color, regions: item.regions });
      const supported = listWardrobeItemRegions(item.itemId).map(entry => entry.region);
      expect(supported).toEqual(expect.arrayContaining(Object.keys(item.regions)));
    }
    const restored = validateCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(document)));
    expect(restored.look).toEqual(document.look);
    expect(restored.recipe).toEqual(document.recipe);
    expect(restored.deformation).toEqual(document.deformation);
    fireEvent.click(card());
    await settle();
    expect(state().binding.history.length).toBe(1);
    await settle(() => state().binding.setCompareActive(true));
    panel.rerender(view());
    expect(card().hasAttribute("disabled")).toBe(true);
    expect(state().host.vrmPropItems).toEqual([phone]);
    expect(state().host.avatarForgeState.hair).toEqual(before.hair);
    expect(state().host.wardrobeState).toEqual(wardrobe);
    await settle(() => state().binding.setCompareActive(false));
    expect(state().host.vrmPropItems).toEqual(host.vrmPropItems);
    expect(state().binding.history.length).toBe(1);
    await settle(() => state().binding.undo());
    expect(state().document.recipe).toEqual(original.recipe);
    expect(state().document.look).toEqual(original.look);
    expect(state().document.deformation).toEqual(original.deformation);
    expect(state().host.wardrobeState).toEqual(wardrobe);
    expect(state().host.vrmPropItems).toEqual([phone]);
    await settle(() => state().binding.redo());
    expect(state().document.recipe).toEqual(document.recipe);
    expect(state().host.vrmPropItems).toEqual(host.vrmPropItems);
    expect(state().host.wardrobeState).toEqual(host.wardrobeState);
    await settle(() => state().binding.resetToBaseline());
    expect(state().host.wardrobeState).toEqual(wardrobe);
    await settle(() => state().binding.undo());
    expect(state().host.wardrobeState).toEqual(host.wardrobeState);
  });

  it.each(["left", "right"] as const)("직접 꽂은 %s 핀은 그대로 두고 반대쪽에만 배역 핀을 붙인다", async side => {
    const pin = myClip("lunarHairClip", side);
    const { state, settle } = await fixture({ items: [pin] });
    const [florist, vendor] = CHARACTER_ROLE_LOOKS;
    await settle(() => { expect(state().binding.roleLooks?.apply(florist, florist.name.ko)).toBe(true); });
    const worn = state().host.vrmPropItems;
    expect(worn).toEqual([pin, expect.objectContaining(florist.accessory)]);
    expect(hairClipSide(worn[1])).toBe(side === "left" ? "right" : "left");
    const restored = validateCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(state().document)));
    expect(restored.recipe.accessories.flatMap(readCharacterAccessoryItems)).toEqual(worn);
    expect(state().binding.roleLooks?.accessoryIssue(florist)).toBeUndefined();
    await settle(() => { expect(state().binding.roleLooks?.apply(florist, florist.name.ko)).toBe(true); });
    expect(state().binding.history.length).toBe(1);
    await settle(() => { expect(state().binding.roleLooks?.apply(vendor, vendor.name.ko)).toBe(true); });
    expect(state().host.vrmPropItems).toEqual([pin, expect.objectContaining(vendor.accessory)]);
    await settle(() => state().binding.undo());
    expect(state().host.vrmPropItems).toEqual(worn);
    await settle(() => state().binding.undo());
    expect(state().host.vrmPropItems).toEqual([pin]);
    await settle(() => state().binding.redo());
    expect(state().host.vrmPropItems).toEqual(worn);
  });

  it("머리핀 두 자리가 차면 이유를 안내하고 이전 배역과 두 핀을 모두 보존한다", async () => {
    const pins = [myClip("lunarHairClip", "left"), myClip("ribbonHairClip", "right")];
    const { state, settle } = await fixture({ items: pins });
    const [florist, vendor, traveler] = CHARACTER_ROLE_LOOKS;
    await settle(() => { expect(state().binding.roleLooks?.apply(vendor, vendor.name.ko)).toBe(true); });
    const before = state();
    render(<CharacterRoleLooks binding={before.binding} disabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: /배역별 스타일/u }));
    const card = screen.getByRole("button", { name: florist.name.ko });
    expect(card.hasAttribute("disabled")).toBe(true);
    expect(card.textContent).toContain("양쪽에 머리핀이 있어요");
    expect(screen.getByRole("button", { name: traveler.name.ko }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(card);
    await settle(() => { expect(state().binding.roleLooks?.apply(florist, florist.name.ko)).toBe(false); });
    expect(state().document).toBe(before.document);
    expect(state().binding.history.length).toBe(1);
    expect(state().host.avatarForgeState).toEqual(before.host.avatarForgeState);
    expect(state().host.wardrobeState).toEqual(before.host.wardrobeState);
    expect(state().host.vrmPropItems).toEqual([...pins, expect.objectContaining(vendor.accessory)]);
  });

  it("한 슬롯에서 직접 숨긴 옷과 겹쳐서 가린 옷을 배역 변경·비교·취소 후에도 구별한다", async () => {
    const costume = { hidden: ["UnderShirt"], recolor: { Shirt: "#748697" }, regions: { "Shirt#m0": { label: "윗옷 천" } } };
    const { state, settle } = await fixture({ costume });
    const [florist, vendor] = CHARACTER_ROLE_LOOKS;
    const visible = (autoHide = true) => {
      const { costumeState, costumeMeshes, wardrobeState } = state().host;
      expect(costumeState).toEqual(costume);
      const rendered = mergeWardrobeCostumeVisibility(costumeState, wardrobeState, costumeMeshes, autoHide);
      applyStudioVrmCostumeState(costumeMeshes, rendered);
      return costumeMeshes.filter(entry => entry.mesh.visible).map(entry => entry.key);
    };
    const originals = ["Shirt", "Jacket", "Pants", "Dress", "Boots"];
    expect(visible()).toEqual(originals);
    await settle(() => { expect(state().binding.roleLooks?.apply(florist, florist.name.ko)).toBe(true); });
    expect(visible()).toEqual([]);
    expect(visible(false)).toEqual(originals);
    await settle(() => { expect(state().binding.roleLooks?.apply(vendor, vendor.name.ko)).toBe(true); });
    expect(visible(false)).toEqual(originals);
    expect(visible()).toEqual(["Jacket"]);
    await settle(() => state().binding.setCompareActive(true));
    expect(visible()).toEqual(originals);
    await settle(() => state().binding.setCompareActive(false));
    expect(visible()).toEqual(["Jacket"]);
    await settle(() => state().binding.undo());
    expect(visible()).toEqual([]);
    expect(visible(false)).toEqual(originals);
    await settle(() => state().binding.undo());
    expect(visible()).toEqual(originals);
    await settle(() => state().binding.redo());
    expect(visible()).toEqual([]);
    expect(visible(false)).toEqual(originals);
  });

  it("배역 변경 시 직접 멘 가방은 그대로 두고 장식만 교체한다. 의상 편집도 따로 취소할 수 있다", async () => {
    const bag = { ...prop("backpack", "mine"), color: "#604d68" };
    const { state, settle } = await fixture({ items: [bag] });
    const [florist, vendor, traveler] = CHARACTER_ROLE_LOOKS;
    for (const look of [florist, vendor, traveler]) {
      await settle(() => { expect(state().binding.roleLooks?.apply(look, look.name.ko)).toBe(true); });
      expect(state().binding.roleLooks?.matches(look)).toBe(true);
      expect(state().host.vrmPropItems).toEqual(look === traveler ? [bag] : [bag, expect.objectContaining(look.accessory)]);
      expect(state().host.wardrobeState[look.top.slot === "top" ? "outer" : "top"]).toBeUndefined();
    }
    await settle(() => state().binding.commitColor("top", "#6b798b"));
    expect(state().host.wardrobeState.outer?.color).toBe("#6b798b");
    expect(state().binding.roleLooks?.matches(traveler)).toBe(false);
    await settle(() => state().binding.undo());
    expect(state().binding.roleLooks?.matches(traveler)).toBe(true);
    await settle(() => state().binding.undo());
    expect(state().binding.roleLooks?.matches(vendor)).toBe(true);
    expect(state().host.vrmPropItems).toEqual([bag, expect.objectContaining(vendor.accessory)]);
  });

  it("의상 치수가 없으면 영어 안내와 비활성 카드를 표시하고 원고를 건드리지 않는다", async () => {
    const { state } = await fixture({ ready: false });
    const original = state().document;
    const lang = useI18n.getState().lang;
    try {
      act(() => useI18n.setState({ lang: "en" }));
      render(<CharacterShaperShelf binding={state().binding} slot="top" query="" tag={null}
        onQueryChange={vi.fn()} onTagChange={vi.fn()} onHoverEntry={vi.fn()} onCommitEntry={vi.fn()} />);
      expect(screen.getByTestId("shaper-genre-starters")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Character roles/u }));
      for (const look of CHARACTER_ROLE_LOOKS) {
        const button = screen.getByRole("button", { name: look.name.en });
        expect(button.hasAttribute("disabled")).toBe(true);
        fireEvent.click(button);
      }
      expect(screen.getByText(/outfit measurements/u)).toBeTruthy();
      expect(state().document).toBe(original);
      expect(state().binding.history.length).toBe(0);
    } finally {
      act(() => useI18n.setState({ lang }));
    }
  });
});
