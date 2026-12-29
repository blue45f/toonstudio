import { describe, expect, it } from "vitest";

import { StudioMultiObjectLayoutManager, type Studio3DObjectInstance } from "./multi-object-layout";

function dessertTable(linkTabletop = false) {
  const manager = new StudioMultiObjectLayoutManager();
  const [table, tea, cup, cone] = manager.loadPreset("dessert_ramen_bar", { linkTabletop });
  if (!table || !tea || !cup || !cone) throw new Error("디저트 찻상 세트가 필요합니다.");
  function placed(item: Studio3DObjectInstance) {
    const result = manager.getPlacementObjects().find(prop => prop.id === item.id);
    if (!result) throw new Error(item.name + "을 배치 목록에서 찾을 수 없습니다.");
    return result;
  }
  return { manager, table, tea, cup, cone, placed };
}

describe("기존 세트에 소품을 더 담은 상판", () => {
  it("미리 돌려 둔 찻상에서 컵만 15도 더 돌려도 찻상과 함께 움직이고 상을 지우면 바닥에 놓인다", () => {
    const { manager, table, cup, placed } = dessertTable(true);
    const step = Math.PI / 12;
    manager.updateTransform(table.id, table.position, step);
    const before = placed(cup);
    manager.updateTransform(cup.id, [...before.position], before.rotation[1] + step);
    expect(placed(cup).position).toEqual(before.position);
    expect(placed(cup).tablePosition).toEqual(table.position);
    manager.updateTransform(table.id, [1.5, 0, 0], Math.PI / 2);
    const moved = placed(cup);
    expect(moved.position[0]).toBeCloseTo(1.5 + cup.position[2], 8);
    expect(moved.position[1]).toBe(cup.position[1]);
    expect(moved.position[2]).toBeCloseTo(-cup.position[0], 8);
    expect(moved.rotation[1]).toBeCloseTo(Math.PI / 2 + step, 8);
    expect(manager.removeObject(table.id)).toBe(true);
    expect(placed(cup).position[1]).toBe(0);
    expect(placed(cup).rotation).toEqual(moved.rotation);
    expect(placed(cup).tablePosition).toBeUndefined();
  });

  it("컵을 수평으로 옮긴 다음 돌리면 찻상을 지워도 직접 정한 위치와 높이를 유지한다", () => {
    const { manager, table, cup, cone, placed } = dessertTable(true);
    const position = [2, cup.position[1], cup.position[2]] as const;
    manager.updateTransform(cup.id, position, 0);
    const manual = manager.updateTransform(cup.id, position, Math.PI / 12);
    expect(placed(cup).tablePosition).toBeUndefined();
    manager.updateTransform(table.id, [-1, 0, 0], Math.PI / 2);
    expect(placed(cup)).toEqual(manual);
    expect(manager.removeObject(table.id)).toBe(true);
    expect(placed(cup)).toEqual(manual);
    expect(placed(cone).position[1]).toBe(0);
  });

  it("미리 돌려 둔 상판에 컵을 올려도 원본은 제자리에 남고 이후 회전량만 따라간다", () => {
    const { manager, table, tea, cup, cone, placed } = dessertTable();
    manager.removeObject(tea.id);
    manager.updateTransform(table.id, table.position, Math.PI / 2);
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    const mug = manager.addCatalogProp("prop_everyday_mug");
    if (!mug) throw new Error("머그컵을 담을 수 없습니다.");
    for (const item of [cup, cone, mug]) {
      expect(placed(item)).toEqual({ ...item, tablePosition: table.position });
    }
    const before = manager.getAllObjects();
    expect(manager.updateTransform(table.id, [9.9, 0, 0], Math.PI / 2)).toBeNull();
    expect(manager.getAllObjects()).toEqual(before);
    manager.updateTransform(table.id, [1, 0, -2], Math.PI);
    for (const item of [cup, cone, mug]) {
      const next = placed(item);
      expect(next.position[0]).toBeCloseTo(1 + item.position[2]);
      expect(next.position[1]).toBeCloseTo(item.position[1]);
      expect(next.position[2]).toBeCloseTo(-2 - item.position[0]);
      expect(next.rotation[1]).toBeCloseTo(item.rotation[1] + Math.PI / 2);
    }
  });

  it("해제 후 받침을 원위치로 돌리고 다시 담아도 새 컵만 연결하고 내린다", () => {
    const { manager, table, tea, cup, cone, placed } = dessertTable();
    manager.removeObject(tea.id);
    const copy = manager.duplicateObject(cup.id);
    if (!copy) throw new Error("버블티를 복제할 수 없습니다.");
    manager.releaseTabletopProps(table.id);
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    manager.updateTransform(table.id, [1, 0, 0], Math.PI / 2);
    manager.updateTransform(table.id, table.position, table.rotation[1]);
    for (const item of [cup, cone, copy]) expect(placed(item)).toEqual(item);
    const mug = manager.addCatalogProp("prop_everyday_mug");
    if (!mug) throw new Error("머그컵을 담을 수 없습니다.");
    expect(placed(mug).tablePosition).toEqual(table.position);
    expect(manager.removeObject(table.id)).toBe(true);
    expect(placed(mug).position[1]).toBe(0);
    for (const item of [cup, cone, copy]) expect(placed(item)).toEqual(item);
  });

  it("다른 테이블에 올린 컵과 미리 옮겨 둔 다기는 원래 찻상을 편집해도 그대로 둔다", () => {
    const { manager, table, tea, cup, placed } = dessertTable();
    const manual = manager.updateTransform(tea.id, [3, 1, 0], 0);
    const other = manager.addCatalogProp("prop_round_table");
    const mug = manager.addCatalogProp("prop_everyday_mug");
    if (!manual || !other || !mug) throw new Error("다른 받침의 머그컵이 필요합니다.");
    expect(placed(mug).tablePosition).toEqual(other.position);
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    expect(manager.duplicateObject(cup.id)).not.toBeNull();
    manager.updateTransform(table.id, [1, 0, 0], Math.PI / 4);
    expect(placed(cup).tablePosition).toEqual([1, 0, 0]);
    expect(placed(tea)).toEqual(manual);
    expect(placed(mug)).toEqual({ ...mug, tablePosition: other.position });
    manager.updateTransform(table.id, table.position, table.rotation[1]);
    manager.updateTransform(tea.id, tea.position, tea.rotation[1]);
    expect(placed(tea).tablePosition).toBeUndefined();
    manager.releaseTabletopProps(table.id);
    expect(manager.hasTabletopProps(other.id)).toBe(true);
  });
});
