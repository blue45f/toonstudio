import { Box3, DoubleSide, Euler, Matrix4, Mesh, Quaternion, Ray, Vector3, type Object3D } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { expect, it } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { expectGripFingerBends, loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { coneRadius } from "./studio-stage-cone-grip";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { stageGripShape } from "./studio-stage-grip-shapes";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

const asset = "webtoon-strawberry-gelato";

/** 손가락 보정식과 독립적으로 실제 GLB의 단면과 크림이 시작되는 높이를 잰다. */
async function coneProfile() {
  const { root } = await loadStageMesh("/models/meshy-mcp/strawberry-gelato.glb");
  root.updateMatrixWorld(true);
  const shells: MeshBVH[] = [];
  let cream = Infinity;
  const point = new Vector3();
  root.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i);
      if (Math.hypot(point.x, point.z) > 0.04) cream = Math.min(cream, point.y);
    }
    shells.push(new MeshBVH(geometry));
  });
  const ray = new Ray();
  function gap(v: Vector3) {
    ray.direction.set(v.x, 0, v.z).normalize();
    ray.origin.copy(v).addScaledVector(ray.direction, 0.08);
    ray.direction.negate();
    let distance = Infinity;
    for (const shell of shells) {
      const hit = shell.raycastFirst(ray, DoubleSide);
      if (hit) distance = Math.min(distance, hit.distance - 0.08);
    }
    return distance;
  }
  return { gap, cream, box: new Box3().setFromObject(root, true) };
}

it("토끼 젤라토의 손잡이 폭은 실제 콘의 높이별 단면을 따른다", async () => {
  const { box, gap, cream } = await coneProfile();
  expect(box.min.y).toBeCloseTo(0, 3);
  expect(box.max.y).toBeCloseTo(0.27, 3);
  expect(cream).toBeGreaterThan(0.14);
  expect(cream).toBeLessThan(0.155);
  for (const y of [0.035, 0.05, 0.07, 0.085, 0.1, 0.12, 0.13]) {
    const radius = coneRadius(y);
    for (let i = 0; i < 24; i++) {
      const theta = Math.PI * i / 12;
      const point = new Vector3(radius * Math.cos(theta), y, radius * Math.sin(theta));
      expect(Math.abs(gap(point)), `${y}m / ${i * 15}도`).toBeLessThan(0.002);
    }
  }
});

function transform(model: BgCustomModelInstance) {
  return new Matrix4().compose(
    new Vector3(...model.position), new Quaternion().setFromEuler(new Euler(...model.rotation)), new Vector3(...model.scale),
  );
}

function inspect(
  root: Object3D, actor: BgCustomModelInstance, prop: BgCustomModelInstance, side: "left" | "right",
  profile: Awaited<ReturnType<typeof coneProfile>>, label: string,
) {
  const rig = readStageGripRig(root);
  if (!rig) throw new Error("손 관절이 없어요.");
  rig.controller.applyFromRestPose(actor.pose);
  rig.copy.updateMatrixWorld(true);
  const scale = prop.scale[0];
  expectGripFingerBends(rig.skin, side, label);
  const local = transform(prop).invert().multiply(transform(actor)).multiply(rig.skin.matrixWorld);
  const v = new Vector3();
  const gaps = new Array<number>(6).fill(Infinity);
  const [thumb, index] = rig[side].fingers;
  const { skinIndex, skinWeight } = rig.skin.geometry.attributes;
  let thumbTip = Infinity, indexTip = Infinity;
  let indexHeight = -Infinity, creamSurface = Infinity;
  for (const { vertex, digit } of rig[side].vertices) {
    rig.skin.getVertexPosition(vertex, v).applyMatrix4(local);
    if (digit === 1) indexHeight = Math.max(indexHeight, v.y);
    if (v.y >= profile.cream) creamSurface = Math.min(creamSurface, profile.gap(v) * scale);
    if (v.y < 0 || v.y > 0.14) continue;
    const gap = profile.gap(v) * scale;
    gaps[digit + 1] = Math.min(gaps[digit + 1], gap);
    // 뼈 끝 사이의 거리와 별개로 세 번째 마디가 움직이는 피부가 콘에 닿는지 잰다.
    if (digit !== 0 && digit !== 1) continue;
    let strongest = 0;
    for (let i = 1; i < 4; i++) if (skinWeight.getComponent(vertex, i) > skinWeight.getComponent(vertex, strongest)) strongest = i;
    const bone = rig.skin.skeleton.bones[skinIndex.getComponent(vertex, strongest)];
    if (bone === thumb[2].bone) thumbTip = Math.min(thumbTip, gap);
    if (bone === index[2].bone) indexTip = Math.min(indexTip, gap);
  }
  const a = thumb[3].bone.getWorldPosition(new Vector3());
  const b = index[3].bone.getWorldPosition(new Vector3());
  return {
    nearest: Math.min(...gaps), farthestFinger: Math.max(...gaps.slice(1)), thumbTip, indexTip,
    creamSurface, creamGap: (profile.cream - indexHeight) * scale, tipGap: a.distanceTo(b),
  };
}

it.each(["desktop", "mobile"] as const)("%s 배역 22명이 양손으로 콘을 쥐어도 검지가 크림에 닿지 않는다", async device => {
  const surface = await coneProfile();
  const shape = stageGripShape(asset);
  if (shape?.kind !== "cone") throw new Error("젤라토의 쥐기 설정이 없어요.");
  for (const name of WEBTOON_STAGE_CAST) {
    const { root } = await loadStageActor(name, device);
    const actor = createBgCustomModelInstance(name, 0);
    actor.position = [2.1, 0.4, -1.6];
    actor.rotation = [0, 0.63, 0];
    // 엄지와 검지 뿌리가 함께 움직이는 배역은 중간 크기에서도 확인한다.
    const scales = name === "dohun" || name === "haeri" ? [0.72, 0.8, 1, 1.2, 1.35] : [0.72, 1, 1.35];
    for (const scale of scales) {
      const item = createBgCustomModelInstance(asset, 1, [scale, scale, scale]);
      const left = planStageHandPropPose(root, actor, item, shape.kind, "left");
      if (!left) throw new Error(name + " 왼손 젤라토 배치 실패");
      const right = planStageHandPropPose(root, left[0], { ...item, id: "second" }, shape.kind, "right");
      if (!right) throw new Error(name + " 오른손 젤라토 배치 실패");
      expect(right[0].pose?.joints).toHaveLength(36);
      for (const [side, prop] of [["left", left[1]], ["right", right[1]]] as const) {
        const sample = inspect(root, right[0], prop, side, surface, "cone/" + device + "/" + name);
        const detail = JSON.stringify({ name, side, scale, ...sample });
        const front = new Vector3(0, 0, 1).applyEuler(new Euler(...prop.rotation));
        expect(front.dot(new Vector3(0, 0, 1).applyEuler(new Euler(...actor.rotation))), detail).toBeCloseTo(1, 6);
        expect(sample.nearest, detail).toBeGreaterThan(-0.0015);
        expect(sample.farthestFinger, detail).toBeLessThan(0.004);
        expect(sample.thumbTip, detail).toBeLessThan(0.005);
        expect(sample.indexTip, detail).toBeLessThan(0.005);
        expect(sample.creamGap, detail).toBeGreaterThan(0.01);
        expect(sample.creamSurface, detail).toBeGreaterThan(0);
        expect(sample.tipGap, detail).toBeGreaterThan(0.01);
      }
    }
  }
}, 60_000);
