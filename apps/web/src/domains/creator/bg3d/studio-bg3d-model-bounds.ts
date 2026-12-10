import { Box3, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from "three";
import { parseStudioBg3dSkpNodeSource, STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";

/** SKP 숨김 정의는 배치·접지 경계에서 제외한다. 다른 형식의 기존 측정은 유지한다. */
export function measureStudioBg3dModelBounds(root: Object3D): Box3 {
  let hasSkpHierarchy = false;
  root.traverse((node) => {
    if (parseStudioBg3dSkpNodeSource(node.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY])) hasSkpHierarchy = true;
  });
  if (!hasSkpHierarchy) return new Box3().setFromObject(root, true);
  root.updateWorldMatrix(true, true);
  const bounds = new Box3(), vertex = new Vector3(), instance = new Matrix4(), world = new Matrix4();
  root.traverseVisible((node) => {
    if (!(node instanceof Mesh)) return;
    const position = node.geometry.getAttribute("position");
    if (!position) return;
    const instances = node instanceof InstancedMesh ? node.count : 1;
    for (let instanceIndex = 0; instanceIndex < instances; instanceIndex += 1) {
      if (node instanceof InstancedMesh) {
        node.getMatrixAt(instanceIndex, instance);
        world.multiplyMatrices(node.matrixWorld, instance);
      } else world.copy(node.matrixWorld);
      for (let index = 0; index < position.count; index += 1) {
        node.getVertexPosition(index, vertex);
        bounds.expandByPoint(vertex.applyMatrix4(world));
      }
    }
  });
  return bounds;
}
