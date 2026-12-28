import { Box3, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from "three";

/** 회전한 월드 경계의 중심은 비대칭 상판이나 배경의 바닥 중앙과 다르다. 지정한 좌표계에서 실제 메시를 잰다. */
export function measureStageBoundsInFrame(root: Object3D, frame: Matrix4, budget?: { vertices: number }) {
  root.updateWorldMatrix(true, true);
  const bounds = new Box3(), point = new Vector3(), matrix = new Matrix4();
  root.traverseVisible(mesh => {
    if (!(mesh instanceof Mesh) || mesh.userData.studioBg3dRendererOverlay) return;
    matrix.multiplyMatrices(frame, mesh.matrixWorld);
    if (mesh instanceof InstancedMesh) {
      if (!mesh.boundingBox) mesh.computeBoundingBox();
      if (mesh.boundingBox) bounds.union(mesh.boundingBox.clone().applyMatrix4(matrix));
      return;
    }
    const position = mesh.geometry.getAttribute("position");
    if (!position) return;
    if (budget) {
      budget.vertices -= position.count;
      if (budget.vertices < 0) return;
    }
    for (let i = 0; i < position.count; i++) bounds.expandByPoint(mesh.getVertexPosition(i, point).applyMatrix4(matrix));
  });
  if (budget && budget.vertices < 0) return null;
  return !bounds.isEmpty() && [...bounds.min, ...bounds.max].every(Number.isFinite) ? bounds : null;
}
