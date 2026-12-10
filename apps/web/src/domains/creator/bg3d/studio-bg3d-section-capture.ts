import type { Camera, Scene } from "three";
import type { StudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";

interface Entry { readonly planes: readonly StudioBg3dSectionPlane[]; readonly prepare: (camera?: Camera) => () => void }
const entries = new WeakMap<Scene, Entry>();
export class StudioBg3dSectionCaptureError extends Error {
  constructor(message: string) { super(message); this.name = "StudioBg3dSectionCaptureError"; }
}
export function registerStudioBg3dSectionCapture(scene: Scene, entry: Entry): () => void {
  entries.set(scene, entry); return () => { if (entries.get(scene) === entry) entries.delete(scene); };
}
/** 범위 숨김과 카메라 바라보기를 적용한 뒤, 임시 패스 재질보다 먼저 호출한다. */
export function prepareStudioBg3dSectionCapsForCapture(scene: Scene, camera?: Camera): () => void { return entries.get(scene)?.prepare(camera) ?? (() => {}); }
export function assertStudioBg3dSectionCaptureSupported(scene: Scene, backend: string): void {
  if (entries.get(scene)?.planes.some((plane) => plane.enabled)) throw new StudioBg3dSectionCaptureError(`${backend} 출력은 단면 컷을 지원하지 않아요. WebGL 출력을 선택해 주세요.`);
}
