import { describe, expect, it } from "vitest";

import type { Bg3dVec3 } from "./studio-bg3d-object-ops";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { stageGripScaleRequired, stageUniformGripScale } from "./studio-stage-grip-scale";

const held = { id: "phone", parentId: "actor", handGrip: { side: "right", before: [] } } as const;

describe("손 소품이 있는 선택의 크기 조절", () => {
  it("손 소품이 숨겨지거나 잠겨도 인물과 상위 도형·모델이 선택되면 같은 배율을 쓴다", () => {
    const scene = {
      primitives: [{ id: "desk" }, { id: "base", parentId: "room" }],
      customModels: [{ id: "room" }, { id: "actor", parentId: "base" }, { ...held, visible: false, locked: true }],
    };
    expect(stageGripScaleRequired(scene, new Set(["actor"]))).toBe(true);
    expect(stageGripScaleRequired(scene, new Set(["desk", "actor"]))).toBe(true);
    expect(stageGripScaleRequired(scene, new Set(["base"]))).toBe(true);
    expect(stageGripScaleRequired(scene, new Set(["room"]))).toBe(true);
    expect(stageGripScaleRequired(scene, new Set(["desk", "phone"]))).toBe(false);
    expect(stageGripScaleRequired(scene, new Set())).toBe(false);
  });

  it("잠긴 인물은 직접 변형할 수 없어도 그 위의 받침은 움직일 수 있다", () => {
    const scene = {
      primitives: [{ id: "base" }],
      customModels: [{ id: "actor", parentId: "base", locked: true }, held],
    };
    expect(stageGripScaleRequired(scene, new Set(["actor", "phone"]))).toBe(false);
    expect(stageGripScaleRequired(scene, new Set(["base"]))).toBe(true);
  });

  it("일반 자식, 이미 분리된 소품, 사라진 부모나 순환 계층으로 다른 선택을 제한하지 않는다", () => {
    const actor = { id: "actor" };
    const selected = new Set(["actor"]);
    expect(stageGripScaleRequired({ primitives: [], customModels: [actor, { id: "book", parentId: actor.id }] }, selected)).toBe(false);
    expect(stageGripScaleRequired({ primitives: [], customModels: [actor, { ...held, parentId: null }] }, selected)).toBe(false);
    expect(stageGripScaleRequired({ primitives: [], customModels: [held] }, selected)).toBe(false);
    expect(stageGripScaleRequired({
      primitives: [{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }],
      customModels: [actor, { ...held, parentId: "a" }],
    }, selected)).toBe(false);
  });
});

describe("손 소품을 보존하는 배율", () => {
  it("세 축 중 어느 축을 늘리거나 줄여도 시작값을 기준으로 하며 취소하면 정확히 복원한다", () => {
    const start = [0.8, 0.8, 0.8] as const;
    const larger = stageUniformGripScale(start, [1.2, 0.8, 0.8], start);
    expect(larger).toEqual([1.2, 1.2, 1.2]);
    const smaller = stageUniformGripScale(start, [0.8, 0.3, 0.8], larger);
    expect(smaller).toEqual([0.3, 0.3, 0.3]);
    expect(stageUniformGripScale(start, [0.8, 0.8, 0.7], smaller)).toEqual([0.7, 0.7, 0.7]);
    const restored = stageUniformGripScale(start, [...start], smaller);
    expect(restored).toEqual([0.8, 0.8, 0.8]);
    expect(restored).not.toBe(start);
    expect(larger).toEqual([1.2, 1.2, 1.2]);
  });

  it("면의 두 축이 다르게 변하면 상대 변화가 큰 축을 따르고 함께 선택한 가구의 비율을 보존한다", () => {
    const start = [4, 1, 2] as const;
    const raw = [5, 0.5, 2] as const;
    const adjusted = stageUniformGripScale(start, raw, start);
    expect(adjusted).toEqual([2, 0.5, 1]);
    expect(stageUniformGripScale(start, adjusted, start)).toEqual(adjusted);
    expect(stageUniformGripScale(start, start, adjusted)).toEqual(start);
    expect(raw).toEqual([5, 0.5, 2]);
  });

  it("반전·비정상 수치와 저장 범위를 벗어나는 배율은 직전의 정상 크기로 되돌린다", () => {
    const start = [2, 1, 1] as const;
    const previous = [3, 1.5, 1.5] as const;
    for (const bad of [NaN, Infinity, -1, 0, 0.0009, 1001]) {
      expect(stageUniformGripScale(start, [2, bad, 1], previous)).toEqual(previous);
    }
    // 입력 축은 유효해도 나머지 축이 범위를 벗어나면 일부만 자르지 않는다.
    expect(stageUniformGripScale(start, [2, 600, 1], previous)).toEqual(previous);
    expect(stageUniformGripScale(start, [0.001, 1, 1], previous)).toEqual(previous);
    expect(stageUniformGripScale([2, 0, 1], [2, 1, 1], previous)).toEqual(previous);
    expect(stageUniformGripScale(start, [2, 0, 1], [2, NaN, 1])).toEqual(start);
  });

  it("부모 도형과 인물의 배율이 서로 상쇄되는 장면에서 회전한 휴대폰을 원래 각도로 분리한다", () => {
    const origin = [0, 0, 0] as const;
    const base = { id: "base", position: origin, rotation: origin, scale: [2, 1, 1] } as const;
    const actor = { id: "actor", parentId: base.id, position: origin, rotation: origin, scale: [0.5, 1, 1] } as const;
    const phone = { ...held, position: [0.3, 1, 0.1], rotation: [0, Math.PI / 4, 0], scale: [1, 1, 1] } as const;
    const raw = [3, 1, 1] as const;
    const detach = (scale: Bg3dVec3) =>
      calculateStudioBg3dThreeReparentTransform([{ ...base, scale }, actor, phone], phone.id, null);
    expect(detach(raw)).toBeNull();
    const free = detach(stageUniformGripScale(base.scale, raw, base.scale));
    expect(free?.rotation[1]).toBeCloseTo(Math.PI / 4, 8);
    expect(free?.position[0]).toBeCloseTo(0.45, 8);
    expect(free?.position[1]).toBeCloseTo(1.5, 8);
    for (const axis of [0, 1, 2]) expect(free?.scale[axis]).toBeCloseTo(1.5, 8);
  });
});
