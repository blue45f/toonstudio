import { DirectionalLight, Group, HemisphereLight, Light, NeutralToneMapping, OrthographicCamera, Scene, WebGLRenderer, type Object3D } from "three";

import { validateStudioBg3dGlbOffMainThread } from "../bg3d/studio-bg3d-glb-validation-worker-client";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "../bg3d/studio-bg3d-meshopt";
import { combineStudioBg3dAbortSignals, studioBg3dGlobalAssetLoadGate } from "../bg3d/studio-bg3d-modal-operation-coordinator";
import { measureStudioBg3dPlacementAsset } from "../bg3d/studio-bg3d-model-metric-placement";
import { deriveStudioBg3dSessionGlbValidationPolicy } from "../bg3d/studio-bg3d-session-glb-policy";
import type { Studio3dDeviceProfile } from "../import-safety/studio-3d-upload-limit-policy";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../contracts/studio-bg3d-scene-document";
import { loadVerifiedStudioBg3dGlbWithThree } from "../workspace/background-3d-model";

const width = 512, height = 288;

/** 헤더를 통과한 원본도 기기 예산과 외부 참조를 검사한 뒤 검증기가 돌려준 바이트만 그린다. */
async function verifyFile(file: File, signal: AbortSignal, profile: Studio3dDeviceProfile) {
  const { budgets } = deriveStudioBg3dSessionGlbValidationPolicy(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, { profile });
  const maximumBytes = budgets[profile].complexity.maxModelBytes;
  if (!/\.glb$/iu.test(file.name) || file.size < 20 || file.size > maximumBytes) throw new Error("preview-file-size");
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  signal.throwIfAborted();
  const { result } = await validateStudioBg3dGlbOffMainThread(bytes, {
    declared: { byteSize: file.size, mimeType: "model/gltf-binary",
      sha256: "sha256:" + Array.from(hash, value => value.toString(16).padStart(2, "0")).join("") },
    cumulative: { usedBytes: 0, maximumBytes }, profile, budgets,
    supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
  }, { executionBackend: "worker", signal });
  if (!result.ok) throw new Error(result.code);
  return { verified: result, budget: budgets[profile] };
}

/** 네 방향을 같은 배율로 담는다. 원점이 치우친 모델도 실제 배치와 같은 바닥 중앙을 축으로 돈다. */
function frameModel(root: Object3D) {
  const { size, localInsertionPoint } = measureStudioBg3dPlacementAsset(root);
  const [x, y, z] = localInsertionPoint;
  const extent = Math.max(...size);
  const pivot = new Group(), center = new Group();
  center.position.set(-x, -y - size[1] / 2, -z);
  root.traverse(node => { if (node instanceof Light) node.visible = false; });
  center.add(root);
  pivot.add(center);
  pivot.scale.setScalar(1 / extent);

  // 위쪽과 옆면이 조금씩 보이도록 고정한 카메라에서 회전한 경계의 최대 투영 폭과 높이를 구한다.
  const azimuth = 0.2, elevation = 0.22;
  const span = (Math.max(size[0], size[2]) * Math.cos(azimuth) + Math.min(size[0], size[2]) * Math.sin(azimuth)) / extent;
  const projectedHeight = size[1] / extent * Math.cos(elevation) + span * Math.sin(elevation);
  const halfHeight = Math.max(projectedHeight, span * height / width) * 0.56;
  const halfWidth = halfHeight * width / height;
  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 6);
  camera.position.setFromSphericalCoords(3, Math.PI / 2 - elevation, azimuth);
  camera.lookAt(0, 0, 0);
  const scene = new Scene();
  const key = new DirectionalLight(0xffffff, 2.3), fill = new DirectionalLight(0xe0ecff, 1.1);
  key.position.set(3, 5, 4);
  fill.position.set(-3, 2, -1);
  scene.add(pivot, key, fill, new HemisphereLight(0xffffff, 0xc4c9d4, 1.6));
  return { camera, scene, pivot };
}

async function capture(file: File, signal: AbortSignal, profile: Studio3dDeviceProfile) {
  signal.throwIfAborted();
  if (typeof WebGL2RenderingContext === "undefined") throw new Error("preview-webgl");
  const { verified, budget } = await verifyFile(file, signal, profile);
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!context) throw new Error("preview-webgl");
  let renderer: WebGLRenderer | undefined;
  try {
    renderer = new WebGLRenderer({ canvas, context, alpha: true });
    renderer.toneMapping = NeutralToneMapping;
    const loaded = await loadVerifiedStudioBg3dGlbWithThree(verified, budget, { renderer });
    if (!loaded.ok) throw new Error(loaded.code);
    try {
      signal.throwIfAborted();
      const { camera, scene, pivot } = frameModel(loaded.root);
      const snapshots: Blob[] = [];
      for (let turn = 0; turn < 4; turn++) {
        signal.throwIfAborted();
        pivot.rotation.y = turn * Math.PI / 2;
        renderer.render(scene, camera);
        const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
        if (!image?.size || context.isContextLost()) throw new Error("preview-capture");
        snapshots.push(image);
      }
      return snapshots;
    } finally {
      loaded.dispose();
    }
  } finally {
    renderer?.dispose();
    context.getExtension("WEBGL_lose_context")?.loseContext();
    canvas.width = canvas.height = 0;
  }
}

/** 미리보기도 다른 모델과 같은 로딩 한도를 공유한다. 배치 전에는 원고와 보관함에 기록하지 않는다. */
export function renderModelOrientations(file: File, signal: AbortSignal, profile: Studio3dDeviceProfile) {
  return studioBg3dGlobalAssetLoadGate.run(async lease => {
    const combined = combineStudioBg3dAbortSignals([lease.signal, signal]);
    try { return await capture(file, combined.signal, profile); }
    finally { combined.dispose(); }
  }, { isCurrent: () => !signal.aborted });
}
