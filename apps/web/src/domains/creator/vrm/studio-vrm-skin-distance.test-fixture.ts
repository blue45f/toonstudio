import { Ray, SkinnedMesh, Triangle, Vector3, type Object3D } from "three";

import type { VRM } from "@pixiv/three-vrm";

/** 화면에 그려지는 살갗 메시. 빛을 쏘아 볼 수 있게 경계를 지금 자세로 맞춘다. */
export function drawnSkin(vrm: VRM): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = [];
  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverseVisible((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    node.computeBoundingSphere();
    meshes.push(node);
  });
  return meshes;
}

/** 정점을 가장 많이 끌고 가는 뼈가 어느 사람 관절에 딸렸는지 알려 주는 함수. 머리카락 · 옷자락처럼 흔들리는 뼈에 묶인 정점은 몸이 아니므로 빈 글자를 준다. */
export function skinOwner(vrm: VRM, mesh: SkinnedMesh): (vertex: number) => string {
  const names = new Map<Object3D, string>(Object.entries(vrm.humanoid.rawHumanBones).map(([name, bone]) => [bone.node, name]));
  const swinging = new Set<Object3D>([...vrm.springBoneManager?.joints ?? []].map(({ bone }) => bone));
  const owners = mesh.skeleton.bones.map((bone) => {
    let node: Object3D | null = bone;
    while (node && !names.has(node) && !swinging.has(node)) node = node.parent;
    return node ? names.get(node) ?? "" : "";
  });
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  return (vertex) => {
    let heaviest = 0;
    for (let slot = 1; slot < 4; slot += 1) {
      if (skinWeight!.getComponent(vertex, slot) > skinWeight!.getComponent(vertex, heaviest)) heaviest = slot;
    }
    return owners[skinIndex!.getComponent(vertex, heaviest)]!;
  };
}

/** 이름이 `part`에 맞는 사람 관절에 딸린 살갗 정점이 화면에 놓인 자리. */
export function skinOf(vrm: VRM, part: RegExp): Vector3[] {
  return drawnSkin(vrm).flatMap((mesh) => {
    const owner = skinOwner(vrm, mesh);
    const points: Vector3[] = [];
    for (let vertex = 0; vertex < mesh.geometry.attributes.position!.count; vertex += 1) {
      if (part.test(owner(vertex))) points.push(mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld));
    }
    return points;
  });
}

/** 그 손의 살갗 정점이 화면에 놓인 자리. */
export function handSkin(vrm: VRM, hand: "leftHand" | "rightHand"): Vector3[] {
  return skinOf(vrm, new RegExp(`^${hand === "leftHand" ? "left" : "right"}(?:Hand|Thumb|Index|Middle|Ring|Little)`, "u"));
}

/** 그 손이 반대쪽 위팔(소매를 묶은 어깨까지)의 살갗에서 떨어진 거리(cm). */
export function handToOtherArm(vrm: VRM, hand: "leftHand" | "rightHand"): number {
  const arm = skinOf(vrm, hand === "leftHand" ? /^right(?:UpperArm|Shoulder)$/u : /^left(?:UpperArm|Shoulder)$/u);
  return Math.sqrt(Math.min(...handSkin(vrm, hand).map((point) => arm.reduce((near, other) => Math.min(near, point.distanceToSquared(other)), Infinity)))) * 100;
}

/** `place`에서 그 손의 가장 가까운 살갗까지(cm). */
export function handSkinDistance(vrm: VRM, hand: "leftHand" | "rightHand", place: Vector3): number {
  return Math.min(...handSkin(vrm, hand).map((point) => point.distanceTo(place))) * 100;
}

/** 이름이 `part`에 맞는 사람 관절에 딸린 살갗의 삼각형이 화면에 놓인 자리. */
function facesOf(vrm: VRM, part: RegExp): Triangle[] {
  return drawnSkin(vrm).flatMap((mesh) => {
    const owner = skinOwner(vrm, mesh);
    const { index, attributes: { position } } = mesh.geometry;
    const place = (vertex: number) => mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld);
    return Array.from({ length: (index?.count ?? position!.count) / 3 }, (_, face) => (
      [0, 1, 2].map((corner) => (index ? index.getX(face * 3 + corner) : face * 3 + corner))
    )).flatMap(([a, b, c]) => ([a!, b!, c!].every((vertex) => part.test(owner(vertex))) ? [new Triangle(place(a!), place(b!), place(c!))] : []));
  });
}

/** 점을 에워싼 면이 이루는 입체각을 한 바퀴로 나눈 값. 닫힌 몸 안이면 1, 밖이면 0이다. */
function enclosed(point: Vector3, faces: readonly Triangle[]): number {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  return faces.reduce((sum, face) => {
    a.subVectors(face.a, point);
    b.subVectors(face.b, point);
    c.subVectors(face.c, point);
    const [x, y, z] = [a.length(), b.length(), c.length()];
    const beside = x * y * z + a.dot(b) * z + b.dot(c) * x + c.dot(a) * y;
    return sum + 2 * Math.atan2(a.dot(b.cross(c)), beside);
  }, 0) / (4 * Math.PI);
}

/** 모서리 여덟 쪽과 면 여섯 쪽. */
const AROUND = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => new Vector3(x, y, z))))
  .filter((way) => way.lengthSq() === 1 || way.lengthSq() === 3).map((way) => way.normalize());

/** 어느 쪽으로 빛을 쏘아도 몸 밖으로 나가는 면을 먼저 만나는지. 옷자락과 머리카락의 뒷면에 걸린 점을 몸속으로 세지 않게 한다. */
function isBuried(point: Vector3, faces: readonly Triangle[]): boolean {
  if (enclosed(point, faces) < 0.5) return false;
  const hit = new Vector3();
  const normal = new Vector3();
  return AROUND.filter((way) => {
    const ray = new Ray(point, way);
    let first = Infinity;
    let leaves = false;
    for (const face of faces) {
      const distance = ray.intersectTriangle(face.a, face.b, face.c, false, hit)?.distanceTo(point) ?? Infinity;
      if (distance < first) [first, leaves] = [distance, way.dot(face.getNormal(normal)) > 0];
    }
    return leaves;
  }).length > AROUND.length * 0.7;
}

/** 그 손이 `part`의 살갗을 뚫고 들어간 깊이(+)나 살갗에서 떨어진 거리(-). 단위는 cm이고, 살갗에 놓여 있으면 0에 가깝다. */
export function handSunkInto(vrm: VRM, hand: "leftHand" | "rightHand", part: RegExp): number {
  const every = handSkin(vrm, hand);
  const points = every.filter((_, index) => index % Math.ceil(every.length / 200) === 0);
  const faces = facesOf(vrm, part);
  const middles = faces.map((face) => face.getMidpoint(new Vector3()));
  const reaches = faces.map((face, index) => Math.max(...[face.a, face.b, face.c].map((corner) => corner.distanceTo(middles[index]!))));
  const [near, normal] = [new Vector3(), new Vector3()];
  const nearest = (point: Vector3, isExit: boolean) => faces.reduce((least, face, index) => {
    if (middles[index]!.distanceTo(point) - reaches[index]! >= least) return least;
    const length = face.closestPointToPoint(point, near).sub(point).length();
    return length < least && (!isExit || near.dot(face.getNormal(normal)) > 0) ? length : least;
  }, Infinity) * 100;
  const buried = points.filter((point) => isBuried(point, faces));
  return buried.length > 0 ? Math.max(...buried.map((point) => nearest(point, true))) : -Math.min(...points.map((point) => nearest(point, false)));
}
