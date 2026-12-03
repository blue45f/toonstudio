/**
 * 묶음 프리셋 썸네일(G12) — 고른 파츠 영역을 지금 카메라로 오프스크린에 그린다.
 *
 * - 공유 오프스크린 렌더러(`character-sculpt-offscreen-renderer.ts`)의 컨텍스트 · 직렬 큐를 쓴다. 얼굴 · 헤어 카드
 *   렌더와 한 줄로 서서 차례로 그린다.
 * - 지금 장면을 그대로 그리고, 카메라는 지금 뷰포트 카메라를 복제해 파츠 영역의 화면 사각형만 잘라 그린다
 *   (`setViewOffset`). 같은 시점 · 같은 원근으로 그 부분만 크게 나온다.
 * - 영역: 얼굴 파츠는 얼굴 기준점으로 정한 모델 좌표 상자 안 정점의 지금 포즈 위치, 헤어 · 의상 · 액세서리는 그
 *   파츠 메시의 지금 포즈 경계 상자다. 영역을 못 잡으면 모델 전체를 담는다.
 * - 그린 뒤 공유 컨텍스트를 놓는다. 장면 텍스처가 오프스크린 컨텍스트에 남지 않는다(다음 카드 렌더가 새로 만든다).
 *
 * three 와 오프스크린 렌더러를 정적으로 가져오므로 저장할 때만 지연 로드한다.
 */
import { Box3, Mesh, OrthographicCamera, PerspectiveCamera, Scene, SkinnedMesh, Vector3, WebGLRenderer } from "three";

import {
  CHARACTER_SHAPER_OFFSCREEN_CANCELLED,
  acquireCharacterShaperOffscreenRenderer,
  encodeCharacterShaperCanvas,
  enqueueCharacterShaperOffscreenJob,
  resetCharacterShaperOffscreenRenderer,
} from "../../character-shaper/character-sculpt-offscreen-renderer";
import { characterPresetPartById } from "../presets/character-part-preset-bundle";
import { CHARACTER_PART_PRESET_THUMBNAIL_MAX_CHARS } from "../presets/character-part-preset";
import { classifyCharacterInkMeshPart, createCharacterInkPartContext } from "../surface-ink/character-surface-ink-part-classifier";

import type { CharacterFaceFrame } from "../surface-ink/character-face-canonical-frame";
import type { CharacterInkPartContext } from "../surface-ink/character-surface-ink-part-classifier";
import type { StudioVrmHeadMeasureTarget } from "../../vrm/studio-vrm-head-measure";
import type { Camera, Object3D } from "three";

const CHARACTER_PRESET_THUMBNAIL_SIZE = 160;

interface CharacterPresetThumbnailInput {
  readonly scene: Scene;
  readonly camera: Camera;
  /** 지금 뷰포트 캔버스의 CSS 크기(화면 사각형 계산 기준). */
  readonly viewport: { readonly width: number; readonly height: number };
  readonly vrm: StudioVrmHeadMeasureTarget | null | undefined;
  readonly parts: readonly string[];
  /** 뷰포트와 같은 색이 나오게 톤 매핑을 옮긴다. */
  readonly look?: {
    readonly toneMapping: WebGLRenderer["toneMapping"];
    readonly toneMappingExposure: number;
    readonly outputColorSpace: WebGLRenderer["outputColorSpace"];
  };
  readonly signal?: AbortSignal;
}

type ModelBox = { minX: number; maxX: number; minY: number; maxY: number };

/** 얼굴 파츠가 차지하는 모델 좌표 xy 상자. */
function facePartBox(frame: CharacterFaceFrame, part: string): ModelBox | null {
  const unit = frame.unit;
  const { left, right } = frame.eyes;
  const eyeY = (left.center[1] + right.center[1]) / 2;
  const eyesX = [Math.min(left.center[0] - left.halfWidth * 1.6, right.center[0] - right.halfWidth * 1.6),
    Math.max(left.center[0] + left.halfWidth * 1.6, right.center[0] + right.halfWidth * 1.6)] as const;
  const eyeHalf = Math.max(left.halfHeight, right.halfHeight);
  const mid = frame.midX;
  switch (part) {
    case "eyes":
    case "irises":
      return { minX: eyesX[0], maxX: eyesX[1], minY: eyeY - eyeHalf * 1.8, maxY: eyeY + eyeHalf * 1.8 };
    case "eye-creases":
      return { minX: eyesX[0], maxX: eyesX[1], minY: eyeY - eyeHalf * 1.4, maxY: eyeY + eyeHalf * 2.6 + unit * 0.1 };
    case "brows":
      return { minX: eyesX[0] - unit * 0.1, maxX: eyesX[1] + unit * 0.1, minY: eyeY - eyeHalf, maxY: eyeY + eyeHalf * 2.4 + unit * 0.5 };
    case "nose":
      return { minX: mid - unit * 0.35, maxX: mid + unit * 0.35, minY: frame.mouth[1] + (frame.nose[1] - frame.mouth[1]) * 0.3, maxY: eyeY };
    case "mouth":
      return { minX: mid - frame.mouthHalfWidth * 1.8 - unit * 0.1, maxX: mid + frame.mouthHalfWidth * 1.8 + unit * 0.1, minY: frame.mouth[1] - unit * 0.3, maxY: frame.mouth[1] + unit * 0.3 };
    case "cheeks":
      return { minX: mid - unit * 1.4, maxX: mid + unit * 1.4, minY: frame.mouth[1] - unit * 0.2, maxY: eyeY };
    case "forehead":
      return { minX: mid - unit * 1.2, maxX: mid + unit * 1.2, minY: eyeY + unit * 0.2, maxY: eyeY + unit * 1.6 };
    case "ears":
      return { minX: mid - unit * 1.9, maxX: mid + unit * 1.9, minY: eyeY - unit * 0.7, maxY: eyeY + unit * 0.7 };
    case "face-shape":
      return { minX: mid - unit * 1.7, maxX: mid + unit * 1.7, minY: frame.mouth[1] - unit * 1.0, maxY: eyeY + unit * 1.7 };
    default:
      return null;
  }
}

function meshesOf(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverseVisible((object) => {
    if (object instanceof Mesh && object.userData.toonstudioSurfaceInk !== true && !object.userData.characterAuthoringDerivative) meshes.push(object);
  });
  return meshes;
}

/** 얼굴 상자 안 바인드 정점들의 지금 포즈 월드 위치로 상자를 넓힌다. */
function expandByFaceBoxes(target: Box3, meshes: readonly Mesh[], context: CharacterInkPartContext, boxes: readonly ModelBox[]): void {
  const frame = context.frame;
  if (!frame || boxes.length === 0) return;
  const eyeDepth = ((frame.eyes.left.center[2] + frame.eyes.right.center[2]) / 2) * frame.frontSign;
  const bind = new Vector3();
  const posed = new Vector3();
  for (const mesh of meshes) {
    const part = classifyCharacterInkMeshPart(mesh);
    if (part.kind !== "head" && part.kind !== "skin" && part.kind !== "unknown") continue;
    const position = mesh.geometry.getAttribute("position");
    if (!position) continue;
    const toModel = context.modelMatrix(mesh);
    mesh.updateWorldMatrix(true, false);
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      bind.fromBufferAttribute(position, vertex).applyMatrix4(toModel);
      if (bind.z * frame.frontSign < eyeDepth - frame.unit * 2) continue;
      if (!boxes.some((box) => bind.x >= box.minX && bind.x <= box.maxX && bind.y >= box.minY && bind.y <= box.maxY)) continue;
      // 스킨 메시는 지금 포즈의 위치(모프 · 본 적용)를 쓴다.
      if (mesh instanceof SkinnedMesh) mesh.getVertexPosition(vertex, posed);
      else posed.fromBufferAttribute(position, vertex);
      target.expandByPoint(posed.applyMatrix4(mesh.matrixWorld));
    }
  }
}

/** 고른 파츠의 지금 포즈 월드 경계 상자. 못 잡으면 모델 전체. */
function characterPresetPartsWorldBox(root: Object3D, vrm: StudioVrmHeadMeasureTarget | null | undefined, parts: readonly string[]): Box3 {
  const context = createCharacterInkPartContext(vrm);
  const meshes = meshesOf(vrm?.scene ?? root);
  const box = new Box3();
  const frame = context.frame;
  const faceBoxes = frame ? parts.flatMap((part) => facePartBox(frame, part) ?? []) : [];
  expandByFaceBoxes(box, meshes, context, faceBoxes);
  const kinds = new Set(parts.map((id) => characterPresetPartById(id)?.slot).filter(Boolean));
  for (const mesh of meshes) {
    const part = classifyCharacterInkMeshPart(mesh);
    const wanted = (part.kind === "hair" && kinds.has("hair"))
      || (part.kind === "garment" && kinds.has(part.slot))
      || (part.kind === "accessory" && kinds.has("accessory"));
    if (wanted) box.expandByObject(mesh, true);
  }
  if (box.isEmpty()) box.setFromObject(vrm?.scene ?? root, true);
  return box;
}

/** 월드 상자를 카메라 화면 픽셀 사각형으로. 여백을 두고 정사각형으로 맞춘다. */
function characterPresetScreenRect(box: Box3, camera: Camera, viewport: { readonly width: number; readonly height: number }) {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  camera.updateMatrixWorld();
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const ndc = new Vector3(x, y, z).project(camera);
    if (![ndc.x, ndc.y].every(Number.isFinite)) continue;
    const px = (ndc.x + 1) / 2 * viewport.width;
    const py = (1 - ndc.y) / 2 * viewport.height;
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const size = Math.max(8, Math.max(maxX - minX, maxY - minY) * 1.18);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  return { x: centerX - size / 2, y: centerY - size / 2, width: size, height: size };
}

/**
 * 썸네일을 그려 data URL(WebP, 안 되면 PNG)로 돌려준다. WebGL 이 없거나 취소되거나 크기 한도를 넘으면 null
 * (프리셋은 썸네일 없이 저장된다).
 */
async function renderCharacterPresetThumbnail(input: CharacterPresetThumbnailInput): Promise<string | null> {
  const result = await enqueueCharacterShaperOffscreenJob(async () => {
    const renderer = acquireCharacterShaperOffscreenRenderer({ width: CHARACTER_PRESET_THUMBNAIL_SIZE, height: CHARACTER_PRESET_THUMBNAIL_SIZE });
    if (!renderer) return null;
    const source = input.camera;
    if (!(source instanceof PerspectiveCamera) && !(source instanceof OrthographicCamera)) return null;
    const rect = characterPresetScreenRect(characterPresetPartsWorldBox(input.scene, input.vrm, input.parts), source, input.viewport);
    if (!rect) return null;
    const camera = source.clone();
    // 부모가 있는 카메라도 같은 시점이 되도록 월드 행렬을 그대로 옮긴다.
    source.updateMatrixWorld();
    source.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
    camera.updateMatrixWorld(true);
    camera.setViewOffset(input.viewport.width, input.viewport.height, rect.x, rect.y, rect.width, rect.height);
    camera.updateProjectionMatrix();
    if (input.look) {
      renderer.toneMapping = input.look.toneMapping;
      renderer.toneMappingExposure = input.look.toneMappingExposure;
      renderer.outputColorSpace = input.look.outputColorSpace;
    }
    const background = input.scene.background;
    input.scene.background = null;
    try {
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(input.scene, camera);
    } finally {
      input.scene.background = background;
    }
    const url = await encodeCharacterShaperCanvas(renderer.domElement);
    // 지금 장면의 텍스처 · 버퍼를 공유 컨텍스트에 남기지 않는다.
    resetCharacterShaperOffscreenRenderer();
    if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    return url && url.startsWith("data:image/") && url.length <= CHARACTER_PART_PRESET_THUMBNAIL_MAX_CHARS ? url : null;
  }, { signal: input.signal });
  return result === CHARACTER_SHAPER_OFFSCREEN_CANCELLED ? null : result;
}

/**
 * 뷰포트 캡처 핸들(`h.captureRef.current`: scene · camera · gl)에서 장면 · 카메라 · 화면 크기 · 톤 매핑을 읽어 그린다.
 * 하나라도 없으면 null.
 */
export async function renderCharacterPresetThumbnailFromCapture(
  capture: unknown,
  vrm: StudioVrmHeadMeasureTarget | null | undefined,
  parts: readonly string[],
): Promise<string | null> {
  if (!capture || typeof capture !== "object") return null;
  const handle: { readonly scene?: unknown; readonly camera?: unknown; readonly gl?: unknown } = capture;
  const scene = handle.scene instanceof Scene ? handle.scene : null;
  const camera = handle.camera instanceof PerspectiveCamera || handle.camera instanceof OrthographicCamera ? handle.camera : null;
  const gl = handle.gl instanceof WebGLRenderer ? handle.gl : null;
  const canvas = gl?.domElement;
  if (!scene || !camera || !canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || canvas.width;
  const height = rect.height || canvas.height;
  if (!(width > 0) || !(height > 0)) return null;
  return renderCharacterPresetThumbnail({
    scene,
    camera,
    viewport: { width, height },
    vrm,
    parts,
    look: { toneMapping: gl.toneMapping, toneMappingExposure: gl.toneMappingExposure, outputColorSpace: gl.outputColorSpace },
  });
}
