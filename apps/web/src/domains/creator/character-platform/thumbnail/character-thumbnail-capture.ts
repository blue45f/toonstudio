import { Box3, Mesh, PerspectiveCamera, Vector3 } from "three";

import { CAMERA_PRESETS } from "../../vrm/studio-vrm-poser-catalogs";
import { fitStudioVrmPreviewCamera } from "../../vrm/studio-vrm-preview-framing";
import { captureStudioVrmPreviewRgba, captureStudioVrmRgba, encodeStudioVrmCapturePngBlob } from "../../vrm/studio-vrm-raster-capture";
import { normalizeCameraPresetForVrmForward } from "../../vrm/vrm-forward-axis-normalizer";

import { frameCharacterThumbnail } from "./character-thumbnail-frame";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { VRM } from "@pixiv/three-vrm";
import type { Camera, Material, Object3D, Scene, WebGLRenderer } from "three";

interface ThumbnailSource {
  readonly gl?: WebGLRenderer | null;
  readonly scene?: Scene | null;
  readonly camera?: Camera | null;
}

// 손·얼굴 확대나 기기 회전에도 같은 해상도로 전신을 담는다.
const SIZE = { width: 256, height: 320 };
const FULL_BODY = CAMERA_PRESETS.find((preset) => preset.id === "fullBody");

function shown(material: Material | undefined): boolean {
  return Boolean(material?.visible && material.colorWrite && !(material.transparent && material.opacity <= 0));
}

/** 숨긴 의상과 잘라 낸 면을 빼고, 현 포즈의 스킨·모프 정점을 메시마다 한 번씩만 읽는다. */
function visibleBounds(root: Object3D, camera: Camera): Box3 {
  const bounds = new Box3();
  const point = new Vector3();
  root.updateWorldMatrix(true, true);
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh) || !camera.layers.test(mesh.layers)) return;
    const { geometry, material } = mesh;
    const position = geometry.getAttribute("position");
    if (!position) return;
    const index = geometry.index;
    const { start, count } = geometry.drawRange;
    const end = Math.min(index?.count ?? position.count, start + count);
    if (end <= start) return;
    let seen: Uint8Array | undefined;
    const include = (first: number, last: number) => {
      const stop = Math.min(end, last);
      for (let offset = Math.max(0, start, first); offset < stop; offset++) {
        const vertex = index ? index.getX(offset) : offset;
        if (index) {
          seen ??= new Uint8Array(position.count);
          if (seen[vertex]) continue;
          seen[vertex] = 1;
        }
        bounds.expandByPoint(mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld));
      }
    };
    if (Array.isArray(material)) {
      for (const group of geometry.groups) {
        if (shown(material[group.materialIndex ?? 0])) include(group.start, group.start + group.count);
      }
    } else if (shown(material)) include(start, end);
  });
  return bounds;
}

// 같은 ID의 모델을 다시 불러오는 동안 장면에서 떨어진 이전 인물의 사진을 버린다.
export function isThumbnailSubjectVisible(root: Object3D, scene: Scene): boolean {
  let node: Object3D | null = root;
  while (node && node !== scene && node.visible) node = node.parent;
  return node === scene && scene.visible;
}

function thumbnailCamera(vrm: VRM, editorCamera: Camera): PerspectiveCamera | null {
  if (!FULL_BODY) return null;
  const { min, max } = visibleBounds(vrm.scene, editorCamera);
  const preset = normalizeCameraPresetForVrmForward(FULL_BODY, vrm, { alignToFullYaw: true });
  const aspect = SIZE.width / SIZE.height;
  const frame = fitStudioVrmPreviewCamera(preset, { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] }, aspect);
  if (!frame) return null;
  const far = frame.distance + min.distanceTo(max) + 1;
  const camera = new PerspectiveCamera(preset.fov, aspect, 0.01, far);
  camera.layers.mask = editorCamera.layers.mask;
  camera.position.set(...frame.position);
  camera.lookAt(...frame.target);
  camera.updateMatrixWorld();
  return camera;
}

/** 카드·내 캐릭터·프로젝트가 같은 구도를 쓰며 PNG 인코딩 전에 렌더 권한을 돌려준다. */
export async function captureCharacterThumbnail(
  source: ThumbnailSource | null,
  h: StudioVrmPoserHost,
  operation: "thumbnail" | "export",
  signal?: AbortSignal,
): Promise<Blob | null> {
  const { gl, scene, camera } = source ?? {};
  const vrm: VRM | null = h.vrm;
  if (!gl || !scene || !camera || !vrm?.scene) return null;
  const root = vrm.scene;
  const visual = h.captureVisualAuthorityRef?.current?.identity;
  const current = () => {
    const live = h.captureRef?.current;
    return !signal?.aborted && h.vrm === vrm && live?.gl === gl && live.scene === scene && live.camera === camera
      && h.captureVisualAuthorityRef?.current?.identity === visual && vrm.scene === root && isThumbnailSubjectVisible(root, scene);
  };
  if (!current() || typeof h.acquireVrmCaptureOperation !== "function" || typeof h.releaseVrmCaptureOperation !== "function"
    || !h.acquireVrmCaptureOperation(operation, "portrait")) return null;
  let releaseHelpers: (() => void) | undefined;
  let submitted: Uint8ClampedArray | Promise<Uint8ClampedArray>;
  try {
    releaseHelpers = h.acquireVrmCaptureHelperLease?.({ subjectOnly: true });
    const portrait = thumbnailCamera(vrm, camera);
    if (!portrait) return null;
    const read = operation === "thumbnail" ? captureStudioVrmPreviewRgba : captureStudioVrmRgba;
    submitted = read(gl, scene, portrait, SIZE, { alpha: 0 });
  } finally {
    try { releaseHelpers?.(); } finally { h.releaseVrmCaptureOperation(operation); }
  }
  const rgba = submitted instanceof Uint8ClampedArray ? submitted : await submitted;
  if (!current()) return null;
  const framed = frameCharacterThumbnail(rgba, SIZE);
  if (framed.empty) return null;
  const blob = await encodeStudioVrmCapturePngBlob(framed.rgba, framed.size, { signal, session: h.pngSessionRef?.current ?? undefined });
  return current() ? blob : null;
}
