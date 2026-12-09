import { Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, type StudioMannequinJointId } from "../studio-mannequin-model";
import { canonicalizeStudioMannequinRigState, createStudioMannequinRestPose, encodeStudioMannequinShareHash, parseStudioMannequinShareHash, parseStudioMannequinState, serializeStudioMannequinState } from "../studio-mannequin-poses";
import { createStudioMannequinJointScaleProjection } from "./studio-mannequin-joint-scale-projection";
import { DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE, normalizeStudioMannequinPerspective, studioMannequinPerspectiveGain } from "./studio-mannequin-perspective-settings";

describe("포저 원근 과장의 입력과 원본 비례", () => {
  it("기존 문서·잘못된 값은 0%이며 범위 밖 입력은 0–200%로 정규화한다", () => {
    for (const value of [undefined, null, [], { strength: NaN }, { strength: Infinity }]) expect(normalizeStudioMannequinPerspective(value)).toEqual(DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE);
    expect(normalizeStudioMannequinPerspective({ profile: "comic", strength: 260 })).toEqual({ profile: "comic", strength: 200 });
    expect(normalizeStudioMannequinPerspective({ profile: "unknown", strength: -3 })).toEqual(DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE);
    expect(normalizeStudioMannequinPerspective({ profile: "comic", strength: 74.6 }).strength).toBe(75);
  });

  it("0%는 카메라와 부위에 무관하게 원본이고 comic은 같은 깊이의 simple보다 강하다", () => {
    const input = { jointId: "leftHand" as const, depth: 2.3, centerDepth: 3, bodyHeight: 1.7, fovDeg: 45 };
    expect(studioMannequinPerspectiveGain({ ...input, settings: { profile: "comic", strength: 0 } })).toBe(1);
    const simple = studioMannequinPerspectiveGain({ ...input, settings: { profile: "simple", strength: 100 } });
    const comic = studioMannequinPerspectiveGain({ ...input, settings: { profile: "comic", strength: 100 } });
    expect(simple).toBeGreaterThan(1); expect(comic).toBeGreaterThan(simple);
    expect(studioMannequinPerspectiveGain({ ...input, depth: 3.7, settings: { profile: "comic", strength: 100 } })).toBeLessThan(1);
    expect(studioMannequinPerspectiveGain({ ...input, depth: -1, settings: { profile: "comic", strength: 200 } })).toBe(1);
  });

  it("부모 배율을 자식에 중복 적용하지 않고 반복·실패·0%에서 원래 scale을 보존한다", () => {
    const root = new Group(), parent = new Group(), child = new Group();
    root.add(parent); parent.add(child); parent.scale.set(2, 3, 4); child.scale.set(0.5, 0.5, 0.5);
    const projector = createStudioMannequinJointScaleProjection(new Map<StudioMannequinJointId, Group>([["chest", parent], ["leftHand", child]]));
    const gains = new Map<StudioMannequinJointId, number>([["chest", 1.5], ["leftHand", 2]]);
    projector.apply(gains); root.updateMatrixWorld(true);
    expect(child.getWorldScale(new Vector3()).toArray()).toEqual([2, 3, 4]);
    const scales = [parent.scale.toArray(), child.scale.toArray()];
    projector.apply(gains); expect([parent.scale.toArray(), child.scale.toArray()]).toEqual(scales);
    expect(() => projector.apply(new Map([["leftHand", NaN]]))).toThrow();
    expect([parent.scale.toArray(), child.scale.toArray()]).toEqual(scales);
    projector.apply(new Map());
    expect(parent.scale.toArray()).toEqual([2, 3, 4]); expect(child.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
  });

  it("기본 저장 바이트는 유지하고 비기본 설정은 JSON과 공유 링크에서 왕복한다", () => {
    const state = { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, pose: createStudioMannequinRestPose() };
    expect(canonicalizeStudioMannequinRigState({ perspectiveExaggeration: DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE })).toBeUndefined();
    expect(serializeStudioMannequinState({ ...state, rig: { perspectiveExaggeration: DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE } })).toBe(serializeStudioMannequinState(state));
    const changed = { ...state, rig: { perspectiveExaggeration: { profile: "comic" as const, strength: 175 } } };
    const json = serializeStudioMannequinState(changed), restored = parseStudioMannequinState(json);
    expect(restored?.rig?.perspectiveExaggeration).toEqual(changed.rig.perspectiveExaggeration);
    expect(restored?.pose).toEqual(state.pose);
    expect(parseStudioMannequinShareHash(encodeStudioMannequinShareHash(changed))?.rig?.perspectiveExaggeration).toEqual(changed.rig.perspectiveExaggeration);
  });
});
