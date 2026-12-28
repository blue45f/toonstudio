import { Color, MathUtils, Mesh, Quaternion, Vector3, Object3D } from "three";

import { supportsStudioVrmPropTint } from "./studio-vrm-prop-material";
import { resolvePropAttachment, type VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createStudioVrmSmartPropPose } from "./studio-vrm-smart-prop-pose";
import { propDefById, type PropInstance } from "./studio-vrm-props";

import type { VRM } from "@pixiv/three-vrm";

interface WornProjection {
  readonly vrm: VRM;
  readonly instance: PropInstance;
  readonly metrics: VrmPropRigMetrics;
  readonly object: Object3D;
  readonly follower: Object3D | null;
}

const POSITION_TOLERANCE_SQ = 0.0001 ** 2;
const ROTATION_TOLERANCE = MathUtils.degToRad(0.05);

function visibleUnder(node: Object3D, root: Object3D): boolean {
  let current: Object3D | null = node;
  while (current && current !== root && current.visible) current = current.parent;
  return current === root;
}

function hasScale(scale: Vector3, expected: number): boolean {
  return Math.abs(scale.x - expected) < 1e-5
    && Math.abs(scale.y - expected) < 1e-5
    && Math.abs(scale.z - expected) < 1e-5;
}

/**
 * 의도한 색을 입힌 직후 실제 메시를 기록한다. 툰 재질 변환은 금속의 색을 보정할 수 있어
 * 원래 색 검증과 변환 후의 유지 검증을 분리한다. 외곽선만으로는 착용을 증명할 수 없다.
 */
function collectSurfaces(object: Object3D, item: PropInstance, gltf: boolean) {
  const surfaces: Array<() => boolean> = [];
  const color = item.color === null ? null : new Color(item.color);
  let tintFound = !color;
  let tintValid = true;
  object.traverseVisible((node) => {
    if (!(node instanceof Mesh)) return;
    const mesh: Mesh = node;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material, index) => {
      if (!material?.visible || material.opacity <= 0) return;
      const matches = color && "color" in material && material.color instanceof Color && material.color.equals(color);
      const tinted = gltf ? supportsStudioVrmPropTint(material, item.propId) : matches;
      if (tinted && color) {
        tintFound = true;
        if (!matches) tintValid = false;
      }
      let appliedColor: Color | undefined;
      surfaces.push(() => {
        const current = Array.isArray(mesh.material) ? mesh.material[index] : mesh.material;
        const geometry = mesh.geometry;
        const vertices = geometry.getAttribute("position")?.count ?? 0;
        const count = Math.min((geometry.index?.count ?? vertices) - geometry.drawRange.start, geometry.drawRange.count);
        if (!current?.visible || !current.colorWrite || !(current.opacity > 0) || !visibleUnder(mesh, object)
          || vertices < 3 || !(count >= 3)) return false;
        if (tinted) {
          if (!("color" in current) || !(current.color instanceof Color)) return false;
          appliedColor ??= current.color.clone();
          if (!current.color.equals(appliedColor)) return false;
        }
        return true;
      });
    });
  });
  return () => tintValid && tintFound && object.visible && surfaces.length > 0 && surfaces.every(check => check());
}

/**
 * 준비된 모델 세대의 실제 부착만 확인한다. 캐시·원고의 이름이나 메타데이터로 다른
 * 소품을 대신 인정하지 않는다. 스마트 리그의 본과 소품은 월드 공간에서 접점을 비교한다.
 */
export function createStudioVrmLinkedWornPropCheck({
  vrm, instance, metrics, object, follower,
}: WornProjection): () => boolean {
  const definition = propDefById(instance.propId);
  const bone = vrm.humanoid?.getNormalizedBoneNode(instance.bone);
  if (!definition || !bone || Boolean(instance.rig) !== Boolean(follower)) return () => false;
  const surfacesReady = collectSurfaces(object, instance, definition.geometrySource.kind === "gltf");
  const binding = resolvePropAttachment(definition, instance, metrics);
  const expected = new Object3D();
  const [x, y, z] = binding.rotationDeg;
  expected.position.set(...binding.socketPosition);
  expected.rotation.set(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z));
  const placeSmartProp = follower ? createStudioVrmSmartPropPose(
    vrm.scene, bone, definition.geometrySource.kind === "gltf" ? object : null, definition, instance, metrics,
  ) : null;
  const identity = new Quaternion();
  const socket = new Vector3();
  const anchor = new Vector3();
  const worldRotation = new Quaternion();
  const scale = new Vector3();
  return () => {
    if (vrm.humanoid?.getNormalizedBoneNode(instance.bone) !== bone
      || !visibleUnder(bone, vrm.scene) || !surfacesReady()) return false;
    if (!follower) {
      return object.parent === bone && hasScale(object.scale, binding.scale)
        && object.position.distanceToSquared(expected.position) < POSITION_TOLERANCE_SQ
        && object.quaternion.angleTo(expected.quaternion) < ROTATION_TOLERANCE;
    }
    if (!follower.parent || follower.parent !== vrm.scene.parent || follower.visible !== vrm.scene.visible
      || object.parent !== follower || !hasScale(object.scale, 1)
      || !(object.position.lengthSq() < POSITION_TOLERANCE_SQ)
      || !(object.quaternion.angleTo(identity) < ROTATION_TOLERANCE)) return false;
    if (!placeSmartProp) return false;
    placeSmartProp(expected, binding);
    follower.updateWorldMatrix(true, false);
    follower.matrixWorld.decompose(anchor, worldRotation, scale);
    socket.set(...binding.anchor.position).multiply(expected.scale).applyQuaternion(expected.quaternion).add(expected.position);
    anchor.set(...binding.anchor.position).applyMatrix4(follower.matrixWorld);
    return Math.abs(scale.x - expected.scale.x) < 1e-5
      && Math.abs(scale.y - expected.scale.y) < 1e-5
      && Math.abs(scale.z - expected.scale.z) < 1e-5
      && anchor.distanceToSquared(socket) < POSITION_TOLERANCE_SQ
      && expected.quaternion.angleTo(worldRotation) < ROTATION_TOLERANCE;
  };
}
