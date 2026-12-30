import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh, Vector3,
} from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { liftStudioImageTo3d } from "../lift3d/studio-lift3d-pipeline";
import { buildStudioLift3dRenderBuffers } from "../lift3d/studio-lift3d-render-buffers";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { alignStageArtworkGrip, readStageArtworkGripGeometry } from "./studio-stage-artwork-grip-geometry";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";

/** 원고 소품 도구의 해상도, 앞뒤 깊이, 옆면 UV 분리를 그대로 거친다. */
function drawing(depthScale: number, keep: (x: number, y: number) => boolean = () => true, frontRatio = 0.5) {
  const width = 64, height = 112;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 6; y < 106; y++) {
    for (let x = 5; x < 59; x++) {
      if (keep(x, y)) pixels.set([219, 137, 78, 255], 4 * (y * width + x));
    }
  }
  const lift = liftStudioImageTo3d({ width, height, pixels }, {
    subject: "prop", maskMode: "alpha", keepLargestPart: false, resolution: 112,
    targetHeight: 0.14, depthScale, frontRatio,
  });
  if (!lift.ok) throw new Error(lift.detail);
  const geometry = new BufferGeometry();
  const buffers = buildStudioLift3dRenderBuffers(lift.value.geometry);
  expect(buffers.vertexCount).toBeGreaterThan(lift.value.geometry.mesh.vertices.length);
  geometry.setAttribute("position", new BufferAttribute(buffers.positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(buffers.normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(buffers.uvs, 2));
  geometry.setIndex(new BufferAttribute(buffers.indices, 1));
  return new Mesh(geometry);
}

function box(width: number, height: number, depth: number) {
  return new Mesh(new BoxGeometry(width, height, depth).translate(0, height / 2, 0));
}

describe("원화 소품의 쥐는 구간", () => {
  it.each([
    { kind: "phone", thickness: 0.09, side: "left", device: "desktop" },
    { kind: "cup", thickness: 0.55, side: "right", device: "mobile" },
  ] as const)("$kind 단면을 $device 배역의 $side 쪽 손가락이 실제로 감싼다", async ({ kind, thickness, side, device }) => {
    const mesh = drawing(thickness);
    const cache = new Group();
    cache.add(mesh);
    const normalization = 2 / 0.14;
    cache.scale.setScalar(normalization);
    cache.updateMatrixWorld(true);
    const grip = readStageArtworkGripGeometry(mesh);
    if (!grip) throw new Error("원화에서 손으로 잡을 구간을 찾지 못했어요.");
    expect(grip.kind).toBe(kind);
    expect(!!grip.plate).toBe(kind === "phone");
    expect(grip.height).toBeCloseTo(0.14, 6);
    expect(grip.width).toBeCloseTo(0.14 * 53 / 99, 4);
    expect(grip.depth).toBeCloseTo(thickness * 0.14, 3);
    expect(grip.bottom).toBeGreaterThan(0);
    expect(grip.top).toBeLessThan(grip.height);
    expect(grip.top - grip.bottom).toBeCloseTo(grip.scale * 0.08, 6);
    expect(grip.center[1]).toBeCloseTo((grip.bottom + grip.top) / 2);
    expect(cache.scale.x).toBe(normalization);

    const { root } = await loadStageActor("hajun", device);
    const actor = createBgCustomModelInstance("actor", 0);
    actor.rotation = [0, 0.74, 0];
    actor.position = [1.4, 0.15, -0.7];
    const prop = createBgCustomModelInstance("artwork", 0);
    prop.scale.fill(1 / normalization);
    const catalog = () => planStageHandPropPose(root, actor, prop, grip.kind, side, normalization * grip.scale);
    const before = grip.plate && catalog();
    const plan = planStageHandPropPose(root, actor, prop, grip.kind, side, normalization * grip.scale, grip.plate);
    if (!plan) throw new Error("선택한 손에 소품을 맞추지 못했어요.");
    const aligned = alignStageArtworkGrip(grip, plan[1], normalization * prop.scale[0]);
    const rig = readStageGripRig(root);
    if (!aligned || !rig) throw new Error("손과 원화의 좌표를 확인하지 못했어요.");
    expect(plan[1].scale).toEqual([1 / normalization, 1 / normalization, 1 / normalization]);
    rig.controller.applyFromRestPose(plan[0].pose);
    rig.copy.updateMatrixWorld(true);
    const local = new Matrix4().makeRotationFromEuler(new Euler(...aligned.rotation)).setPosition(...aligned.position).invert()
      .multiply(new Matrix4().makeRotationFromEuler(new Euler(...actor.rotation)).setPosition(...actor.position))
      .multiply(rig.skin.matrixWorld);
    // 계산에 빌린 기준 단면이 아니라 원화 메시 자체에서 피부까지의 거리를 잰다.
    const surface = new MeshBVH(mesh.geometry.clone());
    const point = new Vector3(), touching = new Set<number>();
    for (const { vertex, digit } of rig[side].vertices) {
      if (digit < 0 || touching.has(digit)) continue;
      rig.skin.getVertexPosition(vertex, point).applyMatrix4(local);
      if (surface.closestPointToPoint(point, undefined, 0, 0.008)) touching.add(digit);
    }
    expect(touching.has(0)).toBe(true);
    expect(touching.size).toBeGreaterThanOrEqual(4);
    if (grip.plate) {
      // 같은 배역의 계산용 골격을 다시 써도 원화 단면의 보정이 기본 휴대폰에 남지 않는다.
      expect(before).not.toBeNull();
      expect(plan[0].pose).not.toEqual(before?.[0].pose);
      expect(catalog()).toEqual(before);
    }
  });

  it("같은 너비에서 얇게 만든 판과 뒤가 평평한 판의 실제 앞뒤 단면을 구분한다", () => {
    const profile = (depthScale: number, frontRatio = 0.5) => {
      const grip = readStageArtworkGripGeometry(drawing(depthScale, undefined, frontRatio));
      if (!grip?.plate) throw new Error("판형 원화의 단면이 필요해요.");
      const { bottom, top, rows } = grip.plate;
      const row = rows[Math.floor((-bottom / (top - bottom)) * rows.length)];
      const middle = Math.floor(row.front.length / 2);
      expect((row.right - row.left) * grip.scale).toBeCloseTo(grip.width, 6);
      expect((row.front[middle] - row.back[middle]) * grip.scale).toBeCloseTo(grip.depth, 4);
      return {
        front: row.front[middle] * grip.scale, back: row.back[middle] * grip.scale,
        frontEdge: row.front[0] * grip.scale, backEdge: row.back[0] * grip.scale,
      };
    };
    const thin = profile(0.05), thick = profile(0.09), flat = profile(0.05, 1);
    expect(thick.front - thin.front).toBeCloseTo(0.0028, 4);
    expect(thin.back - thick.back).toBeCloseTo(0.0028, 4);
    expect(thin.backEdge).toBeGreaterThan(thin.back + 0.001);
    expect(flat.backEdge).toBeCloseTo(flat.back, 6);
    expect(flat.frontEdge).toBeLessThan(thin.frontEdge);
  });

  it("메시 자식의 앞면과 바닥 원점을 보정해도 월드 좌표의 접촉점과 원화 치수는 같다", () => {
    const mesh = box(0.072, 0.155, 0.007);
    mesh.rotation.y = Math.PI / 3;
    const original = mesh.geometry.getAttribute("position").array.slice();
    const grip = readStageArtworkGripGeometry(mesh);
    if (!grip) throw new Error("판형 소품을 읽지 못했어요.");
    expect(grip.yaw).toBeCloseTo(-Math.PI / 3);
    const placement = { position: [2, 1.5, 0.5], rotation: [0.12, 0.86, -0.46] } as const;
    const aligned = alignStageArtworkGrip(grip, placement, 1.12);
    if (!aligned) throw new Error("판형 소품을 보정하지 못했어요.");
    const gripTurn = new Euler(...placement.rotation), finalTurn = new Euler(...aligned.rotation);
    const originalPoint = new Vector3(0, 0.058 * grip.scale * 1.12, 0).applyEuler(gripTurn).add(new Vector3(...placement.position));
    const alignedPoint = new Vector3(...grip.center).multiplyScalar(1.12).applyEuler(finalTurn).add(new Vector3(...aligned.position));
    expect(alignedPoint.distanceTo(originalPoint)).toBeLessThan(1e-8);
    const front = new Vector3(0, 0, 1);
    expect(front.clone().applyEuler(mesh.rotation).applyEuler(finalTurn).distanceTo(front.applyEuler(gripTurn))).toBeLessThan(1e-8);
    expect(mesh.geometry.getAttribute("position").array).toEqual(original);
    expect(mesh.rotation.y).toBe(Math.PI / 3);
    expect(alignStageArtworkGrip(grip, placement, 0)).toBeNull();
    expect(alignStageArtworkGrip(grip, placement, Number.NaN)).toBeNull();
  });

  it("외곽 치수가 같은 원통과 각진 상자를 실제 단면으로 구분한다", () => {
    const cylinder = new Mesh(new CylinderGeometry(0.038, 0.038, 0.14, 32).translate(0, 0.07, 0));
    expect(readStageArtworkGripGeometry(cylinder)?.kind).toBe("cup");
    expect(readStageArtworkGripGeometry(box(0.076, 0.14, 0.076))).toBeNull();
  });

  it("바깥 치수가 같아도 뚫린 원화, 분리된 두 조각, 목이 급히 가늘어진 꽃병은 거절한다", () => {
    const hole = drawing(0.09, (x, y) => x < 25 || x > 38 || y < 44 || y > 58);
    const pieces = drawing(0.09, x => x < 27 || x > 36);
    const vase = drawing(0.55, (x, y) => y > 39 || x >= 23 && x <= 40);
    for (const item of [hole, pieces, vase]) expect(readStageArtworkGripGeometry(item)).toBeNull();
  });

  it("가구, 얇은 종이, 지나치게 두꺼운 판, 열린 껍질과 비정상 좌표는 임의로 고치지 않는다", () => {
    const open = box(0.072, 0.14, 0.008);
    const broken = box(0.072, 0.14, 0.008);
    const index = open.geometry.index;
    if (!index) throw new Error("삼각형 인덱스가 없어요.");
    open.geometry.setIndex(new BufferAttribute(index.array.slice(3), 1));
    broken.geometry.getAttribute("position").setZ(0, Number.NaN);
    const furniture = box(0.72, 1.4, 0.08);
    const before = furniture.scale.toArray();
    for (const item of [furniture, box(0.072, 0.14, 0.001), box(0.072, 0.14, 0.028), open, broken]) {
      expect(readStageArtworkGripGeometry(item)).toBeNull();
    }
    expect(furniture.scale.toArray()).toEqual(before);
  });
});
