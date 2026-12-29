import { Box3, DoubleSide, Euler, Matrix4, Mesh, Quaternion, Ray, SkinnedMesh, Triangle, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { expectGripFingerBends, loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageHandPropPose, releaseStageArm } from "./studio-stage-hand-prop-pose";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

async function outline(id: string) {
  const prop = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === id);
  if (!prop) throw new Error("손 소품이 없습니다.");
  const { root } = await loadStageMesh(prop.assetUrl);
  const box = new Box3().setFromObject(root, true);
  if (id === "webtoon-peony-bouquet") {
    // 위쪽만 넓은 꽃다발은 외접 상자 아래쪽의 빈 모서리 대신 모든 꽃잎과 리본을 투영한다.
    const vertices: Vector3[] = [];
    root.traverseVisible(node => {
      if (!(node instanceof Mesh)) return;
      const positions = node.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) vertices.push(new Vector3().fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld));
    });
    expect(vertices.length).toBeGreaterThan(0);
    return vertices;
  }
  return Array.from({ length: 8 }, (_, index) => new Vector3(
    index & 1 ? box.min.x : box.max.x, index & 2 ? box.min.y : box.max.y, index & 4 ? box.min.z : box.max.z));
}

// 빨대까지 포함한 소품을 거리 2m의 카메라에 투영해 인물 중심면의 미터 단위로 비교한다.
function span(points: Vector3[], prop: BgCustomModelInstance, angle: number) {
  const view = new Matrix4().makeRotationY(angle * Math.PI / 180)
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(...prop.rotation)).setPosition(...prop.position));
  let min = Infinity, max = -Infinity;
  const v = new Vector3();
  for (const point of points) {
    const { x, z } = v.copy(point).applyMatrix4(view);
    const projected = 2 * x / (2 - z);
    min = Math.min(min, projected);
    max = Math.max(max, projected);
  }
  return [min, max];
}

it("점프한 배역이 양손에 소품을 들었다 놓아 마지막 팔 관절이 사라져도 점프 높이가 남는다", async () => {
  const { root } = await loadStageActor("taeoh", "mobile");
  const actor = createBgCustomModelInstance("taeoh", 0);
  const cup = createBgCustomModelInstance("cup", 1);
  const standing = planStageHandPropPose(root, actor, cup, "cup", "left");
  const pose = { enabled: true, weight: 1, soleLift: 0.18, joints: [] };
  const jump = { ...actor, pose, position: new Vector3(...actor.position).add(new Vector3(0, 0.18, 0)).toArray() };
  const left = planStageHandPropPose(root, jump, cup, "cup", "left");
  if (!standing || !left?.[1].handGrip) throw new Error("왼손 소품 배치 실패");
  expect(left[0].pose?.soleLift).toBe(pose.soleLift);
  expect(left[1].position[1] - standing[1].position[1]).toBeCloseTo(0.18, 6);
  const right = planStageHandPropPose(root, left[0], createBgCustomModelInstance("phone", 2), "phone", "right");
  if (!right?.[1].handGrip) throw new Error("오른손 소품 배치 실패");
  const released = releaseStageArm(root, right[0], right[1].handGrip);
  expect(released).toEqual(left[0]);
  if (!released) throw new Error("오른손 소품 해제 실패");
  expect(releaseStageArm(root, released, left[1].handGrip)).toEqual(jump);
});

function posedHandMesh(root: Object3D, actor: BgCustomModelInstance) {
  const copy = clone(root);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(actor.pose);
  copy.updateMatrixWorld(true);
  const mesh = copy.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("손의 피부 메시가 없습니다.");
  return mesh;
}

describe("인물 클로즈업에서 손 소품 구분", () => {
  it.each(["desktop", "mobile"] as const)("%s 배역 22명의 양손 소품이 정면과 사선에서 겹치지 않는다", async profile => {
    const edges = {
      phone: await outline("meshy-prop-handheld-smartphone"),
      cup: await outline("meshy-prop-iced-coffee-cup"),
      bouquet: await outline("webtoon-peony-bouquet"),
    };
    const samples: { name: string; angle: number; gap: number }[] = [];
    for (const name of WEBTOON_STAGE_CAST) {
      const { root } = await loadStageActor(name, profile);
      const actor = createBgCustomModelInstance(name, 0);
      actor.position = [0, 0, 0];
      const kinds = ["phone", "cup", "bouquet"] as const;
      for (const first of kinds) {
        const left = planStageHandPropPose(root, actor, createBgCustomModelInstance(first, 1), first, "left");
        if (!left) throw new Error(name + " 왼손 배치 실패");
        for (const second of kinds) {
          const right = planStageHandPropPose(root, left[0], createBgCustomModelInstance(second, 2), second, "right");
          if (!right) throw new Error(name + " 오른손 배치 실패");
          // 양손에 컵을 든 조합 하나에서만 완성된 자세를 읽는다. 카메라 각도에 따라 반복하지 않는다.
          if (first === "cup" && second === "cup") {
            expect(right[0].pose?.joints, profile + "/" + name).toHaveLength(36);
            const mesh = posedHandMesh(root, right[0]);
            for (const side of ["left", "right"] as const) expectGripFingerBends(mesh, side, "cup/" + profile + "/" + name);
          }
          for (const angle of [-35, -25, 0, 25, 35]) {
            const [a, b] = span(edges[first], left[1], angle), [c, d] = span(edges[second], right[1], angle);
            samples.push({ name: [name, first, second].join("/"), angle, gap: Math.max(a - d, c - b) });
          }
        }
      }
    }
    expect(samples).toHaveLength(990);
    const closest = samples.reduce((a, b) => a.gap < b.gap ? a : b);
    expect(closest.gap, JSON.stringify(closest)).toBeGreaterThan(0.012);
  }, 60_000);
});

/** 계산식 대신 실제 손잡이의 삼각형과 교차시킨다. 꽃잎은 제외하고 높이 1mm 단위로 검사 범위를 좁힌다. */
async function readBouquetSurface() {
  const entry = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === "webtoon-peony-bouquet");
  if (!entry) throw new Error("작약 꽃다발이 없습니다.");
  const { root } = await loadStageMesh(entry.assetUrl);
  root.updateMatrixWorld(true);
  const bands = Array.from({ length: 141 }, () => new Array<Triangle>());
  root.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    const { index, attributes } = node.geometry;
    const point = (i: number) => new Vector3().fromBufferAttribute(attributes.position, index ? index.getX(i) : i)
      .applyMatrix4(node.matrixWorld);
    for (let i = 0; i < (index?.count ?? attributes.position.count); i += 3) {
      const a = point(i), b = point(i + 1), c = point(i + 2);
      const start = Math.max(35, Math.floor(1000 * Math.min(a.y, b.y, c.y)));
      const end = Math.min(140, Math.floor(1000 * Math.max(a.y, b.y, c.y)));
      if (start > end) continue;
      const triangle = new Triangle(a, b, c);
      for (let j = start; j <= end; j++) bands[j].push(triangle);
    }
  });
  const ray = new Ray(), hit = new Vector3();
  return (v: Vector3) => {
    ray.origin.set(0, v.y, 0);
    ray.direction.set(v.x, 0, v.z).normalize();
    let radius = 0;
    for (const { a, b, c } of bands[Math.floor(1000 * v.y)]) {
      if (ray.intersectTriangle(a, b, c, false, hit)) radius = Math.max(radius, ray.direction.dot(hit));
    }
    // 포장지 가장자리의 빈틈에서는 접촉점을 셀 수 없다.
    return radius > 0 ? Math.hypot(v.x, v.z) - radius : null;
  };
}

function bouquetContact(
  mesh: SkinnedMesh, prop: BgCustomModelInstance, side: "left" | "right",
  surfaceGap: (point: Vector3) => number | null,
) {
  const rotation = new Quaternion().setFromEuler(new Euler(...prop.rotation));
  const local = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(...prop.position).invert();
  const prefix = side === "left" ? "LeftHand" : "RightHand";
  const joints = mesh.skeleton.bones.map(bone => bone.name.split(prefix)[1]);
  const names = joints.map(joint => joint?.replace(/\d/u, ""));
  const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
  const gaps = new Map<string, number>();
  let thumbRadiusAtRibbon = Infinity;
  const v = new Vector3();
  for (let i = 0; i < indices.count; i++) {
    let strongest = 0, bone = -1;
    for (let j = 0; j < 4; j++) {
      const weight = weights.getComponent(i, j);
      if (weight <= strongest) continue;
      strongest = weight;
      bone = indices.getComponent(i, j);
    }
    const digit = names[bone];
    if (digit === undefined) continue;
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(local).divideScalar(prop.scale[0]);
    if (digit === "Thumb" && v.y > 0.145) thumbRadiusAtRibbon = Math.min(thumbRadiusAtRibbon, Math.hypot(v.x, v.z));
    if (v.y < 0.035 || v.y > 0.14) continue;
    const localGap = surfaceGap(v);
    if (localGap === null) continue;
    const gap = localGap * prop.scale[0];
    gaps.set(digit, Math.min(gaps.get(digit) ?? Infinity, gap));
    const joint = joints[bone];
    if (joint === "Thumb3" || joint === "Index3") gaps.set(joint, Math.min(gaps.get(joint) ?? Infinity, gap));
  }
  const fingers = ["Thumb", "Index", "Middle", "Ring", "Pinky"].map(key => gaps.get(key) ?? Infinity);
  return {
    thumbRadiusAtRibbon,
    palm: gaps.get("") ?? Infinity, closest: Math.min(...gaps.values()), farthestFinger: Math.max(...fingers),
    thumbTip: gaps.get("Thumb3") ?? Infinity, indexTip: gaps.get("Index3") ?? Infinity,
  };
}

it.each(["desktop", "mobile"] as const)("%s 배역 22명이 양손 각각으로 꽃다발 손잡이를 감싼다", async profile => {
  const samples = [];
  const surfaceGap = await readBouquetSurface();
  for (const name of WEBTOON_STAGE_CAST) {
    const { root } = await loadStageActor(name, profile);
    const actor = createBgCustomModelInstance(name, 0);
    actor.position = [0, 0, 0];
    for (const side of ["left", "right"] as const) {
      const pair = planStageHandPropPose(root, actor, createBgCustomModelInstance("webtoon-peony-bouquet", 1), "bouquet", side);
      if (!pair) throw new Error(name + " 꽃다발 배치 실패");
      const mesh = posedHandMesh(root, pair[0]);
      expectGripFingerBends(mesh, side, "bouquet/" + profile + "/" + name);
      samples.push({ name, side, ...bouquetContact(mesh, pair[1], side, surfaceGap) });
    }
  }
  expect(samples).toHaveLength(44);
  const deepest = samples.reduce((a, b) => a.closest < b.closest ? a : b);
  const loosest = samples.reduce((a, b) => a.farthestFinger > b.farthestFinger ? a : b);
  const palm = samples.reduce((a, b) => a.palm > b.palm ? a : b);
  expect(deepest.closest, JSON.stringify(deepest)).toBeGreaterThan(-0.002);
  expect(loosest.farthestFinger, JSON.stringify(loosest)).toBeLessThan(0.007);
  expect(palm.palm, JSON.stringify(palm)).toBeLessThan(0.011);
  for (const sample of samples) {
    expect(sample.thumbTip, JSON.stringify(sample)).toBeLessThan(0.005);
    expect(sample.indexTip, JSON.stringify(sample)).toBeLessThan(0.005);
  }
}, 60_000);

it.each(["desktop", "mobile"] as const)("%s 짧은 꽃다발도 리본 아래에서 엄지와 새끼손가락으로 받친다", async profile => {
  const surface = await readBouquetSurface();
  for (const name of ["hajun", "seoyun", "taeoh"] as const) {
    const { root } = await loadStageActor(name, profile);
    const actor = createBgCustomModelInstance(name, 0);
    actor.position = [0, 0, 0];
    for (const scale of [0.72, 0.8]) for (const side of ["left", "right"] as const) {
      const prop = createBgCustomModelInstance("webtoon-peony-bouquet", 1, [scale, scale, scale]);
      const pair = planStageHandPropPose(root, actor, prop, "bouquet", side);
      if (!pair) throw new Error(name + " 꽃다발 배치 실패");
      const contact = bouquetContact(posedHandMesh(root, pair[0]), pair[1], side, surface);
      const detail = [name, side, scale, JSON.stringify(contact)].join(" ");
      expect(contact.closest, detail).toBeGreaterThan(-0.002);
      expect(contact.farthestFinger, detail).toBeLessThan(0.005);
      expect(contact.thumbTip, detail).toBeLessThan(0.005);
      // 리본이 시작되는 145mm 위에서 포장지 반경은 약 32mm다.
      expect(contact.thumbRadiusAtRibbon, detail).toBeGreaterThan(0.032);
    }
  }
}, 60_000);

/** 원본 삼각형에서 컵 뚜껑의 바깥 반경과 휴대폰 양면의 실제 깊이를 읽는다. */
async function readDeviceSurface(kind: "phone" | "cup") {
  const id = kind === "phone" ? "meshy-prop-handheld-smartphone" : "meshy-prop-iced-coffee-cup";
  const entry = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === id);
  if (!entry) throw new Error("손 소품이 없습니다.");
  const { root } = await loadStageMesh(entry.assetUrl);
  root.updateMatrixWorld(true);
  const shells: MeshBVH[] = [];
  root.traverseVisible(node => {
    if (node instanceof Mesh) shells.push(new MeshBVH(node.geometry.clone().applyMatrix4(node.matrixWorld)));
  });
  const ray = new Ray();
  return (v: Vector3) => {
    ray.direction.set(v.x, 0, v.z).normalize();
    if (kind === "phone" && Math.abs(v.x) < 0.032) ray.direction.set(0, 0, v.z > 0 ? 1 : -1);
    ray.origin.copy(v).addScaledVector(ray.direction, 0.06);
    ray.direction.negate();
    let depth = Infinity;
    for (const shell of shells) {
      const hit = shell.raycastFirst(ray, DoubleSide);
      if (hit) depth = Math.min(depth, hit.distance - 0.06);
    }
    if (kind === "cup") return depth;
    // 둥근 모서리에서는 광선이 비스듬히 들어가므로 안팎만 구분하고 최단 거리를 쓴다.
    const distance = Math.min(...shells.map(shell => shell.closestPointToPoint(v)?.distance ?? Infinity));
    return depth < 0 ? -distance : distance;
  };
}

// 도훈은 검지 뿌리의 피부가 엄지 두 번째 마디와 함께 움직인다. 양손의 쥐는 폭도 다르다.
const rightScreenTaps = [
  0.804, 0.868, 0.87, 1.008, 1.074, 1.079, 1.085, 1.095, 1.099, 1.145, 1.155, 1.16, 1.165, 1.18, 1.195,
];
const raisedThumbScales = [1.13, 1.145, 1.195, 1.235];
const pinchedIndexScales = [0.96, 1.015, 1.04, 1.055];
const phoneWebContacts = [
  ["left", 0.72], ["left", 0.721], ["left", 0.75], ["left", 0.751], ["left", 0.794], ["left", 0.8],
  ["left", 0.82], ["left", 0.862], ["left", 0.9], ["left", 0.905], ["left", 0.94],
  ["left", 0.995], ["left", 1], ["left", 1.004], ["left", 1.005], ["left", 1.03],
  ["left", 1.031], ["left", 1.058], ["left", 1.059], ["left", 1.063], ["left", 1.07],
  ["left", 1.083], ["left", 1.092], ["left", 1.097], ["left", 1.098],
  ["left", 1.1], ["left", 1.104], ["left", 1.165],
  ["left", 1.171], ["left", 1.19], ["left", 1.2], ["left", 1.25], ["left", 1.275],
  ["left", 1.3], ["left", 1.31], ["left", 1.341], ["left", 1.35],
  ["right", 0.75], ["right", 0.78], ["right", 0.795], ["right", 0.8], ["right", 0.82],
  ["right", 0.838], ["right", 0.84], ...rightScreenTaps.map(scale => ["right", scale] as const),
] as const;

// 크기만 바꾸는 연속 표본은 직전 배역의 원본 GLB를 다시 쓴다. 포즈는 매번 새 복제본에 적용한다.
function actorForSizes(profile: "desktop" | "mobile") {
  let recent: { name: string; root: Object3D } | undefined;
  return async (name: Parameters<typeof loadStageActor>[0]) => {
    if (!recent || recent.name !== name) recent = { name, root: (await loadStageActor(name, profile)).root };
    return recent.root;
  };
}

it.each(["desktop", "mobile"] as const)("%s 크기가 다른 휴대폰과 커피 뚜껑에 손이 파고들지 않고 다섯 손가락이 닿는다", async profile => {
  const readActor = actorForSizes(profile);
  const surfaces = { phone: await readDeviceSurface("phone"), cup: await readDeviceSurface("cup") };
  for (const [name, kind, side, scale] of [
    ["taeoh", "cup", "right", 1], ["taeoh", "phone", "right", 0.8], ["dohun", "phone", "right", 1],
    ["minjun", "phone", "left", 1.025], ["minjun", "phone", "left", 1.035], ["minjun", "phone", "left", 1.05],
    ["minjun", "phone", "right", 1.03], ["minjun", "phone", "right", 1.04],
    ["minjun", "phone", "left", 1.104], ["minjun", "phone", "left", 1.112],
    ["minjun", "phone", "right", 1.133], ["minjun", "phone", "right", 1.147],
    ["harim", "phone", "left", 0.815], ["hyeon", "phone", "left", 1.145], ["chaeon-ink", "phone", "right", 0.95],
    ["minjun", "phone", "left", 1.35], ["minjun", "phone", "right", 1.2],
    ...pinchedIndexScales.map(scale => ["harim", "phone", "right", scale] as const),
    ["harim", "phone", "right", 1.065], ["harim", "phone", "right", 1.07],
    ["dohun", "phone", "right", 1.2], ["dohun", "phone", "right", 1.3],
    ["taeoh", "phone", "left", 0.98], ["taeoh", "phone", "left", 0.985],
    ["taeoh", "phone", "left", 1.2], ["taeoh", "phone", "left", 1.25],
    ["minjun", "phone", "left", 0.845], ["minjun", "phone", "right", 1],
    ["seoyun", "phone", "left", 1.35], ["miryeo", "phone", "left", 1.3],
    ...raisedThumbScales.map(scale => ["eunha", "phone", "left", scale] as const),
    ["eunha", "phone", "left", 1.2], ["taeoh", "phone", "left", 1.3],
    ["kyohan-ink", "phone", "left", 1], ["kyohan-ink", "phone", "left", 1.1], ["kyohan-ink", "cup", "left", 1],
    ["harim", "phone", "left", 0.945], ["harim", "phone", "left", 0.965], ["harim", "phone", "left", 0.993],
    ["harim", "phone", "left", 1.001], ["harim", "phone", "left", 1.015],
    ["harim", "phone", "left", 1.021], ["harim", "phone", "left", 1.025],
    ["harim", "phone", "left", 1.055], ["harim", "phone", "left", 1.056],
    ["harim", "phone", "left", 0.9], ["harim", "phone", "left", 1], ["minjun", "phone", "left", 1.1],
    ["taeoh", "phone", "right", 0.9], ["dohun", "phone", "right", 1.1], ["harim", "phone", "right", 1.1],
    ["minjun", "phone", "left", 1], ["miryeo", "phone", "right", 1], ["dojin", "phone", "left", 1.1],
    ...phoneWebContacts.map(([side, scale]) => ["dohun", "phone", side, scale] as const),
    ["dohun", "cup", "left", 1],
    // 큰 컵은 새끼손가락이 띠 바로 아래를 잡고, 작은 컵은 약지가 띠 경계를 지난다.
    ["hajun", "cup", "left", 1.35], ["hajun", "cup", "right", 1.35],
    ["hajun", "cup", "left", 0.72], ["hajun", "cup", "left", 0.8],
    ["hajun", "cup", "right", 0.72], ["harim", "cup", "right", 0.72],
  ] as const) {
    const root = await readActor(name);
    const prop = createBgCustomModelInstance(kind, 1, [scale, scale, scale]);
    const pair = planStageHandPropPose(root, createBgCustomModelInstance(name, 0), prop, kind, side);
    if (!pair) throw new Error(name + " 손 소품 배치 실패");
    const [actor, held] = pair;
    expect(held.scale).toEqual([scale, scale, scale]);
    const mesh = posedHandMesh(root, actor);
    if (kind === "cup") expectGripFingerBends(mesh, side, [kind, profile, name, scale].join("/"));
    const local = new Matrix4().compose(new Vector3(...held.position),
      new Quaternion().setFromEuler(new Euler(...held.rotation)), new Vector3(...held.scale)).invert();
    const prefix = side === "left" ? "LeftHand" : "RightHand";
    const parts = mesh.skeleton.bones.map(bone => bone.name.split(prefix)[1]?.replace(/\d/u, ""));
    const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
    const thumbTip = mesh.skeleton.bones.findIndex(bone => bone.name.endsWith(prefix + "Thumb3"));
    const indexTip = mesh.skeleton.bones.findIndex(bone => bone.name.endsWith(prefix + "Index3"));
    const v = new Vector3(), gaps = new Map<string, number>();
    for (let i = 0; i < indices.count; i++) {
      let strongest = 0;
      for (let j = 1; j < 4; j++) if (weights.getComponent(i, j) > weights.getComponent(i, strongest)) strongest = j;
      const bone = indices.getComponent(i, strongest), digit = parts[bone];
      if (digit === undefined) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
      if (v.y < 0 || v.y > (kind === "phone" ? 0.155 : 0.135)) continue;
      const gap = scale * surfaces[kind](v);
      gaps.set(digit, Math.min(gaps.get(digit) ?? Infinity, gap));
      if (bone === thumbTip) gaps.set("Thumb3", Math.min(gaps.get("Thumb3") ?? Infinity, gap));
      if (bone === indexTip) gaps.set("Index3", Math.min(gaps.get("Index3") ?? Infinity, gap));
    }
    const description = JSON.stringify([name, kind, side, scale, Object.fromEntries(gaps)]);
    expect(Math.min(...gaps.values()), description).toBeGreaterThan(-0.002);
    // 검지 뿌리만 붙고 끝마디가 모서리에서 갑자기 뜨지 않는지도 확인한다.
    if (name === "harim" && side === "left" && (scale === 1.021 || scale === 1.025)) {
      // 둥근 모서리에서는 정점 사이의 면이 먼저 닿으므로 손끝에 약간의 여유를 둔다.
      const gap = gaps.get("Index3") ?? Infinity;
      expect(gap, description).toBeGreaterThan(0.0004);
      expect(gap, description).toBeLessThan(0.001);
    }
    if (name === "harim" && side === "left" && (scale === 1.055 || scale === 1.056)) {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.008);
    }
    // 컵을 잡은 엄지와 검지가 뿌리만 닿고 끝마디가 떠 있으면 안 된다.
    if (kind === "cup") {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.005);
      expect(gaps.get("Index3") ?? Infinity, description).toBeLessThan(0.005);
    }
    // 화면을 누르는 자세는 엄지 뿌리만 옆면에 닿고 끝마디가 화면에서 뜨는 경우도 확인한다.
    if (name === "minjun" && scale >= 1 && scale <= 1.05) {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.003);
    } else if (name === "harim" && side === "right" && pinchedIndexScales.includes(scale)) {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.013);
    } else if (name === "dohun" && side === "left" && scale >= 1.29) {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.002);
    } else if (name === "dohun" && side === "right" && rightScreenTaps.includes(scale)) {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.003);
    } else if (name === "dohun" && scale <= (side === "left" ? 1.19 : 0.84)
      || name === "eunha" && raisedThumbScales.includes(scale)) {
      expect(gaps.get("Thumb3") ?? Infinity, description).toBeLessThan(0.005);
    }
    for (const digit of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
      expect(gaps.get(digit) ?? Infinity, description).toBeLessThan(0.005);
    }
  }
}, 60_000);

async function leftPhoneTurn(name: Parameters<typeof loadStageActor>[0], part: "LeftHand" | "LeftHandThumb2") {
  const { root } = await loadStageActor(name, "desktop");
  const target = createStudioBg3dThreePoseController(clone(root)).joints.find(joint => joint.name.endsWith(part));
  if (!target) throw new Error(name + " 왼손 관절 누락");
  return (size: number) => {
    const prop = createBgCustomModelInstance("phone", 1, [size, size, size]);
    const pair = planStageHandPropPose(root, createBgCustomModelInstance(name, 0), prop, "phone", "left");
    const joint = pair?.[0].pose?.joints.find(item => item.jointKey === target.canonicalKey);
    if (!joint) throw new Error(name + " 왼손 자세 누락");
    return new Quaternion(...joint.rotationOffset);
  };
}

it("휴대폰 크기를 조금 바꿀 때 엄지 둘째 마디가 갑자기 접히지 않는다", async () => {
  for (const [name, sizes] of [
    ["eunha", [0.734, 0.745, 1.126, 1.197, 1.201, 1.242]],
    ["harim", [0.861, 0.866, 0.869, 0.87]], ["kyohan-ink", [0.821, 0.824]], ["minjun", [0.854, 1.016, 1.135]],
  ] as const) {
    const angleAt = await leftPhoneTurn(name, "LeftHandThumb2");
    for (const size of sizes) {
      const change = angleAt(size - 0.001).angleTo(angleAt(size));
      expect(change, name + " " + size).toBeLessThan((name === "harim" ? 1 : 15) * Math.PI / 180);
    }
  }
});

it("손가락과 팔뚝이 함께 당겨지는 손은 손목을 유지하고, 회전이 가능해도 4도를 넘지 않는다", async () => {
  for (const [name, scale, canTilt] of [["taeoh", 1.25, false], ["minjun", 1.35, true]] as const) {
    const angleAt = await leftPhoneTurn(name, "LeftHand");
    const change = angleAt(0.8).angleTo(angleAt(scale));
    expect(change).toBeLessThan(4 * Math.PI / 180);
    if (canTilt) expect(change).toBeGreaterThan(0.01);
    else expect(change).toBeLessThan(1e-6);
  }
});

it.each([
  ["harim", "right", 1.04, [
    "RightHandThumb1", "RightHandThumb2", "RightHandThumb3", "RightHandIndex1", "RightHandIndex2", "RightHandIndex3",
  ]],
  ["harim", "left", 1.02, ["LeftHandIndex1", "LeftHandIndex2", "LeftHandRing2"]],
  ["harim", "left", 1, ["LeftHandThumb1", "LeftHandIndex1", "LeftHandIndex3"]],
  ["eunha", "left", 1.22, ["LeftHandThumb2", "LeftHandThumb3", "LeftHandRing2", "LeftHandRing3"]],
  ["minjun", "right", 1.143, ["RightHandThumb2", "RightHandThumb3", "RightHandIndex2", "RightHandIndex3"]],
  ["minjun", "left", 1.035, ["LeftHandThumb1", "LeftHandThumb2", "LeftHandThumb3"]],
  ["dohun", "right", 1.1, ["RightHandIndex2", "RightHandMiddle2"]],
  ["dohun", "right", 0.75, ["RightHandThumb1", "RightHandThumb2", "RightHandIndex1"]],
  ["dohun", "right", 0.82, ["RightHandThumb1", "RightHandThumb2", "RightHandIndex1", "RightHandMiddle1", "RightHandRing1"]],
  ["dohun", "right", 1.085, [
    "RightHandThumb3", "RightHandIndex2", "RightHandIndex1", "RightHandMiddle1", "RightHandRing1",
  ]],
  ["dohun", "right", 1.18, [
    "RightHandThumb1", "RightHandThumb2", "RightHandThumb3", "RightHandIndex1", "RightHandMiddle1", "RightHandRing1", "RightHandPinky1",
  ]],
  ["dohun", "left", 0.94, ["LeftHandThumb3", "LeftHandMiddle3", "LeftHandRing3", "LeftHandRing1"]],
  ["dohun", "left", 1.031, ["LeftHandThumb3", "LeftHandMiddle1", "LeftHandMiddle3", "LeftHandRing3"]],
  ["dohun", "left", 1.07, ["LeftHandThumb3", "LeftHandIndex1", "LeftHandMiddle3", "LeftHandRing1", "LeftHandPinky1"]],
  ["dohun", "left", 1.171, ["LeftHandThumb3", "LeftHandMiddle1", "LeftHandMiddle2", "LeftHandMiddle3", "LeftHandRing1"]],
  ["dohun", "left", 1.3, ["LeftHandThumb1", "LeftHandThumb2", "LeftHandThumb3", "LeftHandIndex1", "LeftHandRing1"]],
  ["dohun", "left", 1.1, ["LeftHandThumb1", "LeftHandThumb2", "LeftHandIndex1", "LeftHandMiddle1", "LeftHandMiddle3", "LeftHandRing1"]],
  ["taeoh", "right", 0.9, ["RightHandIndex1", "RightHandRing1"]],
] as const)("%s 인물이 %s 손의 %s배 휴대폰을 놓으면 직접 편집했던 손가락 자세가 돌아온다", async (name, side, scale, names) => {
  const { root } = await loadStageActor(name, "desktop");
  const fingers = createStudioBg3dThreePoseController(clone(root)).joints.filter(joint =>
    names.some(suffix => joint.name.endsWith(suffix)));
  const pose = normalizeStudioBg3dPoseLayer({
    enabled: true, weight: 1,
    joints: fingers.map(({ canonicalKey }, i) => ({
      jointKey: canonicalKey, rotationOffset: [0, Math.sin(0.08 * (i + 1)), 0, Math.cos(0.08 * (i + 1))],
    })),
  });
  if (pose?.joints.length !== names.length) throw new Error("손가락 관절이 없습니다.");
  const actor = { ...createBgCustomModelInstance(name, 0), pose };
  const phone = createBgCustomModelInstance("phone", 1, [scale, scale, scale]);
  const pair = planStageHandPropPose(root, actor, phone, "phone", side);
  if (!pair?.[1].handGrip) throw new Error("휴대폰 배치 실패");
  expect(pair[1].handGrip.before).toEqual(pose.joints);
  expect(releaseStageArm(root, pair[0], pair[1].handGrip)).toEqual(actor);
  expect(planStageHandPropPose(root, actor, phone, "phone", side)).toEqual(pair);
});

it("양손 길이가 다른 인물을 다시 불러와도 각 손의 중지 뿌리에 맞춰 휴대폰을 놓는다", async () => {
  const { root } = await loadStageActor("dojin", "desktop");
  const copy = clone(root);
  const controller = createStudioBg3dThreePoseController(copy);
  const mesh = copy.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("손의 피부 메시가 없습니다.");
  const position = (suffix: string) => {
    const bone = mesh.skeleton.bones.find(item => item.name.endsWith(suffix));
    if (!bone) throw new Error(suffix + " 관절 누락");
    return bone.getWorldPosition(new Vector3());
  };
  const left = position("LeftHand").distanceTo(position("LeftHandMiddle1"));
  const right = position("RightHand").distanceTo(position("RightHandMiddle1"));
  expect(Math.abs(left - right)).toBeGreaterThan(0.009);
  for (let i = 0; i < 3; i++) {
    const model = clone(root);
    const reach = (side: "left" | "right", scale = 1) => {
      const pair = planStageHandPropPose(model, createBgCustomModelInstance("dojin", 0),
        createBgCustomModelInstance("phone", 1, [scale, scale, scale]), "phone", side);
      if (!pair) throw new Error(side + " 손 소품 배치 실패");
      const [actor, phone] = pair;
      controller.applyFromRestPose(actor.pose);
      const wrist = position(side === "left" ? "LeftHand" : "RightHand");
      const axis = new Vector3(side === "left" ? 1 : -1, 0, 0).applyEuler(new Euler(...phone.rotation));
      const offset = new Vector3(...phone.position).sub(wrist);
      const hand = position(side === "left" ? "LeftHandMiddle1" : "RightHandMiddle1").sub(wrist).normalize();
      expect(offset.dot(hand)).toBeCloseTo(offset.dot(axis), 6);
      return offset.dot(axis);
    };
    expect(reach("left") / left).toBeCloseTo(reach("right") / right, 6);
    expect(reach("left", 1.1)).toBeCloseTo(reach("left"), 6);
  }
});

it.each(["desktop", "mobile"] as const)("%s 화면 방향을 유지하고 손의 삼각형이 휴대폰 안쪽 2mm 경계를 넘지 않는다", async profile => {
  const readActor = actorForSizes(profile);
  // 손가락 끝이 아래 모서리에 닿는 경우와 엄지·검지 사이의 피부가 기기 옆면을 가로지르는 경우다.
  for (const [name, side, size] of [
    ["minjun", "left", 0.845], ["dohun", "right", 1.3], ["taeoh", "left", 1.2],
    ["eunha", "left", 1.2], ["kyohan-ink", "left", 1.1],
    ["harim", "left", 0.9], ["harim", "left", 1], ["minjun", "left", 1.1],
    ["dohun", "right", 1.1], ["harim", "right", 1.1],
    ["hyeon", "left", 1.145], ["harim", "left", 0.815], ["minjun", "right", 1.133],
    ["minjun", "left", 1.025], ["minjun", "left", 1.035], ["minjun", "left", 1.05],
    ["minjun", "left", 1], ["miryeo", "right", 1], ["dojin", "left", 1.1],
    ...phoneWebContacts.map(([side, size]) => ["dohun", side, size] as const),
  ] as const) {
    const root = await readActor(name);
    const person = createBgCustomModelInstance(name, 0), prop = createBgCustomModelInstance("phone", 1, [size, size, size]);
    person.rotation = [0, side === "left" ? 0.83 : -1.24, 0];
    const pair = planStageHandPropPose(root, person, prop, "phone", side);
    if (!pair) throw new Error(name + " 휴대폰 배치 실패");
    const [actor, phone] = pair;
    const rotation = new Quaternion().setFromEuler(new Euler(...phone.rotation));
    const front = new Vector3(0, 0, 1).applyQuaternion(rotation);
    const body = new Vector3(...person.position).sub(new Vector3(...phone.position)).setY(0).normalize();
    expect(front.dot(body)).toBeGreaterThan(0.48);
    expect(front.y).toBeGreaterThan(0.3);
    const copy = clone(root);
    createStudioBg3dThreePoseController(copy).applyFromRestPose(actor.pose);
    copy.updateMatrixWorld(true);
    const mesh = copy.getObjectByProperty("isSkinnedMesh", true);
    if (!(mesh instanceof SkinnedMesh)) throw new Error("손 피부 메시가 없습니다.");
    const toPhone = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(...phone.position).invert()
      .multiply(new Matrix4().makeRotationY(person.rotation[1]).setPosition(...person.position)).multiply(mesh.matrixWorld);
    // 실제 기기의 둥근 위아래 모서리는 빼고, 단면 폭이 일정한 구간의 안쪽에 작은 상자를 둔다.
    const half = 0.036 * size - 0.002;
    const inside = new Box3(new Vector3(-half, 0.013 * size, -0.003 * size + 0.002),
      new Vector3(half, 0.142 * size, 0.00375 * size - 0.002));
    const { index, attributes } = mesh.geometry;
    const prefix = side === "left" ? "LeftHand" : "RightHand";
    const hand = mesh.skeleton.bones.map(bone => bone.name.includes(prefix));
    const skin = new Map<number, Vector3>();
    for (let i = 0; i < attributes.position.count; i++) {
      let weight = 0;
      for (let j = 0; j < 4; j++) {
        if (hand[attributes.skinIndex.getComponent(i, j)]) weight += attributes.skinWeight.getComponent(i, j);
      }
      if (weight >= 0.5) skin.set(i, mesh.getVertexPosition(i, new Vector3()).applyMatrix4(toPhone));
    }
    let tested = 0, overlaps = 0;
    for (let i = 0; i < (index?.count ?? attributes.position.count); i += 3) {
      const a = skin.get(index ? index.getX(i) : i), b = skin.get(index ? index.getX(i + 1) : i + 1);
      const c = skin.get(index ? index.getX(i + 2) : i + 2);
      if (!a || !b || !c) continue;
      if (inside.intersectsTriangle(new Triangle(a, b, c))) overlaps++;
      tested++;
    }
    expect(tested).toBeGreaterThan(0);
    expect(overlaps, name + " " + side).toBe(0);
  }
}, 60_000);
