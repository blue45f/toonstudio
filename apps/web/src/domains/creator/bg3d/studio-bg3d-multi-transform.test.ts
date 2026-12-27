import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  calculateStudioBg3dMultiSelectFollowerTransform,
  composeStudioBg3dDriverWorldMatrix,
  hasStudioBg3dEntityTransformChanged,
  planStudioBg3dGroundSelection,
  resolveStudioBg3dModeAwareDriverTransform,
} from "./studio-bg3d-multi-transform";
import type { StudioBg3dSnapSettings } from "./studio-bg3d-object-ops";

const SNAP_ON: StudioBg3dSnapSettings = {
  enabled: true,
  translateStep: 0.25,
  rotateStepDegrees: 15,
  translateAxes: "xyz",
};

const deg = (value: number) => (value * Math.PI) / 180;

describe("studio-bg3d-multi-transform", () => {
  it("같은 반 바퀴 기즈모 회전의 두 부호를 하나로 저장하고 인접 각도와 이동 모드는 보존한다", () => {
    const transform: Parameters<typeof resolveStudioBg3dModeAwareDriverTransform>[0] = {
      position: [0, 0, 0], rotation: [-Math.PI + 1e-14, -Math.PI + 1e-6, Math.PI], scale: [1, 1, 1],
    };
    expect(resolveStudioBg3dModeAwareDriverTransform(transform, "rotate", false, SNAP_ON).rotation)
      .toEqual([Math.PI, -Math.PI + 1e-6, Math.PI]);
    expect(resolveStudioBg3dModeAwareDriverTransform(transform, "translate", false, SNAP_ON).rotation)
      .toEqual(transform.rotation);
  });

  it("스냅 켜짐 이동(translate) 시 기존 비격자 회전과 추종 오브젝트 상대 간격·회전을 그대로 보존한다", () => {
    const initialDriverLocal = {
      position: [0.13, 0.5, -0.17] as [number, number, number],
      rotation: [0, deg(22), 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const initialFollowerLocal = {
      position: [1.5, 0.9, -0.8] as [number, number, number],
      rotation: [deg(10), deg(-33), deg(5)] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const initialSpacing = [
      initialFollowerLocal.position[0] - initialDriverLocal.position[0],
      initialFollowerLocal.position[1] - initialDriverLocal.position[1],
      initialFollowerLocal.position[2] - initialDriverLocal.position[2],
    ];

    const initialDriverWorld = composeStudioBg3dDriverWorldMatrix(initialDriverLocal);
    const initialFollowerWorld = composeStudioBg3dDriverWorldMatrix(initialFollowerLocal);

    // 기준 오브젝트를 비격자만큼 드래그한 뒤 translate 모드 스냅 커밋
    const draggedDriverRaw = {
      position: [0.62, 0.5, -0.49] as [number, number, number],
      rotation: initialDriverLocal.rotation,
      scale: initialDriverLocal.scale,
    };
    const snappedDriver = resolveStudioBg3dModeAwareDriverTransform(
      draggedDriverRaw,
      "translate",
      true,
      SNAP_ON,
    );
    // 기준 오브젝트의 위치는 0.25 격자에 스냅되지만 기존 22° 회전은 절대 15° 격자로 양자화되지 않는다.
    expect(snappedDriver.position).toEqual([0.5, 0.5, -0.5]);
    expect(snappedDriver.rotation[1]).toBeCloseTo(deg(22), 10);

    const effectiveDriverWorld = composeStudioBg3dDriverWorldMatrix(snappedDriver);
    const nextFollower = calculateStudioBg3dMultiSelectFollowerTransform({
      initialDriverWorldMatrix: initialDriverWorld,
      effectiveDriverWorldMatrix: effectiveDriverWorld,
      initialTargetWorldMatrix: initialFollowerWorld,
    });
    expect(nextFollower).not.toBeNull();
    // 추종 오브젝트는 개별 격자 스냅을 당하지 않고 기준 오브젝트와의 초기 간격 [1.37, 0.4, -0.63] 및 고유 회전을 그대로 지킨다.
    expect(nextFollower!.position[0] - snappedDriver.position[0]).toBeCloseTo(initialSpacing[0], 10);
    expect(nextFollower!.position[1] - snappedDriver.position[1]).toBeCloseTo(initialSpacing[1], 10);
    expect(nextFollower!.position[2] - snappedDriver.position[2]).toBeCloseTo(initialSpacing[2], 10);
    expect(nextFollower!.rotation[0]).toBeCloseTo(deg(10), 10);
    expect(nextFollower!.rotation[1]).toBeCloseTo(deg(-33), 10);
    expect(nextFollower!.rotation[2]).toBeCloseTo(deg(5), 10);
  });

  it("스냅 켜짐 회전(rotate) 시 기준 비격자 위치를 지킨 채 강체 회전으로 상대 거리·상대 각도를 보존한다", () => {
    const initialDriverLocal = {
      position: [0.13, 0.5, -0.17] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const initialFollowerLocal = {
      position: [2.13, 0.5, -0.17] as [number, number, number],
      rotation: [0, deg(22), 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const initialDistance = Math.hypot(
      initialFollowerLocal.position[0] - initialDriverLocal.position[0],
      initialFollowerLocal.position[2] - initialDriverLocal.position[2],
    );

    const rotatedRaw = {
      position: initialDriverLocal.position,
      rotation: [0, deg(88), 0] as [number, number, number],
      scale: initialDriverLocal.scale,
    };
    const snappedDriver = resolveStudioBg3dModeAwareDriverTransform(
      rotatedRaw,
      "rotate",
      true,
      SNAP_ON,
    );
    // 위치는 0.13, -0.17 그대로 보존되고 회전만 90°로 스냅된다.
    expect(snappedDriver.position).toEqual([0.13, 0.5, -0.17]);
    expect(snappedDriver.rotation[1]).toBeCloseTo(deg(90), 10);

    const nextFollower = calculateStudioBg3dMultiSelectFollowerTransform({
      initialDriverWorldMatrix: composeStudioBg3dDriverWorldMatrix(initialDriverLocal),
      effectiveDriverWorldMatrix: composeStudioBg3dDriverWorldMatrix(snappedDriver),
      initialTargetWorldMatrix: composeStudioBg3dDriverWorldMatrix(initialFollowerLocal),
    });
    expect(nextFollower).not.toBeNull();
    const afterDistance = Math.hypot(
      nextFollower!.position[0] - snappedDriver.position[0],
      nextFollower!.position[2] - snappedDriver.position[2],
    );
    expect(afterDistance).toBeCloseTo(initialDistance, 10);
    // 기준 0° -> 90°, 추종 22° -> 112° 로 상대 회전 차이 22°가 보존된다.
    const driverQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(...snappedDriver.rotation, "XYZ"));
    const followerQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(...nextFollower!.rotation, "XYZ"));
    const relativeAngleDeg = (driverQuat.angleTo(followerQuat) * 180) / Math.PI;
    expect(relativeAngleDeg).toBeCloseTo(22, 6);
  });

  it("planStudioBg3dGroundSelection은 다중 선택 오브젝트를 X/Z 간격과 회전을 유지한 채 한 번에 접지하고 선택된 조상의 자식은 중복 이동하지 않는다", () => {
    const primitives: BgPrimitive[] = [
      { id: "p-a", kind: "box", position: [0.13, 1.8, -0.17], rotation: [0, deg(22), 0], scale: [1, 1, 1], color: "#fff" },
      { id: "p-b", kind: "box", position: [1.5, 2.4, -0.8], rotation: [0, deg(-33), 0], scale: [1, 2, 1], color: "#eee" },
      { id: "p-child", kind: "box", parentId: "p-a", position: [0, 1.0, 0], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5], color: "#ccc" },
    ];

    const plan = planStudioBg3dGroundSelection({
      selectedIds: new Set(["p-a", "p-b", "p-child"]),
      primitives,
      customModels: [],
      readSceneObject: () => undefined,
    });

    expect(plan.changed).toBe(true);
    expect(plan.primitives[0]?.position).toEqual([0.13, 0.5, -0.17]);
    expect(plan.primitives[1]?.position).toEqual([1.5, 1, -0.8]);
    // X/Z 간격과 회전은 그대로 유지되고 자식 로컬 위치는 중복 변경되지 않는다.
    expect(plan.primitives[0]?.rotation[1]).toBeCloseTo(deg(22), 10);
    expect(plan.primitives[1]?.rotation[1]).toBeCloseTo(deg(-33), 10);
    expect(plan.primitives[2]?.position).toEqual([0, 1.0, 0]);
    expect(
      hasStudioBg3dEntityTransformChanged(
        { primitives, customModels: [] },
        { primitives: plan.primitives, customModels: plan.customModels },
      ),
    ).toBe(true);
  });

  it("직접 바닥에 맞춘 배역만 점프를 끝내며, 수동으로 먼저 내린 경우에도 저장값은 한 번만 지운다", () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.5, 0.4), new THREE.MeshBasicMaterial());
    mesh.position.set(1, 1.11, -2);
    const actor: BgCustomModelInstance = {
      id: "jump", modelId: "actor", position: mesh.position.toArray(), rotation: [0, 0, 0], scale: [1, 1, 1],
      pose: { enabled: true, weight: 0.5, soleLift: 0.32, joints: [{ jointKey: "skin-0:joint-2", rotationOffset: [0, 0, 0, 1] }] },
    };
    const blocked = { ...actor, id: "locked", locked: true };
    const pending = { ...actor, id: "loading" };
    const input = {
      selectedIds: new Set([actor.id, blocked.id, pending.id]), primitives: [], customModels: [actor, blocked, pending],
      findSupportY: () => 0.2, readSceneObject: (id: string) => id === actor.id ? mesh : undefined,
    };
    try {
      const plan = planStudioBg3dGroundSelection(input);
      expect(plan.result).toMatchObject({ status: "moved", moved: 1, skipped: 2 });
      const [landed, locked, loading] = plan.customModels;
      expect(landed.position[1]).toBeCloseTo(0.95, 6);
      expect(landed.pose).toEqual({ enabled: true, weight: 0.5, joints: actor.pose?.joints });
      expect(landed.pose).not.toHaveProperty("soleLift");
      expect(locked).toBe(blocked);
      expect(loading).toBe(pending);
      expect(actor.pose?.soleLift).toBe(0.32);
      mesh.position.fromArray(landed.position);
      // 화면에 이전 위치가 남아 있는 동안에는 원고의 점프도 그대로 둔다.
      expect(planStudioBg3dGroundSelection(input).changed).toBe(false);
      const manual = planStudioBg3dGroundSelection({ ...input, customModels: [{ ...actor, position: landed.position }] });
      expect(manual.changed).toBe(true);
      expect(manual.customModels[0]).toEqual(landed);
      expect(planStudioBg3dGroundSelection({ ...input, customModels: manual.customModels }).changed).toBe(false);
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("회전한 모델의 실제 최저점이 바닥에 닿도록 부모 배율을 반영한 로컬 좌표를 돌려준다", () => {
    const parent = new THREE.Group(), placement = new THREE.Group();
    parent.add(placement);
    parent.position.y = 0.8;
    parent.scale.set(1.25, 1.7, 1.25);
    placement.position.set(2, 3, -1);
    placement.rotation.z = Math.PI / 4;
    // 회전 후 외접 상자의 아래 모서리에는 실제 정점이 없다.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, -1, 0], 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    placement.add(mesh);
    const plan = planStudioBg3dGroundSelection({
      selectedIds: new Set(["prop"]),
      primitives: [],
      customModels: [{
        id: "prop", modelId: "triangle", position: [2, 3, -1], rotation: [0, 0, Math.PI / 4], scale: [1, 1, 1],
      }],
      readSceneObject: () => placement,
    });
    expect(plan.changed).toBe(true);
    const result = plan.customModels[0];
    if (!result) throw new Error("접지 위치가 없습니다.");
    expect(result.position[0]).toBeCloseTo(2);
    expect(result.position[2]).toBeCloseTo(-1);
    expect(result.rotation).toEqual([0, 0, Math.PI / 4]);
    expect(placement.position.y).toBe(3);
    placement.position.fromArray(result.position);
    parent.updateMatrixWorld(true);
    expect(new THREE.Box3().setFromObject(placement, true).min.y).toBeCloseTo(0, 7);
    expect(new THREE.Box3().setFromObject(placement).min.y).toBeLessThan(-1);
    placement.position.y += 1e-10;
    expect(planStudioBg3dGroundSelection({
      selectedIds: new Set(["prop"]), primitives: [], customModels: plan.customModels,
      readSceneObject: () => placement,
    }).changed).toBe(false);
    geometry.dispose();
    mesh.material.dispose();
  });

  it("소품을 먼저 골라도 가구와 같은 거리만 한 번 내리고 다른 물체는 따로 접지한다", () => {
    const models = ["desk", "cup", "lamp", "bag"].map((id, index) => ({
      id, modelId: id, position: new THREE.Vector3(index, index === 0 ? 1.5 : 2.5, 0).toArray(),
      rotation: new THREE.Vector3().toArray(), scale: new THREE.Vector3(1, 1, 1).toArray(),
    }));
    const objects = new Map(models.map(model => {
      const object = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
      object.position.fromArray(model.position);
      return [model.id, object] as const;
    }));
    const selectedIds = new Set(["lamp", "cup", "bag", "desk"]);
    const tabletopSupports = new Map([["cup", "desk"], ["lamp", "desk"]]);
    const input = {
      selectedIds, primitives: [], customModels: models, tabletopSupports,
      readSceneObject: (id: string) => objects.get(id),
      findSupportY: ([x]: readonly number[]) => x === 0 ? 0.3 : 0,
    };
    const plan = planStudioBg3dGroundSelection(input);
    expect(plan.result).toEqual({ status: "moved", moved: 4, deltaY: null, skipped: 0 });
    const [desk, cup, lamp, bag] = plan.customModels.map(model => model.position[1]);
    expect(desk).toBeCloseTo(0.8);
    expect(cup - desk).toBeCloseTo(1);
    expect(lamp - desk).toBeCloseTo(1);
    expect(bag).toBeCloseTo(0.5);
    for (const model of plan.customModels) objects.get(model.id)?.position.fromArray(model.position);
    expect(planStudioBg3dGroundSelection({ ...input, customModels: plan.customModels }).result.status).toBe("already");
    objects.delete("lamp");
    expect(planStudioBg3dGroundSelection(input).changed).toBe(false);
  });

  it("선택 묶음을 지지면에서 제외하고 월드 좌표로 구한 높이만큼 회전·배율이 다른 부모 아래에서 옮긴다", () => {
    const parent = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    parent.add(mesh);
    parent.rotation.z = Math.PI / 4;
    parent.scale.set(2.1, 0.8, 1.4);
    parent.position.set(3, 0.7, -1);
    mesh.position.set(1, 3, -2);
    parent.updateMatrixWorld(true);
    const before = new THREE.Box3().setFromObject(mesh);
    const center = before.getCenter(new THREE.Vector3());
    const selectedIds = new Set(["actor", "room", "locked"]);
    const seen: number[][] = [];
    const actor = { id: "actor", modelId: "person", position: mesh.position.toArray(),
      rotation: new THREE.Vector3().toArray(), scale: mesh.scale.toArray() };
    const plan = planStudioBg3dGroundSelection({
      selectedIds, primitives: [], customModels: [actor, { ...actor, id: "room", modelId: "room" }, { ...actor, id: "locked", locked: true }],
      readSceneObject: () => mesh,
      isSupportModel: model => model.modelId === "room",
      findSupportY: (foot, excluded) => {
        expect(excluded).toEqual(selectedIds);
        seen.push([...foot]);
        return 0.65;
      },
    });
    expect(seen).toEqual([[center.x, before.min.y, center.z]]);
    expect(plan.result).toMatchObject({ status: "moved", moved: 1, skipped: 2, deltaY: 0.65 - before.min.y });
    const [moved, room, locked] = plan.customModels;
    expect(room?.position).toEqual(actor.position);
    expect(locked?.position).toEqual(actor.position);
    if (!moved) throw new Error("이동한 대상이 없습니다.");
    mesh.position.fromArray(moved.position);
    parent.updateMatrixWorld(true);
    const after = new THREE.Box3().setFromObject(mesh);
    expect(after.min.y).toBeCloseTo(0.65, 8);
    expect(after.min.x).toBeCloseTo(before.min.x, 8);
    expect(after.min.z).toBeCloseTo(before.min.z, 8);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("잘못된 지지면이나 거꾸로 계산할 수 없는 부모로는 위치를 덮어쓰지 않는다", () => {
    const parent = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    parent.add(mesh);
    mesh.position.y = 2;
    const primitive: BgPrimitive = { id: "box", kind: "box", color: "#fff", position: [0, 2, 0],
      rotation: [0, 0, 0], scale: [1, 1, 1] };
    const input = { selectedIds: new Set(["box"]), primitives: [primitive], customModels: [],
      readSceneObject: () => mesh };
    expect(planStudioBg3dGroundSelection({ ...input, findSupportY: () => Number.NaN }).result.status).toBe("unavailable");
    expect(planStudioBg3dGroundSelection({ ...input, effectivelyVisibleLayerIds: new Set() }).result.status).toBe("hidden");
    expect(planStudioBg3dGroundSelection({ ...input, findSupportY: () => null }).primitives[0]?.position).toEqual([0, 0.5, 0]);
    parent.scale.setY(0);
    const failed = planStudioBg3dGroundSelection(input);
    expect(failed.changed).toBe(false);
    expect(failed.result.status).toBe("unavailable");
    expect(failed.primitives[0]).toBe(primitive);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("함께 고른 두 개의 발높이를 각각 측정하고 다시 접지할 때는 이력을 만들지 않는다", () => {
    const box: BgPrimitive = { id: "box", kind: "box", color: "#fff", position: [-2, -1, 0],
      rotation: [0, 0, 0], scale: [1, 1, 1] };
    const input = { selectedIds: new Set(["box", "other"]), customModels: [],
      readSceneObject: () => undefined, findSupportY: ([x]: readonly number[]) => x < 0 ? 0.35 : 0.8 };
    const moved = planStudioBg3dGroundSelection({ ...input, primitives: [box, { ...box, id: "other", position: [1, 2, 0] }] });
    expect(moved.result).toEqual({ status: "moved", moved: 2, deltaY: null, skipped: 0 });
    expect(moved.primitives[0]?.position[1]).toBeCloseTo(0.85);
    expect(moved.primitives[1]?.position[1]).toBeCloseTo(1.3);
    expect(planStudioBg3dGroundSelection({ ...input, primitives: moved.primitives }).result.status).toBe("already");
  });
});
