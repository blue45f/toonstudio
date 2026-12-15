import { describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { calculateStudioBg3dThreeReparentTransform, calculateStudioBg3dThreeWorldMatrix } from "./studio-bg3d-three-hierarchy";
import {
  applyStudioBg3dOutlinerSelectionEffect,
  planStudioBg3dOutlinerMutation,
  type StudioBg3dOutlinerMutationDependencies,
  type StudioBg3dOutlinerSceneSnapshot,
} from "./studio-bg3d-outliner-mutation";

const PRIMITIVE: BgPrimitive = {
  id: "primitive-1",
  kind: "box",
  position: [0, 0.5, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
  color: "#ffffff",
};

const MODEL: BgCustomModelInstance = {
  id: "model-1",
  modelId: "stored-model-1",
  position: [1, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
};
function scene(): StudioBg3dOutlinerSceneSnapshot {
  return {
    primitives: [{ ...PRIMITIVE, position: [...PRIMITIVE.position] }],
    customModels: [{ ...MODEL, position: [...MODEL.position] }],
    document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  };
}

const dependencies: StudioBg3dOutlinerMutationDependencies = {
  reparent: calculateStudioBg3dThreeReparentTransform,
  duplicatePrimitive: (source) => ({
    ...source,
    id: "primitive-copy",
    position: [source.position[0] + 0.4, source.position[1], source.position[2] + 0.4],
  }),
  duplicateModel: (source) => ({
    ...source,
    id: "model-copy",
    position: [source.position[0] + 0.4, source.position[1], source.position[2] + 0.4],
  }),
  planRemoval: ({ snapshot, entityIds }) => ({
    ok: true,
    snapshot: {
      primitives: snapshot.primitives.filter((entry) => !entityIds.has(entry.id)),
      customModels: snapshot.customModels.filter((entry) => !entityIds.has(entry.id)),
      document: snapshot.document,
    },
  }),
};
describe("planStudioBg3dOutlinerMutation", () => {
  it("손 소품 하나를 복제할 때 변환을 한 번만 계산하고 기존 손 연결을 보존한다", () => {
    const actor: BgCustomModelInstance = { ...MODEL, scale: [1.3, 1.3, 1.3], rotation: [0, Math.PI / 2, 0] };
    const prop: BgCustomModelInstance = {
      id: "phone", modelId: "phone-storage", parentId: actor.id, handGrip: { side: "right", before: [] },
      position: [0.3, 1, 0.2], rotation: [0.1, 0.3, 0], scale: [0.16, 0.16, 0.16],
    };
    const snapshot = { ...scene(), customModels: [actor, prop] };
    const item = { id: prop.id, kind: "model", label: "폰", visible: true, locked: false, parentId: actor.id } as const;
    const reparent = vi.fn(calculateStudioBg3dThreeReparentTransform);
    const duplicateModel = vi.fn(dependencies.duplicateModel);
    const result = planStudioBg3dOutlinerMutation({
      snapshot, action: { type: "duplicate", item }, dependencies: { ...dependencies, reparent, duplicateModel },
    });
    if (!result.ok) throw new Error(result.reason);
    expect(reparent).toHaveBeenCalledOnce();
    expect(duplicateModel).toHaveBeenCalledOnce();
    const clone = result.snapshot.customModels[2];
    expect(clone.handGrip).toBeUndefined();
    expect(clone.parentId).toBeNull();
    expect(result.snapshot.customModels[1]).toBe(prop);
    expect(prop.handGrip?.side).toBe("right");
    const from = calculateStudioBg3dThreeWorldMatrix(snapshot.customModels, prop.id);
    const to = calculateStudioBg3dThreeWorldMatrix(result.snapshot.customModels, clone.id);
    if (!from || !to) throw new Error("복제 전후의 월드 좌표가 없어요.");
    from.elements.forEach((value, i) => expect(to.elements[i]).toBeCloseTo(value + (i === 12 || i === 14 ? 0.4 : 0), 8));

    reparent.mockReturnValue(null);
    expect(planStudioBg3dOutlinerMutation({
      snapshot, action: { type: "duplicate", item }, dependencies: { ...dependencies, reparent, duplicateModel },
    })).toEqual({ ok: false, reason: "invalid-input" });
    expect(duplicateModel).toHaveBeenCalledOnce();
  });

  it("plans a renderer-neutral rename without mutating the source scene", () => {
    const source = scene();
    const result = planStudioBg3dOutlinerMutation({
      snapshot: source,
      action: {
        type: "rename",
        item: {
          id: "primitive-1",
          kind: "primitive",
          label: "상자",
          visible: true,
          locked: false,
          parentId: null,
        },
        name: "주인공 책상",
      },
      dependencies,
    });

    expect(result).toMatchObject({
      ok: true,
      command: { id: "bg3d.outliner.rename", source: "menu" },
      selection: { type: "preserve" },
    });
    if (!result.ok) return;
    expect(result.snapshot.primitives[0]?.name).toBe("주인공 책상");
    expect(source.primitives[0]?.name).toBeUndefined();
  });
  it("toggles default visibility and lock semantics as one command plan", () => {
    const visibility = planStudioBg3dOutlinerMutation({
      snapshot: scene(),
      action: {
        type: "toggle-visibility",
        item: {
          id: "model-1",
          kind: "model",
          label: "배경 모델",
          visible: true,
          locked: false,
          parentId: null,
        },
      },
      dependencies,
    });
    expect(visibility.ok && visibility.snapshot.customModels[0]?.visible).toBe(false);

    const locking = planStudioBg3dOutlinerMutation({
      snapshot: scene(),
      action: {
        type: "toggle-lock",
        item: {
          id: "primitive-1",
          kind: "primitive",
          label: "상자",
          visible: true,
          locked: false,
          parentId: null,
        },
      },
      dependencies,
    });
    expect(locking.ok && locking.snapshot.primitives[0]?.locked).toBe(true);
  });

  it("selects the newly duplicated entity and keeps the operation atomic", () => {
    const result = planStudioBg3dOutlinerMutation({
      snapshot: scene(),
      action: {
        type: "duplicate",
        item: {
          id: "model-1",
          kind: "model",
          label: "배경 모델",
          visible: true,
          locked: false,
          parentId: null,
        },
      },
      dependencies,
    });

    expect(result).toMatchObject({
      ok: true,
      command: { id: "bg3d.outliner.duplicate" },
      selection: { type: "replace" },
    });
    if (!result.ok || result.selection.type !== "replace") return;
    expect(result.snapshot.customModels.map((entry) => entry.id)).toEqual([
      "model-1",
      "model-copy",
    ]);
    expect(result.snapshot.customModels[1]?.name).toBe("배경 모델 2");
    expect([...result.selection.ids]).toEqual(["model-copy"]);
  });

  it("removes only the deleted id from the current selection", () => {
    const result = planStudioBg3dOutlinerMutation({
      snapshot: scene(),
      action: {
        type: "remove",
        item: {
          id: "primitive-1",
          kind: "primitive",
          label: "상자",
          visible: true,
          locked: false,
          parentId: null,
        },
      },
      dependencies,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.primitives).toHaveLength(0);
    expect(applyStudioBg3dOutlinerSelectionEffect(
      new Set(["primitive-1", "model-1"]),
      result.selection,
    )).toEqual(new Set(["model-1"]));
  });
  it("does not publish history entries for unchanged or stale requests", () => {
    const unchanged = planStudioBg3dOutlinerMutation({
      snapshot: scene(),
      action: {
        type: "rename",
        item: {
          id: "primitive-1",
          kind: "primitive",
          label: "상자",
          visible: true,
          locked: false,
          parentId: null,
        },
        name: "상자",
      },
      dependencies,
    });
    const missing = planStudioBg3dOutlinerMutation({
      snapshot: scene(),
      action: {
        type: "remove",
        item: {
          id: "missing",
          kind: "model",
          label: "사라진 모델",
          visible: true,
          locked: false,
          parentId: null,
        },
      },
      dependencies,
    });

    expect(unchanged).toEqual({ ok: false, reason: "unchanged" });
    expect(missing).toEqual({ ok: false, reason: "entity-not-found" });
  });
});
