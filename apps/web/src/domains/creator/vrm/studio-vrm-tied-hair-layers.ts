import * as THREE from "three";

import {
  resolveStudioVrmAuthoredHairClumpCenter,
  type StudioVrmAuthoredHairInstance,
} from "./studio-vrm-authored-hair-geometry";

/** 움직이는 중심선에서 안쪽 다발과 같은 단면을 구한다. 포니테일은 매듭 기준 좌표를 쓴다. */
function sectionAt(tail: StudioVrmAuthoredHairInstance, t: number) {
  const { spine, matrix, part } = tail;
  const [x, z] = resolveStudioVrmAuthoredHairClumpCenter(part, t);
  if (!spine) {
    const scale = new THREE.Vector3().setFromMatrixScale(matrix);
    return {
      width: scale.x, depth: scale.z,
      center: new THREE.Vector3(x, 1 - 2 * t, z).applyMatrix4(matrix),
      across: new THREE.Vector3(1, 0, 0).transformDirection(matrix),
      normal: new THREE.Vector3(0, 0, 1).transformDirection(matrix),
    };
  }

  const { points, normals, halfWidth: width, thickness: depth } = spine;
  const step = (points.length - 1) * t;
  const i = Math.min(Math.floor(step), points.length - 2);
  const center = points[i].clone().lerp(points[i + 1], step - i);
  const down = points[i + 1].clone().sub(points[i]).normalize();
  const normal = normals[i].clone().lerp(normals[i + 1], step - i);
  const across = new THREE.Vector3().crossVectors(normal, down).normalize();
  normal.crossVectors(down, across).normalize();
  center.addScaledVector(across, x * width).addScaledVector(normal, z * depth);
  return { width, depth, center, across, normal };
}

/** 아래 두 갈래도 같은 매듭을 따라간다. 위쪽은 묶음 안에 넣고 끝선에만 길이 차를 준다. */
function lock(tail: StudioVrmAuthoredHairInstance, outer: boolean): StudioVrmAuthoredHairInstance {
  const { part } = tail;
  const side = (part.id === "twin-right" ? -1 : 1) * (outer ? 1 : -1);
  const points: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  const root = sectionAt(tail, 0.2);
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const sample = i === 0 ? root : sectionAt(tail, 0.2 + (outer ? 0.72 : 0.665) * t);
    const spread = THREE.MathUtils.smoothstep(t, 0, 0.59);
    const bend = THREE.MathUtils.smoothstep(t, 0.66, 1);
    const offset = side * (spread * (outer ? 0.9 : 0.83) - bend * (outer ? 0.5 : 0.21));
    points.push(sample.center.addScaledVector(sample.across, sample.width * offset)
      .addScaledVector(sample.normal, sample.depth * (outer ? 0.25 : -0.2) * spread));
    normals.push(sample.normal);
  }
  return {
    part: { ...part, id: part.id + (outer ? "-outer" : "-inner"), role: "side", taper: 0.38, curl: 0, wave: 0 },
    matrix: tail.matrix, rootGirthScale: 0.08,
    spine: { points, normals, halfWidth: root.width * 0.43, thickness: root.depth * 0.62 },
  };
}

export function layerTiedHairEnds(instances: StudioVrmAuthoredHairInstance[]): StudioVrmAuthoredHairInstance[] {
  const ties = instances.filter(({ part: { id } }) => id === "pony-tail" || id === "twin-left" || id === "twin-right");
  for (const tail of ties) {
    const colorSourceIndex = instances.indexOf(tail);
    instances.push({ ...lock(tail, false), colorSourceIndex }, { ...lock(tail, true), colorSourceIndex });
  }
  return instances;
}
