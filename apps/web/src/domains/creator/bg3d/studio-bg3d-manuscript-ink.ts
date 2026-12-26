import { Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";

import {
  isStudioVrmWorldOutline, STUDIO_VRM_MAX_OUTLINE_GAIN, STUDIO_VRM_STILL_OUTLINE_PX, studioVrmOutlineWorldUnit,
  studioVrmStillOutlineWidth, type StudioVrmWorldOutline as Outline,
} from "../vrm/studio-vrm-outline-projection";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import type { VRM } from "@pixiv/three-vrm";
import type { Camera, Material, Object3D, Scene } from "three";

const MIN_OUTLINE_PX = 1.15;

interface InkActor {
  readonly anchor: Object3D;
  readonly materials: ReadonlySet<Material>;
}
type InkVrm = Pick<VRM, "scene" | "materials"> & { readonly humanoid: Pick<VRM["humanoid"], "getRawBoneNode"> };
const actors = new WeakMap<Object3D, InkActor>();

/** 파일의 userData 대신 실제로 마운트한 번들 VRM과 로더가 돌려준 재질만 신뢰한다. */
export function registerStudioBg3dManuscriptActor(vrm: InkVrm, source: StudioShared3dCharacterSource["scene"]["model"]["source"]) {
  if (source !== "bundled" || !vrm.materials?.length) return;
  const actor = {
    anchor: vrm.humanoid.getRawBoneNode("head") ?? vrm.humanoid.getRawBoneNode("chest") ?? vrm.scene,
    materials: new Set(vrm.materials),
  };
  actors.set(vrm.scene, actor);
  return () => { if (actors.get(vrm.scene) === actor) actors.delete(vrm.scene); };
}

function visibleOutlines(scene: Scene) {
  const owners = new Map<Outline, { actor: InkActor | null; visible: boolean }>();
  // 숨긴 모델도 같은 재질을 참조할 수 있어 소유자는 장면 전체에서 확인한다.
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const materials: Material | Material[] = object.material;
    const count = Array.isArray(materials) ? materials.length : 1;
    for (let i = 0; i < count; i++) {
      const material = Array.isArray(materials) ? materials[i] : materials;
      if (!material || !isStudioVrmWorldOutline(material)) continue;
      let actor: InkActor | undefined;
      let visible = true;
      for (let current: Object3D | null = object; current; current = current.parent) {
        actor ??= actors.get(current);
        visible &&= current.visible;
      }
      const owner = actor?.materials.has(material) ? actor : null;
      const previous = owners.get(material);
      if (!previous) owners.set(material, { actor: owner, visible });
      else {
        if (previous.actor !== owner) previous.actor = null;
        previous.visible ||= visible;
      }
    }
  });
  return owners;
}

type ColorRenderer = { render(scene: Scene, camera: Camera): void };

export function renderStudioBg3dManuscriptColor(
  renderer: ColorRenderer, scene: Scene, camera: Camera, request: StudioBg3dCaptureRequest,
): void {
  if (!request.manuscriptCastInk || request.includeSixPass) return renderer.render(scene, camera);
  renderCastColor(renderer, scene, camera, request.height, "manuscript");
}

export function renderStudioBg3dStillColor(
  renderer: ColorRenderer, scene: Scene, camera: Camera, height: number,
): void {
  renderCastColor(renderer, scene, camera, height, "display");
}

/** 색상 draw가 끝나면 GPU 복사나 다음 기하 패스보다 먼저 원래 유니폼을 복원한다. */
function renderCastColor(
  renderer: ColorRenderer, scene: Scene, camera: Camera, height: number, pass: "manuscript" | "display",
): void {
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)
    || !Number.isFinite(height) || height <= 0) return renderer.render(scene, camera);
  const unit = studioVrmOutlineWorldUnit(camera, height, pass === "display" ? STUDIO_VRM_STILL_OUTLINE_PX : MIN_OUTLINE_PX);
  const minimums = new Map<InkActor, number>();
  const point = new Vector3();
  const changes = new Map<Outline, { width: number; dirty: boolean | undefined }>();
  try {
    for (const [material, { actor, visible }] of visibleOutlines(scene)) {
      if (!actor || !visible) continue;
      let minimum = minimums.get(actor);
      if (minimum === undefined) {
        if (!minimums.size) camera.updateWorldMatrix(true, false);
        const depth = camera instanceof PerspectiveCamera
          ? -actor.anchor.getWorldPosition(point).applyMatrix4(camera.matrixWorldInverse).z : 1;
        minimum = unit * depth;
        minimums.set(actor, minimum);
      }
      const width = material.outlineWidthFactor;
      if (!Number.isFinite(minimum) || minimum <= width) continue;
      changes.set(material, { width, dirty: material.uniformsNeedUpdate });
      material.outlineWidthFactor = pass === "display"
        ? studioVrmStillOutlineWidth(width, minimum) : Math.min(minimum, width * STUDIO_VRM_MAX_OUTLINE_GAIN);
      if (material.uniformsNeedUpdate !== undefined) material.uniformsNeedUpdate = true;
    }
    renderer.render(scene, camera);
  } finally {
    for (const [material, { width, dirty }] of changes) {
      material.outlineWidthFactor = width;
      if (dirty !== undefined) material.uniformsNeedUpdate = dirty;
    }
  }
}
