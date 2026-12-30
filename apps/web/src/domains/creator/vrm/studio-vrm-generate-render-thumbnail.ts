/**
 * 생성 VRM 의 **3D 썸네일**(브라우저 전용).
 *
 * VRoid Studio 의 내보내기 썸네일처럼 만들 캐릭터를 정면에서 찍어 머리와 어깨·가슴 위쪽을 담는다. 조형 패널의
 * 미리보기 SVG 는 헤어 실루엣만 그린 그림이라 치마·체형·색이 썸네일에 드러나지 않았다.
 *
 * 생성 구역은 WebGL 을 쓸 수 있을 때만 이 모듈을 동적으로 불러온다(three·three-vrm 을 편집기 첫 로딩에 싣지 않는다).
 * 화면에 붙이지 않은 캔버스에 한 번 그리고 바로 버린다. 렌더러·모델을 만들거나 그리다 실패하면 `null` 을 돌려주고,
 * 호출자는 조형 미리보기 그림으로 되돌아간다. 실패가 생성을 막지 않는다.
 */

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import {
  inspectStudioVrmThumbnailBytes,
  STUDIO_VRM_THUMBNAIL_RECOMMENDED_SIZE,
  type StudioVrmThumbnailImage,
} from "./studio-vrm-generate-export-meta";

/** 세로 화각(°). 좁게 잡아 얼굴이 원근으로 부풀지 않게 한다. */
export const STUDIO_VRM_THUMBNAIL_FOV = 22;
/** 머리 위 여백(머리 높이 비). */
const TOP_MARGIN = 0.08;
/** 머리 본(목 위 끝) 아래로 담는 길이(머리 높이 비). 어깨와 가슴까지 든다. */
const BELOW_HEAD = 1.25;
/**
 * 정지 자세(T자)의 팔을 내리는 각. 썸네일에서 팔이 가로로 뻗어 화면을 가르지 않게 A자로 둔다. 더 내리면(55~70°)
 * 상의 어깨 쪽이 팔을 따라 들려 보인다.
 */
const ARM_DROP = (45 * Math.PI) / 180;
/** 팔을 내린 뒤 머리카락이 팔에 밀려 자리를 잡는 시간(프레임, 60fps). */
const SETTLE_FRAMES = 60;
/** 조형 미리보기 그림 썸네일과 같은 바탕색. */
const BACKGROUND = "#f3ebe3";

export type StudioVrmThumbnailFraming = {
  readonly target: readonly [number, number, number];
  readonly position: readonly [number, number, number];
  readonly fov: number;
  readonly near: number;
  readonly far: number;
};

/**
 * 정사각형 흉상 프레이밍. `top` 은 모델 맨 위(머리카락 끝), `headY` 는 머리 본 높이(목 위 끝), `center` 는 머리
 * 본의 x·z, `eyeY` 는 눈높이(시선 원점)다. 머리 높이(맨 위 − 머리 본)를 기준으로 위 여백과 아래 길이를 정하므로,
 * 머리가 큰 체형이든 긴 체형이든 같은 구도다. 카메라는 눈높이에서 프레임 가운데를 살짝 내려다본다 — 가운데 높이에서 찍으면
 * 목이 턱을 가린다. VRM 1.0 은 +Z 를 보므로 카메라는 +Z 쪽에서 −Z 를 본다.
 */
export function studioVrmThumbnailFraming(input: {
  readonly top: number;
  readonly headY: number;
  readonly eyeY: number;
  readonly centerX: number;
  readonly centerZ: number;
}): StudioVrmThumbnailFraming {
  const head = Math.max(1e-3, input.top - input.headY);
  const upper = input.top + TOP_MARGIN * head;
  const lower = input.headY - BELOW_HEAD * head;
  const half = (upper - lower) / 2;
  const centerY = (upper + lower) / 2;
  const distance = half / Math.tan((STUDIO_VRM_THUMBNAIL_FOV * Math.PI) / 360);
  return {
    target: [input.centerX, centerY, input.centerZ],
    position: [input.centerX, Math.max(centerY, input.eyeY), input.centerZ + distance],
    fov: STUDIO_VRM_THUMBNAIL_FOV,
    near: distance * 0.05,
    far: distance * 4,
  };
}

/** 포저의 '스튜디오' 조명(StudioVrmLighting)과 같은 세기·방향. 그림자는 쓰지 않는다. */
function addStudioLights(scene: THREE.Scene): void {
  scene.add(new THREE.AmbientLight("#ffffff", 0.82 * 0.9));
  scene.add(new THREE.HemisphereLight("#fff8ef", "#566070", 0.16));
  const lights: readonly (readonly [number, readonly [number, number, number]])[] = [
    [1.5, [2.8, 4.2, 3.6]],
    [0.66 * 0.9, [-3.2, 2.6, 2.1]],
    [0.72 * 0.8, [-1.6, 3.4, -3.2]],
  ];
  for (const [intensity, [x, y, z]] of lights) {
    const light = new THREE.DirectionalLight("#ffffff", intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }
}

/** 이 환경에서 3D 썸네일을 그릴 수 있는지. 생성 구역은 이 값이 참일 때만 모듈을 불러온다. */
export function canRenderStudioVrmThumbnail(): boolean {
  return typeof document !== "undefined" && typeof WebGL2RenderingContext !== "undefined";
}

export type StudioVrmGenerateThumbnailOptions = {
  readonly size?: number;
  readonly background?: string;
  readonly closeUp?: boolean;
  /** 찍을 때 걸 표정 이름(VRM 프리셋 `happy` 또는 커스텀 표정 이름). 생략하면 무표정이다. */
  readonly expression?: string;
};

export type StudioVrmPortraitStage = {
  readonly canvas: HTMLCanvasElement;
  readonly show: (expression: string, angle: number, full: boolean, weight: number) => void;
  readonly dispose: () => void;
};

/** A single local scene, shared by thumbnail capture and the on-demand expression viewer. */
export async function createStudioVrmPortraitStage(
  source: () => Uint8Array,
  options: StudioVrmGenerateThumbnailOptions = {},
  signal?: AbortSignal,
): Promise<StudioVrmPortraitStage | null> {
  if (!canRenderStudioVrmThumbnail()) return null;
  const size = options.size ?? STUDIO_VRM_THUMBNAIL_RECOMMENDED_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  let renderer: THREE.WebGLRenderer | null = null;
  let model: VRM | null = null;
  function dispose() {
    if (model) VRMUtils.deepDispose(model.scene);
    renderer?.dispose();
    renderer?.forceContextLoss();
    model = null;
    renderer = null;
  }
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const { withStudioVrmGltfLoaderCodecs } = await import("./studio-vrm-gltf-codec-runtime");
    if (signal?.aborted) {
      dispose();
      return null;
    }
    const bytes = source();
    const gltf = await withStudioVrmGltfLoaderCodecs(loader, { renderer }, () =>
      loader.parseAsync(bytes.slice().buffer as ArrayBuffer, ""),
    );
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) {
      VRMUtils.deepDispose(gltf.scene);
      dispose();
      return null;
    }
    model = vrm;
    if (signal?.aborted) {
      dispose();
      return null;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(options.background ?? BACKGROUND);
    scene.add(vrm.scene);
    addStudioLights(scene);
    // 크기·높이는 정지 자세(T자)에서 잰다. 머리 위쪽은 팔을 내려도 같다.
    vrm.scene.updateMatrixWorld(true);
    const head = vrm.humanoid.getRawBoneNode("head");
    if (!head) {
      dispose();
      return null;
    }
    const headPosition = head.getWorldPosition(new THREE.Vector3());
    const eye = vrm.lookAt ? head.localToWorld(vrm.lookAt.offsetFromHeadBone.clone()) : headPosition;
    const bounds = new THREE.Box3().setFromObject(vrm.scene, true);
    const framing = studioVrmThumbnailFraming({
      top: bounds.max.y,
      headY: headPosition.y,
      eyeY: eye.y,
      centerX: headPosition.x,
      centerZ: headPosition.z,
    });

    // 팔을 내린 뒤 머리카락이 몸에 맞춰 자리를 잡도록 1초 동안 물리만 계산한다.
    vrm.humanoid.getNormalizedBoneNode("leftUpperArm")?.rotation.set(0, 0, -ARM_DROP);
    vrm.humanoid.getNormalizedBoneNode("rightUpperArm")?.rotation.set(0, 0, ARM_DROP);
    vrm.humanoid.update();
    vrm.springBoneManager?.reset();
    for (let frame = 0; frame < SETTLE_FRAMES; frame += 1) vrm.update(1 / 60);
    vrm.scene.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(framing.fov, 1, framing.near, framing.far);
    const height = bounds.max.y - bounds.min.y;
    const halfFov = Math.tan(framing.fov * Math.PI / 360);
    function show(expression: string, angle: number, full: boolean, weight: number) {
      if (!model || !renderer) return;
      model.expressionManager?.resetValues();
      if (expression && expression !== "neutral") model.expressionManager?.setValue(expression, weight);
      model.update(0);
      const [x, y, z] = framing.target;
      const headSpan = bounds.max.y - headPosition.y;
      const distance = full ? 0.57 * height / halfFov : (framing.position[2] - z) * (options.closeUp ? 0.71 : 1);
      const centerY = full ? bounds.min.y + height / 2 : y + (options.closeUp ? 0.3 * headSpan : 0);
      camera.near = distance * 0.05;
      camera.far = distance * 4;
      camera.updateProjectionMatrix();
      camera.position.set(x + Math.sin(angle) * distance, full ? centerY : framing.position[1], z + Math.cos(angle) * distance);
      camera.lookAt(x, centerY, z);
      renderer.render(scene, camera);
    }
    show(options.expression ?? "neutral", 0, false, 1);
    return { canvas, show, dispose };
  } catch {
    dispose();
    return null;
  }
}

/**
 * 생성 VRM 바이트(`source` 는 필요할 때만 부른다)를 정면 흉상으로 찍어 정사각형 PNG 썸네일로 만든다.
 * 그릴 수 없거나 실패하면 `null`.
 */
export async function renderStudioVrmGenerateThumbnail(
  source: () => Uint8Array,
  options: StudioVrmGenerateThumbnailOptions = {},
): Promise<StudioVrmThumbnailImage | null> {
  const stage = await createStudioVrmPortraitStage(source, options);
  if (!stage) return null;
  try {
    const blob = await new Promise<Blob | null>((resolve) => stage.canvas.toBlob(resolve, "image/png"));
    if (!blob) return null;
    const inspection = inspectStudioVrmThumbnailBytes(new Uint8Array(await blob.arrayBuffer()));
    return inspection.ok ? inspection.image : null;
  } catch {
    return null;
  } finally {
    stage.dispose();
  }
}
