import {
  Box3, BoxGeometry, EdgesGeometry, Group, InstancedMesh, LineBasicMaterial, LineSegments,
  Matrix4, Mesh, SkinnedMesh, Sphere, Vector3, type Object3D, type Scene,
} from "three";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";

/** 이전 자세의 손·머리 경계가 새 자세의 레이 검사를 가로막지 않게 한다. 공유 지오메트리는 건드리지 않는다. */
export function invalidateStudioBg3dSkinnedBounds(root: Object3D): void {
  root.traverse(node => {
    if (!(node instanceof SkinnedMesh)) return;
    // Three는 두 값이 null일 때 다음 렌더·레이 검사에서 현재 자세로 다시 계산한다.
    const cache: { boundingBox: Box3 | null; boundingSphere: Sphere | null } = node;
    cache.boundingBox = null;
    cache.boundingSphere = null;
  });
}

/** 정규화된 루트의 로컬 경계. 루트 자체의 배율은 아래에서 월드 행렬을 따라갈 때 한 번만 적용한다. */
function measureSelection(root: Object3D, playing: boolean): Box3 {
  root.parent?.updateWorldMatrix(true, false);
  // 스킨의 역바인드 행렬도 이번 자세와 같은 시점으로 갱신한다.
  root.updateMatrixWorld(true);
  const box = new Box3();
  if (!root.matrixWorld.determinant()) return box;
  const inverse = root.matrixWorld.clone().invert();
  const relative = new Matrix4(), part = new Box3(), vertex = new Vector3();
  root.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    relative.multiplyMatrices(inverse, node.matrixWorld);
    if (node instanceof InstancedMesh) {
      if (!node.boundingBox) node.computeBoundingBox();
      if (node.boundingBox) box.union(part.copy(node.boundingBox).applyMatrix4(relative));
      return;
    }
    if (node instanceof SkinnedMesh || node.morphTargetInfluences?.length) {
      const position = node.geometry.getAttribute("position");
      if (!position) return;
      part.makeEmpty();
      for (let index = 0; index < position.count; index++) {
        node.getVertexPosition(index, vertex);
        part.expandByPoint(vertex);
        box.expandByPoint(vertex.applyMatrix4(relative));
      }
      // 재생 도중의 한 프레임을 레이 검사의 고정 경계로 남기지 않는다.
      if (node instanceof SkinnedMesh && !playing && !part.isEmpty()) {
        node.boundingBox = part.clone();
        node.boundingSphere = part.getBoundingSphere(node.boundingSphere ?? new Sphere());
      }
      return;
    }
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    if (node.geometry.boundingBox) box.union(part.copy(node.geometry.boundingBox).applyMatrix4(relative));
  });
  return box;
}

/** 선택선은 실제 모델의 자식이 아니므로 접지, 카메라 맞춤, 드래그 스냅의 경계에 섞이지 않는다. */
export function createStudioBg3dModelSelection(scene: Scene, root: Object3D, id: string) {
  const frame = new Group();
  frame.matrixAutoUpdate = false;
  frame.matrixWorldAutoUpdate = false;
  frame.visible = false;
  const cube = new BoxGeometry();
  const edges = new EdgesGeometry(cube);
  cube.dispose();
  const material = new LineBasicMaterial({ color: 0x38bdf8, depthTest: false, depthWrite: false, transparent: true, opacity: 0.92 });
  const line = new LineSegments(edges, material);
  line.raycast = () => undefined;
  line.renderOrder = 18;
  line.userData.studioBg3dSelectionHighlightFor = id;
  registerStudioBg3dCaptureExcludedObject(line);
  frame.add(line);
  scene.add(frame);
  let dirty = true, valid = false;
  return {
    invalidate() { dirty = true; },
    sync(playing: boolean) {
      // 캡처 중 숨긴 선은 그대로 둔다. 표시 그룹만 원본의 조상 가시성을 따라간다.
      let ancestor: Object3D | null = root;
      while (ancestor && ancestor !== scene && ancestor.visible) ancestor = ancestor.parent;
      if (ancestor !== scene) { frame.visible = false; return; }
      if (dirty) {
        const bounds = measureSelection(root, playing);
        dirty = false;
        valid = !bounds.isEmpty() && [...bounds.min, ...bounds.max].every(Number.isFinite);
        if (valid) {
          bounds.getCenter(line.position);
          bounds.getSize(line.scale).clampScalar(0.0001, Infinity);
        }
      }
      frame.visible = valid;
      if (!valid) return;
      // 이동·회전·확대 및 카메라를 향하는 표시 그룹은 정점 순회 없이 행렬만 따라간다.
      root.updateWorldMatrix(true, false);
      frame.matrixWorld.copy(root.matrixWorld);
      frame.matrixWorldNeedsUpdate = true;
    },
    dispose() {
      frame.removeFromParent();
      edges.dispose();
      material.dispose();
    },
  };
}
