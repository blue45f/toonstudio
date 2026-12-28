import { BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Ray, SkinnedMesh, Vector3 } from "three";
import { computeBoundsTree, MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { STUDIO_STAGE_VRM_WEBTOON_CAST } from "./studio-stage-actor-catalog";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND } from "./studio-stage-hand-values";
import { illustratedFingerTurns, STAGE_FLAT_HAND, STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { STAGE_WAIST_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

// 같은 손가락의 접히는 두 마디와 손가락 뿌리의 공유 피부는 검사 대상에서 뺀다.
function clenchedHand(skin: SkinnedMesh, side: string, part: "palm" | "thumb" | "index" | "middle" | "ring") {
  const finger = part === "index" || part === "middle" || part === "ring";
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  if (!skin.geometry.index) throw new Error("손의 삼각형을 찾지 못했습니다.");
  const indices = skin.geometry.index.array;
  const joints = skin.skeleton.bones.map(bone => {
    const name = bone.name.replace(/^mixamorig:?/u, "").toLowerCase();
    if (!name.startsWith(side + "hand")) return 0;
    if (name.endsWith("hand")) return 1;
    if (name.includes("thumb")) return 2;
    if (finger) return name.includes(part) ? 4 : 0;
    return name.endsWith("1") ? 3 : 4;
  });
  const target = part === "palm" ? 1 : part === "thumb" ? 2 : 4;
  const groups = new Uint8Array(position.count);
  const hand: number[] = [], tips: number[] = [], faces: number[] = [], thumbFaces: number[] = [];
  for (let i = 0; i < position.count; i++) {
    let j = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, j)) j = k;
    groups[i] = joints[skinIndex.getComponent(i, j)];
    if (groups[i]) hand.push(i);
    if (groups[i] === (finger ? 2 : 4)) tips.push(i);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (groups[a] === target && groups[b] === target && groups[c] === target) faces.push(a, b, c);
    if (finger && groups[a] === 2 && groups[b] === 2 && groups[c] === 2) thumbFaces.push(a, b, c);
  }
  expect(tips.length).toBeGreaterThan(0);
  expect(faces.length).toBeGreaterThan(0);
  const surface = new BufferGeometry();
  const vertices = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  surface.setAttribute("position", vertices);
  surface.setIndex(faces);
  const point = new Vector3(), direction = new Vector3(), ray = new Ray();
  return (checkContact = false) => {
    for (const i of hand) skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld).toArray(vertices.array, i * 3);
    const bvh = new MeshBVH(surface);
    if (checkContact) {
      const thumb = new BufferGeometry().setAttribute("position", vertices).setIndex(thumbFaces);
      // Install the BVH through its own extension: transitive older Three augmentation
      // declarations must not dictate the runtime BVH instance used by this contact test.
      const thumbTree = computeBoundsTree.call(thumb);
      expect(thumbTree).toBeInstanceOf(MeshBVH);
      expect(thumb.boundsTree).toBe(thumbTree);
      const identity = new Matrix4();
      expect(bvh.intersectsGeometry(thumb, identity)).toBe(false);
      const gap = bvh.closestPointToGeometry(thumb, identity);
      expect(gap?.distance).toBeGreaterThan(0.0003);
      expect(gap?.distance).toBeLessThan(0.003);
    }
    for (const i of tips) {
      point.fromBufferAttribute(vertices, i);
      // 단순 접촉은 허용한다. 양쪽에서 바깥으로 나가는 축이 둘 이상일 때만 내부로 본다.
      const nearest = bvh.closestPointToPoint(point, undefined, 0, 0.002);
      if (nearest && nearest.distance <= 0.002) continue;
      let inside = 0;
      for (let axis = 0; axis < 3; axis++) {
        if ([-1, 1].every(sign => {
          ray.set(point, direction.set(0, 0, 0).setComponent(axis, sign));
          const hit = bvh.raycastFirst(ray, DoubleSide, 0, 0.08);
          return hit?.face && hit.face.normal.dot(ray.direction) > 0;
        })) inside++;
      }
      if (inside >= 2) return true;
    }
    return false;
  };
}

// 엄지와 손바닥을 합치면 사이의 빈틈도 두 방향에서 막혀 내부로 오인할 수 있다.
function fingersInsideHand(skin: SkinnedMesh, side: string) {
  const palm = clenchedHand(skin, side, "palm");
  const thumb = clenchedHand(skin, side, "thumb");
  return () => palm() || thumb();
}

it.each(STUDIO_STAGE_VRM_WEBTOON_CAST)("$labelKo 양손의 브이·주먹·지목을 복원하고 엄지와 접힌 손가락 사이를 잰다", async entry => {
  const { root } = await loadStageMesh(entry.assetUrl);
  const control = createStudioBg3dThreePoseController(root);
  const skin = root.getObjectByName("TS_Body");
  if (!(skin instanceof SkinnedMesh)) throw new Error("몸과 손을 찾지 못했습니다.");
  for (const side of ["left", "right"] as const) {
    const rig = stageHandRig(control.joints, side, true);
    if (!rig) throw new Error("손 관절을 찾지 못했습니다.");
    expect(stageHandRig(control.joints, side)?.gestures).toHaveLength(0);
    const thumbIndex = clenchedHand(skin, side, "index");
    const thumbMiddle = clenchedHand(skin, side, "middle");
    const thumbRing = clenchedHand(skin, side, "ring");
    const fingers = clenchedHand(skin, side, "thumb");
    const fist = STUDIO_STAGE_HAND_POSE_PRESETS.find(p => p.id === "closed-fist")?.spec;
    const point = STUDIO_STAGE_HAND_POSE_PRESETS.find(p => p.id === "index-point")?.spec;
    if (!fist || !point) throw new Error("주먹과 지목 프리셋이 필요합니다.");
    for (const spec of [STAGE_OPEN_HAND, STAGE_FLAT_HAND, { ...STAGE_VICTORY_HAND, curl01: 0.86 }, STAGE_VICTORY_HAND,
      { ...fist, curl01: 0.89, spread01: 0.16 }, { ...fist, thumbOpposition01: 0.93 },
      { ...point, curl01: 0.87, thumbOpposition01: 0.78 }, fist, point]) {
      const turns = rig.pose(spec);
      expect(turns.map(turn => turn.jointKey)).toEqual(rig.keys);
      expect(turns).toHaveLength(15);
      const joints = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      expect(readStageHand(rig, joints).values).toMatchObject(spec);
      control.applyFromRestPose({ enabled: true, weight: 1, joints });
      root.updateMatrixWorld(true);
      expect(thumbIndex(spec === fist), side).toBe(false);
      expect(thumbMiddle(spec === point), side).toBe(false);
      expect(thumbRing(spec === STAGE_VICTORY_HAND), side).toBe(false);
      expect(fingers(), side).toBe(false);
    }
  }
});

describe.each(["desktop", "mobile"] as const)("주먹의 접촉 · %s", profile => {
  it.each([["wonjae", "right"], ["harim", "left"], ["seoyun", "left"], ["dohun", "right"], ["dohun", "left"]] as const)(
    "%s의 %s 손을 펴거나 브이를 해도 엄지가 검지·약지 안으로 파고들지 않는다", async (actor, side) => {
      const { root, entry } = await loadStageActor(actor, profile);
      prepareStageHandSurface(root, "sha256:" + entry.sha256);
      const control = createStudioBg3dThreePoseController(root);
      const rig = stageHandRig(control.joints, side, true);
      const skin = root.getObjectByProperty("isSkinnedMesh", true);
      if (!(skin instanceof SkinnedMesh) || !rig) throw new Error("손의 스킨과 관절이 필요합니다.");
      const thumbInIndex = clenchedHand(skin, side, "index");
      const thumbInRing = clenchedHand(skin, side, "ring");
      const fingersInThumb = clenchedHand(skin, side, "thumb");
      const closing = { ...STAGE_VICTORY_HAND, curl01: 0.86 };
      for (const spec of [STAGE_OPEN_HAND, closing, STAGE_VICTORY_HAND]) {
        const joints = rig.pose(spec).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        expect(readStageHand(rig, joints).values).toMatchObject(spec);
        control.applyFromRestPose({ enabled: true, weight: 1, joints });
        root.updateMatrixWorld(true);
        expect(thumbInIndex()).toBe(false);
        expect(thumbInRing(spec === STAGE_VICTORY_HAND)).toBe(false);
        expect(fingersInThumb()).toBe(false);
      }
    },
  );

  it("배역 해시로 확인한 메시의 양쪽 엄지에만 서로 다른 실측값을 전한다", async () => {
    const { root, entry } = await loadStageActor("dohun", profile);
    const contacts = () => createStudioBg3dThreePoseController(root).joints.filter(j => j.thumbContact != null);
    prepareStageHandSurface(root, "sha256:" + "0".repeat(64));
    expect(contacts()).toHaveLength(0);
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const thumbs = contacts();
    expect(thumbs).toHaveLength(2);
    const left = thumbs.find(j => j.name.endsWith("LeftHandThumb1"));
    const right = thumbs.find(j => j.name.endsWith("RightHandThumb1"));
    expect(left?.thumbContact).toBeLessThan(right?.thumbContact ?? 0);
  });

  it("검지가 지나가는 동안 엄지가 부드럽게 비키고 직접 회전한 원고에서도 조절값을 읽는다", async () => {
    const { root } = await loadStageActor("taeoh", profile);
    const control = createStudioBg3dThreePoseController(root);
    const side = "left";
    const rig = stageHandRig(control.joints, side);
    const skin = root.getObjectByProperty("isSkinnedMesh", true);
    if (!(skin instanceof SkinnedMesh) || !rig) throw new Error("손의 스킨과 관절이 필요합니다.");
    const tip = skin.skeleton.bones.find(bone => bone.name.endsWith("LeftHandThumb4"));
    if (!tip) throw new Error("엄지 끝을 찾지 못했습니다.");
    const penetrates = fingersInsideHand(skin, side);
    for (const [spread01, thumbOpposition01, crossing] of [[0, 0.5, 68], [0.12, 0.18, 95]] as const) {
      let prev: Vector3 | undefined;
      for (let i = 40; i <= 100; i++) {
        const values = { curl01: i / 100, spread01, thumbOpposition01 };
        const pose = rig.pose(values);
        const joints = pose.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
        control.applyFromRestPose({ enabled: true, weight: 1, joints });
        root.updateMatrixWorld(true);
        const point = tip.getWorldPosition(new Vector3());
        if (prev) expect(point.distanceTo(prev)).toBeLessThan(0.0012);
        prev = point;
        if (i !== crossing && i !== 97) continue;
        expect(penetrates()).toBe(false);
        expect(readStageHand(rig, joints).values).toMatchObject(values);
        for (const pressure of i > 94 ? [0, (i - 94) / 6] : [0]) {
          const turns = illustratedFingerTurns(control.joints, { side, ...values }, pressure);
          if (!turns) throw new Error("직접 회전 기준이 필요합니다.");
          const saved = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
          expect(readStageHand(rig, saved).values).toMatchObject(values);
        }
      }
    }
  });

  it("서윤의 왼손처럼 굽힘과 벌림이 겹치는 구간도 한 눈금씩 복원한다", async () => {
    const { root } = await loadStageActor("seoyun", profile);
    const control = createStudioBg3dThreePoseController(root);
    const rig = stageHandRig(control.joints, "left");
    if (!rig) throw new Error("왼손 관절이 필요합니다.");
    const samples = [
      ...Array.from({ length: 6 }, (_, i) => ({ ...STAGE_WAIST_HAND, spread01: (i - 21) / 100 })),
      { curl01: 0.83, spread01: -0.14, thumbOpposition01: 0.5 },
      { curl01: 0.9, spread01: -0.26, thumbOpposition01: 0 },
    ];
    for (const values of samples) {
      const joints = rig.pose(values).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      expect(readStageHand(rig, joints).values).toMatchObject(values);
    }
  });

  it.each([["taeoh", "left"], ["chaeon-ink", "right"], ["hyeon", "left"]] as const)(
    "%s의 %s 손을 끝까지 쥐어도 엄지와 손바닥에 깊이 파고들지 않는다", async (actor, side) => {
      const { root } = await loadStageActor(actor, profile);
      const control = createStudioBg3dThreePoseController(root);
      const rig = stageHandRig(control.joints, side);
      const skin = root.getObjectByProperty("isSkinnedMesh", true);
      if (!(skin instanceof SkinnedMesh) || !rig) throw new Error("손의 스킨과 관절이 필요합니다.");
      const penetrates = fingersInsideHand(skin, side);
      for (const { spec } of STUDIO_STAGE_HAND_POSE_PRESETS) {
        expect(rig.pose(spec)).toEqual(illustratedFingerTurns(control.joints, { side, ...spec }, 0));
      }
      // 채온처럼 엄지 뿌리가 굵은 손은 반대 방향의 관통도 확인한다.
      const thumbInsideIndex = clenchedHand(skin, side, "index");
      const samples = [
        ...STUDIO_STAGE_HAND_POSE_PRESETS.slice(0, 2).map(({ spec }) => spec),
        { curl01: 1, spread01: -0.15, thumbOpposition01: 0.37 },
      ];
      for (const spec of samples) {
        const values = { ...spec, curl01: 1 };
        const free = illustratedFingerTurns(control.joints, { side, ...values }, 0);
        if (!free) throw new Error("직접 회전 기준이 필요합니다.");
        for (const pose of [free, rig.pose(values)]) {
          const joints = pose.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
          expect(readStageHand(rig, joints).values).toMatchObject(values);
          control.applyFromRestPose({ enabled: true, weight: 1, joints });
          root.updateMatrixWorld(true);
        }
        expect(penetrates()).toBe(false);
        expect(thumbInsideIndex()).toBe(false);
      }
    },
  );
});
