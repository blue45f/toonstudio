import { Mesh, type Vector3 } from "three";

/**
 * 표정과 체형만 반영한 정점을 읽는다. 자세는 호출하는 쪽에서 한 번만 입힌다.
 * Mesh.getVertexPosition도 내부에서 this.getVertexAttribute를 호출하므로 스킨 메시에서는 관절까지 움직인다.
 */
export function readStudioVrmMorphedPosition(mesh: Mesh, index: number, target: Vector3): Vector3 {
  Mesh.prototype.getVertexAttribute.call(mesh, "position", index, target);
  return target;
}
