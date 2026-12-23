import { describe, expect, it } from "vitest";

import {
  applyStudioLayerMergePlan,
  planStudioLayerFlattenVisible,
  planStudioLayerMergeDown,
  planStudioLayerMergeSelected,
} from "./studio-layer-merge";

import { createLayerGroup, hasContiguousLayerGroups, type LayerGroup, type LayerItemLike } from "./layers";

const items: LayerItemLike[] = [
  { id: "a" },
  { id: "b" },
  { id: "c", locked: true },
  { id: "d", hidden: true },
  { id: "e" },
];

describe("studio layer merge planners", () => {
  it("plans merge-down with the layer immediately below", () => {
    const result = planStudioLayerMergeDown({ items, selectedId: "b" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.removeIds).toEqual(["a", "b"]);
    expect(result.plan.insertIndex).toBe(0);
    expect(result.plan.sources.map((s) => s.zIndex)).toEqual([0, 1]);
  });

  it("rejects merge-down for bottom or locked layers", () => {
    expect(planStudioLayerMergeDown({ items, selectedId: "a" }).ok).toBe(false);
    expect(planStudioLayerMergeDown({ items, selectedId: "c" }).ok).toBe(false);
  });

  it("plans merge-selected for two unlocked visible layers", () => {
    const result = planStudioLayerMergeSelected({
      items,
      selectedIds: ["b", "e"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.removeIds).toEqual(["b", "e"]);
    expect(result.plan.insertIndex).toBe(1);
  });

  it("plans flatten-visible skipping hidden and failing on locked", () => {
    const unlocked = items.map((item) =>
      item.id === "c" ? { ...item, locked: false } : item
    );
    const flat = planStudioLayerFlattenVisible({ items: unlocked });
    expect(flat.ok).toBe(true);
    if (!flat.ok) return;
    // a,b,c,e visible (d hidden)
    expect(flat.plan.removeIds).toEqual(["a", "b", "c", "e"]);

    expect(planStudioLayerFlattenVisible({ items }).ok).toBe(false);
  });

  it("applies merge plan by removing sources and inserting composite", () => {
    const plan = planStudioLayerMergeDown({ items, selectedId: "b" });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const next = applyStudioLayerMergePlan(items, plan.plan, { id: "merged" });
    expect(next.map((item) => item.id)).toEqual(["merged", "c", "d", "e"]);
  });

  describe("합성 폴더와 그룹", () => {
    const folder = { id: "folder", blendMode: "multiply" };
    const groups: LayerGroup[] = [
      { ...createLayerGroup("shade", "그림자"), compositePath: [folder] },
      { ...createLayerGroup("tone", "그림자 / 톤"), compositePath: [folder] },
      createLayerGroup("ink", "선화"),
    ];
    const grouped: LayerItemLike[] = [
      { id: "sky" },
      { id: "shade-1", groupId: "shade" }, { id: "shade-2", groupId: "shade" }, { id: "shade-3", groupId: "shade" },
      { id: "tone-1", groupId: "tone" },
      { id: "ink-1", groupId: "ink" }, { id: "ink-2", groupId: "ink" }, { id: "ink-3", groupId: "ink" },
    ];
    const merge = (...selectedIds: string[]) => planStudioLayerMergeSelected({ items: grouped, groups, selectedIds });

    it("refuses to merge layers inside and outside a folder that is composed as one picture", () => {
      expect(planStudioLayerMergeDown({ items: grouped, groups, selectedId: "shade-1" })).toMatchObject({ ok: false, reason: expect.stringContaining("폴더") });
      expect(merge("tone-1", "ink-1").ok).toBe(false);
      expect(planStudioLayerFlattenVisible({ items: grouped, groups }).ok).toBe(false);
    });

    it.each([
      { ids: ["shade-2", "shade-3"], order: ["sky", "shade-1", "merged", "tone-1"], groupId: "shade", compositePath: [folder] },
      { ids: ["shade-3", "tone-1"], order: ["sky", "shade-1", "shade-2", "merged", "ink-1"], groupId: "shade", compositePath: [folder] },
      { ids: ["ink-1", "ink-2"], order: ["sky", "shade-1", "shade-2", "shade-3", "tone-1", "merged"], groupId: "ink", compositePath: [] },
    ])("keeps the merged picture of $ids in the group of its sources", ({ ids, order, groupId, compositePath }) => {
      const result = merge(...ids);
      expect(result).toMatchObject({ ok: true, plan: { groupId, compositePath } });
      if (!result.ok) return;
      const next = applyStudioLayerMergePlan(grouped, result.plan, { id: "merged" });
      expect(next.slice(0, order.length).map(({ id }) => id)).toEqual(order);
      expect(next.find(({ id }) => id === "merged")).toEqual({ id: "merged", groupId });
      expect(hasContiguousLayerGroups(next)).toBe(true);
    });

    it("leaves the merged picture outside a group when its sources come from different plain groups", () => {
      const plain = grouped.filter(({ groupId }) => groupId === undefined || groupId === "ink");
      const result = planStudioLayerMergeSelected({ items: plain, groups, selectedIds: ["sky", "ink-1"] });
      expect(result.ok && applyStudioLayerMergePlan(plain, result.plan, { id: "merged" })[0]).toEqual({ id: "merged" });
      // 맨 아래 원본이 그룹에 들었어도, 위의 원본이 그 그룹의 것이 아니면 들어가지 않는다.
      const under = [...plain.slice(1), { id: "top" }];
      const upward = planStudioLayerMergeSelected({ items: under, groups, selectedIds: ["ink-3", "top"] });
      expect(upward.ok && applyStudioLayerMergePlan(under, upward.plan, { id: "merged" }).at(-1)).toEqual({ id: "merged" });
    });
  });

  it("never names the result after a raw element id", () => {
    // 측정된 결함(D9): 결과 행이 `병합 e6659cca` 로 보였다 — 사람이 읽는 행에 해시가 새어나온 것.
    const hashed: LayerItemLike[] = [
      { id: "e6659cca-2f41-4a0e-9d0e-6a7f0b2c1d33", type: "image" },
      { id: "0a1b2c3d-9e8f-4a7b-8c6d-5e4f3a2b1c00", type: "image", name: "선화" },
    ];
    const plan = planStudioLayerMergeDown({ items: hashed, selectedId: hashed[1]!.id });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.resultName).toBe("선화 병합");
    for (const item of hashed) {
      expect(plan.plan.resultName).not.toContain(item.id.slice(0, 8));
    }
  });

  it("falls back to the layer kind, not an id, when nothing was named", () => {
    const unnamed: LayerItemLike[] = [
      { id: "aaaaaaaa-1111", type: "image" },
      { id: "bbbbbbbb-2222", type: "image" },
    ];
    const plan = planStudioLayerMergeDown({ items: unnamed, selectedId: "bbbbbbbb-2222" });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.resultName).toBe("이미지 병합");
  });

  it("marks a plan that cannot bake to one layer and names the result honestly", () => {
    // 벡터가 섞이면 호스트는 비파괴 그룹으로 폴백한다 — 행이 줄지 않고 오히려 늘어난다.
    const mixed: LayerItemLike[] = [
      { id: "back", type: "draw", name: "밑그림" },
      { id: "front", type: "image", name: "채색" },
    ];
    const mixedPlan = planStudioLayerMergeDown({ items: mixed, selectedId: "front" });
    expect(mixedPlan.ok).toBe(true);
    if (!mixedPlan.ok) return;
    expect(mixedPlan.plan.bakesToSingleLayer).toBe(false);
    expect(mixedPlan.plan.resultName).toBe("채색 묶음(병합 보류)");
    expect(mixedPlan.plan.resultName).not.toContain("병합 밑");

    const rasterOnly: LayerItemLike[] = [
      { id: "back", type: "image", name: "밑색" },
      { id: "front", type: "image", name: "채색" },
    ];
    const rasterPlan = planStudioLayerMergeDown({ items: rasterOnly, selectedId: "front" });
    expect(rasterPlan.ok).toBe(true);
    if (!rasterPlan.ok) return;
    expect(rasterPlan.plan.bakesToSingleLayer).toBe(true);
    expect(rasterPlan.plan.resultName).toBe("채색 병합");
  });
});

it("지우개를 쓴 레이어를 다른 레이어와 합치지 못하면, 폴더 대신 지우개 때문이라고 알린다", () => {
  const groups: LayerGroup[] = [createLayerGroup("color", "채색"), { ...createLayerGroup("line", "선화"), compositePath: [{ id: "erase:line" }] }];
  const strokes: LayerItemLike[] = [{ id: "a", groupId: "color" }, { id: "b", groupId: "line" }, { id: "c", groupId: "line" }];
  expect(planStudioLayerFlattenVisible({ items: strokes, groups })).toEqual({
    ok: false, reason: "«선화» 레이어는 지우개를 써서 다른 레이어와 합칠 수 없어요. 합치면 아래 그림까지 지워져요.",
  });
  // 같은 레이어의 것끼리는 합칠 수 있고, 합친 것도 그 레이어처럼 따로 합성한다.
  expect(planStudioLayerMergeSelected({ items: strokes, groups, selectedIds: ["b", "c"] })).toMatchObject({ ok: true, plan: { compositePath: [{ id: "erase:line" }] } });
});
