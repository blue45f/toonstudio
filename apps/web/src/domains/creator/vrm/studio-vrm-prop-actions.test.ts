import { describe, expect, it, vi } from "vitest";

import { createStudioVrmLinkedAppearanceProjectionPlan } from "./studio-vrm-linked-appearance-projection-plan";
import { planFullStateRestore, serializeFullVrmState } from "./studio-vrm-poser-utils";
import { createStudioVrmPropActions } from "./studio-vrm-prop-actions";
import { HAIR_CLIP_ANCHORS } from "./studio-vrm-prop-anchors";
import { restoredPropSelection } from "./studio-vrm-prop-placement";
import { createPropInstance, parseVrmProps, serializeVrmProps, type PropInstance } from "./studio-vrm-props";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "./studio-vrm-scene-document";
import { appendStudioVrmFullStateHistory, createStudioVrmFullStateHistory, stepStudioVrmFullStateHistory } from "./studio-vrm-state-history";

function prop(id: string, uid: string) {
  const item = createPropInstance(id, uid);
  if (!item?.rig) throw new Error("소품 리그 누락");
  return { ...item, rig: item.rig };
}

function editor(initial: PropInstance[]) {
  let items = initial;
  let selected: string | null = null;
  const fullStateHistoryRef = { current: createStudioVrmFullStateHistory() };
  const activeModelId = "user:actor";
  const host = {
    activeModelId, vrm: {}, fullStateHistoryRef,
    persistentIkCaptureIsReady: () => true,
    captureFullState: () => serializeFullVrmState({ modelId: activeModelId, props: serializeVrmProps(items), expressionWeights: { happy: 0.75 } }),
    get vrmPropItems() { return items; },
    setVrmPropItems: (change: (current: PropInstance[]) => PropInstance[]) => { items = change(items); },
    setSelectedVrmPropUid: (uid: string | null) => { selected = uid; },
    setCanUndo: vi.fn(), setCanRedo: vi.fn(),
  };
  const step = (direction: -1 | 1) => {
    const { history, snapshot } = stepStudioVrmFullStateHistory(fullStateHistoryRef.current, direction, activeModelId);
    if (!snapshot) throw new Error("복원할 이력 누락");
    expect(snapshot.expressionWeights).toEqual({ happy: 0.75 });
    fullStateHistoryRef.current = history;
    const next = planFullStateRestore(snapshot).propsItems;
    selected = selected && restoredPropSelection(items, selected, next);
    items = next;
  };
  return { host, step, selected: () => selected, ...createStudioVrmPropActions(host) };
}

function project(items: PropInstance[]) {
  const scene = normalizeStudioVrmSceneDocument({ ...createStudioVrmSceneDocument(), props: serializeVrmProps(items) });
  const plan = createStudioVrmLinkedAppearanceProjectionPlan(scene);
  if (plan.handProps.status !== "supported") throw new Error("배역 소품 투영 실패 " + plan.handProps.status);
  expect(plan.handProps.props.map(prop => prop.instance)).toEqual(items);
  return plan.signature;
}

describe("정밀 편집의 머리핀 착용", () => {
  it("빠르게 교체·이동해도 한 번씩 되돌리며 배역의 보정값과 선택을 복원한다", () => {
    const hand = prop("book", "book");
    const right = prop("petalHairClip", "right");
    right.rig.anchorId = HAIR_CLIP_ANCHORS.right;
    right.rig.deltaPosition = [0.007, -0.005, 0.001];
    const left = prop("petalHairClip", "left");
    expect(right.position).not.toBe(left.position);
    expect(right.rotationDeg).not.toBe(left.rotationDeg);
    left.color = "#993569";
    const initial = [hand, right, left];
    const { host, addVrmProp, updateVrmProp, selected, step } = editor(initial);
    const original = project(initial);
    addVrmProp("lunarHairClip");
    const lunar = host.vrmPropItems[2];
    expect(lunar).toMatchObject({ propId: "lunarHairClip" });
    expect(host.vrmPropItems).toEqual([hand, right, lunar]);
    expect(host.setCanUndo).toHaveBeenLastCalledWith(true);
    const first = project(host.vrmPropItems);
    expect(first).not.toBe(original);
    addVrmProp("ribbonHairClip");
    const ribbon = host.vrmPropItems[2];
    if (!ribbon.rig) throw new Error("리본핀 리그 누락");
    expect(host.vrmPropItems).toEqual([hand, right, ribbon]);
    expect(selected()).toBe(ribbon.uid);
    const second = project(host.vrmPropItems);
    const moved = { ...ribbon.rig, anchorId: HAIR_CLIP_ANCHORS.right };
    updateVrmProp(ribbon.uid, { rig: moved });
    expect(host.vrmPropItems).toEqual([hand, { ...ribbon, rig: moved }]);
    const final = project(host.vrmPropItems);
    const history = host.fullStateHistoryRef.current;
    expect(history.index).toBe(3);
    expect(appendStudioVrmFullStateHistory(history, host.captureFullState(), history.generation, host.activeModelId)).toBe(history);
    for (const [direction, signature, uid] of [
      [-1, second, ribbon.uid], [-1, first, lunar.uid], [-1, original, left.uid],
      [1, first, lunar.uid], [1, second, ribbon.uid], [1, final, ribbon.uid],
    ] as const) {
      step(direction);
      expect(project(host.vrmPropItems)).toBe(signature);
      expect(selected()).toBe(uid);
    }
  });

  it("좌표가 빠진 원고에서도 핀별 기본값을 분리해 두 장식을 다시 저장한다", () => {
    const left = prop("lunarHairClip", "left");
    const right = prop("lunarHairClip", "right");
    right.rig.anchorId = HAIR_CLIP_ANCHORS.right;
    const parsed = parseVrmProps({
      version: left.rig.version,
      items: [left, right].map(({ uid, propId, bone, rig }) => ({ uid, propId, bone, rig })),
    });
    expect(parsed.items).toEqual([left, right]);
    expect(project(parsed.items)).toBe(project([left, right]));
  });

  it("크기·색·같은 위치 편집은 기존 인스턴스를 유지하고 머리로 옮긴 순간에만 충돌을 해소한다", () => {
    const clip = prop("petalHairClip", "petal");
    const lunar = prop("lunarHairClip", "moon");
    const ribbon = prop("ribbonHairClip", "ribbon");
    ribbon.bone = "chest";
    const { host, updateVrmProp, step } = editor([clip, lunar, ribbon]);
    updateVrmProp(lunar.uid, { color: "#5d49a7", rig: { ...lunar.rig, deltaScale: 0.9 } });
    expect(host.vrmPropItems).toHaveLength(3);
    expect(host.fullStateHistoryRef.current.index).toBe(-1);
    const previous = host.vrmPropItems;
    updateVrmProp(ribbon.uid, { bone: "head" });
    expect(host.vrmPropItems).toEqual([{ ...ribbon, bone: "head" }]);
    step(-1);
    expect(host.vrmPropItems).toEqual(previous);
  });
});
