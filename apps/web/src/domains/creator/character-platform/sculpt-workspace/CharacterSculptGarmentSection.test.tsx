// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Group, Mesh, MeshStandardMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { applyWardrobeItemSelection, WARDROBE_ITEMS, type WardrobeState } from "../../vrm/studio-vrm-wardrobe";
import { CharacterShaperGarmentSection } from "./CharacterSculptGarmentSection";

afterEach(cleanup);

function wardrobePanel() {
  const scene = new Group();
  const costumeMeshes = ["원본 셔츠", "속셔츠"].map(label => {
    const mesh = new Mesh(undefined, new MeshStandardMaterial({ name: label }));
    mesh.name = label;
    scene.add(mesh);
    return { key: label, label, mesh, slot: "tops" };
  });
  const toggleCostumeMesh = vi.fn(), updateCostume = vi.fn(), equipWardrobeItem = vi.fn();
  const costumeState = { hidden: ["속셔츠"], recolor: { "원본 셔츠": "#4b5a62" }, regions: { "원본 셔츠#m0": { label: "겉감" } } };
  const panel = (wardrobeState: WardrobeState, wardrobeAutoHide = true) => {
    const h = poserTestHost({
      vrm: { scene }, costumeState, costumeMeshes, wardrobeState, wardrobeAutoHide,
      toggleCostumeMesh, updateCostume, equipWardrobeItem, updateWardrobeEquip: vi.fn(),
    });
    return <CharacterShaperGarmentSection h={h} slot="top" locked={false} />;
  };
  const outfit = applyWardrobeItemSelection({}, "top", "sweater");
  const view = render(panel(outfit));
  const original = () => {
    const section = screen.getByRole("heading", { name: "모델 원본 의상" }).closest("section");
    if (!section) throw new Error("모델 원본 의상 영역이 없어요.");
    return within(section);
  };
  return { original, panel, view, outfit, costumeState, toggleCostumeMesh, updateCostume, equipWardrobeItem };
}

describe("직접 숨긴 의상과 다른 옷이 가린 의상의 구분", () => {
  it("자동으로 가린 옷은 수동 숨김으로 바뀌지 않고 입힌 옷을 벗기면 다시 보인다", () => {
    const { original, panel, view, toggleCostumeMesh, updateCostume } = wardrobePanel();
    const covered = original().getByRole("button", { name: /원본 셔츠.*자동 숨김/u });
    expect(covered.getAttribute("aria-pressed")).toBe("false");
    expect(covered.hasAttribute("disabled")).toBe(true);
    fireEvent.click(covered);
    expect(toggleCostumeMesh).not.toHaveBeenCalled();
    view.rerender(panel({}));
    expect(original().getByRole("button", { name: /원본 셔츠.*표시/u }).getAttribute("aria-pressed")).toBe("true");
    expect(original().getByRole("button", { name: /속셔츠.*직접 숨김/u }).getAttribute("aria-pressed")).toBe("false");
    expect(updateCostume).not.toHaveBeenCalled();
  });

  it("자동 숨김을 끄면 직접 고른 메시만 숨기고 토글을 허용한다", () => {
    const { original, panel, view, outfit, toggleCostumeMesh } = wardrobePanel();
    view.rerender(panel(outfit, false));
    const shirt = original().getByRole("button", { name: /원본 셔츠.*표시/u });
    const inner = original().getByRole("button", { name: /속셔츠.*직접 숨김/u });
    fireEvent.click(shirt);
    fireEvent.click(inner);
    expect(toggleCostumeMesh.mock.calls).toEqual([["원본 셔츠"], ["속셔츠"]]);
  });

  it("옷을 겹쳐 입히거나 벗겨도 원본의 수동 숨김과 채색·영역 이름을 건드리지 않는다", () => {
    const { view, panel, costumeState, equipWardrobeItem, updateCostume } = wardrobePanel();
    const top = WARDROBE_ITEMS.find(item => item.slot === "top");
    if (!top) throw new Error("상의 카드가 없어요.");
    view.rerender(panel({}));
    fireEvent.click(screen.getByText(/레이어드 의상 중첩/u));
    const button = () => within(screen.getByTestId("shaper-layered-outfit-overlay")).getByRole("button", { name: top.label });
    fireEvent.click(button());
    view.rerender(panel(applyWardrobeItemSelection({}, "top", top.id)));
    fireEvent.click(button());
    expect(equipWardrobeItem.mock.calls).toEqual([["top", top.id], ["top", null]]);
    expect(updateCostume).not.toHaveBeenCalled();
    expect(costumeState.hidden).toEqual(["속셔츠"]);
    expect(costumeState.regions["원본 셔츠#m0"].label).toBe("겉감");
  });
});
