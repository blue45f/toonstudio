import {
  Box3, BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial, LineSegments,
  Matrix4, Mesh, SkinnedMesh, Sphere, Vector3, Vector4, type Camera, type Object3D, type Scene,
} from "three";
import { readDrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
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

/** 관절 인물에는 여덟 모서리만 그린다. 각 선분의 끝은 원래 상자와 같은 로컬 경계이다. */
export function studioBg3dSelectionCorners() {
  const positions: number[] = [];
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
    positions.push(
      x, y, z, x * 0.72, y, z,
      x, y, z, x, y * 0.84, z,
      x, y, z, x, y, z * 0.72,
    );
  }
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(positions, 3));
}

function objectEdges() {
  const cube = new BoxGeometry();
  const edges = new EdgesGeometry(cube);
  cube.dispose();
  return edges;
}

/** 선택선은 실제 모델의 자식이 아니므로 접지, 카메라 맞춤, 드래그 스냅의 경계에 섞이지 않는다. */
export function createStudioBg3dModelSelection(scene: Scene, root: Object3D, id: string) {
  const frame = new Group();
  frame.matrixAutoUpdate = false;
  frame.matrixWorldAutoUpdate = false;
  frame.visible = false;
  const actor = Boolean(root.getObjectByProperty("isSkinnedMesh", true)) || readDrawingFigure(root) !== null;
  const edges = actor ? studioBg3dSelectionCorners() : objectEdges();
  const clip = new Matrix4(), top = new Vector4(), bottom = new Vector4();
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
    sync(playing: boolean, camera?: Camera) {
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
      // 얼굴·손 확대 시 위아래가 크게 잘리면 남은 모서리가 머리카락과 손가락에 겹친다.
      // 선택과 스냅 경계는 유지한 채 표시만 숨긴다. 카메라 이동으로 모델 정점을 다시 읽지 않는다.
      if (actor && camera) {
        clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
        const { x, y, z } = line.position;
        const half = line.scale.y * 0.5;
        top.set(x, y + half, z, 1).applyMatrix4(clip);
        bottom.set(x, y - half, z, 1).applyMatrix4(clip);
        // 정규화된 화면의 높이는 2다. 전신 높이가 화면의 125%를 넘어가면 확대 구도로 본다.
        frame.visible = top.w > 0 && bottom.w > 0 && Math.abs(top.y / top.w - bottom.y / bottom.w) <= 2.5;
      }
    },
    dispose() {
      frame.removeFromParent();
      edges.dispose();
      material.dispose();
    },
  };
}
