import { DirectionalLight, Object3D, OrthographicCamera, PerspectiveCamera, type AnimationClip } from "three";

const marker = "toonstudioScenePresentation";

export function markScenePresentation(node: Object3D, role: "camera" | "key" | "fill") {
  node.userData[marker] = role;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSceneLight(node: Object3D, role: "key" | "fill") {
  // GLTFLoader가 만든 target 외에 파일에 담긴 같은 -Z 목표점이 하나 더 있을 수 있다.
  return node instanceof DirectionalLight && node.userData[marker] === role
    && node.children.includes(node.target) && node.children.length <= 2
    && node.children.every(child => child.constructor === Object3D && !child.name && !child.children.length
      && child.position.x === 0 && child.position.y === 0 && child.position.z === -1);
}

/** 장면 파일을 모델로 쓸 때 앱의 촬영용 조명과 카메라만 뺀다. 원본 전체의 예산 검사를 마친 뒤 호출한다. */
export function detachScenePresentation(root: Object3D, animations: readonly AnimationClip[]) {
  const meta: unknown = root.userData.toonstudioSceneExport;
  if (!record(meta) || meta.format !== "toonstudio.bg3d-scene-glb" || meta.version !== 1
    || meta.geometryScope !== "effectively-visible" || meta.units !== "meters" || meta.upAxis !== "Y"
    || root.children.length <= 3) return;
  // 물체의 경로와 페인트 대상 번호가 달라지지 않도록 내보내기가 붙인 마지막 세 형제만 다룬다.
  const [camera, key, fill] = root.children.slice(-3);
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)
    || camera.userData[marker] !== "camera" || camera.children.length
    || !isSceneLight(key, "key") || !isSceneLight(fill, "fill")) return;
  for (const node of root.children.slice(0, -3)) {
    const actor: unknown = node.userData.toonstudioSceneNode;
    if (!record(actor) || typeof actor.id !== "string" || typeof actor.kind !== "string") return;
  }
  if (animations.length) {
    const names = new Set<string>();
    for (const node of [camera, key, fill, ...key.children, ...fill.children]) {
      names.add(node.uuid);
      if (node.name) names.add(node.name);
    }
    if (animations.some(clip => clip.tracks.some(track => names.has(track.name.split(".")[0])))) return;
  }
  root.remove(camera, key, fill);
}
