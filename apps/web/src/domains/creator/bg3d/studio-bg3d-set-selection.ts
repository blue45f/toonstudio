import { Box3, Group, LineBasicMaterial, LineSegments, type Object3D, type Scene } from "three";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { studioBg3dSelectionCorners } from "./studio-bg3d-model-selection";
import type { StudioBg3dPrimitiveGeometryPool } from "./studio-bg3d-render-optimization";

/** 일부만 고른 경우 개별 테두리가 어느 부품을 움직일지 알려 준다. */
export function isWholeStudioBg3dSet(selected: ReadonlySet<string>, primitives: readonly BgPrimitive[]) {
  return selected.size >= 8 && selected.size === primitives.length && primitives.every(part => selected.has(part.id));
}

/** 배경 전체를 선택하면 벽·가구의 가려진 선을 겹쳐 그리지 않고 바깥 여덟 모서리만 표시한다. */
export function createStudioBg3dSetSelection(scene: Scene) {
  const marks = studioBg3dSelectionCorners();
  const material = new LineBasicMaterial({ color: 0x38bdf8, depthTest: false, depthWrite: false, transparent: true, opacity: 0.92 });
  const line = new LineSegments(marks, material);
  line.userData.studioBg3dRendererOverlay = true;
  line.raycast = () => undefined;
  line.renderOrder = 18;
  registerStudioBg3dCaptureExcludedObject(line);
  // 캡처가 숨긴 선의 가시성은 건드리지 않는다. 선택 표시의 위치와 가시성은 바깥 그룹만 관리한다.
  const frame = new Group();
  frame.visible = false;
  frame.add(line);
  scene.add(frame);
  const bounds = new Box3(), local = new Box3();
  let last: readonly BgPrimitive[] | null = null;
  return {
    sync(primitives: readonly BgPrimitive[], objects: ReadonlyMap<string, Group>, pool: StudioBg3dPrimitiveGeometryPool, moving: boolean) {
      if (!moving && last === primitives) return;
      last = null;
      bounds.makeEmpty();
      for (const part of primitives) {
        if (part.visible === false) continue;
        const root = objects.get(part.id);
        if (!root?.parent) { frame.visible = false; return; }
        let parent: Object3D | null = root;
        while (parent && parent !== scene && parent.visible) parent = parent.parent;
        if (parent !== scene) continue;
        const { geometry } = pool.get(part.kind);
        if (geometry.boundingBox === null) geometry.computeBoundingBox();
        if (!geometry.boundingBox) continue;
        root.updateWorldMatrix(true, false);
        bounds.union(local.copy(geometry.boundingBox).applyMatrix4(root.matrixWorld));
      }
      frame.visible = !bounds.isEmpty() && Number.isFinite(bounds.min.lengthSq() + bounds.max.lengthSq());
      if (frame.visible) {
        bounds.getCenter(frame.position);
        bounds.getSize(frame.scale);
        frame.scale.addScalar(0.035);
      }
      if (!moving) last = primitives;
    },
    dispose() {
      frame.removeFromParent();
      marks.dispose();
      material.dispose();
    },
  };
}
