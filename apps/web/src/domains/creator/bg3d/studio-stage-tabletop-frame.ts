import { Box3, Matrix4, Mesh, Vector3, type Object3D } from "three";

import type { StageTabletop } from "./studio-stage-tabletop";

/** 다른 개체와 외곽선을 제외한 원본만 받침 좌표계에서 측정한다. */
export function tabletopBounds(root: Object3D, frame: Matrix4) {
  root.updateWorldMatrix(true, true);
  const bounds = new Box3(), point = new Vector3(), local = new Matrix4();
  // 등록 루트에는 사용자가 연결한 물체도 들어간다. 원본 상판의 경계에는 포함하지 않는다.
  const pending = [root];
  const meshes: Mesh[] = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node?.visible || node.userData.studioBg3dRendererOverlay || node.userData.studioBg3dSelectionHighlightFor) continue;
    const entityId = node.userData.studioBg3dEntityId;
    if (node !== root && typeof entityId === "string" && entityId !== root.userData.studioBg3dEntityId) continue;
    pending.push(...node.children);
    if (!(node instanceof Mesh)) continue;
    meshes.push(node);
    local.multiplyMatrices(frame, node.matrixWorld);
    const count = node.geometry.getAttribute("position")?.count ?? 0;
    for (let i = 0; i < count; i++) bounds.expandByPoint(node.getVertexPosition(i, point).applyMatrix4(local));
  }
  return { bounds, meshes };
}

/** 실제 상판의 좌표계로 돌려서 측정한다. 월드 경계만 쓰면 45도 돌린 책상이 더 커진다. */
export function tableFrame(root: Object3D, surface: Pick<StageTabletop, "size" | "top">) {
  root.updateWorldMatrix(true, false);
  const matrix = root.matrixWorld;
  const e = matrix.elements;
  if (!root.visible || !e.every(Number.isFinite) || matrix.determinant() <= 0 || e[5] <= 0
    || Math.max(Math.abs(e[1]), Math.abs(e[4]), Math.abs(e[6]), Math.abs(e[9])) > 1e-5
    || Math.abs(e[0] * e[8] + e[2] * e[10]) > 1e-5) return null;
  const yaw = Math.atan2(-e[2], e[0]);
  const unrotate = new Matrix4().makeRotationY(-yaw);
  const { bounds, meshes } = tabletopBounds(root, unrotate);
  const scale = bounds.getSize(new Vector3()).divide(new Vector3(...surface.size));
  const measured = Math.min(scale.x, scale.y, scale.z);
  // GLB와 BoxGeometry의 정점은 float32다. 기본 크기의 반올림 오차를 소품의 저장 배율에 전파하지 않는다.
  const unit = Math.abs(measured - 1) <= 2 ** -24 ? 1 : measured;
  if (unit <= 0 || !scale.toArray().every(Number.isFinite)) return null;
  const origin = bounds.getCenter(new Vector3());
  origin.y = bounds.min.y + surface.top * scale.y;
  const project = new Matrix4().makeScale(1 / scale.x, 1 / scale.y, 1 / scale.z)
    .multiply(new Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z)).multiply(unrotate);
  return { project, scale, yaw, unit, meshes };
}
