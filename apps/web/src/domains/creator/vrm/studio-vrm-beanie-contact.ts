import { Euler, MathUtils, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from "three";

import { resolvePropAttachment, type VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropDef, PropInstance } from "./studio-vrm-props";

// 접힌 단의 중심에서 잰 비니 안쪽 폭과 깊이(m). 앞머리가 닿는 쪽을 조금 더 내려 쓴다.
const RIM_WIDTH = 0.103;
const RIM_DEPTH = 0.096;
const TILT = MathUtils.degToRad(5);
const { clamp, degToRad } = MathUtils;

interface BeanieFit {
  drop: number;
  forward: number;
  scale: Vector3;
}

function measureHair(hair: Object3D, toCap: Matrix4): BeanieFit | null {
  let top = -Infinity, width = 0, front = -Infinity, back = Infinity, count = 0;
  const local = new Matrix4(), point = new Vector3();
  hair.updateWorldMatrix(true, true);
  hair.traverseVisible(node => {
    if (!(node instanceof Mesh) || node.userData.toonstudioComponent !== "hair" || node.name.includes("Outline")) return;
    const positions = node.geometry.getAttribute("position");
    if (!positions) return;
    local.multiplyMatrices(toCap, node.matrixWorld);
    const step = Math.max(1, Math.ceil(positions.count / 12_000));
    for (let i = 0; i < positions.count; i += step) {
      point.fromBufferAttribute(positions, i).applyMatrix4(local);
      top = Math.max(top, point.y);
      // 원래 자리에서 2~5cm 아래를 지나는 접힌 단. 늘어뜨린 머리와 귀밑머리는 제외한다.
      if (point.y < -0.05 || point.y > -0.02) continue;
      width = Math.max(width, Math.abs(point.x));
      front = Math.max(front, point.z);
      back = Math.min(back, point.z);
      count++;
    }
  });
  // 틀어 올린 머리·포니테일처럼 정수리가 높거나 뒷머리가 넓은 경우 기존 안착점을 유지한다.
  if (count < 32 || !(top > 0.01 && top < 0.071) || !(width > 0.06 && width < 0.114)
    || !(front > 0.055 && front < 0.127 && back < -0.055 && back > -0.127)) return null;
  const drop = clamp(0.067 - top, 0, 0.03);
  const forward = clamp((front + back) / 2, -0.009, 0.009);
  const depth = Math.max(front - forward, forward - back);
  return {
    drop, forward,
    scale: new Vector3(
      clamp((width + 0.022) / RIM_WIDTH, 1.02, 1.2),
      clamp((top + drop + 0.03) / 0.131, 0.7, 0.86),
      clamp((depth + 0.012) / RIM_DEPTH, 1.04, 1.33),
    ),
  };
}

/** 원래 모발을 창작 헤어로 바꾼 경우에만 다시 잰다. 수동 델타는 측정에서 빼고 최종 위치에 한 번만 반영한다. */
export function createStudioVrmBeanieContact(head: Object3D, def: PropDef, item: PropInstance, metrics: VrmPropRigMetrics) {
  const rig = item.rig;
  if (def.id !== "beanie" || item.propId !== def.id || item.bone !== "head" || rig?.mode !== "auto"
    || !rig.autoScale || rig.anchorId !== "surface" || !metrics.faceSocket.surfaceMeasured
    || def.geometrySource.kind !== "gltf" || def.geometrySource.url !== "/assets/3d/atelier_beanie.glb") return null;
  const neutral = resolvePropAttachment(def, { ...item, rig: {
    ...rig, deltaPosition: [0, 0, 0], deltaRotationDeg: [0, 0, 0], deltaScale: 1,
  } }, metrics);
  const rotation = new Quaternion().setFromEuler(new Euler(...neutral.rotationDeg.map(degToRad)));
  let previous: Object3D | undefined, childCount = 0, fit: BeanieFit | null = null;
  return (group: Object3D) => {
    const hair = head.children.find(child => child.userData.toonSpectrumAvatarForge === true)?.children[0];
    if (!hair || !hair.visible) {
      previous = undefined;
      return;
    }
    if (hair !== previous || childCount !== hair.children.length) {
      previous = hair;
      childCount = hair.children.length;
      const center = head.localToWorld(new Vector3(...neutral.socketPosition));
      const basis = head.getWorldQuaternion(new Quaternion()).multiply(rotation);
      const scale = new Vector3().setScalar(neutral.scale);
      fit = measureHair(hair, new Matrix4().compose(center, basis, scale).invert());
    }
    if (!fit) return;
    group.translateY(-fit.drop * group.scale.y);
    group.translateZ(fit.forward * group.scale.z);
    group.rotateX(TILT);
    group.scale.multiply(fit.scale);
  };
}
