/**
 * 실행 중 체형 보정에서 **생성 치마의 체인 뿌리가 고관절을 따라가게** 한다.
 *
 * 생성 치마의 체인 뿌리(`SkirtJoint_*_0`)는 앉을 때 짧은 치마가 배를 뚫지 않도록 허벅지가 아니라 `hips` 에 단다
 * (studio-vrm-generate-skirt-rig). 그런데 포저의 체형 슬라이더는 골반 폭(고관절 간격)을 키 배수만큼 넓히고
 * 좁힌다. hips 에 고정된 체인은 옮겨진 다리를 따라가지 못해, 키 1.6 · 보폭 45° 에서 긴 치마로 다리가 44mm
 * 비쳤다. 그래서 체인 뿌리마다 같은 쪽 고관절과의 rest 상대 위치를 지킨다.
 *
 * 뿌리 = rest 뿌리 + (지금 고관절 − rest 고관절). 회전은 여전히 hips 를 따르고, 아래 마디는 뿌리를 따라 함께 옮겨진다.
 *
 * - 쪽은 hips 로컬 x 의 부호로 고른다. 같은 틀 안에서 비교하므로 좌우가 뒤집힌 VRM 0.0 파일에도 맞다.
 * - 허리·엉덩이 링과 뿌리 링 정점은 hips·몸통이 받으므로 움직이지 않는다. 그래서 허리선은 그대로다. 키를 크게
 *   바꿀 때 남는 관통은 그 링에 있고, 기본 하의 셸과 같은 급이다.
 * - 이름 규칙으로 생성 치마만 고른다. 다른 도구가 만든 VRM 은 hips 에 단 흔들림 뿌리에 허리 띠 정점이 묶여 있을
 *   수 있어, 뿌리를 옮기면 허리선이 벌어진다(생성 치마는 그 몫을 hips 가 받는다).
 * - 쓰기는 늘 rest 기준 절대값이라, 슬라이더를 되돌리면 저작 위치로 비트 단위까지 돌아온다.
 *
 * three-vrm 은 조인트의 rest 로컬 행렬을 `setInitState()` 때 기억한다. 그래서 이 보정은 그 전에, 콜라이더 맞춤과
 * 같은 단계에서 부른다(studio-vrm-proportion-vrm-adapter).
 */

import { isStudioVrmSkirtRootName } from "./studio-vrm-generate-outfit";

import type * as THREE from "three";

export type StudioVrmSkirtRootFollow = {
  readonly node: THREE.Object3D;
  readonly rest: THREE.Vector3;
  /** 같은 쪽 고관절(`hips` 의 직계 자식인 upperLeg). */
  readonly hipJoint: THREE.Object3D;
  readonly hipJointRest: THREE.Vector3;
};

/**
 * rest 에서 체인 뿌리와 짝이 되는 고관절을 잡는다. `hips` 가 없거나, 고관절이 `hips` 의 직계 자식이 아니거나
 * (사이에 다른 노드가 있으면 틀이 달라 위치를 바로 비교할 수 없다), 뿌리가 가운데(x = 0)면 그 뿌리는 옮기지 않는다.
 */
export function captureStudioVrmSkirtRootFollows(
  hips: THREE.Object3D | null | undefined,
  hipJoints: readonly (THREE.Object3D | null | undefined)[],
): readonly StudioVrmSkirtRootFollow[] {
  if (!hips) return [];
  const sided = hipJoints.filter((joint): joint is THREE.Object3D => !!joint && joint.parent === hips && joint.position.x !== 0);
  const follows: StudioVrmSkirtRootFollow[] = [];
  for (const node of hips.children) {
    if (!isStudioVrmSkirtRootName(node.name) || node.position.x === 0) continue;
    const hipJoint = sided.find((joint) => Math.sign(joint.position.x) === Math.sign(node.position.x));
    if (!hipJoint) continue;
    follows.push({ node, rest: node.position.clone(), hipJoint, hipJointRest: hipJoint.position.clone() });
  }
  return follows;
}

/** `rest + (지금 − rest 고관절)`. 고관절이 그대로면 더하지 않아 −0 까지 저작 값 그대로다. */
function shifted(rest: number, now: number, restJoint: number): number {
  const delta = now - restJoint;
  return delta === 0 ? rest : rest + delta;
}

/**
 * 고관절의 지금 위치로 체인 뿌리를 옮긴다. 값이 하나라도 유한하지 않으면 아무것도 쓰지 않고 `false` 다.
 * 고관절이 rest 그대로면 뿌리도 정확히 rest 로 돌아온다.
 */
export function followStudioVrmSkirtRoots(follows: readonly StudioVrmSkirtRootFollow[]): boolean {
  const targets = follows.map(({ rest, hipJoint, hipJointRest }) => [
    shifted(rest.x, hipJoint.position.x, hipJointRest.x),
    shifted(rest.y, hipJoint.position.y, hipJointRest.y),
    shifted(rest.z, hipJoint.position.z, hipJointRest.z),
  ] as const);
  if (!targets.every((target) => target.every(Number.isFinite))) return false;
  follows.forEach(({ node }, index) => {
    const [x, y, z] = targets[index]!;
    node.position.set(x, y, z);
    node.updateMatrix();
  });
  return true;
}
