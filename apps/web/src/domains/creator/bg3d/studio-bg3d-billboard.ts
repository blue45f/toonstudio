/** 정본 transform을 바꾸지 않는 표시 회전과 캡처 시점의 동기 복원. */
import * as THREE from "three";

export type StudioBg3dBillboardMode = "upright" | "camera";
interface Registration {
  readonly mode: StudioBg3dBillboardMode; readonly pivot: THREE.Vector3;
  readonly rest: THREE.Matrix4; readonly autoUpdate: boolean;
}
const registrations = new WeakMap<THREE.Object3D, Registration>();

/** 부모의 비균일 배율·회전을 정확히 상쇄해 월드 축에서 카메라를 향하게 한다. */
export function studioBg3dBillboardWorldMatrix(base: THREE.Matrix4, pivot: THREE.Vector3, camera: THREE.Camera, mode: StudioBg3dBillboardMode): THREE.Matrix4 {
  if (!base.elements.every(Number.isFinite) || Math.abs(base.determinant()) < 1e-15) throw new Error("카메라 방향을 계산할 수 없는 모델 변환이에요.");
  camera.updateWorldMatrix(true, false);
  const anchor = pivot.clone().applyMatrix4(base);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), forward = new THREE.Vector3();
  if (mode === "camera") {
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    forward.crossVectors(right, up).normalize(); up.crossVectors(forward, right).normalize();
  } else {
    up.set(0, 1, 0);
    if (camera instanceof THREE.OrthographicCamera) forward.setFromMatrixColumn(camera.matrixWorld, 2);
    else forward.setFromMatrixPosition(camera.matrixWorld).sub(anchor);
    forward.y = 0;
    if (forward.lengthSq() < 1e-16) { forward.setFromMatrixColumn(camera.matrixWorld, 2); forward.y = 0; }
    if (forward.lengthSq() < 1e-16) forward.set(0, 0, 1);
    forward.normalize(); right.crossVectors(up, forward).normalize();
  }
  const scale = new THREE.Vector3().setFromMatrixScale(base);
  if (base.determinant() < 0) scale.x *= -1;
  const world = new THREE.Matrix4().makeBasis(right, up, forward).scale(scale);
  world.setPosition(anchor.sub(pivot.clone().applyMatrix4(world)));
  if (!world.elements.every(Number.isFinite)) throw new Error("카메라 방향에 유효하지 않은 좌표가 있어요.");
  return world;
}

function orient(object: THREE.Object3D, entry: Registration, camera: THREE.Camera): boolean {
  object.parent?.updateWorldMatrix(true, false);
  const parent = object.parent?.matrixWorld ?? new THREE.Matrix4();
  if (Math.abs(parent.determinant()) < 1e-15) throw new Error("배율이 없는 부모 아래에서는 카메라 방향을 정할 수 없어요.");
  const base = new THREE.Matrix4().multiplyMatrices(parent, entry.rest);
  const world = studioBg3dBillboardWorldMatrix(base, entry.pivot, camera, entry.mode);
  const next = base.copy(parent).invert().multiply(world), changed = !object.matrix.equals(next);
  object.matrix.copy(next);
  object.matrixAutoUpdate = false; object.matrixWorldNeedsUpdate = true; object.updateWorldMatrix(false, true);
  return changed;
}

export function registerStudioBg3dBillboard(object: THREE.Object3D, mode: StudioBg3dBillboardMode, pivot = new THREE.Vector3()): () => void {
  if (registrations.has(object)) throw new Error("같은 모델의 카메라 방향이 두 번 등록됐어요.");
  if (object.matrixAutoUpdate) object.updateMatrix();
  const entry = { mode, pivot: pivot.clone(), rest: object.matrix.clone(), autoUpdate: object.matrixAutoUpdate };
  registrations.set(object, entry);
  return () => {
    if (registrations.get(object) !== entry) return;
    registrations.delete(object); object.matrix.copy(entry.rest); object.matrixAutoUpdate = entry.autoUpdate;
    object.matrixWorldNeedsUpdate = true; object.updateWorldMatrix(false, true);
  };
}
export function updateStudioBg3dBillboard(object: THREE.Object3D, camera: THREE.Camera): boolean {
  const entry = registrations.get(object); return entry ? orient(object, entry, camera) : false;
}

/** 소유한 편집 미리보기만 등록을 복제한다. 업로드한 extras는 등록 근거로 사용하지 않는다. */
export function copyStudioBg3dBillboardRegistration(source: THREE.Object3D, target: THREE.Object3D): (() => void) | null {
  const entry = registrations.get(source); if (!entry) return null;
  target.matrix.copy(entry.rest); target.matrixAutoUpdate = false; target.matrixWorldNeedsUpdate = true;
  return registerStudioBg3dBillboard(target, entry.mode, entry.pivot);
}

/** await를 포함하지 않는다. 타일·컷 카메라로 제출한 직후 뷰포트 상태를 되돌린다. 중첩도 역순 복원한다. */
export function beginStudioBg3dBillboardCapture(scene: THREE.Scene, camera: THREE.Camera): () => void {
  const restores: (() => void)[] = [];
  const restore = () => { for (const reset of restores.splice(0).reverse()) reset(); };
  try {
    scene.traverseVisible((object) => {
      const entry = registrations.get(object); if (!entry) return;
      const matrix = object.matrix.clone(), autoUpdate = object.matrixAutoUpdate, worldAutoUpdate = object.matrixWorldAutoUpdate;
      restores.push(() => { object.matrix.copy(matrix); object.matrixAutoUpdate = autoUpdate; object.matrixWorldAutoUpdate = worldAutoUpdate;
        object.matrixWorldNeedsUpdate = true; object.updateWorldMatrix(false, true); });
      orient(object, entry, camera);
    });
    return restore;
  } catch (error) { restore(); throw error; }
}
