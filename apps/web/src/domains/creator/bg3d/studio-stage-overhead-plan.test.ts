import { Box3, Group, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { stageScreenRight, stageTowardCamera } from "./studio-stage-floor-axis";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { readStagePlanObjects } from "./studio-stage-overhead-objects";
import { stageOverheadPlan, type StagePlanAnchor } from "./studio-stage-overhead-plan";

const person = (id: string, x: number, z: number, yaw = 0): StagePlanAnchor => ({ id, name: id, kind: "character", x, z, yaw });
const axes = { right: { x: 1, z: 0 }, toward: { x: 0, z: 1 } };

describe("위에서 본 장면의 실제 위치와 선택 번호", () => {
  it("카메라가 돌아도 좌우·앞뒤·몸 방향을 함께 바꾸고 두 사람의 바닥 거리를 보존한다", () => {
    const items = [person("가", 0, 0, Math.PI / 2), person("나", 0.6, -0.8)];
    for (const [x, z] of [[0, 1], [1, 0], [-1, -1]]) {
      const axis = stageScreenRight({ position: [x, 2, z], target: [0, 1, 0] });
      const plan = axis && stageOverheadPlan(items, { right: axis, toward: stageTowardCamera(axis) }, 260);
      if (!plan) throw new Error("평면도를 만들 수 없어요.");
      const [a, b] = plan.markers;
      expect(plan.spacing?.distance).toBeCloseTo(1);
      expect(Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y)).toBeCloseTo(plan.scale);
      if (x === 0) {
        expect(a.angle).toBeCloseTo(90);
        expect(plan.spacing?.depth).toBe(80);
        expect(b.point.x).toBeGreaterThan(a.point.x);
      } else if (x === 1) {
        expect(Math.abs(a.angle ?? 0)).toBeCloseTo(180);
        expect(plan.spacing?.depth).toBe(-60);
        expect(b.point.y).toBeGreaterThan(a.point.y);
      }
    }
  });

  it.each([96, 128, 140, 160, 180, 208, 260, 320])("폭 %i에서도 겹친 여섯 명의 원래 발점과 44px 선택 영역을 보장한다", width => {
    const plan = stageOverheadPlan(Array.from({ length: 6 }, (_, i) => person(String(i), 0, 0)), axes, width);
    if (!plan) throw new Error("평면도가 필요합니다.");
    const occupied: { x: number; y: number }[] = [];
    for (const { badge, point } of plan.markers) {
      expect(point).toEqual({ x: width / 2, y: plan.height / 2 });
      if (!badge) throw new Error("겹친 사람의 번호가 빠졌습니다.");
      expect(Math.min(badge.x, badge.y, width - badge.x, plan.height - badge.y)).toBeGreaterThanOrEqual(22);
      for (const p of occupied) expect(Math.max(Math.abs(p.x - badge.x), Math.abs(p.y - badge.y))).toBeGreaterThanOrEqual(44);
      occupied.push(badge);
    }
    expect(occupied).toHaveLength(6);
  });

  it("10 cm 이동해도 눈금이 유지되고 발점 간격이 화면에 반영된다", () => {
    const read = (x: number) => stageOverheadPlan([person("가", 0, 0), person("나", x, 0)], axes, 184);
    const before = read(1.1), after = read(1.2);
    if (!before || !after) throw new Error("두 평면도가 필요합니다.");
    expect(before.scale).toBe(after.scale);
    const width = (p: NonNullable<typeof before>) => p.markers[1].point.x - p.markers[0].point.x;
    expect(width(after) - width(before)).toBeCloseTo(before.scale * 0.1);
  });

  it("선택한 소품이 일곱 번째여도 인물과 함께 남기고 가장 가까운 인물과의 차이를 읽는다", () => {
    const actor = person("루미", 0, 0);
    const props = Array.from({ length: 7 }, (_, i) => ({ ...person("가방" + i, 0, 0.5), kind: "prop" as const, active: i === 6 }));
    const plan = stageOverheadPlan([...props, actor, person("지후", 1, 1), person("잘못된 위치", NaN, 0)], axes, 180);
    expect(plan?.markers.map(m => m.item.id)).toEqual(["루미", "지후", "가방0", "가방1", "가방2", "가방6"]);
    expect(plan?.more).toBe(3);
    expect(plan?.spacing).toEqual({ from: 6, number: 1, distance: 0.5, depth: 50 });
  });

  it("여러 인물과 소품을 함께 고르면 뒤쪽에 있는 선택 항목도 여섯 자리에 배정한다", () => {
    const props = Array.from({ length: 8 }, (_, i) => ({ ...person("꽃" + i, i, 0), kind: "prop" as const, active: i > 5 }));
    const plan = stageOverheadPlan([...props, person("하린", 0, 1)], axes, 260);
    expect(plan?.markers.map(m => m.item.id)).toEqual(["하린", "꽃0", "꽃1", "꽃2", "꽃6", "꽃7"]);
    expect(plan?.more).toBe(3);
  });

  it("자식의 로컬 좌표는 쓰지 않고 회전·배율까지 적용한 접지 경계를 읽는다", () => {
    const parent = new Group(), group = new Group();
    rememberStageModelFootprint(group, new Box3(new Vector3(-1, 0, -2), new Vector3(1, 3, 2)));
    parent.add(group);
    parent.position.set(-2, 1, 4);
    parent.rotation.y = Math.PI / 2;
    parent.scale.setScalar(2);
    group.position.set(1, 0, 2);
    const model = { id: "가게", modelId: "room", parentId: "거리", position: [1, 0, 2] as const };
    const nodes = [{ id: model.id, name: "가게" }];
    const h = createHost({ customModels: [model], primitiveObjectsRef: { current: new Map([[model.id, group]]) } });
    const [anchor] = readStagePlanObjects(h, nodes);
    expect(anchor.kind).toBe("environment");
    expect(anchor.x).toBeCloseTo(2);
    expect(anchor.z).toBeCloseTo(2);
    expect(anchor.outline?.[0]?.x).toBeCloseTo(-2);
    expect(anchor.outline?.[0]?.z).toBeCloseTo(4);
    parent.visible = false;
    expect(readStagePlanObjects(h, nodes)).toEqual([]);
    expect(readStagePlanObjects({ ...h, primitiveObjectsRef: undefined }, nodes)).toEqual([]);
  });

  it("원고에서 등록된 인물의 양 발목을 읽고 배치가 달라져 폐기된 골격은 제외한다", () => {
    const { characters: [actor] } = createStudioShared3dSceneSession([
      { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument() },
    ]);
    if (!actor) throw new Error("연결할 원고 인물이 없습니다.");
    const camera = new PerspectiveCamera(), root = new Group(), model = new Group();
    root.add(camera, model);
    const left = new Group(), rightFoot = new Group();
    model.add(left, rightFoot);
    left.position.set(-1, 0.1, 0);
    rightFoot.position.set(1, 0.1, 2);
    model.position.set(3, 0, 4);
    model.userData.studioShared3dCharacterElementId = actor.elementId;
    rememberStagePortraitRig(model, { getRawBoneNode: slot => slot === "leftFoot" ? left : slot === "rightFoot" ? rightFoot : null });
    const dispose = registerStudioSixPassActor(model, actor);
    const h = createHost({ sharedCharacters: [actor], sharedCharacterStatuses: { [actor.runtimeKey]: "ready" },
      sharedCharacterCaptureElementIds: [actor.elementId], captureRef: { current: { camera } } });
    const nodes = [{ id: "linked:lead", linkedId: actor.elementId, name: actor.label }];
    expect(readStagePlanObjects(h, nodes)).toMatchObject([{ x: 3, z: 5 }]);
    expect(readStagePlanObjects({ ...h, sharedCharacters: [{ ...actor, placementHash: `sha256:${"c".repeat(64)}` }] }, nodes)).toEqual([]);
    dispose?.();
    expect(readStagePlanObjects(h, nodes)).toEqual([]);
  });
});
