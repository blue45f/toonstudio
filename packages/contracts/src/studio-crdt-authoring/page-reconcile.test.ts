import { describe, expect, it } from "vitest";

import { STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES, STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES } from "./page-properties";
import { createStudioCrdtPageReconciler, type StudioCrdtAuthoringPageRecord } from "./page-reconcile";

// 페이지의 칸만 본다. 획·요소·폴더는 싣지 않으므로 부를 일이 없다.
const unused = (): never => { throw new Error("부르지 않는다"); };
const { reconcileStudioCrdtSceneGraphPages } = createStudioCrdtPageReconciler({
  studioCrdtStrokeToDrawElement: unused, studioCrdtElementToSceneElement: unused, studioCrdtGroupToLayerGroup: unused, studioCrdtLayerGroupKey: unused,
  isStudioCrdtTopologyReferencePayload: unused, isStudioCrdtAdmittedWorkAssetElement: unused,
  studioShared3dStageVisibilityOverlayElementIds: () => new Set<string>(), workAssetTypes: [],
});

const STAGE = { stages: ["무대"] };
/** 공유하는 칸을 모두 지니고, 공유하지 않는 값도 지닌 페이지. */
const page = {
  id: "page-1", elements: [{ id: "text", type: "text" }], review: { status: "draft" }, animTimeline: { fps: 12 }, shared3dStage: STAGE,
  ...Object.fromEntries([...STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES, ...STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES].map((key) => [key, `원고의 ${key}`])),
};
const record = (change: Partial<StudioCrdtAuthoringPageRecord> = {}): StudioCrdtAuthoringPageRecord => ({
  id: page.id, deleted: false, orderIndex: 0, payload: { props: { bg: "#000", bgGrad: null, canvasH: 900 } }, ...change,
});
const merge = (change?: Partial<StudioCrdtAuthoringPageRecord>, source: typeof page = page) =>
  reconcileStudioCrdtSceneGraphPages([source], [], [], [record(change)]);

describe("받은 페이지 기록을 원고에 합치기", () => {
  it("지웠다고 적힌 칸만 지우고, 기록에 없기만 한 칸은 남긴다", () => {
    for (const key of STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES) {
      const { [key]: _removed, ...rest } = { ...page, bg: "#000", bgGrad: null, canvasH: 900 } as Record<string, unknown>;
      expect(merge({ unsetProps: [key] }).pages, key).toEqual([rest]);
    }
    for (const unsetProps of [undefined, []]) expect(merge({ unsetProps }).pages).toEqual([{ ...page, bg: "#000", bgGrad: null, canvasH: 900 }]);
  });

  it("공유하지 않는 칸과 늘 있어야 하는 칸은 지웠다고 적혀 있어도 건드리지 않는다", () => {
    const unsetProps = ["id", "elements", "groups", "review", "animTimeline", "shared3dStage", "__proto__", ...STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES];
    expect(merge({ unsetProps }).pages).toEqual([{ ...page, bg: "#000", bgGrad: null, canvasH: 900 }]);
  });

  it("공유 3D 장면은 제 기록이 정한다", () => {
    const stageOf = (change: Partial<StudioCrdtAuthoringPageRecord>) => Reflect.get(merge({ ...change, unsetProps: ["note"] }).pages[0]!, "shared3dStage");
    expect(stageOf({})).toEqual(STAGE);
    expect(stageOf({ shared3dStageManaged: true })).toBeUndefined();
    expect(stageOf({ shared3dStageManaged: true, shared3dStage: { stages: [] } })).toEqual({ stages: [] });
  });

  it("다른 사람이 바꾸지 않은 페이지는 기록과 달라도 그대로 둔다", () => {
    const none = new Set<string>();
    const authority = { strokeIds: none, sceneElementIds: none, pageIds: none, layerGroupIds: none };
    const result = reconcileStudioCrdtSceneGraphPages([page], [], [], [record({ unsetProps: ["note"] })], [], authority);
    expect(result).toEqual({ pages: [page], changed: false });
    expect(result.pages[0]).toBe(page);
  });

  it("지운 뒤에 다시 합치면 같은 페이지를 돌려준다", () => {
    const [cleared] = merge({ unsetProps: ["guideColor"] }).pages;
    const again = merge({ unsetProps: ["guideColor"] }, cleared);
    expect(again.changed).toBe(false);
    expect(again.pages[0]).toBe(cleared);
  });
});
