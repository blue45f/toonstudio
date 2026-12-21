import { Frustum, Matrix4, Mesh, OrthographicCamera, PerspectiveCamera, Vector3, type Camera, type Object3D } from "three";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { hasStudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { isStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { studioMountedActorForCamera } from "./studio-bg3d-six-pass-cast";
import { visitStudioBg3dDrawnVertices } from "./studio-bg3d-vrm-sole";

type Host = Pick<StudioBg3dEditorHostBag, "includeSharedCharactersInCapture" | "sharedCharacterStatuses"
  | "sharedStageMutationKind" | "sharedStageMaterializationKind" | "frozenCut" | "magicLayerEnabled">;
type Frame = { readonly width: number; readonly height: number };

/** 저장에 쓰는 카메라에 크롭과 렌즈 이동을 적용한 뒤 읽는다. 가장자리의 가는 외곽선도 남겨 둔다. */
function captureFrustum(camera: Camera, size: Frame) {
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)
    || !(size.width > 0 && size.height > 0)) return;
  camera.updateWorldMatrix(true, false);
  const matrix = new Matrix4().makeScale(size.width / (size.width + 4), size.height / (size.height + 4), 1)
    .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
  if (!matrix.elements.every(Number.isFinite) || !matrix.determinant()) return;
  return new Frustum().setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
}

/** 한 절단면 바깥에 인물의 모든 정점이 있을 때만 경고한다. 벽 가림 또는 일부 잘림은 판정하지 않는다. */
function fullyOutside(root: Object3D, camera: Camera, frustum: Frustum, budget: { vertices: number }) {
  for (let node: Object3D | null = root; node; node = node.parent) {
    if (!node.visible || isStudioBg3dCaptureExcludedObject(node)) return false;
  }
  const rig = readStagePortraitRig(root) ?? root.children.map(readStagePortraitRig).find(Boolean);
  if (!rig) return false;
  // 보통의 전신·얼굴 구도에서는 정점이나 옷을 순회하지 않는다.
  const point = new Vector3();
  for (const slot of ["head", "chest", "hips", "leftHand", "rightHand"] as const) {
    const bone = rig.getRawBoneNode(slot);
    if (bone && frustum.containsPoint(bone.getWorldPosition(point))) return false;
  }
  let planes = (1 << frustum.planes.length) - 1;
  let drawn = false;
  const pending = [root];
  let remaining = 4096;
  root.updateWorldMatrix(true, true);
  while (pending.length && planes) {
    const node = pending.pop();
    if (!node || --remaining < node.children.length + pending.length) return false;
    if (!node.visible || isStudioBg3dCaptureExcludedObject(node)) continue;
    pending.push(...node.children);
    if (!node.layers.test(camera.layers)) continue;
    if (!(node instanceof Mesh)) {
      if ("geometry" in node || "isSprite" in node) return false;
      continue;
    }
    if ("isInstancedMesh" in node || "isBatchedMesh" in node) return false;
    const count = node.geometry.getAttribute("position")?.count;
    if (!count || (budget.vertices -= count) < 0) return false;
    visitStudioBg3dDrawnVertices(node, vertex => {
      if (!planes) return;
      node.getVertexPosition(vertex, point).applyMatrix4(node.matrixWorld);
      if (!Number.isFinite(point.lengthSq())) { planes = 0; return; }
      drawn = true;
      for (let i = 0; i < frustum.planes.length; i++) {
        if ((planes & (1 << i)) && frustum.planes[i].distanceToPoint(point) >= -1e-5) planes &= ~(1 << i);
      }
    });
  }
  return drawn && planes !== 0;
}

/** 원고 레이어를 숨길 일반 삽입에만 적용한다. 확증이 없을 때는 기존 캡처의 준비·권한 검증에 맡긴다. */
export function confirmStudioBg3dInsertCastFrame(
  h: Host, document: StudioBg3dSceneDocument, camera: Camera | null, size: Frame,
  characters: readonly StudioShared3dCharacterSource[], ids: readonly string[], confirm: (message: string) => boolean,
): boolean {
  if (!camera?.parent || !ids.length || !h.includeSharedCharactersInCapture
    || h.sharedStageMutationKind === "unlink" || h.sharedStageMutationKind === "background-only"
    || h.sharedStageMaterializationKind !== "editable-lt-bundle" || h.frozenCut || h.magicLayerEnabled
    || document.output.sixPassLt || document.output.objectScope || document.render.sectionPlanes?.some(plane => plane.enabled)
    || hasStudioBg3dRenderEffects(document.render.effects)) return true;
  const names: string[] = [];
  try {
    const frustum = captureFrustum(camera, size);
    if (!frustum) return true;
    const budget = { vertices: 500_000 };
    for (const actor of characters) {
      if (!ids.includes(actor.elementId) || h.sharedCharacterStatuses?.[actor.runtimeKey] !== "ready"
        || actor.compatibility.previewOmissions.length) continue;
      const root = studioMountedActorForCamera(camera, actor);
      if (root && fullyOutside(root, camera, frustum, budget)) names.push(actor.label.trim().replace(/\s+/gu, " "));
    }
  } catch {
    // 정점 변형을 읽을 수 없는 외부 모델에는 이 안내만 생략한다.
    return true;
  }
  if (!names.length) return true;
  const title = translateBilingualPair("StudioBg3dInsertCastFrame", "원고 밖 인물", "Characters outside the frame");
  const warning = translateBilingualPair("StudioBg3dInsertCastFrame",
    "이대로 저장하면 이 컷에 위 인물이 보이지 않고 원본 레이어는 숨겨져요. 원본과 배치는 유지됩니다.",
    "These characters won’t appear in the panel and their source layers will be hidden. Their source data and placement will be kept.");
  const hint = characters.length === 1
    ? translateBilingualPair("StudioBg3dInsertCastFrame",
      "그대로 저장할까요? 구도를 바꾸려면 취소한 뒤 ‘구도 잡기’에서 ‘인물 구도’의 ‘전신’을 선택하세요.",
      "Save anyway? To reframe, cancel and choose Full body under Portrait shots.")
    : translateBilingualPair("StudioBg3dInsertCastFrame",
      "그대로 저장할까요? 구도를 바꾸려면 취소한 뒤 ‘구도 잡기’에서 인물을 다시 맞춰 주세요.",
      "Save anyway? To reframe, cancel and adjust the camera to include the characters.");
  return confirm([title + " · " + names.join(", "), warning, hint].join("\n\n"));
}
