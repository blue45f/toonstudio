import { describe, expect, it, vi } from "vitest";

import { createStudioVrmLinkedAppearanceProjectionPlan } from "./studio-vrm-linked-appearance-projection-plan";
import { planFullStateRestore, serializeFullVrmState } from "./studio-vrm-poser-utils";
import { createStudioVrmPropActions } from "./studio-vrm-prop-actions";
import { HAIR_CLIP_ANCHORS } from "./studio-vrm-prop-anchors";
import { restoredPropSelection } from "./studio-vrm-prop-placement";
import { ORIGINAL_VRM_PROPS, VRM_PROPS, createPropInstance, parseVrmProps, serializeVrmProps, type PropInstance } from "./studio-vrm-props";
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
    captureFullState: () => serializeFullVrmState({
      modelId: activeModelId, props: serializeVrmProps(items), expressionWeights: { happy: 0.75 },
      fingerOverrides: { rightIndexProximal: [0, 0, 0.47], leftLittleProximal: [0, 0, -0.18] },
    }),
    get vrmPropItems() { return items; },
    setVrmPropItems: (change: (current: PropInstance[]) => PropInstance[]) => { items = change(items); },
    setSelectedVrmPropUid: (uid: string | null | ((old: string | null) => string | null)) => {
      selected = typeof uid === "function" ? uid(selected) : uid;
    },
    setCanUndo: vi.fn(), setCanRedo: vi.fn(),
  };
  const step = (direction: -1 | 1) => {
    const { history, snapshot } = stepStudioVrmFullStateHistory(fullStateHistoryRef.current, direction, activeModelId);
    if (!snapshot) throw new Error("복원할 이력 누락");
    expect(snapshot.expressionWeights).toEqual({ happy: 0.75 });
    expect(snapshot.fingerOverrides).toEqual({ rightIndexProximal: [0, 0, 0.47], leftLittleProximal: [0, 0, -0.18] });
    fullStateHistoryRef.current = history;
    const next = planFullStateRestore(snapshot).propsItems;
    selected = selected && restoredPropSelection(items, selected, next);
    items = next;
  };
  return { host, step, selected: () => selected, ...createStudioVrmPropActions(host) };
}

function project(items: PropInstance[]) {
  const serialized = JSON.stringify({ ...createStudioVrmSceneDocument(), props: serializeVrmProps(items) });
  const scene = normalizeStudioVrmSceneDocument(JSON.parse(serialized));
  const plan = createStudioVrmLinkedAppearanceProjectionPlan(scene);
  if (plan.handProps.status !== "supported") throw new Error("배역 소품 투영 실패 " + plan.handProps.status);
  expect(plan.handProps.props.map(prop => prop.instance)).toEqual(items);
  return plan.signature;
}

it("장면 소품은 원본과 개선형 모두 인물에 새로 장착되거나 다른 소품을 대체하지 않는다", () => {
  const book = prop("book", "held");
  const { host, selected, addVrmProp, updateVrmProp } = editor([book]);
  host.setSelectedVrmPropUid(book.uid);
  const recipe = createStudioVrmPropActions(host, "recipe");
  const sceneIds = new Set([...ORIGINAL_VRM_PROPS, ...VRM_PROPS]
    .filter(def => def.id.startsWith("blender_") && def.category === "body").map(def => def.id));
  expect(sceneIds.has("blender_school_desk")).toBe(true);
  expect(sceneIds.has("blender_hanging_sign_v8")).toBe(true);
  for (const propId of sceneIds) {
    expect(addVrmProp(propId), propId).toBe(false);
    expect(recipe.addVrmProp(propId), propId).toBe(false);
    expect(updateVrmProp(book.uid, { propId }), propId).toBe(false);
  }
  expect(host.vrmPropItems).toEqual([book]);
  expect(selected()).toBe(book.uid);
  expect(host.fullStateHistoryRef.current.index).toBe(-1);
  expect(host.setCanUndo).not.toHaveBeenCalled();
  expect(host.setCanRedo).not.toHaveBeenCalled();
});

it.each(["blender_potted_monstera", "blender_ramen_bowl", "blender_school_desk", "blender_robot_pet", "blender_robot_pet_v8"])(
  "%s의 새 장착은 막고 저장한 소품은 편집·제거·실행 취소할 수 있다",
  (id) => {
    const item = prop(id, `saved-${id}`);
    const restored = parseVrmProps(serializeVrmProps([item])).items;
    expect(restored).toEqual([item]);
    const { host, selected, addVrmProp, updateVrmProp, removeVrmProp, step } = editor(restored);
    host.setSelectedVrmPropUid(item.uid);
    expect(addVrmProp(id)).toBe(false);
    expect(host.fullStateHistoryRef.current.index).toBe(-1);
    expect(selected()).toBe(item.uid);
    const rig = { ...item.rig, deltaPosition: [0.01, -0.02, 0.03] as const };
    expect(updateVrmProp(item.uid, { rig })).toBe(true);
    expect(removeVrmProp(item.uid)).toBe(true);
    expect(host.vrmPropItems).toEqual([]);
    expect(selected()).toBeNull();
    step(-1);
    expect(host.vrmPropItems).toEqual([{ ...item, rig }]);
    step(1);
    expect(host.vrmPropItems).toEqual([]);
  },
);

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

describe("정밀 편집의 손 소품 명령", () => {
  it.each([["pencil", "writing-grip"], ["mic", "palm-grip"]])("%s의 접점과 자동 크기를 하나씩 되돌리고 손끝 보정은 보존한다", (id, anchorId) => {
    const held = prop(id, "held");
    const rig = { ...held.rig, anchorId, deltaPosition: [0.003, 0, 0] as const };
    const { host, updateVrmProp, step } = editor([{ ...held, rig }]);
    const turned = { ...rig, anchorId: "primary" };
    const resized = { ...turned, autoScale: false };
    expect(updateVrmProp(held.uid, { rig: turned })).toBe(true);
    expect(updateVrmProp(held.uid, { rig: resized })).toBe(true);
    expect(host.fullStateHistoryRef.current.entries).toHaveLength(3);
    for (const [direction, expected] of [[-1, turned], [-1, rig], [1, turned], [1, resized]] as const) {
      step(direction);
      expect(host.vrmPropItems[0]).toMatchObject({ uid: "held", bone: held.bone, rig: expected });
    }
  });

  it("React가 새 목록을 렌더하기 전 누른 두 장착과 맞바꾸기도 세 번으로 남긴다", () => {
    const { host, selected } = editor([]);
    const queued: Array<(previous: PropInstance[]) => PropInstance[]> = [];
    const actions = createStudioVrmPropActions({
      ...host, setVrmPropItems: (change: (previous: PropInstance[]) => PropInstance[]) => queued.push(change),
    });
    expect(actions.addVrmProp("smartphone")).toBe(true);
    expect(actions.addVrmProp("mug")).toBe(true);
    const mug = selected();
    if (!mug) throw new Error("선택한 머그컵이 없습니다.");
    expect(actions.updateVrmProp(mug, { bone: "rightHand" })).toBe(true);
    const items = queued.reduce((value, update) => update(value), host.vrmPropItems);
    const history = host.fullStateHistoryRef.current;
    expect(history.entries.map(entry => planFullStateRestore(entry).propsItems.map(p => p.bone))).toEqual([
      [], ["rightHand"], ["rightHand", "leftHand"], ["leftHand", "rightHand"],
    ]);
    expect(items).toEqual(planFullStateRestore(history.entries[history.index]).propsItems);
    const settled = serializeFullVrmState({ ...host.captureFullState(), props: serializeVrmProps(items) });
    expect(appendStudioVrmFullStateHistory(history, settled, history.generation, host.activeModelId)).toBe(history);
  });

  it("배역 레시피는 바깥쪽 실행 취소 단위와 지정한 배치를 유지한다", () => {
    const phone = prop("smartphone", "phone");
    phone.bone = "leftHand";
    const { host } = editor([phone, prop("petalHairClip", "clip")]);
    const actions = createStudioVrmPropActions(host, "recipe");
    expect(actions.addVrmProp("lunarHairClip")).toBe(true);
    expect(host.vrmPropItems).toEqual([phone, expect.objectContaining({ propId: "lunarHairClip" })]);
    expect(host.fullStateHistoryRef.current.index).toBe(-1);
  });

  it("양손 장착, 손 바꾸기, 교체, 하나씩 해제와 전체 해제를 각각 한 번씩 복원한다", () => {
    const pin = prop("lunarHairClip", "lunar");
    const { host, step, selected, addVrmProp, updateVrmProp, removeVrmProp, clearVrmProps } = editor([pin]);
    const timeline = [project([pin])];
    expect(addVrmProp("smartphone")).toBe(true);
    const phone = host.vrmPropItems[1];
    expect(phone.bone).toBe("rightHand");
    timeline.push(project(host.vrmPropItems));
    expect(addVrmProp("mug")).toBe(true);
    const cup = host.vrmPropItems[2];
    expect(cup.bone).toBe("leftHand");
    timeline.push(project(host.vrmPropItems));
    expect(addVrmProp("shoppingBag")).toBe(false);
    expect(addVrmProp("shoppingBag", { hand: "leftHand", uid: phone.uid })).toBe(false);
    expect(host.fullStateHistoryRef.current.index).toBe(2);
    expect(selected()).toBe(cup.uid);
    expect(updateVrmProp(cup.uid, { bone: "rightHand" })).toBe(true);
    const moved = { ...cup, bone: "rightHand" } as const;
    expect(host.vrmPropItems).toEqual([pin, { ...phone, bone: "leftHand" }, moved]);
    timeline.push(project(host.vrmPropItems));
    expect(addVrmProp("shoppingBag", { hand: "rightHand", uid: cup.uid })).toBe(true);
    const bag = host.vrmPropItems[2];
    expect(bag).toMatchObject({ propId: "shoppingBag", bone: "rightHand" });
    expect(selected()).toBe(bag.uid);
    timeline.push(project(host.vrmPropItems));
    step(-1);
    expect(selected()).toBe(cup.uid);
    step(1);
    expect(selected()).toBe(bag.uid);
    expect(removeVrmProp("없는 소품")).toBe(false);
    expect(removeVrmProp(bag.uid)).toBe(true);
    expect(selected()).toBeNull();
    timeline.push(project(host.vrmPropItems));
    expect(clearVrmProps()).toBe(true);
    expect(clearVrmProps()).toBe(false);
    expect(host.fullStateHistoryRef.current.index).toBe(6);
    for (const signature of timeline.slice().reverse()) {
      step(-1);
      expect(project(host.vrmPropItems)).toBe(signature);
    }
    for (const signature of timeline.slice(1)) {
      step(1);
      expect(project(host.vrmPropItems)).toBe(signature);
    }
    step(1);
    expect(host.vrmPropItems).toEqual([]);
  });

  it("책을 받치던 손과 보정값을 구분하고 다른 물건을 집을 때만 보조 접촉을 푼다", () => {
    const book = prop("book", "book");
    if (!book.rig.secondary) throw new Error("책의 보조 손 설정 누락");
    book.rig.secondary.influence = 0.68;
    book.rig.secondary.elbowHint = [0.05, 0.21, 0.07];
    book.rig.deltaPosition = [0.009, 0.004, -0.02];
    const { host, addVrmProp, step, updateVrmProp } = editor([book]);
    addVrmProp("mug");
    const [resting, cup] = host.vrmPropItems;
    const support = { ...book.rig.secondary, enabled: false };
    expect(resting).toEqual({ ...book, rig: { ...book.rig, secondary: support } });
    expect(cup.bone).toBe("rightHand");
    updateVrmProp(book.uid, { bone: "rightHand" });
    expect(host.vrmPropItems[0].rig?.secondary).toEqual({ ...support, bone: "leftHand" });
    const signature = project(host.vrmPropItems);
    step(-1);
    step(-1);
    expect(host.vrmPropItems).toEqual([book]);
    expect(host.vrmPropItems[0].rig?.secondary?.enabled).toBe(true);
    step(1);
    step(1);
    expect(project(host.vrmPropItems)).toBe(signature);
  });

  it("손 위치와 직접 설정한 쥐기 강도를 보존하며 새 편집이 있으면 다시 실행만 비운다", () => {
    const cup = prop("mug", "cup");
    const { host, step, updateVrmProp, removeVrmProp } = editor([cup]);
    updateVrmProp(cup.uid, { rig: { ...cup.rig, gripFit: 1.23 }, color: "#a0bf89" });
    expect(host.fullStateHistoryRef.current.index).toBe(-1);
    const before = project(host.vrmPropItems);
    updateVrmProp(cup.uid, { bone: "leftHand" });
    const placed = host.vrmPropItems[0];
    expect(placed).toMatchObject({ bone: "leftHand", color: "#a0bf89", rig: { gripFit: 1.23 } });
    step(-1);
    expect(project(host.vrmPropItems)).toBe(before);
    removeVrmProp(cup.uid);
    expect(host.setCanRedo).toHaveBeenLastCalledWith(false);
    step(-1);
    expect(project(host.vrmPropItems)).toBe(before);
  });

  it("기존에 여러 소품을 겹쳐 둔 손은 교체로 삭제하지 않으며 수동으로 분리할 수 있다", () => {
    const phone = prop("smartphone", "phone"), bag = prop("shoppingBag", "bag"), book = prop("book", "book");
    const { host, addVrmProp, removeVrmProp, updateVrmProp } = editor([phone, bag, book]);
    expect(addVrmProp("mug", { hand: "rightHand", uid: phone.uid })).toBe(false);
    expect(updateVrmProp(phone.uid, { bone: "leftHand" })).toBe(false);
    expect(updateVrmProp(phone.uid, { rig: { ...phone.rig, autoFingerPose: false } })).toBe(true);
    expect(removeVrmProp(book.uid)).toBe(true);
    expect(updateVrmProp(phone.uid, { bone: "leftHand" })).toBe(true);
    expect(host.vrmPropItems[0]).toMatchObject({ uid: phone.uid, bone: "leftHand", rig: { autoFingerPose: false } });
    expect(host.vrmPropItems[1]).toEqual(bag);
  });

  it("관절 보정 중이나 다른 모델의 이력으로는 소품을 지우거나 덮어쓰지 않는다", () => {
    const phone = prop("smartphone", "phone");
    const { host, addVrmProp, clearVrmProps, removeVrmProp } = editor([phone]);
    host.persistentIkCaptureIsReady = () => false;
    expect(addVrmProp("book")).toBe(false);
    expect(clearVrmProps()).toBe(false);
    host.persistentIkCaptureIsReady = () => true;
    host.activeModelId = "user:another";
    expect(removeVrmProp(phone.uid)).toBe(false);
    expect(host.vrmPropItems).toEqual([phone]);
    expect(host.fullStateHistoryRef.current.index).toBe(-1);
  });
});
