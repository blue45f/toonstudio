import type { VRM } from "@pixiv/three-vrm";
import { Mesh, type Object3D } from "three";

import { DEFAULT_AVATAR_FORGE_STATE, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import type { StudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";

/** 중립 표정은 표정 매니저가 없는 모델에서도 그대로 표현할 수 있다. */
export function areStudioVrmLinkedExpressionsApplied(
  vrm: VRM,
  weights: Readonly<Record<string, number>>,
): boolean {
  const manager = vrm.expressionManager;
  return Object.entries(weights).every(([name, requested]) => {
    if (requested === 0) return true;
    const expression = manager?.getExpression(name);
    const applied = manager?.getValue(name);
    return Boolean(expression && expression.binds.length > 0 && expression.outputWeight > 0
      && typeof applied === "number" && Math.abs(applied - requested) <= 1e-6);
  });
}

function hasFaceShape({ face }: AvatarForgeState) {
  const base = DEFAULT_AVATAR_FORGE_STATE.face;
  return face.headWidth !== base.headWidth || face.headHeight !== base.headHeight
    || face.headDepth !== base.headDepth || face.cheekVolume !== base.cheekVolume
    || face.chinLength !== base.chinLength;
}

export function needsStudioVrmLinkedForgeCheck(state: AvatarForgeState): boolean {
  return state.hair.style !== "none" || state.hair.replaceOriginal || hasFaceShape(state)
    || Boolean(state.semanticFaceMorphs)
    || Boolean(state.faceAccents?.some((accent) => accent.enabled && accent.intensity > 0));
}

interface Projection {
  readonly scene: Object3D;
  readonly head: Object3D | null;
  readonly hair: Object3D | null;
  readonly face: Object3D | null;
  /** null이면 아직 원본 머리 검사가 끝나지 않았다. 빈 배열은 숨길 메시가 없는 경우다. */
  readonly hiddenHair: readonly Mesh[] | null;
  readonly state: AvatarForgeState;
  readonly faceController: StudioVrmAvatarForgeFaceController;
  readonly rigRevision: number;
  readonly verifyMorphs: (() => boolean) | null;
}

function hasVisibleGeometry(object: Object3D): boolean {
  if (!(object instanceof Mesh) || !object.visible || !object.geometry.getAttribute("position")?.count) return false;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  return materials.some((material) => material.visible && material.opacity > 0);
}

/** 원고 파일의 이름이나 userData를 검색하지 않고 이번 조형에서 직접 만든 객체만 확인한다. */
export function isStudioVrmLinkedForgeApplied(input: Projection): boolean {
  const { state, head, hair, face, hiddenHair, scene } = input;
  if (!needsStudioVrmLinkedForgeCheck(state)) return true;
  if (!head) return false;
  // 원본 루트는 준비 완료를 알리기 전까지 숨겨 둔다.
  let ancestor: Object3D | null = head;
  while (ancestor && ancestor !== scene && ancestor.visible) ancestor = ancestor.parent;
  if (ancestor !== scene) return false;
  if (state.hair.replaceOriginal) {
    if (!hiddenHair || hiddenHair.some((mesh) => mesh.visible)) return false;
    // 분리한 메시가 없을 때는 아래에서 실제 교체 모발의 렌더링까지 확인할 수 있어야 한다.
    if (!hiddenHair.length && state.hair.style === "none") return false;
  }
  if (state.hair.style !== "none") {
    if (!hair?.visible || !hair.parent?.visible || hair.parent.parent !== head) return false;
    if (!hair.children.some((part) => part.userData.toonstudioComponent === "hair" && hasVisibleGeometry(part))) return false;
  }
  if (state.faceAccents?.some((accent) => accent.enabled && accent.intensity > 0)) {
    if (!face?.visible || !face.parent?.visible || face.parent.parent !== head
      || !face.children.length || !face.children.every(hasVisibleGeometry)) return false;
  }
  if (hasFaceShape(state)) {
    const snapshot = input.faceController.getSnapshot();
    if (snapshot.status !== "applied" || snapshot.rigRevision !== input.rigRevision) return false;
  }
  return !state.semanticFaceMorphs || input.verifyMorphs?.() === true;
}
