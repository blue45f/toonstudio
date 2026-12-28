import { Sphere, Vector3, type Object3D } from "three";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

type Bone = VRMHumanBoneName;
type ReadBone = (name: Bone) => Object3D | null;
type Region = readonly [Object3D, Object3D, number];

function blockPaint(event: { stopPropagation(): void }) {
  event.stopPropagation();
}

// 인물 위에서는 뒤에 놓인 소품에 획을 시작하거나 이어 그리지 않는다.
// 소품에서 이미 시작한 획을 확정할 수 있도록 포인터를 뗄 때는 통과시킨다.
export const stageActorPaintBarrier = { onPointerDown: blockPaint, onPointerMove: blockPaint };

/**
 * 화면에 그린 관절을 따라 클릭할 때만 몸통과 팔다리를 검사한다.
 * 팔 사이의 빈 공간에는 뒤쪽 소품이 그대로 잡혀야 한다.
 * 각 부위의 앞면까지 거리를 돌려줘 인물끼리 겹쳐도 카메라에 가까운 쪽부터 선택한다.
 */
export function createStageActorRaycast(read: ReadBone, model: Pick<Object3D, "visible">): Object3D["raycast"] {
  const regions: Region[] = [];
  const hips = read("hips");
  const head = read("head");
  const ribs = read("upperChest") ?? read("chest") ?? read("spine");
  const add = (a: Object3D | null, b: Object3D | null, radius: number) => {
    if (a && b) regions.push([a, b, radius]);
  };
  add(hips, ribs, 0.163);
  add(hips, hips, 0.177);
  add(ribs, head, 0.093);
  for (const side of ["left", "right"] as const) {
    const arm = read(`${side}UpperArm`), elbow = read(`${side}LowerArm`), wrist = read(`${side}Hand`);
    const thigh = read(`${side}UpperLeg`), knee = read(`${side}LowerLeg`), heel = read(`${side}Foot`);
    add(ribs, arm, 0.091);
    add(arm, elbow, 0.072);
    add(elbow, wrist, 0.058);
    // 주먹을 쥐거나 검지만 펼 때도 손끝은 각 마디를 따른다. 손뼈만 있는 모델은 손목 주위를 사용한다.
    const palm = read(`${side}MiddleProximal`);
    add(wrist, palm ?? wrist, palm ? 0.055 : 0.071);
    for (const digit of ["Index", "Middle", "Ring", "Little", "Thumb"] as const) {
      const base = digit === "Thumb" ? read(`${side}ThumbMetacarpal`) : read(`${side}${digit}Proximal`);
      const middle = digit === "Thumb" ? read(`${side}ThumbProximal`) : read(`${side}${digit}Intermediate`);
      const tip = read(`${side}${digit}Distal`);
      if (!tip && !middle && !base) continue;
      const joint = middle ?? base ?? wrist;
      add(base ?? wrist, joint, 0.021);
      add(joint, tip ?? joint, 0.023);
    }
    add(hips, thigh, 0.106);
    add(thigh, knee, 0.097);
    add(knee, heel, 0.074);
    add(heel, read(`${side}Toes`) ?? heel, 0.079);
  }

  const a = new Vector3(), b = new Vector3(), hit = new Vector3(), scale = new Vector3();
  const sphere = new Sphere();
  const axis = new Vector3(), relative = new Vector3();
  return function raycast(this: Object3D, raycaster, hits) {
    // 선택 그룹은 원본 리그의 형제다. 착용 준비·실패로 리그를 숨긴 동안은 뒤쪽 소품으로 통과시킨다.
    if (!model.visible) return;
    const { ray, near, far } = raycaster;
    scale.setFromMatrixScale(this.matrixWorld);
    const width = Math.max(scale.x, scale.z);
    let best = Infinity;
    function keep(distance: number) {
      if (distance >= near && distance <= far && distance < best) best = distance;
    }
    function cap(center: Vector3, radius: number) {
      sphere.set(center, radius);
      if (ray.intersectSphere(sphere, hit)) keep(hit.distanceTo(ray.origin));
    }
    function consider(radius: number) {
      const r = radius * width;
      cap(a, r);
      const length = axis.subVectors(b, a).length();
      if (length < 1e-6) return;
      cap(b, r);
      // 양 끝 구 사이의 원통도 검사한다. 사선에서 팔과 소품의 앞뒤가 뒤집히지 않게
      // 관절 중심까지의 거리 대신 광선이 원통 옆면에 진입하는 거리를 사용한다.
      axis.divideScalar(length);
      relative.subVectors(ray.origin, a);
      const slope = ray.direction.dot(axis);
      const normalLengthSq = 1 - slope * slope;
      if (normalLengthSq < 1e-8) return;
      const start = relative.dot(axis);
      const projection = relative.dot(ray.direction) - start * slope;
      const offset = relative.lengthSq() - start * start - r * r;
      const det = projection * projection - normalLengthSq * offset;
      if (det < 0) return;
      const distance = (-projection - Math.sqrt(det)) / normalLengthSq;
      const along = start + slope * distance;
      if (along >= 0 && along <= length) keep(distance);
    }
    for (const [from, to, radius] of regions) {
      a.setFromMatrixPosition(from.matrixWorld);
      b.setFromMatrixPosition(to.matrixWorld);
      consider(radius);
    }
    if (head) {
      a.setFromMatrixPosition(head.matrixWorld);
      b.setFromMatrixColumn(head.matrixWorld, 1).normalize().multiplyScalar(0.104 * scale.y).add(a);
      consider(0.14);
    }
    if (Number.isFinite(best)) hits.push({ distance: best, point: ray.at(best, new Vector3()), object: this });
  };
}
