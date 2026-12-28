import { BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Quaternion, Ray, SkinnedMesh, Vector3 } from "three";
import { computeBoundsTree, MeshBVH } from "three-mesh-bvh";
import { expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { buildStageActingHandOverrides } from "./studio-stage-acting-hand";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { STAGE_CLOSED_FIST, STAGE_INDEX_POINT } from "./studio-stage-illustrated-hands";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { buildStageHandFingerJointOverrides } from "./studio-stage-proportion-ik-rig";
import { WORKSHOP_CAST } from "./studio-stage-workshop";

function dominantBones(skin: SkinnedMesh) {
  const { skinIndex, skinWeight } = skin.geometry.attributes;
  return Array.from({ length: skinWeight.count }, (_, i) => {
    let best = 0;
    for (let k = 1; k < 4; k++) {
      if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    }
    return skin.skeleton.bones[skinIndex.getComponent(i, best)].name;
  });
}

// 손끝 표식이 없는 번호형 리그에서 뼈 길이로 추정하지 않고 실제로 변형된 피부 사이를 잰다.
function handSurfaces(skin: SkinnedMesh, side: "left" | "right") {
  const indices = skin.geometry.index?.array;
  if (!indices) throw new Error("공방 인물의 손 삼각형 누락");
  const wrist = side === "left" ? "LeftHand" : "RightHand";
  const prefix = side === "left" ? "HandLoRA_Bip01_L_Finger" : "HandLoRA_Bip01_R_Finger";
  const parts = dominantBones(skin).map(name => name === wrist ? "palm"
    : name.startsWith(prefix) ? name.slice(prefix.length) : "");
  const vertices = parts.flatMap((part, i) => part ? [i] : []);

  const thumbTip: number[] = [], index: number[] = [], ring: number[] = [], little: number[] = [];
  const folded: number[] = [], palm: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (!parts[a] || !parts[b] || !parts[c]) continue;
    // 첫 숫자는 엄지부터 소지까지 0~4, 둘째 숫자는 뿌리를 제외한 두 마디의 번호다.
    const face = [parts[a], parts[b], parts[c]];
    if (face.every(p => p === "02")) thumbTip.push(a, b, c);
    if (face.every(p => p.startsWith("1"))) index.push(a, b, c);
    if (face.every(p => p.startsWith("3"))) ring.push(a, b, c);
    if (face.every(p => p.startsWith("4"))) little.push(a, b, c);
    if (face.every(p => p.length === 2 && p[0] !== "0")) folded.push(a, b, c);
    // 손목 가중치만 고르면 검지 끝이 닿는 엄지 두덩이 빠진다. 이웃 손가락 뿌리에 걸친 경계면도 포함한다.
    const base = face.filter(p => p === "palm" || p.startsWith("0"));
    if (base.length >= 2 && face.every(p => p.length !== 2 || p[0] === "0")) palm.push(a, b, c);
  }

  const positions = new Float32BufferAttribute(new Float32Array(parts.length * 3), 3);
  const point = new Vector3(), identity = new Matrix4();
  function gap(first: number[], second: number[]) {
    if (!first.length || !second.length) throw new Error("손 접촉면 누락");
    const surface = (faces: number[]) => new BufferGeometry().setAttribute("position", positions).setIndex(faces);
    const other = surface(second);
    computeBoundsTree.call(other);
    const tree = new MeshBVH(surface(first));
    return tree.closestPointToGeometry(other, identity)?.distance ?? Infinity;
  }
  return () => {
    for (const i of vertices) {
      skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld).multiplyScalar(1000);
      positions.setXYZ(i, point.x, point.y, point.z);
    }
    return { thumb: gap(thumbTip, index), little: gap(ring, little), palm: gap(folded, palm) };
  };
}

it.each(WORKSHOP_CAST)("$labelKo 양손의 주먹을 힘주어 쥐어도 손끝이 엄지와 손바닥을 뚫지 않는다", async entry => {
  const { root } = await loadStageMesh(entry.assetUrl);
  const skin = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(skin instanceof SkinnedMesh)) throw new Error("공방 인물 스킨 누락");
  const control = createStudioBg3dThreePoseController(root);
  expect(control.joints).toHaveLength(53);
  const hands = (["left", "right"] as const).map(side => {
    const rig = stageHandRig(control.joints, side);
    if (!rig) throw new Error("공방 인물의 손 관절 누락");
    // 지목할 때의 엄지와 검지는 주먹 전용 보정이 없는 번호형 리그와 같아야 한다.
    const generic = stageHandRig(control.joints.filter(joint => joint.name !== "Spine2"), side);
    const pointing = new Set(control.joints.filter(j => /_Finger[01][12]?$/u.test(j.name)).map(j => j.key));
    expect(rig.pose(STAGE_INDEX_POINT).filter(t => pointing.has(t.jointKey)))
      .toEqual(generic?.pose(STAGE_INDEX_POINT).filter(t => pointing.has(t.jointKey)));
    // 원고에는 손가락 15마디의 회전만 저장한다. 보간 구간에서 직접 맞춘 값도 다시 읽을 수 있어야 한다.
    for (const keepIndexExtended of [false, true]) {
      const spec = { curl01: 0.86, spread01: 0.12, thumbOpposition01: 0.7, keepIndexExtended };
      const saved = rig.pose(spec).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      expect(readStageHand(rig, saved).values).toMatchObject(spec);
    }
    return { side, rig, measure: handSurfaces(skin, side) };
  });

  for (const curl01 of [STAGE_CLOSED_FIST.curl01, 0.97, 1]) {
    const spec = { ...STAGE_CLOSED_FIST, curl01 };
    const turns = buildStageHandFingerJointOverrides(control.joints, { ...spec, side: "both" });
    expect(turns).toHaveLength(30);
    const joints = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    control.applyFromRestPose({ enabled: true, weight: 1, joints });
    root.updateMatrixWorld(true);
    for (const { side, rig, measure } of hands) {
      const label = `${entry.id} ${side} ${curl01}`;
      expect(readStageHand(rig, joints).values, label).toMatchObject(spec);
      const mm = measure();
      expect(mm.thumb, label).toBeGreaterThan(0.1);
      expect(mm.thumb, label).toBeLessThan(1.7);
      expect(mm.little, label).toBeGreaterThan(1);
      expect(mm.little, label).toBeLessThan(2.6);
      expect(mm.palm, label).toBeGreaterThan(0.1);
      expect(mm.palm, label).toBeLessThan(1.5);
    }
  }
});

it.each(WORKSHOP_CAST)("$labelKo 착석 시 양손을 바지에 얹고 팔꿈치와 손목을 과하게 비틀지 않는다", async entry => {
  const { root } = await loadStageMesh(entry.assetUrl);
  const skin = root.getObjectByProperty("isSkinnedMesh", true);
  const seat = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "chair-seated");
  if (!(skin instanceof SkinnedMesh) || !skin.geometry.index || !seat) throw new Error("착석 스킨과 자세 누락");
  const control = createStudioBg3dThreePoseController(root);
  const turns = [...buildStagePoseJointOverrides(control.joints, seat), ...buildStageActingHandOverrides(control.joints, seat.id)];
  const joints = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
  control.applyFromRestPose({ enabled: true, weight: 1, joints });
  root.updateMatrixWorld(true);

  // 변형 후 피부의 각 정점에서 바지를 향해 수직으로 잰다.
  const parts = dominantBones(skin), faces: number[] = [];
  const indices = skin.geometry.index.array, positions = new Float32BufferAttribute(new Float32Array(parts.length * 3), 3);
  const point = new Vector3();
  for (let i = 0; i < parts.length; i++) {
    skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld);
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if ([a, b, c].every(j => /Leg|Hips/u.test(parts[j]))) faces.push(a, b, c);
  }
  const legs = new MeshBVH(new BufferGeometry().setAttribute("position", positions).setIndex(faces));
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  for (const side of ["Left", "Right"]) {
    const wrist = side + "Hand", prefix = "HandLoRA_Bip01_" + side[0] + "_Finger";
    const gaps = new Map<string, number>();
    parts.forEach((name, i) => {
      if (name !== wrist && !name.startsWith(prefix)) return;
      point.fromBufferAttribute(positions, i);
      ray.origin.set(point.x, point.y + 0.3, point.z);
      const hit = legs.raycastFirst(ray, DoubleSide);
      if (!hit) return;
      const contact = name === wrist ? "palm" : name[prefix.length];
      gaps.set(contact, Math.min(gaps.get(contact) ?? Infinity, (point.y - hit.point.y) * 1000));
    });
    const label = entry.id + side;
    expect(gaps.size, label).toBe(6);
    expect(Math.min(...gaps.values()), label).toBeGreaterThan(0);
    expect(Math.min(...gaps.values()), label).toBeLessThan(6);
    expect(gaps.get("palm"), label).toBeLessThan(20);
    for (const [bone, limit] of [["Arm", 80], ["ForeArm", 130], ["Hand", 42]] as const) {
      const key = control.joints.find(joint => joint.name === side + bone)?.key;
      const turn = turns.find(t => t.jointKey === key);
      if (!turn) throw new Error(label + bone);
      const degrees = new Quaternion(...turn.rotation).angleTo(new Quaternion()) * 180 / Math.PI;
      expect(degrees, label + bone).toBeLessThan(limit);
    }
  }
});
